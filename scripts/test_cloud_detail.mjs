// Run the actual packaged entry in a VM with synthetic HTTP, credentials and storage.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const services = ['115', 'aliyun', 'baidu', 'quark', 'uc'];
const rows = n => Array.from({ length: n }, (_, i) => ({ id: String(i + 101), name: 'video' + i + '.mp4' }));
const episodes = result => result.lines.flatMap(line => line.episodes);

function fixture(service, data, mutate = () => {}) {
  const { manifest, files } = JSON.parse(readFileSync(new URL('../plugins/cloud-' + service + '.ycplugin', import.meta.url)));
  const script = files[manifest.entry];
  const storage = new Map([['ali_session_v1', { driveId: 'drive', accessToken: 'fixture', expiresAt: 9e15 }]]);
  const calls = [];
  const id = service === 'aliyun' ? 'dir:drive:root' : service === 'baidu' ? 'dir:%2F' : 'dir:0';
  let active = 0, peak = 0;
  async function request(raw, body) {
    const { pathname, searchParams: q } = new URL(raw);
    const path = { '115': '/files', aliyun: '/adrive/v3/file/list', baidu: '/api/list' }[service] || '/1/clouddrive/file/sort';
    assert.equal(pathname, path);
    let offset;
    if (service === 'aliyun') {
      assert.equal(body.drive_id, 'drive');
      assert.equal(body.parent_file_id, 'root');
      offset = body.marker ? Number(body.marker.slice(2)) : 0;
    } else if (service === '115') {
      assert.equal(q.get('cid'), '0');
      offset = +q.get('offset');
    } else if (service === 'baidu') {
      assert.equal(q.get('dir'), '/');
      offset = +q.get('start');
    } else {
      assert.equal(q.get('pdir_fid'), '0');
      offset = (+q.get('_page') - 1) * 100;
    }
    calls.push(offset);
    assert.ok(calls.length <= 128, 'unbounded request loop');
    peak = Math.max(peak, ++active);
    await Promise.resolve();
    active--;
    const page = data.slice(offset, offset + 100).map(({ id: key, name, dir }) => {
      if (service === '115') return dir ? { cid: key, pid: '0', n: name } : { fid: key, pc: 'p' + key, cid: '0', n: name };
      if (service === 'aliyun') return { type: dir ? 'folder' : 'file', file_id: key, drive_id: 'drive', parent_file_id: 'root', name };
      if (service === 'baidu') return { isdir: +!!dir, fs_id: key, path: '/' + name, server_filename: name };
      return { fid: key, file_type: dir ? 0 : 1, pdir_fid: '0', file_name: name };
    });
    const more = offset + page.length < data.length;
    const payload = service === '115' ? { state: true, count: data.length, offset, data: page }
      : service === 'aliyun' ? { items: page, next_marker: more ? 'm:' + (offset + page.length) : '' }
      : service === 'baidu' ? { errno: 0, list: page, has_more: +more }
      : { status: 200, code: 0, data: { list: page }, metadata: { _total: data.length, _page: 1 + offset / 100 } };
    const response = { status: 200, headers: {} };
    mutate({ response, payload, page, offset });
    return { body: JSON.stringify(payload), ...response };
  }
  const host = {
    http: { get: request, post: request },
    cookie: { get: () => ({ UID: 'fixture', CID: 'fixture', __pus: 'fixture', BDUSS: 'fixture' }) },
    storage: { get: k => storage.get(k), set: (k, v) => storage.set(k, structuredClone(v)), remove: k => storage.delete(k) },
    error: (code, message) => Object.assign(new Error(message), { code }),
  };
  const context = vm.createContext({ host }, { codeGeneration: { strings: false, wasm: false } });
  vm.runInContext(script.replace('export default', 'globalThis.api ='), context, { filename: manifest.entry, timeout: 1000 });
  return { calls, storage, peak: () => peak, id, context,
    detail: (options = {}) => context.api.detail({ id, ...options }) };
}

