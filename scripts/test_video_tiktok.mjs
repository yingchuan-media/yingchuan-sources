// Offline yc1 contract tests. Only explicitly injected, synthetic oEmbed text is available.
import { strict as assert } from 'node:assert';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';

const file = new URL('../plugins/video-tiktok.ycplugin', import.meta.url);
const { manifest, files } = JSON.parse(readFileSync(file, 'utf8'));
const script = files[manifest.entry];
const site = 'https://www.tiktok.com';
const name = 'yc_fixture';
const post = '7123456789012345678';
const profile = site + '/@' + name;
const video = profile + '/video/' + post;
const photo = profile + '/photo/' + post;
const playlist = profile + '/playlist/Sample-' + post;
const mute = 'autoplay=0&muted=1&force_muted=1';
const player = site + '/player/v1/' + post + '?' + mute;
const playlistPlayer = site + '/player/v1?listType=playlist&list=' + post + '&' + mute;
const hosts = ['www.tiktok.com', 'vm.tiktok.com', 'vt.tiktok.com'];
const badId = { code: 'E_PARSE' };

function load(reply) {
  const requests = [];
  const host = {
    error: (code, message) => Object.assign(new Error(message), { code }),
    http: {
      async request(args) {
        requests.push(structuredClone(args));
        if (reply instanceof Error) throw reply;
        return reply;
      },
    },
  };
  const plugin = runInNewContext('(function(){"use strict";\n' +
    script.replace('export default', 'return') + '\n})()', { host }, { timeout: 1000 });
  assert.deepEqual(Object.keys(plugin).sort(), [...manifest.capabilities].sort());
  const api = Object.fromEntries(Object.keys(plugin).map(key => [
    key, async args => structuredClone(await plugin[key](args)),
  ]));
  return { ...api, requests };
}

function json(values) {
  return { status: 200, body: JSON.stringify({ provider_name: 'TikTok', provider_url: site, ...values }) };
}

async function find(api, keyword) {
  const result = await api.search({ keyword, page: 1 });
  assert.equal(result.page, 1);
  assert.equal(result.hasMore, false);
  assert.equal(result.items.length, 1, keyword);
  return result.items[0];
}

function checkStream(output, url) {
  assert.equal(output.streams.length, 1);
  const { name } = output.streams[0];
  assert.ok(name.trim().length);
  assert.deepEqual(output, { streams: [{ name, url, format: 'web', allowOffline: false }] });
  const target = new URL(url);
  assert.ok(hosts.includes(target.hostname));
  assert.equal(target.protocol, 'https:');
  assert.equal(target.username + target.password + target.port + target.hash, '');
  if (target.pathname.startsWith('/player/v1')) {
    assert.match(target.search, /^\?(?:listType=playlist&list=[0-9]{1,20}&)?autoplay=0&muted=1&force_muted=1$/);
  } else if (target.pathname.startsWith('/search')) {
    assert.deepEqual([...target.searchParams.keys()], ['q']);
    assert.match(target.searchParams.get('q'), /^[\p{L}\p{N} ._@~-]+$/u);
  } else {
    assert.equal(target.search, '');
  }
}

async function checkActions(api, id, expected) {
  const detail = await api.detail({ id });
  assert.equal(detail.lines.length, expected.length, id);
  const count = api.requests.length;
  for (const [i, { name, episodes }] of detail.lines.entries()) {
    assert.equal(episodes.length, 1);
    const episodeId = episodes[0].id;
    const result = await api.play({ id, line: name, episodeId });
    checkStream(result, expected[i]);
    assert.deepEqual(await api.play({ episodeId }), result);
  }
  assert.equal(api.requests.length, count);
  return detail;
}

