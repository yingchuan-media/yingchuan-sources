import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

function plugin(key, respond = () => assert.fail('unexpected HTTP request'), storage) {
  const folder = /^(rss|tool)-/.test(key) ? 'extensions' : 'plugins';
  const file = new URL('../' + folder + '/' + key + '.ycplugin', import.meta.url);
  const {manifest, files} = JSON.parse(readFileSync(file, 'utf8'));
  const host = {
    storage,
    error: (code, message) => Object.assign(new Error(message), {code}),
    http: {
      async get(url) {
        const u = new URL(url);
        assert.equal(u.protocol, 'https:');
        assert.ok(manifest.permissions.http.includes(u.hostname));
        return {status: 200, body: respond(u)};
      }
    }
  };
  return Function('host', files[manifest.entry].replace('export default', 'return'))(host);
}

const catalogs = [
  'video-xinhua', 'video-knews', 'video-rthk', 'video-ccctalks', 'live-abcnews',
  'live-ipanda', 'shortdrama-moboreels', 'novel-chineseclassic', 'novel-zdic',
  'novel-kakuyomu', 'novel-syosetu', 'novel-tadu', 'novel-melolo', 'comic-warandpeas',
  'comic-girlgenius', 'comic-pennyarcade', 'comic-oatmeal'
];
for (const key of catalogs) {
  test(key + ' rejects malformed pagination and foreign item paths', async () => {
    const api = plugin(key);
    for (const page of [0, 1.5, 10000]) {
      await assert.rejects(api.category({page}), {code: 'E_PARSE'});
    }
    await assert.rejects(api.detail({id: 'https://example.org/../other'}), {code: 'E_PARSE'});
  });
}

test('Xinhua combines title and cover anchors and rejects unrelated media', async () => {
  const id = '20250101/' + 'a'.repeat(32);
  const link = '/video/' + id + '/c.html';
  const catalog = '<a href="' + link + '"><img src="20250101/cover.jpg"></a>' +
    '<a href="' + link + '">新闻标题</a><a href="//example.org/other">外链</a>';
  const api = plugin('video-xinhua', u => u.pathname === '/video/' ? catalog :
    '<title>新闻标题-新华网</title>https://example.org/file.mp4');
  const {items} = await api.home();
  assert.equal(items.length, 1);
  assert.equal(items[0].title, '新闻标题');
  assert.equal(items[0].cover, 'https://www.news.cn/video/20250101/cover.jpg');
  const detail=await api.detail({id});
  assert.equal(detail.title,'新闻标题');
  assert.match(detail.desc,/暂无公开/);
  assert.deepEqual(detail.lines,[]);
  await assert.rejects(api.play({id, episodeId: id}), {code: 'E_NOT_FOUND'});
});

test('live listings expose badges and mode and check permission at playback', async () => {
  const abc = plugin('live-abcnews', () => 'https://abc-news-dmd-streams-1.akamaized.net/feed/index.m3u8');
  const [row] = (await abc.home()).items;
  assert.deepEqual(row.badges, ['直播']);
  assert.equal((await abc.detail(row)).mode, 'live');
  const panda = plugin('live-ipanda', u => {
    if (u.hostname === 'www.ipanda.com') return '<a href="https://live.ipanda.com/xmcd/09/index.shtml">基地</a>';
    if (u.hostname === 'live.ipanda.com') return 'itemid2="abcd"';
    return "html5VideoData = '" + JSON.stringify({ack:'yes', public:'1', play:'0', status:'1',
      hls_url:{hd:'https://sample.v.wscdns.com/feed.m3u8'}}) + "'";
  });
  const [room] = (await panda.home()).items;
  assert.deepEqual(room.badges, ['直播']);
  await assert.rejects(panda.play({id:room.id, episodeId:room.id}), {code:'E_NOT_FOUND'});
});

