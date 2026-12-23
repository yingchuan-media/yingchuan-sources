import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';

// Exercise the shipped JS in fresh runtimes. No HTTP, credentials, or media.
function load(name, calls = {}, storage = new Map(), cookie = '') {
  const {manifest, files} = JSON.parse(readFileSync(new URL(`../plugins/video-${name}.ycplugin`, import.meta.url)));
  const host = {
    storage, cookie: {get: () => cookie},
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
