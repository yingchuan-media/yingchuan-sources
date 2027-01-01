import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

function fixture(key, respond, parse) {
  const path = new URL('../plugins/shortdrama-' + key + '.ycplugin', import.meta.url);
  const { manifest, files } = JSON.parse(readFileSync(path, 'utf8'));
  const js = files[manifest.entry];
  assert.equal(manifest.integrity.files[manifest.entry], 'sha256-' + createHash('sha256').update(js).digest('base64'));
  assert.ok(manifest.capabilities.includes('filterPanel'));
  const calls = [];
  async function get(url) {
    const u = new URL(url);
    assert.ok(manifest.permissions.http.includes(u.hostname), u.hostname);
    const path = decodeURIComponent(u.pathname + u.search);
    calls.push(path);
    const body = respond(path, u.origin);
    return { status: 200, url, body };
  }
  const host = {
    error: (code, message) => Object.assign(new Error(message), { code }),
    http: { get, request: ({ url, method = 'GET' }) => { assert.equal(method, 'GET'); return get(url); } },
    html: { parse },
    url: { resolve: (base, relative) => new URL(relative, base).href },
  };
  const api = Function('host', js.replace('export default', 'return'))(host);
  const query = (filters, rest = {}) => api.category({ id: '__filter', filters, ...rest });
  return { api, calls, query };
}

function rowItems(panel, type = 'type') {
  const row = panel.rows.find(r => r.type === type);
  assert.equal(row.selectType, 'single');
  assert.ok(row.name && row.items.length);
  assert.equal(new Set(row.items.map(i => i.id)).size, row.items.length);
  assert.equal(new Set(row.items.map(i => i.name)).size, row.items.length);
  for (const item of row.items) {
    assert.ok(item.name && item.name.length <= 40);
    assert.ok(item.id && item.id.length <= 256);
  }
  return row.items;
}

async function closed(make, filters) {
  const { query } = make();
  const result = await query(filters);
  assert.deepEqual(result.items, []);
  assert.equal(result.hasMore, false);
}

const libraries = {
  flextv: ['/tc/dramas/', 'all-dramas', '合成-ABC', '另一组-DEF', '/2'],
  moboreels: ['/ft/dramas/', 'all', '合成', '另一组', '/page/2'],
  netshort: ['/cn/drama/', 'all-plots', '合成-123456789012345-2', '另一组-223456789012345', '/page/2'],
  reelshort: ['/zh-TW/tags/', 'all-movies', '合成-movies-' + 'a'.repeat(24), '另一组-movies-' + 'b'.repeat(24), '/2'],
};

function cards(key, title, page) {
  const next = page === 1 ? '<link rel="next" href="/page/2">' : '';
  if (key === 'flextv') {
    const table = ['ABC' + page, title, { series_id: 0, series_name: 1 }, page, 1, 2,
      { page_no: 3, page_size: 4, total: 5 }];
    return '<script id="__NUXT_DATA__">' + JSON.stringify(table) + '</script>' +
      '<a href="/tc/movie/' + title + '-ABC' + page + '"></a>';
  }
  if (key === 'moboreels') return next + '<a href="/drama/' + title + '-' + page + '">' + title + '</a>';
  if (key === 'netshort') return next + '<a href="/cn/episode/' + title + '-12345678901234' + page + '">' + title + '</a>';
  return next + '<a href="/zh-TW/episodes/episode-1-' + title + '-' + 'a'.repeat(23) + page + '-abc"></a>';
}

