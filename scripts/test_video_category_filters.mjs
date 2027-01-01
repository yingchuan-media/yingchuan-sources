// Offline fixtures only. Every invocation runs the installed main.js in a new VM
// with no fetch, filesystem, user settings, login state or real HTTP transport.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { Script } from 'node:vm';
import { sharedFilterCode } from './sync_video_category_filters.mjs';

const columns = {
  '91porn': 'top hot rf tf md top&m=-1 ori long longer hd mf',
  fcjav: 'latest reducing-mosaic uncensored-leaked amateur av-idol big-tits beautiful-girl',
  hqporner: 'new top week month',
  jable: 'latest new hot-today hot-week hot-month hot zh-sub uncensored',
  missav: 'today-hot weekly-hot monthly-hot chinese-subtitle release new uncensored-leak fc2 siro madou',
  playav: '21 22 20 23 24',
  pornhub: 'hot new week rated',
  redtube: 'hot viewed top',
  xnxx: 'today best hits',
  xvideos: 'new best',
  youporn: 'home rated viewed',
  '911bl': 'home alpha beta',
  thdh: 't71 t72',
  javgg: 'latest trending genres:17 dtcast:18 categories:19 html_genre:alpha html_star:beta html_tag:gamma html_nav:featured',
};
const compound = ['eporner', 'hanime1', 'javct'];
const scripts = new Map();
const syntheticIds = new Map();

function script(name) {
  if (!scripts.has(name)) {
    const url = new URL('../plugins/video-' + name + '.ycplugin', import.meta.url);
    const { manifest, files } = JSON.parse(readFileSync(url, 'utf8'));
    const code = files[manifest.entry];
    assert.equal(manifest.adult, true);
    assert.equal(manifest.capabilities.filter(x => x === 'filterPanel').length, 1);
    assert.equal(manifest.integrity.files[manifest.entry],
      'sha256-' + createHash('sha256').update(code).digest('base64'));
    assert.ok(code.includes(sharedFilterCode(name)));
    scripts.set(name, new Script(code.replace('export default', 'globalThis.api =') + '\n;api', { filename: name }));
  }
  return scripts.get(name);
}

function card(name, n) {
  switch (name) {
    case 'fcjav': return `<div class="ml-item"><a href="/v/${n}">Sample</a></div>`;
    case 'javct': return `<div class="card"><a href="/v/${n}">Sample</a></div>`;
    case 'hanime1': return `<div class="video-item-container"><a href="/watch?v=${n}"></a><div class="title">Sample</div></div>`;
    case 'hqporner': return `<section class="box feature"><a href="/hdporn/${n}-sample.html">Sample</a></section>`;
    case 'jable': return `<div class="video-img-box"><a href="/videos/${n}/"></a><h6>Sample</h6><p class="sub-title"></p></div>`;
    case 'javgg': return `<article><h3><a href="/jav/${n}/">Sample</a></h3></article>`;
    case 'missav': return `<div class="thumbnail"><a href="/cn/${n}"></a><div class="my-2"><a>Sample</a></div></div>`;
    case 'playav': return `<div class="thumbnail"><a href="/v/${n}/sid/1/nid/1/" class="text-nord">Sample</a></div>`;
    case 'pornhub': return `<div data-video-vkey="${n}" title="Sample"></div>`;
    case 'redtube': return `<div class="video_block_wrapper"><a href="/${n}" class="video-title-text">Sample</a></div>`;
    case 'thdh': return `<a href="/index.php/vod/detail/id/${n}.html"><div class="module-item-title">Sample</div></a>`;
    case 'xnxx':
    case 'xvideos': return `<div class="thumb-block"><a href="/video-${n}/sample" title="Sample"></a></div>`;
    case 'youporn': return `<div data-video-id="${n}" aria-label="Sample"></div>`;
    default: throw new Error(name);
  }
}