test('exact video contract, integrity and restricted web permissions', () => {
  assert.equal(manifest.id, 'com.yingchuan.video.tiktok');
  assert.equal(manifest.name, 'TikTok');
  assert.equal(manifest.type, 'video');
  assert.equal(manifest.version, '1.0.0');
  assert.equal(manifest.adult, false);
  assert.equal(manifest.loginUrl, undefined);
  assert.deepEqual(manifest.capabilities, ['home', 'category', 'filterPanel', 'search', 'detail', 'play']);
  assert.deepEqual(manifest.requiredCapabilities, { 'playback.webPage': 1 });
  assert.deepEqual(manifest.permissions, { http: hosts, media: hosts });
  assert.deepEqual(Object.keys(files), [manifest.entry]);
  assert.deepEqual(manifest.integrity.files, {
    [manifest.entry]: 'sha256-' + createHash('sha256').update(script).digest('base64'),
  });
});

test('official navigation, genre filters, de-duplication and true terminal page', async () => {
  const api = load();
  const paths = {
    foryou: '/foryou', explore: '/explore', live: '/live', following: '/following',
    friends: '/friends', messages: '/messages', upload: '/tiktokstudio/upload', login: '/login',
  };
  const { categories, items, ...paging } = await api.home({});
  assert.deepEqual(paging, { page: 1, hasMore: false });
  assert.deepEqual(categories.map(c => c.id), ['home', ...Object.keys(paths)]);
  assert.ok(categories[0].isHome);
  assert.equal(new Set(items.map(v => v.id)).size, Object.keys(paths).length);
  const { rows } = await api.filterPanel({});
  assert.deepEqual(rows, [{ type: 'genre', name: '官网分区', selectType: 'single', items: categories.slice(1) }]);
  assert.deepEqual((await api.category({ id: '__filter', offset: 0, filters: [] })).items, items);
  assert.deepEqual((await api.category({ id: 'home' })).items, items);
  for (const [i, { id, name: label }] of rows[0].items.entries()) {
    const current = items[i];
    assert.equal(current.title, 'TikTok 官网 · ' + label);
    assert.equal(current.remarks, '官网入口');
    assert.ok(!current.cover);
    const first = await api.category({ id, page: 1 });
    assert.deepEqual(first, { items: [current], page: 1, hasMore: false });
    for (const filters of [{ genre: id }, [id]]) {
      assert.deepEqual(await api.category({ id: '__filter', filters, offset: 0 }), first);
      for (const extra of [{ page: 2 }, { offset: 1 }, { seenIds: [current.id] }]) {
        assert.deepEqual((await api.category({ id: '__filter', filters, ...extra })).items, []);
      }
    }
    assert.deepEqual(await api.category({ id, page: 2 }), { items: [], page: 2, hasMore: false });
    await checkActions(api, current.id, [site + paths[id]]);
  }
  for (const filters of ['live', ['live', 'explore'], { genre: 'unknown' }, { other: 'live' }, [1]]) {
    assert.deepEqual((await api.category({ id: '__filter', filters })).items, []);
  }
  await assert.rejects(api.category({ id: 'unknown' }), { code: 'E_NOT_FOUND' });
  await assert.rejects(api.category({ id: '__filter', offset: -1 }), badId);
  for (const page of [0, -1, 1.5, '1', NaN]) {
    await assert.rejects(api.category({ id: 'live', page }), badId);
    await assert.rejects(api.search({ keyword: video, page }), badId);
  }
  assert.deepEqual(api.requests, []);
});

