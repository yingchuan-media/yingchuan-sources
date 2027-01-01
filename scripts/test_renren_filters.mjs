import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';

const file = new URL('../plugins/video-renren.ycplugin', import.meta.url);
const { manifest, files } = JSON.parse(readFileSync(file, 'utf8'));
const selection = {
  area: 'region-x', year: '2025', sort: 'latest',
  dramaType: 'drama-x', plotType: 'plot-x', contentLabel: 'tag-x',
};
const defaults = {
  area: '', year: '', sort: 'hot', dramaType: '', plotType: '', contentLabel: '',
  page: 1, rows: 30,
};

function fixture(values = selection, reply) {
  const calls = [];
  async function request({ method, url, body }) {
    const { pathname } = new URL(url);
    const params = body && JSON.parse(body);
    calls.push({ method, pathname, params });
    if (reply) return reply(pathname);
    let data = [];
    if (pathname.endsWith('/get_drama_filter')) {
      data = Object.entries(values).map(([filterType, value]) => ({
        filterType,
        dramaFilterItemList: [
          { displayName: '全部', value: '' },
          { displayName: '选择' + filterType, value },
        ],
      }));
    } else if (pathname.endsWith('/drama_filter_search')) {
      data = Array.from({ length: 30 }, (_, i) => ({ id: params.page + '-' + i, title: '合成条目' }));
    }
    return { status: 200, body: JSON.stringify({ data, recordsTotal: 60 }) };
  }
  const host = {
    storage: { get: key => key === 'rr_device_id' ? 'fixture-device-id' : '' },
    crypto: { hmac: () => 'fixture' },
    http: { request },
    error: (code, message) => Object.assign(new Error(message), { code }),
  };
  const api = runInNewContext(files[manifest.entry].replace('export default', 'globalThis.api = ') + '\n;api', { host });
  async function query(arg, expected) {
    const before = calls.length;
    const result = await api.category({ id: '__filter', page: 1, offset: 0, seenIds: [], ...arg });
    assert.deepEqual(calls.slice(before), [{
      method: 'POST', pathname: '/m-station/drama/drama_filter_search',
      params: { ...defaults, ...expected },
    }]);
    return result;
  }
  return { api, calls, query };
}

async function selectedIds(values) {
  const { rows } = await fixture(values).api.filterPanel({ genre: '' });
  return Object.fromEntries(rows.map(row => [
    row.type, row.items.find(item => item.name === '选择' + row.type).id,
  ]));
}

test('Renren forwards each desktop selection using only the non-empty panel IDs', async () => {
  const ids = await selectedIds(selection);
  const { query } = fixture(); // The panel and category may run in separate JS contexts.
  const picked = {};
  const expected = {};
  for (const [key, value] of Object.entries(selection)) {
    picked[key] = ids[key];
    expected[key] = value;
    await query({ filters: Object.values(picked).filter(Boolean) }, expected);
  }
  delete picked.area;
  delete expected.area;
  await query({ filters: Object.values(picked) }, expected);
  await query({ filters: [] }, {});
});

test('Renren uses the default list on first open and after clearing the sort', async () => {
  const { query } = fixture();
  for (const filters of [[], {}, undefined, null]) await query({ filters }, {});
  const { area, sort } = await selectedIds(selection);
  await query({ filters: [sort, area] }, { area: selection.area, sort: selection.sort });
  await query({ filters: [area] }, { area: selection.area });
  await query({ filters: [] }, {});
});

test('Renren preserves equal values in different rows, delimiters and zero after sorting IDs', async () => {
  const values = { area: '同值', contentLabel: '同值', plotType: 'A:B & C', year: 0 };
  const ids = await selectedIds(values);
  assert.notEqual(ids.area, ids.contentLabel);
  const { query } = fixture();
  await query({ filters: Object.values(ids).sort() }, { ...values, year: '0' });
  await query({ filters: [ids.contentLabel] }, { contentLabel: values.contentLabel });
});