// The two host DOM parsers only need navigation, cards and next links here.
function documentFor(name, body, menu) {
  const { ids, more } = JSON.parse(body);
  const link = (href, text) => ({ attr: key => key === 'href' ? href : '', text: () => text });
  const cards = ids.map(n => ({
    attr: () => '', text: () => 'Sample ' + n,
    selectFirst(selector) {
      if (selector === 'a[href*="view_video"]') return link('/view_video.php?viewkey=' + n);
      if (selector === 'a[href*="/archives/"]') return link('/archives/' + n + '/');
      if (['bdi', 'h2.post-card-title', '.post-card-info'].includes(selector)) return link('', 'Sample ' + n);
      return null;
    },
  }));
  return {
    select(selector) {
      if (selector.includes('#navbar')) return (menu || ['alpha', 'beta', 'alpha', '..', '%2Fbad'])
        .map(slug => link('/category/' + slug + '/', 'Group'));
      if (selector === 'a') return more ? [link('?page=2')] : [];
      if (selector === (name === '911bl' ? 'article[itemtype*="BlogPosting"]' : 'article.vitem')) return cards;
      return [];
    },
    selectFirst: selector => more && selector === 'li.next a' ? link('/page/2/') : null,
  };
}

function fixture(name, options = {}) {
  const { empty, menu, adapter, denied, canonical } = options;
  const calls = [];
  const storage = new Map();
  function request(url) {
    const u = new URL(url);
    const path = u.pathname + u.search;
    calls.push(path);
    if (denied) return { status: 403, body: '' };
    if (!syntheticIds.has(path)) syntheticIds.set(path, String(30000 + syntheticIds.size));
    const ids = empty ? [] : ['20000', syntheticIds.get(path), '20000'];
    const more = !/(?:[?&](?:pg|page|from)=|\/pg-|\/page\/|\/|-)2(?:[/?&.]|$)/.test(path);
    const response = data => ({ status: 200, url, body: JSON.stringify(data) });
    if (name === '911bl' || name === '91porn') return response({ ids, more });
    if (name === 'eporner') return response({ videos: ids.map(id => ({ id, title: 'Sample' })), total_pages: 2 });
    if (name === 'javgg' && adapter) {
      return response({ class: (menu || [1, 23, 23]).map(type_id => ({ type_id, type_name: 'Group' })),
        list: ids.map(vod_id => ({ vod_id, vod_name: 'Sample' })), pagecount: 2 });
    }
    if (name === 'javgg' && path.startsWith('/wp-json/')) {
      const kind = u.pathname.split('/').at(-1);
      const id = { genres: 17, dtcast: 18, categories: 19 }[kind];
      assert.ok(id, path);
      const rows = [{ id, name: 'Group', link: u.origin + '/index/' + id + '/' }];
      if (menu) rows.push({ id: id + 10, name: 'Group', link: u.origin + '/index/' + (id + 10) + '/?group=A' });
      return response(rows);
    }
    let body = ' '.repeat(2100) + ids.map(n => card(name, n)).join('');
    if (name === 'javgg') {
      body += menu ? menu.map(id => `<a href="/genres/${id}/">A</a>`).join('') :
        '<a href="/genres/alpha/">A</a><a href="/dtcast/beta/">B</a><a href="/tag/gamma/">C</a>' +
        '<a href="/featured/">D</a><a href="/tag/%2Fbad/">Bad</a>';
      body += more ? 'Page 1 of 2' : 'Page 2 of 2';
    } else if (name === 'thdh' && path.includes('/index/home/')) {
      body += (menu || [71, 72, 71]).map(n => `<a href="/index.php/vod/type/id/${n}.html">Group</a>`).join('');
    } else if (more) {
      if (name === 'thdh') body += `<a href="${path.replace('.html', '/page/2.html')}">Next</a>`;
      else if (name === 'javct' && u.search) body += `<a href="${u.pathname}/pg-2${u.search}">Next</a>`;
      else body += '<a href="/pg-2">Next</a><a href="/page/2/?page=2&from=2">Next</a>';
    }
    return { status: 200, body, url: canonical ? u.origin + u.pathname : url };
  }
  const host = {
    http: { get: request, request: arg => request(arg.url) },
    html: { parse: body => documentFor(name, body, menu) },
    url: { resolve: (base, path) => new URL(path, base).href },
    settings: adapter ? { baseUrl: 'https://fixture.invalid/api.php/provide/vod' } : {},
    storage: { get: key => storage.get(key), set: (key, value) => storage.set(key, value) },
    error: (code, message) => Object.assign(new Error(message), { code }),
  };
  return { calls, api: script(name).runInNewContext({ host }) };
}

async function query(name, filters, args = {}, options = {}) {
  const { api, calls } = fixture(name, options);
  const result = await api.category({ id: '__filter', filters, ...args });
  return { ...structuredClone(result), path: calls.at(-1), calls };
}