test('sharing, usernames, topics, official search and short links work without URL, fetch or any network', async () => {
  const api = load();
  const q = encodeURIComponent('摄影 教程 2026');
  for (const [input, url] of [
    ['摄影 教程 2026', site + '/search?q=' + q],
    [site + '/search?q=摄影+教程+2026', site + '/search?q=' + q],
    [site + '/search/video?q=' + q, site + '/search/video?q=' + q],
    ['#映川', site + '/tag/' + encodeURIComponent('映川')],
    [site + '/tag/映川?lang=en', site + '/tag/' + encodeURIComponent('映川')],
    ['看一下：https://VT.TikTok.Com/ZMFixture/?_t=abc&_r=1。', 'https://vt.tiktok.com/ZMFixture/'],
    ['分享 https://vm.tiktok.com/ZMFixture/ 这条动态', 'https://vm.tiktok.com/ZMFixture/'],
    ['https://tiktok.com/t/ZMFixture?utm_source=share', site + '/t/ZMFixture/'],
    ['https://m.tiktok.com/@yc_fixture/live', profile + '/live'],
    [site + '/embed/v2/' + post, player], [site + '/player/v1/' + post, player],
    [post, player], [player, player], [playlistPlayer, playlistPlayer],
  ]) {
    const card = await find(api, input);
    assert.equal(card.id, 'tt:' + url);
    if (url.includes('/search')) {
      assert.match(card.title, /到 TikTok 官网搜索/);
      assert.equal(card.remarks, '官网搜索入口');
    }
    await checkActions(api, card.id, url === profile + '/live' ? [url, profile] : [url]);
  }
  const shared = await find(api, '复制打开 TikTok\n【' + video + '?is_from_webapp=1&sender_device=pc&_t=abc】');
  for (const text of [video, video + '/', video.replace('@', '%40'), '去看 ' + video + '！',
    '看 ' + video + '。中文文案']) {
    assert.deepEqual(await find(api, text), shared);
  }
  assert.equal(shared.id, 'tt:' + video);
  assert.equal((await find(api, '@' + name)).id, 'tt:' + profile);
  assert.deepEqual(await api.search({ keyword: video, page: 2 }), { items: [], page: 2, hasMore: false });
  assert.deepEqual(api.requests, []);
});

test('photos and native playlists have a silent player plus original post, creator and LIVE routes', async () => {
  const api = load();
  for (const [source, primary] of [[photo, player], [playlist, playlistPlayer]]) {
    const { id } = await find(api, source);
    await checkActions(api, id, [primary, source, profile, profile + '/live']);
  }
  assert.deepEqual(api.requests, []);
});

test('official oEmbed enriches only the matching video or creator and never controls playback', async () => {
  for (const [source, type, routes] of [
    [video, 'video', [player, video, profile, profile + '/live']],
    [profile, 'rich', [profile, profile + '/live']],
  ]) {
    const api = load(json({
      type, title: '公开资料', description: '示例简介', author_name: '示例作者', author_url: profile,
      embed_product_id: type === 'video' ? post : undefined,
      thumbnail_url: site + '/fixture/sample.webp',
      html: '<iframe src="https://example.invalid/?autoplay=1"></iframe><script>untrusted()</script>',
    }));
    const { id } = await find(api, source + '?lang=zh-Hans');
    assert.deepEqual(api.requests, []);
    const result = await checkActions(api, id, routes);
    assert.equal(result.title, '公开资料');
    assert.equal(result.author, '示例作者 @' + name);
    assert.ok(result.desc.includes('示例简介'));
    assert.equal(result.cover, site + '/fixture/sample.webp');
    assert.doesNotMatch(JSON.stringify(result), /iframe|example\.invalid|script|autoplay=1/);
    assert.deepEqual(api.requests, [{
      method: 'GET', url: site + '/oembed?url=' + encodeURIComponent(source),
      redirect: 'manual', omitCookies: true, timeout: 4000,
    }]);
  }
});

test('metadata without title or image, refusals, malformed data and offline requests keep manual actions', async () => {
  for (const response of [
    undefined, new Error('offline'), ...[301, 401, 403, 404, 429, 503].map(status => ({ status, body: '{}' })),
    { status: 200, body: '<html>Verification</html>' }, { status: 200, body: 'x'.repeat(65537) },
    json({ type: 'video', embed_product_id: post, embed_type: 'video', html: '<iframe></iframe>' }),
    ...[
      { provider_name: 'other' }, { provider_url: 'https://example.invalid' },
      { embed_product_id: post + '1' }, { embed_product_id: Number(post) }, { type: 'rich' },
      { author_url: site + '/@different' }, { author_url: 'https://example.invalid/@' + name },
    ].map(fields => json({ type: 'video', embed_product_id: post, title: 'untrusted', ...fields })),
  ]) {
    const api = load(response);
    const { id } = await find(api, video);
    const detail = await checkActions(api, id, [player, video, profile, profile + '/live']);
    assert.equal(api.requests.length, 1);
    assert.match(detail.title, /视频链接/);
    assert.equal(detail.cover, undefined);
    assert.doesNotMatch(JSON.stringify(detail), /untrusted|iframe|Verification|offline/);
  }
  const api = load({ status: 403 });
  const creator = await find(api, '@' + name);
  const detail = await checkActions(api, creator.id, [profile, profile + '/live']);
  assert.match(detail.desc, /未取得公开资料/);
  assert.equal(api.requests.length, 1);
});

