// node --test scripts/test_video_kuaishou.mjs
// Only the packaged entry runs. All examples are synthetic and never fetched.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { Script } from 'node:vm';
import { bundle } from './build_video_kuaishou.mjs';

const contents = JSON.parse(readFileSync(new URL('../plugins/video-kuaishou.ycplugin', import.meta.url), 'utf8'));
const { manifest, files } = contents;
const source = files[manifest.entry];
const script = new Script(source.replace('export default', 'globalThis.api =') + '\n;api');
const hosts = ['www.kuaishou.com', 'v.kuaishou.com', 'live.kuaishou.com'];
const web = 'https://www.kuaishou.com';
const work = web + '/short-video/3xabc123xyz';
const share = 'https://v.kuaishou.com/AbC-123';
const live = 'https://live.kuaishou.com';
const profile = web + '/profile/3xuser123';
const search = web + '/search/video?searchKey=';
const topic = web + '/hashtag/';
const parseError = { code: 'E_PARSE' };
const empty = { items: [], page: 1, hasMore: false };

function instance() {
  const host = new Proxy({
    error: (code, message) => Object.assign(new Error(message), { code }),
  }, {
    get(target, key) {
      assert.equal(key, 'error', 'no networking, storage or platform APIs');
      return target[key];
    },
  });
  return script.runInNewContext({ host, URL: undefined, URLSearchParams: undefined }, {
    contextCodeGeneration: { strings: false, wasm: false },
  });
}

async function call(method, args) {
  // A fresh VM per invocation also tests persisted IDs after a restart.
  return structuredClone(await instance()[method](args));
}

async function checkItem(row, expected) {
  assert.ok(row.title && row.remarks && !row.cover);
  const detail = await call('detail', { id: row.id });
  assert.equal(detail.title, row.title);
  assert.ok(detail.desc && !detail.cover);
  assert.deepEqual(detail.lines, [{ name: '快手官网', episodes: [{ id: row.id, name: row.remarks }] }]);
  const result = await call('play', { seriesId: row.id, episodeId: detail.lines[0].episodes[0].id });
  assert.deepEqual(result, { streams: [{ name: row.remarks, url: expected, format: 'web', allowOffline: false }] });
  const url = new URL(result.streams[0].url);
  assert.equal(url.protocol, 'https:');
  assert.ok(hosts.includes(url.hostname));
  assert.equal(url.username + url.password + url.port + url.hash, '');
  if (url.search) {
    assert.equal(url.origin + url.pathname, web + '/search/video');
    assert.deepEqual([...url.searchParams.keys()], ['searchKey']);
    assert.ok(url.searchParams.get('searchKey').trim());
  }
  assert.equal(url.href, expected);
  return detail;
}

async function checkInput(keyword, expected, label) {
  const query = await call('search', { keyword });
  assert.equal(query.items.length, 1, String(keyword));
  assert.equal(query.page, 1);
  assert.equal(query.hasMore, false);
  const row = query.items[0];
  assert.match(row.title + row.remarks, label);
  await checkItem(row, expected);
  return row;
}

test('yc1 package, exports, integrity and minimum web permissions stay synchronized', () => {
  assert.deepEqual(contents, bundle());
  assert.equal(manifest.id, 'com.yingchuan.video.kuaishou');
  assert.equal(manifest.type, 'video');
  assert.equal(manifest.version, '1.0.0');
  assert.equal(manifest.adult, false);
  assert.deepEqual(Object.keys(files), ['main.js']);
  assert.equal(manifest.integrity.files[manifest.entry], 'sha256-' + createHash('sha256').update(source).digest('base64'));
  assert.deepEqual(manifest.requiredCapabilities, { 'playback.webPage': 1 });
  assert.deepEqual(manifest.permissions, { http: hosts, media: hosts, storage: false, login: false });
  assert.equal(manifest.loginUrl, undefined);
  assert.deepEqual(manifest.capabilities, ['home', 'category', 'filterPanel', 'search', 'detail', 'play']);
  assert.deepEqual(Object.keys(instance()), manifest.capabilities);
});

test('each official section has its own destination and matching genre in both filter shapes', async () => {
  const urls = new Map([
    ['短视频', web + '/brilliant'], ['推荐', web + '/new-reco'], ['同城', web + '/samecity'],
    ['小剧场', web + '/theater/0'], ['我的关注', web + '/myFollow'], ['直播', live + '/'], ['首页', web + '/'],
  ]);
  const { categories, items, ...paging } = await call('home');
  assert.deepEqual(paging, { page: 1, hasMore: false });
  assert.deepEqual(categories.map(c => c.name), [...urls.keys()]);
  assert.equal(new Set(items.map(c => c.id)).size, urls.size);
  assert.deepEqual((await call('category', { id: '__filter' })).items, items);
  const { rows } = await call('filterPanel');
  assert.deepEqual(rows, [{ type: 'genre', name: '官网分区', selectType: 'single',
    items: categories.map(({ id, name }) => ({ id, name })) }]);
  for (const [index, { id, name }] of categories.entries()) {
    const row = items[index];
    assert.match(row.title, /官网/);
    const page = { items: [row], page: 1, hasMore: false };
    assert.deepEqual(await call('category', { id }), page);
    for (const filters of [[id], { genre: id }]) {
      assert.deepEqual(await call('category', { id: '__filter', filters }), page);
    }
    await checkItem(row, urls.get(name));
    assert.deepEqual((await call('search', { keyword: urls.get(name) })).items, [row]);
  }
});

