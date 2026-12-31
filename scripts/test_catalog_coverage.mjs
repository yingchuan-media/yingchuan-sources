import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';

const plugins=new URL('../plugins/',import.meta.url);
function load(name,respond=()=>{throw new Error('unexpected request')},patch='',extraHost={}) {
  const {manifest,files}=JSON.parse(readFileSync(new URL(name+'.ycplugin',plugins)));
  const store=new Map();
  const host={
    ...extraHost,
    settings:{}, error:(code,message)=>Object.assign(new Error(message),{code}),
    storage:{get:k=>store.get(k),set:(k,v)=>store.set(k,v)},
    url:{resolve:(base,path)=>new URL(path,base).href},
    http:{request:({url,...opts})=>host.http.get(url,opts),get:async(url,opts)=>{
      const u=new URL(url);
      assert.equal(u.protocol,'https:');
      assert.ok(manifest.permissions.http.includes(u.hostname));
      return {status:200,body:respond(u,opts)};
    }}
  };
  return new Function('host',files[manifest.entry].replace('export default',patch+'\nreturn'))(host);
}

test('JAVGG keeps homepage navigation and resolves cached categories without refetching facets',async()=>{
  const requests=[];
  const card='<article><a href="/jav/demo/"><img alt="示例" data-src="/poster.jpg"></a></article>';
  const api=load('video-javgg',url=>{
    requests.push(url.pathname);
    if(url.pathname==='/jav/')return '<a href="/genre/landscape/">风景</a>'+card;
    if(url.pathname==='/wp-json/wp/v2/genres')return JSON.stringify([{id:7,name:'旅行',link:'/genre/trip/'}]);
    if(url.pathname.startsWith('/wp-json/'))return '[]';
    return card;
  });
  const home=await api.home();
  assert.ok(home.categories.some(c=>c.id==='genres:7'));
  assert.ok(home.categories.some(c=>c.id==='html_genre:landscape'));
  assert.equal(home.items.length,1);
  assert.equal(home.items[0].cover,'https://javgg.net/poster.jpg');
  assert.equal(requests.length,4);
  await api.home();
  await api.category({id:'genres:7'});
  await api.category({id:'html_genre:landscape',page:2});
  assert.deepEqual(requests.slice(4),['/jav/','/genre/trip/','/genre/landscape/page/2/']);
});

test('JAVGG opens a saved category directly and keeps the homepage when optional lookups fail',async()=>{
  const requests=[];
  const api=load('video-javgg',url=>{
    requests.push(url.pathname);
    if(url.pathname==='/wp-json/wp/v2/genres/4')return JSON.stringify({link:'/genre/demo/'});
    if(url.pathname.startsWith('/wp-json/'))throw Error('temporary network failure');
    return '<a href="/genre/broken%ZZ/">invalid</a><a href="/tag/test/">示例标签</a>';
  });
  await api.category({id:'genres:4'});
  assert.deepEqual(requests,['/wp-json/wp/v2/genres/4','/genre/demo/']);
  const home=await api.home();
  assert.ok(home.categories.some(c=>c.id==='html_tag:test'));
  assert.equal(new Set(home.categories.map(c=>c.id)).size,home.categories.length);
});

test('JAVGG caps slow optional category requests and can parse a category after a damaged item',async()=>{
  let now = 100;
  let probes = 0;
  const api=load('video-javgg',(url,options)=>{
    if(url.pathname.startsWith('/wp-json/')){
      probes++;
      now += options.timeout;
      throw Error('slow facet');
    }
    return '<a href="/tag/ok/">示例</a><article><a href="/jav/bad%ZZ/">invalid</a></article>'+
      '<article><a href="/jav/demo/"><img alt="示例" data-src="data:image/gif;base64,xx" data-lazy-src="/good.jpg"></a></article>';
  },'const Date={now:()=>host.clock()};',{clock:()=>now});
  const home=await api.home();
  assert.equal(probes,1);
  assert.equal(home.items.length,1);
  assert.equal(home.items[0].cover,'https://javgg.net/good.jpg');
  assert.ok(home.categories.some(c=>c.id==='html_tag:ok'));
});

