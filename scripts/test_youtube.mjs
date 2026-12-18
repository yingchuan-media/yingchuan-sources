import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';

const bundle = JSON.parse(readFileSync(new URL('../plugins/video-youtube.ycplugin', import.meta.url)));
const id = 'Bc3iC4g69fs';
const denied = {playabilityStatus: {status: 'LOGIN_REQUIRED', reason: '请登录，以便我们确认你不是聊天机器人'}};
const stream = {
  playabilityStatus: {status: 'OK'},
  videoDetails: {title: '测试视频'},
  streamingData: {formats: [{url: 'https://test.googlevideo.com/demo', height: 720}]},
};
function fixture({watch = denied, player = denied, menu = {}, initial = null, manifest = "", manifestStatus = 200, loggedIn = true, config = {}} = {}) {
  const requests = [];
  const logs = [];
  let cookie = 'SID=fixture; SAPISID=fixture';
  const host = {
    log: line => logs.push(line),
    cookie: {get: () => cookie, clear: () => { cookie = ''; }},
    error: (code, message) => Object.assign(new Error(message), {code}),
    http: {request: async req => {
      requests.push(req);
      if (req.url.startsWith('https://manifest.googlevideo.com/')) {
        if (typeof manifest === 'function') return manifest(req);
        return {status: manifestStatus, body:manifest};
      }
      if (req.url.includes('/watch?')) {
        const cfg = {LOGGED_IN: loggedIn, SESSION_INDEX: 2, ...config};
        return {status: 200, body: 'ytcfg.set(' + JSON.stringify(cfg) + ');var ytInitialPlayerResponse = ' + JSON.stringify(watch) + ';' +
          (initial ? 'var ytInitialData = ' + JSON.stringify(initial) + ';' : '')};
      }
      if (req.url.includes('/next?')) {
        return {status: 200, body: {videoPrimaryInfoRenderer: {title: {simpleText: '测试视频'}}}};
      }
      if (req.url.includes('/account_menu?')) {
        if (menu instanceof Error) throw menu;
        return {status: 200, body: menu};
      }
      assert.ok(req.url.includes('/player?'));
      return {status: 200, body: player};
    }},
  };
  const plugin = new Function('host', bundle.files['main.js'].replace('export default {', 'return {'))(host);
  return {plugin, requests, logs, setSession: value => { cookie = value; }};
}

test('detail can show metadata while a verified session still needs YouTube confirmation', async () => {
  const {plugin, requests} = fixture();
  assert.equal((await plugin.detail({id})).title, '测试视频');
  await assert.rejects(plugin.play({id}), e => e.code === 'E_LOGIN_REQUIRED' &&
    e.message.includes('验证') && !/已过期|代理节点|fixture/.test(e.message));
  assert.equal(requests.filter(r => r.url.includes('/player?')).length, 0);
  assert.ok(requests.length <= 3);
});

test('logged-out watch response never attempts an anonymous fallback with stale cookies', async () => {
  const {plugin, requests} = fixture({loggedIn: false, player: stream});
  await assert.rejects(plugin.play({id}), e => e.code === 'E_LOGIN_REQUIRED' && e.message.includes('重新登录'));
  assert.equal(requests.length, 1);
});

test('watch session metadata is used even without an STS or visitor ID', async () => {
  const {plugin, requests} = fixture({watch: {playabilityStatus: {status: 'OK'}}, player: stream});
  assert.equal((await plugin.play({id})).streams[0].url, stream.streamingData.formats[0].url);
  assert.equal(requests.length, 2);
  assert.equal(requests[1].headers['X-Goog-AuthUser'], '2');
  assert.ok(!requests[1].omitCookies);
});

test('a direct watch stream is reusable only within its own session', async () => {
  const {plugin, requests, setSession} = fixture({watch: stream});
  await plugin.detail({id});
  const n = requests.length;
  await plugin.play({id});
  assert.equal(requests.length, n);
  setSession('SID=other; SAPISID=other');
  await plugin.play({id});
  assert.equal(requests.length, n + 1);
  await plugin.accountLogout();
  setSession('SID=other; SAPISID=other');
  await plugin.play({id});
  assert.equal(requests.length, n + 2);
});

