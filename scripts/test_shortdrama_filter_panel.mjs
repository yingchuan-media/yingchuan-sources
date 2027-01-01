import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

test('DuanjuTV lists the published catalogue and declines old genre/year bookmarks', async () => {
  const file = new URL('../plugins/shortdrama-duanjutv.ycplugin', import.meta.url);
  const { manifest, files } = JSON.parse(readFileSync(file, 'utf8'));
  assert.ok(!manifest.capabilities.includes('filterPanel'));
  assert.deepEqual(manifest.permissions.http, ['duanjutv.xyz', 'video.duanjutv.xyz']);
  assert.deepEqual(manifest.permissions.media, ['video.duanjutv.xyz']);
  const calls = [];
  const host = {
    error: (code, message) => Object.assign(new Error(message), { code }),
    http: { request: async ({ url }) => {
      calls.push(url);
      return { status: 200, url, body:
        '<article class="card"><a href="/watch/d_One/one"><h3>测试</h3></a></article>' };
    } },
  };
  const api = Function('host', files[manifest.entry].replace('export default', 'return'))(host);
  const home = await api.home();
  assert.deepEqual(home.categories, [{ id: 'all', name: '全部作品', isHome: true }]);
  assert.equal(home.items[0].cover, '');
  for (const id of ['1|2024', '__filter', '1', '3', '4', '../other']) {
    await assert.rejects(api.category({ id, page: 1 }), { code: 'E_SOURCE_CHANGED' });
  }
  assert.deepEqual(calls, ['https://duanjutv.xyz/']);
});
