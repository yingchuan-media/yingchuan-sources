import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
function load(name, body = '', extras = {}) {
  const {manifest, files} = JSON.parse(read((name.startsWith('music-') ? 'plugins/' : 'extensions/') + name + '.ycplugin'));
  const host = {
    error: (code, message) => Object.assign(new Error(message), {code}),
    http: {get: async url => {
      assert.ok(manifest.permissions.http.includes(new URL(url).hostname));
      return {status: 200, body};
    }},
    ...extras,
  };
  const plugin = new Function('host', files[manifest.entry].replace('export default', 'return'))(host);
  for (const key of manifest.capabilities) assert.equal(typeof plugin[key], 'function', key);
  return plugin;
}

test('OPML contains the directly importable subset of the reading feeds', async () => {
  const {feeds, groups} = await load('rss-reading').feeds();
  const opml = read('feeds/reading.opml');
  const urls = [...opml.matchAll(/xmlUrl="([^"]+)"/g)].map(m => m[1]);
  assert.deepEqual(feeds.filter(f => f.id !== 'v2ex').map(f => f.url), urls);
  assert.equal(new Set(feeds.map(f => f.id)).size, feeds.length);
  assert.ok(feeds.every(f => groups.some(g => g.id === f.groupId)));
});

test('all reading feeds preserve stable IDs, reject unsafe links, deduplicate and filter', async () => {
  const item = '<item><title><![CDATA[测试 & 测试]]></title><guid>x</guid><link>https://example.org/1</link><description><![CDATA[<p>正文</p>]]></description></item>';
  const doc = '<rss><channel>' + item.repeat(2) + item.replace('https://example.org/1','javascript:alert(1)').replace('>x<','>y<') + '</channel></rss>';
  const p = load('rss-reading', doc);
  for (const {id: feedId} of (await p.feeds()).feeds) {
    const a = await p.articles({feedId, page:1});
    assert.equal(a.items.length, 1);
    assert.equal(a.items[0].feedId, feedId);
    assert.equal(a.items[0].title, '测试 & 测试');
    assert.match((await p.article({feedId, id:a.items[0].id})).content, /正文/);
    assert.equal((await p.articles({feedId, query:'missing'})).items.length, 0);
    assert.equal((await p.articles({feedId, page:2})).items.length, 0);
    assert.equal(a.hasMore, false);
  }
  await assert.rejects(p.articles({feedId:'no'}), {code:'E_NOT_FOUND'});
  await assert.rejects(p.article({feedId:'sspai', id:'absent'}), {code:'E_NOT_FOUND'});
});

test('Atom alternate links and timestamps work without native RSS parser', async () => {
  const doc = '<feed><entry><id>tag:1</id><title>A &amp; B</title><link rel="self" href="https://example.org/self"/><link href="https://example.org/ok" rel="alternate"/><updated>2026-01-02T00:00:00Z</updated></entry></feed>';
  const r = await load('rss-reading', doc).articles({feedId:'v2ex'});
  assert.equal(r.items[0].link,'https://example.org/ok');
  assert.equal(r.items[0].title,'A & B');
  assert.equal(r.items[0].publishedAtMs,Date.UTC(2026,0,2));
  for (const text of ['<html>blocked</html>', '<!DOCTYPE feed><feed/>'])
    await assert.rejects(load('rss-reading',text).articles({feedId:'v2ex'}),{code:'E_PARSE'});
});

