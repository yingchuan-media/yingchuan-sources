import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';

const comic = 'comic-manga18fx';
const video = 'video-tx634';
const show = (id, page, sort = '') =>
  '/index.php/vod/show/' + (sort ? 'by/' + sort + '/' : '') + 'id/' + id + '/page/' + page + '.html';
const comicItem = id => '<div class="bsx-item"><a href="/manga/' + id + '">Example</a></div>';
const link = href => '<a href="' + href + '">next</a>';
const list = (...ids) => '<div class="stui-vodlist">' + ids.map(id =>
  '<a class="stui-vodlist__thumb" href="/index.php/vod/play/id/' + id +
  '/sid/1/nid/1.html" title="Example ' + id + '" data-original=""></a>').join('') + '</div>';

// Only model card and link selectors. No DOM package, network or media is needed.
function parse(body) {
  const links = Array.from(body.matchAll(/(<div class="bsx-item">)?<a [^>]*href="([^"]*)"/g), ([, card, href]) => ({
    card,
    attr: key => key === 'href' ? href : 'Example',
  }));
  return {
    select(css) {
      if (css === '.bsx-item') {
        return links.filter(a => a.card).map(a => ({
          selectFirst: q => q === '.bigor-manga h3 a' ? a : null,
        }));
      }
      if (css === 'a[href]') return links;
      const match = /^a\[href([*$])="([^"]+)"\]$/.exec(css);
      assert.ok(match, 'unexpected selector ' + css);
      return links.filter(a => a.attr('href')[match[1] === '*' ? 'includes' : 'endsWith'](match[2]));
    },
  };
}

function load(key, responses) {
  const file = new URL('../plugins/' + key + '.ycplugin', import.meta.url);
  const { manifest, files } = JSON.parse(readFileSync(file, 'utf8'));
  const calls = [];
  const host = {
    http: { async request({ url }) {
      const u = new URL(url);
      assert.equal(u.protocol, 'https:');
      assert.ok(manifest.permissions.http.includes(u.hostname));
      const path = u.pathname + u.search;
      calls.push(path);
      assert.ok(Object.hasOwn(responses, path), 'unexpected request ' + path);
      const response = responses[path];
      return { status: 200, url, ...(typeof response === 'string' ? { body: response } : response) };
    } },
    html: { parse },
    url: { resolve: (base, rel) => new URL(rel, base).href },
    error: (code, message) => Object.assign(new Error(message), { code }),
  };
  const api = runInNewContext(files[manifest.entry].replace('export default', 'const api =') + '\napi', { host });
  return { api, calls };
}

const card = comicItem('example');
const ids = result => Array.from(result.items, item => item.id);
const active = result => (result.categories.find(c => c.isHome) || result.categories[0]).id;

for (const key of [comic, video]) {
  const more = key === comic ? '/page/2' : '/page/2.html';
  const item = key === comic ? card : list(101);
  const first = key === comic ? '/' : show(1, 1);
  const other = key === comic ? {} : { [show(5, 1)]: list() };
  test(key + ' home ignores a next link pointing to the final response URL', async () => {
    const url = (key === comic ? 'https://manga18fx.com' : 'https://634.tv') + more + '?page=2';
    const { api } = load(key, { [first]: { url, body: item + link(more) }, ...other });
    assert.equal((await api.home()).hasMore, false);
  });
  for (const [label, body, expected] of [
    ['empty terminal', '', false],
    ['empty with stale next', link(more), false],
    ['nonempty terminal', item, false],
    ['self link', item + link(first), false],
    ['fragment on current page', item + link(first + '#' + more), false],
    ['unrelated link', item + link(key === comic ? '/manga/2' : show(7, 2)), false],
    ['foreign link', item + link('https://other.invalid' + more), false],
    ['skipped page', item + link(more.replace('2', '3')), false],
    ['invalid URL then valid next', item + link('https://[' + more) + link(more), true],
    ['valid next', item + link(more), true],
    ['next with query after self link', item + link(first) + link(more + '?page=2#list'), true],
  ]) {
    test(key + ' home ' + label, async () => {
      const { api, calls } = load(key, { [first]: body, ...other });
      const result = await api.home();
      assert.equal(result.hasMore, expected);
      assert.deepEqual(ids(result), body.includes(item) ? [key === comic ? 'example' : '101'] : []);
      assert.equal(active(result), key === comic ? 'latest' : '1');
      assert.deepEqual(calls, [first, ...Object.keys(other)]);
    });
  }
}

test('Manga18FX latest advances once and search remains single-page', async () => {
  const { api, calls } = load(comic, {
    '/': card + link('https://manga18fx.com/page/2/'),
    '/page/2': comicItem('second') + link('/page/2'),
    '/manga-genre/drama/2': card + link('/manga-genre/drama/3'),
    '/search?q=test': card + link('/page/2'),
  });
  const home = await api.home();
  assert.equal(home.hasMore, true);
  const next = await api.category({ id: active(home), page: 2 });
  assert.deepEqual(ids(next), ['second']);
  assert.equal(next.hasMore, false);
  assert.equal((await api.category({ id: 'drama', page: 2 })).hasMore, true);
  assert.equal((await api.search({ keyword: 'test' })).hasMore, false);
  assert.deepEqual(ids(await api.search({ keyword: 'test', page: 2 })), []);
  assert.deepEqual(calls, ['/', '/page/2', '/manga-genre/drama/2', '/search?q=test']);
});

