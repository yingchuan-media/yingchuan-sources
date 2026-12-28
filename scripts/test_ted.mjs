import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';

const {manifest, files} = JSON.parse(readFileSync(new URL('../plugins/video-ted.ycplugin', import.meta.url)));
const root = 'https://www.ted.com';
const cover = 'https://pe.tedcdn.com/images/ted/sample.jpg';
const stream = 'https://hls.ted.com/project_masters/123/manifest.m3u8?intro_master_id=7';
const id = 'example_speaker_an_idea';

function plugin(respond, storage) {
  const host = {
    error: (code, message) => Object.assign(new Error(message), {code}),
    storage,
    codec: {
      base64Decode: data => new TextDecoder('utf-8', {fatal: true}).decode(Buffer.from(data, 'base64')),
      convert: (s, from, to) => Buffer.from(s, from).toString(to),
    },
    http: {async get(url, options) {
      assert.equal(new URL(url).origin, root);
      const body = respond(url, options);
      if (url.endsWith('.gz')) {
        assert.equal(url, root + '/sitemaps/videos.xml.gz');
        assert.equal(options.responseType, 'base64');
        return {status: 200, body: Buffer.from(body).toString('base64')};
      }
      return {status: 200, body};
    }}
  };
  return new Function('host', files[manifest.entry].replace('export default', 'return'))(host);
}

function row(i, title = 'A &amp; B ' + i) {
  return '<url><loc>' + root + '/talks/speaker_' + i + '</loc><video:video>' +
    '<video:title>' + title + '</video:title><video:thumbnail_loc>' + cover + '</video:thumbnail_loc>' +
    '<video:publication_date>' + (i < 24 ? '2025' : '2026') + '-01-01</video:publication_date>' +
    '</video:video></url>';
}

test('TED sorts and deduplicates the full video sitemap across year and search pages', async () => {
  assert.equal(manifest.integrity.files[manifest.entry], 'sha256-' +
    createHash('sha256').update(files[manifest.entry]).digest('base64'));
  const xml = '<urlset>' + Array.from({length: 48}, (_, i) => row(i)).join('') + row(12) + '</urlset>';
  const api = plugin(() => xml);
  const home = await api.home();
  assert.deepEqual(home.categories.map(c => c.id), ['all', '2026', '2025']);
  assert.equal(home.items[0].title, 'A & B 24');
  assert.equal(home.items[0].cover, cover);
  assert.equal(home.hasMore, true);
  const last = await api.category({id: 'all', page: 2});
  assert.equal(last.hasMore, false);
  assert.equal(new Set([...home.items, ...last.items].map(i => i.id)).size, 48);
  assert.deepEqual((await api.category({id: '2025'})).items, last.items);
  assert.deepEqual((await api.search({keyword: 'a & b', page: 2})).items, last.items);
  assert.equal((await api.search({keyword: 'Speaker 47'})).items[0].id, 'speaker_47');
  assert.equal((await api.search({keyword: '   '})).hasMore, false);
});

test('TED caches a complete lossless catalog across fresh runtimes', async () => {
  assert.equal(manifest.permissions.storage, true);
  const uuid = 'a2acb611-cd0a-4c7b-bb58-6ad9c9ade000';
  const covers = [
    'https://talkstar-photos.s3.amazonaws.com/uploads/' + uuid + '/a.jpg',
    'https://talkstar-assets.s3.amazonaws.com/production/talks/talk_3/' + uuid + '/b.jpg',
    'https://pe.tedcdn.com/images/ted/' + 'a7'.repeat(20) + '_1280x720.jpg',
    'https://pi.tedcdn.com/r/example.jpg',
  ];
  const xml = '<urlset>' + Array.from({length: 32}, (_, i) =>
    row(i, i === 1 ? '标题 A | B' : 'Idea ' + i)
      .replace('speaker_' + i, i === 1 ? 'unrelated_slug' : 'speaker_idea_' + i)
      .replace(cover, covers[i % covers.length])).join('') + '</urlset>';
  let saved, downloads = 0;
  const open = () => plugin(() => { downloads++; return xml; }, {
    get: k => saved && JSON.parse(saved)[k],
    set: (k, v) => { saved = JSON.stringify({[k]: v}); },
  });
  const home = await open().home();
  const tail = await open().category({id: 'all', page: 2});
  const fresh = await plugin(() => xml).category({id: 'all', page: 2});
  assert.deepEqual(tail, fresh);
  assert.deepEqual(await open().home(), home);
  assert.deepEqual((await open().search({keyword: 'unrelated slug'})).items, [home.items[9]]);
  assert.equal(downloads, 1);
});

