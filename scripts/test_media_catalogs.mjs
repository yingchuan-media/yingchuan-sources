import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

function load(name, respond) {
  const dir = /^(rss|tool)-/.test(name) ? 'extensions' : 'plugins';
  const {manifest,files} = JSON.parse(readFileSync(new URL('../'+dir+'/'+name+'.ycplugin', import.meta.url)));
  const api = new Function('host',files[manifest.entry].replace('export default','return'))({
    error:(code,message)=>Object.assign(new Error(message),{code}),
    http:{get:async (url,options={})=>{
      const u=new URL(url);
      assert.equal(u.protocol,'https:');
      assert.ok(manifest.permissions.http.includes(u.hostname));
      const data=respond(url);
      return {status:200,body:options.responseType==='base64'?Buffer.from(data).toString('base64'):data};
    }}
  });
  for (const cap of manifest.capabilities) assert.equal(typeof api[cap],'function',cap);
  return api;
}

for(const [name,domain,markup] of [
  ['video-chinanews','poss-videocloud.cns.com.cn',url=>
    '<div node-url="https://www.chinanews.com.cn/sh/shipin/cns/2026/12-24/news42.shtml" video-src="'+url+'"><em>Example</em></div>'],
  ['video-cgtn','video.cgtn.com',url=>
    '<div data-headline="Example" data-id="42" data-video="'+url+'"></div>']
]) {
  test(name+' matches the selected card and refreshes the stream on play',async()=>{
    const url='https://'+domain+'/news/clip.'+(name==='video-cgtn'?'m3u8':'mp4');
    let h=markup(url);
    const api=load(name,()=>h);
    const id=(await api.home()).items[0].id;
    assert.equal((await api.search({keyword:'exam'})).items[0].id,id);
    assert.equal((await api.detail({id})).lines[0].episodes[0].id,id);
    assert.equal((await api.play({id,episodeId:id})).streams[0].url,url);
    await assert.rejects(api.play({id,episodeId:'wrong'}));
    for(const other of [url.replace(domain,domain+'.example'),url.replace('https:','http:'),'', 'https://bad.example/x.mp4']){
      h=markup(other);
      await assert.rejects(api.play({id,episodeId:id}));
    }
  });
}
test('NASA uses video results and only the selected official video directory',async()=>{
  const id='Moon Walk',dir='images-assets.nasa.gov/video/Moon Walk/';
  let assets=['http://'+dir+'Moon Walk~medium.mp4','https://images-assets.nasa.gov/video/Other/Other~small.mp4','https://evil.example/v.mp4'];
  const api=load('video-nasa',url=>JSON.stringify(url.endsWith('collection.json')?assets:
    {collection:{metadata:{total_hits:1},items:[{data:[{nasa_id:id,title:'Moon',media_type:'video'}]},
      {data:[{nasa_id:'fake',title:'Fake',media_type:'image'}]}]}}));
  assert.equal((await api.category({id:'Mars',page:2})).items.length,1);
  await assert.rejects(api.category({id:'wrong'}));
  const rows=(await api.search({keyword:'moon'})).items;
  assert.deepEqual(rows.map(i=>i.id),[id]);
  const streams=(await api.play({id,episodeId:id})).streams;
  assert.deepEqual(streams.map(s=>s.url),['https://'+dir.replace(' ','%20')+'Moon%20Walk~medium.mp4']);
  for(const bad of ['../a','a/b','a%2Fb','..','a?b'])await assert.rejects(api.play({id:bad,episodeId:bad}));
  await assert.rejects(api.play({id,episodeId:'other'}));
  assets=assets.slice(1);
  await assert.rejects(api.play({id,episodeId:id}));
});