for (const [key, [prefix, all, a, b, suffix]] of Object.entries(libraries)) {
  const library = key === 'moboreels' ? prefix.slice(0, -1) : prefix + all;
  const link = (id, label) => '<a href="' + prefix + encodeURIComponent(id) + '">' + label + '</a>';
  function make(menu = link(a, '同名') + link(b, '同名') + link(a, '重复') + link('../x', '无效')) {
    return fixture(key, path => {
      if (path === library) return menu + cards(key, '默认', 1);
      for (const [id, title] of [[a, '甲'], [b, '乙']]) {
        if (path === prefix + id) return cards(key, title, 1).repeat(2);
        if (path === prefix + id + suffix) return cards(key, title, 2);
      }
      assert.fail(path);
    });
  }
  test(key + ' filters the library, keeps separate IDs and paginates in a new runtime', async () => {
    const { api, calls } = make();
    const options = rowItems(await api.filterPanel({ genre: '' }));
    assert.deepEqual(options.map(o => o.id), [a, b]);
    assert.deepEqual(calls, [library]);
    for (const id of [a, b]) {
      const first = await make().query([id, id], { page: 1, offset: 0 });
      assert.equal(first.items.length, 1);
      assert.equal(first.items[0].title, id === a ? '甲' : '乙');
      assert.equal(first.hasMore, true);
      assert.equal(first.nextOffset, 12);
      const second = await make().query({ type: id }, {
        offset: first.nextOffset, seenIds: [first.items[0].id], sessionId: 'ignored', cursor: 'ignored',
      });
      assert.equal(second.page, 2);
      assert.equal(second.items.length, 1);
      assert.notEqual(second.items[0].id, first.items[0].id);
      assert.equal(second.hasMore, false);
      assert.deepEqual((await make().query([id], { seenIds: [first.items[0].id] })).items, []);
    }
    assert.equal((await make().query([])).items[0].title, '默认');
    assert.equal((await make().query({ type: '' })).items[0].title, '默认');
    assert.deepEqual((await make('').api.filterPanel()).rows, []);
    await closed(make, [a, b]);
    await closed(make, ['../outside']);
    await closed(make, { type: 'https://other.invalid/' });
    await closed(() => make(link(a, '甲')), [b]);
    assert.equal((await make().api.category({ id: b, page: 2 })).items[0].title, '乙');
  });
}

function dom(body) {
  const node = (href, label) => ({
    attr: key => key === 'href' ? href : '', text: () => label,
    selectFirst: key => key === 'img' ? null : { text: () => label },
  });
  return {
    select(selector) {
      if (selector === 'a.dj-tab' || selector === 'a.chip') {
        const route = selector === 'a.dj-tab' ? '/vodtype/' : '/tag/';
        return ['甲', '乙', '乙', '..', 'a/b'].map(id => node(route + encodeURIComponent(id), id));
      }
      if (selector === 'a.dj-card' || selector === 'a.card') {
        const route = selector === 'a.dj-card' ? '/juchang/' : '/drama/';
        return [node(route + body[0], body[0]), node(route + body[0], body[0])];
      }
      return [];
    },
  };
}

for (const [key, ids, start, reset, paths] of [
  ['duanjujui', ['甲', '乙'], '/', '/label/new', ['/vodtype/甲', '/vodtype/乙', '/vodtype/乙-2']],
  ['shanekids', ['tag:甲', 'tag:乙'], '/explore?page=1', '/explore?page=1',
    ['/tag/甲?page=1', '/tag/乙?page=1', '/tag/乙?page=2']],
  ['subvod', ['type:12.html', 'type:乙'], '/', '/', ['/type/12.html', '/type/乙', '/type/乙?page=2']],
]) {
  function make() {
    return fixture(key, (path, origin) => {
      const i = paths.indexOf(path);
      assert.ok(path === start || path === reset || i >= 0, path);
      const id = i < 0 ? 'D' : 'ABC'[i];
      if (key === 'subvod') {
        const menu = '<a href="/type/12.html">甲</a><a href="' + origin + '/type/乙">乙</a>' +
          '<a href="/type/乙">重复</a><a href="/type/..">无效</a><a href="//other.invalid/type/32">无效</a>' +
          '<a href="https://other.invalid/type/33">无效</a><a href="/type/a%2Fb">无效</a>';
        const card = '<a class="module-poster-item" title="' + id + '" href="/detail/' + id + '"></a>';
        return menu + card + card + (i === 1 ? '<div id="page"><a href="?page=2">下一页</a></div>' : '');
      }
      return id + '<span>' + (i === 2 ? 2 : 1) + '/2</span><div data-total="36"></div>';
    }, key === 'subvod' ? undefined : dom);
  }
  test(key + ' verifies directory membership and keeps default and ordinary routes', async () => {
    const { api, calls } = make();
    assert.deepEqual(rowItems(await api.filterPanel()).map(x => x.id), ids);
    assert.deepEqual(calls, [start]);
    const [a, b] = ids;
    assert.equal((await make().query([a])).items[0].id, 'A');
    const first = await make().query({ type: b });
    assert.deepEqual(first.items.map(i => i.id), ['B']);
    assert.ok(first.hasMore);
    const second = await make().query([b], { offset: first.nextOffset, seenIds: ['B'] });
    assert.deepEqual(second.items.map(i => i.id), ['C']);
    assert.equal(second.hasMore, false);
    assert.equal((await make().query({})).items[0].id, 'D');
    assert.equal((await make().api.category({ id: key === 'subvod' ? paths[0] : a })).items[0].id, 'A');
    for (const invalid of [[a, b], ['https://other.invalid/'], ['..'], ['tag:..'], ['tag:失效'], ['type:33'], ['__filter']]) {
      await closed(make, invalid);
    }
  });
}

