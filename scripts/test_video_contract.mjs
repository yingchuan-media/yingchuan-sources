import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';

// Exercise the shipped JS in fresh runtimes. No HTTP, credentials, or media.
function load(name, calls = {}, storage = new Map(), cookie = '', has) {
  const {manifest, files} = JSON.parse(readFileSync(new URL(`../plugins/video-${name}.ycplugin`, import.meta.url)));
  const host = {
    storage, has, cookie: {get: () => cookie},
    error: (code, message) => Object.assign(new Error(message), {code}),
    http: {request: async req => ({status: 200, body: calls.next(JSON.parse(req.body))})},
  };
  const inject = Object.keys(calls).filter(key => key !== 'next').map(key => `${key} = calls.${key};`).join('\n');
  const code = files[manifest.entry].replace('export default {', `${inject}\nreturn {`);
  const plugin = new Function('host', 'calls', code)(host, calls);
  return {plugin, manifest};
}

const vid = 'aaaaaaaaaaa';
const continuation = token => ({continuationItemRenderer: {continuationEndpoint: {continuationCommand: {token}}}});
const legacy = id => ({commentRenderer: {commentId: id, contentText: {simpleText: 'text'}, replyCount: 3}});
const thread = id => ({commentThreadRenderer: {comment: legacy(id), replies: {
  commentRepliesRenderer: {contents: [continuation(`first-${id}`)]},
}}});

test('each versioned feature is backed by real exports, including independent replies', () => {
  const expected = {
    youtube: ['playback.externalAudio', 'playback.externalSubtitles', 'video.homeContinuation', 'video.comments', 'video.commentReplies', 'person.sort'],
    bilibili: ['playback.externalAudio', 'video.homeContinuation', 'video.comments', 'video.commentReplies', 'person.sort'],
    douyin: ['video.homeContinuation', 'video.comments', 'video.commentReplies'],
    renren: ['video.homeContinuation', 'video.comments'],
  };
  for (const [name, features] of Object.entries(expected)) {
    const {plugin, manifest} = load(name);
    assert.deepEqual(manifest.requiredCapabilities, Object.fromEntries(features.map(key => [key, 1])));
    for (const method of ['play', 'home', 'category', 'comments', 'person', 'commentReplies']) {
      assert.equal(typeof plugin[method] === 'function', manifest.capabilities.includes(method), `${name}.${method}`);
    }
  }
});

test('YouTube isolates each thread across runtimes, video IDs, sessions and sorts', async () => {
  const storage = new Map();
  const calls = [];
  function next({continuation: token}) {
    calls.push(token);
    if (!token) return {itemSectionRenderer: {targetId: 'comments-section', contents: [continuation('top')]}};
    if (token === 'top') return {reloadContinuationItemsCommand: {targetId: 'comments-section', continuationItems: [
      thread('a'), thread('b'), {commentThreadRenderer: {comment: legacy('no-token')}}, continuation('more-top'),
    ]}};
    if (token === 'more-top') return {appendContinuationItemsAction: {targetId: 'comments-section', continuationItems: [thread('c')]}};
    const parent = token.slice(-1);
    return {onResponseReceivedEndpoints: [
      {appendContinuationItemsAction: {targetId: 'comments-section', continuationItems: [thread('wrong')]}},
      {appendContinuationItemsAction: {targetId: 'comment-replies-item-' + parent, continuationItems: [
        {commentViewModel: {commentViewModel: {commentKey: 'key'}}}, legacy(token),
        {continuationItemRenderer: {button: {buttonRenderer: {command: {continuationCommand: {token: 'next-' + parent}}}}}},
      ]}},
    ], commentEntityPayload: {key: 'key', properties: {commentId: token, content: {content: 'reply'}}}};
  }
  const make = cookie => load('youtube', {next}, storage, cookie).plugin;
  const arg = {id: vid, sort: 'hot'};
  const first = await make().comments(arg);
  assert.equal(first.items[0].replyCount, 3);
  assert.ok(!first.items[2].replyCount);
  assert.equal(first.nextCursor, 2);
  assert.ok(!('total' in first));
  const a = {...arg, parentId: 'a'};
  for (const bad of [{...a, sort: 'time'}, {...a, id: 'bbbbbbbbbbb'}, {...a, parentId: 'missing'}]) {
    await assert.rejects(make().commentReplies(bad), {code: 'E_PARSE'});
  }
  await assert.rejects(make('SID=fixture; SAPISID=fixture').commentReplies(a), {code: 'E_PARSE'});
  assert.equal(calls.length, 2);
  const reply = await make().commentReplies(a);
  assert.deepEqual(reply.items.map(r => r.id), ['first-a']);
  assert.equal(typeof reply.nextCursor, 'string');
  await assert.rejects(make().commentReplies({...a, parentId: 'b', page: 2, cursor: reply.nextCursor}), {code: 'E_PARSE'});
  assert.equal((await make().commentReplies({...a, parentId: 'b'})).items[0].id, 'first-b');
  assert.equal((await make().comments({...arg, page: 2, cursor: 2})).items[0].id, 'c');
  const last = await make().commentReplies({...a, page: 2, cursor: reply.nextCursor});
  assert.equal(last.items[0].id, 'next-a');
  assert.equal(last.hasMore, false);
  assert.ok(!('nextCursor' in last));
  assert.equal((await make().commentReplies(a)).items[0].id, 'first-a');
});