test('MoboReels filters locked entries and rechecks the current episode', async () => {
  const id = '示例-123';
  let current = 'episNum:a,isFree:c,isLock:b';
  const api = plugin('shortdrama-moboreels', () =>
    'window.__NUXT__=(function(a,b,c,d){return {detail:{episId:1,' + current +
    ',mediaUrl:"https://cdn6video.cdreader.com/public.mp4"},shareData:{},list:[' +
    '{episId:1,episNum:a,isFree:c,isLock:b},{episId:2,episNum:2,isFree:b,isLock:c}]}}(1,false,true,0))');
  const eps = (await api.detail({id})).lines[0].episodes;
  assert.deepEqual(eps.map(e => e.id), [id + ':1']);
  const play = n => api.play({id, episodeId:id + ':' + n});
  assert.equal((await play(1)).streams[0].format, 'mp4');
  await assert.rejects(play(2), {code:'E_PERMISSION'});
  for (current of ['episNum:a,isFree:c,isLock:c', 'episNum:a,isFree:b,isLock:b', 'episNum:2,isFree:c,isLock:b']) {
    await assert.rejects(play(1), {code:'E_PERMISSION'});
  }
});

test('MoboReels merges title and cover links in either order and confines image hosts', async () => {
  const cdn = 'https://ai-dubbing-1255501118.cos.ap-guangzhou.myqcloud.com';
  const img = (id, host) => '<a href="/drama/' + id + '"><img src="' + host + '/a.webp"></a>';
  const title = id => '<a href="/drama/' + id + '">' + id + '</a>';
  const api = plugin('shortdrama-moboreels', () =>
    title('one-1') + img('one-1', cdn) + img('two-2', 'https://video-cdn3.cdreader.com') +
    title('two-2') + img('three-3', cdn + '.example.org') + title('three-3'));
  assert.deepEqual((await api.home()).items.map(i => i.cover),
    [cdn + '/a.webp', 'https://video-cdn3.cdreader.com/a.webp', undefined]);
});

test('MoboReels searches beyond the first listing and excludes related links', async () => {
  const api = plugin('shortdrama-moboreels', u => {
    assert.equal(u.pathname, '/ft/search/story');
    return '<a class="result-item-title-link" href="/drama/story-90">Story</a>' +
      '<a href="/drama/story-22">Related story</a>' +
      'window.__NUXT__=(function(a,b){return {list:[{seriesId:a,coverUrl:b,typeItemVOList:[]}]}}(90,"https://video-cdn3.cdreader.com/a.jpg",0))';
  });
  const r = await api.search({keyword:'story'});
  assert.deepEqual(r.items, [{id:'story-90',title:'Story',cover:'https://video-cdn3.cdreader.com/a.jpg'}]);
  await assert.rejects(api.search({keyword:'..'}), {code:'E_PARSE'});
});

test('CCC keeps the original case, short IDs and encoded spaces through pagination and playback', async () => {
  const ids = ['98C007E2-A3B2-44FD-ADF5-D21224DE0988','import-0123456789abcdef01',
    '0123456789abcdef',' sample','sample ',...Array.from({length:24}, (_,i) => 'talk_' + i)];
  const api = plugin('video-ccctalks', u => {
    if (u.pathname === '/public/conferences/demo') {
      return JSON.stringify({events:[...ids,'../foreign','a%2Fb'].map(guid => ({guid,title:'talk'}))});
    }
    assert.ok(u.pathname.startsWith('/public/events/'));
    const guid = decodeURIComponent(u.pathname.split('/').at(-1));
    assert.ok(ids.includes(guid));
    return JSON.stringify({guid,title:'talk',recordings:[{mime_type:'video/mp4',
      recording_url:'https://cdn.media.ccc.de/demo.mp4'}]});
  });
  const first = await api.category({id:'demo'});
  const second = await api.category({id:'demo',page:2,seenIds:first.items.map(r => r.id)});
  assert.ok(first.hasMore && !second.hasMore);
  const keys = [...first.items,...second.items].map(r => r.id);
  assert.deepEqual(keys,ids.map(encodeURIComponent));
  for (const id of keys) assert.equal((await api.play({id,episodeId:id})).streams.length,1);
  for (const id of ['%2Fetc','a%252Fb','..','%20']) await assert.rejects(api.detail({id}),{code:'E_PARSE'});
});

test('Tadu rejects foreign and locked chapters before reading content', async () => {
  const api = plugin('novel-tadu', u => {
    if (u.pathname === '/book/12') return '<title>示例</title><a href="/book/12/31/">第一章</a>';
    assert.equal(u.pathname, '/book/12/31/');
    return '<input id="canReadFlag" value="0"><input id="bookPartResourceUrl" value="/getPartContentByCodeTable/12/31">';
  });
  await assert.rejects(api.content({bookId:'12', chapterId:'32'}), {code:'E_NOT_FOUND'});
  await assert.rejects(api.content({bookId:'12', chapterId:'31'}), {code:'E_PERMISSION'});
});