test('JAVGG subtitle lookups share one time budget and still accept fast matches',async()=>{
  const patch='const Date={now:()=>host.clock()}; return {lookup:fetchSubtitleCatSubtitles};';
  const search='<a href="/subs/demo.html">DEMO-101</a>';
  const detail='<a href="/subs/demo-zh-cn.srt">中文</a>';
  let now=0;
  const timeouts=[];
  const slow=load('video-javgg',(url,opts)=>{
    timeouts.push(opts.timeout);
    now+=Math.min(2600,opts.timeout);
    return url.pathname==='/index.php'?search:detail;
  },patch,{clock:()=>now});
  assert.deepEqual(await slow.lookup('DEMO-101'),[]);
  assert.deepEqual(timeouts,[4000,1400]);
  assert.equal(now,4000);

  now=0;
  const fast=load('video-javgg',url=>{
    now+=100;
    if(url.pathname==='/index.php')return search;
    if(url.pathname==='/subs/demo.html')return detail;
    return '00:00:01,000 --> 00:00:03,000';
  },patch,{clock:()=>now});
  const subs=await fast.lookup('DEMO-101');
  assert.equal(subs.length,1);
  assert.equal(subs[0].lang,'zh-CN');
  assert.equal(now,300);
  await fast.lookup('DEMO-101');
  assert.equal(now,300);
});

test('JAVGG forwards a homepage transport failure without issuing category requests',async()=>{
  let calls=0;
  const api=load('video-javgg',()=>{
    calls++;
    throw Object.assign(new Error('TLS_HANDSHAKE_TERMINATED'),{code:'E_NETWORK'});
  });
  await assert.rejects(api.home(),{code:'E_NETWORK'});
  assert.equal(calls,1);
});

const BRIDGE=`
  __ensureSetup=async()=>{};
  if(typeof __fanboxCreatorPosts==='function') __fanboxCreatorPosts=async()=>({items:[{id:'1',title:'Example'}],hasMore:true});
  __invoke=async(action,args)=>{
    if(action==='filterOptions') return Array.from({length:75},(_,i)=>({value:String(i),label:'group '+i}));
    if(action!=='feed') throw Error(action);
    const opt=args[1];
    if(opt.page===2 && opt.cursor!=='part-2') throw Error('lost cursor');
    return {items:[{id:String(opt.page),title:'Example'}],hasNext:opt.page===1,cursor:opt.page===1?'part-2':''};
  };
`;
const live=new Set(['hp-cam4','hp-soop','hp-xlovecam','hp-sinparty','hp-stripchat-asia']);
for (const file of readdirSync(plugins).filter(s=>s.startsWith('hp-') && s.endsWith('.ycplugin'))) {
  const name=file.split('.')[0];
  test(name+' keeps its default feed and continuation in the packaged catalog',async()=>{
    // Exercise the packaged mapping and paging code without network, cookies or media.
    const api=load(name,undefined,BRIDGE);
    const h=await api.home();
    assert.ok(h.categories.length>0 && h.categories.length<=512);
    assert.equal(new Set(h.categories.map(c=>c.id)).size,h.categories.length);
    const cat=h.categories.find(c=>c.isHome) || h.categories[0];
    assert.equal(h.items.length,1);
    assert.equal(h.hasMore,true);
    if(name!=='hp-fanbox') {
      assert.equal(h.nextCursor,'part-2');
      const next=await api.category({id:cat.id,page:2,cursor:h.nextCursor});
      assert.equal(next.items[0].id,'2');
      assert.equal(next.hasMore,false);
      assert.equal(Boolean(next.items[0].badges?.includes('直播')),live.has(name));
    }
  });
}

