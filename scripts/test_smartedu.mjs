import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash, createHmac, randomBytes} from 'node:crypto';

const root = 'https://s-file-1.ykt.cbern.com.cn/zxx/';
const cdn = 'https://r2-ndr.ykt.cbern.com.cn/edu_product/esp/assets/';
const other = 'https://example.org/';
const id = n => '00000000-0000-0000-0000-' + String(n).padStart(12, '0');
const tag = (tag_dimension_id, tag_name) => ({tag_dimension_id, tag_name});
const part1 = root + 'ndrs/part_100.json';
const part2 = root + 'ndrs/part_101.json';
const cover = cdn + 'cover.jpg?t=a%20b';
const preview = {Slide10: cdn + '10.jpg', Slide1: cdn + '1.jpg', Slide2: cdn + '2.jpg',
  Slide3: other + '3.jpg', Slide0: cdn + '0.jpg', small: cdn + 'small.jpg'};

function book(n, fields = {}) {
  return {id: id(n), status: 'ONLINE', title: '语文 ' + n, resource_type_code: 'assets_document',
    tag_list: [tag('zxxbb', '人教版（主编）'), tag('zxxxk', '语文'), tag('zxxcc', '下册'),
      tag('zxxxd', '小学'), tag('zxxnj', n < 24 ? '一年级' : '二年级')],
    custom_properties: {thumbnails: [cover], preview}, ...fields};
}

function plugin(type, respond, store = new Map(), cookies = {}) {
  const path = new URL('../plugins/' + type + '-smartedu.ycplugin', import.meta.url);
  const {manifest, files} = JSON.parse(readFileSync(path));
  const requests = [];
  const host = {
    cookie: {get(url) {
      assert.equal(url, sso);
      return cookies;
    }},
    crypto: {
      randomHex: n => randomBytes(n).toString('hex'),
      sha256: s => createHash('sha256').update(s).digest('hex'),
      hmac: (alg, key, data, opts) => createHmac(alg, key).update(data).digest(opts.out)
    },
    storage: {get: k => store.get(k), set: (k, v) => store.set(k, v)},
    codec: {base64Decode: s => new TextDecoder('utf8', {fatal: true}).decode(Buffer.from(s, 'base64'))},
    error: (code, msg) => Object.assign(new Error(msg), {code}),
    http: {async get(url, opts = {}) {
      assert.ok(manifest.permissions.http.includes(new URL(url).hostname));
      requests.push(url);
      const data = respond(url, opts);
      if (typeof data === 'number') return {status: data, body: ''};
      const text = typeof data === 'string' ? data : JSON.stringify(data);
      return {status: 200, body: opts.responseType === 'base64' ? Buffer.from(text).toString('base64') : text};
    }}
  };
  const api = new Function('host', files[manifest.entry].replace('export default', 'return'))(host);
  return {api, requests, store, manifest};
}

function catalog(first, second = [], detail = () => assert.fail()) {
  return url => {
    if (url.endsWith('/data_version.json')) return {urls: part1 + ',' + part2, module_version: 1};
    if (url === part1) return first;
    if (url === part2) return second;
    return detail(url);
  };
}

test('教材目录按分片顺序去重，完整翻页并按学段、年级、学科和版别检索', async () => {
  const items = Array.from({length: 48}, (_, i) => book(i));
  const {api, requests, store} = plugin('comic', catalog(items.slice(0, 25), [
    ...items.slice(24), book(48, {status: 'OFFLINE'}), book(49, {custom_properties: {thumbnails: [cover]}})
  ]));
  const home = await api.home();
  assert.deepEqual(home.categories.map(c => c.id), ['all', '0:小学', '1:一年级', '1:二年级', '2:语文']);
  assert.equal(home.items[0].title, '语文 0 · 人教版（主编）');
  assert.equal(home.items[0].cover, cover);
  assert.equal(home.hasMore, true);
  const last = await api.category({page: 2});
  assert.equal(last.hasMore, false);
  assert.deepEqual([...home.items, ...last.items].map(x => x.id), items.map(x => x.id));
  assert.deepEqual((await api.category({id: '1:二年级'})).items, last.items);
  assert.deepEqual((await api.search({keyword: '下册  二年级 人教版'})).items, last.items);
  assert.deepEqual((await api.search({keyword: ' '})).items, []);
  assert.deepEqual((await api.category({page: 3})).items, []);
  await assert.rejects(api.category({id: '3:人教版（主编）'}), {code: 'E_PARSE'});
  await assert.rejects(api.category({page: 0}), {code: 'E_PARSE'});
  assert.equal(requests.length, 3);
  store.get('catalog').updated = 0;
  await api.home();
  await api.home();
  assert.equal(requests.length, 4);
});