test('dynamic menus distinguish no options from source errors and preserve the static fallback', async () => {
  const empty = () => ({ select: () => [] });
  for (const key of ['shanekids', 'subvod']) {
    assert.deepEqual((await fixture(key, () => '<html></html>', empty).api.filterPanel()).rows, []);
  }
  const { api } = fixture('duanjujui', () => '<title>短剧剧</title>', empty);
  assert.deepEqual(rowItems(await api.filterPanel()).map(i => i.id), ['duan-ju', 'AIman-ju']);
  const down = fixture('subvod', () => { throw Object.assign(new Error('offline'), { code: 'E_NETWORK' }); });
  await assert.rejects(down.api.filterPanel(), { code: 'E_NETWORK' });
});

test('DuanjuTV lists the published catalogue and declines old genre/year bookmarks', async () => {
  const file = new URL('../plugins/shortdrama-duanjutv.ycplugin', import.meta.url);
  const { manifest, files } = JSON.parse(readFileSync(file, 'utf8'));
  assert.ok(!manifest.capabilities.includes('filterPanel'));
  assert.deepEqual(manifest.permissions.http, ['duanjutv.xyz', 'video.duanjutv.xyz']);
  assert.deepEqual(manifest.permissions.media, ['video.duanjutv.xyz']);
  const calls = [];
  const host = {
    error: (code, message) => Object.assign(new Error(message), { code }),
    http: { request: async ({ url }) => {
      calls.push(url);
      return { status: 200, url, body:
        '<article class="card"><a href="/watch/d_One/one"><h3>测试</h3></a></article>' };
    } },
  };
  const api = Function('host', files[manifest.entry].replace('export default', 'return'))(host);
  const home = await api.home();
  assert.deepEqual(home.categories, [{ id: 'all', name: '全部作品', isHome: true }]);
  assert.equal(home.items[0].cover, '');
  for (const id of ['1|2024', '__filter', '1', '3', '4', '../other']) {
    await assert.rejects(api.category({ id, page: 1 }), { code: 'E_SOURCE_CHANGED' });
  }
  assert.deepEqual(calls, ['https://duanjutv.xyz/']);
});