test('YouTube preserves a complete 32 KiB address, rejects oversized UTF-8 and keeps muxed fallback', async () => {
  const prefix = 'https://test.googlevideo.com/';
  const exact = prefix.padEnd(32768, 'a');
  const formats = [{height: 360, url: exact}, {height: 480, url: exact.slice(0,-1) + '字'}];
  const adaptiveFormats = [{url: prefix + 'audio', mimeType: 'audio/mp4; codecs="mp4a.40.2"'}];
  for (let i = 0; i < 55; i++) adaptiveFormats.push({url: prefix + i, height: 800+i, mimeType: 'video/mp4; codecs="avc1.42"'});
  const captionTracks = Array.from({length: 20}, (_, i) => ({languageCode: `x${i}`, baseUrl: `https://www.youtube.com/api/timedtext?v=${i}`}));
  const data = {playabilityStatus: {status: 'OK'}, streamingData: {formats, adaptiveFormats}, captions: {playerCaptionsTracklistRenderer: {captionTracks}}};
  const {plugin} = load('youtube', {fetchPlayer: async () => ({data})});
  const result = await plugin.play({id: vid});
  assert.equal(result.streams.length, 48);
  assert.equal(result.streams.at(-1).url, exact);
  assert.equal(result.subtitles.length, 16);
});

const biliRow = id => ({rpid_str: id, content: {message: 'text'}, member: {uname: 'author'}});
test('Bilibili resolves BV and root consistently, includes preview once, preserves cursor type and stops at end', async () => {
  const parent = '1234567890123456789';
  const api = async (route, params) => {
    if (route === '/x/web-interface/view') return {aid: 42};
    assert.equal(params.oid, '42');
    if (route === '/x/v2/reply/main') return {replies: [{...biliRow(parent), rcount: 25, replies: [biliRow('1')]}], cursor: {next: '19', is_end: false}};
    assert.equal(route, '/x/v2/reply/reply');
    assert.equal(params.root, parent);
    return {root: {replies: [biliRow('1')]}, page: {count: 25, size: 20},
      replies: params.pn === '1' ? [biliRow('1'), biliRow('2')] : [biliRow('25')]};
  };
  const make = () => load('bilibili', {api, readCookie: () => 'fixture'}).plugin;
  const arg = {id: 'BV1111111111'};
  const top = await make().comments(arg);
  assert.equal(top.nextCursor, '19');
  assert.equal(top.items[0].id, parent);
  assert.equal(top.items[0].replies.length, 1);
  assert.equal((await make().comments({...arg, page: 2, cursor: '19'})).hasMore, false);
  const replies = await make().commentReplies({...arg, parentId: parent});
  assert.deepEqual(replies.items.map(r => r.id), ['1','2']);
  assert.equal(replies.hasMore, true);
  assert.equal((await make().commentReplies({...arg, parentId: parent, page: 2})).hasMore, false);
  await assert.rejects(make().commentReplies({...arg, parentId: 'invalid'}), {code: 'E_PARSE'});
});