test('account menu requires evidence, preserves transient errors and recognizes a real account', async () => {
  const loggedOut = {responseContext: {mainAppWebResponseContext: {loggedOut: true}}};
  assert.deepEqual(await fixture({menu: loggedOut}).plugin.accountProfile(), {loggedIn: false});
  await assert.rejects(fixture({menu: new Error('offline')}).plugin.accountProfile(), /offline/);
  await assert.rejects(fixture().plugin.accountProfile(), e => e.code === 'E_PARSE');
  const menu = {activeAccountHeaderRenderer: {accountName: {simpleText: '测试用户'}}};
  assert.equal((await fixture({menu}).plugin.accountProfile()).nickname, '测试用户');
});

test('no login cookies: anonymous playback still works without sending credentials', async () => {
  const {plugin, requests, setSession} = fixture({player: stream});
  setSession('');
  assert.equal((await plugin.play({id})).streams.length, 1);
  assert.equal(requests[0].omitCookies, true);
  assert.equal(requests[0].headers.Authorization, undefined);
});

test('the desktop raw-cookie target and playback origin match', () => {
  const login = new URL(bundle.manifest.loginUrl);
  assert.equal(login.origin, 'https://www.youtube.com');
  assert.equal(login.pathname, '/signin');
  assert.equal(login.searchParams.get('next'), '/');
});

const watchOnly = {playabilityStatus: {status: 'OK'}, videoDetails: {title: '视频详情'}};
const config = {
  INNERTUBE_CONTEXT: {client: {
    clientName: 'WEB', clientVersion: '2.20261216.00.00', hl: 'zh-Hans', gl: 'HK',
    visitorData: 'synthetic-visitor', userAgent: 'Ignored-Page-Value', extra: 'private',
  }},
  DATASYNC_ID: 'personal-id||',
};

test('logged-in player uses current watch context and lets the host retain the login browser', async () => {
  const {plugin, requests} = fixture({watch: watchOnly, config, player: stream});
  await plugin.play({id: 'fSFzi6MrR6k'});
  const [watch, player] = requests;
  assert.equal(watch.url, 'https://www.youtube.com/watch?v=fSFzi6MrR6k');
  assert.equal(watch.headers['User-Agent'], undefined);
  assert.equal(player.headers['User-Agent'], undefined);
  assert.equal(player.headers.Referer, watch.url);
  const client = JSON.parse(player.body).context.client;
  assert.equal(client.clientVersion, config.INNERTUBE_CONTEXT.client.clientVersion);
  assert.equal(player.headers['X-YouTube-Client-Version'], client.clientVersion);
  assert.equal(client.userAgent, undefined);
  assert.equal(client.extra, undefined);
  assert.equal(client.gl, 'HK');
  assert.equal(client.hl, 'zh-Hans');
  assert.equal(client.visitorData, 'synthetic-visitor');
  assert.equal(player.headers['X-Goog-PageId'], undefined);
  assert.equal(player.headers['X-Goog-AuthUser'], '2');
});

test('explicit channel and personal sessions are not conflated', async () => {
  const {plugin, requests} = fixture({watch: watchOnly, player: stream, config: {
    INNERTUBE_CLIENT_VERSION: '2.20261217.00.00', DATASYNC_ID: 'channel-id||user-id',
  }});
  await plugin.play({id});
  assert.equal(requests[1].headers['X-Goog-PageId'], 'channel-id');
  assert.equal(requests[1].headers['X-YouTube-Client-Version'], '2.20261217.00.00');
});

test('signed watch succeeds but player requires verification: stop and report the correct stage', async () => {
  const {plugin, requests, logs} = fixture({watch: watchOnly, config, player: denied});
  await assert.rejects(plugin.play({id: 'fSFzi6MrR6k'}), e =>
    e.code === 'E_LOGIN_REQUIRED' && e.message.includes('播放接口') && !/重新登录|过期/.test(e.message));
  assert.equal(requests.length, 2);
  const log = logs.join(' ');
  assert.match(log, /watch=OK/);
  assert.match(log, /player=LOGIN_REQUIRED/);
  assert.doesNotMatch(log, /fixture|SID|synthetic-visitor|personal-id|Authorization|https:/);
});

test('denied watch page cannot be turned into a playback success by stream fields', async () => {
  const {plugin, requests} = fixture({watch: {...stream, ...denied}, player: stream});
  await assert.rejects(plugin.play({id}), e => e.code === 'E_LOGIN_REQUIRED');
  assert.equal(requests.length, 1);
});

