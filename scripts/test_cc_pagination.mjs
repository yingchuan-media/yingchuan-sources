import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';

const file = new URL('../plugins/video-cc.ycplugin', import.meta.url);
const { files, manifest } = JSON.parse(readFileSync(file, 'utf8'));
const room = ccid => ({ ccid, title: 'Example ' + ccid });
const rows = (count, start = 10101) => Array.from({ length: count }, (_, i) => room(start + i));
const response = (list, fields) => ({ code: 0, data: { live_list: list, ...fields } });
const ids = result => Array.from(result.items, it => it.id);
const expected = list => list.map(it => 'live:' + it.ccid);

// Serve only the synthetic game catalog, never a room, image or stream.
function fixture(pages) {
  const calls = [];
  const host = {
    error: (code, message) => Object.assign(new Error(message), { code }),
    http: {
      async request({ url }) {
        const u = new URL(url);
        assert.equal(u.origin + u.pathname, 'https://api.cc.163.com/v1/wapcc/liveinfo');
        assert.equal(u.searchParams.get('gametype'), '3');
        const page = Number(u.searchParams.get('page'));
        calls.push(page);
        assert.ok(Object.hasOwn(pages, page), 'unexpected page ' + page);
        const value = pages[page];
        return value.status ? value : { status: 200, body: JSON.stringify(value) };
      },
    },
  };
  const api = runInNewContext(files[manifest.entry].replace('export default', 'const api =') + '\napi', { host });
  return { calls, category: (page, cursor, id = 'g:3') => api.category({ id, page, cursor }) };
}

for (const count of [39, 40, 41, 500]) {
  test('CC delivers two ordered game pages of ' + count + ' rooms', async () => {
    const all = rows(2 * count);
    const { category, calls } = fixture({
      1: response(all.slice(0, count)),
      2: response(all.slice(count)),
      3: response([]),
    });
    const first = await category(1);
    assert.equal(first.items.length, count);
    assert.equal(first.hasMore, true);
    const second = await category(2, first.nextCursor);
    assert.deepEqual([...ids(first), ...ids(second)], expected(all));
    assert.equal(second.page, 2);
    assert.equal(second.hasMore, true);
    const end = await category(3, second.nextCursor);
    assert.deepEqual(ids(end), []);
    assert.equal(end.hasMore, false);
    assert.ok(!end.nextCursor);
    assert.deepEqual(calls, [1, 2, 3]);
  });
}

test('CC keeps the first valid occurrence and later rooms beyond invalid or duplicate rows', async () => {
  const valid = rows(42);
  const list = [
    null, {}, 'bad', room('bad'), room('1234567890123'), { ccid: 10101, title: '<b> </b>' },
    ...valid.slice(0, 40), { ...room(7), cuteid: '10101' }, room(10140), ...valid.slice(40),
  ];
  const { category } = fixture({ 1: response(list) });
  const result = await category(1);
  assert.deepEqual(ids(result), expected(valid));
  assert.equal(result.items[0].title, 'Example 10101');
  assert.equal(result.items[41].title, 'Example 10142');
});

test('CC stops on short or empty terminal pages and honors an explicit end', async () => {
  for (const list of [[], rows(1), rows(19), Array(41).fill(null)]) {
    const result = await fixture({ 1: response(list) }).category(1);
    assert.equal(result.hasMore, false);
    assert.deepEqual(ids(result), expected(list.filter(Boolean)));
  }
  const result = await fixture({ 1: response(rows(41), { has_more: false }) }).category(1);
  assert.equal(result.hasMore, false);
  assert.equal(result.items.length, 41);
  assert.equal((await fixture({ 1: response(rows(20)) }).category(1)).hasMore, true);
});

test('CC finishes an oversized page before advancing the upstream page number', async () => {
  const first = rows(1001);
  const last = rows(3, 20001);
  const { category, calls } = fixture({ 1: response(first), 2: response(last) });
  const all = [];
  let cursor;
  for (const [i, count] of [500, 500, 1, 3].entries()) {
    const result = await category(i + 1, cursor);
    assert.equal(result.page, i + 1);
    assert.equal(result.items.length, count);
    assert.equal(result.hasMore, i < 3);
    if (result.hasMore) {
      assert.ok(result.nextCursor);
      assert.notEqual(result.nextCursor, cursor);
    } else assert.ok(!result.nextCursor);
    all.push(...ids(result));
    cursor = result.nextCursor;
  }
  assert.deepEqual(all, expected([...first, ...last]));
  assert.deepEqual(calls, [1, 1, 1, 2]);
});

test('CC rejects a stale or mismatched continuation instead of skipping rooms', async () => {
  const pages = { 1: response(rows(501), { has_more: false }) };
  const { category, calls } = fixture(pages);
  const first = await category(1);
  const end = await category(2, first.nextCursor);
  assert.deepEqual(ids(end), ['live:10601']);
  assert.equal(end.hasMore, false);
  assert.ok(!end.nextCursor);
  await assert.rejects(category(2, first.nextCursor, 'g:25'), { code: 'E_PARSE', message: /分页/ });
  await assert.rejects(category(2, 'bad'), { code: 'E_PARSE', message: /分页/ });
  pages[1] = response(rows(501, 20101));
  await assert.rejects(category(2, first.nextCursor), { code: 'E_PARSE', message: /刷新/ });
  assert.deepEqual(calls, [1, 1, 1]);
});

test('CC keeps readable game, HTTP, JSON and list errors distinct from an empty page', async () => {
  const invalid = fixture({});
  await assert.rejects(invalid.category(1, undefined, 'g:bad'), { code: 'E_PARSE', message: '网易CC分区 ID 无效' });
  assert.deepEqual(invalid.calls, []);
  for (const [body, code, message] of [
    [{ status: 503, body: '' }, 'E_HTTP', /HTTP 503/],
    [{ status: 200, body: 'bad' }, 'E_PARSE', /格式无效/],
    [{ code: 2, msg: '<b>暂不可用</b>' }, 'E_INTERNAL', /^暂不可用$/],
    [{ code: 2 }, 'E_INTERNAL', /分区接口异常/],
    [{ code: 0, data: {} }, 'E_PARSE', /分区.*列表/],
    [response({}), 'E_PARSE', /分区.*列表/],
  ]) {
    await assert.rejects(fixture({ 1: body }).category(1), { code, message });
  }
});
