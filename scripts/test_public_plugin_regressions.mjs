import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

function fixture(name, reply, tabs = []) {
  const file = new URL('../plugins/' + name + '.ycplugin', import.meta.url);
  const { manifest, files } = JSON.parse(readFileSync(file, 'utf8'));
  const calls = [];
  async function request({ url, method = 'GET', timeout }) {
    const u = new URL(url);
    calls.push({ method, path: u.pathname + u.search, host: u.hostname, timeout });
    assert.ok(manifest.permissions.http.includes(u.hostname));
    const [status, body = ''] = reply(u);
    return { status, body, url };
  }
  const host = {
    error: (code, message) => Object.assign(new Error(message), { code }),
    log() {},
    crypto: { hmac: () => 'fixture', randomHex: n => 'ab'.repeat(n) },
    http: { request, get: (url, opts) => request({ ...opts, url }) },
    html: {
      parse: () => ({
        select: selector => selector === 'a.dj-tab' ? tabs.map(id => ({
          attr: () => '/vodtype/' + id, text: () => id,
        })) : [],
      }),
    },
  };
  const api = Function('host', files[manifest.entry].replace('export default', 'return'))(host);
  return { api, calls };
}

test('Duanjujui has exactly one home tab even if the home ID is on the page', async () => {
  for (const tabs of [[], ['new', 'duan-ju', 'duan-ju']]) {
    const { api } = fixture('shortdrama-duanjujui', () => [200, '<title>短剧剧</title>'], tabs);
    const { categories } = await api.home();
    assert.equal(categories.filter(c => c.id === 'new').length, 1);
    assert.equal(categories[0].isHome, true);
    assert.ok(categories.some(c => c.id === 'duan-ju'));
  }
});

test('Duanjujui does not send search text or pretend to have a catalog at a changed origin', async () => {
  for (const method of ['home', 'filterPanel', 'search']) {
    const changed = fixture('shortdrama-duanjujui', () => [200, '<html><title>Other service</title></html>']);
    await assert.rejects(changed.api[method]({ keyword: 'sample' }), { code: 'E_SOURCE_CHANGED' });
    assert.deepEqual(changed.calls.map(c => c.path), ['/']);
  }
});

test('Short drama plugins propagate unavailable origins without producing fake items', async () => {
  const down = fixture('shortdrama-duanjujui', () => [521]);
  await assert.rejects(down.api.home(), { code: 'E_HTTP', message: 'HTTP 521' });
  const disconnected = fixture('shortdrama-duanjutv', () => { throw { code: 'E_NETWORK' }; });
  await assert.rejects(disconnected.api.home(), { code: 'E_NETWORK' });
  assert.equal(down.calls.length, 1);
  assert.equal(disconnected.calls.length, 1);
});

test('Duanjujui selects the requested flat episode and never substitutes a stale selection', async () => {
  const episodes = [1, 2].map(n => ({ name: 'Part ' + n, url: '/fixture/' + n }));
  for (const data of [{ episodes }, { playback_lines: [{ episodes }] }]) {
    const { api } = fixture('shortdrama-duanjujui', () => [200, 'window.DJ_PLAY=' + JSON.stringify(data) + ';']);
    const { lines } = await api.detail({ id: 'show' });
    const episodeId = lines[0].episodes[1].id;
    const { streams } = await api.play({ id: 'show', episodeId });
    assert.equal(new URL(streams[0].url).pathname, '/fixture/2');
    await assert.rejects(api.play({ id: 'show', episodeId: 'show|0|9' }), { code: 'E_NOT_FOUND' });
  }
});

const tvHost = 'https://duanjutv.xyz';
const videoHost = 'https://video.duanjutv.xyz';
function tvCard(path, title, src = videoHost + '/posters/test.jpg') {
  return '<article class="card"><a href="' + path + '"><img src="' + src +
    '"/><h3>' + title + '</h3></a></article>';
}
const tvNext = query => '<a rel="next" href="/?' + query + '">→</a>';
const tvId = 'd_Test2/test-item';
const tvPath = '/watch/' + tvId;

test('DuanjuTV uses the current site for ordered cards, offset paging and real end of catalogue', async () => {
  const a = tvCard(tvPath, 'A &amp; B');
  const b = tvCard('/watch/d_X/next', '下一部', 'https://other.invalid/x');
  const { api, calls } = fixture('shortdrama-duanjutv', u => [200, u.searchParams.has('page') ?
    b + '<a rel="prev" href="/">←</a>' : a + a + tvCard('/en' + tvPath, 'English') +
    tvCard('/watch/../../test', 'invalid') + tvNext('page=2&amp;limit=24')]);
  const home = await api.home();
  assert.deepEqual(home.items.map(x => x.title), ['A & B']);
  assert.equal(home.items[0].id, tvId);
  assert.equal(home.items[0].cover, videoHost + '/posters/test.jpg');
  assert.equal(home.hasMore, true);
  assert.equal(home.nextOffset, 24);
  const next = await api.category({ id: 'all', offset: home.nextOffset });
  assert.deepEqual(next.items.map(x => x.id), ['d_X/next']);
  assert.equal(next.items[0].cover, '');
  assert.equal(next.hasMore, false);
  assert.deepEqual(calls.map(x => [x.host, x.path]), [
    ['duanjutv.xyz', '/'], ['duanjutv.xyz', '/?page=2&limit=24'],
  ]);
  const empty = fixture('shortdrama-duanjutv', () => [200, '<h1>Other service</h1>']);
  await assert.rejects(empty.api.home(), { code: 'E_PARSE' });
});