test('large static and cached dynamic facets keep later values and the correct continuation',async()=>{
  const patch=BRIDGE+'\n'+[
    '__PARK_DEF.feeds=[{key:"latest",label:"Latest",options:[',
    '{key:"type",label:"Type",values:Array.from({length:65},(_,i)=>({value:i,label:"Type "+i}))},',
    '{key:"category",label:"Groups",dynamic:true}]}];',
    '__PARK_DEF.filterOptions=async()=>[];',
    '__PARK_DEF.defaultFeed="latest"; __PARK_DEF.anonymousDefaultFeed="";'
  ].join('');
  const api=load('hp-av123',undefined,patch);
  for(let i=0;i<2;i++){
    const h=await api.home();
    assert.equal(h.categories.length,141);
    assert.ok(h.categories.some(v=>v.id==='latest|type=64'));
    assert.ok(h.categories.some(v=>v.id==='latest|category=74'));
    assert.equal(h.categories.find(v=>v.isHome).id,'latest');
  }
});

test('Open courses select lazy covers, keep subject navigation and isolate legacy episodes',async()=>{
  const cover='https://cms-bucket.ws.126.net/test.jpg?a=1&amp;b=2';
  const api=load('video-open163',(u,opts)=>{
    assert.equal(opts.headers.Referer,'https://open.163.com/');
    if(u.pathname==='/')return '<a href="/newview/movie/free?pid=A">Course A</a>'+
      '<h2 class="ciTitle">学习</h2><a href="/newview/movie/free?pid=A&amp;mid=M">'+
      '<img src="//s2.open.163.com/ocb/res/img/default.jpg" alt="Course" data-original="'+cover+'"/></a>';
    if(u.pathname==='/ocw/') return '<a href="http://v.163.com/special/opencourse/math.html"><img alt="Math" data-original="'+cover+'"/></a>';
    return '<title>Course-网易公开课</title><meta content="'+cover+'" property="og:image">'+
      '<div class="list-link"><a href="/newview/movie/free?pid=A&amp;mid=M">One</a></div>'+
      '<div class="course-link"><a href="/newview/movie/free?pid=B&amp;mid=N">Other</a></div>';
  });
  const h=await api.home();
  assert.equal(h.items.length,1);
  assert.ok(h.categories.some(c=>c.id==='topic:学习'));
  assert.equal(h.items[0].id,'A:M');
  assert.equal(h.items[0].cover,cover.replace('&amp;','&'));
  const {items}=await api.category({id:'ocw'});
  const detail=await api.detail({id:items[0].id});
  assert.equal(detail.cover,h.items[0].cover);
  assert.deepEqual(detail.lines[0].episodes.map(e=>e.id),['A:M']);
  await assert.rejects(api.play({id:items[0].id,episodeId:'B:N'}));
  await assert.rejects(api.detail({id:'special:../bad'}));
});

test('Open courses search preserves opaque continuation and handles the terminal page',async()=>{
  const api=load('video-open163',u=>{
    assert.equal(u.hostname,'c.open.163.com');
    assert.equal(u.searchParams.get('keyword'),'科学');
    const second=u.searchParams.get('cursor')==='a%2Fb';
    if(second)assert.equal(u.searchParams.get('searchId'),'search-1');
    return JSON.stringify({code:200,data:{list:[{type:1,plid:second?'B':'A',title:'<em>科学</em>',image:'//open-image.ws.126.net/t.jpg'}],
      searchId:'search-1',total:21,cursor:second?'':'a%2Fb'}});
  });
  const first=await api.search({keyword:'科学'});
  assert.equal(first.items[0].cover,'https://open-image.ws.126.net/t.jpg');
  assert.equal(first.hasMore,true);
  const next=await api.search({keyword:'科学',page:2});
  assert.equal(next.items[0].id,'B:');
  assert.equal(next.hasMore,false);
});

test('game rooms show live status, remove private and seen rooms and preserve mode',async()=>{
  const stream=id=>({type:'live',author:{id,name:id},gameInfo:{id:42,name:'Game'},playUrls:[{}]});
  const api=load('live-kuaishou',u=>{
    if(u.pathname==='/')return '<script>window.__INITIAL_STATE__='+JSON.stringify({home:{homeLiveStream:[stream('old')]}})+'</script>';
    assert.equal(u.searchParams.get('gameId'),'42');
    assert.equal(u.searchParams.get('page'),'2');
    return JSON.stringify({data:{list:[stream('old'),stream('new'),{...stream('off'),privateLive:true}],hasMore:false}});
  });
  const h=await api.home();
  assert.deepEqual(h.items[0].badges,['直播']);
  const r=await api.category({id:h.categories[1].id,page:2,seenIds:['old']});
  assert.deepEqual(r.items.map(x=>x.id),['new']);
  assert.equal((await api.detail({id:'new'})).mode,'live');
  await assert.rejects(api.category({id:'game:../a'}));
});