const master = 'https://manifest.googlevideo.com/api/manifest/hls_playlist/index.m3u8?sig=fixture';
const sparse = {...watchOnly, streamingData: {
  formats: [{height: 360, url: 'https://test.googlevideo.com/360.mp4'}],
  hlsManifestUrl: master,
}};
const ua = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36';
const webCfg = {INNERTUBE_CONTEXT: {client: {...config.INNERTUBE_CONTEXT.client, userAgent: ua + ',gzip(gfe)'}}};
const hls = '#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=650000,CODECS="avc1.42c01e,mp4a.40.2",RESOLUTION=640x360\n360.m3u8?sig=a%2Fb\n' +
  '#EXT-X-STREAM-INF:BANDWIDTH=4000000,RESOLUTION=1920x1080,FRAME-RATE=59.94\nhttps://test.googlevideo.com/1080/index.m3u8?sig=b%2Fc\n';
const video = (height, codec = 'avc1', fps = 30, bitrate = 300) => ({
  height, fps, bitrate, mimeType: (codec === 'vp09' ? 'video/webm' : 'video/mp4') + '; codecs="' + codec + '"',
  url: 'https://test.googlevideo.com/' + [height, codec, fps, bitrate].join('/'),
});
const audio = {mimeType: 'audio/mp4; codecs="mp4a.40.2"', url: 'https://test.googlevideo.com/audio'};
const dash = {...watchOnly, streamingData: {adaptiveFormats: [audio, ...[144,240,360,480,720,1080].map(h => video(h)),
  video(1080, 'avc1', 60), video(1080, 'avc1', 60, 600), video(720, 'vp09'), video(2160, 'av01')]}};

test('sparse watch response gets one same-session WEB supplement and explicit HLS qualities', async () => {
  const {plugin, requests, logs} = fixture({watch: sparse, config: webCfg, player: dash, manifest: hls});
  await plugin.detail({id});
  assert.equal(requests.length, 2);
  const {streams} = await plugin.play({id});
  assert.equal(requests.filter(r => r.url.includes('/player?')).length, 1);
  assert.equal(requests.filter(r => r.url.includes('/watch?')).length, 1);
  const req = requests.find(r => r.url === master);
  assert.equal(req.omitCookies, true);
  assert.equal(req.redirect, 'manual');
  assert.deepEqual(req.headers, {'User-Agent':ua, Origin:'https://www.youtube.com', Referer:'https://www.youtube.com/'});
  assert.ok(bundle.manifest.permissions.http.includes('manifest.googlevideo.com'));
  assert.ok(!bundle.manifest.permissions.http.includes('*.googlevideo.com'));
  for (const s of streams) {
    assert.deepEqual(s.headers, req.headers);
    if (s.audioUrl) assert.deepEqual(s.audioHeaders, s.headers);
  }
  assert.ok(streams.length > 12);
  assert.ok(streams.some(s => s.name === '360P · MP4 兼容'));
  assert.ok(streams.some(s => s.name === 'HLS 自适应'));
  assert.ok(streams.some(s => s.name === '1080P60 · HLS' && s.url.endsWith('?sig=b%2Fc')));
  assert.ok(streams.some(s => s.url === master.split('index.')[0] + '360.m3u8?sig=a%2Fb'));
  assert.doesNotMatch(logs.join(' '), /fixture|sig=|googlevideo|visitor|https:/);
});

test('dual track retains low tiers, high frame rate, alternate codecs and best bitrate', async () => {
  const {plugin,requests} = fixture({watch: dash});
  const {streams} = await plugin.play({id});
  assert.equal(requests.length, 1);
  assert.equal(streams.length, 9);
  for (const h of [144,240,360,480,720,1080]) assert.ok(streams.some(s => s.name === h+'P · AVC'));
  assert.ok(streams.some(s => s.name === '1080P60 · AVC' && s.url.endsWith('/600')));
  assert.ok(streams.some(s => s.name === '720P · VP9'));
  assert.ok(streams.some(s => s.name === '4K · AV1'));
  assert.ok(streams.every(s => s.audioUrl === audio.url));
});