for (const [name,id,chapter,listing,series,html] of [
  ['novel-linovel','123','456',
   '<a href="/book/123.html" class="book-name">Title</a>',
   '<a href="/book/123/456.html">最近</a><div class="chapter"><a href="/book/123/456.html">One</a></div><div class="chapter"><a href="/book/99/567.html">Other</a></div>',
   '<div class="article-text"><p>Text</p></div>'],
  ['novel-guwendao','ab12','cd34',
   '<a href="/guwen/book_ab12.aspx"><b>Title</b></a>',
   '<a href="/guwen/bookv_cd34.aspx">One</a>',
   '<div class="contson" id="contsoncd34">Text</div>'],
  ['novel-jjwxc','123','1',
   '<a href="/book2/123">Title</a>',
   '<a href="/book2/123/1">One</a><a href="/book2/99/2">Other</a>',
   '<ul class="content_ul"><li>Text<br></li></ul>']
]) {
  test(name+' reads only chapters in this book and drops page furniture',async()=>{
    let valid=true;
    const api=load(name,url=>{
      if(/^\/(?:guwen|free\/index|cat\/-1\.html)?\/?$/.test(new URL(url).pathname))return listing;
      if(/\/book\/123\/|bookv_|\/book2\/123\//.test(url))return valid?html+'<p>Footer</p>':'<form>Sign in</form>';
      return '<title>Title</title>'+series;
    });
    assert.equal((await api.home()).items[0].id,id);
    assert.deepEqual((await api.chapters({id})).chapters.map(c=>c.id),[chapter]);
    const args={bookId:id,chapterId:chapter};
    assert.deepEqual((await api.content(args)).paragraphs.map(p=>p.text),['Text']);
    await assert.rejects(api.content({bookId:id,chapterId:'777'}));
    await assert.rejects(api.detail({id:'../abc'}));
    valid=false;
    await assert.rejects(api.content(args));
  });
}

test('Pepper and Carrot uses only Chinese pages of the selected episode in document order',async()=>{
  const issue='ep39_The-Tavern',address='https://www.peppercarrot.com/0_sources/'+issue+'/low-res/';
  const a=load('comic-peppercarrot',url=>url.endsWith('peppercarrot.html')?
    '<a href="https://www.peppercarrot.com/cn/webcomic/'+issue+'.html">第39集</a>':
    ['cn_test_E39P00','cn_test_E39P01','cn_test_E39P01','en_test_E39P03','cn_test_E38P00'].map(n=>'<img src="'+address+n+'.jpg">').join('')+
    '<img src="https://bad.example/cn_test_E39P04.jpg">');
  const d=await a.detail({id:issue});
  const imgs=(await a.pages({mangaId:issue,chapterId:d.chapters[0].id})).images;
  assert.deepEqual(imgs.map(i=>i.url),[address+'cn_test_E39P00.jpg',address+'cn_test_E39P01.jpg']);
  await assert.rejects(a.pages({mangaId:issue,chapterId:'ep10_other'}));
  await assert.rejects(a.detail({id:'../ep39'}));
});
test('SMBC validates issue, permalink and image host before returning a page',async()=>{
  const base='https://www.smbc-comics.com',url=base+'/comics/sample.webp';
  let source=url,slug='sample';
  const a=load('comic-smbc',u=>u.endsWith('/comic/rss')?
    '<rss><item><title>Sample</title><link>'+base+'/comic/sample</link></item></rss>':
    '<input id="permalinktext" value="'+base+'/comic/'+slug+'"><img src="'+source+'" id="cc-comic">');
  assert.equal((await a.home()).items[0].id,slug);
  const args={mangaId:'sample',chapterId:'sample'};
  assert.equal((await a.pages(args)).images[0].url,url);
  slug='other';await assert.rejects(a.pages(args));
  slug='sample';source='https://evil.example/a.jpg';await assert.rejects(a.pages(args));
  await assert.rejects(a.detail({id:'../other'}));
});

test('Jinjiang reads GB18030 two-byte and four-byte characters without relying on the HTTP charset', async()=>{
  const bytes=Buffer.concat([Buffer.from('<meta charset=gb18030><a href="/book2/77">'),Buffer.from('beb2b4ba95328236','hex'),Buffer.from('</a>')]);
  const api=load('novel-jjwxc',()=>bytes);
  assert.equal((await api.home()).items[0].title,'静春𠀀');
});
test('Linovel reads the catalog page requested, never the rotating recommendations',async()=>{
  const a=load('novel-linovel',url=>{
    assert.equal(new URL(url).searchParams.get('page'),'2');
    return '<a class="book-name" href="/book/321.html">Title</a><a href="/cat/-1.html?page=3">下一页</a>';
  });
  const r=await a.category({page:2});
  assert.equal(r.items[0].id,'321');
  assert.equal(r.hasMore,true);
});

test('a rotating Jinjiang shelf is returned as one snapshot',async()=>{
  const sample=Array.from({length:48},(_,i)=>'<a href="/book2/'+(i+1)+'">Entry '+i+'</a>').join('');
  const api=load('novel-jjwxc',()=>sample);
  const first=await api.category({page:1});
  assert.equal(first.items.length,48);
  assert.equal(first.hasMore,false);
  assert.equal((await api.search({keyword:'Entry'})).items.length,48);
});

for (const [name,domain] of [
  ['music-sv101','aphid.fireside.fm'],['music-shengdongjixi','aphid.fireside.fm'],['music-jjld','tk.wavpub.com']
]) {
  test(name+' validates episode metadata, pagination, explicit flag and media domain',async()=>{
    const row=(n,host=domain,rating='false')=>'<item><title><![CDATA[科学 '+n+']]></title><guid isPermaLink="false">episode-'+n+
      '</guid><itunes:explicit>'+rating+'</itunes:explicit><itunes:duration>'+(n===1?'3:09:36':n===2?'10000':'1:01:09')+'</itunes:duration><enclosure type="audio/mpeg" url="https://'+host+'/'+n+'.mp3"/></item>';
    let valid=true;
    const api=load(name,()=>'<rss><channel>'+Array.from({length:51},(_,i)=>row(i+1,valid?domain:'bad.example')).join('')+
      row(52,domain,'true')+row(53,domain+'.evil.example')+row(54,domain+'@evil.example')+row(55,domain,'yes')+'</channel></rss>');
    const found=await api.search({keyword:'科学',page:2,limit:50});
    assert.deepEqual(found.items.map(i=>i.id),['episode-51']);
    assert.equal(found.items[0].duration,3669);
    assert.ok(!found.items[0].url);
    const charts=await api.charts({limit:5});
    assert.equal(charts.items[0].tracks.length,5);
    assert.equal(charts.items[0].tracks[0].duration,11376000);
    assert.equal(charts.items[0].tracks[1].duration,10000);
    const pl=await api.playlists({});
    assert.deepEqual(pl.items.map(r=>r.trackCount),[50,1]);
    assert.equal((await api.playlistDetail({id:pl.items[1].id})).tracks[0].id,'episode-51');
    assert.equal((await api.play({id:'episode-1'})).url,'https://'+domain+'/1.mp3');
    await assert.rejects(api.play({id:'episode-52'}));
    valid=false;
    await assert.rejects(api.play({id:'episode-1'}));
  });
}
test('iTunes album and track tools only display metadata and official links',async()=>{
  const {tools}=await load('tool-itunes').catalog();
  assert.deepEqual(tools.map(t=>t.id),['albums','tracks']);
  for (const t of tools) {
    const {request,output}=t.recipe;
    assert.equal(new URL(request.url).hostname,'itunes.apple.com');
    assert.equal(request.method,'GET');
    assert.match(request.url,/country=hk/);
    assert.ok(!/previewUrl|artworkUrl|audio|video/i.test(JSON.stringify(output)));
    assert.match(JSON.stringify(output),/collectionName|trackName/);
    if (t.id==='tracks') {
      const row=output.components[0];
      assert.equal(row.bind.text,'$.collectionName');
      assert.ok(row.components.some(c=>c.component==='link' && c.path==='$.trackViewUrl'));
    }
  }
});
test('additional native reading feeds also have stable IDs in the RSS plugin',async()=>{
  const {feeds}=await load('rss-reading').feeds();
  for(const id of ['williamlong','meituan','waerfa','cna-tech','initium','pts','yystv']){
    assert.equal(feeds.filter(f=>f.id===id).length,1);
  }
});