test('Bilibili oldest starts at the end of the complete archive and handles partial pages', async () => {
  const all = Array.from({length: 65}, (_, i) => ({title: String(65-i)}));
  // Use distinct valid BV IDs without zero digits.
  all.forEach((row,i) => row.bvid = 'BV' + 'ABCDEFGHJ'[Math.floor(i/8)] + String(i%8+1) + '1'.repeat(8));
  const api = async (route, params) => {
    if (route.endsWith('/card')) return {card: {name:'test', face:'https://example.org/avatar'}};
    assert.equal(route, '/x/space/wbi/arc/search');
    const start = (params.pn - 1) * 30;
    return {page: {count: all.length}, list: {vlist: all.slice(start,start+30)}};
  };
  for (const sort of ['pubdate','oldest']) {
    const titles = [];
    for (let page = 1; page <= 3; page++) {
      const result = await load('bilibili', {api}).plugin.person({id:'123',page,sort});
      assert.equal(result.hasMore,page < 3);
      titles.push(...result.works.map(r => r.title));
    }
    assert.deepEqual(titles, (sort === 'oldest' ? all.slice().reverse() : all).map(r => r.title));
  }
});

test('Douyin sends opaque decimal cursors and a separate parent ID, never fakes totals', async () => {
  const calls = [];
  const dyCall = async (_, route, query) => {
    calls.push([route,new URLSearchParams(query)]);
    return {comments: [{cid:'23', text:'comment', reply_comment_total:4}], has_more:1, cursor:'100000000000000001'};
  };
  const make = () => load('douyin', {dyCall}).plugin;
  const top = await make().comments({id:'123'});
  assert.ok(!('total' in top));
  assert.equal(top.nextCursor,'100000000000000001');
  const arg = {id:'123', parentId:'23'};
  const reply = await make().commentReplies(arg);
  assert.equal(calls[1][0], '/aweme/v2/web/comment/list/reply/');
  assert.equal(calls[1][1].get('comment_id'),'23');
  assert.equal(calls[1][1].get('item_id'),'123');
  const last = await make().commentReplies({...arg,page:2,cursor:reply.nextCursor});
  assert.equal(calls[2][1].get('cursor'),reply.nextCursor);
  assert.equal(last.hasMore,false);
  assert.ok(!('nextCursor' in last));
});

test('Renren omits unknown total, respects end flag, and limits inline previews', async () => {
  const callApi = async (_, path, {page,sort}) => {
    assert.equal(sort,'createTime');
    return {data:{isEnd:page===2,content:[{id:page,content:'top',replies:Array(8).fill({content:'preview'})}]}};
  };
  for (const page of [1,2]) {
    const result = await load('renren',{callApi}).plugin.comments({seriesId:'42',page,sort:'time'});
    assert.equal(result.hasMore,page===1);
    assert.equal(result.items[0].replies.length,5);
    assert.ok(!('total' in result));
  }
});

test('YouTube omits inaccessible threads on storage failure and does not advance an empty feed', async () => {
  const storage = {get() {}, set() {throw new Error('storage full');}};
  const next = ({continuation: token}) => token
    ? {reloadContinuationItemsCommand: {targetId: 'comments-section', continuationItems: [thread('a')]}}
    : {itemSectionRenderer: {targetId: 'comments-section', contents: [continuation('top')]}};
  const result = await load('youtube', {next}, storage).plugin.comments({id: vid});
  assert.equal(result.items[0].id, 'a');
  assert.ok(!result.items[0].replyCount);
  const feed = () => ({richGridRenderer: {contents: [{videoRenderer: {videoId: vid, title: 'video'}}, continuation('different')]}});
  const page = await load('youtube', {next: feed}).plugin.category({id:'hot',page:2,cursor:'browse:token',seenIds:[vid]});
  assert.equal(page.hasMore,false);
  assert.equal(page.items.length,0);
  assert.ok(!('nextCursor' in page));
});