test('HLS variants keep linked audio and reject foreign and unresolved groups', async () => {
  const manifest = '#EXTM3U\n#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="a",NAME="A, main",DEFAULT=YES,URI="/a.m3u8"\n' +
    '#EXT-X-STREAM-INF:BANDWIDTH=2000000,AUDIO="a",RESOLUTION=1280x720\nv.m3u8\n' +
    '#EXT-X-STREAM-INF:BANDWIDTH=2000000,AUDIO="other",RESOLUTION=1920x1080\nv2.m3u8\n' +
    '#EXT-X-STREAM-INF:BANDWIDTH=2000000,RESOLUTION=854x480\nhttps://test.googlevideo.com.evil.example/v.m3u8\n';
  const {streams} = await fixture({watch: sparse, player: watchOnly, manifest}).plugin.play({id});
  const fixed = streams.filter(s => s.name.endsWith('· HLS'));
  assert.equal(fixed.length, 1);
  assert.match(fixed[0].hlsManifest, /URI="https:\/\/manifest.googlevideo.com\/a.m3u8"/);
  assert.ok(fixed[0].hlsManifest.includes(fixed[0].url));
  assert.ok(!fixed[0].hlsManifest.includes('v2.m3u8'));
});

test('refused WEB response stops resolution, refused manifest is not advertised as playable', async () => {
  const f = fixture({watch: sparse, player: denied, manifest: hls});
  await assert.rejects(f.plugin.play({id}), e => e.code === 'E_LOGIN_REQUIRED');
  assert.equal(f.requests.length, 2);
  const g = fixture({watch: sparse, player: watchOnly, manifestStatus:403, manifest: hls});
  assert.deepEqual((await g.plugin.play({id})).streams.map(s => s.name), ['360P · MP4 兼容']);
  assert.match(g.logs.join(' '), /403/);
});

test('no credential forwarding to untrusted manifest hosts and no false tiers from malformed manifests', async () => {
  const watch = {...sparse, streamingData:{...sparse.streamingData, hlsManifestUrl:'https://manifest.googlevideo.com@evil.example/api/manifest/test'}};
  const f = fixture({watch, player: watchOnly});
  const r = await f.plugin.play({id});
  assert.equal(r.streams.length, 1);
  assert.ok(!f.requests.some(req => req.url.includes('evil.example')));
  const g = fixture({watch: sparse, player: watchOnly, manifest:'<html>bad</html>', config});
  const list = (await g.plugin.play({id})).streams;
  assert.equal(list.length, 1);
  assert.ok(!JSON.stringify(list).includes('Ignored-Page-Value'));
});

test('a low-only MP4 watch response also gets supplemented without losing its fallback', async () => {
  const watch = {...sparse, streamingData: {formats: sparse.streamingData.formats}};
  const f = fixture({watch, player: dash});
  const {streams} = await f.plugin.play({id});
  assert.equal(f.requests.length, 2);
  assert.ok(streams.some(s => s.name === '4K · AV1'));
  assert.ok(streams.some(s => s.name === '360P · MP4 兼容'));
});

test('original quality labels are preserved on cropped and vertical video', async () => {
  const watch = {...watchOnly, streamingData: {adaptiveFormats: [
    audio, {...video(800), width:1920, qualityLabel:'1080p'}, {...video(1280), width:720},
  ]}};
  const {streams} = await fixture({watch}).plugin.play({id});
  assert.deepEqual(streams.map(s => s.name), ['1080P · AVC', '720P · AVC']);
});

test('denied HLS-only manifest reports the media error without another login prompt', async () => {
  const watch = {...watchOnly, streamingData: {hlsManifestUrl:master}};
  const f = fixture({watch, player:watchOnly, manifestStatus:403});
  await assert.rejects(f.plugin.play({id}), e => e.code === 'E_HTTP' && /403/.test(e.message) && !/登录/.test(e.message));
  assert.equal(f.requests.length, 3);
});

test('a malformed audio URI cannot inject another host into an inline playlist', async () => {
  const manifest = '#EXTM3U\n#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="a",NAME="Main",URI="https://unsafe.example/bad",URI="a.m3u8"\n' +
    '#EXT-X-STREAM-INF:BANDWIDTH=2000000,AUDIO="a",RESOLUTION=1280x720\nv.m3u8\n';
  const {streams} = await fixture({watch:sparse, player:watchOnly, manifest}).plugin.play({id});
  assert.ok(!JSON.stringify(streams).includes('unsafe.example'));
});