// A false empty 115 response used to prune the last video even on a repeated listing.
for (const flags of [{ errNo: 'AUTH_FAILED' }, { errNo: 0, errno: 99 }, { errno: 0, errNo: 99 },
                     { errNo: null }, { errno: [] }, { errNo: false }, { errNo: '' }, { state: [1] }]) {
  const failed = fixture('115', [], ({ payload }) => Object.assign(payload, flags));
  await assert.rejects(failed.detail({ scanVersion: 1 }));
  await assert.rejects(failed.detail());
  assert.equal(failed.calls.length, 2);
}
for (const flags of [{}, { errNo: 0, errno: '0' }, { state: '1', errNo: 0 }]) {
  const empty = fixture('115', [], ({ payload }) => Object.assign(payload, flags));
  assert.equal((await empty.detail({ scanVersion: 1 })).complete, true);
}

// The providers can identify videos beyond the extension list used by legacy hosts.
for (const service of ['115', 'aliyun', 'baidu']) {
  const run = fixture(service, [{ id: '111', name: 'cam.3gp' }, { id: '222', name: 'cam.mts' }], ({ page }) => {
    for (const file of page) {
      if (service === '115') file.iv = 1;
      else file.category = service === 'baidu' ? 1 : 'video';
    }
  });
  const part = await run.detail({ scanVersion: 1 });
  assert.equal(part.complete, true);
  assert.deepEqual(Array.from(part.entries, e => e.kind), ['file', 'file']);
  assert.equal(episodes(part).length, 2);
}

const failures = [];
for (const service of services) {
  for (const n of [399, 400, 401, 601, 2501]) {
    const run = fixture(service, rows(n));
    const result = await run.detail();
    const count = episodes(result).length;
    console.log(service, n, 'returned', count, 'hasMore', result.hasMore, 'complete', result.complete, 'requests', run.calls.length);
    if (count !== n || result.complete !== true || result.hasMore !== false) failures.push([service, n, count]);
    assert.equal(run.peak(), 1);
    assert.equal(new Set(episodes(result).map(ep => ep.id)).size, count);
  }
}
assert.deepEqual(failures, [], 'legacy detail must include every page and state completeness');


async function readAll(run) {
  const found = [], seen = new Set();
  let cursor = '', page = 0;
  do {
    const previous = run.calls.length;
    const part = await run.detail({ scanVersion: 1, cursor });
    assert.equal(run.calls.length, previous + 1);
    assert.equal(part.scanVersion, 1);
    assert.equal(part.id, run.id);
    assert.equal(part.page, ++page);
    assert.equal(part.cursor, cursor);
    assert.equal(part.rawCount, part.entries.length);
    assert.ok(part.rawCount <= 100);
    assert.equal(part.complete, !part.hasMore);
    assert.equal(!!part.nextCursor, part.hasMore);
    const playable = new Set(episodes(part).map(x => x.id));
    const directories = new Set(part.items.map(x => x.id));
    for (const e of part.entries) {
      assert.ok(!seen.has(e.id), 'duplicate ID');
      seen.add(e.id);
      if (e.kind === 'file') assert.ok(playable.delete(e.remoteId));
      if (e.kind === 'dir') assert.ok(directories.delete(e.remoteId));
      found.push(e);
    }
    assert.equal(playable.size + directories.size, 0);
    if (part.complete && part.total !== null) assert.equal(found.length, part.total);
    cursor = part.nextCursor;
  } while (cursor);
  return found;
}