test('comic pages stay in source order and exclude non-comic assets', async () => {
  const base = 'https://s3.amazonaws.com/theoatmeal-img/comics/';
  const api = plugin('comic-oatmeal', () => '<div id="comic">' +
    [base + '1.png', 'https://example.org/banner.png', base + '1.png', base + '2.png']
      .map(src => '<img src="' + src + '">').join('') + '</div>');
  const {images} = await api.pages({chapterId:'story'});
  assert.deepEqual(images.map(i => i.url), [base + '1.png', base + '2.png']);
});

for (const [key, domain] of Object.entries({sspai:'tk.wavpub.com', typechat:'static.thetype.cloud', changelog:'op3.dev'})) {
  test(key + ' keeps complete ordered batches and filters unavailable tracks', async () => {
    const item = (i, host = domain, explicit = 'no') =>
      '<item><guid>g' + i + '</guid><title>Episode ' + i + '</title><itunes:explicit>' + explicit +
      '</itunes:explicit><enclosure type="audio/mpeg" url="https://' + host + '/test.mp3"/></item>';
    const source = Array.from({length:651}, (_, i) => item(i));
    const api = plugin('music-' + key, () => '<rss>' + source.join('') + item(0) +
      item(651, domain, 'yes') + item(652, 'example.org') + '</rss>');
    const lists = await api.playlists({page:1, limit:12});
    assert.equal(lists.hasMore, false);
    const tracks = [];
    for (const list of lists.items) {
      const result = await api.playlistDetail({id:list.id});
      assert.equal(result.tracks.length, list.trackCount);
      tracks.push(...result.tracks);
    }
    assert.deepEqual(tracks.map(t => t.id), source.map((_, i) => 'g' + i));
    assert.equal((await api.play({id:'g650'})).url, 'https://' + domain + '/test.mp3');
    await assert.rejects(api.play({id:'g651'}), {code:'E_NOT_FOUND'});
    await assert.rejects(api.play({id:'g652'}), {code:'E_NOT_FOUND'});
  });
}

test('reading feeds isolate identical article ids and reject entity declarations', async () => {
  const api = plugin('rss-product', () =>
    '<rss><item><guid>1</guid><title>标题</title><link>https://example.org/a</link></item></rss>');
  const ids = new Set();
  for (const {id:feedId} of api.feeds().feeds) {
    const [item] = (await api.articles({feedId})).items;
    assert.equal((await api.article({feedId,id:item.id})).title, '标题');
    ids.add(item.id);
  }
  assert.equal(ids.size, 3);
  const invalid = plugin('rss-product', () => '<!DOCTYPE rss><rss></rss>');
  await assert.rejects(invalid.articles({feedId:'aws'}), {code:'E_PARSE'});
});

test('tool recipes use required inputs and fixed query hosts', () => {
  for (const [key, domain, count] of [['moedict','www.moedict.tw',1], ['freetogame','www.freetogame.com',5]]) {
    const {tools} = plugin('tool-' + key).catalog();
    assert.equal(tools.length, count);
    for (const {recipe} of tools) {
      assert.equal(recipe.request.method, 'GET');
      assert.equal(new URL(recipe.request.url).origin, 'https://' + domain);
      assert.ok(recipe.inputs.every(i => i.required && recipe.request.url.includes('{' + i.id + '}')));
    }
  }
});

test('Zdic uses the tag body only and supports books with no chapter links', async () => {
  const api = plugin('novel-zdic', u => {
    if (u.pathname === '/') return '<a href="/jibu/">集部</a><a href="/tags/8/">【诗】</a><a href="/jibu/3/">选集</a>';
    if (u.pathname === '/tags/8/') return '<div class="gj-tag-widget"><div class="article-title"><a href="/jibu/3/">选集</a></div></div>' +
      '<div class="gj-trending"><div class="article-title"><a href="/shibu/99/">侧栏</a></div></div>';
    assert.equal(u.pathname, '/jibu/3/');
    return '<title>选集 - 集部</title><div class="article-body"><p>单篇正文</p></div>';
  });
  const tag = (await api.home()).categories.find(i => i.id === 'tags/8');
  assert.equal(tag.group, '集部');
  const {items} = await api.category({id:tag.id});
  assert.deepEqual(items.map(x => x.id), ['jibu/3']);
  const [chapter] = (await api.chapters(items[0])).chapters;
  const body = await api.content({bookId:items[0].id,chapterId:chapter.id});
  assert.equal(body.paragraphs[0].text, '单篇正文');
});