test('DuanjuTV follows only the next page of the current search and distinguishes empty results', async () => {
  const keyword = 'A + 我';
  const q = 'search=' + encodeURIComponent(keyword);
  const card = tvCard(tvPath, '测试');
  const { api, calls } = fixture('shortdrama-duanjutv', u => [200, card + (
    u.searchParams.get('page') === '2' ? tvNext('page=3&amp;search=other') :
    tvNext('page=2&amp;limit=24&amp;' + q.replaceAll('%20', '+')))]);
  assert.equal((await api.search({ keyword, page: 1 })).hasMore, true);
  assert.equal((await api.search({ keyword, page: 2 })).hasMore, false);
  assert.deepEqual(calls.map(c => c.path), ['/?' + q, '/?page=2&limit=24&' + q]);
  assert.deepEqual((await api.search({ keyword: ' ' })).items, []);
  assert.equal(calls.length, 2);
  const none = fixture('shortdrama-duanjutv', () => [200, '<p>没有找到相关短剧。</p>']);
  assert.deepEqual((await none.api.search({ keyword })).items, []);
  const bad = fixture('shortdrama-duanjutv', () => [200, '<h1>Other service</h1>']);
  await assert.rejects(bad.api.search({ keyword }), { code: 'E_PARSE' });
});

function tvDetail(extra = {}) {
  const info = { '@type': 'VideoObject', url: tvHost + tvPath, name: '作品 A', description: '简介',
    thumbnailUrl: [videoHost + '/posters/a.jpg'], duration: 'PT1H2M3S',
    contentUrl: videoHost + '/a/index.m3u8', ...extra };
  return '<script type="application/ld+json">' + JSON.stringify(info) + '</script>';
}

test('DuanjuTV keeps only the current work, deduplicates recommendations and resolves the full feature again', async () => {
  const other = tvCard('/watch/d_X/other', '作品 B');
  const { api, calls } = fixture('shortdrama-duanjutv', () => [200, tvDetail() + other + other + tvCard(tvPath, '作品 A')]);
  const result = await api.detail({ id: tvId });
  assert.equal(result.title, '作品 A');
  assert.equal(result.cover, videoHost + '/posters/a.jpg');
  assert.equal(result.totalEps, 1);
  assert.deepEqual(result.lines.map(l => l.episodes.map(e => [e.id, e.name])), [[[tvId, '全集']]]);
  assert.deepEqual(result.recommendations.map(i => i.id), ['d_X/other']);
  const { streams } = await api.play({ id: tvId, episodeId: tvId });
  assert.equal(streams.length, 1);
  assert.equal(streams[0].format, 'hls');
  assert.equal(streams[0].url, videoHost + '/a/index.m3u8');
  assert.equal(streams[0].headers.Referer, tvHost + tvPath);
  assert.deepEqual(calls.map(c => c.path), [tvPath, tvPath]);
});

test('DuanjuTV refuses stale IDs, mixed titles, absent streams and unexpected playback hosts', async () => {
  const { api, calls } = fixture('shortdrama-duanjutv', () => [200, tvDetail()]);
  await assert.rejects(api.detail({ id: '33' }), { code: 'E_SOURCE_CHANGED' });
  await assert.rejects(api.play({ episodeId: '33-2-4' }), { code: 'E_SOURCE_CHANGED' });
  for (const id of ['https://other.invalid/video.m3u8', 'd_1/../two', 'd_1/a?jump=x', 'd_1/b%2fc']) {
    await assert.rejects(api.detail({ id }));
    await assert.rejects(api.play({ episodeId: id }));
  }
  await assert.rejects(api.play({ id: tvId, episodeId: 'd_2/other' }));
  assert.equal(calls.length, 0);
  for (const bad of [{ url: tvHost + '/watch/d_X/other' }, { contentUrl: '' },
    { contentUrl: videoHost + '.invalid/video.m3u8' }, { contentUrl: videoHost + '/redirect.html' }]) {
    const wrong = fixture('shortdrama-duanjutv', () => [200, tvDetail(bad)]);
    await assert.rejects(wrong.api.play({ episodeId: tvId }));
  }
});

test('Subvod preserves host errors and never substitutes the home page for a failed category', async () => {
  for (const code of ['E_CF_REQUIRED', 'E_CF_BLOCKED', 'E_TIMEOUT']) {
    const { api, calls } = fixture('shortdrama-subvod', () => { throw { code }; });
    await assert.rejects(api.home(), { code });
    assert.equal(calls.length, 1);
  }
  const { api, calls } = fixture('shortdrama-subvod', u => u.pathname === '/' ? [200, '<html>Home</html>'] : [403]);
  await assert.rejects(api.category({ id: 'comedy', page: 2 }), { code: 'E_HTTP' });
  assert.deepEqual(calls.map(c => c.path), ['/type/comedy?page=2']);
});

test('Subvod verification pages stop at the initial GET', async () => {
  const { api, calls } = fixture('shortdrama-subvod', () => [200, '<html>__xsg_hv_gate.php</html>']);
  await assert.rejects(api.home(), { code: 'E_CF_REQUIRED' });
  assert.deepEqual(calls.map(c => c.method), ['GET']);
});

test('Subvod does not borrow titles or covers from adjacent cards', async () => {
  const html = ['first', 'second'].map(id => '<a class="module-poster-item" href="/detail/' + id +
    '.html"><img data-xsg-c="/' + id + '"><h3 class="module-poster-item-title">' + id + '</h3></a>').join('');
  const { api } = fixture('shortdrama-subvod', () => [200, html]);
  for (const result of [await api.home(), await api.search({ keyword: 'example' })]) {
    assert.deepEqual(result.items.map(i => [i.id, i.title, new URL(i.cover).pathname]),
      [['first', 'first', '/first'], ['second', 'second', '/second']]);
  }
});