for (const [left, right, target] of [[true, false, '1'], [false, true, '5'], [true, true, '1']]) {
  test('TX634 continues the right section for ' + [left, right], async () => {
    const { api, calls } = load(video, {
      [show(1, 1)]: list(101, 102) + link(show(1, left ? 2 : 1)),
      [show(5, 1)]: list(102, 103) + link('https://634.tv' + show(5, right ? 2 : 1, 'time')),
      [show(target, 2, 'time')]: list(104) + link(show(target, 2, 'time')),
    });
    const home = await api.home();
    assert.equal(home.hasMore, true);
    assert.deepEqual(ids(home), ['101', '102', '103']);
    assert.deepEqual(Array.from(home.categories, c => c.id), Array.from({ length: 12 }, (_, i) => String(i + 1)));
    assert.equal(active(home), target);
    const next = await api.category({ id: active(home), page: 2 });
    assert.deepEqual(ids(next), ['104']);
    assert.equal(next.hasMore, false);
    assert.deepEqual(calls, [show(1, 1), show(5, 1), show(target, 2, 'time')]);
  });
}

test('TX634 ignores a next link in an empty section even if the other has cards', async () => {
  const { api } = load(video, {
    [show(1, 1)]: list() + link(show(1, 2)),
    [show(5, 1)]: list(103),
  });
  const home = await api.home();
  assert.deepEqual(ids(home), ['103']);
  assert.equal(home.hasMore, false);
});

test('TX634 category, offset filter and search keep their own pagination', async () => {
  const { api } = load(video, {
    [show(7, 2, 'time')]: list(101) + link(show(7, 3, 'time')),
    [show(7, 2, 'hits')]: list(102, 103) + link(show(7, 3, 'hits')),
    '/index.php/vod/search/page/2/wd/test.html': list(104) + link('/page/2.html'),
  });
  assert.equal((await api.category({ id: '7', page: 2 })).hasMore, true);
  const filtered = await api.category({ id: '__filter', filters: ['tid:7', 'sort:hits'], offset: 37 });
  assert.deepEqual(ids(filtered), ['103']);
  assert.equal(filtered.nextOffset, 72);
  assert.equal(filtered.hasMore, true);
  const search = await api.search({ keyword: 'test', page: 2 });
  assert.deepEqual(ids(search), ['104']);
  assert.equal(search.hasMore, false);
});

test('TX634 accepts a section link without index.php', async () => {
  const { api } = load(video, {
    [show(1, 1)]: list(101) + link('/vod/show/id/1/page/2.html'),
    [show(5, 1)]: list(),
  });
  assert.equal((await api.home()).hasMore, true);
});

test('TX634 distinguishes an empty category from a missing list', async () => {
  const { api } = load(video, {
    [show(1, 1, 'time')]: list(),
    [show(5, 1, 'time')]: '<html></html>',
  });
  const empty = await api.category({ id: '1' });
  assert.deepEqual(ids(empty), []);
  assert.equal(empty.hasMore, false);
  await assert.rejects(api.category({ id: '5' }), { code: 'E_PARSE' });
});

const filter = (offset, page) => ({ id: '__filter', filters: ['tid:2', 'sort:hits'], page, offset });
const results = (page, count) => Array.from({ length: count }, (_, i) => String(1000 * page + i + 1));
const pagePath = page => show(2, page, 'hits');
const batch = (page, entries) => list(...entries) + link(pagePath(page + 1));

for (const [label, count] of [['full', 36], ['duplicate', 35], ['short', 12]]) {
  test('TX634 filter advances by source page after a ' + label + ' batch', async () => {
    const entries = results(1, count);
    const raw = count === 35 ? [...entries, entries[0]] : entries;
    const { api, calls } = load(video, {
      [pagePath(1)]: batch(1, raw),
      [pagePath(2)]: batch(2, results(2, 36)),
      [pagePath(3)]: list(...results(3, 2)),
    });
    const first = await api.category(filter(0, 1));
    assert.deepEqual(ids(first), entries);
    assert.equal(first.hasMore, true);
    assert.equal(first.nextOffset, 36);
    for (const page of [2, Math.floor(first.nextOffset / 12) + 1]) {
      const second = await api.category(filter(first.nextOffset, page));
      assert.deepEqual(ids(second), results(2, 36));
      assert.equal(second.page, 2);
      assert.equal(second.nextOffset, 72);
    }
    const last = await api.category(filter(72, 3));
    assert.deepEqual(ids(last), results(3, 2));
    assert.equal(last.hasMore, false);
    assert.equal(last.nextOffset, 74);
    assert.deepEqual(calls, [1, 2, 2, 3].map(pagePath));
  });
}

test('TX634 handles a saved offset from before deduplication was fixed', async () => {
  const { api, calls } = load(video, {
    [pagePath(1)]: batch(1, [...results(1, 35), '1001']),
    [pagePath(2)]: list(2001, 2002),
  });
  const next = await api.category(filter(35, 2));
  assert.deepEqual(ids(next), ['2001', '2002']);
  assert.equal(next.page, 2);
  assert.equal(next.nextOffset, 38);
  assert.equal(next.hasMore, false);
  assert.deepEqual(calls, [1, 2].map(pagePath));
});

test('TX634 never advances past an exhausted terminal filter page', async () => {
  const { api, calls } = load(video, {
    [pagePath(1)]: list(...results(1, 35), '1001') + link(pagePath(1)),
  });
  const end = await api.category(filter(35, 2));
  assert.deepEqual(ids(end), []);
  assert.equal(end.hasMore, false);
  assert.equal(end.nextOffset, 35);
  assert.deepEqual(calls, [pagePath(1)]);
});