test('中文和转义符跨解码块可读取，分片截断或外域分片不会写入目录', async () => {
  const row = book(8, {description: '引号 " {\\} 🚀'.repeat(32000)});
  const {api} = plugin('comic', catalog([row, book(9)]));
  assert.deepEqual((await api.home()).items.map(x => x.id), [id(8), id(9)]);
  for (const response of [catalog(JSON.stringify([row]).slice(0, -1)), catalog([book(0)], '[] trailing'),
    () => ({urls: [other + 'part.json']})]) {
    const failed = plugin('comic', response);
    await assert.rejects(failed.api.home(), {code: 'E_PARSE'});
    assert.equal(failed.store.size, 0);
  }
});

test('教材仅展示平台提供的预览页，页码按数值排序且区分原书总页数', async () => {
  const detail = book(1, {ti_items: [{ti_file_flag: 'image',
    custom_properties: {requirements: [{name: 'pagesize', value: '118'}]}}]});
  const {api} = plugin('comic', catalog([book(1)], [], () => detail));
  const d = await api.detail({id: id(1)});
  assert.equal(d.title, '语文 1 · 人教版（主编）');
  assert.equal(d.chapters[0].name, '公开预览 3 页 · 原书 118 页');
  const p = await api.pages({mangaId: id(1), chapterId: d.chapters[0].id});
  assert.deepEqual(p.images.map(x => x.url), [preview.Slide1, preview.Slide2, preview.Slide10]);
  await assert.rejects(api.pages({mangaId: id(2), chapterId: id(1)}), {code: 'E_PARSE'});
  await assert.rejects(api.detail({id: id(2)}), {code: 'E_NOT_FOUND'});
  detail.status = 'OFFLINE';
  await assert.rejects(api.detail({id: id(1)}), {code: 'E_PARSE'});
});

test('专题及详情不可用的常规教材可直接打开公开预览，不补页、不截断', async () => {
  for (const [type, size] of [['thematic_course', 50], ['assets_document', 49]]) {
    const slides = Object.fromEntries(Array.from({length: size}, (_, i) => ['Slide' + (i + 1), cdn + i + '.jpg']));
    const row = book(3, {resource_type_code: type, custom_properties: {preview: slides}});
    const {api, requests} = plugin('comic', catalog([], [row], () => 403));
    const {images} = await api.pages({mangaId: id(3), chapterId: id(3)});
    assert.deepEqual(images.map(x => x.url), Object.values(slides));
    assert.equal(requests.filter(u => u.includes('/details/')).length, type === 'thematic_course' ? 0 : 1);
    assert.ok(requests.every(u => u.startsWith(root)));
  }
});

const episode = 'national_lesson:' + id(2) + ':' + id(3);
const lesson = (fields = {}) => ({
  ...book(2), teachingmaterial_id: id(1), resource_type_code: 'national_lesson',
  relations: {videos: [{id: id(3), resource_type_code: 'micro_lesson_video', global_title: {'zh-CN': '第一课.mp4'}},
    {id: id(4), resource_type_code: 'experiment_video', status: 'OFFLINE'},
    {id: id(5), resource_type_code: 'learning_task'}]}, ...fields
});

test('课程保留无图分册，跨分片按课时类型去重，排除下架视频和非视频附件', async () => {
  const volume = book(1, {custom_properties: {}});
  const {api} = plugin('video', url => {
    if (url.endsWith('/data_version.json')) return {urls: [part1]};
    if (url.endsWith('/parts.json')) return [part2, part2];
    if (url === part1) return [volume];
    if (url === part2) return [lesson(), lesson({resource_type_code: 'elite_lesson'}),
      lesson({resource_type_code: 'other'}), lesson({status: 'OFFLINE'})];
    assert.ok(url.endsWith('/details/' + volume.id + '.json'));
    return volume;
  });
  assert.equal((await api.home()).items[0].cover, '');
  const {lines} = await api.detail({id: volume.id});
  assert.deepEqual(lines.map(x => x.name), ['同步课', '精品课']);
  assert.deepEqual(lines[0].episodes, [{id: episode, name: '第一课'}]);
  assert.equal(lines[1].episodes.length, 1);
});

const playlist = cdn + 'main.m3u8';
const alt = cdn + 'alt.m3u8';
const hls = '#EXTM3U\n#EXTINF:10,\nsegment.ts';
const params = {id: id(1), episodeId: episode};
function course(playlists, fields) {
  const row = lesson(fields);
  row.relations.videos[0].ti_items = [other + 'bad.m3u8', playlist, playlist, alt].map(url =>
    ({ti_file_flag: 'video_720p', ti_format: 'm3u8', ti_storages: [url]}));
  return plugin('video', url => {
    if (url.endsWith('/details/' + id(2) + '.json')) return row;
    assert.ok(Object.hasOwn(playlists, url));
    return playlists[url];
  });
}

