import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

function plugin(key, respond = () => assert.fail('unexpected HTTP request')) {
  const folder = /^(rss|tool)-/.test(key) ? 'extensions' : 'plugins';
  const path = new URL('../' + folder + '/' + key + '.ycplugin', import.meta.url);
  const {manifest, files} = JSON.parse(readFileSync(path, 'utf8'));
  const host = {
    error: (code, message) => Object.assign(new Error(message), {code}),
    codec: {base64Decode: text => Buffer.from(text, 'base64').toString('utf8')},
    http: {
      async get(url, options) {
        const u = new URL(url);
        assert.equal(u.protocol, 'https:');
        assert.ok(manifest.permissions.http.includes(u.hostname));
        return {status: 200, body: respond(u, options)};
      }
    }
  };
  return Function('host', files[manifest.entry].replace('export default', 'return'))(host);
}

for (const key of ['gzjjjc', 'gdjct']) {
  test(key + ' joins cross-page shows, orders posts and preserves multi-video articles', async () => {
    const domain = key === 'gzjjjc' ? 'www.gzjjjc.gov.cn' : 'www.gdjct.gd.gov.cn';
    const entry = (id, title) =>
      '<a href="http://' + domain + '/content/post_' + id + '.html" title="' + title + '">link</a>';
    const player = id => 'var playerOpt = {"url":"https://gdvideo.southcn.com/' + id +
      '-ld.mp4","cover":"https://' + domain + '/video/' + id + '.png","sd":"https://gdvideo.southcn.com/' + id + '-sd.mp4"}';
    const api = plugin('shortdrama-' + key, u => {
      if (u.pathname.endsWith('post_1.html')) return player(1);
      if (u.pathname.endsWith('post_2.html')) return player(2);
      if (u.pathname.endsWith('post_3.html')) return player(3) + player(4);
      if (u.pathname.endsWith('/index_2.html')) return entry(1,'微短剧《测试》第一集') + entry(3,'微短剧《长篇》');
      return '<a href="/index_2.html">2</a>' + entry(2,'微短剧《测试》第2集') + entry(5,'预告 微短剧《未上线》');
    });
    const home = await api.home();
    assert.deepEqual(home.items.map(v => v.id), ['1','3']);
    assert.equal(home.items[0].cover, 'https://' + domain + '/video/1.png');
    assert.deepEqual((await api.detail({id:'1'})).lines[0].episodes.map(e => e.id), ['1-0','2-0']);
    assert.equal((await api.detail({id:'3'})).lines[0].episodes.length, 2);
    assert.equal((await api.play({id:'3',episodeId:'3-1'})).streams[0].url, 'https://gdvideo.southcn.com/4-sd.mp4');
    await assert.rejects(api.play({id:'1',episodeId:'3-0'}));
    await assert.rejects(api.category({page:0}));
  });
}

test('ICAC limits each season to its own hosted episodes', async () => {
  const api = plugin('video-icac', u => {
    const year = u.pathname.split('/').at(-2);
    return '<div data-vid="external"></div><div data-vid="www.icac.org.hk/icac/drama/video/d' +
      year + '_01.mp4"><img src="../thumb/d' + year + '_01.jpg"><div class="header">第一集</div></div>';
  });
  assert.deepEqual((await api.home()).items.map(i => i.id), ['2022','2019']);
  assert.match((await api.play({id:'2022',episodeId:'d2022_01'})).streams[0].url, /d2022_01\.mp4$/);
  await assert.rejects(api.play({id:'2019',episodeId:'d2022_01'}));
});

test('Weathernews keeps distinct regions and rejects foreign hosts', async () => {
  const api = plugin('video-weathernews', () =>
    '<a href="https://mwsgvs.weathernews.jp/jpmobile/update/kinki.mp4">近畿</a>' +
    '<a href="https://example.org/jpmobile/update/other.mp4">Other</a>');
  assert.deepEqual((await api.home()).items.map(i => i.id), ['kinki']);
  await assert.rejects(api.play({id:'kinki',episodeId:'other'}));
});

test('tagesschau24 exposes a live badge, cover and official HLS', async () => {
  const api = plugin('live-tagesschau', () =>
    '<meta property="og:image" content="https://images.tagesschau.de/sample.jpg">' +
    '{"contentUrl":"https://tagesschau.akamaized.net/live/sample.m3u8"}');
  const item = (await api.home()).items[0];
  assert.deepEqual(item.badges, ['直播']);
  assert.equal((await api.detail(item)).mode, 'live');
  assert.equal((await api.play({...item,episodeId:item.id})).streams[0].format, 'hls');
});

