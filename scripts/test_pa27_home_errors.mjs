import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';

function load(key, setup, answer) {
  const { manifest, files } = JSON.parse(readFileSync(new URL('../plugins/' + key + '.ycplugin', import.meta.url)));
  const storage = new Map([['ai.mirrorsAt', Date.now()]]);
  const host = {
    error: (code, message) => Object.assign(new Error(message), { code }),
    settings: { creator: '@fixture' }, storage, log() {},
    url: { resolve: (base, rel) => new URL(rel, base).href },
    http: { request: async ({ url }) => ({ url, ...await answer(new URL(url)) }) },
  };
  const script = files[manifest.entry].replace('export default', setup + '\nreturn');
  return runInNewContext('(function(){' + script + '})()', { host, answer });
}

function fanbox(reply) {
  return load('hp-fanbox', '__ensureSetup=async()=>{}; Park.invoke=answer;', async (key, action, args) => {
    assert.equal(action, 'subscription.posts');
    assert.equal(args[0], 'fixture');
    return reply;
  });
}

test('FANBOX home reports the same upstream error as its creator category', async () => {
  for (const [cause, code] of [['TIMEOUT', 'E_TIMEOUT'], ['LOGIN_REQUIRED', 'E_LOGIN_REQUIRED'],
    ['PARSE', 'E_PARSE'], ['PERMISSION', 'E_PERMISSION'], ['NETWORK', 'E_NETWORK']]) {
    const api = fanbox({ ok: false, error: { code: cause, message: 'Example failure' } });
    await assert.rejects(api.home(), { code, message: 'Example failure' });
    await assert.rejects(api.category({ id: 'creator|fixture' }), { code });
  }
});

test('FANBOX preserves creator navigation and genuine empty or nonempty pages', async () => {
  for (const items of [[], [{ id: '1', title: 'Example' }]]) {
    const api = fanbox({ ok: true, value: { items, hasNext: true } });
    const page = await api.home();
    assert.equal(page.categories[0].id, 'creator|fixture');
    assert.equal(page.hasMore, items.length > 0);
    assert.equal(page.items.length, items.length);
    assert.equal((await api.category({ id: page.categories[0].id })).items.length, items.length);
  }
});

test('FANBOX does not treat a missing result collection as an empty feed', async () => {
  for (const value of [null, {}, { items: 'bad' }]) {
    await assert.rejects(fanbox({ ok: true, value }).home(), { code: 'E_PARSE' });
  }
});

const cards = [1, 2, 3].map(i => '<div class="hg-drama-card" data-track-id="1010' + i +
  '" data-track-title="Example ' + i + '"></div>').join('');
function huangguo(answer) {
  const paths = [];
  const api = load('shortdrama-huangguo', "lgLoad=()=>({tabs:[{id:'42',name:'Fixture'}]});", async u => {
    paths.push(u.pathname);
    const response = answer(u.pathname, u);
    if (response) return response;
    if (u.pathname === '/') return { status: 200, body: '<html>' + cards + '</html>' };
    if (u.pathname.startsWith('/api/videos/category/')) return { status: 200, body: '{"data":{"items":[]}}' };
    throw new Error('Unexpected request ' + u.pathname);
  });
  return { api, paths };
}

test('Huangguo stops on blocked or rate-limited probes and forwards host errors', async () => {
  for (const [status, code] of [[401, 'E_LOGIN_REQUIRED'], [403, 'E_PERMISSION'], [429, 'E_RATE_LIMIT']]) {
    for (const stage of ['/', '/api/videos/category/ai-duanju', '/recommend/1/']) {
      const { api, paths } = huangguo(path => path === stage && { status, body: cards });
      await assert.rejects(api.home(), { code });
      assert.equal(paths.at(-1), stage);
      assert.equal(paths.filter(p => p === stage).length, 1);
    }
  }
  for (const code of ['E_PERMISSION', 'E_CF_REQUIRED', 'E_LOGIN_REQUIRED', 'E_NETWORK', 'E_TIMEOUT']) {
    const { api, paths } = huangguo(() => { throw Object.assign(new Error('Example'), { code }); });
    await assert.rejects(api.home(), { code });
    if (code !== 'E_NETWORK' && code !== 'E_TIMEOUT') assert.equal(paths.length, 1);
    else assert.ok(paths.length > 0 && paths.length <= 4);
  }
});

