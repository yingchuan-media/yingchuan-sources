import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';

// Exercise the packaged exports. The only host request gets a synthetic feed.
function podcast(name) {
  const path = new URL('../plugins/music-' + name + '.ycplugin', import.meta.url);
  const {manifest, files} = JSON.parse(readFileSync(path, 'utf8'));
  const {http, media} = manifest.permissions;
  const audio = media[0];
  const image = media.includes('i.typlog.com') ? 'i.typlog.com' : media[1] || audio;
  const episode = (id, extra = '', url = 'https://' + audio + '/' + id) =>
    '<item><guid isPermaLink="false">' + id + '</guid><title>Episode ' + id + '</title>' +
    extra + '<enclosure type="audio/mpeg" url="' + url + '"/></item>';
  function feed(items, header = '') {
    const body = '<rss xmlns:itunes="http://www.itunes.com/dtds/podcast-1.0.dtd"><channel>' +
      header + items.join('') + '</channel></rss>';
    const host = {
      error: (code, message) => Object.assign(new Error(message), {code}),
      http: {get: async url => {
        assert.equal(new URL(url).origin, 'https://' + http[0]);
        return {status: 200, body};
      }},
    };
    return Function('host', files[manifest.entry].replace('export default', 'return'))(host);
  }
  return {feed, episode, audio, image, media};
}