test('Gushiji preserves punctuation in covers and limits reading to the chosen book', async () => {
  const api = plugin('novel-gushiji', u => {
    if (u.pathname === '/guwen') return '<a href="/guwen/b7/">书</a>';
    if (u.pathname === '/guwen/b7/') return '<title>书全文</title><img src="//img.gushiji.org/bookPic/a(b).jpg"><a href="/guwen/9">序</a>';
    return '<div class="m-article-cn"><p>正文</p></div>推荐';
  });
  const item = (await api.home()).items[0];
  assert.equal(item.cover,'https://img.gushiji.org/bookPic/a(b).jpg');
  assert.equal((await api.content({bookId:'b7',chapterId:'9'})).paragraphs[0].text, '正文');
  await assert.rejects(api.content({bookId:'b7',chapterId:'8'}));
});

test('Grimm keeps the translated list and native title order, excluding navigation', async () => {
  const root = 'https://www.grimmstories.com/zh/grimm_tonghua/';
  const item = key => '<a href="' + root + key + '"><span class="posNR">1</span><h3>' + key + '</h3></a>';
  const api = plugin('novel-grimm', u => {
    if (u.pathname.endsWith('/titles')) return item('a') + '<ul class="list_link">' + item('b') + item('missing') + item('a') + '</ul>';
    if (u.pathname.endsWith('/index')) return u.search === '?page=1' ? item('a') + '<a href="' + root + 'index?page=2">2</a>' : item('b');
    return '<div itemprop="text"><div class="s">第一段</div><div class="s">第二段</div></div>其他';
  });
  assert.deepEqual((await api.category({id:'titles'})).items.map(i => i.id), ['b','a']);
  assert.deepEqual((await api.content({bookId:'a',chapterId:'a'})).paragraphs.map(p => p.text), ['第一段','第二段']);
});

for (const name of ['pythonhunter','pixelperfect','noledge','watchoutside']) {
  test(name + ' exposes all ordinary episodes across playlists with per-episode covers', async () => {
    const rows = Array.from({length:52}, (_,i) =>
      '<item><guid>' + i + '</guid><title>Test ' + i + '</title><itunes:explicit>' + (i ? 'no':'yes') +
      '</itunes:explicit><itunes:image href="https://i.typlog.com/' + i + '.jpg"/>' +
      '<enclosure type="audio/mpeg" url="https://r.typlog.com/' + i + '"/></item>');
    const api = plugin('music-' + name, () => '<rss>' + rows.join('') + '</rss>');
    const groups = (await api.playlists({limit:12})).items;
    assert.deepEqual(groups.map(g => g.trackCount), [50,1]);
    const {tracks} = await api.playlistDetail(groups[1]);
    assert.equal(tracks[0].id,'51');
    assert.equal(tracks[0].cover,'https://i.typlog.com/51.jpg');
    await assert.rejects(api.play({id:'0'}));
  });
}

for (const name of ['techcn','techworld']) {
  test(name + ' checks every feed, including Atom and feeds over 100 items', async () => {
    const api = plugin('rss-' + name, () =>
      '<feed>' + Array.from({length:150}, (_,i) => '<entry><title>Article ' + i +
      '</title><link rel="alternate" href="https://example.org/' + i + '"/><content>Text</content>' +
      '<image>https://s3.ifanr.com/' + i + '.jpg</image></entry>').join('') + '</feed>');
    const {feeds} = api.feeds();
    assert.equal(feeds.length,5);
    for (const {id:feedId} of feeds) {
      const {items,hasMore} = await api.articles({feedId,page:1});
      assert.equal(hasMore,false);
      assert.equal(items.length,150);
      assert.equal(items[0].cover,feedId === 'matrix' ? 'https://s3.ifanr.com/0.jpg' : '');
      assert.equal((await api.article({feedId,id:items[149].id})).link,'https://example.org/149');
    }
  });
}

