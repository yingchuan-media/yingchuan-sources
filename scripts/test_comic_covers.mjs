import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';

// Exercise the shipped package with text fixtures only. No image requests.
function load(name, respond) {
  const path=new URL('../plugins/comic-'+name+'.ycplugin',import.meta.url);
  const {manifest,files}=JSON.parse(readFileSync(path));
  const host={
    error:(code,message)=>Object.assign(new Error(message),{code}),
    http:{get:async url=>{
      assert.ok(manifest.permissions.http.includes(new URL(url).hostname));
      return {status:200,body:respond(url)};
    }}
  };
  return new Function('host',files[manifest.entry].replace('export default','return'))(host);
}

test('Kuaikan pairs lazy topic art by ID across ranking, tag, search and detail',async()=>{
  const cover='https://f2.kkmh.com/image/1.jpg';
  const other='https://art.v3mh.com/2.webp';
  const state=body=>'<script>window.__NUXT__=(function(a,b,c,d,e){return {' +body+
    '}}(false,true,1,"Sample","https:\\u002F\\u002Ff2.kkmh.com\\u002Fimage\\u002F1.jpg"));</script>';
  const html='<a href="/web/topic/2" title="Other"><div class="itemTitle"></div></a>'+
    '<a href="/web/topic/1"><img src="data:image/gif;base64,blank"><span class="title">Sample</span></a>'+
    '<a href="/web/topic/1">Duplicate</a>'+
    state('list:[{id:c,title:d,cover_image_url:"https://art.v3mh.com/wide.jpg",vertical_image_url:e},'+
      '{vertical_image_url:"'+other+'",id:2,title:"Other",user:{}}]');
  const detail=state('topic_info:{id:c,vertical_image_url:e,title:d,comics:[{id:23,title:d,'+
    'locked:a,need_vip:a,is_pay_comic:a,is_vip_exclusive:a,is_free:b}]}');
  const api=load('kuaikan',url=>url.endsWith('/web/topic/1')?detail:html);
  const home=await api.home();
  assert.deepEqual(home.items.map(i=>[i.id,i.cover]),[['2',other],['1',cover]]);
  assert.deepEqual((await api.category({id:'tag:0'})).items,home.items);
  assert.equal((await api.search({keyword:'Sample'})).items[0].cover,cover);
  assert.equal((await api.detail({id:'1'})).cover,cover);
});

test('Kuaikan falls back to an allowed image and ignores fake CDN hostnames',async()=>{
  const html='<a href="/web/topic/1"><img src="https://kkmh.com.example/a.jpg"><span class="title">A</span></a>'+
    '<a href="/web/topic/2"><img src="//test.v3mh.com/img.webp?a=1&amp;b=2"><span class="title">B</span></a>';
  const {items}=await load('kuaikan',()=>html).home();
  assert.ok(!items[0].cover);
  assert.equal(items[1].cover,'https://test.v3mh.com/img.webp?a=1&b=2');
});

test('Pepper & Carrot keeps the thumbnail when artwork and title use separate anchors',async()=>{
  const id='ep39_The-Tavern', href='/cn/webcomic/'+id+'.html';
  const cover='https://www.peppercarrot.com/cache/ep39.jpg';
  const api=load('peppercarrot',()=>'<a href="'+href+'"><img src="'+cover+'"></a><a href="'+href+'">Tavern</a>');
  assert.equal((await api.home()).items[0].cover,cover);
  assert.equal((await api.detail({id})).cover,cover);
});

test('SMBC keeps only the comic-host art in RSS descriptions',async()=>{
  const cover='https://www.smbc-comics.com/comics/panel.webp';
  const item=(id,url)=>'<item><title>Test</title><link>https://www.smbc-comics.com/comic/'+id+
    '</link><description><![CDATA[<img src="'+url+'">]]></description></item>';
  const api=load('smbc',()=>'<rss>'+item('one',cover)+item('two','https://other.example/a.webp')+'</rss>');
  const {items}=await api.home();
  assert.equal(items[0].cover,cover);
  assert.ok(!items[1].cover);
  assert.equal((await api.detail({id:'one'})).cover,cover);
});

test('WEBTOON and Dongman map share covers to the existing title CDN only',async()=>{
  for(const [name,base,slug,alias,cdn] of [
    ['dongman','www.dongmanmanhua.cn','/genre/test','http://cdn-sns.dongmanmanhua.cn','cdn.dongmanmanhua.cn'],
    ['webtoon','www.webtoons.com','/zh-hant/genre/test','https://swebtoon-phinf.pstatic.net','webtoon-phinf.pstatic.net']
  ]) {
    const link='https://'+base+slug+'/list?title_no=8';
    const cover='https://'+cdn+'/poster.png'+(name==='webtoon'?'?type=q90':'');
    const share=alias+'/poster.png'+(name==='webtoon'?'?type=crop540_540':'');
    const listing='<a href="'+link+'"><img data-src="'+cover+'" src="https://other.example/blank.png">'+
      '<strong class="subj">Book</strong></a>';
    const detail='<meta property="og:image" content="'+share+'"><h1 class="subj">Book</h1>'+
      '<a href="https://'+base+slug+'/ch/viewer?title_no=8&episode_no=1"><span class="subj"><span>A</span></span></a>';
    const api=load(name,u=>u.includes('title_no=')?detail:listing);
    assert.equal((await api.home()).items[0].cover,cover);
    assert.equal((await api.detail({id:slug+':8'})).cover,cover);
  }
});

test('xkcd exposes artwork from the selected issue metadata',async()=>{
  const cover='https://imgs.xkcd.com/comics/example.png';
  const api=load('xkcd',()=>JSON.stringify({num:22,title:'A',img:cover}));
  assert.equal((await api.detail({id:'22'})).cover,cover);
});