test('cropped HLS video uses the rendition tier while preserving actual URLs', async () => {
  const sizes = ['256x128','428x214','640x320','856x428','1280x640','1920x960'];
  const manifest = '#EXTM3U\n' + sizes.map((size, i) =>
    '#EXT-X-STREAM-INF:BANDWIDTH=2000000,RESOLUTION=' + size + '\n' +
    'https://manifest.googlevideo.com/api/manifest/hls_playlist/itag/' + (91+i) + '/index.m3u8\n'
  ).join('');
  const f = fixture({watch:sparse, player:watchOnly, manifest});
  const {streams} = await f.plugin.play({id});
  assert.deepEqual(streams.filter(s => s.name.endsWith('· HLS')).map(s => s.name),
    [1080,720,480,360,240,144].map(p => p + 'P · HLS'));
  assert.ok(streams[0].url.endsWith('/itag/96/index.m3u8'));
  assert.equal(streams.length, 8);
});

test('a web MP4 with SABR-only alternate tracks carries only the public script revision', async () => {
  const url = 'https://example.googlevideo.com/videoplayback?itag=18&n=fixture&sig=fixture';
  const watch = {...watchOnly, adPlacements: [{}], streamingData: {
    formats: [{url, height: 360}],
    serverAbrStreamingUrl: 'https://example.googlevideo.com/private',
    adaptiveFormats: Array.from({length: 36}, (_, itag) => ({itag})),
  }};
  const f = fixture({watch, player:watch, config: {PLAYER_JS_URL:'/s/player/a123b456/player_ias.vflset/zh_CN/base.js'}});
  const result = await f.plugin.play({id:'kFoGeFoXcEU'});
  assert.equal(result.youtubePlayerId, 'a123b456');
  assert.equal(result.streams.length, 1);
  assert.equal(result.streams[0].url, url);
  assert.match(f.logs.join(' '), /urls=1\/37 sabr=true playerVersion=true/);
  assert.doesNotMatch(f.logs.join(' '), /sig=|private|fixture|googlevideo/);
});

test('unknown script revisions are omitted and no remote script is run by the plugin', async () => {
  const f = fixture({watch:stream, config: {PLAYER_JS_URL:'/s/player/../bad/base.js'}});
  assert.equal((await f.plugin.play({id})).youtubePlayerId, undefined);
  assert.equal(f.requests.length, 1);
});

const sabrOnly = {...watchOnly, streamingData: {
  serverAbrStreamingUrl: 'https://test.googlevideo.com/private',
  adaptiveFormats: Array.from({length:34}, (_, itag) => ({itag})),
  formats: [{height:360, url:'https://test.googlevideo.com/360.mp4?n=fixture'}],
}};

test('fresh desktop runtimes share one authenticated watch request and request HLS for SABR', async () => {
  const d = fixture({watch:sabrOnly, initial:{contents:{}}, config:webCfg});
  const detail = await d.plugin.detail({id, _ycWatch:true});
  assert.equal(d.requests.length, 1);
  assert.equal(detail._ycWatch.video,id);
  const p = fixture({player:sparse, manifest:hls});
  const {streams} = await p.plugin.play({id, _ycWatch:detail._ycWatch});
  assert.equal(p.requests.length,2);
  const [player, playlist] = p.requests;
  assert.ok(player.url.includes('/player?'));
  assert.equal(player.headers['X-YouTube-Client-Version'],webCfg.INNERTUBE_CONTEXT.client.clientVersion);
  assert.equal(playlist.omitCookies,true);
  assert.ok(streams.some(s => s.name==='1080P60 · HLS'));
  assert.ok(streams.some(s => s.name==='360P · MP4 兼容' && s.headers['User-Agent']===ua));
  assert.doesNotMatch(p.logs.join(' '), /SID=|fixture|visitor|private|https:/);
});

test('desktop handoff is opt-in and discarded after a change of video or account', async () => {
  const normal = await fixture({watch:sabrOnly}).plugin.detail({id});
  assert.equal(normal._ycWatch, undefined);
  const detail = await fixture({watch:sabrOnly}).plugin.detail({id, _ycWatch:true});
  for (const change of ['video', 'account']) {
    const p = fixture({watch:denied});
    if (change==='account') p.setSession('SID=other; SAPISID=other');
    await assert.rejects(p.plugin.play({id:change==='video'?'kFoGeFoXcEU':id,_ycWatch:detail._ycWatch}),
      e => e.code === 'E_LOGIN_REQUIRED');
    assert.ok(p.requests[0].url.includes('/watch?'));
  }
});