test('Huangguo reports unreachable or invalid recommendation pages', async () => {
  await assert.rejects(huangguo(() => ({ status: 503, body: cards })).api.home(), { code: 'E_HTTP' });
  for (const [status, body, code] of [[503, cards, 'E_HTTP'], [200, '', 'E_PARSE'], [200, '{bad', 'E_PARSE']]) {
    const { api } = huangguo(path => path === '/recommend/1/' && { status, body });
    await assert.rejects(api.home(), { code });
  }
});

test('Huangguo keeps all navigation groups, explicit empty and populated HTML', async () => {
  for (const value of ['', cards]) {
    const { api } = huangguo(path => path === '/recommend/1/' && { status: 200, body: '<html><main>' + value + '</main></html>' });
    const page = await api.home();
    assert.equal(page.items.length, value ? 3 : 0);
    assert.equal(page.hasMore, false);
    for (const id of ['ai|recommend', 'video|', 'legacy|42']) assert.ok(page.categories.some(c => c.id.startsWith(id)));
  }
});

for (const [tab, slug] of [['hot', 'hot'], ['rank-recommend', 'recommend'], ['potential', 'potential']]) {
  test('Huangguo ' + tab + ' matches only same-site entries and artwork inside their own links', async () => {
    const pic = id => 'https://pic.drleao.cn/synth/' + id + '.jpg';
    for (const relative of [false, true]) {
      for (const gap of ['', ' '.repeat(1500)]) {
        const { api } = huangguo((path, u) => {
          if (!path.startsWith('/ranks/')) return;
          assert.equal(path, '/ranks/' + slug + '/');
          const href = id => (relative ? '' : u.origin) + '/video/' + id + '/';
          const links = [
            '<a href="//other.invalid/video/10101/"><img src="' + pic(99) + '"></a>',
            '<a href="' + href(10101) + '">No image</a>',
            '<a href="' + href(10102) + '"><img src="' + pic(10102) + '"></a>',
            '<a href="' + href(10103) + '"><img data-src="' + pic(10103) + '"></a>',
            '<a href="' + href(10104) + '"><img src="https://pic.invalid/upload_01/10104.jpg"></a>',
          ].join(gap);
          const urls = [href(10101), href(10102), href(10103), href(10104), '//other.invalid/video/10105/',
            u.origin + '.invalid/video/10106/', u.origin + '/other/?q=/video/10107/', u.origin + ':8443/video/10108/'];
          const itemListElement = urls.map((url, i) => ({ url, name: 'Example ' + i, position: i + 1 }));
          const graph = [
            { '@type': 'ItemList', '@id': 'https://other.invalid' + path + '#itemlist', itemListElement: [] },
            { '@type': 'ItemList', '@id': u.href + '#itemlist', itemListElement },
          ];
          return { status: 200, body: links + '<script type="application/ld+json">' +
            JSON.stringify({ '@graph': graph }) + '</script>' };
        });
        const page = await api.category({ id: 'ai|' + tab, page: 1 });
        assert.deepEqual(Array.from(page.items, it => it.id), ['10101', '10102', '10103', '10104']);
        assert.deepEqual(Array.from(page.items, it => it.cover), ['', pic(10102), pic(10103), '']);
        assert.deepEqual(Array.from(page.items, it => it.rank), [1, 2, 3, 4]);
        assert.equal(page.hasMore, false);
        assert.equal((await api.category({ id: 'ai|' + tab, page: 2 })).items.length, 0);
      }
    }
  });
}
