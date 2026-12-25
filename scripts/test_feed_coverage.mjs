import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';

function bundle(name, body) {
  const folder = name.startsWith('music-') ? 'plugins' : 'extensions';
  const path = new URL('../' + folder + '/' + name + '.ycplugin', import.meta.url);
  const {manifest, files} = JSON.parse(readFileSync(path, 'utf8'));
  const host = {
    error: (code, message) => Object.assign(new Error(message), {code}),
    http: {get: async url => {
      assert.ok(body && manifest.permissions.http.includes(new URL(url).hostname));
      return {status:200, body};
    }},
  };
  const api = Function('host', files[manifest.entry].replace('export default', 'return'))(host);
  const {http, media = []} = manifest.permissions;
  return {api, allowed:new Set([...http, ...media])};
}

for (const [name, audio, images] of [
  ['sspai','tk.wavpub.com',['media-one.wavpub.com','i.typlog.com']],
  ['typechat','static.thetype.cloud',['www.thetype.com','static.thetype.cloud']],
  ['changelog','op3.dev',['cdn.changelog.com']],
]) {
  test(name + ' carries episode artwork through search, charts and playlists', async () => {
    const covers = images.map(domain => 'https://' + domain + '/art.png?i=1&v=2');
    const urls = [...covers, covers[0], 'https://' + images[0] + '.invalid/cover.jpg'];
    const xml = urls.map((url, i) => '<item><guid>ep' + i + '</guid><title>Episode ' + i +
      '</title><itunes:image href="' + url.replace('&','&amp;') + '"/>' +
      '<enclosure type="audio/mpeg" url="https://' + audio + '/audio.mp3"/></item>').join('');
    const {api, allowed} = bundle('music-' + name, '<rss>' + xml + '</rss>');
    for (const domain of images) assert.ok(allowed.has(domain));
    const list = (await api.playlists({})).items[0];
    const chart = (await api.charts({})).items[0];
    assert.equal(list.cover, covers[0]);
    assert.equal(chart.cover, covers[0]);
    for (const rows of [(await api.search({keyword:'episode'})).items,
      (await api.playlistDetail({id:list.id})).tracks, chart.tracks]) {
      assert.deepEqual(rows.map(r => r.cover), [...covers, covers[0], undefined]);
      assert.ok(rows.every(r => !r.url));
    }
  });
}

test('RSS preserves articles across both the local 50-row default and the plugin page boundary', async () => {
  const doc = Array.from({length:101}, (_, i) => '<item><guid>' + i + '</guid><title>Item</title>' +
    '<link>https://www.huxiu.com/' + i + '</link><thumbnail>https://img.huxiucdn.com/' + i + '.png</thumbnail>' +
    '<author>Writer</author><category><![CDATA[Tag ' + i + ']]></category></item>').join('');
  const {api, allowed} = bundle('rss-product', '<rss>' + doc + '</rss>');
  assert.ok(allowed.has('img.huxiucdn.com'));
  const feedId = 'huxiu';
  let page = 1;
  const rows = [];
  while (page <= 101) {
    const result = await api.articles({feedId,page:page++});
    rows.push(...result.items);
    if (!result.hasMore) break;
  }
  assert.deepEqual(rows.map(r => r.id), Array.from({length:101}, (_, i) => 'huxiu:' + i));
  for (const [i, row] of rows.entries()) {
    assert.equal(row.cover, 'https://img.huxiucdn.com/' + i + '.png');
    assert.equal(row.author, 'Writer');
    assert.deepEqual(row.tags, ['Tag ' + i]);
    assert.deepEqual(await api.article({feedId,id:row.id}), row);
  }
  assert.deepEqual((await api.articles({feedId,query:'tag 100'})).items, [rows[100]]);
});

test('RSS excludes body illustrations and unapproved thumbnail hosts', async () => {
  const {api} = bundle('rss-product', '<rss><item><title>Body</title><link>https://example.com/post</link>' +
    '<description><![CDATA[<img src="https://example.com/banner.jpg"/>Text]]></description>' +
    '<thumbnail>https://img.huxiucdn.com.invalid/wrong.png</thumbnail></item></rss>');
  for (const {id:feedId} of api.feeds().feeds) {
    const [item] = (await api.articles({feedId})).items;
    assert.equal(item.content, 'Text');
    assert.ok(!item.cover);
  }
});

test('Moedict nests all definitions and examples under the corresponding reading', () => {
  const [word] = bundle('tool-moedict').api.catalog().tools;
  const readings = word.recipe.output.components.find(c => c.path === '$.heteronyms');
  const defs = readings.components.find(c => c.path === '$.definitions');
  for (const path of ['$.def','$.example','$.quote']) assert.ok(defs.components.some(c => c.path === path));
});