test('a denied SABR supplement is never replaced with stale URLs', async () => {
  const p = fixture({watch:sabrOnly,player:denied});
  await assert.rejects(p.plugin.play({id}),e=>e.code==='E_LOGIN_REQUIRED');
  assert.equal(p.requests.length,2);
});

test('a transient HLS timeout gets a single short retry and refusals stay terminal', async () => {
  const timeouts = [];
  const f = fixture({watch:sabrOnly, player:sparse, manifest:req=>{
    timeouts.push(req.timeout);
    if (timeouts.length === 1) throw Object.assign(new Error('timeout'),{code:'E_TIMEOUT'});
    return {status:200,body:hls};
  }});
  assert.ok((await f.plugin.play({id})).streams.some(s=>s.name==='1080P60 · HLS'));
  assert.deepEqual(timeouts,[4500,2500]);
  const refused = fixture({watch:sabrOnly, player:sparse, manifestStatus:403});
  await refused.plugin.play({id});
  assert.equal(refused.requests.filter(r=>r.url===master).length,1);
});

test('HLS supplement replaces empty WATCH captions with matching timed text and headers', async () => {
  const captions = source => ({playerCaptionsTracklistRenderer: {captionTracks: [
    {baseUrl:'https://www.youtube.com/api/timedtext?source='+source+'&fmt=srv3', languageCode:'zh'},
    {baseUrl:'https://invalid.example/api/timedtext?lang=en', languageCode:'en'},
  ]}});
  const watch = {...sabrOnly, videoDetails:{title:'测试视频',channelId:'UCabcdefghijklmnopqrstuv'},
    captions:captions('watch')};
  const f = fixture({watch, player:{...sparse, captions:captions('player')}, manifest:hls, config:webCfg});
  const detail = await f.plugin.detail({id, _ycWatch:true});
  const result = await f.plugin.play({id, _ycWatch:detail._ycWatch});
  assert.equal(result.subtitles.length,1);
  const [cc] = result.subtitles;
  assert.equal(cc.url,'https://www.youtube.com/api/timedtext?source=player&fmt=vtt');
  assert.equal(cc.headers['User-Agent'],result.streams.find(x=>x.format==='hls').headers['User-Agent']);
  assert.ok(cc.headers['User-Agent']);
  assert.doesNotMatch(JSON.stringify(cc),/cookie|fixture|authorization/i);
  assert.equal(f.requests.length,3);
  const fallback = await fixture({watch,player:sparse,manifest:hls}).plugin.play({id});
  assert.match(fallback.subtitles[0].url,/source=watch/);
});

const continuation = token => ({continuationItemRenderer:{continuationEndpoint:{continuationCommand:{token}}}});
function listFixture(resolve) {
  const store = new Map();
  const host = {
    cookie:{get:()=>''}, storage:store,
    error:(code,message)=>Object.assign(new Error(message),{code}),
    http:{request:async req=>({status:200,body:resolve(JSON.parse(req.body))})},
  };
  return () => new Function('host',bundle.files['main.js'].replace('export default {','return {'))(host);
}

test('channel sorting and top-level pagination work across separate calls',async()=>{
  const channel='UCabcdefghijklmnopqrstuv';
  const video=videoId=>({videoRenderer:{videoId,title:{simpleText:'测试作品'}}});
  const make=listFixture(({continuation:token})=>{
    if (!token) return {richGridRenderer:{
      header:{chipViewModel:{text:'最早',continuationCommand:{token:'sort-oldest'}}},
      contents:[video('aaaaaaaaaaa'),continuation('next-latest')],
    }};
    const rows = {'sort-oldest':[video('bbbbbbbbbbb'),continuation('next-oldest')],
      'next-latest':[video('ccccccccccc')], 'next-oldest':[video('ddddddddddd')]}[token];
    assert.ok(rows);
    return {appendContinuationItemsAction:{continuationItems:rows}};
  });
  for(const [sort,page,letter] of [['pubdate',1,'a'],['oldest',1,'b'],['pubdate',2,'c'],['oldest',2,'d']]){
    const result=await make().person({id:channel,sort,page});
    assert.equal(result.works[0].id,letter.repeat(11));
    assert.equal(result.hasMore,page===1);
  }
});