async function panel(name, genre = '', options) {
  const { api } = fixture(name, options);
  const { rows } = structuredClone(await api.filterPanel({ genre }));
  const seen = new Set();
  for (const row of rows) {
    assert.equal(row.selectType, 2);
    assert.ok(row.type && row.name && row.items.length > 0 && row.items.length <= 512);
    for (const { id, name: label } of row.items) {
      assert.ok(id && id !== 'all' && id.length <= 256 && label && label.length <= 40);
      assert.ok(!seen.has(id), id);
      seen.add(id);
    }
  }
  return Object.fromEntries(rows.map(row => [row.type, row.items.map(o => o.id)]));
}

function checkFirst(first) {
  assert.equal(first.page, 1);
  assert.equal(first.nextOffset, 12);
  assert.equal(first.hasMore, true, first.path);
  assert.equal(first.items.length, 2, first.path);
  assert.notEqual(first.items[0].id, first.items[1].id);
}

async function checkColumn(name, options = {}) {
  const ids = options.adapter ? ['1', '23'] : columns[name].split(' ');
  assert.deepEqual(await panel(name, '', options), { category: ids });
  const paths = new Set();
  for (const id of ids) {
    const first = await query(name, [id], { page: 1 }, options);
    checkFirst(first);
    assert.ok(!paths.has(first.path), first.path);
    paths.add(first.path);
    // Compare both pages with the pre-existing, unfiltered category transport.
    const { api, calls } = fixture(name, options);
    await api.filterPanel({ genre: '' });
    const direct = await api.category({ id, page: 1 });
    assert.equal(first.path, calls.at(-1), id);
    assert.equal(first.items[1].id, direct.items[1].id);
    const second = await query(name, { category: id }, {
      offset: 12, cursor: 'ignored', sessionId: 'synthetic', seenIds: first.items.map(x => x.id),
    }, options);
    await api.category({ id, page: 2 });
    assert.equal(second.path, calls.at(-1), id);
    assert.notEqual(second.path, first.path);
    assert.equal(second.page, 2);
    assert.equal(second.nextOffset, 24);
    assert.equal(second.items.length, 1);
    assert.equal(second.hasMore, ['xnxx', 'xvideos'].includes(name));
    const desktop = await query(name, [id, id], { page: 2 }, options);
    assert.equal(desktop.path, second.path);
    assert.equal(desktop.items[1].id, second.items[0].id);
  }
  const reset = await query(name, [], {}, options);
  assert.equal(reset.path, paths.values().next().value);
  assert.equal((await query(name, { genre: ids[1] }, {}, options)).path, [...paths][1]);
}

for (const name of Object.keys(columns)) {
  test(name + ' maps each column to the original category on fresh pages', () => checkColumn(name));
}

for (const name of [...Object.keys(columns), ...compound]) {
  test(name + ' resets, deduplicates, stops on empty and rejects stale or conflicting picks', async () => {
    const first = await query(name, []);
    checkFirst(first);
    for (const filters of [{}, ['all'], undefined]) {
      assert.equal((await query(name, filters)).path, first.path);
    }
    const duplicate = await query(name, [], { seenIds: first.items.map(x => x.id) });
    const empty = await query(name, [], {}, { empty: true });
    for (const result of [duplicate, empty]) {
      assert.deepEqual(result.items, []);
      assert.equal(result.hasMore, false);
    }
    const rows = await panel(name);
    const choices = Object.values(rows).find(opts => opts.length >= 2);
    for (const bad of [['https://fixture.invalid/x'], ['../x'], ['__proto__'], ['deleted'],
      choices.slice(0, 2), { missing: choices[0] }, { category: { id: choices[0] } }]) {
      const result = await query(name, bad);
      assert.deepEqual(result.items, []);
      assert.equal(result.hasMore, false);
      // A fresh dynamic index may be needed. Never pass the value as a route.
      if (!['911bl', 'thdh', 'javgg'].includes(name)) assert.equal(result.calls.length, 0);
      assert.ok(!result.calls.some(p => p.includes('fixture.invalid') || p.includes('deleted') || p.includes('__proto__')));
    }
    await assert.rejects(query(name, [], {}, { denied: true }), e => !!e.code);
  });
}