test('unsafe thumbnail destinations and active content in optional metadata are omitted', async () => {
  for (const url of [
    'http://www.tiktok.com/sample.png', 'https://www.tiktok.com:443/sample.png',
    'https://www.tiktok.com.evil.invalid/sample.png', 'https://x@www.tiktok.com/sample.png',
    site + '/../../sample.png', site + '/sample.png?redirect=outside', site + '/file.svg',
    'data:image/png;base64,a', 'https://127.0.0.1/img.png', 'https://cdn.example.invalid/sample.jpg',
  ]) {
    const api = load(json({ type: 'video', author_url: profile, title: '<script>', author_name: '<a>', thumbnail_url: url }));
    const detail = await api.detail({ id: 'tt:' + video });
    assert.equal(detail.cover, undefined);
    assert.doesNotMatch(JSON.stringify(detail), /<|>/);
    assert.equal(api.requests.length, 1);
  }
});

test('reject confused authorities, malformed paths, mixed links and repeated encodings before lookup', async () => {
  const api = load();
  const path = '/@' + name + '/video/' + post;
  const garbage = [
    null, {}, [], '', ' ', 'a'.repeat(4097), '\ud800', 'javascript:foo()', 'file:///tmp/example',
    'tiktok.com.evil.invalid', 'https%3A%2F%2Fwww.tiktok.com%2F%40demo', 'example.invalid', '127.0.0.1',
    'http://www.tiktok.com', '//www.tiktok.com', 'https://www.tiktok.com.', 'https://tiktok.com.evil.invalid',
    'https://localhost', 'https://[::1]', 'https://10.0.0.1', 'https://www.tiktok.com:443',
    'https://www.tiktok.com:8443', 'https://www.tiktok.com@invalid.test', 'https://@www.tiktok.com',
    'https://example.invalid@www.tiktok.com', 'https://www.tiktok.com%40example.invalid',
    'https://%77ww.tiktok.com', 'https://www.tiktоk.com', 'https://WWW.TIKTOK.COM\\@example.invalid',
    'https://fake.www.tiktok.com', 'https://www.tiktok.com。example.invalid',
    'https://www.tiktok.com。中文.com', 'https://www.tiktok.com。evil',
    'https://www.tiktok.com．evil', 'https://www.tiktok.com｡evil',
    '分享 https://www.tiktok.com。中文.com',
    'https://example.invalid/?next=' + video, 'https://example.invalid ' + video,
    'javascript:' + video, "javascript:alert('" + video + "')", 'data: ' + video,
    '<a href="' + video + '">', 'user@example.invalid', video + '#redirect=external.invalid', 'prefix' + video, video + ' ' + photo, 'abc\u202e' + video,
    'https://vm.tiktok.com/../../', 'https://vt.tiktok.com/Z123/a', 'https://vt.tiktok.com/a%2Fb',
    site + '//example.invalid', site + '/@a.b.', site + '/@..', site + '/@a..b',
    site + '/@f%252foo', site + '/@name%0a', site + '/@name%5c', site + '/@name%40outside',
    site + '/%2e%2e/' + path, site + '/@name/video/%2f123', site + '/@name/video/%2531',
    site + '/@name/video/%e0%a4', site + '/@name/video/12a', site + '/tag/%2F%2Foutside',
    site + '/oembed', site + '/player/v1/1/other', video + '/other', video + '?redirect=example.invalid',
    video + '?next=https%3A%2F%2Fexample.invalid', video + '#https://example.invalid',
    video + '?_r=1&_r=2', video + '?lang=%250a', video + '?q=notallowed',
    video + '?utm_source=https%3A%2F%2Foutside', video + '?_r=%0d%0a',
    site + '/search?q=abc&q=def', site + '/search?q=a&autoplay=0', site + '/search?q=abc&next=x',
    site + '/search?q=hello%26redirect%3Dx', site + '/search?q=%252f%252fexample.invalid',
    site + '/search?q=javascript%3Afoo', site + '/search?q=%5Cfoo', site + '/search?q=example.invalid',
    site + '/search?q=%3Cscript%3E', site + '/search?q=%00', site + '/search?q=', site + '/search',
    ...['', '0'.repeat(21), '1.2', 'A'.repeat(25) + '.'].map(s => site + '/@sample/video/' + s),
  ];
  for (const keyword of garbage) {
    const result = await api.search({ keyword });
    assert.deepEqual(result.items, [], String(keyword));
    const id = 'tt:' + keyword;
    await assert.rejects(api.detail({ id }), badId, String(keyword));
    await assert.rejects(api.play({ episodeId: id }), badId, String(keyword));
  }
  assert.deepEqual(api.requests, []);
});

