import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

function failure(code, message = 'Example failure') {
  return Object.assign(new Error(message), { code });
}

// Douyin and Kanju are tested at the data boundary. Their real transports are never called.
function load(name, answer) {
  const { manifest, files } = JSON.parse(readFileSync(new URL('../plugins/' + name + '.ycplugin', import.meta.url)));
  const calls = [], warnings = [];
  const host = {
    error: failure, storage: new Map(), settings: {},
    log: (...args) => warnings.push(args),
    http: { request: async ({ url }) => {
      assert.equal(name, 'music-catalog');
      const u = new URL(url);
      assert.match(u.pathname, /search|musicu/i);
      return probe(u.hostname);
    } },
  };
  async function probe(key) {
    calls.push(key);
    return answer(key, calls.length);
  }
  const inject = {
    'video-douyin': 'dyCall=async (method,path)=>probe(path);',
    'video-kanju': 'apiCall=async (method,path)=>probe(path);',
  }[name] || '';
  const code = files[manifest.entry].replace('export default', inject + '\nreturn');
  const api = runInNewContext('(function(){' + code + '})()', { host, probe });
  return { api, calls, warnings };
}

const search = api => api.search({ keyword: 'example', limit: 12 });
function music(host, filled = false) {
  const items = row => filled ? [row] : [];
  const data = {
    'music.163.com': { result: { songs: items({ id: 101, name: 'Example A' }) } },
    'u.y.qq.com': { req: { data: { body: { song: { list: items({ mid: '102', name: 'Example B' }) } } } } },
    'songsearch.kugou.com': { data: { lists: items({ FileHash: '103', SongName: 'Example C' }) } },
    'beta-luna.douyin.com': { result_groups: [{ data: items({ entity: { track: { id: '104', name: 'Example D' } } }) }] },
  };
  assert.ok(data[host], host);
  return { status: 200, body: data[host] };
}

test('music search reports all failures, rejects error bodies, and stops redundant requests', async () => {
  for (const [status, code] of [[0, 'E_NETWORK'], [401, 'E_LOGIN_REQUIRED'], [403, 'E_PERMISSION'],
    [429, 'E_RATE_LIMIT'], [503, 'E_HTTP'], [200, 'E_PARSE']]) {
    const { api, calls } = load('music-catalog', h => {
      if (!status) throw failure('E_NETWORK');
      return { status, body: status === 200 ? '{bad' : music(h, true).body };
    });
    await assert.rejects(search(api), { code });
    assert.equal(calls.length, 4);
    assert.equal(new Set(calls).size, 4);
  }
});

test('music search retains successful providers and the normal interleaving order', async () => {
  const { api } = load('music-catalog', h => {
    if (h === 'music.163.com') throw failure('E_NETWORK');
    if (h === 'songsearch.kugou.com') return { status: 403, body: {} };
    return music(h, true);
  });
  assert.equal((await search(api)).items.map(i => i.id).join(','), '102,104');
  const all = load('music-catalog', h => music(h, true));
  assert.equal((await search(all.api)).items.map(i => i.id).join(','), '101,102,103,104');
});

test('music search distinguishes explicit empty arrays from missing collections and blank input', async () => {
  const { api, calls } = load('music-catalog', h => music(h));
  assert.equal((await api.search({ keyword: '  ' })).items.length, 0);
  assert.equal(calls.length, 0);
  assert.equal((await search(api)).items.length, 0);
  assert.equal(calls.length, 4);
  await assert.rejects(search(load('music-catalog', () => ({ status: 200, body: {} })).api), { code: 'E_PARSE' });
  const mixed = load('music-catalog', h => {
    if (h === 'music.163.com') return music(h);
    throw failure('E_TIMEOUT');
  });
  assert.equal((await search(mixed.api)).items.length, 0);
});

test('music search surfaces a login prompt when there are no usable results', async () => {
  const { api } = load('music-catalog', h => {
    if (h === 'u.y.qq.com') throw failure('E_LOGIN_REQUIRED');
    return music(h);
  });
  await assert.rejects(search(api), { code: 'E_LOGIN_REQUIRED' });
});

const feed = (...ids) => ({ status_code: 0, aweme_list: ids.map(aweme_id => ({ aweme_id, desc: 'Example ' + aweme_id })) });
test('Douyin distinguishes both failures, invalid feeds and genuine empty categories', async () => {
  for (const [response, code] of [[null, 'E_NETWORK'], [{}, 'E_PARSE'], [{ status_code: 1, aweme_list: [] }, 'E_HTTP']]) {
    const { api, calls } = load('video-douyin', () => {
      if (!response) throw failure('E_NETWORK');
      return response;
    });
    await assert.rejects(api.home(), { code });
    assert.ok(calls.length <= 2);
  }
  const { api } = load('video-douyin', () => feed());
  const page = await api.home();
  assert.equal(page.items.length, 0);
  assert.ok(page.categories.some(c => c.id === 'pick:0' && c.isHome));
  assert.equal((await api.category({ id: 'feed:recommend' })).items.length, 0);
});

test('Douyin never retries a refusal, verification, login prompt or rate limit', async () => {
  for (const code of ['E_LOGIN_REQUIRED', 'E_PERMISSION', 'E_CF_REQUIRED', 'E_RATE_LIMIT', 'E_HTTP']) {
    const { api, calls } = load('video-douyin', () => { throw failure(code, 'HTTP 403'); });
    await assert.rejects(api.home(), { code });
    assert.equal(calls.length, 1);
  }
  const second = load('video-douyin', (_, n) => {
    if (n === 1) return feed();
    throw failure('E_PERMISSION');
  });
  await assert.rejects(second.api.home(), { code: 'E_PERMISSION' });
});

test('Douyin keeps partial results, selects a working tab and deduplicates old normal feeds', async () => {
  const backup = load('video-douyin', (_, n) => {
    if (n === 1) throw failure('E_TIMEOUT');
    return feed('2');
  });
  const page = await backup.api.home();
  assert.equal(page.items[0].id, '2');
  assert.ok(page.categories.some(c => c.id === 'feed:recommend' && c.isHome));
  const partial = load('video-douyin', (_, n) => {
    if (n === 1) return feed('1');
    throw failure('E_LOGIN_REQUIRED');
  });
  assert.equal((await partial.api.home()).items[0].id, '1');
  assert.ok(partial.warnings.length);
  const both = load('video-douyin', (_, n) => n === 1 ? feed('1', '2') : feed('2', '3'));
  assert.equal((await both.api.home()).items.map(i => i.id).join(','), '1,2,3');
});

test('Kanju propagates exhausted upstream and access errors without another home request', async () => {
  for (const [status, code] of [[0, 'E_NETWORK'], [401, 'E_LOGIN_REQUIRED'], [403, 'E_PERMISSION'],
    [429, 'E_RATE_LIMIT'], [503, 'E_HTTP'], [200, 'E_PARSE']]) {
    const { api, calls } = load('video-kanju', () => {
      if (!status) throw failure('E_NETWORK');
      return { status, json: {} };
    });
    await assert.rejects(api.home(), { code });
    assert.deepEqual(calls, ['/v1/feed/home']);
  }
});

test('Kanju keeps useful tabs on a valid empty page and retains deduplicated cards', async () => {
  for (const cards of [[], [{ id: '1', title: 'Example' }, { id: '1', title: 'Example' }]]) {
    const { api } = load('video-kanju', () => ({ status: 200, json: { sections: cards.length ? [{ cards }] : [] } }));
    const page = await api.home();
    assert.ok(page.categories.some(c => c.id === 'series'));
    assert.equal(page.items.length, cards.length ? 1 : 0);
  }
});