test('discovery catalog uses official pages, never track or stream URLs', async () => {
  const sample = {
    audius: JSON.stringify({data:[{id:'t1', title:'Test', permalink:'/writer/test',user:{name:'Writer'}}]}),
    radio: JSON.stringify([{stationuuid:'abcd-1234', name:'Test', language:'zh', tags:'news', lastcheckok:1, url:'https://invalid.example/song.mp3'}]),
    kuwo: 'musicList:[{musicrid:"MUSIC_23",artist:"Writer",rid:23,duration:222,name:"Test",online:c}]',
    street: '<a href="/writer/songs/23/">Test</a>',
    telegram: '<div class="tgme_widget_message" data-post="telegram/23"><div class="tgme_widget_message_text js-message_text">Test<br>News</div></div>',
    shortmax: '<a href="/zh-Hant/drama/sample-1234">Test</a>',
    solidot: '<div class="tgme_widget_message" data-post="solidot/23"><div class="tgme_widget_message_text js-message_text">Test</div></div>',
  };
  const catalog = (await load('rss-discovery').feeds()).feeds;
  assert.deepEqual(catalog.map(f => f.id).sort(),Object.keys(sample).sort());
  for (const {id:feedId} of catalog) {
    const p = load('rss-discovery',sample[feedId]);
    const {items} = await p.articles({feedId});
    assert.equal(items.length,1,feedId);
    assert.match(items[0].title,/Test/);
    assert.ok(items[0].content, feedId);
    assert.match(items[0].link,/^https:\/\//);
    assert.doesNotMatch(JSON.stringify(items),/\.mp3|invalid\.example/);
    assert.equal((await p.article({feedId,id:items[0].id})).link,items[0].link);
    assert.equal((await p.articles({feedId,query:'unmatched'})).items.length,0);
    await assert.rejects(load('rss-discovery','<html>oops</html>').articles({feedId}));
  }
});

test('daily news OPML matches the directly importable groups, excluding editor-formatted reviews', () => {
  const {groups, feeds} = load('rss-daily').feeds();
  const opml = read('feeds/daily.opml');
  const urls = [...opml.matchAll(/xmlUrl="([^"]+)"/g)].map(m => m[1]);
  assert.deepEqual(urls, groups.filter(g => g.id !== 'reviews')
    .flatMap(g => feeds.filter(f => f.groupId === g.id).map(f => f.url)));
  assert.equal(new Set(feeds.map(f => f.id)).size, feeds.length);
  assert.equal(new Set(feeds.map(f => f.url)).size, feeds.length);
  assert.ok(feeds.every(f => groups.some(g => g.id === f.groupId)));
  const existing = new Set(load('rss-reading').feeds().feeds.map(f => f.url));
  assert.ok(feeds.every(f => !existing.has(f.url)));
});

test('daily feeds isolate IDs, keep dates and covers, and open the selected story', async () => {
  const {feeds} = load('rss-daily').feeds();
  const ids = new Set();
  for (const {id:feedId, groupId, url} of feeds) {
    const reviews = groupId === 'reviews';
    const host = reviews ? feedId + '.douban.com' : new URL(url).hostname;
    const cover = reviews ? 'https://img3.doubanio.com/view/subject/s.jpg' :
      feedId === 'un' ? 'https://global.unitednations.entermediadb.net/assets/cover.jpg' : '';
    const extra = reviews ? '<dc:creator>Writer</dc:creator><content:encoded><![CDATA[<img src="' + cover +
      '"/><a>Writer</a>评论: A &#38; B<br/>评价: 推荐]]></content:encoded>' :
      '<enclosure type="image/jpeg" url="' + (cover || 'https://invalid.example/banner.jpg') + '"/>';
    const row = '<item><guid>one</guid><title>阅读 &amp; 生活</title><link>https://' + host +
      '/post?a=1&amp;b=2</link><description>摘要&amp;nbsp;内容</description>' + extra +
      '<pubDate>Fri, 02 Jan 2026 08:00:00 +0800</pubDate></item>';
    const xml = '<rss><channel>' + row.repeat(2) +
      row.replace('>one<','>wrong<').replace(host + '/', host + '.invalid/') + '</channel></rss>';
    const api = load('rss-daily', xml);
    const {items, hasMore} = await api.articles({feedId});
    assert.equal(items.length, 1);
    assert.equal(hasMore, false);
    const [a] = items;
    ids.add(a.id);
    assert.equal(a.feedId, feedId);
    assert.equal(a.title, '阅读 & 生活');
    assert.equal(a.link, 'https://' + host + '/post?a=1&b=2');
    assert.equal(a.cover, cover);
    assert.equal(a.publishedAtMs, Date.UTC(2026,0,2));
    assert.equal(a.content, reviews ? 'Writer 评论: A & B 评价: 推荐' : '摘要 内容');
    assert.deepEqual(await api.article({feedId, id:a.id}), a);
    assert.deepEqual((await api.articles({feedId, query:reviews ? 'WRITER' : '摘要'})).items, [a]);
    assert.deepEqual((await api.articles({feedId, query:'unmatched'})).items, []);
  }
  assert.equal(ids.size, feeds.length);
});

test('daily reviews never show truncated editor data or use an unrelated image host', async () => {
  const api = load('rss-daily', '<rss><channel><item><title>书评</title><link>https://book.douban.com/review/1/</link>' +
    '<description><![CDATA[评论: 书名\n{&#34;blocks&#34;:[...]]></description><pubDate>Fri, 02 Jan 2026 00:00:00 GMT</pubDate></item>' +
    '<item><title>另一篇</title><link>https://book.douban.com/review/2/</link>' +
    '<content:encoded><![CDATA[<img src="https://img2.doubanio.com.invalid/view/a.jpg"/>文字]]></content:encoded></item></channel></rss>');
  const {items} = await api.articles({feedId:'book'});
  assert.equal(items[0].publishedAtMs, Date.UTC(2026,0,2));
  assert.deepEqual(items.map(a => a.summary), ['评论: 书名','文字']);
  assert.ok(items.every(a => !a.cover));
});

test('daily feeds paginate without losing link-only stories and surface failed requests', async () => {
  const feedId = 'cns-world';
  const rows = Array.from({length:501}, (_, i) => '<item><title>标题</title><link>https://www.chinanews.com.cn/post/' + i + '</link></item>');
  const api = load('rss-daily', '<rss><channel>' + rows.join('') + '</channel></rss>');
  const first = await api.articles({feedId});
  const last = await api.articles({feedId,page:2});
  assert.ok(first.hasMore && !last.hasMore);
  assert.equal(new Set([...first.items, ...last.items].map(a => a.id)).size, rows.length);
  await assert.rejects(api.article({feedId,id:'gone'}), {code:'E_NOT_FOUND'});
  await assert.rejects(api.articles({feedId:'missing'}), {code:'E_NOT_FOUND'});
  await assert.rejects(api.articles({feedId,filter:'starred'}), {code:'E_UNSUPPORTED'});
  for (const xml of ['<html>blocked</html>', '<!DOCTYPE rss><rss><channel/></rss>', '<rss><channel></channel></rss>'])
    await assert.rejects(load('rss-daily', xml).articles({feedId}), {code:'E_PARSE'});
  for (const status of [403,429,500]) {
    const failing = load('rss-daily', '', {http:{get:async () => ({status})}});
    await assert.rejects(failing.articles({feedId}), {code:status === 429 ? 'E_RATE_LIMIT' : 'E_HTTP'});
  }
});

for (const [name, ids] of Object.entries({
  query:['city','exchange','isbn','weather','book-title','book-author'],
  steam:['popular','search','giveaways'],
  epic:['schedule'],
  github:['latest','recent'],
  tvmaze:['search','next'],
  wikipedia:['search'],
  devsearch:['stackoverflow','hn'],
  appstore:['software'],
  calendar:['today','nextHoliday','nextWorkday','year'],
  weather:['forecast','air'],
  bangumi:['week','subject'],
})) test(name + ' recipes require all dynamic fields and use declared HTTPS hosts', async () => {
  const {tools, categories} = await load('tool-' + name).catalog();
  assert.deepEqual(tools.map(t=>t.id).sort(),ids.sort());
  const bundle = JSON.parse(read('extensions/tool-' + name + '.ycplugin'));
  const hasData = c => c.data || c.components?.some(hasData);
  for (const tool of tools) {
    assert.ok(categories.some(c => c.id === tool.category));
    assert.equal(tool.mode, 'recipe');
    const {request, inputs, output} = tool.recipe;
    assert.equal(request.method,'GET');
    assert.equal(new URL(request.url).protocol,'https:');
    assert.ok(bundle.manifest.permissions.http.includes(new URL(request.url).hostname));
    assert.deepEqual([...request.url.matchAll(/\{(\w+)\}/g)].map(m=>m[1]).sort(),inputs.map(i=>i.id).sort());
    assert.ok(inputs.every(i=>i.required));
    assert.ok(output.components.some(hasData));
    assert.equal(output.empty.component, 'empty');
  }
});

function recipes(name) {
  return Object.fromEntries(load('tool-' + name).catalog().tools.map(t => [t.id, t.recipe.output.components]));
}

test('calendar distinguishes a makeup workday from a holiday', () => {
  const {today, year} = recipes('calendar');
  assert.deepEqual(today.filter(c => c.path === '$.type.type').map(c => [c.equals, c.text]),
    [[0,'工作日'],[1,'周末休息'],[2,'节假日'],[3,'调休补班']]);
  const days = year.find(c => c.path === '$.days');
  assert.deepEqual(days.components.filter(c => c.path === '$.isOffDay').map(c => [c.equals,c.text]), [[true,'放假'],[false,'补班']]);
});

test('Bangumi keeps all weekdays and separates listed episodes from recorded chapters', () => {
  const {week, subject} = recipes('bangumi');
  const group = week.find(c => c.path === '$');
  assert.ok(group.components.some(c => c.path === '$.weekday.cn'));
  assert.ok(group.components.find(c => c.path === '$.items').components.some(c => c.path === '$.id'));
  assert.ok(subject.some(c => c.path === '$.images' && c.bind.src === '$.medium'));
  assert.equal(subject.find(c => c.path === '$.eps').title, '条目集数');
  assert.equal(subject.find(c => c.path === '$.total_episodes').title, '已收录章节数');
});

test('forecast binds the daily dates, sunrise and air quality data', () => {
  const {forecast, air} = recipes('weather');
  const daily = forecast.find(c => c.path === '$.weather');
  assert.equal(daily.bind.title, '$.date');
  assert.ok(daily.components.some(c => c.path === '$.astronomy[0].sunrise'));
  assert.ok(air.some(c => c.path === '$.current.pm2_5'));
});

test('Story FM accepts HTTPS podcast enclosures only, keeps stable IDs and resolves the selected episode', async () => {
  const item = (guid, name, domain) => '<item><guid isPermaLink="false">' + guid + '</guid><title><![CDATA[' + name + ']]></title><itunes:duration>62</itunes:duration><enclosure type="audio/mpeg" url="https://' + domain + '/episode.mp3"/></item>';
  const doc = '<rss><channel>' + item('episode-1','One','tk.wavpub.com').repeat(2) + item('episode-2','Two','untrusted.example') + '</channel></rss>';
  const p=load('music-storyfm',doc);
  const result=await p.search({keyword:'one',page:1});
  assert.equal(result.items.length,1);
  assert.equal(result.items[0].id,'episode-1');
  assert.equal((await p.search({keyword:'Two'})).items.length,0);
  assert.equal((await p.play({id:'episode-1'})).url,'https://tk.wavpub.com/episode.mp3');
  await assert.rejects(p.play({id:'episode-2'}));
  const {items} = await p.playlists({});
  assert.equal((await p.playlistDetail({id:items[0].id})).tracks[0].id,'episode-1');
  assert.equal((await p.charts({})).items[0].tracks.length,1);
});

test('reading retries one transient network failure and never retries denial',async()=>{
  let count=0;
  const p=load('rss-reading','',{http:{get:async()=>{
    count++;
    if (count===1) throw Object.assign(new Error('timeout'),{code:'E_TIMEOUT'});
    return {status:200,body:'<rss><item><title>Sample</title><link>https://example.org/</link></item></rss>'};
  }}});
  assert.equal((await p.articles({feedId:'v2ex'})).items.length,1);
  let denied=0;
  const q=load('rss-reading','',{http:{get:async()=>{denied++; return {status:403};}}});
  await assert.rejects(q.articles({feedId:'v2ex'}),{code:'E_HTTP'});
  assert.equal(denied,1);
});
