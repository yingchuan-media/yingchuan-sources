import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

function plugin(key, respond = () => assert.fail('unexpected HTTP request')) {
  const folder = /^(rss|tool)-/.test(key) ? 'extensions' : 'plugins';
  const path = new URL('../' + folder + '/' + key + '.ycplugin', import.meta.url);
  const {manifest, files} = JSON.parse(readFileSync(path, 'utf8'));
  const host = {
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