test('comment sorting uses the server and ignores nested reply continuations',async()=>{
  assert.ok(bundle.manifest.capabilities.includes('comments'));
  const make=listFixture(({continuation:token})=>{
    if (!token) return {itemSectionRenderer:{targetId:'comments-section',contents:[continuation('hot')]}};
    assert.ok(['hot','new','page2'].includes(token));
    const header={commentsHeaderRenderer:{countText:'24 条评论',subMenuItems:[{},
      {title:'最新',serviceEndpoint:{continuationCommand:{token:'new'}}}]}};
    const thread={commentThreadRenderer:{commentViewModel:{commentViewModel:{commentKey:'key'}},replies:[continuation('reply-only')]}};
    const rows=[header,thread];
    if(token==='hot') rows.push(continuation('page2'));
    return {reloadContinuationItemsCommand:{targetId:'comments-section',continuationItems:rows},
      commentEntityPayload:{key:'key',properties:{commentId:token,content:{content:'测试'}},
        author:{displayName:'作者'},toolbar:{likeCountNotliked:'1.2万'}}};
  });
  for (const [sort,page,expected] of [['hot',1,'hot'],['time',1,'new'],['hot',2,'page2']]){
    const r=await make().comments({seriesId:id,sort,page});
    assert.equal(r.items[0].id,expected);
    assert.equal(r.items[0].likes,12000);
    assert.equal(r.total,24);
    assert.equal(r.hasMore,expected==='hot');
  }
  assert.equal((await make().comments({id,page:3})).items.length,0);
});

test('home recommendation paginates across fresh runtimes for both browse and search fallback', async () => {
  const video = videoId => ({videoRenderer: {videoId, title: {simpleText: '推荐视频'}}});
  // Case 1: FEwhat_to_watch browse succeeds and paginates via browse continuation
  const calls1 = [];
  const store1 = new Map();
  const host1 = {
    cookie: {get: () => ''}, storage: store1,
    error: (code, message) => Object.assign(new Error(message), {code}),
    http: {request: async req => {
      const body = JSON.parse(req.body);
      calls1.push({url: req.url, body});
      if (body.browseId === 'FEwhat_to_watch') {
        return {status: 200, body: {richGridRenderer: {contents: [video('aaaaaaaaaaa'), continuation('tok-browse-2')]}}};
      }
      if (body.continuation === 'tok-browse-2') {
        assert.ok(req.url.includes('/browse?'));
        return {status: 200, body: {appendContinuationItemsAction: {continuationItems: [video('bbbbbbbbbbb'), continuation('tok-browse-3')]}}};
      }
      if (body.continuation === 'tok-browse-3') {
        assert.ok(req.url.includes('/browse?'));
        return {status: 200, body: {appendContinuationItemsAction: {continuationItems: [video('ccccccccccc')]}}};
      }
      throw new Error('unexpected request ' + req.url);
    }},
  };
  const make1 = () => new Function('host', bundle.files['main.js'].replace('export default {', 'return {'))(host1);
  const p1 = await make1().home();
  assert.equal(p1.items[0].id, 'aaaaaaaaaaa');
  assert.equal(p1.hasMore, true);
  assert.equal(p1.nextCursor, 'browse:tok-browse-2');
  const p2 = await make1().category({id: 'hot', page: 2, cursor: p1.nextCursor});
  assert.equal(p2.items[0].id, 'bbbbbbbbbbb');
  assert.equal(p2.hasMore, true);
  assert.equal(p2.nextCursor, 'browse:tok-browse-3');
  // Even without explicit cursor, storage backup serves page 3
  const p3 = await make1().category({id: 'hot', page: 3});
  assert.equal(p3.items[0].id, 'ccccccccccc');
  assert.equal(p3.hasMore, false);

  // Case 2: FEwhat_to_watch empty -> falls back to search and paginates via search continuation
  const store2 = new Map();
  const host2 = {
    cookie: {get: () => ''}, storage: store2,
    error: (code, message) => Object.assign(new Error(message), {code}),
    http: {request: async req => {
      const body = JSON.parse(req.body);
      if (req.url.includes('/browse?')) return {status: 200, body: {}};
      assert.ok(req.url.includes('/search?'));
      if (!body.continuation) {
        return {status: 200, body: {contents: [video('ddddddddddd'), continuation('tok-search-2')]}};
      }
      assert.equal(body.continuation, 'tok-search-2');
      return {status: 200, body: {contents: [video('eeeeeeeeeee')]}};
    }},
  };
  const make2 = () => new Function('host', bundle.files['main.js'].replace('export default {', 'return {'))(host2);
  const s1 = await make2().home();
  assert.equal(s1.items[0].id, 'ddddddddddd');
  assert.equal(s1.nextCursor, 'search:tok-search-2');
  const s2 = await make2().category({id: 'hot', page: 2, cursor: s1.nextCursor});
  assert.equal(s2.items[0].id, 'eeeeeeeeeee');
  assert.equal(s2.hasMore, false);
});