test('课程仅返回已验证的公开 HLS，不将错误页面或未验证清晰度交给播放器', async () => {
  const {api, requests} = course({[playlist]: hls, [alt]: '<html>Login</html>'});
  assert.deepEqual((await api.play(params)).streams, [{url: playlist, format: 'hls', quality: '720p'}]);
  assert.deepEqual(requests.slice(1), [playlist, alt]);
  const fallback = course({[playlist]: 404, [alt]: '#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1\nq.m3u8'});
  assert.equal((await fallback.api.play(params)).streams[0].url, alt);
  await assert.rejects(api.play({...params, episodeId: episode + ':extra'}), {code: 'E_PARSE'});
  await assert.rejects(api.play({...params, id: id(9)}), {code: 'E_PARSE'});
});

test('授权拒绝后停止取流，提供原平台链接，课时和视频均需匹配', async () => {
  for (const status of [401, 403]) {
    const {api, requests} = course({[playlist]: status});
    await assert.rejects(api.play(params), {code: 'E_PERMISSION', message: /basic\.smartedu\.cn\/syncClassroom/});
    assert.equal(requests.length, 2);
    await assert.rejects(plugin('video', () => status).api.play(params), {code: 'E_PERMISSION'});
  }
  const {api} = course({[playlist]: '#EXTM3U', [alt]: 'login'});
  await assert.rejects(api.play(params), {code: 'E_PERMISSION'});
  await assert.rejects(api.play({...params, episodeId: episode.replace(id(3), id(4))}), {code: 'E_PARSE'});
});

const web = 'https://basic.smartedu.cn/';
const sso = 'https://sso.basic.smartedu.cn/v1.1/sso/tokens';
const privateHost = 'r1-ndr-private.ykt.cbern.com.cn';
const folder = 'https://' + privateHost + '/edu_product/esp/assets/' + id(3) + '.t/';
const privateUrl = folder + 'zh-CN/1/transcode/videos/part.m3u8?b=2&a=%20';
const otherUrl = folder + 'other.m3u8';
const sample = () => ({
  account_type: 'person', user_id: id(7), access_token: randomBytes(24).toString('base64'),
  mac_key: randomBytes(32).toString('base64'), expires_at: new Date(Date.now() + 3600000).toISOString()
});
const prefs = {ui_language: 'zh'};
function protectedLesson(urls = [privateUrl]) {
  const row = lesson();
  row.relations.videos[0].ti_items = urls.map(url =>
    ({ti_file_flag: 'href-720p-m3u8', ti_format: 'm3u8', ti_storages: [url]}));
  return row;
}
const lessonUrl = root + 'ndrv2/national_lesson/resources/details/' + id(2) + '.json';

test('两站仅使用平台网页和独立 SSO 会话，游客不发登录请求，退出或换号立即生效', async () => {
  for (const kind of ['comic', 'video']) {
    const cookies = {};
    let data = sample();
    const {api, manifest, store, requests} = plugin(kind, (url, opts) => {
      assert.equal(url, sso);
      assert.equal(opts.redirect, 'manual');
      assert.equal(opts.headers.Referer, web);
      assert.ok(opts.headers['SDP-APP-ID']);
      return data;
    }, new Map(), cookies);
    assert.equal(manifest.loginUrl, web);
    assert.ok(manifest.permissions.http.includes('auth.smartedu.cn'));
    assert.ok(manifest.permissions.http.includes('sso.basic.smartedu.cn'));
    assert.equal(manifest.permissions.login, true);
    assert.ok(manifest.capabilities.includes('accountProfile'));
    assert.equal(manifest.permissions.cookieShare, undefined);
    assert.deepEqual(await api.accountProfile(), {loggedIn: false});
    assert.equal(requests.length, 0);
    Object.assign(cookies, prefs);
    const profile = await api.accountProfile();
    assert.equal(profile.loggedIn, true);
    assert.ok(profile.nickname);
    assert.equal(profile.id.length, 64);
    for (const field of [data.access_token, data.mac_key, data.user_id]) {
      assert.ok(!JSON.stringify(profile).includes(field));
    }
    data = {...sample(), user_id: id(8), account_type: 'org'};
    const next = await api.accountProfile();
    assert.equal(next.loggedIn, true);
    assert.notEqual(next.id, profile.id);
    delete cookies.ui_language;
    assert.deepEqual(await api.accountProfile(), {loggedIn: false});
    assert.equal(requests.length, 2);
    assert.equal(store.size, 0);
  }
});

