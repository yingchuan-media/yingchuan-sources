import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';

const {manifest, files} = JSON.parse(readFileSync(new URL('../plugins/video-ifeng.ycplugin', import.meta.url)));
const source = files[manifest.entry];
const video = 'https://v.ifeng.com/';
const tv = 'https://phtv.ifeng.com/';
const cover = 'https://x0.ifengimg.com/poster.jpg';
const media = 'https://video19.ifeng.com/path/episode.mp4';
const row = n => ({title:'新闻 '+n, url:video+'c/Example'+n, posterUrl:cover});
const html = data => '<script>var allData = '+JSON.stringify(data)+';\nvar adKeys = [];</script>';

function plugin(respond) {
  const host = {
    error:(code, message) => Object.assign(new Error(message), {code}),
    http:{get(url, {headers}) {
      assert.ok(manifest.permissions.http.includes(new URL(url).hostname));
      assert.ok([video,tv].includes(headers.Referer));
      const body = respond(url);
      return {status:200,body:typeof body === 'string' ? body : JSON.stringify(body)};
    }},
  };
  return new Function('host',source.replace('export default','return'))(host);
}

test('Phoenix merges both menus, preserves nested categories and searches distinct home videos', async () => {
  assert.equal(manifest.integrity.files[manifest.entry], 'sha256-'+createHash('sha256').update(source).digest('base64'));
  const v = {
    navData:[{title:'首页',url:video},{children:[{title:'美食',url:'//v.ifeng.com/shanklist/v/27-95273-95280-'}]}],
    slideData:[{title:'新闻 0',url:row(0).url,thumbnail:'//d.ifengimg.com/w720_h416_q90/x0.ifengimg.com/poster.jpg'},
      {title:'图文',url:'https://original.ifeng.com/c/Article1'}],
    feed:[row(0),{...row(1),type:'article'},...Array.from({length:24},(_,i)=>row(i+2))],
  };
  const t = {
    subNav:[{dynamicid:'330230',title:'资讯'}],
    newsList:[row(0),row(26)],jinpaijiemuContentVideo2:{data:[row(27)]},
    jinpaijiemuContentDoc2:{data:[{...row(28),type:'article'}]},
  };
  const api = plugin(url => html(url === video ? v : t));
  const home = await api.home();
  assert.deepEqual(home.categories.map(x=>x.id),['all','tv','27-95273-95280-','tv-330230']);
  assert.equal(home.items.length,24);
  assert.equal(home.items[0].cover,cover);
  assert.equal(home.hasMore,true);
  assert.deepEqual((await api.category({page:2})).items.map(x=>x.id),['Example25']);
  assert.deepEqual((await api.category({id:'tv'})).items.map(x=>x.id),['Example0','Example26','Example27']);
  const search = await api.search({keyword:'新闻',page:2});
  assert.deepEqual(search.items.map(x=>x.id),['Example25','Example26','Example27']);
  assert.equal(search.hasMore,false);
});

test('Phoenix video uses the JSONP page length, not the placeholder total', async () => {
  const id = '27-95259-';
  const api = plugin(url => {
    const page = new URL(url).pathname.split('/')[3];
    assert.equal(url,'https://shankapi.ifeng.com/api/getVideoStream/'+page+'/24/'+id+'/1/getVideoStream');
    const data = page === '1' ? Array.from({length:24},(_,i)=>row(i)) : page === '2' ? [row(23),row(24)] : [];
    return 'getVideoStream('+JSON.stringify({code:0,data:{total:100000,data}})+')';
  });
  const first = await api.category({id});
  assert.equal(first.hasMore,true);
  const last = await api.category({id,page:2,seenIds:first.items.map(x=>x.id)});
  assert.deepEqual(last.items.map(x=>x.id),['Example24']);
  assert.equal(last.hasMore,false);
  assert.deepEqual(await api.category({id,page:3}),{items:[],page:3,hasMore:false});
  await assert.rejects(plugin(()=> 'unexpected({})').category({id}),{code:'E_PARSE'});
});

test('Phoenix TV follows the channel index and stops on an exact page boundary', async () => {
  const api = plugin(url => {
    const n = Number(url.split('/').pop());
    assert.equal(url,'https://shankapi.ifeng.com/season/phtv/channel/getChannelLIst/330230/'+n);
    return {code:0,data:{code:1,total:40,toIndex:n*20,data:Array.from({length:20},(_,i)=>row(i+(n-1)*20))}};
  });
  assert.equal((await api.category({id:'tv-330230'})).hasMore,true);
  const last = await api.category({id:'tv-330230',page:2});
  assert.equal(last.items[0].id,'Example20');
  assert.equal(last.hasMore,false);
});

test('Phoenix uses the current detail metadata and rejects foreign URLs and mismatched episode IDs', async () => {
  const id = 'Example0';
  const meta = url => '<meta property="og:title" content="A &amp; B"><meta content="'+cover+'" property="og:image">'+
    '<meta property="og:description" content="News &amp; &#34;interviews&#34;">'+
    '<meta property="og:video:type" content="video/mp4"><meta property="og:video" content="'+url+'">';
  const api = plugin(url => {
    assert.equal(url,video+'c/'+id);
    return meta(media);
  });
  const detail = await api.detail({id});
  assert.equal(detail.title,'A & B');
  assert.equal(detail.desc,'News & "interviews"');
  assert.equal(detail.cover,cover);
  assert.deepEqual(detail.lines[0].episodes,[{id,name:'A & B'}]);
  const result = await api.play({id,episodeId:id});
  assert.deepEqual(result.streams,[{url:media,format:'mp4',headers:{Referer:video+'c/'+id}}]);
  await assert.rejects(api.play({id,episodeId:'Example1'}),{code:'E_PARSE'});
  await assert.rejects(api.detail({id:'../Example0'}),{code:'E_PARSE'});
  await assert.rejects(api.category({id:'tv-../'}),{code:'E_PARSE'});
  await assert.rejects(plugin(()=>meta('https://video19.ifeng.com.invalid/1.mp4')).play({id,episodeId:id}),{code:'E_NOT_FOUND'});
});