test('multi-audio 404 HLS variants fall back to DASH with original audio and keep captions', async () => {
  const multiMaster = '#EXTM3U\n' +
    '#EXT-X-STREAM-INF:BANDWIDTH=5741428,CODECS="mp4a.40.2,avc1.64002A",RESOLUTION=1920x1080,FRAME-RATE=60\n' +
    'https://manifest.googlevideo.com/api/manifest/hls_playlist/itag/301/default/index.m3u8\n' +
    '#EXT-X-STREAM-INF:BANDWIDTH=5741125,CODECS="mp4a.40.2,avc1.64002A",RESOLUTION=1920x1080,FRAME-RATE=60,YT-EXT-XTAGS="ChQKBWFjb250EgtkdWJiZWQtYXV0bw",YT-EXT-AUDIO-CONTENT-ID="en-US.10"\n' +
    'https://manifest.googlevideo.com/api/manifest/hls_playlist/itag/301/dub/index.m3u8\n';
  const dubAudio = {mimeType: 'audio/mp4; codecs="mp4a.40.2"', bitrate: 192000, url: 'https://test.googlevideo.com/audio-dub',
    audioTrack: {id: 'en-US.10', audioIsDefault: false, displayName: '英语 (US)'}};
  const origAudio = {mimeType: 'audio/mp4; codecs="mp4a.40.2"', bitrate: 128000, url: 'https://test.googlevideo.com/audio-orig',
    audioTrack: {id: 'zh-Hant.4', audioIsDefault: true, displayName: '中文（繁体）原始'}};
  const tvDash = {...watchOnly, streamingData: {adaptiveFormats: [dubAudio, origAudio, video(1080, 'avc1', 60, 5000)]}};
  const captions = {playerCaptionsTracklistRenderer: {captionTracks: [
    {baseUrl: 'https://www.youtube.com/api/timedtext?lang=zh&fmt=srv3', languageCode: 'zh'},
  ]}};
  let playerCalls = 0;
  const requests = [];
  const host = {
    log: () => {},
    cookie: {get: () => 'SID=fixture; SAPISID=fixture', clear: () => {}},
    error: (code, message) => Object.assign(new Error(message), {code}),
    http: {request: async req => {
      requests.push(req);
      if (req.url.includes('/watch?')) {
        return {status: 200, body: 'ytcfg.set(' + JSON.stringify({LOGGED_IN: true, STS: 20500, PLAYER_JS_URL: '/s/player/e03ac44d/player_ias.vflset/zh_CN/base.js'}) +
          ');var ytInitialPlayerResponse = ' + JSON.stringify(sabrOnly) + ';'};
      }
      if (req.url.includes('/player?')) {
        playerCalls++;
        if (playerCalls === 1) return {status: 200, body: {...sparse, captions}};
        const body = JSON.parse(req.body);
        assert.equal(body.context.client.clientName, 'TVHTML5');
        assert.equal(body.context.client.deviceMake, 'Samsung');
        return {status: 200, body: tvDash};
      }
      if (req.url === master) return {status: 200, body: multiMaster};
      if (req.method === 'HEAD' && req.url.includes('/default/index.m3u8')) return {status: 404, body: ''};
      throw new Error('unexpected ' + req.method + ' ' + req.url);
    }},
  };
  const plugin = new Function('host', bundle.files['main.js'].replace('export default {', 'return {'))(host);
  const res = await plugin.play({id: '7rICZKneSRw'});
  assert.equal(res.youtubePlayerId, 'e03ac44d');
  assert.ok(!res.streams.some(s => s.format === 'hls'));
  assert.equal(res.streams[0].name, '1080P60 · AVC');
  assert.equal(res.streams[0].audioUrl, origAudio.url);
  assert.ok(res.streams.some(s => s.name === '360P · MP4 兼容'));
  assert.equal(res.subtitles.length, 1);
  assert.match(res.subtitles[0].url, /fmt=vtt/);
});
