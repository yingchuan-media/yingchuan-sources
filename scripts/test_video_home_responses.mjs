import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';

// Only the packaged entry point runs. Every HTTP route below serves synthetic text.
const sites = {
  acfun: {
    path: '/rest/pc-direct/rank/channel', category: 'DAY',
    wrap: rankList => ({ result: 0, rankList }),
    row: { dougaId: 42, title: 'Sample', status: 2, contentType: 2 }, id: '42',
  },
  blender: {
    path: '/api/v1/videos', category: '-views',
    wrap: data => ({ data, total: 1 }),
    row: { uuid: 'sample', name: 'Sample', isLocal: true, licence: { id: 1, label: 'CC' },
      privacy: { id: 1 } }, id: 'sample',
    extra: { '/api/v1/videos/categories': { 7: 'Sample category' } },
  },
  cctv: {
    path: '/NewVideo/getVideoListByColumn', category: 'news',
    wrap: list => ({ data: { list, total: 1 } }),
    row: { guid: 'a'.repeat(32), title: 'Sample' }, id: 'a'.repeat(32),
    extra: { '/lanmu/columnSearch': { response: { docs: [], numFound: 0 } } },
  },
  cinema: {
    path: '/rexxar/api/v2/subject/recent_hot/movie', category: 'movie:hot',
    wrap: items => ({ items, total: 1 }),
    row: { id: '42', title: 'Sample' }, id: 'db:movie:42',
  },
  eporner: {
    path: '/api/v2/video/search/', category: 'latest',
    wrap: videos => ({ videos, total_pages: 1 }),
    row: { id: 'abc42', title: 'Sample' }, id: 'abc42',
  },
  jianpian: {
    path: '/api/v2/settings/homeCategory', category: 'channel:1',
    wrap: data => ({ code: 1, data }),
    row: { id: 42, title: 'Sample' }, id: 'v:42',
    extra: {
      '/api/weekRank/options': { code: 1, data: [{ category_id: 1, name: 'Rank' }] },
      '/api/dyTag/hand_data': { code: 1, data: {} },
      '/api/v2/settings/slideList': { code: 1, data: [] },
    },
  },
  nasa: {
    path: '/search', category: 'Artemis',
    wrap: items => ({ collection: { items, metadata: { total_hits: 1 } } }),
    row: { data: [{ nasa_id: 'X42', media_type: 'video', title: 'Sample' }] }, id: 'X42',
  },
};

function fixture(name, rows) {
  const { path, wrap, extra } = sites[name];
  if (name === 'jianpian') {
    return { ...extra, [path]: wrap([{ id: 1, name: 'Channel' }]),
      '/api/dyTag/list': wrap([{ id: 5, dataList: rows }]) };
  }
  return { ...extra, [path]: wrap(rows) };
}

function load(name) {
  const file = new URL('../plugins/video-' + name + '.ycplugin', import.meta.url);
  const { manifest, files } = JSON.parse(readFileSync(file, 'utf8'));
  const storage = new Map();
  let routes;
  const requests = [];
  async function get(url) {
    const path = new URL(url).pathname;
    requests.push(path);
    assert.ok(Object.hasOwn(routes, path), 'Unexpected request to ' + path);
    const route = routes[path];
    const value = typeof route === 'function' ? route(new URL(url)) : route;
    if (value instanceof Error) throw value;
    if (typeof value === 'number') return { status: value, body: '{bad' };
    return { status: 200, body: typeof value === 'string' ? value : JSON.stringify(value) };
  }
  const host = {
    storage, http: { get, request: ({ url }) => get(url) },
    error: (code, message) => Object.assign(new Error(message), { code }),
  };
  const source = files[manifest.entry].replace('export default', 'return');
  const api = runInNewContext('(function(){ "use strict";\n' + source + '\n})()', { host });
  return { storage, requests, async home(input) {
    routes = input;
    requests.length = 0;
    return structuredClone(await api.home({}));
  } };
}

const parseError = { code: 'E_PARSE', message: /\S/ };

function checkHome(name, result, expectedIds) {
  const { categories, ...page } = result;
  assert.equal(categories[0].id, sites[name].category);
  const paging = name === 'cinema' ? {} : name === 'eporner' ? { hasMore: false } : { page: 1, hasMore: false };
  assert.deepEqual({ ...page, items: page.items.map(item => item.id) }, { ...paging, items: expectedIds });
  for (const item of page.items) assert.equal(item.title, 'Sample');
}

for (const [name, { path, wrap, row, id }] of Object.entries(sites)) {
  test(name + ' rejects bad JSON and missing or mistyped lists, then recovers', async () => {
    const { home, storage } = load(name);
    const valid = fixture(name, [row]);
    for (const bad of ['{bad', '', '  ', null, undefined, 'false', [], {}, wrap(undefined), wrap(null), wrap({}), wrap('[]')]) {
      await assert.rejects(home({ ...valid, [path]: bad }), parseError, JSON.stringify(bad));
      assert.equal(storage.size, 0, 'invalid responses must not cache a successful route');
    }
    checkHome(name, await home(valid), [id]);
  });

  test(name + ' keeps empty pages and valid cards next to null rows', async () => {
    const { home } = load(name);
    checkHome(name, await home(fixture(name, [])), []);
    checkHome(name, await home(fixture(name, [null, row])), [id]);
  });

  test(name + ' preserves HTTP and host errors before parsing', async () => {
    const { home, requests } = load(name);
    for (const status of [401, 403, 429, 503]) {
      await assert.rejects(home({ [path]: status }), { code: 'E_HTTP' });
      if (status !== 503) assert.equal(requests.length, 1);
    }
    for (const code of ['E_NETWORK', 'E_PERMISSION', 'E_LOGIN_REQUIRED', 'E_CF_REQUIRED']) {
      const error = Object.assign(new Error('synthetic'), { code });
      await assert.rejects(home({ [path]: error }), e => e === error);
      if (code !== 'E_NETWORK') assert.equal(requests.length, 1);
    }
  });
}