test('非登录 Cookie、游客账号、过期会话、校验失败和异常响应均不算登录成功', async () => {
  const data = sample();
  for (const kind of ['video', 'comic']) {
    for (const bad of [400, 401, 403, 302, 503, '<html>login</html>', null, {},
      {...data, code: 'denied'}, {...data, account_type: 'guest'}, {...data, source_token_account_type: 'guest'},
      {...data, expires_at: 'invalid'}, {...data, expires_at: Date.now() - 1000}, {...data, user_id: ''},
      {...data, access_token: 'x\r\ntest'}, {...data, mac_key: ''}, new Error('offline')]) {
      const {api, requests} = plugin(kind, () => {
        if (bad instanceof Error) throw bad;
        return bad;
      }, new Map(), prefs);
      assert.deepEqual(await api.accountProfile(), {loggedIn: false});
      assert.deepEqual(requests, [sso]);
    }
  }
});

test('私有课时仅对本集清单逐个签名，播放器只得到获准的内联 HLS，目录、公开流和缓存无凭证', async () => {
  const data = sample();
  const signatures = [];
  const {api, requests, store} = plugin('video', (url, opts) => {
    if (url === sso) return data;
    if (url === lessonUrl) return protectedLesson([privateUrl, privateUrl, otherUrl, playlist]);
    if (url === playlist) {
      assert.equal(opts.headers, undefined);
      return hls;
    }
    assert.equal(opts.redirect, 'manual');
    assert.equal(opts.headers.Referer, web);
    const signed = opts.headers['X-ND-AUTH'];
    const match = /^MAC id="([^"]+)",nonce="(\d+:[A-Z0-9]{8})",mac="([^"]+)"$/.exec(signed);
    assert.equal(match[1], data.access_token);
    const u = new URL(url);
    const content = [match[2], 'GET', u.pathname + u.search, u.host, ''].join('\n');
    assert.equal(match[3], createHmac('sha256', data.mac_key).update(content).digest('base64'));
    signatures.push(match[2]);
    return hls;
  }, new Map(), prefs);
  const result = await api.play(params);
  assert.deepEqual(requests, [lessonUrl, sso, privateUrl, otherUrl, playlist]);
  assert.equal(new Set(signatures).size, 2);
  assert.deepEqual(result.streams, [privateUrl, otherUrl, playlist].map(url => ({
    url, quality: '720p', format: 'hls', ...(url === playlist ? {} : {name: '720p', hlsManifest: hls})
  })));
  assert.equal(store.size, 0);
});

test('登录失效引导重新登录，已登录仍被拒绝时停止并提示核对账号授权', async () => {
  for (const [cookies, reply, code] of [[{}, null, 'E_LOGIN_REQUIRED'], [prefs, 400, 'E_LOGIN_REQUIRED'],
    [prefs, sample(), 'E_PERMISSION']]) {
    const {api, requests} = plugin('video', (url, opts) => {
      if (url === lessonUrl) return protectedLesson([privateUrl, otherUrl]);
      if (url === sso) return reply;
      assert.equal(Boolean(opts.headers?.['X-ND-AUTH']), code === 'E_PERMISSION');
      return code === 'E_PERMISSION' ? 403 : 401;
    }, new Map(), cookies);
    await assert.rejects(api.play(params), {code, message: /basic\.smartedu\.cn\/syncClassroom/});
    assert.deepEqual(requests, [lessonUrl, ...(cookies === prefs ? [sso] : []), privateUrl]);
  }
});

test('不对其他资源、非授权域或异常路径签名，不跟随跳转或重放签名', async () => {
  const invalid = [other + 'bad.m3u8', privateUrl.replace(id(3), id(4)),
    privateUrl.replace(privateHost, privateHost + '.example.org'),
    folder + '../bad.m3u8', folder + '%2e%2e/bad.m3u8', folder + 'bad\\path.m3u8'];
  for (const response of [302, Object.assign(new Error('offline'), {code: 'E_TIMEOUT'})]) {
    const {api, requests} = plugin('video', (url, opts) => {
      if (url === lessonUrl) return protectedLesson([...invalid, privateUrl]);
      if (url === sso) return sample();
      assert.equal(opts.redirect, 'manual');
      if (response instanceof Error) throw response;
      return response;
    }, new Map(), prefs);
    await assert.rejects(api.play(params), {code: response.code ?? 'E_HTTP'});
    assert.deepEqual(requests, [lessonUrl, sso, privateUrl]);
  }
});

test('受保护清单含专用密钥、回显凭据或登录页面时不交给播放器', async () => {
  const data = sample();
  for (const response of ['<html>Login</html>', hls + '\n#EXT-X-KEY:METHOD=SAMPLE-AES,URI="key"',
    hls + '?id=' + data.access_token, hls + '?id=' + data.mac_key]) {
    const {api} = plugin('video', url => url === lessonUrl ? protectedLesson() :
      url === sso ? data : response, new Map(), prefs);
    await assert.rejects(api.play(params), {code: response.startsWith('<') ? 'E_PERMISSION' : 'E_UNSUPPORTED'});
  }
});