test('Renren accepts legacy named filters and leaves ordinary categories alone', async () => {
  const { api, calls, query } = fixture();
  await query({ id: 'filter:ALL' }, {});
  await query({ id: 'filter:ALL', filters: selection, page: 3 }, { ...selection, page: 3 });
  await query({ filters: { area: ' region-x ', sort: ' ' } }, { area: 'region-x' });
  await query({ filters: await selectedIds(selection) }, selection);
  await api.category({ id: 'pos:CHANNEL_INDEX', filters: [] });
  assert.equal(calls.at(-1).pathname, '/m-station/app/page');
  await api.category({ id: 'rank:1', filters: {} });
  assert.equal(calls.at(-1).pathname, '/m-station/top/drama/list');
  await assert.rejects(api.category({ id: 'my:history', filters: selection }), { code: 'E_LOGIN_REQUIRED' });
});

test('Renren advances one page with Android and Apple filteredList offsets', async () => {
  const { query } = fixture();
  const filters = Object.values(await selectedIds(selection)).sort();
  const first = await query({ filters }, selection);
  assert.equal(first.hasMore, true);
  const offset = first.nextOffset ?? (first.page + 1);
  const page = Math.floor(offset / 12) + 1;
  const second = await query({ filters, page, offset }, { ...selection, page: 2 });
  assert.equal(second.hasMore, false);
  assert.notEqual(second.items[0].id, first.items[0].id);
});

function homeFixture(reply) {
  return fixture(undefined, path => {
    const data = reply(path);
    if (data instanceof Error) throw data;
    return { status: 200, body: JSON.stringify({ data }) };
  });
}

test('Renren home reports a total outage and never retries denied requests on a mirror', async () => {
  for (const code of ['E_NETWORK', 'E_TIMEOUT', 'E_PERMISSION', 'E_LOGIN_REQUIRED']) {
    const { api, calls } = homeFixture(() => Object.assign(new Error('fixture'), { code }));
    await assert.rejects(api.home(), { code });
    if (code === 'E_PERMISSION' || code === 'E_LOGIN_REQUIRED') assert.equal(calls.length, 3);
  }
  for (const [status, code] of [[401, 'E_HTTP'], [403, 'E_HTTP'], [429, 'E_RATE_LIMIT'], [503, 'E_HTTP']]) {
    const { api, calls } = fixture(undefined, () => ({ status, body: '{}' }));
    await assert.rejects(api.home(), { code });
    if (status < 500) assert.equal(calls.length, 3);
  }
  for (const body of ['{bad', '', 'null', '{"data":null}']) {
    const { api } = fixture(undefined, () => ({ status: 200, body }));
    await assert.rejects(api.home(), { code: 'E_PARSE' });
  }
});

test('Renren home retains each independently available section and genuine empty lists', async () => {
  const sections = {
    '/m-station/app/category': [{ target: 'X', name: 'X' }],
    '/m-station/top/home': { containerList: [{ topList: [{ id: '7', name: 'Y' }] }] },
    '/m-station/app/page': { sections: [{ content: [{ id: '9', title: 'Z' }] }], isEnd: false },
  };
  const failed = Object.assign(new Error('fixture'), { code: 'E_NETWORK' });
  for (const [path, data] of Object.entries(sections)) {
    const { api } = homeFixture(key => key === path ? data : failed);
    const home = await api.home();
    assert.equal(home.categories.some(c => c.id === 'pos:X'), path.endsWith('/category'));
    assert.equal(home.categories.some(c => c.id === 'rank:7'), path.endsWith('/home'));
    assert.equal(home.items[0]?.id, path.endsWith('/page') ? '9' : undefined);
    assert.equal(home.hasMore, path.endsWith('/page'));
    assert.ok(home.categories.some(c => c.id === 'filter:ALL'));
  }
  const { api } = homeFixture(path => path.endsWith('/page') ? { sections: [] } : []);
  const home = await api.home();
  assert.equal(home.items.length, 0);
  assert.equal(home.hasMore, false);
  assert.ok(home.categories.some(c => c.id === 'pos:CHANNEL_INDEX' && c.isHome));
  for (const id of ['pos:CHANNEL_DRAMA', 'pos:CHANNEL_MOVIE', 'filter:ALL', 'my:favorites', 'my:history']) {
    assert.ok(home.categories.some(c => c.id === id));
  }
});