test('TED only uses stale data on transient failures and budgets both network routes', async () => {
  let saved;
  const storage = {get: () => saved, set: (_, value) => { saved = value; }};
  const xml = '<urlset>' + row(7) + '</urlset>';
  const home = await plugin(() => xml, storage).home();
  saved.time -= 2 * 3600000;
  const routes = [];
  const timeout = (_, options) => {
    routes.push(options);
    throw Object.assign(new Error('timeout'), {code:'E_TIMEOUT'});
  };
  assert.deepEqual(await plugin(timeout, storage).home(), home);
  assert.deepEqual(routes.map(r => r.direct), [true, false]);
  assert.ok(routes.reduce((sum, r) => sum + r.timeout, 0) <= 20000);
  await assert.rejects(plugin(() => 'invalid', storage).home(), {code:'E_PARSE'});
  saved.time -= 24 * 3600000;
  await assert.rejects(plugin(timeout, storage).home(), {code:'E_TIMEOUT'});
  assert.equal((await plugin(() => '<urlset>' + row(9) + '</urlset>', storage).home()).items[0].id, 'speaker_9');
});

test('TED ignores corrupt or over-quota storage and still serves current results', async () => {
  let writes = 0;
  const storage = {
    get: () => ({time:Date.now(), days:[['2025-01-01', 'incomplete']]}),
    set: () => { writes++; throw Object.assign(new Error('full'), {code:'E_STORAGE_FULL'}); },
  };
  const api = plugin(() => '<urlset>' + row(9) + '</urlset>', storage);
  assert.equal((await api.home()).items[0].id, 'speaker_9');
  assert.equal(writes, 1);
});

test('TED preserves a multibyte title at the base64 chunk boundary and rejects truncated XML', async () => {
  const prefix = '<urlset>' + row(1) + row(0, '标题').split('标题')[0];
  const padding = ' '.repeat(393216 - Buffer.byteLength(prefix) - 1);
  const xml = '<urlset>' + padding + row(1) + row(0, '标题') + '</urlset>';
  assert.equal((await plugin(() => xml).home()).items[1].title, '标题');
  await assert.rejects(plugin(() => xml.slice(0, -9)).home(), {code: 'E_PARSE'});
});

function page(video) {
  const videoData = {slug: id, title: 'An idea', primaryImageSet: [{url: cover}], ...video};
  return '<script id="__NEXT_DATA__" type="application/json">' +
    JSON.stringify({props: {pageProps: {videoData}}}) + '</script>';
}

test('TED refreshes official HLS at play time and retains the intro query', async () => {
  const calls = [];
  const api = plugin((url, options) => {
    assert.equal(url, root + '/talks/' + id);
    calls.push(options.direct);
    if (calls.length === 1) throw Object.assign(new Error('connection reset'), {code: 'E_NETWORK'});
    return page({videoPlayerData: {resources: {hls: {stream}}}});
  });
  const d = await api.detail({id});
  assert.equal(d.cover, cover);
  assert.deepEqual(d.lines[0].episodes, [{id, name: 'An idea'}]);
  assert.deepEqual((await api.play({id, episodeId: id, line: 'TED'})).streams, [{url: stream, format: 'hls'}]);
  assert.deepEqual(calls, [true, false, true]);
  await assert.rejects(api.play({id, episodeId: 'other'}), {code: 'E_NOT_FOUND'});
});

test('TED leaves unsupported talks without a playable line and rejects mismatched pages', async () => {
  for (const hlsUrl of ['', 'https://example.org/manifest.m3u8']) {
    const api = plugin(() => page({hlsUrl, relatedVideos: [{hlsUrl: stream}]}));
    assert.deepEqual((await api.detail({id})).lines, []);
    await assert.rejects(api.play({id, episodeId: id}), {code: 'E_NOT_FOUND'});
  }
  await assert.rejects(plugin(() => page({slug: 'different'})).detail({id}), {code: 'E_NOT_FOUND'});
  await assert.rejects(plugin(() => assert.fail()).detail({id: '../foreign'}), {code: 'E_PARSE'});
});
