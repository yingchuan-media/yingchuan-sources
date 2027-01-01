import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';

function category(name, id, fixture = {}) {
  const path = new URL('../plugins/' + name + '.ycplugin', import.meta.url);
  const {manifest, files} = JSON.parse(readFileSync(path, 'utf8'));
  const load = new Function('host', files[manifest.entry].replace('export default', 'return'));
  return async (body, {status = 200, calls = 1, error, page} = {}) => {
    const requests = [];
    const get = async url => {
      const u = new URL(url);
      requests.push(u);
      if (requests.length === 2 && page !== undefined) return {status: 200, body: page};
      if (body instanceof Error) throw body;
      return {status, body: typeof body === 'string' ? body : JSON.stringify(body)};
    };
    // Synthetic local state keeps rank tests on the catalogue endpoint only.
    const device = {device_id: '1000000000001', iid: '1000000000002', cdid: 'test', openudid: 'test'};
    const plugin = load({
      error: (code, message) => Object.assign(new Error(message), {code}),
      storage: new Map([['hg.device.v1', device]]),
      http: {get, request: opts => get(opts.url)},
      url: {resolve: (base, path) => new URL(path, base).href},
      log() {},
      ...fixture,
    });
    const result = plugin.category({id, page: 1});
    if (error) await assert.rejects(result, {code: error, message: /\S/});
    const value = error ? undefined : await result;
    assert.equal(requests.length, calls);
    for (const url of requests) {
      assert.equal(url.protocol, 'https:');
      assert.ok(manifest.permissions.http.includes(url.hostname));
      if (name === 'shortdrama-hongguo') assert.match(url.pathname, /\/bookmall\/cell\/change\//);
    }
    return value;
  };
}

async function errors(run, invalid, {calls = 1, networkCalls = calls, http = 'E_HTTP'} = {}) {
  for (const status of [403, 429, 503]) await run('{bad', {status, error: http, calls});
  await run(Object.assign(new Error('offline'), {code: 'E_NETWORK'}), {error: 'E_NETWORK', calls: networkCalls});
  for (const body of ['{"broken":', 'null', false, {}, ...invalid]) {
    await run(body, {error: 'E_PARSE', calls});
  }
}

for (const channel of [1, 60, 201, 58, 123, 59, 70, 68, 69, 125]) {
  test('AcFun channel:' + channel + ' distinguishes empty ranks, bad JSON and HTTP errors', async () => {
    const run = category('video-acfun', 'channel:' + channel);
    const rankList = [{dougaId: 123, title: '合成', status: 2, contentType: 2}];
    const result = await run({rankList}, {calls: 2});
    assert.deepEqual(result.items.map(item => item.id), ['123']);
    assert.deepEqual((await run({rankList: []}, {calls: 2})).items, []);
    await errors(run, ['', {rankList: {}}]);
  });
}

for (let n = 0; n < 10; n++) {
  test('Xinhua m' + n + ' distinguishes empty articles, bad JSON and HTTP errors', async () => {
    const run = category('video-xinhua', 'm' + n);
    const id = '20250101/' + 'a'.repeat(32);
    const result = await run([{publishUrl: '/video/' + id + '/c.html', title: '合成'}]);
    assert.deepEqual(result.items.map(item => item.id), [id]);
    assert.deepEqual((await run([])).items, []);
    await errors(run, ['', {items: []}], {networkCalls: 2});
  });
}

const ranks = {
  all: ['recommend', 'hot_search', 'must_watch', 'followed', 'zhenguo', 'subscribe'],
  human: ['recommend', 'hot_search', 'must_watch', 'followed'],
  comic: ['recommend', 'hot_search'],
  ai: ['recommend', 'must_watch', 'followed', 'hot_search'],
};
for (const [genre, names] of Object.entries(ranks)) {
  for (const name of names) {
    const id = 'rank:' + genre + ':' + name;
    test('Hongguo ' + id + ' preserves long IDs and distinguishes bad rank data from empty pages', async () => {
      const run = category('shortdrama-hongguo', id);
      const rank = cell_data => ({code: 0, data: {cell_view: {cell_data}, has_more: true, next_offset: 7}});
      const video = {series_id: '7100000000000000001', title: '合成'};
      const body = JSON.stringify(rank([{video_data: [video]}])).replace('"7100000000000000001"', video.series_id);
      const result = await run(body);
      assert.deepEqual(result.items.map(item => item.id), [video.series_id]);
      assert.equal(result.nextOffset, 7);
      assert.equal(result.hasMore, true);
      const empty = await run(rank([]));
      assert.deepEqual(empty.items, []);
      assert.equal(empty.hasMore, false);
      await run('', {error: 'E_NETWORK', calls: 4});
      await run({code: 403}, {error: 'E_HTTP', calls: 4});
      await errors(run, [[], {data: null}], {calls: 4});
      for (const body of [{data: {}}, rank({}), rank([{video_data: {}}])]) {
        await run(body, {error: 'E_PARSE'});
      }
    });
  }
}

for (const id of ['genres:7', 'genres:4']) {
  test('JAVGG ' + id + ' validates the category link before fetching a page', async () => {
    const run = category('video-javgg', id);
    const entry = {link: '/genre/demo/'};
    const page = '<article><h3><a href="/jav/demo/">合成</a></h3></article>';
    const result = await run(entry, {calls: 2, page});
    assert.deepEqual(result.items.map(item => item.id), ['demo']);
    assert.deepEqual((await run(entry, {calls: 2, page: '<main></main>'})).items, []);
    await run({link: 'https://example.invalid/genre/demo/'}, {error: 'E_PERMISSION'});
    await errors(run, ['', [], {link: null}, {link: '  '}, {link: ['/genre/demo/']}], {http: 'E_NETWORK'});
  });
}

test('Kuaishou game:42 separates an empty room list from a damaged response', async () => {
  const run = category('live-kuaishou', 'game:42');
  const list = [1, 2, 3].map(n => ({type: 'live', author: {id: String(n), name: '合成' + n}, playUrls: [{}]}));
  const result = await run({data: {list, hasMore: true}});
  assert.deepEqual(result.items.map(item => item.id), ['1', '2', '3']);
  assert.equal(result.hasMore, true);
  assert.deepEqual(await run({data: {list: []}}), {items: [], page: 1, hasMore: false});
  await errors(run, ['', [], {data: null}, {data: {list: {}}}]);
});

test('Phoenix tv-330230 separates an empty channel from a damaged response', async () => {
  const run = category('video-ifeng', 'tv-330230');
  const channel = data => ({code: 0, data: {code: 1, total: 6, toIndex: 3, data}});
  const result = await run(channel([1, 2, 3].map(n => ({base62Id: 'Example' + n, title: '合成' + n}))));
  assert.deepEqual(result.items.map(item => item.id), ['Example1', 'Example2', 'Example3']);
  assert.equal(result.hasMore, true);
  assert.deepEqual(await run(channel([])), {items: [], page: 1, hasMore: false});
  await errors(run, ['', [], {code: 0, data: null}, channel({})]);
  const jsonp = category('video-ifeng', '27-95259-');
  await jsonp('getVideoStream(null)', {error: 'E_PARSE'});
  await jsonp('getVideoStream({"broken":)', {error: 'E_PARSE'});
});

for (const id of ['pos:CHANNEL_INDEX', 'pos:CHANNEL_DRAMA', 'pos:CHANNEL_MOVIE', 'filter:ALL', 'pos:US']) {
  test('Renren ' + id + ' classifies truncated plaintext JSON without retrying a denial', async () => {
    const run = category('video-renren', id, {
      storage: new Map([['rr_device_id', 'fixture-device-id']]),
      crypto: {hmac: () => 'fixture'},
    });
    const payload = rows => ({data: id === 'filter:ALL' ? rows : {sections: [{dramaList: rows}]}});
    const result = await run(payload([1, 2, 3].map(n => ({id: String(n), title: '合成' + n}))));
    assert.deepEqual(result.items.map(item => item.id), ['1', '2', '3']);
    assert.deepEqual((await run(payload([]))).items, []);
    for (const body of ['{"broken":', ' [ {"id":']) await run(body, {error: 'E_PARSE'});
    await run('{bad', {status: 403, error: 'E_HTTP'});
    await run('{bad', {status: 429, error: 'E_RATE_LIMIT'});
    await run('{bad', {status: 503, error: 'E_HTTP', calls: 2});
  });
}