test('Knews keeps replays separate from upcoming broadcasts and uses HTTPS for older episodes', async () => {
  const api = plugin('video-knews', u => {
    if (u.pathname === '/huikan/') return 'program_list:[{id:"abcd123",title:"栏目",cover:""}]';
    if (u.hostname === 'live.kankanews.com' && u.pathname === '/') {
      return ['预告','回看'].map((label,i) => '<div class="new-item"><a href="/live/abcd' + i +
        '"><img alt="节目" src="https://p.statickksmg.com/a.jpg"></a><img alt="' + label + '"></div>').join('');
    }
    if (u.hostname === 'www.kankanews.com' && u.pathname === '/') return '<a href="/detail/abcd0"><img src="https://p.statickksmg.com/a.jpg" alt="新闻"></a>';
    assert.equal(u.pathname, '/live/abcd1');
    return '<title>节目_看看新闻</title><meta property="og:image" content="https://p.statickksmg.com/a.jpg">play_url:"http://mediaplay.kksmg.com/public.mp4"';
  });
  assert.ok((await api.home()).categories.some(c => c.id==='tv-abcd123'));
  const {items} = await api.category({id:'replay'});
  assert.deepEqual(items.map(i=>i.id), ['replay-abcd1']);
  const {id,cover} = items[0];
  assert.equal((await api.detail({id})).cover, cover);
  assert.equal((await api.play({id,episodeId:id})).streams[0].url, 'https://mediaplay.kksmg.com/public.mp4');
});

test('Oatmeal follows the archive cursor and accepts panels in the dedicated misc directory', async () => {
  const api = plugin('comic-oatmeal', u => {
    if (u.pathname === '/comics/kitty_convict2') return '<title>Comic</title><div id="comic">' +
      '<img src="https://s3.amazonaws.com/theoatmeal-img/misc/kitty_convict2/1.png">' +
      '<img src="https://s3.amazonaws.com/theoatmeal-img/misc/banner.png"></div>';
    assert.equal(u.search, '?page=2');
    return '<a href="/comics/kitty_convict2"><img src="https://s3.amazonaws.com/theoatmeal-img/thumbnails/story.png" alt="Comic"></a>' +
      '<a href="/comics_pg/page:3">Next</a>';
  });
  const r=await api.category({id:'archive',page:2});
  assert.ok(r.hasMore);
  assert.equal((await api.pages({chapterId:r.items[0].id})).images.length,1);
});

test('iPanda merges tracked room links with extra camera entries and keeps their covers', async () => {
  const api = plugin('live-ipanda', u => {
    const room = n => '<a href="https://live.ipanda.com/xmwl/'+n+'/index.shtml?ref=menu">' +
      '<img src="https://p1.img.cctvpic.com/'+n+'.jpg" alt="机位'+n+'"></a>';
    return u.hostname === 'www.ipanda.com' ? room('11') : room('11')+room('08');
  });
  const {items} = await api.home();
  assert.deepEqual(items.map(i=>i.id),['live:xmwl/11','live:xmwl/08']);
  assert.equal((await api.detail(items[0])).cover,'https://p1.img.cctvpic.com/11.jpg');
});

test('Xinhua separates written health reports and uses the matching video poster', async () => {
  const id = '20250101/' + 'a'.repeat(32);
  const story = '20250101/' + 'b'.repeat(32);
  const img = 'https://vodpub6.v.news.cn/image/poster.jpg';
  const catalog = '<div class="accordion1"><h3><a href="/video/' + story + '/c.html">图文</a></h3></div>' +
    '<div class="part3_list"><a href="/video/' + id + '/c.html">节目</a></div>';
  const video = '<title>节目-新华网</title><span class="pageVideo" poster="' + img +
    '" video_src="https://vodpub6.v.news.cn/clip.mp4"></span>';
  const api = plugin('video-xinhua', u => u.pathname.endsWith('index.htm') ? catalog : video);
  const {items} = await api.category({id: 'x3'});
  assert.deepEqual(items.map(v => v.id), [id]);
  assert.equal((await api.detail({id})).cover, img);
  const other = plugin('video-xinhua', () => video.replace(img, 'https://example.org/unrelated.jpg'));
  assert.ok(!(await other.detail({id})).cover);
});