async function checkCombination(name, selected, expected, options = {}) {
  const first = await query(name, Object.values(selected).reverse(), { page: 1 }, options);
  checkFirst(first);
  const second = await query(name, selected, { offset: first.nextOffset, seenIds: first.items.map(i => i.id) }, options);
  assert.equal(second.page, 2);
  assert.equal(second.items.length, 1);
  assert.equal(second.hasMore, false);
  assert.notEqual(first.path, second.path);
  for (const { page, path } of [first, second]) {
    const url = new URL(path, 'https://fixture.invalid');
    expected(url.pathname, Object.fromEntries(url.searchParams), page);
    assert.equal(url.searchParams.size, new Set(url.searchParams.keys()).size);
  }
  return first.path;
}

test('eporner combines the existing query presets and all five orders', async () => {
  const orders = { latest: 'latest', week: 'top-weekly', month: 'top-monthly', popular: 'most-popular', rated: 'top-rated' };
  assert.deepEqual(await panel('eporner'), { quality: ['hd'], sort: Object.keys(orders) });
  const paths = new Set();
  for (const quality of ['', 'hd']) {
    for (const [sort, order] of Object.entries(orders)) {
      const path = await checkCombination('eporner', { quality, sort }, (pathname, params, page) => {
        assert.equal(pathname, '/api/v2/video/search/');
        assert.equal(params.query, quality ? '1080p' : 'all');
        assert.equal(params.order, order);
        assert.equal(params.page, String(page));
      });
      paths.add(path);
    }
  }
  assert.equal(paths.size, 10);
});

test('hanime1 combines type, subtitle and order, independent of selection order', async () => {
  const types = { hentai: '裏番', short: '泡麵番', '3dcg': '3DCG' };
  const sorts = { 'new-release': '最新上市', 'new-upload': '最新上傳', day: '本日排行', week: '本週排行', month: '本月排行' };
  const paths = new Set();
  for (const genre of ['', ...Object.keys(types)]) {
    assert.deepEqual(await panel('hanime1', genre), {
      genre: Object.keys(types), tag: ['zh-sub'], sort: Object.keys(sorts),
    });
    for (const tag of ['', 'zh-sub']) {
      for (const [sort, label] of Object.entries(sorts)) {
        paths.add(await checkCombination('hanime1', { genre, tag, sort }, (pathname, params, page) => {
          assert.equal(pathname, '/search');
          assert.equal(params.genre, types[genre]);
          assert.equal(params['tags[]'], tag ? '中文字幕' : undefined);
          assert.equal(params.sort, label);
          assert.equal(params.page, page === 1 ? undefined : '2');
        }));
      }
    }
  }
  assert.equal(paths.size, 40);
});

test('javct only advertises supported sort pairs and retains sort in canonical page links', async () => {
  const genres = ['censored', 'subtitle', 'uncensored', 'amateur'];
  const paths = new Set();
  for (const genre of genres) {
    const sorts = genres.indexOf(genre) < 2 ? ['default', 'hot'] : [];
    assert.deepEqual(await panel('javct', genre), { genre: genres, ...(sorts.length ? { sort: sorts } : {}) });
    for (const sort of sorts.length ? sorts : ['']) {
      paths.add(await checkCombination('javct', { genre, sort }, (pathname, params, page) => {
        assert.equal(pathname, '/' + genre + (page === 2 ? '/pg-2' : ''));
        assert.equal(params.sort, sort === 'hot' ? 'most-viewed' : undefined);
      }, { canonical: true }));
    }
    if (!sorts.length) {
      const stale = await query('javct', ['hot', genre]);
      assert.deepEqual(stale.items, []);
      assert.deepEqual(stale.calls, []);
    }
  }
  assert.equal(paths.size, 6);
});

test('javgg rebuilds taxonomy, HTML and gateway indexes without a prior home call', async () => {
  await checkColumn('javgg', { adapter: true });
  for (const [id, path] of Object.entries({
    'genres:17': '/index/17/', 'dtcast:18': '/index/18/', 'categories:19': '/index/19/',
    'html_genre:alpha': '/genres/alpha/', 'html_star:beta': '/dtcast/beta/',
    'html_tag:gamma': '/tag/gamma/', 'html_nav:featured': '/featured/',
  })) {
    assert.equal((await query('javgg', [id])).path, path);
    assert.equal((await query('javgg', [id], { page: 2 })).path, path + 'page/2/');
  }
  for (const id of ['categories:999', 'html_genre:missing', 'html_nav:../other']) {
    const result = await query('javgg', [id]);
    assert.deepEqual(result.items, []);
    assert.ok(result.calls.every(p => p === '/jav/' || p.startsWith('/wp-json/wp/v2/')));
  }
});

