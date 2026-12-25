import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

function plugin(key, respond = () => assert.fail('unexpected HTTP request')) {
  const folder = /^(rss|tool)-/.test(key) ? 'extensions' : 'plugins';
  const file = new URL('../' + folder + '/' + key + '.ycplugin', import.meta.url);
  const {manifest, files} = JSON.parse(readFileSync(file, 'utf8'));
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
  for (const [key, domain, count] of [['moedict','www.moedict.tw',1], ['freetogame','www.freetogame.com',2]]) {
    const {tools} = plugin('tool-' + key).catalog();
    assert.equal(tools.length, count);
    for (const {recipe} of tools) {
      assert.equal(recipe.request.method, 'GET');
      assert.equal(new URL(recipe.request.url).origin, 'https://' + domain);
      assert.ok(recipe.inputs.every(i => i.required && recipe.request.url.includes('{' + i.id + '}')));
    }
  }
});
