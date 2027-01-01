import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';

const direct = ['cosplaytele', 'nhentai', 'nudecosplay', 'pixibb', 'pixiv', 'pornpics', 'xiuren'];
const args = { mangaId: '1', chapterId: '2' };
const url = i => 'https://fixture.invalid/page/' + (i + 1);
const urls = n => Array.from({ length: n }, (_, i) => url(i));

// Exercise the shipped yc1 exports and Park bridge with synthetic chapter metadata only.
function fixture(name, t) {
  const bundle = JSON.parse(readFileSync(new URL('../plugins/hp-' + name + '.ycplugin', import.meta.url)));
  let requests = 0;
  const host = {
    storage: new Map(),
    error: (code, message) => Object.assign(new Error(message), { code }),
    http: { request() { requests++; throw new Error('Unexpected HTTP request'); } },
  };
  t.after(() => assert.equal(requests, 0));
  const ctx = vm.createContext({ host, URL, URLSearchParams });
  const api = vm.runInContext(bundle.files[bundle.manifest.entry].replace('export default ', ''), ctx);
  const source = ctx.Park.__pending;
  // This provider also reads its CDN list during setup, before chapter().
  if (name === 'nhentai') source.cdn = async () => ({ images: ['https://fixture.invalid'] });
  return { api, source, park: ctx.Park };
}

for (const name of direct) {
  test(name + ' returns every direct page in order without resolving or dropping entries', async t => {
    const { api, source } = fixture(name, t);
    for (const n of [300, 301, 323, 2000]) {
      const pages = urls(n);
      pages[1] = pages[0]; // Intentional repeated URL, different position.
      pages[n - 1] = { url: url(n - 1), headers: { Referer: 'https://fixture.invalid/' },
        transform: { type: 'unscramble-strips', segments: 5 } };
      source.chapter = async () => ({ pages });
      const { images } = await api.pages(args);
      assert.deepEqual(Array.from(images, p => p.url), pages.map(p => p.url || p));
      assert.equal(images.at(-1).headers.Referer, 'https://fixture.invalid/');
      assert.equal(images.at(-1).transform.type, 'stripes');
      assert.equal(images.at(-1).transform.segments, 5);
    }
  });

  test(name + ' fails the entire chapter on holes, invalid addresses or client limits', async t => {
    const { api, source } = fixture(name, t);
    for (const bad of [null, {}, { url: ' ' }, 'invalid', 'https://?bad', url(1).padEnd(2001, 'a')]) {
      source.chapter = async () => [url(0), bad, url(2)];
      await assert.rejects(api.pages(args), /第 2 页/);
    }
    source.chapter = async () => ({ pages: [] });
    await assert.rejects(api.pages(args), { code: 'E_NOT_FOUND' });
    source.chapter = async () => ({ pages: urls(2001) });
    await assert.rejects(api.pages(args), /2001.*2000.*原站/);
  });
}

test('chapter output size includes UTF-8 metadata, not just JS string lengths', async t => {
  const { api, source } = fixture('nhentai', t);
  const headers = { Referer: 'https://fixture.invalid/' };
  source.imageHeaders = headers;
  const pages = urls(1000).map(u => ({ url: u + '文'.repeat(1300), headers }));
  const bytes = () => Buffer.byteLength(JSON.stringify({ headers, images: pages }));
  const extra = 4 * 1024 * 1024 - bytes();
  for (const [i, p] of pages.entries()) {
    p.url += 'a'.repeat(Math.floor(extra / pages.length) + Number(i < extra % pages.length));
  }
  assert.equal(bytes(), 4 * 1024 * 1024);
  source.chapter = async () => ({ pages });
  const result = await api.pages(args);
  assert.equal(Buffer.byteLength(JSON.stringify(result)), bytes());
  pages.at(-1).url += 'a';
  await assert.rejects(api.pages(args), /4 MiB.*原站/);
});

test('wnacg reuses one chapter response including each page header', async t => {
  const { api, source } = fixture('wnacg', t);
  for (const n of [40, 41, 61, 301, 2000, 2001]) {
    let calls = 0;
    source.request = async (path, parse) => {
      calls++;
      assert.equal(path, '/photos-item-aid-' + n + '.html');
      return parse('mReader.initData(' + JSON.stringify({ page_url: urls(n) }) + ')', 'https://fixture.invalid');
    };
    const result = api.pages({ ...args, chapterId: String(n) });
    if (n > 2000) {
      await assert.rejects(result, /2001.*2000.*原站/);
    } else {
      const { images } = await result;
      assert.deepEqual(Array.from(images, p => p.url), urls(n));
      assert.ok(images.every(p => p.headers.Referer === 'https://fixture.invalid/'));
    }
    assert.equal(calls, 1);
  }
});