test('mixed and dedicated live plugins add a badge to room cards only',()=>{
  for(const [name,fn,room] of [
    ['video-bilibili','liveFrom',{roomid:3,title:'Example'}],
    ['video-douyin','mapLiveRoomItem',{id:3,title:'Example'}],
    ['video-cc','roomFrom',{ccid:3,title:'Example'}],
    ['video-huya','roomFrom',{profileRoom:3,roomName:'Example'}],
    ['video-douyu','roomFrom',{rid:3,rn:'Example'}],
  ]) {
    const map=load(name,undefined,'return '+fn+';');
    const item=map(room);
    assert.deepEqual(item.badges,['直播'],name);
    assert.ok(item.id.startsWith('live:'));
  }
});

test('Kuaikan uses upstream totals even when the rendered page has fewer than 48 cards',async()=>{
  const api=load('comic-kuaikan',u=>{
    const p=u.searchParams.get('page');
    return '<a href="/web/topic/'+p+'"><span class="itemTitle">Title</span></a>'+
      '<script>window.__NUXT__=(function(a,b,c){return {page:a,count:b,total:c}}('+p+',48,60));</script>';
  });
  assert.equal((await api.category({id:'tag:20'})).hasMore,true);
  assert.equal((await api.category({id:'tag:20',page:2})).hasMore,false);
});

test('Open courses fill text links from matching directories and skip retired lessons',async()=>{
  let lookups=0;
  const api=load('video-open163',u=>{
    if(u.pathname==='/')return '<a href="/newview/movie/free?pid=A"><img alt="First" src="//open.163.com/a.jpg"/></a>'+
      '<a href="/special/opencourse/math.html">Math</a><a href="/newview/movie/free?pid=B&amp;mid=M">Gone</a>';
    if(u.pathname==='/ocw/'){
      lookups++;
      return '<a href="/special/opencourse/math.html"><img alt="Math" data-original="//open.163.com/math.png"/></a>';
    }
    if(u.pathname==='/newview/movie/free')return '<title>Not available</title>';
    throw new Error('unexpected request');
  });
  const h=await api.home();
  assert.equal(lookups,0);
  assert.equal(h.hasMore,true);
  for(let i=0;i<2;i++){
    const page=await api.category({id:'all',page:2});
    assert.deepEqual(page.items.map(v=>v.cover),['https://open.163.com/math.png']);
    assert.equal(page.hasMore,false);
  }
  assert.equal(lookups,1);
});

test('a long feed fits the client playlist limit and resumes old 50-item lists',async()=>{
  const episodes=Array.from({length:940},(_,i)=>'<item><guid>ep-'+i+'</guid><title>Episode '+i+'</title>'+
    '<enclosure type="audio/mpeg" url="https://tk.wavpub.com/'+i+'.mp3"/></item>');
  const api=load('music-storyfm',()=>'<rss><channel>'+episodes.join('')+'</channel></rss>');
  const groups=await api.playlists({limit:12});
  assert.equal(groups.hasMore,false);
  assert.equal(groups.items.length,12);
  const ids=[];
  for(const p of groups.items){
    const {tracks}=await api.playlistDetail({id:p.id});
    assert.equal(tracks.length,p.trackCount);
    ids.push(...tracks.map(t=>t.id));
  }
  assert.deepEqual(ids,episodes.map((_,i)=>'ep-'+i));
  assert.equal((await api.playlistDetail({id:'ep-100'})).tracks.length,50);
  await assert.rejects(api.playlistDetail({id:'batch:999:ep-100'}));
});

