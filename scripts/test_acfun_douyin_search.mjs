import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

// Run the packaged search handlers with synthetic replies only.
function search(site, reply, page = 1) {
  const path = new URL(`../plugins/video-${site}.ycplugin`, import.meta.url);
  const { manifest, files } = JSON.parse(readFileSync(path, 'utf8'));
  const respond = async () => {
    if (reply instanceof Error) throw reply;
    if (site === 'douyin') return reply;
    return { status: 200, body: typeof reply === 'string' ? reply : JSON.stringify(reply) };
  };
  const host = {
    error: (code, message) => Object.assign(new Error(message), { code }),
    http: { get: respond },
    storage: new Map(),
  };
  const inject = site === 'douyin' ? 'dyCall = respond;' : '';
  const code = files[manifest.entry].replace('export default {', inject + '\nreturn {');
  const api = new Function('host', 'respond', code)(host, respond);
  return api.search({ keyword: 'sample', page });
}

test('AcFun keeps valid video rows around null entries and deduplicates IDs', async () => {
  const video = { itemType: 2, dougaId: 42, title: 'First' };
  const result = await search('acfun', {
    videoList: [null, video, { ...video, itemType: 1, dougaId: 13 }, video,
      { itemType: '2', contentId: 56, title: 'Second' }],
    pageSize: 5, totalNum: 7,
  });
  assert.deepEqual(result.items.map(i => [i.id, i.title]), [['42', 'First'], ['56', 'Second']]);
  assert.equal(result.hasMore, true);
});

test('Douyin accepts wrapped and direct rows, preserving order and unique IDs', async () => {
  const row = { aweme_id: '42', desc: 'First', video: {} };
  const result = await search('douyin', {
    status_code: 0, data: [{ aweme_info: row }, row, { ...row, aweme_id: '56', desc: 'Second' }],
    has_more: 1,
  });
  assert.deepEqual(result.items.map(i => [i.id, i.title]), [['42', 'First'], ['56', 'Second']]);
  assert.equal(result.hasMore, true);
});

for (const [site, empty, failure, invalid] of [
  ['acfun', { result: 0, videoList: [], totalNum: 0, pageSize: 10 },
    { result: 403 }, ['{', null, {}, { videoList: {} }]],
  ['douyin', { status_code: 0, data: [], has_more: 0 },
    { status_code: 1 }, [null, {}, { status_code: 0, data: {} }]],
]) {
  test(`${site} returns a successful empty page for an explicit empty list`, async () => {
    assert.deepEqual(await search(site, empty, 2), { items: [], page: 2, hasMore: false });
  });

  test(`${site} reports a missing or malformed list as a parse error`, async () => {
    for (const reply of invalid) {
      await assert.rejects(search(site, reply), { code: 'E_PARSE' });
    }
  });

  test(`${site} does not report a failed response as an empty result`, async () => {
    for (const reply of [failure, { ...empty, ...failure }]) {
      await assert.rejects(search(site, reply), { code: 'E_HTTP' });
    }
  });

  test(`${site} propagates upstream errors unchanged`, async () => {
    const error = new Error('upstream failure');
    await assert.rejects(search(site, error), err => err === error);
  });
}