for (const [key, ids] of Object.entries({
  hko:['forecast','current','local','alerts'], usgs:['hour','day'],
  freedictionary:['word'], pokeapi:['directory','species','stats']
})) {
  test(key + ' declares the tested public lookup paths and result cards', () => {
    const {tools} = plugin('tool-' + key).catalog();
    assert.deepEqual(tools.map(t => t.id),ids);
    for (const {recipe} of tools) {
      assert.equal(recipe.request.method,'GET');
      assert.match(recipe.request.url,/^https:\/\//);
      assert.ok(recipe.output.components.length);
    }
  });
}

test('Existential Comics keeps topic membership, subtitles and ordered distinct panels', async () => {
  const link = '<a href = "https://existentialcomics.com/comic/7">Example</a>';
  const api = plugin('comic-existential', u => {
    if (u.pathname === '/archive/byDate') return link;
    if (u.pathname === '/archive/byCategory') return '<h3>Topic:</h3><ul>' + link + '</ul>';
    const img = i => '<img src="//static.existentialcomics.com/comics/A&amp;B' + i + '.jpg">';
    return '<title>Example - Existential Comics</title>' + img(1) + img(2) + img(1);
  });
  assert.deepEqual((await api.home()).categories.map(c => c.id), ['all','topic']);
  const item = (await api.category({id:'topic'})).items[0];
  assert.equal(item.cover, 'https://static.existentialcomics.com/comics/A&B1.jpg');
  const rows = await api.pages({mangaId:'7',chapterId:'7'});
  assert.deepEqual(rows.images.map(i => i.url), [item.cover,'https://static.existentialcomics.com/comics/A&B2.jpg']);
  await assert.rejects(api.pages({mangaId:'8',chapterId:'7'}));
});

test('Aozora decodes CP932 chapter bytes and keeps base text without duplicate ruby readings', async () => {
  const api = plugin('novel-aozora', u => {
    if (u.pathname.endsWith('card1.html')) return '<title>図書カード：試験</title><a href="./files/1_2.html">test</a>';
    assert.equal(u.pathname, '/cards/000148/files/1_2.html');
    return 'PGRpdiBjbGFzcz0ibWFpbl90ZXh0Ij6T+pZ7jOqCzI6OjLE8YnIvPpSSgqI8cnVieT48cmI+lEw8L3JiPjxydD6Cy4KxPC9ydD48L3J1Ynk+gsWCt4FCPC9kaXY+';
  });
  const result = await api.content({bookId:'1',chapterId:'1_2.html'});
  assert.deepEqual(result.paragraphs.map(p => p.text), ['日本語の試験','白い猫です。']);
  await assert.rejects(api.content({bookId:'1',chapterId:'../bad'}));
});

test('PHD Comics skips interactive entries, duplicate layouts and banners outside the strip', async () => {
  const api = plugin('comic-phdcomics', u => {
    if (u.pathname.endsWith('archive_list.php')) return [1,1718,2].map(i =>
      '<tr><td><a href=http://www.phdcomics.com/comics/archive.php?comicid=' + i + '>Date</a></td><td>Episode ' + i + '</td></tr>').join('');
    const image = name => '<img src=http://www.phdcomics.com/comics/archive/phd' + name + '.gif>';
    return '<title>PHD Comics: Story</title><!-- Actual comic REGULAR SCREEN--!>' +
      image('01') + image('02') + image('01') + '<!--Actual Comic !-->' + image('advert');
  });
  assert.deepEqual((await api.home()).items.map(i => i.id), ['2','1']);
  const {images} = await api.pages({mangaId:'2',chapterId:'2'});
  assert.deepEqual(images.map(i => i.url), ['https://phdcomics.com/comics/archive/phd01.gif','https://phdcomics.com/comics/archive/phd02.gif']);
  await assert.rejects(api.pages({mangaId:'1',chapterId:'2'}));
});

test('Aozora keeps the last line when the native reader caps paragraphs at 5000', async () => {
  const lines = Array.from({length:5001}, (_,i) => 'line' + i);
  const api = plugin('novel-aozora', u => {
    if (u.pathname.endsWith('card1.html')) return '<title>Example</title><a href="./files/1_2.html">test</a>';
    return Buffer.from('<div class="main_text">' + lines.join('<br>') + '</div>').toString('base64');
  });
  const result = await api.content({bookId:'1',chapterId:'1_2.html'});
  assert.ok(result.paragraphs.length <= 5000);
  assert.deepEqual(result.paragraphs.flatMap(p => p.text.split('\n')), lines);
});

test('Jianpian retains curated rows after the visible strip and separates short IDs and weekly ranks', async () => {
  const api = plugin('video-jianpian', u => {
    const path = '/upload/video/2026/test.jpg';
    const card = {id: 21, title: '同名', path};
    if (u.pathname.endsWith('/homeCategory')) return {code: 1, data: [{id: 88, name: '首页'}, {id: 67, name: '短剧'}]};
    if (u.pathname.endsWith('/weekRank/options')) return {code: 1, data: [
      {category_id: 1, name: '电影周榜'}, {category_id: 67, name: '短剧周榜'}
    ]};
    if (u.pathname.endsWith('/dyTag/list')) return {code: 1, data: [
      {id: 10, dataList: [card]}, {id: 11, is_short: 1, dataList: [{...card, cover_image: '/r2_test' + path}]}
    ]};
    if (u.pathname.endsWith('/hand_data')) return {code: 1, data: {10: [{...card, id: 20}, card]}};
    if (u.pathname.endsWith('/slideList')) return {code: 1, data: [
      {type: 1, jump_id: 22, title: '轮播', thumbnail: path}, {type: 2, jump_id: 23, title: '专题'}
    ]};
    if (u.pathname.endsWith('/weekRank/list')) return JSON.stringify({code: 1, data: [card]});
    assert.equal(u.pathname, '/api/v2/search/videoV2');
    assert.equal(u.searchParams.get('key'), '片名 & #');
    assert.equal(u.searchParams.get('page'), '2');
    return {code: 1, data: [card, {...card, top_category: {id: 67}}, {...card, id: 22}], total: 23};
  });
  const home = await api.home();
  assert.deepEqual(home.categories.map(x => x.id), ['channel:88','channel:67','week:1','week:67']);
  assert.deepEqual(home.items.map(x => x.id), ['v:20', 's:21', 'v:21', 'v:22']);
  assert.equal(home.items[1].cover, 'https://img.cqkgy.com/r2_test/upload/video/2026/test.jpg');
  assert.deepEqual(home.items[1].coverHeaders, {Referer: 'https://h5.jianpianips1.com/'});
  assert.equal((await api.category({id: 'week:67'})).items[0].id, 's:21');
  assert.deepEqual((await api.category({id: 'week:67', page: 2})).items, []);
  const found = await api.search({keyword: '片名 & #', page: 2});
  assert.deepEqual(found.items.map(x => x.id), ['v:21', 's:21', 'v:22']);
  assert.equal(found.hasMore, false);
  await assert.rejects(api.category({id: 'week:1&other=2'}));
  await assert.rejects(api.category({id: 'channel:88', page: 0}));
});

test('Jianpian uses the selected library, typed filters and independent short drama paging', async () => {
  const api = plugin('video-jianpian', u => {
    if (u.pathname.endsWith('/homeCategory')) return {code: 1, data: [{id: 67, name: '短剧'}, {id: 50, name: '纪录片'}]};
    const key = u.searchParams.get('fcate_pid');
    if (u.pathname.endsWith('/filterOptions')) {
      assert.equal(key, '67');
      return {code: 1, data: [
        {key: 'category_id', data: [{id: '', name: '全部'}, {id: '70', name: '言情'}, {id: '81', name: ''}]},
        {key: 'sort', data: [{id: 'update', name: '最新'}]}
      ]};
    }
    assert.equal(u.pathname, key === '67' ? '/api/crumb/shortList' : '/api/crumb/list');
    if (key === '67') {
      assert.equal(u.searchParams.get('category_id'), '70');
      assert.equal(u.searchParams.get('sort'), 'update');
    } else {
      assert.equal(key, '50');
      assert.equal(u.searchParams.get('year'), '162');
      assert.equal(u.searchParams.get('area'), '2');
    }
    const page = Number(u.searchParams.get('page'));
    return {code: 1, data: page > 2 ? [] : [{id: page, title: '条目'}]};
  });
  const {rows} = await api.filterPanel({genre: 'lib:67'});
  assert.deepEqual(rows.map(r => r.type), ['genre', 'category_id', 'sort']);
  assert.deepEqual(rows[1].items, [{id: 'category_id:70', name: '言情'}]);
  const query = {id: '__filter', filters: ['sort:update', 'lib:67', 'category_id:70']};
  for (const page of [1, 2, 3]) {
    const res = await api.category({...query, page});
    assert.equal(res.hasMore, page < 3);
    if (page < 3) assert.equal(res.items[0].id, 's:' + page);
  }
  const docs = await api.category({id: '__filter', filters: ['year:162', 'lib:50', 'area:2']});
  assert.equal(docs.items[0].id, 'v:1');
  await assert.rejects(api.category({id: '__filter', filters: ['lib:67', 'sort:hot&page=3']}), {code: 'E_PARSE'});
});

test('Jianpian opens channel sections, pinned collection links and presets without following arbitrary URLs', async () => {
  const cards = [{id: 12, title: '纪实'}];
  const api = plugin('video-jianpian', u => {
    if (u.pathname.endsWith('/homeCategory')) return {code: 1, data: [{id: 50, name: '纪录片'}]};
    if (u.pathname.endsWith('/dyTag/list')) return {code: 1, data: [{sub_template: 1, id: 80, name: '社会纪实'}]};
    if (u.pathname.endsWith('/customTags/list')) return {code: 1, data: [
      {title: '精选', jump_address: '/videos/special-detail?id=4'},
      {title: '推荐', jump_address: '/videos/category?fcate_pid=50&category_id=64&sort=hot'},
      {title: '忽略', jump_address: 'https://example.org/'}
    ]};
    if (u.pathname.endsWith('/slideList')) return {code: 1, data: [{type: 2, title: '精选', jump_id: 4}]};
    if (u.pathname.endsWith('/tpl2_data')) {
      assert.equal(u.searchParams.get('id'), '80');
      assert.equal(u.searchParams.get('page'), '2');
    } else if (u.pathname.endsWith('/special/detail')) {
      assert.equal(u.searchParams.get('id'), '4');
      return {code: 1, data: {video: cards}};
    } else {
      assert.equal(u.pathname, '/api/crumb/list');
      assert.equal(u.searchParams.get('fcate_pid'), '50');
      assert.equal(u.searchParams.get('category_id'), '64');
      assert.equal(u.searchParams.get('sort'), 'hot');
    }
    return {code: 1, data: cards};
  });
  const genre = 'channel:50';
  const {rows} = await api.filterPanel({genre});
  assert.deepEqual(rows[1].items.map(item => item.name), ['社会纪实', '精选', '推荐']);
  for (const section of rows[1].items) {
    const page = section.name === '社会纪实' ? 2 : 1;
    const z = await api.category({id: '__filter', filters: [section.id, genre], page});
    assert.equal(z.items[0].id, 'v:12');
    assert.equal(z.hasMore, section.name !== '精选');
  }
});

test('Jianpian keeps distinct media with the same episode ID addressable after reordering', async () => {
  const a = {id: 4, source_name: '第1集', url: 'https://vod1.maowushi.com/a/index.m3u8'};
  const b = {...a, url: 'https://vod1.maowushi.com/b/index.m3u8'};
  const source_list = [a, b, b];
  const api = plugin('video-jianpian', () => ({code: 1, data: {
    id: 3, title: '连续剧', source_list_source: [{name: '高清', source_list}]
  }}));
  const id = 'v:3';
  const {episodes} = (await api.detail({id})).lines[0];
  assert.equal(new Set(episodes.map(e => e.id)).size, 2);
  assert.equal(episodes.length, 2);
  source_list.reverse();
  assert.equal((await api.play({id, episodeId: episodes[1].id})).streams[0].url, b.url);
});

test('Jianpian rechecks permissions on play and retains IDs across reordered and renumbered rows', async () => {
  let locked = false, serial = 1;
  const url = 'https://mv.gzlcl.com/api/v2/vip/normal/24/index.m3u8';
  const api = plugin('video-jianpian', u => {
    assert.equal(u.pathname, '/api/video/detailv2');
    assert.equal(u.searchParams.get('id'), '42');
    const ep = {id: serial++, source_name: '正片', url};
    const source_list = [ep, {...ep, id: 99, vip_source: '1'}, {...ep, id: 100, url: 'https://mv.gzlcl.com.example.org/index.m3u8'}];
    const lines = [{name: '极速蓝光', source_list}, {name: '高速蓝光', source_list}, {name: '其他', vip_source: 1, source_list}];
    return {code: 1, data: {title: '电影', id: 42, need_gold_vip: locked, source_list_source: lines}};
  });
  const id = 'v:42';
  const detail = await api.detail({id});
  assert.deepEqual(detail.lines, [{name: '极速蓝光', episodes: [{id: '极速蓝光:24', name: '正片'}]}]);
  const args = {id, line: '极速蓝光', episodeId: detail.lines[0].episodes[0].id};
  assert.equal((await api.play(args)).streams[0].url, url);
  await assert.rejects(api.play({...args, line: '其他'}));
  locked = true;
  assert.deepEqual((await api.detail({id})).lines, []);
  await assert.rejects(api.play(args), {code: 'E_NOT_FOUND'});
  await assert.rejects(api.detail({id: 's:42?vid=1'}));
});

test('Jianpian uses the short drama playlist and rejects untrusted media and cover URLs', async () => {
  const api = plugin('video-jianpian', u => {
    assert.equal(u.pathname, '/api/detail');
    assert.equal(u.searchParams.get('vid'), '42');
    const url = 'https://short.tjtjw.com/42/1.mp4';
    return {code: 1, data: {id: 42, title: '短剧', cover_image: '//untrusted.invalid/test.png', playlist: [
      {id: 111, title: '第1集', url}, {id: 222, title: '第2集', url, locked: true},
      {id: 333, url: 'https://short.tjtjw.com@untrusted.invalid/2.mp4'}
    ]}};
  });
  const d = await api.detail({id: 's:42'});
  assert.equal(d.cover, undefined);
  assert.deepEqual(d.lines[0].episodes.map(e => e.name), ['第1集']);
  const stream = (await api.play({id: 's:42', episodeId: d.lines[0].episodes[0].id})).streams[0];
  assert.equal(stream.format, 'mp4');
});

test('Jianpian stops empty searches and respects the upstream search total', async () => {
  const api = plugin('video-jianpian', u => {
    const page = Number(u.searchParams.get('page'));
    if (page > 2) return {code: 1, data: null, total: 0};
    return {code: 1, data: Array.from({length: 20}, (_, i) => ({id: 20 * page + i, title: '片名'})), total: 40};
  });
  for (const page of [1, 2, 3]) assert.equal((await api.search({keyword: '片名', page})).hasMore, page === 1);
  assert.deepEqual((await api.search({keyword: ' '})).items, []);
});

test('Jianpian decodes large series in chunks and honors flags after the line array', async () => {
  const name = '第1集 "原声" [上], {下} \\ 正片';
  const url = 'https://bfikuncdn.com/1/index.m3u8';
  const source_list = [{id: 1, source_name: name, url}];
  const lines = [
    {name: '高清', source_list},
    {name: '备用', source_list: [{id: 2, source_name: '番外', url: 'https://bfikuncdn.com/2/index.m3u8'}]},
    {name: 'VIP', source_list}
  ];
  // Force a multibyte character across the first nominal block boundary.
  const description = ('甲乙丙abcd').repeat(320000);
  let restricted = false;
  const api = plugin('video-jianpian', (u, options) => {
    assert.equal(options.responseType, 'base64');
    const data = {id: 12, title: '剧集', description, source_list_source: lines, is_pay: restricted};
    return Buffer.from(JSON.stringify({code: 1, data})).toString('base64');
  });
  const id = 'v:12';
  const d = await api.detail({id});
  assert.equal(d.desc === description, true);
  assert.deepEqual(d.lines.map(x => x.name), ['高清', '备用']);
  assert.equal(d.lines[0].episodes[0].name, name);
  restricted = true;
  await assert.rejects(api.play({id, episodeId: d.lines[0].episodes[0].id}), {code: 'E_NOT_FOUND'});
});

test('Jianpian offers the verified HTTPS short drama hosts only', async () => {
  const hosts = ['node1.spzyz.vip', 'node4.spzyz.vip', 'node5.spzyz.vip', 'node2.spzyz.vip', 'node1.spzyz.vip.invalid'];
  const playlist = hosts.map((h, i) => ({id: i + 1, title: '第' + (i + 1) + '集', url: 'https://' + h + '/1.mp4'}));
  playlist[0].url = 'https://node1.spzyz.vip/download/短剧(第1集).mp4';
  playlist[1].url = 'https://node4.spzyz.vip/download/%E7%AC%AC.mp4';
  const api = plugin('video-jianpian', () => ({code: 1, data: {id: 1, title: '短剧', playlist}}));
  const d = await api.detail({id: 's:1'});
  assert.deepEqual(d.lines[0].episodes.map(e => e.name), ['第1集', '第2集', '第3集']);
  for (const [i, e] of d.lines[0].episodes.entries()) {
    const res = await api.play({id: 's:1', episodeId: e.id});
    assert.equal(res.streams[0].url, new URL(playlist[i].url).href);
  }
});
