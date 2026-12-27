import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

function load(name, respond = () => '<html>unavailable</html>', request) {
  const {manifest,files} = JSON.parse(readFileSync(new URL('../plugins/'+name+'.ycplugin',import.meta.url)));
  const host = {
    error: (code,message) => Object.assign(new Error(message),{code}),
    http:{request,get: async url => {
      const u = new URL(url);
      assert.equal(u.protocol,'https:');
      assert.ok(manifest.permissions.http.includes(u.hostname));
      return {status:200,body:respond(url)};
    }}
  };
  const api = new Function('host', files[manifest.entry].replace('export default','return'))(host);
  for (const cap of manifest.capabilities) assert.equal(typeof api[cap],'function',cap);
  return api;
}

const names = [
  'video-acfun','video-open163','video-cctv','video-blender','live-kuaishou',
  'shortdrama-reelshort','shortdrama-netshort',
  'novel-17k','novel-zongheng','novel-dushu','novel-standardebooks',
  'comic-dongman','comic-webtoon','comic-kuaikan','comic-xkcd'
];
for (const name of names) test(name+' rejects invalid catalogs and untrusted identifiers', async () => {
  const api = load(name);
  await assert.rejects(async () => api.home({}));
  const bad = 'https://invalid.example/a';
  await assert.rejects(async () => api.detail({id:bad}));
  if (api.play) await assert.rejects(async () => api.play({id:bad,episodeId:bad}));
  if (api.pages) await assert.rejects(async () => api.pages({chapterId:bad}));
  if (api.content) await assert.rejects(async () => api.content({bookId:bad,chapterId:bad}));
});

test('CCTV respects availability flags and only returns the public HLS URL', async () => {
  const id='a'.repeat(32);
  const j={title:'节目',public:'1',play:'1',is_invalid_copyright:'0',is_protected:'0',is_preview:'0',hls_url:'https://newcntv.qcloudcdn.com/a.m3u8'};
  const api=load('video-cctv',()=>JSON.stringify(j));
  assert.equal((await api.play({id,episodeId:id})).streams[0].url,j.hls_url);
  for (const key of ['public','play','is_invalid_copyright','is_protected','is_preview']) {
    const old=j[key];
    j[key]=old==='0'?'1':'0';
    await assert.rejects(api.play({id,episodeId:id}));
    j[key]=old;
  }
});

test('Open courses keep only the selected series and matching free episodes',async()=>{
  const h='<title>Lecture-网易公开课</title><video src="https://flv0.bn.netease.com/v.m3u8"></video>'+
    ['ABC','ABC','DEF'].map((v,i)=>'<div class="course-link"><a href="/newview/movie/free?pid='+v+'&mid=M'+i+'">Lesson '+i+'</a></div>').join('');
  const a=load('video-open163',()=>h);
  const d=await a.detail({id:'ABC:M0'});
  assert.equal(d.lines[0].episodes.length,2);
  await assert.rejects(a.play({id:'ABC:M0',episodeId:'DEF:M2'}));
});