test('empty, invalid or repeated navigation does not turn into more works', async () => {
  for (const filters of [['videos', 'home'], ['unknown'], ['constructor'], { other: 'videos' }, { genre: [] }, 'home'])
    assert.deepEqual(await call('category', { id: '__filter', filters }), empty);
  assert.deepEqual(await call('category', { id: '__proto__' }), empty);
  const second = { ...empty, page: 2 };
  assert.deepEqual(await call('category', { id: 'videos', page: 2 }), second);
  assert.deepEqual(await call('category', { id: '__filter', offset: 12 }), second);
  assert.deepEqual(await call('search', { keyword: work, page: 2 }), second);
  assert.deepEqual(await call('search', { keyword: work, seenIds: ['work:3xabc123xyz'] }), empty);
  for (const page of [0, -1, Infinity, 1.5, '2']) await assert.rejects(call('search', { keyword: work, page }), parseError);
});

test('share sentences, opaque work IDs, numeric photo IDs and original link canonicalize offline', async () => {
  for (const keyword of [
    work, '3xabc123xyz', '作品 ID：3xabc123xyz', '复制到快手：' + work + '，直接观看！',
    '分享链接: ' + work + ' 查看作品', '打开【快手】\n' + work + '/?shareId=abc&kpn=KUAISHOU#comments',
    work.replace('https://www', 'HTTPS://WWW') + '?shareToken=fixture&shareMethod=TOKEN',
    web + '/new-reco?userId=12345678&photoId=3xabc123xyz',
  ]) {
    const row = await checkInput(keyword, work, /官网观看与评论/);
    assert.equal(row.id, 'work:3xabc123xyz');
    assert.equal((await call('play', { id: keyword })).streams[0].url, work);
  }
  const photo = web + '/new-reco?photoId=123456789012';
  for (const keyword of ['123456789012', 'photoId=123456789012', photo + '&cc=test&userId=22222222'])
    await checkInput(keyword, web + '/short-video/123456789012', /快手作品/);
  assert.deepEqual(await call('detail', { seriesId: work }), await call('detail', { id: 'work:3xabc123xyz' }));
});

test('short shares, author pages and live links remain distinct manual actions', async () => {
  for (const phrase of [share, '快手口令「' + share + '」复制此链接，打开快手！', '【分享】 ' + share + '/?kpn=KUAISHOU。',
    '快手分享链接:' + share, '12/21 快手：' + share + ' 2026/12/21'])
    await checkInput(phrase, share, /官方分享短链/);
  await checkInput(profile + '?shareId=example', profile, /作者主页/);
  await checkInput(live + '/u/12345678?source=share', live + '/u/12345678', /直播间/);
});

test('ordinary terms are labeled as official search actions and hashtags are separate', async () => {
  for (const value of ['科普', '合成 搜索', '2026', 'Video 123', 'ひらがな']) {
    const target = search + encodeURIComponent(value);
    const row = await checkInput(value, target, /官网搜索入口/);
    assert.equal(row.id, 'query:' + value);
    for (const key of ['q', 'keyword', 'searchKey'])
      assert.deepEqual(await checkInput(target.replace('searchKey', key), target, /官网搜索入口/), row);
  }
  const expected = topic + encodeURIComponent('科普');
  for (const keyword of ['#科普', '#科普#', expected + '?source=3', topic + '科普']) await checkInput(keyword, expected, /话题/);
});

test('only an unambiguous search term survives, with no player flags, duplicate or mixed parameters', async () => {
  const api = instance();
  const player = 'autoplay=0&muted=1&force_muted=1';
  for (const bad of ['autoplay=1', 'muted=0', 'force_muted=0', player, player + '&listType=playlist&list=123',
    'q=foo&keyword=bar', 'q=foo&q=bar', 'q=foo&searchKey=bar', 'q=foo&source=share', 'q=foo&' + player,
    'q=foo&redirect=bar', 'searchKey=foo&next=bar', 'keyword=', 'q=++', 'searchKey=%20foo', 'q=foo%2526bar',
    'shareId=a&shareId=b', 'shareId=%2F', 'photoId=123456789', 'source=share&url=host']) {
    for (const path of [work, web + '/search/video', share, live + '/u/12345678']) {
      const target = path + '?' + bad;
      assert.deepEqual(structuredClone(await api.search({ keyword: target })), empty, target);
      await assert.rejects(api.play({ episodeId: target }), parseError, target);
    }
  }
});