test('Bilibili keeps audio headers and a muxed backup from a single response', async () => {
  const prefix = 'https://cdn.bilivideo.com/';
  const api = async () => ({
    dash: {
      video: [{id:80,width:1920,height:1080,bandwidth:2000000,mimeType:'video/mp4',codecs:'avc1.42',baseUrl:prefix+'v'}],
      audio: [{id:30280,bandwidth:128000,mimeType:'audio/mp4',codecs:'mp4a.40.2',baseUrl:prefix+'a'}],
    },
    durl:[{url:prefix+'mux'}],
  });
  const result = await load('bilibili',{api}).plugin.play({episodeId:'BV1111111111:123'});
  assert.equal(result.streams[0].audioUrl,prefix+'a');
  assert.deepEqual(result.streams[0].audioHeaders,result.streams[0].headers);
  assert.equal(result.streams[1].url,prefix+'mux');
});

test('Bilibili scopes optional BCC subtitles to the requested part and keeps trusted URLs intact', async () => {
  const requests = [];
  const url = '//aisubtitle.hdslb.com/bfs/ai_subtitle/track.json?key=one%2Ftwo&x=1';
  const row = {lan:'ai-zh',lan_doc:'中文',subtitle_url:url};
  const api = async (route,params,signed) => {
    if (route === '/x/player/wbi/playurl') return {durl:[{url:'https://cdn.bilivideo.com/movie'}]};
    requests.push({route,params,signed});
    return {cid:123,bvid:'BV1111111111',subtitle:{subtitles:[
      null,{},...['','http://i0.hdslb.com/a','https://i0.hdslb.com.evil.org/a','https://bad.test@i0.hdslb.com/a',
        'https://i0.hdslb.com\\@bad.test/a','https://i0.hdslb.com/'+'x'.repeat(32768)].map(subtitle_url=>({...row,subtitle_url})),
      row,{...row,subtitle_url:'https:'+url},
      ...Array.from({length:20},(_,i)=>({lan:'en',lan_doc:'English',subtitle_url:'https://i0.hdslb.com/bfs/subtitle/'+i+'.json'})),
    ]}};
  };
  const arg={episodeId:'BV1111111111:123'};
  const legacy=await load('bilibili',{api}).plugin.play(arg);
  assert.equal(legacy.subtitles,undefined);
  assert.deepEqual(requests,[{route:'/x/player/wbi/v2',params:{bvid:'BV1111111111',cid:'123'},signed:true}]);
  requests.length=0;
  const result=await load('bilibili',{api},new Map(),'',key=>key==='subtitles.bcc').plugin.play(arg);
  assert.deepEqual(requests,[{route:'/x/player/wbi/v2',params:{bvid:'BV1111111111',cid:'123'},signed:true}]);
  assert.deepEqual(result.streams,legacy.streams);
  assert.equal(result.subtitles.length,16);
  assert.deepEqual(result.subtitles[0],{name:'中文',lang:'ai-zh',format:'bcc',url:'https:'+url,headers:result.streams[0].headers});
  assert.equal(result.subtitles[1].lang,'en');
  assert.equal(result.subtitles[1].url,'https://i0.hdslb.com/bfs/subtitle/0.json');
});

test('Bilibili ignores unavailable, restricted and mismatched subtitles without changing playback', async () => {
  const track={lan:'en',subtitle_url:'https://i0.hdslb.com/bfs/subtitle/test.json'};
  const subtitle={subtitles:[track]};
  const video={durl:[{url:'https://cdn.bilivideo.com/test'}]};
  for (const meta of [null,{},new Error('timeout'),{need_login_subtitle:true,subtitle},
    {cid:999,subtitle},{bvid:'BV2222222222',subtitle},{subtitle:{subtitles:[{...track,subtitle_url:''}]}}]) {
    const api=async route=>{
      if (route==='/x/player/wbi/playurl') return video;
      if (meta instanceof Error) throw meta;
      return meta;
    };
    const r=await load('bilibili',{api},new Map(),'',()=>true).plugin.play({episodeId:'BV1111111111:123'});
    assert.equal(r.streams[0].url,video.durl[0].url);
    assert.equal(r.subtitles,undefined);
  }
});