test('dynamic menus omit a lone option and invalidate vanished category bookmarks', async () => {
  for (const [name, adapter] of [['thdh', false], ['javgg', true]]) {
    for (const menu of [[], [1, 1]]) assert.deepEqual(await panel(name, '', { adapter, menu }), {});
    assert.deepEqual((await query(name, [name === 'thdh' ? 't71' : '23'], {}, { menu: [1, 2], adapter })).items, []);
  }
  const fallback = await panel('911bl', '', { menu: [] });
  assert.ok(fallback.category.includes('home') && fallback.category.includes('jrgb'));
  assert.deepEqual((await query('911bl', ['beta'], {}, { menu: ['alpha'] })).items, []);
});

test('long dynamic menus keep distinct IDs with equal labels in source order', async () => {
  const ids = Array.from({ length: 512 }, (_, i) => String(i + 100));
  const menu = [ids[0], '7'.repeat(257), ...ids, '900'];
  for (const [name, adapter, prefix] of [['thdh', false, 't'], ['javgg', true, '']]) {
    const expected = ids.map(n => prefix + n);
    assert.deepEqual((await panel(name, '', { adapter, menu })).category, expected);
    for (const i of [100, 190, 511]) {
      const result = await query(name, [expected[i]], {}, { adapter, menu });
      checkFirst(result);
      assert.ok(result.path.endsWith(adapter ? '&t=' + ids[i] : '/id/' + ids[i] + '.html'));
    }
  }
  const max = 'a'.repeat(256);
  const opts = { menu: [max + 'b', max, ...ids] };
  assert.deepEqual((await panel('911bl', '', opts)).category, ['home', max, ...ids.slice(0, 510)]);
  assert.equal((await query('911bl', [max], {}, opts)).path, '/category/' + max + '/');
});

test('javgg filter index keeps taxonomy and HTML IDs even with identical labels, without changing home shelves', async () => {
  const options = { menu: Array.from({ length: 191 }, (_, i) => 'item' + i) };
  const { api } = fixture('javgg', options);
  const home = structuredClone(await api.home());
  assert.ok(home.categories.some(c => c.id === 'genres:17'));
  assert.ok(!home.categories.some(c => c.id === 'genres:27' || c.id === 'html_genre:item190'));
  const expected = ['latest', 'trending', 'genres:17', 'genres:27', 'dtcast:18', 'dtcast:28',
    'categories:19', 'categories:29', ...options.menu.map(id => 'html_genre:' + id)];
  assert.deepEqual((await panel('javgg', '', options)).category, expected);
  const cached = structuredClone(await api.filterPanel({ genre: '' }));
  assert.deepEqual(cached.rows[0].items.map(x => x.id), expected);
  assert.equal((await query('javgg', ['genres:27'], { page: 2 }, options)).path, '/index/27/page/2/?group=A');
  assert.equal((await query('javgg', ['html_genre:item190'], { page: 2 }, options)).path, '/genres/item190/page/2/');
});

test('911bl validates every built-in fallback against both original pages', async () => {
  const opts = { menu: [] };
  const ids = (await panel('911bl', '', opts)).category;
  for (const id of ids) {
    for (const page of [1, 2]) {
      const result = await query('911bl', [id], { page }, opts);
      const { api, calls } = fixture('911bl', opts);
      const direct = await api.category({ id, page });
      assert.equal(result.path, calls.at(-1));
      assert.equal(result.items[1].id, direct.items[1].id);
    }
  }
});

test('91porn deduplicates view keys across changed list URLs and keeps normal parse errors', async () => {
  const first = await query('91porn', ['long']);
  const seenIds = first.items.map(i => i.id + '&page=8');
  assert.deepEqual((await query('91porn', ['long'], { seenIds })).items, []);
  const { api } = fixture('91porn', { empty: true });
  await assert.rejects(api.category({ id: 'long', page: 1 }), { code: 'E_PARSE' });
});

test('compound defaults reproduce each original bookmarked category', async () => {
  for (const name of compound) {
    const { api } = fixture(name);
    const { categories } = await api.home();
    for (const { id } of categories) {
      const choices = name === 'javct' && id.endsWith('-hot') ? [id.slice(0, -4), 'hot'] : [id];
      for (const page of [1, 2]) {
        const result = await query(name, choices, { page });
        const direct = fixture(name);
        await direct.api.category({ id, page });
        assert.equal(result.path, direct.calls.at(-1));
      }
    }
  }
});
