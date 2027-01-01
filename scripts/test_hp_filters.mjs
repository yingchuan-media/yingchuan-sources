import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';

const dir = new URL('../plugins/', import.meta.url);
const packages = new Map();
for (const file of readdirSync(dir).filter(f => /^hp-.*\.ycplugin$/.test(f))) {
  const { manifest, files } = JSON.parse(readFileSync(new URL(file, dir)));
  if (!['video', 'shortdrama'].includes(manifest.type)) continue;
  const body = files[manifest.entry];
  assert.equal(manifest.integrity.files[manifest.entry], 'sha256-' + createHash('sha256').update(body).digest('base64'));
  packages.set(file.slice(3, -9), { manifest, script: new vm.Script(body.replace('export default ', ''), { filename: file }) });
}

// Fresh JS context for every action. Only the synthetic pagination store survives.
function load(name, storage = new Map()) {
  const host = {
    crypto: { randomHex: bytes => '0'.repeat(bytes * 2) },
    storage, error: (code, message) => Object.assign(new Error(message), { code }),
    http: { request() { throw Error('Unexpected network operation'); } },
  };
  const ctx = vm.createContext({ host, URL, URLSearchParams });
  const api = packages.get(name).script.runInContext(ctx);
  return { api, source: ctx.Park.__pending };
}

const item = id => ({ id, title: 'Sample ' + id });

test('av123 sends the continuation across independent home and category runtimes', async () => {
  const cursor2 = 'a'.repeat(32);
  const cursor3 = 'b'.repeat(32);
  const paths = [];
  function fresh() {
    const { api, source } = load('av123');
    source.filterOptions = async () => [];
    source.getPage = async () => ({
      querySelector: () => ({
        getAttribute: () => "recSections({base: 'https://rec2.123av.com', key: '00000000-0000-0000-0000-000000000000'})",
      }),
    });
    source.recPost = async (_key, path) => {
      paths.push(path);
      return { recomm_id: [cursor2, cursor2, cursor3, ''][paths.length - 1] };
    };
    source.recItems = async () => [item('entry' + paths.length)];
    return api;
  }
  const home = await fresh().home();
  const id = home.categories.find(c => c.isHome).id;
  assert.equal(id, 'recommended');
  assert.equal(home.nextCursor, '2:' + cursor2);
  const page2 = await fresh().category({ id, page: 2, cursor: home.nextCursor });
  assert.equal(page2.nextCursor, '3:' + cursor2);
  const page3 = await fresh().category({ id, page: 3, cursor: page2.nextCursor });
  assert.equal(page3.nextCursor, '4:' + cursor3);
  const page4 = await fresh().category({ id, page: 4, cursor: page3.nextCursor });
  assert.equal(page4.hasMore, false);
  assert.deepEqual(paths.slice(1), ['/next/items/' + cursor2, '/next/items/' + cursor2, '/next/items/' + cursor3]);
  await assert.rejects(() => fresh().category({ id, page: 2, cursor: 'bad/path' }));
  await assert.rejects(() => fresh().category({ id, page: 3, cursor: home.nextCursor }));
  assert.equal(paths.length, 4);
});