test('Chinese Classic uses the canonical front page and follows both pager formats', async () => {
  const api = plugin('novel-chineseclassic', u => {
    assert.equal(u.pathname, '/');
    return '<h2><a href="/content/17">一</a></h2>' +
      (u.search ? '' : '<a href="/node?page=1">下一頁</a>');
  });
  assert.equal((await api.home()).hasMore, true);
  assert.equal((await api.category({id:'all',page:2})).hasMore, false);
});

test('Chinese Classic keeps named chapters and expands volumes without following external links', async () => {
  const pages = new Map([
    ['/content/37', '<h1>典籍</h1><div class="book-navigation"><ul>' +
      '<li class="last collapsed"><a href="/content/38">上卷</a></li></ul></div>'],
    ['/content/38', '<h1>上卷</h1><div class="book-navigation"><ul>' +
      '<li><a href="/book/chapter1">一</a></li><li><a href="/content/39">二</a></li>' +
      '<li><a href="/book/../private">忽略</a></li><li><a href="https://example.org/content/8">站外</a></li></ul></div>'],
    ['/book/chapter1', '<h1>一</h1><div class="field-name-body"><p>正文</p></div>'],
  ]);
  const api = plugin('novel-chineseclassic', u => {
    assert.ok(pages.has(u.pathname));
    return pages.get(u.pathname);
  });
  const {chapters} = await api.chapters({id:'37'});
  assert.deepEqual(chapters.map(c=>c.id), ['38','book/chapter1','39']);
  const result = await api.content({bookId:'37',chapterId:'book/chapter1'});
  assert.equal(result.paragraphs[0].text,'正文');
  await assert.rejects(api.detail({id:'book/../private'}), {code:'E_PARSE'});
  await assert.rejects(api.content({bookId:'37',chapterId:'book/other'}), {code:'E_NOT_FOUND'});
});

test('Chinese Classic skips repeated activity pages and retains the following entries', async () => {
  const cache = new Map();
  const api = plugin('novel-chineseclassic', u => {
    const p = Number(u.searchParams.get('page'));
    const link = p < 2 ? '/content/17' : '/book/chapter1';
    return '<td property="dc:title"><a href="' + link + '">章</a></td>' +
      (p < 2 ? '<a href="/tracker?page=' + (p+1) + '">下一頁</a>' : '');
  }, cache);
  const first = await api.category({id:'tracker',page:1});
  assert.equal(first.items[0].id,'17');
  const last = await api.category({id:'tracker',page:2});
  assert.equal(last.items[0].id,'book/chapter1');
  assert.equal(last.hasMore,false);
});

test('RTHK preserves program information without offering an unavailable replay', async () => {
  const id = 'dtt31/programme/example/episode/42';
  const api = plugin('video-rthk', () =>
    '<title>港台 | 本期</title>\n// file: "https://rthkvod2022.akamaized.net/disabled.m3u8"');
  const detail = await api.detail({id});
  assert.equal(detail.title, '本期');
  assert.match(detail.desc, /暂无公开重温/);
  assert.deepEqual(detail.lines, []);
  await assert.rejects(api.play({id,episodeId:id}), {code:'E_NOT_FOUND'});
});

test('RTHK retains separators in the episode title and uses the active player source', async () => {
  const id = 'dtt31/programme/example/episode/42';
  const api = plugin('video-rthk', () =>
    '<title>香港電台網站 : 電視|節目|主題 | 訪談 | 下集</title>\n' +
    '// file: "https://rthkvod2022.akamaized.net/old.m3u8"\n' +
    '{file: "https://rthkvod2022.akamaized.net/current.m3u8"}');
  const detail = await api.detail({id});
  assert.equal(detail.title, '主題 | 訪談 | 下集');
  assert.equal(detail.lines[0].episodes[0].name, detail.title);
  const played = await api.play({id,episodeId:id});
  assert.equal(played.streams[0].url,'https://rthkvod2022.akamaized.net/current.m3u8');
});