test('Bilibili uses the episode-specific archived aid and cid for bangumi',async()=>{
  const seen=[];
  const api=async(route,params)=>{
    if(route==='/pgc/player/web/playurl')return {durl:[{url:'https://cdn.bilivideo.com/test'}]};
    seen.push(params);
    return {aid:321,cid:456,subtitle:{subtitles:[{lan:'zh-CN',subtitle_url:'//subtitle.bilibili.com/test.json'}]}};
  };
  const storage=new Map([['bili_meta_v1',{eps:{55:{aid:'321',cid:'456'}}}]]);
  const {plugin}=load('bilibili',{api},storage,'',key=>key==='subtitles.bcc');
  const hit=await plugin.play({id:'ss10',episodeId:'ep:55:456'});
  assert.equal(hit.subtitles[0].headers.Referer,'https://www.bilibili.com/bangumi/play/ep55');
  await plugin.play({id:'ss10',episodeId:'ep:55:999'});
  await plugin.play({id:'ss10',episodeId:'ep:56:456'});
  assert.deepEqual(seen,[{aid:'321',cid:'456',ep_id:'55'}]);
});

test('Bilibili makes one bounded subtitle request and never refreshes access on rejection',async()=>{
  const {manifest,files}=JSON.parse(readFileSync(new URL('../plugins/video-bilibili.ycplugin',import.meta.url)));
  const requests=[];
  const host={
    has:key=>key==='subtitles.bcc',
    storage:new Map([['bili_anon_v1',{key:'x'.repeat(32),exp:Date.now()+60000}]]),
    crypto:{md5:()=> '0'.repeat(32)},
    error:(code,message)=>Object.assign(new Error(message),{code}),
    http:{get:async(raw,opts)=>{
      const path=new URL(raw).pathname;
      requests.push([path,opts.timeout,opts.redirect]);
      const data={durl:[{url:'https://cdn.bilivideo.com/test'}]};
      return {status:200,body:JSON.stringify(path==='/x/player/wbi/playurl'?{code:0,data}:{code:-403})};
    }},
  };
  const plugin=new Function('host',files[manifest.entry].replace('export default','return'))(host);
  const result=await plugin.play({episodeId:'BV1111111111:123'});
  assert.equal(result.streams.length,1);
  assert.equal(result.subtitles,undefined);
  assert.deepEqual(requests,[['/x/player/wbi/playurl',20000,undefined],['/x/player/wbi/v2',2500,'manual']]);
  assert.ok(host.storage.has('bili_anon_v1'));
});

test('Home identifies its actual continuation category and stops on duplicate or final pages', async () => {
  const row = {title:'one', bvid:'BV1111111111'};
  const sources = {
    bilibili: {ensureAccess:async()=>{}, api:async()=>({item:[row]})},
    douyin: {dyCall:async()=>({aweme_list:[{aweme_id:'123',desc:'test',video:{}}],has_more:1})},
    renren: {callApi:async(_,path,params)=>path.endsWith('/page')
      ? {data:{isEnd:params.pageNum===2,sections:[{content:[{dramaId:'123',title:'test'}]}]}} : {data:[]}},
  };
  for (const [name,calls] of Object.entries(sources)) {
    const home = await load(name,calls).plugin.home();
    assert.equal(home.hasMore,true,name);
    const categories = home.categories.filter(c=>c.isHome);
    assert.equal(categories.length,1,name);
    const page = await load(name,calls).plugin.category({id:categories[0].id,page:2,seenIds:home.items.map(i=>i.id)});
    assert.equal(page.hasMore,false,name);
    assert.equal(page.items.length,0,name);
  }
});

test('Douyin author paging survives a new JS runtime without crossing sessions', async () => {
  const storage = new Map();
  const dyCall = async (_,path,q) => {
    if (path.includes('profile')) return {user:{nickname:'test'}};
    const cursor = new URLSearchParams(q).get('max_cursor');
    return {aweme_list:[{aweme_id:cursor==='0'?'1':'2',desc:'test',video:{}}],max_cursor:'123',has_more:1};
  };
  const make = cookie => load('douyin',{dyCall},storage,cookie).plugin;
  const arg = {id:'creator',sort:'pubdate'};
  const first = await make().person(arg);
  assert.equal(first.person.name,'test');
  assert.equal(first.hasMore,true);
  assert.equal((await make('uid_tt=another').person({...arg,page:2})).works.length,0);
  const last = await make().person({...arg,page:2});
  assert.equal(last.works[0].id,'2');
  assert.equal(last.hasMore,false);
});

