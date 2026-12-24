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

test('read-only tool recipes require all dynamic fields and use declared HTTPS hosts', async () => {
  const {tools} = await load('tool-query').catalog();
  assert.deepEqual(tools.map(t=>t.id).sort(),['city','exchange','isbn','weather']);
  const bundle = JSON.parse(read('extensions/tool-query.ycplugin'));
  for (const tool of tools) {
    const {request, inputs, output} = tool.recipe;
    assert.equal(request.method,'GET');
    assert.equal(new URL(request.url).protocol,'https:');
    assert.ok(bundle.manifest.permissions.http.includes(new URL(request.url).hostname));
    assert.deepEqual([...request.url.matchAll(/\{(\w+)\}/g)].map(m=>m[1]).sort(),inputs.map(i=>i.id).sort());
    assert.ok(inputs.every(i=>i.required));
    assert.ok(output.components.some(c=>c.data));
  }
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