test('RTHK uses the episode name when the page title ends with a date', async () => {
  const api = plugin('video-rthk', () =>
    '<title>香港電台網站 : 電視|節目|01/01/2026</title><meta name="episodeName" content="節目">');
  const d = await api.detail({id:'dtt32/programme/example/episode/7'});
  assert.equal(d.title, '節目');
});

test('Syosetu pages past chapter 5000 and validates a chapter against its own page', async () => {
  const requested = [];
  const api = plugin('novel-syosetu', u => {
    requested.push(u.pathname+u.search);
    if (u.pathname === '/n1234ab/5001/') return '<div class="p-novel__body"><p>正文</p></div>';
    const page = Number(u.searchParams.get('p')||1);
    const id = (page-1)*100+1;
    return '<title>連載</title><a href="/n1234ab/' + id + '/" class="p-eplist__subtitle">本章</a>' +
      '<a href="/n1234ab/99/">其他链接</a>' +
      (page===1?'<a href="/n1234ab/?p=51">最後へ</a>':'');
  });
  assert.equal((await api.detail({id:'n1234ab'})).chapterCount,5001);
  assert.deepEqual(requested,['/n1234ab/','/n1234ab/?p=51']);
  const last = await api.chapters({id:'n1234ab',page:51});
  assert.equal(last.hasMore,false);
  assert.equal(last.chapters[0].id,'5001');
  const content = await api.content({bookId:'n1234ab',chapterId:'5001'});
  assert.equal(content.paragraphs[0].text,'正文');
  await assert.rejects(api.content({bookId:'n1234ab',chapterId:'5002'}),{code:'E_NOT_FOUND'});
  await assert.rejects(api.chapters({id:'n1234ab',page:0}),{code:'E_PARSE'});
  await assert.rejects(api.content({bookId:'n1234ab',chapterId:'../'}),{code:'E_PARSE'});
});

test('Girl Genius follows the older link past an empty comic slot and keeps the next page', async () => {
  const dates = ['20240214','20240211','20240209','20240207'];
  const api = plugin('comic-girlgenius', u => {
    const date = u.searchParams.get('date');
    if(!date)return '<option value="20240214">Archive</option>';
    const next = dates[dates.indexOf(date)+1];
    const older = next ? '<a href="comic.php?date='+next+'" title="The Previous Comic"></a>' : '';
    return older+(date==='20240211' ? '<IMG ALT="Comic"</div>' :
      '<img src="https://www.girlgeniusonline.com/ggmain/strips/ggmain'+date+'.jpg">');
  }, new Map());
  for(const [index,id] of ['20240214','20240209','20240207'].entries()){
    const page=await api.category({id:'serial',page:index+1});
    assert.equal(page.items[0].cover,'https://www.girlgeniusonline.com/ggmain/strips/ggmain'+id+'.jpg');
    assert.equal(page.items[0].id,id);
    assert.equal(page.hasMore,index<2);
  }
});

test('Xinhua skips poster-only posts without suppressing articles with video or missing summaries', async () => {
  const img = '<p><img src="/poster.jpg" /></p>';
  const rows = [img+'<p>&nbsp;</p>',img+'<video></video>',undefined].map((content,n)=>({
    content,title:'条目'+n,publishUrl:'/video/20250101/'+String(n).repeat(32)+'/c.html'
  }));
  const api=plugin('video-xinhua',()=>JSON.stringify(rows));
  const result=await api.category({id:'m5'});
  assert.deepEqual(result.items.map(v=>v.title),['条目1','条目2']);
});

test('Xinhua handles legacy player paths only on the official archive host', async () => {
  const id = 'www.xinhuanet.com:video/2018-01/01/c_1234567.htm';
  const path = 'AA/BB/'+'a'.repeat(40)+'.mp4';
  const make = file => plugin('video-xinhua', u => {
    if(u.hostname==='www.xinhuanet.com')
      return '<iframe src=" //vod.xinhuanet.com/v/vod_adv34.html?vid=123"></iframe>';
    assert.equal(u.href,'https://vod.xinhuanet.com/getPathByVid/123.js');
    return JSON.stringify(JSON.stringify({path:file}));
  });
  const play = api => api.play({id,episodeId:id});
  assert.equal((await play(make(path))).streams[0].url,'https://oldvod2.v.news.cn/'+path);
  await assert.rejects(play(make('../'+path)), {code:'E_NOT_FOUND'});
  await assert.rejects(play(make('https://example.org/'+path)), {code:'E_NOT_FOUND'});
});