for (const key of ['gdjct', 'gzjjjc']) {
  const shows = [
    [12, '甲', '第十一集'], [22, '乙', '第二集'], [30, '丙', ''], [40, '丁', ''],
    [50, '戊', ''], [60, '己', ''], [70, '庚', ''], [11, '甲', '第十集'], [21, '乙', '第一集'], [11, '甲', '第十集'],
  ];
  function make(data = shows) {
    return fixture(key, (path, origin) => {
      const post = path.match(/\/content\/post_(\d+)\.html$/);
      if (post) {
        // Only the original parser reads these strings. No resource is fetched.
        const clip = 'var playerOpt = {"src":"https://gdvideo.southcn.com/synthetic/' + post[1] + '-sd.mp4"};';
        return post[1] === '30' ? clip.repeat(2) : clip;
      }
      const page2 = path.endsWith('/index_2.html');
      return (page2 || data.length <= 5 ? '<main></main>' : '<a href="/index_2.html">2</a>') +
        (page2 ? data.slice(5) : data.slice(0, 5)).map(([id, title, suffix]) =>
          '<a href="' + origin + '/content/post_' + id + '.html">微短剧《' + title + '》' + suffix + '</a>').join('');
    });
  }
  test(key + ' filters the complete archive before paging and never equates posts with episodes', async () => {
    const { api, calls } = make();
    const panel = await api.filterPanel();
    assert.deepEqual(rowItems(panel, 'genre').map(i => i.id), ['posts:1', 'posts:2']);
    assert.deepEqual(rowItems(panel, 'series').map(i => i.name), [...'甲乙丙丁戊己庚']);
    assert.equal(calls.length, 2);
    assert.ok(calls.every(path => !path.includes('/content/')));
    const scoped = await make().api.filterPanel({ genre: 'posts:2' });
    assert.deepEqual(rowItems(scoped, 'series').map(i => i.id), ['show:11', 'show:21']);
    const match = make();
    const result = await match.query(['show:11', 'posts:2']);
    assert.deepEqual(result.items.map(i => i.id), ['11']);
    assert.equal(match.calls.filter(path => path.includes('/content/')).length, 1);
    assert.equal((await make().query({ genre: 'posts:2', series: 'show:21' })).items[0].id, '21');
    const first = await make().query(['posts:1']);
    assert.deepEqual(first.items.map(i => i.id), ['30', '40', '50', '60']);
    assert.equal(first.nextOffset, 12);
    assert.ok(first.hasMore);
    const second = await make().query({ genre: 'posts:1' }, { offset: first.nextOffset });
    assert.deepEqual(second.items.map(i => i.id), ['70']);
    assert.equal(second.hasMore, false);
    assert.equal((await make().query(['show:70'])).items[0].title, '庚');
    assert.deepEqual((await make().query({})).items.map(i => i.id), ['11', '21', '30', '40']);
    assert.deepEqual((await make(shows.slice(0, 1)).api.filterPanel()).rows, []);
    assert.equal((await make(shows.slice(0, 2)).api.filterPanel()).rows[0].type, 'series');
    for (const invalid of [['posts:2', 'show:70'], ['show:999'], ['show:11', 'show:21'], ['posts:99'], ['../']]) {
      await closed(make, invalid);
    }
  });
}

test('huangguo selects exactly one existing AI or video channel without opening App tabs', async () => {
  const channels = new Map([
    ['ai|recommend', '/recommend/1/'], ['ai|newest', '/newest/1/'], ['ai|hot', '/ranks/hot/'],
    ['ai|rank-recommend', '/ranks/recommend/'], ['ai|potential', '/ranks/potential/'],
    ['ai|ai-duanju', '/api/videos/category/ai-duanju?sort=hot&page=1&size=24'],
    ['ai|ai-manju', '/api/videos/category/ai-manju?sort=hot&page=1&size=24'],
    ['ai|original', '/original/1/'], ['video|0', '/videos'], ['video|1', '/videos?category=1'],
    ['video|2', '/videos?category=2'], ['video|3', '/videos?category=3'], ['video|4', '/videos?category=4'],
  ]);
  function make() {
    return fixture('huangguo', (path, origin) => {
      if (path === '/' || path === '/go-home/') return '<div class="hg-drama-card"></div>';
      if (path.startsWith('/api/videos/category/')) return JSON.stringify({
        data: { items: [{ id: '11', title: '合成短剧' }] },
      });
      if (path.startsWith('/ranks/')) return '<script type="application/ld+json">' +
        JSON.stringify({ '@graph': [{ '@type': 'ItemList', '@id': origin + path + '#itemlist',
          itemListElement: [{ name: '合成榜单', url: origin + '/video/11/' }] }] }) + '</script>';
      if (path.startsWith('/videos')) return '<a href="/video/22" title="合成条目">合成条目</a>';
      assert.match(path, /^\/(?:recommend|newest|original)\/\d+\/$/);
      return '<div class="hg-drama-card" data-track-id="11" data-track-title="合成短剧"></div>';
    });
  }
  const { api, calls } = make();
  assert.deepEqual(rowItems(await api.filterPanel()).map(i => i.id), [...channels.keys()]);
  assert.deepEqual(calls, []);
  for (const [id, path] of channels) {
    const item = make();
    const first = await item.query([id]);
    assert.equal(item.calls.at(-1), path);
    assert.equal(first.items.length, 1, id);
    if (path.startsWith('/ranks/')) assert.equal(first.hasMore, false);
    assert.ok(!item.calls.some(p => p.includes('/app/')));
  }
  const second = make();
  const result = await second.query({ type: 'video|3' }, { offset: 12, seenIds: ['v:video/22'] });
  assert.deepEqual(second.calls, ['/videos?category=3&page=2', '/videos?category=3&page=3']);
  assert.deepEqual(result.items, []);
  assert.equal(result.hasMore, false);
  assert.equal((await make().query([])).items[0].id, '11');
  assert.equal((await make().api.category({ id: 'cat:newest' })).items[0].id, '11');
  for (const filters of [['video|1', 'ai|hot'], ['legacy|'], ['ai|unknown'], ['video|3&page=2']]) {
    const invalid = make();
    assert.deepEqual((await invalid.query(filters)).items, []);
    assert.deepEqual(invalid.calls, []);
  }
});