function cctvPages(secondPage) {
  return {
    ...fixture('cctv', [sites.cctv.row]),
    '/lanmu/columnSearch'(url) {
      const page = Number(url.searchParams.get('p'));
      if (page === 2) return secondPage;
      assert.equal(page, 1);
      const column = { column_name: 'One', column_website: 'https://tv.cctv.com/lm/one/' };
      return { response: { docs: [null, column, column], numFound: 200 } };
    },
  };
}

test('CCTV keeps available columns and homepage items when the next page is temporarily offline', async () => {
  const { home, requests } = load('cctv');
  for (const failure of [new Error('offline'), ...['E_NETWORK', 'E_TIMEOUT'].map(code =>
    Object.assign(new Error('synthetic'), { code })), 408, 503]) {
    const result = await home(cctvPages(failure));
    checkHome('cctv', result, [sites.cctv.id]);
    assert.deepEqual(result.categories.map(c => c.id), ['news', 'column:lm/one']);
    assert.deepEqual(requests, [sites.cctv.path, '/lanmu/columnSearch', '/lanmu/columnSearch']);
  }
  const next = { column_name: 'Two', column_website: 'https://tv.cctv.com/lm/two/' };
  const recovered = await home(cctvPages({ response: { docs: [next], numFound: 200 } }));
  assert.deepEqual(recovered.categories.map(c => c.id), ['news', 'column:lm/one', 'column:lm/two']);
});

test('CCTV cannot use the built-in news entry to mask an unavailable first column page', async () => {
  const { home } = load('cctv');
  const input = fixture('cctv', [sites.cctv.row]);
  for (const failure of [new Error('offline'), Object.assign(new Error('synthetic'), { code: 'E_NETWORK' }), 503]) {
    await assert.rejects(home({ ...input, '/lanmu/columnSearch': failure }),
      failure instanceof Error ? e => e === failure : { code: 'E_HTTP' });
  }
});

test('CCTV propagates malformed responses and access denials even after valid columns', async () => {
  const { home } = load('cctv');
  for (const bad of [null, '', '{bad', {}, { response: { docs: null } }]) {
    await assert.rejects(home(cctvPages(bad)), parseError);
  }
  for (const status of [401, 403, 429]) {
    await assert.rejects(home(cctvPages(status)), { code: 'E_HTTP' });
  }
  for (const code of ['E_PERMISSION', 'E_LOGIN_REQUIRED', 'E_CF_REQUIRED', 'E_INTERNAL']) {
    const error = Object.assign(new Error('synthetic'), { code });
    await assert.rejects(home(cctvPages(error)), e => e === error);
  }
});

test('Cinema caches only the validated fallback and keeps it after a bad response', async () => {
  const { home, storage } = load('cinema');
  const { path, wrap, row, id } = sites.cinema;
  const hosts = [];
  checkHome('cinema', await home({ [path](url) {
    hosts.push(url.hostname);
    return hosts.length === 1 ? { items: null } : wrap([row]);
  } }), [id]);
  assert.equal(hosts.length, 2);
  assert.notEqual(hosts[0], hosts[1]);
  const cached = structuredClone(storage);
  assert.equal(cached.size, 1);
  await assert.rejects(home({ [path]: '{bad' }), parseError);
  assert.deepEqual(structuredClone(storage), cached);
  checkHome('cinema', await home({ [path](url) {
    assert.equal(url.hostname, hosts[1]);
    return wrap([]);
  } }), []);
});

test('AcFun and Jianpian distinguish upstream failures from empty lists', async () => {
  await assert.rejects(load('acfun').home({ [sites.acfun.path]: { result: 403, rankList: [] } }), { code: 'E_HTTP' });
  await assert.rejects(load('jianpian').home({ [sites.jianpian.path]: { code: 0, data: [] } }), { code: 'E_HTTP' });
});

test('Jianpian needs navigation to resolve a channel, but that channel may have no content', async () => {
  const { home } = load('jianpian');
  const { path, wrap } = sites.jianpian;
  const empty = { ...fixture('jianpian', []), '/api/dyTag/list': wrap([]) };
  for (const value of [wrap([]), wrap([null]), wrap([{}]), { data: [] }, { code: true, data: [] }]) {
    await assert.rejects(home({ ...empty, [path]: value }), parseError);
  }
  checkHome('jianpian', await home(empty), []);
});

for (const [name, path, bad] of [
  ['blender', '/api/v1/videos/categories', []],
  ['cctv', '/lanmu/columnSearch', { response: { docs: null } }],
  ['jianpian', '/api/weekRank/options', { code: 1, data: [{}] }],
  ['jianpian', '/api/dyTag/list', { code: 1, data: [{ id: 5, dataList: {} }] }],
  ['jianpian', '/api/dyTag/hand_data', { code: 1, data: { 5: {} } }],
  ['jianpian', '/api/v2/settings/slideList', { code: 1, data: null }],
]) {
  test(name + ' validates secondary home response ' + path, async () => {
    const { home } = load(name);
    const valid = fixture(name, [sites[name].row]);
    for (const value of [bad, null, '{bad', '']) {
      await assert.rejects(home({ ...valid, [path]: value }), parseError);
    }
    const denied = Object.assign(new Error('synthetic'), { code: 'E_PERMISSION' });
    await assert.rejects(home({ ...valid, [path]: denied }), e => e === denied);
    checkHome(name, await home(valid), [sites[name].id]);
  });
}
