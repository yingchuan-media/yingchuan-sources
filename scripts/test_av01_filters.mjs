import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';

const file = new URL('../plugins/video-av01.ycplugin', import.meta.url);
const { manifest, files } = JSON.parse(readFileSync(file, 'utf8'));
const ids = { maker: 11, actress: 22, tag: 33 };

function fixture(store = new Map(), reply) {
  const calls = [];
  function request(method, url, body) {
    const { pathname, searchParams } = new URL(url);
    const page = body?.pagination?.page ?? Number(searchParams.get('page'));
    calls.push({ method, path: pathname, page, body: body && structuredClone(body) });
    if (reply) return reply;
    const table = pathname.match(/\/(makers|actresses|tags)\/by-score$/)?.[1];
    if (table) {
      const id = { makers: 11, actresses: 22, tags: 33 }[table];
      return { status: 200, body: JSON.stringify({ [table]: [{ id, name: 'X' }, { id: 0, name: 'Y' }] }) };
    }
    const videos = [{ id: page, title: 'X' }];
    return { status: 200, body: JSON.stringify({ videos, pagination: { totalPages: 2 } }) };
  }
  const host = {
    storage: {
      get: key => key === 'geo_tok' ? { token: 'fixture', expires: 2e10 } : store.get(key),
      set: (key, value) => store.set(key, structuredClone(value)),
    },
    http: { get: url => request('GET', url), post: (url, body) => request('POST', url, body) },
    url: { encodeForm: params => new URLSearchParams(params).toString() },
    error: (code, message) => Object.assign(new Error(message), { code }),
  };
  const api = runInNewContext(files[manifest.entry].replace('export default', 'globalThis.api = ') + '\n;api', { host });
  async function query(filters, selected, page = 1, offset = 0) {
    const result = await api.category({ id: '__filter', filters, page, offset, seenIds: [] });
    const call = calls.at(-1);
    if (selected) {
      assert.equal(call.method, 'POST');
      assert.ok(call.path.endsWith('/videos/complex_search'));
      assert.deepEqual(call.body.filters, {
        makers: selected.maker ? [selected.maker] : [],
        included_actresses: selected.actress ? [selected.actress] : [],
        tags: selected.tag ? [selected.tag] : [],
        actress_logic: 'or',
      });
    } else {
      assert.equal(call.method, 'GET');
      assert.ok(call.path.endsWith('/videos/types/latest'));
    }
    assert.equal(call.page, page);
    return result;
  }
  return { api, calls, query };
}

async function picks(api) {
  const { rows } = await api.filterPanel({});
  return Object.fromEntries(rows.map(row => [row.type, row.items.find(it => it.name === 'X').id]));
}

test('AV01 forwards selected IDs in any order across fresh and cached panels, then resets', async () => {
  const store = new Map();
  const { api, calls, query } = fixture(store);
  const options = await picks(api);
  assert.deepEqual(Object.keys(options).sort(), Object.keys(ids).sort());
  assert.deepEqual(await picks(api), options);
  assert.equal(calls.length, 3);
  const restored = fixture(store);
  assert.deepEqual(await picks(restored.api), options);
  assert.equal(restored.calls.length, 0);
  await restored.query(Object.values(options).sort(), ids);
  await query([options.tag, options.maker], { tag: 33, maker: 11 });
  await query([options.actress], { actress: 22 });
  await query([], null);
  await query(['all'], null);
  await query(undefined, null);
});

test('AV01 reads unexpired fp_v1 rows with identical numeric IDs without conflating dimensions', async () => {
  const rows = Object.keys(ids).map(type => ({
    type, name: type, selectType: 'single',
    items: [{ id: 'all', name: '全部' }, { id: '7', name: 'X' }],
  }));
  const store = new Map([['fp_v1', { exp: Date.now() + 600000, rows }]]);
  const { api, calls, query } = fixture(store);
  const options = await picks(api);
  assert.equal(calls.length, 0);
  assert.equal(new Set(Object.values(options)).size, 3);
  await query([options.tag], { tag: 7 });
  await query([options.maker, options.actress], { maker: 7, actress: 7 });
  await query(options, { maker: 7, actress: 7, tag: 7 });
  assert.deepEqual(await picks(fixture(store).api), options);
});

test('AV01 preserves named numeric inputs, validates IDs, and keeps legacy category sorting', async () => {
  const { api, calls, query } = fixture();
  await query({ maker: 11, actress: '22', tag: ' 33 ' }, ids);
  await query({ maker: 0, actress: 'all', tag: '0' }, null);
  await query(['maker:-1', 'tag:1.2', 'actress:3x', 'tag:1234567890123456'], null);
  await api.category({ id: 'hottest', page: 2, filters: { maker: 11 } });
  assert.equal(calls.at(-1).body.sort.field, 'hottest');
  assert.deepEqual(calls.at(-1).body.filters.makers, [11]);
  await api.category({ id: 'hottest', page: 1, filters: [] });
  assert.ok(calls.at(-1).path.endsWith('/videos/types/hottest'));
});

test('AV01 advances both default and filtered pages on desktop, Android and Apple', async () => {
  const { api, query } = fixture();
  const selected = Object.values(await picks(api)).sort();
  for (const filters of [[], selected]) {
    const expected = filters.length ? ids : null;
    const first = await query(filters, expected);
    assert.equal(first.hasMore, true);
    const offset = first.nextOffset ?? 2;
    assert.equal(Math.floor(offset / 12) + 1, 2);
    const second = await query(filters, expected, 2, offset);
    assert.equal(second.hasMore, false);
    assert.notEqual(first.items[0].id, second.items[0].id);
  }
});

test('AV01 classifies malformed home responses without hiding HTTP errors or valid empty lists', async () => {
  for (const body of ['{bad', '', 'null', 'false', '[]', '{}', '{"videos":null}']) {
    const { api } = fixture(new Map(), { status: 200, body });
    await assert.rejects(api.home(), { code: 'E_PARSE' }, body);
  }
  for (const [status, code] of [[403, 'E_PERMISSION'], [429, 'E_RATE_LIMIT'], [503, 'E_NETWORK']]) {
    const { api } = fixture(new Map(), { status, body: 'null' });
    await assert.rejects(api.home(), { code });
  }
  const { api } = fixture(new Map(), { status: 200, body: '{"videos":[]}' });
  const result = await api.home();
  assert.equal(result.items.length, 0);
  assert.equal(result.hasMore, false);
});
