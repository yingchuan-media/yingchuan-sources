import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';

// Exercise the actual yc1 exports. Only the fixed feed may be requested.
const podcasts = ['changelog', 'jjld', 'noledge', 'pixelperfect', 'pythonhunter',
  'shengdongjixi', 'sspai', 'storyfm', 'sv101', 'typechat', 'watchoutside'];

function fixture(name) {
  const path = new URL('../plugins/music-' + name + '.ycplugin', import.meta.url);
  const {manifest, files} = JSON.parse(readFileSync(path, 'utf8'));
  const {http, media} = manifest.permissions;
  const base = 'https://' + media[0] + '/';
  const enclosure = (file, type = 'audio/mpeg') =>
    '<enclosure type="' + type + '" url="' + base + file + '"/>';
  const episode = (id, body = enclosure(id)) =>
    '<item><guid>' + id + '</guid><title>Episode ' + id + '</title>' + body + '</item>';
  let xml, requests = 0;
  const host = {
    error: (code, message) => Object.assign(new Error(message), {code}),
    http: {get: async url => {
      ++requests;
      assert.equal(new URL(url).origin, 'https://' + http[0]);
      return {status: 200, body: xml};
    }},
  };
  const api = Function('host', files[manifest.entry].replace('export default', 'return'))(host);
  const feed = (...items) => { xml = '<rss><channel>' + items.join('') + '</channel></rss>'; };
  return {api, base, enclosure, episode, feed, requests: () => requests};
}

for (const name of podcasts) {
  test(name + ' marks only the selected current RSS enclosure at playback', async () => {
    const {api, base, episode, feed, requests} = fixture(name);
    const id = 'batch:50:actual-guid';
    feed(episode('first'), episode(id));
    const search = await api.search({keyword: id});
    const group = (await api.playlists({})).items[0];
    for (const view of [search, group, await api.charts({}), await api.playlistDetail(group)]) {
      assert.doesNotMatch(JSON.stringify(view), /"podcastEnclosure"|"entitlement"|"url"/);
    }
    const stale = search.items[0];
    feed(episode('first'), episode(id, '<enclosure type = \'audio/ogg\' url = "' +
      base + 'opaque?x=1&amp;y=2"></enclosure>'));
    const count = requests();
    assert.deepEqual(await api.play({...stale, url:base + 'caller', podcastEnclosure:false}),
      {url:base + 'opaque?x=1&y=2', entitlement:'full', podcastEnclosure:true});
    assert.equal(requests(), count + 1);
    feed(episode('first'), episode(id, '<link>' + base + 'opaque.mp3</link>'));
    await assert.rejects(api.play({...stale, url:base + 'caller', podcastEnclosure:true}),
      {code:'E_NOT_FOUND'});
  });

  test(name + ' never infers attachment provenance from links, metadata or other tracks', async () => {
    const {api, base, episode, enclosure, feed} = fixture(name);
    const audio = enclosure('fake.mp3');
    const bad = [
      '<link>' + base + 'fake.mp3</link>',
      '<media:content type="audio/mpeg" url="' + base + 'fake.mp3"/>',
      '<description><![CDATA[' + audio + ']]></description>',
      '<description>' + audio + '</description>', '<!--' + audio + '-->',
      '<link rel="enclosure" href="' + base + 'fake.mp3"/>',
      '<enclosure url="' + base + 'fake.mp3"/>',
      enclosure('fake.mp3','text/html'), enclosure('fake.mp3','video/mp4'),
      audio.replace(base, 'https://outside.invalid/'), audio.replace('https:', 'http:'),
      '<itunes:explicit>yes</itunes:explicit>' + audio,
    ];
    feed(episode('ok'), ...bad.map((body, i) => episode('bad' + i, body)));
    for (const [i] of bad.entries()) {
      await assert.rejects(api.play({id:'bad' + i, url:base + 'fake.mp3', podcastEnclosure:true}),
        {code:'E_NOT_FOUND'});
    }
    await assert.rejects(api.play({id:base + 'ok'}), {code:'E_NOT_FOUND'});
  });

  test(name + ' separates feed restrictions and embedded item examples from public episodes', async () => {
    const {api, episode, feed} = fixture(name);
    feed(episode('ok'), '<description>' + episode('example') + '</description>');
    assert.deepEqual(Object.keys(await api.play({id:'example'})), ['url']);
    feed('<podcast:medium>music</podcast:medium>', episode('ok'));
    assert.deepEqual(Object.keys(await api.play({id:'ok'})), ['url']);
    feed('<access>subscriber</access>', episode('ok'));
    assert.deepEqual(Object.keys(await api.play({id:'ok'})), ['url']);
    feed(episode('ok'));
    const result = await api.play({id:'ok'});
    assert.equal(result.podcastEnclosure, true);
    assert.equal(result.entitlement, 'full');
  });

  test(name + ' leaves playback unmarked for restricted, sample and song metadata', async () => {
    const {api, base, episode, enclosure, feed} = fixture(name);
    const flags = [
      '<entitlement>preview</entitlement>', '<isFull>false</isFull>',
      '<podcast:access>paid</podcast:access>', '<paid>true</paid>', '<podcast:access>members-only</podcast:access>',
      '<isFree>false</isFree>', '<vipOnly/>', '<media:price>5</media:price>',
      '<subscriptionRequired>true</subscriptionRequired>', '<sample>yes</sample>',
      '<isMemberOnly>1</isMemberOnly>', '<preview><![CDATA[yes]]></preview>',
      '<itunes:episodeType>trailer</itunes:episodeType>', '<type>song</type>',
      '<media:restriction relationship="allow">members</media:restriction>',
    ];
    const same = enclosure('shared');
    feed(episode('public', '<paid>false</paid>' + same).replace('Episode public','Sample rate basics'),
      ...flags.map((flag,i) => episode('r'+i, same + flag)),
      episode('trial',same.replace('/>', ' trial="true"/>')),
      episode('partial',same.replace('/>', ' entitlement="trial"/>')),
      episode('sample',same).replace('Episode sample','【试听】访谈'),
      episode('suffix',same).replace('Episode suffix','访谈（试听版）'),
      episode('badge',same).replace('Episode badge','【付费】访谈'),
      episode('vip',same).replace('Episode vip','会员专享｜访谈'),
      episode('teaser',same).replace('Episode teaser','[Preview] Interview'),
      episode('paid',same).replace('<item>', '<item access="paid">'));
    for (const id of [...flags.map((_,i) => 'r'+i),'trial','partial','sample','suffix','badge','vip','teaser','paid']) {
      assert.deepEqual(await api.play({id, entitlement:'full', podcastEnclosure:true}), {url:base + 'shared'});
    }
    assert.deepEqual(await api.play({id:'public'}), {url:base + 'shared',entitlement:'full',podcastEnclosure:true});
  });
}