test('large directories keep the last valid item, disallow reserved IDs and preserve source order', async () => {
  const tags = Array.from({ length: 512 }, (_, i) => '标签' + i);
  const html = ['__filter', ...tags, tags[10]].map(t => '<a href="/ft/dramas/' + t + '">' + t + '</a>').join('');
  const make = () => fixture('moboreels', path => {
    if (path === '/ft/dramas') return html;
    assert.equal(path, '/ft/dramas/' + tags.at(-1));
    return cards('moboreels', '末项', 2);
  });
  const options = rowItems(await make().api.filterPanel());
  assert.deepEqual(options.map(i => i.id), tags);
  assert.equal((await make().query([options.at(-1).id])).items[0].title, '末项');
  await closed(make, ['__filter']);
  const long = '长'.repeat(90) + '-XYZ';
  const flex = () => fixture('flextv', path => {
    if (path === '/tc/dramas/all-dramas') return '<a href="/tc/dramas/' + long + '">长标识</a>';
    assert.equal(path, '/tc/dramas/' + long);
    return cards('flextv', '长标识', 1);
  });
  assert.equal(rowItems(await flex().api.filterPanel())[0].id, long);
  assert.equal((await flex().query([long])).items[0].title, '长标识');
});

test('continuation crosses one fully repeated page and stops on a repeating or empty feed', async () => {
  function make(mode) {
    return fixture('moboreels', path => {
      if (path === '/ft/dramas') return '<a href="/ft/dramas/题材">题材</a>';
      const page = Number(path.match(/\/page\/(\d+)$/)?.[1] || 1);
      if (mode === 'empty') return '<main></main>';
      const id = mode === 'repeat' || page === 2 ? 1 : page;
      return '<a href="/drama/剧-' + id + '">合成</a><a href="/page/' + (page + 1) + '">下页</a>';
    });
  }
  const args = { page: 2, offset: 12, seenIds: ['剧-1'] };
  const next = await make('overlap').query(['题材'], args);
  assert.deepEqual(next.items.map(i => i.id), ['剧-3']);
  assert.equal(next.nextOffset, 36);
  assert.ok(next.hasMore);
  const after = await make('overlap').query(['题材'], { page: 3, offset: next.nextOffset });
  assert.equal(after.items[0].id, '剧-4');
  for (const mode of ['empty', 'repeat']) {
    const { query, calls } = make(mode);
    const result = await query(['题材'], args);
    assert.deepEqual(result.items, []);
    assert.equal(result.hasMore, false);
    assert.equal(calls.length, mode === 'empty' ? 2 : 3);
  }
  const invalid = make('empty');
  for (const arg of [{ page: 0 }, { page: -1 }, { offset: -12 }, { offset: 2 ** 32 }]) {
    await assert.rejects(invalid.query([], arg), { code: 'E_PARSE' });
  }
  assert.deepEqual(invalid.calls, []);
});