for (const service of services) {
  for (const n of [0, 399, 400, 401, 601, 2501]) {
    const data = rows(n);
    const run = fixture(service, data);
    const entries = await readAll(run);
    assert.deepEqual(entries.map(e => e.id), data.map(e => e.id));
    assert.deepEqual(run.calls, Array.from({ length: Math.max(1, Math.ceil(n / 100)) }, (_, i) => i * 100));
    assert.equal(run.peak(), 1);
  }
  const small = fixture(service, rows(1));
  const category = await small.context.api.category({ page: 1 });
  assert.equal(category.items.length, 1);
  assert.equal(category.hasMore, false);
  const direct = await small.context.api.detail({ id: category.items[0].id });
  assert.equal(episodes(direct)[0].id, category.items[0].id);
  assert.deepEqual(small.calls, [0], 'a file detail should not request the directory again');
  const mixed = rows(601);
  for (let i = 1; i <= 48; i++) mixed[i].name = 'video' + (500 + i) + '.srt';
  mixed[49].name = 'credits.txt';
  mixed[401].name = 'video0.zh.srt';
  mixed[403].name = mixed[404].name;
  if (service === 'baidu') mixed[403].name = 'alternate.mp4'; // identities are paths
  Object.assign(mixed[600], { name: 'subfolder', dir: true });
  const run = fixture(service, mixed);
  const result = await readAll(run);
  assert.equal(result.filter(e => e.kind === 'subtitle').length, 49);
  assert.equal(result[49].kind, 'other');
  assert.equal(result[600].kind, 'dir');
  // Look up actual subtitle references on the playback path without downloading a media URL.
  const params = { '115': ['0', "'0'"], aliyun: ['drive:root', "'drive', 'root'"], baidu: ['/', "'/'"] }[service] || ['0', "'0'"];
  const lookup = name => vm.runInContext(
    "subtitlesFor('" + params[0] + "', '" + name + "', () => readDirectory({id:'" + run.id + "'}, " + params[1] + ", '" + name + "'))",
    run.context);
  assert.equal((await lookup('video0.mp4'))[0].name, 'video0.zh.srt');
  assert.equal((await lookup('video544.mp4'))[0].name, 'video544.srt');
  assert.equal(run.calls.length, 7);
  for (const key of run.storage.keys()) if (key.includes('scan:')) run.storage.delete(key);
  assert.equal((await lookup('video0.mp4'))[0].name, 'video0.zh.srt');
  assert.equal(run.calls.length, 14);

  const partial = fixture(service, rows(3201));
  const first = await partial.detail();
  assert.equal(first.complete, false);
  assert.equal(first.hasMore, true);
  assert.equal((await partial.detail({ scanVersion: 1, cursor: first.nextCursor })).rawCount, 1);
  const invalid = fixture(service, []);
  await assert.rejects(invalid.detail({ scanVersion: 1, cursor: '[1,"dir:wrong",3,0,""]' }), { code: 'E_PARSE' });
  assert.deepEqual(invalid.calls, []);
  for (const fault of [
    ({ response }) => { response.body = '{}'; },
    ({ response }) => { response.body = '<html>login</html>'; },
    ({ response }) => { response.status = 403; },
    ({ response }) => { response.status = 503; },
    ({ page }) => { page[1] = page[0]; },
    ({ page }) => { page[0] = {}; },
    ({ page }) => { page.length = 0; },
    ({ payload }) => {
      if (service === '115') delete payload.count;
      else if (service === 'aliyun') delete payload.next_marker;
      else if (service === 'baidu') delete payload.has_more;
      else delete payload.metadata;
    },
  ]) {
    const broken = fixture(service, rows(401), fault);
    await assert.rejects(broken.detail({ scanVersion: 1 }));
    assert.equal(broken.calls.length, 1);
  }
  const throttle = fixture(service, rows(401), ({ response }) => {
    response.status = 429;
    response.headers['Retry-After'] = '9999';
  });
  await assert.rejects(throttle.detail(), { code: 'E_RATE_LIMIT' });
  await assert.rejects(throttle.detail(), { code: 'E_RATE_LIMIT' });
  assert.equal(throttle.calls.length, 1);
  const drift = fixture(service, rows(401), ({ payload, offset }) => {
    if (offset !== 100) return;
    if (service === '115') payload.count++;
    else if (service === 'aliyun') payload.next_marker = 'm:100';
    else if (service === 'baidu') payload.start = 300;
    else payload.metadata._page = 1;
  });
  await assert.rejects(drift.detail(), { code: 'E_PARSE' });
  assert.equal(drift.calls.length, 2);
  const repeat = fixture(service, rows(401), ({ offset, page }) => {
    if (offset === 100) Object.assign(page[0], { fid: '101', file_id: '101', fs_id: '101' });
  });
  await assert.rejects(repeat.detail(), { code: 'E_PARSE' });
  console.log(service, 'pagination, subtitles, cache recovery, budgets and faults passed');
}
