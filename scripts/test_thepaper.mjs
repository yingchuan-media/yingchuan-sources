import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';

const {manifest, files} = JSON.parse(readFileSync(new URL('../plugins/video-thepaper.ycplugin', import.meta.url)));
const source = files[manifest.entry];
const root = 'https://www.thepaper.cn';
const time = 1798414346222;
const pic = 'https://imgpai.thepaper.cn/example.png';
const url = q => 'https://cloudvideo.thepaper.cn/video/sample/' + q + '/clip.mp4';
const row = id => ({contId:String(id), name:'新闻 ' + id, pic, videos:{hdurl:url('hd'), duration:'00:10'}});
const feed = (nodeId, list, startTime) => ({nodeInfo:{nodeId}, list, startTime, hasNext:!!startTime});

function plugin(respond, storage) {
  const host = {
    storage,
    error:(code,message) => Object.assign(new Error(message), {code}),
    http:{get(path) {
      assert.ok(path.startsWith(root + '/'));
      const pageProps = respond(path.slice(root.length));
      return {status:200, body:'<script id="__NEXT_DATA__" type="application/json">' +
        JSON.stringify({props:{pageProps}}) + '</script>'};
    }}
  };
  return new Function('host',source.replace('export default','return'))(host);
}

test('The Paper verifies package integrity and separates featured VOD from live and restricted cards', async () => {
  assert.equal(manifest.integrity.files[manifest.entry], 'sha256-' + createHash('sha256').update(source).digest('base64'));
  const app = plugin(path => {
    const first = path === '/channel_26916';
    if (!first) assert.equal(path, '/channel_26916?startTime=' + time);
    const list = first ? [row(1), row(2), {...row(3), videos:null}, {...row(4), paywalled:true},
      {...row(5), hideVideoFlag:true}, {...row(6), videos:{url:url('hd'), outLink:true}}] : [row(2), row(7)];
    return {data:{data:feed(26916,list,first ? time : null)}, topData:{data:{recommendImg:[row(1)]}}};
  });
  const home = await app.home();
  assert.deepEqual(home.categories.map(c=>c.id), ['26916','26913','142516','27260']);
  assert.equal(home.categories[0].isHome, true);
  assert.deepEqual(home.items.map(i=>i.id), ['1','2']);
  assert.equal(home.items[0].cover, pic);
  const more = await app.category({id:'26916',page:2,cursor:home.nextCursor,seenIds:['2']});
  assert.deepEqual(more.items.map(i=>i.id), ['7']);
  assert.equal(more.hasMore, false);
  assert.ok(!more.nextCursor);
});

test('The Paper carries each section cursor across runtimes, stops on repeated timestamps and supports page-only clients', async () => {
  for (const id of ['26913','142516','27260']) {
    const get = path => {
      const first = path === '/list_' + id;
      if (!first) assert.equal(path, '/list_' + id + '?startTime=' + time);
      return {data:feed(Number(id), first ? [row(1)] : [row(2)], time)};
    };
    const first = await plugin(get).category({id});
    assert.equal(first.hasMore,true);
    const page = await plugin(get).category({id,page:2,cursor:first.nextCursor});
    assert.equal(page.hasMore,false);
    assert.equal(page.items[0].id,'2');
    assert.deepEqual(await plugin(get).category({id,page:2}),page);
    await assert.rejects(plugin(get).category({id:'26916',page:2,cursor:first.nextCursor}),{code:'E_PARSE'});
  }
});

test('The Paper searches recent titles in all three sections and deduplicates matches', async () => {
  const app = plugin(path => {
    const id = Number(path.split('_')[1]);
    return {data:feed(id,[row(id), row(8), {...row(9),name:'无关'}])};
  });
  const result = await app.search({keyword:' 新闻 '});
  assert.deepEqual(result.items.map(i=>i.id),['26913','8','142516','27260']);
  assert.equal(result.hasMore,false);
  assert.deepEqual((await app.search({keyword:'新闻',page:2})).items,[]);
});

test('The Paper uses only the requested detail video and orders its distinct public MP4 variants', async () => {
  const detail = v => plugin(path => {
    assert.equal(path,'/newsDetail_forward_12');
    return {detailData:{contentDetail:v}};
  });
  const playInfos = ['sd','ld','hd'].map(quality=>({quality,url:url(quality)}));
  const app = detail({...row(12), contId:12, summary:'摘要', videos:{url:url('hd'),playInfos}});
  const d = await app.detail({id:'12'});
  assert.equal(d.cover,pic);
  assert.equal(d.desc,'摘要');
  const params = {id:'12',episodeId:d.lines[0].episodes[0].id};
  const {streams} = await app.play(params);
  assert.deepEqual(streams.map(s=>s.url), ['hd','sd','ld'].map(url));
  assert.ok(streams.every(s=>s.format==='mp4' && s.headers.Referer===root+'/newsDetail_forward_12'));
  await assert.rejects(app.play({...params,episodeId:'13'}),{code:'E_PARSE'});
  for (const v of [row(13), {...row(12),paywalled:true}, {...row(12),videos:{url:'https://cloudvideo.thepaper.cn.example.org/x.mp4'}}]) {
    await assert.rejects(detail(v).play(params),{code:'E_NOT_FOUND'});
  }
});

test('The Paper shares recent first-page cards without storing play URLs or search exclusions', async () => {
  const cache = new Map();
  let calls = 0;
  const respond = path => {
    calls++;
    const id = Number(path.split('_')[1]);
    return {data:feed(id, [row(1), row(id)], time)};
  };
  const app = plugin(respond, cache);
  assert.equal((await app.search({keyword:'新闻'})).items.length, 4);
  assert.equal(calls, 3);
  const {items,nextCursor} = await plugin(respond, cache).category({id:'142516'});
  assert.deepEqual(items.map(x => x.id), ['1','142516']);
  assert.equal(nextCursor, '142516:2:' + time);
  assert.equal(calls, 3);
  assert.ok(!JSON.stringify([...cache.values()]).includes('cloudvideo.'));
  cache.get('first-142516').updated -= 120001;
  await app.search({keyword:'新闻'});
  assert.equal(calls, 4);
  const full = {get() {}, set() { throw Object.assign(new Error(), {code:'E_STORAGE_FULL'}); }};
  assert.deepEqual((await plugin(respond, full).category({id:'142516'})).items, items);
});