test('Douyu and Huya retain non-promoted groups, drop hidden entries and deduplicate IDs',async()=>{
  const douyu=load('video-douyu',u=>{
    assert.equal(u.pathname,'/api/cate/list');
    const list=Array.from({length:489},(_,i)=>({cate1Id:1,cate2Id:i+1,cate2Name:'Title '+i}));
    return JSON.stringify({data:{cate1Info:[{cate1Id:1,cate1Name:'Group'}],cate2Info:[...list,list[2]]}});
  },'return loadCategories;');
  const d=await douyu();
  assert.equal(d.length,490);
  assert.equal(d[489].group,'Group');
  const huya=load('video-huya',u=>{
    const id=Number(u.searchParams.get('bussType'));
    const rows=Array.from({length:66},(_,i)=>({totalCount:1,gid:100*id+i,gameFullName:'Group '+id+' '+i}));
    return JSON.stringify({data:[...rows,{...rows[0],gid:9999,isHide:1},{...rows[1],gid:1}]});
  },'return loadCategories;');
  const h=await huya();
  assert.equal(h.length,266);
  assert.ok(!h.some(r=>r.id==='g:9999'));
  assert.equal(h.filter(r=>r.id==='g:1').length,1);
});

test('CCTV keeps valid column pages even when a later page is unavailable',async()=>{
  const columns=load('video-cctv',u=>{
    const p=Number(u.searchParams.get('p'));
    if(p===3)throw new Error('offline');
    const docs=Array.from({length:100},(_,i)=>({column_name:'Column '+i,column_website:'https://tv.cctv.com/lm/x'+(100*p+i)+'/'}));
    return JSON.stringify({response:{docs,numFound:350}});
  },'return columns;');
  const c=await columns();
  assert.equal(c.length,201);
  assert.equal(c.at(-1).id,'column:lm/x299');
});

test('offline rooms and replay rows do not become live cards',()=>{
  assert.equal(load('video-bilibili',undefined,'return liveFrom;')({roomid:2,title:'Replay',live_status:2}),null);
  assert.equal(load('video-douyin',undefined,'return mapLiveRoomItem;')({id:4,title:'Offline',status:4}),null);
});

test('comic directories without a chapter index continue past page twelve',async()=>{
  for(const [n,path] of [['comic-webtoon','/zh-hant/fantasy/test'],['comic-dongman','/fantasy/test']]){
    const directory=load(n,u=>{
      const p=Number(u.searchParams.get('page')||1);
      return '<h1 class="subj">Test</h1><a href="'+u.origin+path+'/ch/viewer?title_no=12&amp;episode_no='+p+'">'+
        '<div class="subj"><span>Test '+p+'</span></div></a><a href="?title_no=12&amp;page=14">Last</a>';
    },'return directory;');
    assert.equal((await directory(path+':12')).rows.length,14);
  }
});

test('Douyin handles zero-status live rows, ignores ended and pseudo rooms and advances the feed',async()=>{
  const api=load('video-douyin',undefined,[
    'dyCall=async(_,path,q)=>{',
    '  const second=q.endsWith("&maxtime=123");',
    '  if(path!=="/webcast/feed/" || (!second && !q.endsWith("&maxtime=0"))) throw Error("invalid cursor");',
    '  const room=(id,props={})=>({type:1,data:{id,status:0,title:"Room",stream_url:{hls_pull_url:"https://example.org/test.m3u8"},...props}});',
    '  return {data:[room(1),room(2,{finish_time:42}),room(3,{stream_url:null}),{...room(4),is_pseudo_living:true},',
    '    room(5,{status:4}),room(second?6:1)],extra:{max_time:second?124:123},has_more:second?0:1};',
    '};'
  ].join('\n'));
  const first=await api.category({id:'live:hot'});
  assert.deepEqual(first.items.map(r=>r.id),['live:1']);
  assert.equal(first.nextCursor,'123');
  const second=await api.category({id:'live:hot',page:2,cursor:first.nextCursor,seenIds:['live:1']});
  assert.deepEqual(second.items.map(r=>r.id),['live:6']);
  assert.deepEqual(second.items[0].badges,['直播']);
  assert.equal(second.hasMore,false);
});