test('RTHK handles malformed quotes in metadata and distinguishes unsupported streams', async () => {
  const api = plugin('video-rthk', () =>
    '<a href="/tv/dtt31/programme/example/episode/12"><img alt="Design "Ah!" Exhibition"><h2>Design "Ah!" Exhibition</h2></a>' +
    '<title>港台|節目|Design "Ah!" Exhibition</title>' +
    '<meta name="episodeName" content="Design "Ah!" Exhibition">' +
    '{file: "https://example.org/old.m3u8"}');
  const list=await api.category({id:'dtt31/programme/example',page:1});
  assert.equal(list.items[0].title,'Design "Ah!" Exhibition');
  const d=await api.detail({id:'dtt31/programme/example/episode/12'});
  assert.equal(d.title,'Design "Ah!" Exhibition');
  assert.match(d.desc,/不支持/);
  assert.deepEqual(d.lines,[]);
});

test('Girl Genius excludes a confirmed dead scene but preserves corrected dates', async () => {
  const api = plugin('comic-girlgenius', u => u.pathname.endsWith('books.php') ? '<html></html>' :
    '<option value="20091027">Ad Interrupt</option>' +
    '<option value="20250412">Get Outta Town, You</option>' +
    '<option value="20250411">Get Outta Town, You</option>' +
    '<option value="20250414">Next</option>');
  const {items}=await api.home();
  assert.deepEqual(items.map(r=>r.id),['20250414','20250411']);
});

test('Penny Arcade follows the annual archive in order and stops before the next year', async () => {
  const first='2025/12/29/one', last='2025/12/31/two';
  const image='https://assets.penny-arcade.com/comics/';
  const api=plugin('comic-pennyarcade', u => {
    if(u.pathname==='/archive')return '<a href="/comic/'+first+'">2025</a><a href="/comic/random">Random</a>';
    assert.ok(['/comic/'+first,'/comic/'+last].includes(u.pathname));
    const next=u.pathname==='/comic/'+first ? last : '2026/01/02/three';
    return '<title>Issue - Penny Arcade</title><div class="comic-area"><a>' +
      '<img src="'+image+'panel-1.jpg"><img src="'+image+'panel-2.jpg"></a></div>' +
      '<a href="/comic/'+next+'">Newer</a>';
  }, new Map());
  const home=await api.home();
  assert.deepEqual(home.categories.map(c=>c.id),['all','2025']);
  assert.deepEqual(home.items.map(i=>i.id),[first]);
  assert.equal(home.items[0].cover,image+'panel-1.jpg');
  const a=await api.category({id:'2025',page:1});
  assert.equal(a.items[0].id,first);
  assert.equal(a.hasMore,true);
  assert.equal(a.items[0].cover,image+'panel-1.jpg');
  const b=await api.category({id:'2025',page:2});
  assert.equal(b.items[0].id,last);
  assert.equal(b.hasMore,false);
  const {images}=await api.pages({chapterId:last});
  assert.deepEqual(images.map(i=>i.url),[image+'panel-1.jpg',image+'panel-2.jpg']);
});

test('Penny Arcade holds the rotating archive selection across page calls', async () => {
  let calls=0;
  const api=plugin('comic-pennyarcade', u => {
    assert.equal(u.pathname,'/archive');
    calls++;
    return [1,2,3,4,5].map(n=>'<a href="/comic/2025/01/0'+n+'/sample">'+
      '<img src="https://assets.penny-arcade.com/comics/'+n+'.jpg"></a>').join('');
  }, new Map());
  const first=await api.home();
  const next=await api.category({id:'all',page:2,seenIds:first.items.map(i=>i.id)});
  assert.equal(calls,1);
  assert.equal(next.items[0].id,'2025/01/01/sample');
  assert.equal(next.hasMore,false);
});

test('Kakuyomu keeps ranked works with blank titles and uses visible link text', async () => {
  const api=plugin('novel-kakuyomu', () =>
    '<li class="Rankings_item__1"><h3><a title=" " href="/works/123">　</a></h3></li>' +
    '<li class="Rankings_item__2"><h3><a title="　" href="/works/456">Visible</a></h3></li>');
  const {items}=await api.category({id:'all',page:1});
  assert.deepEqual(items.map(i=>[i.id,i.title]),[['123','未命名作品 · 123'],['456','Visible']]);
});