test('disguised URLs, credentials, unsupported routes and encoded redirects never become searches or streams', async () => {
  const invalid = [
    null, undefined, 42, {}, ['text'], '', ' ', '\ud800', '词'.repeat(81), 'x'.repeat(4097),
    'http://www.kuaishou.com/', 'https://kuaishou.com.invalid/short-video/abc', 'https://127.0.0.1/',
    'https://www.kuaishou.com.invalid/', 'https://www.kuaishou.com.', 'https://www.kuaishou.com:443/',
    'https://www.kuaishou.com:8080/short-video/abc', 'https://www.kuaishou.com@invalid.test/',
    'https://www.kuaishou.com!@localhost', 'https://www.kuaishou.com）@127.0.0.1',
    'https://www.kuaishou.com。evil', 'https://www.kuaishou.com\n@localhost',
    'https://www.kuaishou.com\n:443', 'https://www.kuaishou.com\t.invalid',
    work + '!@127.0.0.1', share + '!@local', share + '\n?next=bad',
    'https://fixture@www.kuaishou.com/', 'https://www.kuaishou.com%40invalid.test/',
    'https://%77ww.kuaishou.com/', 'https://www.kuaishou.com\\@invalid.test/', 'www.kuaishou.com/profile/123',
    'https://v.kuaishou.com.evil.invalid/Abc123', 'https://v.kuaishou.com/', share + '/nested',
    'https://www.kuaishоu.com/', 'https://www.kuaishou.com\u202e.invalid/', 'https://www.kuaishou.com//',
    'https://www.kuaishou.com/private', 'https://live.kuaishou.com/short-video/abc', web + '/profile/',
    work + '/extra', work + '/..', work + '%2f..', work + '%252fsecret', work + '%00', work + '.mp4',
    work + '?redirect=abc', work + '?redirect_uri=%2F%2Fexample.invalid', work + '?%75rl=abc',
    work + '?next=https://example.invalid', work + '?q=https%3A%2F%2Fexample.invalid', work + '?u=%252F',
    work + '?target=home', work + '?access_token=fixture', work + '?q=%', work + '?q=%0A',
    work + '#javascript:alert', work + '?a=1#https://example.invalid', work + ' ' + share,
    'https://example.invalid/?x=' + share, 'https://example.invalid/ ' + work, 'x' + share,
    'https%3A%2F%2Fexample.invalid%2F ' + share, 'javascript:alert(1)', 'file:///file', 'data:text/html,test',
    search + 'first&searchKey=second', search + 'abc%26url%3Dx', search + 'https%253A%252F%252Fexample.invalid',
    topic + '..', topic + '%2e%2e', topic + '%2F', topic + '%252F', topic + '%ED%A0%80',
  ];
  const api = instance();
  for (const keyword of invalid) {
    assert.deepEqual(structuredClone(await api.search({ keyword })), empty, String(keyword));
    await assert.rejects(api.detail({ id: keyword }), parseError, String(keyword));
    await assert.rejects(api.play({ episodeId: keyword }), parseError, String(keyword));
  }
});

test('host punctuation, credentials, ports and encoded delimiters cannot change any of the three origins', async () => {
  const api = instance();
  const paths = ['/short-video/3xabc123xyz', '/abc123', '/u/12345678'];
  for (const [index, hostname] of hosts.entries()) {
    for (const marker of ['.invalid', '.', '@localhost', '!@localhost', '@127.0.0.1', ':80', ':443', ':', '%2E',
      '%40test', '%3A443', '%00', '%252F', '#@localhost', '?@localhost', '\t:443', '\n.evil', '。invalid',
      '．invalid', '｡invalid', '\u202Etest', '\u200btest']) {
      for (const host of [marker + hostname, hostname + marker]) {
        for (const path of ['', paths[index]]) {
          const keyword = 'https://' + host + path;
          assert.deepEqual(structuredClone(await api.search({ keyword })), empty, keyword);
          await assert.rejects(api.play({ episodeId: keyword }), parseError, keyword);
        }
      }
    }
  }
});

test('tampered IDs are rejected after persistence, even alongside a valid series', async () => {
  for (const episodeId of ['nav:missing', 'work:../x', 'work:abc?url=test', 'photo:foo', 'author:john/doe',
    'share:abc#foo', 'room:abc@invalid', 'tag:%2f', 'query:test&next=test', 'query:abc%252F', 'unknown:abc']) {
    await assert.rejects(call('detail', { id: episodeId }), parseError);
    await assert.rejects(call('play', { seriesId: work, episodeId }), parseError);
  }
});
