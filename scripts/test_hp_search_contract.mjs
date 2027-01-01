import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';

const names = ['cam4', 'popkontv-recording', 'popkontv-shortvideo', 'shorties', 'swag-shortvideo', 'xlovecam'];

function load(name, t) {
  const bundle = JSON.parse(readFileSync(new URL('../plugins/hp-' + name + '.ycplugin', import.meta.url)));
  const { manifest, files } = bundle;
  let requests = 0;
  const host = {
    storage: new Map(),
    error: (code, message) => Object.assign(new Error(message), { code }),
    http: { request() { requests++; throw new Error('Unexpected HTTP request'); } },
  };
  t.after(() => assert.equal(requests, 0));
  const ctx = vm.createContext({ host, URL, URLSearchParams });
  const script = files[manifest.entry];
  const api = vm.runInContext(script.replace('export default ', ''), ctx);
  const source = ctx.Park.__pending;
  return { manifest, api, script, source, park: ctx.Park.manifest(source.key) };
}

for (const name of names) {
  test(name + ' only advertises and exports operations supported by the source', t => {
    const { manifest, api, source, park, script } = load(name, t);
    assert.equal(park.capabilities.search, false);
    assert.equal(typeof source.search, 'undefined');
    assert.equal(manifest.capabilities.includes('search'), false);
    assert.equal('search' in api, false);
    const expected = ['home', 'category', 'detail', 'play'];
    if (name === 'cam4' || name === 'xlovecam') expected.push('filterPanel');
    assert.deepEqual(manifest.capabilities, expected);
    assert.deepEqual(Object.keys(api).sort(), [...manifest.capabilities].sort());
    for (const op of ['feed', 'detail', 'videos']) assert.equal(typeof source[op], 'function');
    assert.doesNotMatch(script, /Park\.enableUpdateSubscriptions\(Park\.__pending,[^\n]*"key"\s*:\s*"(?:search|filter)"/);
  });

  test(name + ' preserves feed continuation, detail and playback metadata', async t => {
    const { api, source } = load(name, t);
    // Only the provider responses are synthetic. Keep the packaged adapter and its real feed definitions.
    if (source.filterOptions) source.filterOptions = async () => [{ value: 'sample', label: 'Sample' }];
    source.feed = async (key, { page, cursor }) => {
      assert.equal(key, source.defaultFeed);
      if (page === 2) assert.equal(cursor, 'next-2');
      return { items: [{ id: 'item-' + page, title: 'Sample' }], hasNext: page === 1,
        cursor: page === 1 ? 'next-2' : '' };
    };
    const home = await api.home();
    assert.equal(home.items[0].id, 'item-1');
    assert.equal(home.hasMore, true);
    assert.equal(home.nextCursor, 'next-2');
    assert.ok(home.categories.some(c => c.id === source.defaultFeed && c.isHome));
    const next = await api.category({ id: source.defaultFeed, page: 2, cursor: home.nextCursor });
    assert.equal(next.items[0].id, 'item-2');
    assert.equal(next.hasMore, false);
    source.detail = async id => ({ title: id, chapters: [{ id: 'part-1', title: 'Sample' }] });
    source.videos = async (id, episode) => [{ url: 'https://fixture.invalid/' + id + '/' + episode }];
    const id = next.items[0].id;
    const detail = await api.detail({ id });
    assert.equal(detail.title, id);
    const episodeId = detail.lines[0].episodes[0].id;
    const playback = await api.play({ id, episodeId });
    assert.equal(playback.streams[0].url, 'https://fixture.invalid/item-2/part-1');
  });
}