test('wnacg can resolve legacy indices from cache only, never fetching missing pages', async t => {
  const { api, source } = fixture('wnacg', t);
  const pages = urls(61).map(url => ({ url }));
  source.chapter = async () => {
    source.pageCache.set(args.chapterId, { at: Date.now(), pages });
    return { pages: pages.map((_, i) => ({ token: String(i) })) };
  };
  const result = await api.pages(args);
  assert.deepEqual(Array.from(result.images, p => p.url), urls(61));
  pages[40] = null;
  await assert.rejects(api.pages(args), { code: 'E_NOT_FOUND' });
});

function indexed(t, count) {
  const { api, source, park } = fixture('ehentai', t);
  const resolved = [];
  source.gdata = async () => [{ title: '普通章节', filecount: String(count) }];
  source.splitId = id => [id, 'fixture', 'https://fixture.invalid'];
  source.galleryPage = async () => ({ doc: { querySelectorAll: () => [{
    querySelector: selector => ({ textContent: selector === '.gdt1' ? 'Length:' : count + ' pages' }),
  }] } });
  source.resolveImage = async ({ index, token, retry }) => {
    assert.equal(index, Number(token));
    assert.equal(retry, 0);
    resolved.push(index);
    return { url: url(index) };
  };
  return { api, source, resolved, park };
}

test('ehentai lists contiguous ranges and only resolves the selected range', async t => {
  for (const n of [1, 40, 41, 61, 80, 81, 323]) {
    const { api, resolved } = indexed(t, n);
    const { chapters } = await api.detail({ id: args.mangaId });
    assert.equal(chapters.length, Math.ceil(n / 40));
    if (n <= 40) assert.equal(chapters[0].id, '_');
    const all = [];
    for (const [i, chapter] of chapters.entries()) {
      const end = Math.min(n, (i + 1) * 40);
      const first = i * 40 + 1;
      if (n > 40) assert.equal(chapter.name, first === end ? '第 ' + end + ' 页' : '第 ' + first + '–' + end + ' 页');
      const { images } = await api.pages({ ...args, chapterId: chapter.id });
      assert.equal(images.length, end - 40 * i);
      all.push(...images.map(p => p.url));
      assert.equal(resolved.length, end);
    }
    assert.deepEqual(all, urls(n));
  }
});

test('ehentai uses the chapter count from the existing gallery when metadata is stale', async t => {
  const { api, source, resolved } = indexed(t, 41);
  source.gdata = async () => [{ title: '普通章节', filecount: '1' }];
  const { chapters } = await api.detail({ id: args.mangaId });
  const { images } = await api.pages({ ...args, chapterId: chapters.at(-1).id });
  assert.deepEqual(Array.from(images, p => p.url), [url(40)]);
  assert.deepEqual(resolved, [40]);
});

test('ehentai rejects stale and out-of-range chapters before resolving pages', async t => {
  const { api, resolved } = indexed(t, 61);
  const previous = await indexed(t, 60).api.detail({ id: args.mangaId });
  for (const chapterId of ['_', 'old', previous.chapters.at(-1).id, 'part-81-61', 'part-2-61']) {
    await assert.rejects(api.pages({ ...args, chapterId }), /61.*40.*刷新/);
  }
  assert.deepEqual(resolved, []);
});

test('ehentai rejects a chapter list larger than the mobile client can display', async t => {
  const { api, resolved } = indexed(t, 5000 * 40 + 1);
  await assert.rejects(api.detail({ id: args.mangaId }), /章节目录容量.*原站/);
  await assert.rejects(api.pages(args), /章节目录容量.*原站/);
  assert.deepEqual(resolved, []);
});

test('ehentai stops on the first missing page or upstream denial and preserves error codes', async t => {
  const { api, source, park } = indexed(t, 3);
  for (const [reason, code] of [[null, 'E_PARSE'], ['LOGIN_REQUIRED', 'E_LOGIN_REQUIRED'],
    ['PERMISSION', 'E_PERMISSION'], ['TIMEOUT', 'E_TIMEOUT'], ['CLOUDFLARE', 'E_CF_REQUIRED']]) {
    const seen = [];
    source.resolveImage = async ({ index }) => {
      seen.push(index);
      if (index !== 1) return { url: url(index) };
      if (!reason) return {};
      throw park.error(reason, '本次请求未完成');
    };
    await assert.rejects(api.pages({ ...args, chapterId: '_' }), { code });
    assert.deepEqual(seen, [0, 1]);
  }
});