test('Renren detail preserves episode names, cast, tags, episodeLabel, and web restriction notice', async () => {
  const callApi = async (_, path) => {
    if (path === '/m-station/drama/page') {
      return {data: {
        dramaInfo: {
          dramaId: '58311',
          title: '信号 第二季',
          playStatus: '每周一,二更新·更新至7集',
          plotTypeList: ['悬疑'],
          normalTagList: [{name: '韩剧'}],
          specialTagList: [{name: '高分'}],
        },
        episodeList: [
          {sid: 'ep1', episodeNo: 1, text: '第1集 无线电重启'},
          {sid: 'ep2', episodeNo: 2, title: '特别篇 幕后'},
        ],
      }};
    }
    if (path === '/m-station/drama/intro') {
      return {data: {intro: '经典续作', actorList: [{id: 'a2', chineseName: '金惠秀', job: '主演', headImgUrl: 'https://img.example/a2.jpg'}]}};
    }
    if (path === '/m-station/drama/secondary') {
      return {data: {
        role: [{actorId: 'a1', actorName: '李帝勋', roleName: '朴海英', headImgUrl: 'https://img.example/a1.jpg'}],
        topInfo: {title: '热播韩剧第1名'},
        dramaSeriesList: [{dramaId: '100', seriesName: '第一季'}],
      }};
    }
    return {data: {content: []}};
  };
  const detail = await load('renren', {callApi}).plugin.detail({id: '58311'});
  assert.equal(detail.episodes[0].name, '第1集 无线电重启');
  assert.equal(detail.episodes[1].name, '特别篇 幕后');
  assert.equal(detail.episodeLabel, '每周一,二更新·更新至7集');
  assert.deepEqual(detail.actors, ['金惠秀', '李帝勋']);
  assert.equal(detail.cast[1].role, '饰 朴海英');
  assert.ok(detail.tags.includes('悬疑') && detail.tags.includes('韩剧') && detail.tags.includes('高分') && detail.tags.includes('热播韩剧第1名'));

  const restrictedApi = async (_, path) => path === '/m-station/drama/page'
    ? {data: {dramaInfo: {dramaId: '13000', title: '生活大爆炸 第十二季', playStatus: '全24集'}, authorityInfo: {playRestricted: 3}, episodeList: []}}
    : {data: {intro: '美剧喜剧'}};
  const restricted = await load('renren', {callApi: restrictedApi}).plugin.detail({id: '13000'});
  assert.equal(restricted.episodes.length, 0);
  assert.match(restricted.desc, /网页端版权受限/);
  assert.equal(restricted.episodeLabel, '全24集');
});

test('Renren play resolves all playable qualities in descending order, stops cleanly on 429, and extracts subtitles', async () => {
  const sortedItems = [
    {qualityCode: 'AI4K', qualityDescription: '4K臻彩', canPlay: false, canShowVip: true},
    {qualityCode: 'OD', qualityDescription: '原画1080P', canPlay: true},
    {qualityCode: 'HD', qualityDescription: '高清720P', canPlay: true},
    {qualityCode: 'SD', qualityDescription: '标清480P', canPlay: true},
  ];
  const requested = [];
  const callApi = async (_, path, params) => {
    assert.equal(path, '/m-station/drama/play');
    requested.push(params.quality);
    if (params.quality === 'AI4K') {
      return {data: {
        sortedItems,
        m3u8: {
          currentQuality: 'HD',
          url: 'https://cdn.example/video-hd.mp4',
          subtitle: 'https://cdn.example/zh.vtt',
        },
      }};
    }
    if (params.quality === 'OD') {
      return {data: {sortedItems, m3u8: {currentQuality: 'OD', url: 'https://cdn.example/video-od.mp4'}}};
    }
    throw Object.assign(new Error('429'), {code: 'E_RATE_LIMIT'});
  };
  const play = await load('renren', {callApi, decryptPlayUrl: u => u}).plugin.play({episodeId: '58311:ep1'});
  assert.deepEqual(requested, ['AI4K', 'OD', 'SD']);
  assert.deepEqual(play.streams.map(s => s.name), ['原画1080P', '高清720P']);
  assert.equal(play.url, 'https://cdn.example/video-od.mp4');
  assert.equal(play.subtitles.length, 1);
  assert.equal(play.subtitles[0].url, 'https://cdn.example/zh.vtt');
});