test('M3U is plain HTTPS, unique and needs no embedded credentials',()=>{
  const lines=readFileSync(new URL('../feeds/live.m3u',import.meta.url),'utf8').trim().split(/\r?\n/);
  assert.equal(lines.shift(),'#EXTM3U');
  const seen=new Set();
  while(lines.length) {
    assert.match(lines.shift(),/^#EXTINF:-1 group-title="[^"]+",.+/);
    const url=lines.shift();
    assert.match(url,/^https:\/\/[\w.-]+\/[\w./-]+\.m3u8$/);
    assert.ok(!seen.has(url));
    seen.add(url);
  }
  assert.ok(seen.size);
});

test('NetShort keeps the first title but prefers the matching poster over a carousel banner', async()=>{
  const ids=['show-1234567890123456','other-1234567890123457','extra-1234567890123458'];
  const cdn='https://awscover.netshort.com/';
  const link=(i,body)=>`<a href="/cn/episode/${ids[i]}">${body}</a>`;
  const h=link(0,'First')+`<img src="${cdn}banner.jpg">`+
    link(1,'Second')+`<img src="${cdn}second.jpg">`+
    link(2,'<img src="https://awscover.netshort.com.invalid/x.jpg">Third')+
    link(0,`<img src="${cdn}poster.jpg?a=1&amp;b=2">`);
  const api=load('shortdrama-netshort',()=>h);
  for (const result of [await api.home(),await api.category({id:'all-plots'}),await api.search({})]) {
    assert.deepEqual(result.items.map(row=>row.id),ids);
    assert.equal(result.items[0].title,'First');
    assert.deepEqual(result.items.map(row=>row.cover),[cdn+'poster.jpg?a=1&b=2',cdn+'second.jpg',undefined]);
  }
});

test('ReelShort associates public banner, shelf and category covers by book ID',async()=>{
  const keys=['a','b','c'].map(x=>x.repeat(24));
  const img='https://v-img.crazymaplestudios.com/one.jpg';
  const mps='https://v-mps.crazymaplestudios.com/two.jpg';
  const books=[{book_id:keys[1],book_pic:mps},{book_id:keys[0],book_pic:img},
    {book_id:keys[2],book_pic:'https://v-img.crazymaplestudios.com.invalid/three.jpg'}];
  const feed={banners:[{jump_param:books[1]}],bookShelfList:[{books:[books[0],books[2]]}]};
  const links=keys.map(key=>`<a href="/zh-TW/episodes/episode-1-show-${key}-abc">Show</a>`).join('');
  const api=load('shortdrama-reelshort',url=>{
    const pageProps=url.includes('/tags/')?{books}:{fallback:{'/api/ms/hall/webInfo':feed}};
    return links+'<script id="__NEXT_DATA__">'+JSON.stringify({props:{pageProps}})+'</script>';
  });
  for (const result of [await api.home(),await api.category({id:'all-movies'}),await api.search({})]) {
    assert.deepEqual(result.items.map(row=>row.cover),[img,mps,undefined]);
  }
  const broken=load('shortdrama-reelshort',()=>links+'<script id="__NEXT_DATA__">{</script>');
  assert.equal((await broken.home()).items.length,3);
});

test('both short drama plugins recheck locks and episode identity at play time', async()=>{
  const key='a'.repeat(24);
  const series={book_id:key,book_title:'A',paid_start:2,online_base:[
    {serial_number:1,chapter_id:'abc',status:1},{serial_number:2,chapter_id:'def',status:1}
  ]};
  const data={book_id:key,chapter_id:'abc',serial_number:1,paid_start:2,video_url:'https://v-mps.crazymaplestudios.com/a.m3u8'};
  const r=load('shortdrama-reelshort',url=>'<script id="__NEXT_DATA__">'+JSON.stringify({
    props:{pageProps:{web_prohibit:0,data:url.includes('/movie/')?series:data}}
  })+'</script>');
  const id='film-'+key;
  assert.equal((await r.detail({id})).lines[0].episodes.length,1);
  assert.equal((await r.play({id,episodeId:'1'})).streams[0].url,data.video_url);
  await assert.rejects(r.play({id,episodeId:'2'}));
  data.serial_number=2;
  await assert.rejects(r.play({id,episodeId:'1'}));

  const nid='film-1234567890123456789';
  const current={episodeId:'abcd',episodeNo:1,isLock:false,playVoucher:'https://cfcdn.netshort.com/one'};
  const source={shortPlayDetailVo:{shortPlayId:nid.slice(5),shortPlayName:'A',isDelisted:false,videoEpisodeInfos:[
    {...current},{episodeId:'efgh',episodeNo:2,isLock:true}
  ]},initialCurrentEpisodeInfo:current};
  const n=load('shortdrama-netshort',()=>'<script>self.__next_f.push('+JSON.stringify([1,JSON.stringify(source)])+')</script>');
  assert.equal((await n.detail({id:nid})).lines[0].episodes.length,1);
  assert.equal((await n.play({id:nid,episodeId:'1'})).streams.length,1);
  await assert.rejects(n.play({id:nid,episodeId:'2'}));
  current.isLock=true;
  await assert.rejects(n.play({id:nid,episodeId:'1'}));
});

test('xkcd checks issue identity, keeps search order and ignores issue 404', async()=>{
  const archive=[44,404,42].map(n=>'<a href="/'+n+'/" title="2020-01-01">Example '+n+'</a>').join('');
  const api=load('comic-xkcd',url=>url.endsWith('/archive/')?archive:JSON.stringify({
    num:44,title:'Example',img:'https://imgs.xkcd.com/comics/44.png'
  }));
  assert.deepEqual((await api.search({keyword:'example'})).items.map(t=>t.id),['44','42']);
  assert.equal((await api.pages({chapterId:'44'})).images.length,1);
  await assert.rejects(api.pages({chapterId:'42'}));
});

test('17K chapters cannot be read across books or outside the public directory',async()=>{
  const api=load('novel-17k',url=>url.endsWith('list/1.html')?
    '<title>Test</title><a href="/chapter/1/3.html">First</a><a href="/chapter/2/4.html">Other</a>':
    '<div class="p"><p>One</p><p class="copy">Footer</p></div>');
  assert.equal((await api.chapters({id:'1'})).chapters.length,1);
  assert.deepEqual((await api.content({bookId:'1',chapterId:'3'})).paragraphs,[{index:0,text:'One'}]);
  await assert.rejects(api.content({bookId:'1',chapterId:'4'}));
});

test('AcFun excludes unavailable parts and checks the active part before resolving',async()=>{
  const part={id:123,title:'Part',visibleType:1,sourceStatus:3};
  const v={dougaId:42,title:'Test',status:2,videoList:[part,{...part,id:456,visibleType:0}],
    currentVideoInfo:{...part,ksPlayJson:JSON.stringify({adaptationSet:[{representation:[
      {url:'https://tx-safety-video.acfun.cn/a.m3u8',qualityLabel:'720P'},
      {url:'https://invalid.example/a.m3u8',qualityLabel:'360P'}
    ]}]})},currentVideoId:123};
  const api=load('video-acfun',()=> 'window.videoInfo = '+JSON.stringify(v)+';');
  const {episodes}=(await api.detail({id:'42'})).lines[0];
  assert.equal(episodes.length,1);
  const args={id:'42',episodeId:episodes[0].id};
  assert.equal((await api.play(args)).streams.length,1);
  v.currentVideoId=456;
  await assert.rejects(api.play(args));
});

test('Blender enforces the instance, licence and publication rules on playback',async()=>{
  const uuid='a'.repeat(36);
  const v={uuid,name:'A',isLocal:true,nsfw:false,isLive:false,licence:{id:2},privacy:{id:1},state:{id:1},
    files:[{hasVideo:true,fileUrl:'https://video.blender.org/file.mp4',resolution:{label:'720p'}}]};
  const p=load('video-blender',()=>JSON.stringify(v));
  const args={id:uuid,episodeId:uuid};
  assert.equal((await p.play(args)).streams.length,1);
  for(const change of [{isLocal:false},{licence:{id:4}},{state:{id:2}},{privacy:{id:3}},{nsfw:true}]){
    const a=load('video-blender',()=>JSON.stringify({...v,...change}));
    await assert.rejects(a.play(args));
  }
});

test('Kuaishou keeps public recommendations and rejects invalid playback hosts',async()=>{
  const stream={type:'live',author:{id:'a',name:'Test'},playUrls:[{adaptationSet:{representation:[
    {name:'A',url:'https://tx-origin.pull.yximgs.com/video.flv'},
    {name:'B',url:'https://invalid.example/media.flv'}
  ]}}]};
  const state={home:{homeLiveStream:[stream,{...stream,author:{id:'b',name:'Other'},privateLive:true}]}};
  const p=load('live-kuaishou',()=>'<script>window.__INITIAL_STATE__='+JSON.stringify(state)+'</script>');
  assert.equal((await p.home()).items.length,1);
  assert.equal((await p.play({id:'a',episodeId:'a'})).streams.length,1);
  await assert.rejects(p.play({id:'b',episodeId:'b'}));
});

test('WEBTOON and Dongman accept only the selected chapter and its authorized image metadata',async()=>{
  for (const [name,base,slug,media] of [
    ['comic-webtoon','www.webtoons.com','/zh-hant/sample/series','webtoon-phinf.pstatic.net'],
    ['comic-dongman','www.dongmanmanhua.cn','/LOVE/sample','cdn.dongmanmanhua.cn']
  ]) {
    const html='<h1 class="subj">Test</h1>'+[2,1].map(n=>'<a href="https://'+base+slug+'/ch/viewer?title_no=12&episode_no='+n+'"><span class="subj"><span>Chapter '+n+'</span></span></a>').join('');
    const p=load(name,url=>url.includes('/viewer?')?
      '<img class="_images" data-url="https://'+media+'/1"><img class="_images" data-url="https://invalid.example/2">':html);
    const {chapters}=await p.detail({id:slug+':12'});
    assert.deepEqual(chapters.map(c=>c.name),['Chapter 1','Chapter 2']);
    assert.equal((await p.pages({chapterId:chapters[0].id})).images.length,1);
    await assert.rejects(p.pages({chapterId:slug+':12:3'}));
  }
});

test('Kuaikan only reads primitive fields, excludes locked chapters and rechecks flags',async()=>{
  const wrapper=s=>'<script>window.__NUXT__=(function(a,b,c,d,e){return {' +s+ '}}(false,true,1,"Title",2));</script>';
  const row='is_pay_comic:a,need_vip:a,locked:a,locked_code:c,is_free:b,is_vip_exclusive:a';
  const body='topic_info:{id:c,title:d,comics:[{id:e,title:d,'+row+'},{id:3,title:d,'+row.replace('locked:a','locked:b')+'}]}';
  const chapter='comic_info:{id:e,title:d,comic_images:[{url:"https://test.v3mh.com/a"}],'+row+'}';
  let locked=false;
  const p=load('comic-kuaikan',url=>wrapper(url.includes('/topic/')?body:locked?chapter.replace('locked:a','locked:b'):chapter));
  assert.equal((await p.detail({id:'1'})).chapters.length,1);
  assert.equal((await p.pages({chapterId:'2'})).images.length,1);
  locked=true;
  await assert.rejects(p.pages({chapterId:'2'}));
});

test('Zongheng keeps book order and binds static and lazy covers to the matching book',async()=>{
  const root='https://static.zongheng.com/upload/cover/';
  const link=(id,body)=>'<a href="//www.zongheng.com/detail/'+id+'">'+body+'</a>';
  const catalog=link(1,'One')+link(2,'Two')+link(3,'Three')+link(4,'Four')+link(5,'Five')+
    link(2,'<img src="'+root+'two.jpg">')+link(5,'<img src="https://other.example/cover.png">')+
    '<script>window.__NUXT__=(function(a,b,c){return {list:['+
    '{bookId:3,bookCover:b},{bookId:a,imageUrl:"https:\\u002F\\u002Fstatic.zongheng.com/upload/cover/one.jpg"},'+
    '{bookId:4,coverUrl:c},{bookId:5,imageUrl:"https://other.example/cover.png"}]}}'+
    '(1,"'+root+'three.jpg","'+root+'four.jpg"));</script>';
  const plugin=load('novel-zongheng',url=>url.includes('/detail/')?
    '<title>One</title><meta name="og:image" content="'+root+'detail.jpg">':catalog,
    async()=>({status:200,body:JSON.stringify({code:0,result:{chapterList:[]}})}));
  for (const result of [await plugin.home(),await plugin.category({id:'8101'})]) {
    assert.deepEqual(result.items.map(x=>x.id),['1','2','3','4','5']);
    assert.deepEqual(result.items.map(x=>x.cover||''),[root+'one.jpg',root+'two.jpg',root+'three.jpg',root+'four.jpg','']);
  }
  assert.equal((await plugin.search({keyword:'one'})).items[0].cover,root+'one.jpg');
  assert.equal((await plugin.detail({id:'1'})).cover,root+'detail.jpg');
  const broken=load('novel-zongheng',()=>catalog.replace('(1,"','(notJSON,"'));
  assert.equal((await broken.home()).items[1].cover,root+'two.jpg');
});

test('Zongheng filters paid and foreign chapter IDs and orders free content',async()=>{
  const chapter={chapterId:1,bookId:42,chapterName:'A',price:0,level:0,status:0};
  const response={code:0,result:{chapterList:[{chapterViewList:[chapter,{...chapter,chapterId:2,price:1},{...chapter,chapterId:3,bookId:43}]}]}};
  const p=load('novel-zongheng',url=>url.includes('/chapter/')?
    '<div id="chapter_1"><div class="content"><p>First</p><p>Last</p></div></div>':'<title>Test</title>',
    async()=>({status:200,body:JSON.stringify(response)}));
  assert.equal((await p.chapters({id:'42'})).chapters.length,1);
  assert.equal((await p.content({bookId:'42',chapterId:'1'})).paragraphs[1].text,'Last');
  await assert.rejects(p.content({bookId:'42',chapterId:'2'}));
});

test('Dushu reads line breaks and Standard Ebooks splits body matter without footers',async()=>{
  const d=load('novel-dushu',url=>url.endsWith('.html')?'<div class="content_txt">One<br />Two</div>':'<h1>Title</h1><a href="/guoxue/12/1.html">Chapter</a>');
  assert.equal((await d.content({bookId:'12',chapterId:'1'})).paragraphs.length,2);
  const se=load('novel-standardebooks',()=>'<title>Title</title><section id="c" epub:type="bodymatter chapter"><h2>A</h2><p>One</p></section><section epub:type="backmatter"><p>Footer</p></section>');
  assert.deepEqual((await se.content({bookId:'a/b',chapterId:'c'})).paragraphs,[{index:0,text:'One'}]);
});