test('only exact safe player parameters survive and ID boundaries remain strings', async () => {
  const api = load();
  for (const query of [
    'autoplay=1', 'muted=0', 'force_muted=0', 'autoplay=0&muted=1', 'q=x',
    mute.replace('autoplay=0', 'autoplay=1'), mute.replace('muted=1', 'muted=0'),
    mute.replace('force_muted=1', 'force_muted=0'), mute + '&redirect=foo',
    mute + '&autoplay=0', mute + '&muted=1', mute + '&q=abc', mute + '&listType=playlist&list=123',
    'playlist=12,13', mute + '&controls=1', mute + '&', 'autoplay=0&muted=1&force%5Fmuted=1',
  ]) {
    const raw = site + '/player/v1/' + post + '?' + query;
    assert.deepEqual((await api.search({ keyword: raw })).items, [], raw);
    await assert.rejects(api.play({ episodeId: 'tt:' + raw }), badId);
  }
  for (const suffix of ['1', '9'.repeat(20)]) {
    const link = site + '/player/v1?listType=playlist&list=' + suffix;
    const { id } = await find(api, link);
    checkStream(await api.play({ episodeId: id }), link + '&' + mute);
  }
  for (const query of [
    'listType=playlist&list=', 'listType=playlist&list=' + '9'.repeat(21),
    'listType=playlist&list=1.2', 'listType=playlist&list=1&list=2', 'listType=album&list=12',
    'list=12', 'listType=playlist&list=-12', 'listType=playlist&list=12&' + mute + '&q=x',
  ]) {
    const raw = site + '/player/v1?' + query;
    assert.deepEqual((await api.search({ keyword: raw })).items, [], query);
    await assert.rejects(api.play({ episodeId: 'tt:' + raw }), badId);
  }
  assert.deepEqual(api.requests, []);
});

test('pure play rejects non-canonical IDs, forged paths and actions from another post', async () => {
  const api = load();
  const id = 'tt:' + video;
  const episodeId = 'site:' + id;
  const mismatch = { code: 'E_NOT_FOUND' };
  await assert.rejects(api.play({ id, episodeId: 'tt:' + photo }), mismatch);
  await assert.rejects(api.play({ id, episodeId, line: '官方播放器（静音）' }), mismatch);
  await assert.rejects(api.play({ episodeId: 'author:tt:' + site + '/login' }), mismatch);
  for (const invalid of [null, undefined, {}, '', video, 'tt:' + video + '?lang=en', 'tt:' + video + '/',
    'tt:' + video.replace('@', '%40'), 'tt:' + site + '/embed/' + post, 'site:site:' + id]) {
    await assert.rejects(api.play({ id, episodeId: invalid }), badId);
  }
  assert.deepEqual(api.requests, []);
});