test('All login-sync plugins place 账号同步 as the last group, enforce E_LOGIN_REQUIRED, and map account data', async () => {
  const checkLastGroup = (cats, name) => {
    assert.ok(cats.length > 0, name);
    const groups = [];
    for (const c of cats) {
      const g = c.group || (c.name.includes('·') ? c.name.split('·')[0] : '');
      assert.ok(g, `${name} category ${c.id} must have a group`);
      if (groups[groups.length - 1] !== g) groups.push(g);
    }
    assert.equal(groups[groups.length - 1], '账号同步', `${name} last group should be 账号同步`);
  };

  // 1) Douyin
  const dyHome = await load('douyin', {dyCall: async () => ({aweme_list: [{aweme_id: '1', desc: 'a', video: {}}], has_more: 1})}).plugin.home();
  checkLastGroup(dyHome.categories, 'douyin');
  await assert.rejects(load('douyin').plugin.category({id: 'my:follow', page: 1}), {code: 'E_LOGIN_REQUIRED'});

  // 2) Renren
  const rrHome = await load('renren', {callApi: async (_, p) => p.endsWith('/page')
    ? {data: {sections: [{content: [{dramaId: '1', title: 't'}]}]}} : {data: []}}).plugin.home();
  checkLastGroup(rrHome.categories, 'renren');
  await assert.rejects(load('renren').plugin.category({id: 'my:favorites', page: 1}), {code: 'E_LOGIN_REQUIRED'});
  const rrAuthed = load('renren', {
    getToken: () => 'tok',
    callApi: async (_, p) => p.includes('behavior')
      ? {data: {results: [{dramaId: '99', title: '我的追剧'}], total: 1}}
      : {data: {content: [{seasonId: '88', title: '我的历史', episode: 3, seekToPosition: 180000}], total: 1}},
  }).plugin;
  assert.equal((await rrAuthed.category({id: 'my:favorites', page: 1})).items[0].id, '99');
  const rrHist = await rrAuthed.category({id: 'my:history', page: 1});
  assert.equal(rrHist.items[0].id, '88');
  assert.match(rrHist.items[0].remarks, /第3集/);

  // 3) Bilibili
  const biliHome = await load('bilibili', {ensureAccess: async () => {}, api: async () => ({item: [{bvid: 'BV1111111111', title: 'a'}]})}).plugin.home();
  checkLastGroup(biliHome.categories, 'bilibili');
  await assert.rejects(load('bilibili', {resolveCurrentUid: async () => ''}).plugin.category({id: 'my:dynamic', page: 1}), {code: 'E_LOGIN_REQUIRED'});
  const biliAuthed = load('bilibili', {
    resolveCurrentUid: async () => '12345',
    resolveDefaultFavFolder: async () => '999',
    api: async (route) => {
      if (route.includes('web-dynamic')) {
        return {
          has_more: true,
          offset: 'off_2',
          items: [{modules: {
            module_author: {name: 'UP主A', pub_ts: 1700000000},
            module_dynamic: {major: {archive: {bvid: 'BV1111111111', title: '动态视频', cover: 'https://img.example/1.jpg', duration_text: '05:00'}}},
          }}],
        };
      }
      if (route.includes('followings')) {
        return {total: 1, list: [{mid: 67890, uname: '关注UP', face: 'https://img.example/u.jpg', sign: '简介'}]};
      }
      if (route.includes('history/cursor')) {
        return {
          cursor: {max: 100, view_at: 1700000001},
          list: [{title: '历史视频', cover: 'https://img.example/h.jpg', author_name: 'UP', history: {bvid: 'BV2222222222', business: 'archive'}}],
        };
      }
      if (route.includes('fav/resource/list')) {
        return {has_more: false, medias: [{bvid: 'BV3333333333', title: '收藏视频', cover: 'https://img.example/f.jpg', upper: {name: 'UP'}}]};
      }
      if (route.includes('bangumi/follow')) {
        return {total: 1, list: [{season_id: 123, title: '追番剧集', cover: 'https://img.example/b.jpg'}]};
      }
      return {list: [{bvid: 'BV4444444444', title: '稍后再看', pic: 'https://img.example/t.jpg'}]};
    },
  }).plugin;
  const biliDyn = await biliAuthed.category({id: 'my:dynamic', page: 1});
  assert.equal(biliDyn.items[0].id, 'BV1111111111');
  assert.equal(biliDyn.nextCursor, 'off_2');
  const biliFol = await biliAuthed.category({id: 'my:follow', page: 1});
  assert.equal(biliFol.items[0].kind, 'person');
  assert.equal(biliFol.items[0].personId, '67890');
  assert.equal((await biliAuthed.category({id: 'my:toview', page: 1})).items[0].id, 'BV4444444444');
  assert.equal((await biliAuthed.category({id: 'my:fav', page: 1})).items[0].id, 'BV3333333333');
  assert.equal((await biliAuthed.category({id: 'my:bangumi', page: 1})).items[0].id, 'ss123');
  assert.equal((await biliAuthed.category({id: 'my:history', page: 1})).items[0].id, 'BV2222222222');

  // 4) YouTube
  const ytHome = await load('youtube', {next: () => ({richGridRenderer: {contents: [{videoRenderer: {videoId: vid, title: 'v'}}]}})}).plugin.home();
  checkLastGroup(ytHome.categories, 'youtube');
  await assert.rejects(load('youtube').plugin.category({id: 'my:subs', page: 1}), {code: 'E_LOGIN_REQUIRED'});
  const ytAuthed = load('youtube', {
    next: (body) => {
      if (body.browseId === 'FEchannels') {
        return {contents: [{channelRenderer: {
          channelId: 'UC123456789012345678',
          title: {simpleText: '订阅频道A'},
          subscriberCountText: {simpleText: '10万位订阅者'},
          thumbnail: {thumbnails: [{url: 'https://yt.example/a.jpg', width: 176}]},
        }}]};
      }
      if (body.browseId === 'VLLL') {
        return {contents: [{playlistVideoRenderer: {
          videoId: 'Liked111111',
          title: {runs: [{text: '赞过的视频'}]},
          lengthText: {simpleText: '03:20'},
        }}]};
      }
      return {contents: [{videoRenderer: {videoId: 'Subs1111111', title: {simpleText: '订阅动态视频'}}}]};
    },
  }, new Map(), 'SID=fixture; SAPISID=fixture').plugin;
  const ytCh = await ytAuthed.category({id: 'my:channels', page: 1});
  assert.equal(ytCh.items[0].kind, 'person');
  assert.equal(ytCh.items[0].personId, 'UC123456789012345678');
  assert.equal((await ytAuthed.category({id: 'my:liked', page: 1})).items[0].id, 'Liked111111');
  assert.equal((await ytAuthed.category({id: 'my:subs', page: 1})).items[0].id, 'Subs1111111');

  // 5) Hongguo
  const hgBundle = JSON.parse(readFileSync(new URL('../plugins/shortdrama-hongguo.ycplugin', import.meta.url)));
  const hgHost = {
    storage: new Map(),
    cookie: {get: () => ''},
    log: () => {},
    error: (code, message) => Object.assign(new Error(message), {code}),
    http: {request: async () => ({status: 200, body: '{}'})},
  };
  const hgCode = hgBundle.files[hgBundle.manifest.entry].replace(
    'export default {',
    'home = async () => ({ categories: CATEGORIES, items: [] });\n' +
    'ensureAccountUid = async () => "";\nreturn {'
  );
  const hgPlugin = new Function('host', hgCode)(hgHost);
  const hgHome = await hgPlugin.home();
  checkLastGroup(hgHome.categories, 'hongguo');
  await assert.rejects(hgPlugin.category({id: 'my:favorites', page: 1}), {code: 'E_LOGIN_REQUIRED'});
});
