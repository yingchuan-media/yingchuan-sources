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