for (const name of ['changelog', 'jjld', 'noledge', 'pixelperfect', 'pythonhunter',
  'shengdongjixi', 'sspai', 'storyfm', 'sv101', 'typechat', 'watchoutside']) {
  const {feed, episode, audio, image, media} = podcast(name);

  test(name + ' uses seconds through 10000 and milliseconds above the yc1 cutoff', async () => {
    const cases = [
      ['0', 0], ['59', 59], ['1:02', 62], [' 01:02:03 ', 3723],
      ['9999', 9999], ['10000', 10000], ['02:46:40', 10000],
      ['10001', 10001000], ['166:41', 10001000], ['02:46:41', 10001000],
      ['03:09:36', 11376000], ['\n<![CDATA[ 03:09:36 ]]>\t', 11376000],
      ['24:00:00', 86400000], ['', 0], ['unknown', 0],
    ];
    const api = feed(cases.map(([value], i) =>
      episode('t' + i, '<itunes:duration>' + value + '</itunes:duration>')));
    const search = (await api.search({})).items;
    const chart = (await api.charts({})).items[0].tracks;
    const tracks = (await api.playlistDetail({id:'t0'})).tracks;
    for (const rows of [search, chart, tracks]) {
      assert.deepEqual(rows.map(t => t.duration), cases.map(([, expected]) => expected));
    }
  });

  test(name + ' round-trips literal GUIDs including batch prefixes before interpreting legacy lists', async () => {
    for (const id of ['batch:50:older', 'batch:999:older', 'batch:52:batch:50:older',
      'batch:050:older', 'batch:', 'new', '__proto__', 'constructor', '节目:第1集?x=1&amp;y=2']) {
      const api = feed([episode(id), episode('later')]);
      const group = (await api.playlists({})).items[0];
      const guid = id.replace('&amp;', '&');
      assert.equal(group.id, guid);
      assert.deepEqual((await api.playlistDetail(group)).tracks.map(t => t.id), [guid, 'later']);
      assert.deepEqual((await api.search({keyword:guid})).items.map(t => t.id), [guid]);
    }
    const api = feed([episode('batch:50:older'), episode('later'), episode('older')]);
    assert.deepEqual((await api.playlistDetail({id:'batch:50:older'})).tracks.map(t => t.id),
      ['batch:50:older', 'later', 'older']);
  });

  test(name + ' keeps generated batch IDs distinct from real GUIDs, including repeated collisions', async () => {
    const ids = ['older', 'batch:52:older', 'batch:052:older', 'batch:0052:older',
      ...Array.from({length:48}, (_, i) => 'item-' + i)];
    const api = feed(ids.map(id => episode(id)));
    const group = (await api.playlists({limit:1})).items[0];
    assert.ok(!ids.includes(group.id));
    assert.equal(group.trackCount, 52);
    assert.deepEqual((await api.playlistDetail(group)).tracks.map(t => t.id), ids);
    assert.deepEqual((await api.playlistDetail({id:ids[1]})).tracks.map(t => t.id), ids.slice(1,51));
  });

  test(name + ' preserves all 613 episode IDs in search, new batches and legacy 50-item lists', async () => {
    const ids = Array.from({length:613}, (_, i) => 'E' + (i + 1));
    const items = ids.map(id => episode(id));
    items.splice(50, 0, items[49], episode('hidden', '<itunes:explicit>yes</itunes:explicit>'));
    const api = feed(items);
    const groups = await api.playlists({limit:12});
    assert.equal(groups.hasMore, false);
    assert.equal(groups.items.length, 12);
    assert.equal(groups.items[0].id, 'batch:52:E1');
    const actual = [], searched = [];
    for (const group of groups.items) {
      const {tracks} = await api.playlistDetail({id:group.id});
      assert.equal(tracks.length, group.trackCount);
      actual.push(...tracks.map(t => t.id));
    }
    for (let page = 1; page <= 16; ++page) {
      const result = await api.search({keyword:'episode', limit:40, page});
      assert.equal(result.hasMore, page < 16);
      searched.push(...result.items.map(t => t.id));
    }
    assert.deepEqual(actual, ids);
    assert.deepEqual(searched, ids);
    for (const id of ['E51', 'batch:50:E51']) {
      assert.deepEqual((await api.playlistDetail({id})).tracks.map(t => t.id), ids.slice(50,100));
    }
    assert.equal((await api.playlistDetail({id:'batch:500:E1'})).tracks.length, 500);
    for (const id of ['batch:49:E1', 'batch:501:E1', 'batch:52:missing']) {
      await assert.rejects(api.playlistDetail({id}));
    }
  });

  test(name + ' filters explicit XML text before listing or resolving an episode', async () => {
    const flags = ['true', '<![CDATA[true]]>', ' <![CDATA[ YeS ]]>\n', '<![CDATA[1]]>',
      'Tr<!-- comment -->ue', 'tr&#x75;e', 'explicit'];
    const api = feed([
      episode('clean', '<itunes:explicit><![CDATA[false]]></itunes:explicit>'),
      episode('ordinary'),
      ...flags.map((value, i) => episode('flag-' + i, '<itunes:explicit>' + value + '</itunes:explicit>')),
      episode('attrs', '<itunes:explicit xml:lang="en"> TrUe </itunes:explicit>'),
      episode('both', '<itunes:explicit>no</itunes:explicit><itunes:explicit>YES</itunes:explicit>'),
    ]);
    const expected = ['clean', 'ordinary'];
    assert.deepEqual((await api.search({})).items.map(t => t.id), expected);
    assert.deepEqual((await api.charts({})).items[0].tracks.map(t => t.id), expected);
    assert.deepEqual((await api.playlistDetail({id:'clean'})).tracks.map(t => t.id), expected);
    assert.equal((await api.playlists({})).items[0].trackCount, 2);
    await assert.rejects(api.play({id:'flag-1'}), {code:'E_NOT_FOUND'});
    await assert.rejects(api.playlistDetail({id:'attrs'}), {code:'E_NOT_FOUND'});
  });

  test(name + ' reads quoted attributes, title metadata and XML query separators', async () => {
    const base = 'https://' + audio + '/';
    const api = feed([
      episode('plain'),
      episode('single').replaceAll('"', "'"),
      episode('space').replaceAll('=', ' = '),
      episode('lang').replace('<title>', '<title xml:lang="en">'),
      '<item><guid>mixed</guid><title xml:lang="zh"><![CDATA[Episode 合成]]></title>' +
        '<itunes:duration>01:02:03</itunes:duration>' +
        '<enclosure length="15" type = \'audio/mpeg\'\nurl = "' + base + 'a?x=1&amp;y=2"/></item>',
      episode('video').replace('audio/mpeg', 'video/mp4'),
      episode('wrong-key').replace(' url=', ' data-url='),
      episode('wrong-type').replace(' type=', ' data-type='),
    ]);
    const tracks = (await api.search({keyword:'episode'})).items;
    assert.deepEqual(tracks.map(t => t.id), ['plain', 'single', 'space', 'lang', 'mixed']);
    assert.equal(tracks[4].title, 'Episode 合成');
    assert.equal(tracks[4].duration, 3723);
    assert.equal((await api.play({id:'mixed'})).url, base + 'a?x=1&y=2');
  });

  test(name + ' ignores example markup inside descriptions and comments', async () => {
    const sample = '<itunes:explicit>yes</itunes:explicit><itunes:image href="https://' +
      image + '/example"/><enclosure type="audio/mpeg" url="https://' + audio + '/example"/>';
    const api = feed([
      episode('description', '<description><![CDATA[' + sample + ']]></description>'),
      episode('comment', '<!--' + sample + '-->'),
      episode('ordinary'),
    ]);
    const tracks = (await api.search({})).items;
    assert.deepEqual(tracks.map(t => t.id), ['description', 'comment', 'ordinary']);
    assert.ok(tracks.every(t => t.cover === undefined));
    assert.equal((await api.play({id:'description'})).url, 'https://' + audio + '/description');
  });

  test(name + ' accepts only its original HTTPS enclosure hosts', async () => {
    const chrt = name === 'pythonhunter' || name === 'watchoutside';
    assert.equal(media.includes('chrt.fm'), chrt);
    const api = feed([
      episode('clean'), episode('alternate', '', 'https://chrt.fm/example'),
      episode('suffix', '', 'https://' + audio + '.invalid/test'),
      episode('userinfo', '', 'https://' + audio + '@example.invalid/test'),
      episode('http', '', 'http://' + audio + '/test'),
      episode('external', '', 'https://example.invalid/test'),
    ]);
    if (chrt) assert.equal((await api.play({id:'alternate'})).url, 'https://chrt.fm/example');
    else await assert.rejects(api.play({id:'alternate'}), {code:'E_NOT_FOUND'});
    assert.deepEqual((await api.search({})).items.map(t => t.id), chrt ? ['clean','alternate'] : ['clean']);
  });

  test(name + ' propagates authorized artwork across tracks, charts and both playlist batches', async () => {
    const art = i => 'https://' + image + '/' + i + '?x=1&y=2';
    const api = feed(Array.from({length:51}, (_, i) =>
      episode(String(i), "<itunes:image href = '" + art(i).replace('&', '&amp;') + "'/>")));
    const groups = (await api.playlists({})).items;
    const chart = (await api.charts({})).items[0];
    assert.deepEqual(groups.map(g => g.cover), [art(0), art(50)]);
    assert.equal(chart.cover, art(0));
    const tracks = (await api.search({limit:51})).items;
    assert.deepEqual(tracks.map(t => t.cover), tracks.map((_, i) => art(i)));
    assert.deepEqual(chart.tracks, tracks.slice(0, 30));
    assert.deepEqual((await api.playlistDetail(groups[1])).tracks, tracks.slice(50));
    assert.ok(tracks.every(t => !('url' in t)));
  });

  test(name + ' omits unauthorized covers and keeps the existing Typlog show fallback separate', async () => {
    const tag = url => '<itunes:image href="' + url + '"/>';
    const forbidden = ['https://' + image + '.invalid/art', 'http://' + image + '/art',
      'https://' + image + '@example.invalid/art', 'https://assets.fireside.fm/art'];
    const additional = ['https://images.pexels.com/art', 'https://images.unsplash.com/art'];
    if (name === 'pythonhunter') {
      const api = feed(additional.map((url, i) => episode(String(i), tag(url))));
      assert.deepEqual((await api.search({})).items.map(t => t.cover), additional);
    } else {
      forbidden.push(...additional);
    }
    const noArt = feed(forbidden.map((url, i) => episode(String(i), tag(url))), tag(forbidden[3]));
    const rows = (await noArt.search({})).items;
    assert.equal(rows.length, forbidden.length);
    assert.ok(rows.every(t => t.cover === undefined));
    if (audio === 'r.typlog.com') {
      const show = 'https://' + image + '/show';
      const single = 'https://' + image + '/single';
      const api = feed([episode('one', tag(single)), episode('two')], tag(show));
      assert.deepEqual((await api.search({})).items.map(t => t.cover), [single, show]);
    }
  });
}
