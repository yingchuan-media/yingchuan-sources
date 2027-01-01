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

function dynamic({ filter, values }) {
  const options = {
    group: ['10', '11'], range: ['0', '1'], tagGroup: ['popular', 'a'], tagRange: ['1', '2'],
    gender: ['female', 'male'], creator: ['one', 'two'], brand: ['studio-a', 'studio-b'],
    category: ['/category/alpha/', '/category/beta/'], tag: ['alpha', 'beta'],
  };
  if (filter === 'brand') assert.ok(values.tag);
  return options[filter].map((value, i) => ({ value, label: filter + (i + 1) }));
}

const row = (panel, key) => panel.rows.find(r => r.type === key);
const ids = result => Array.from(result.items, item => item.id);
const item = id => ({ id, title: 'Sample ' + id });
const arg = (filters, more) => ({ id: '__filter', filters, ...more });
function batch(key, request) {
  const { page, cursor, options } = request;
  const stamp = JSON.stringify([key, options]);
  if (page === 1) assert.equal(cursor, undefined);
  if (page === 2) assert.equal(cursor, stamp);
  return {
    items: page === 1 ? [item('one'), item('one'), item('two')] : [item('two'), item('three')],
    hasNext: page === 1, cursor: page === 1 ? stamp : null,
  };
}

function fixture(name, storage, choices = dynamic, reply = batch) {
  const { api, source } = load(name, storage);
  const calls = [];
  if (source.filterOptions) source.filterOptions = choices;
  source.feed = async (key, request) => {
    calls.push(structuredClone({ key, ...request }));
    return reply(key, request);
  };
  return { api, source, calls };
}

const fixed = new Set(['fansly', 'hentaihaven', 'iwara', 'popkontv-recording', 'popkontv-shortvideo',
  'shorties', 'sinparty', 'swag-shortvideo', 'tikporn']);
for (const [name, { manifest }] of packages) {
  test(name + ' packaged filter contract', async t => {
    const { api, source } = fixture(name);
    assert.equal(manifest.capabilities.includes('filterPanel'), !fixed.has(name));
    assert.equal(typeof api.filterPanel === 'function', !fixed.has(name));
    if (fixed.has(name)) {
      assert.equal(source.feeds.length, 1);
      assert.equal(source.feeds[0].options?.length || 0, 0);
      return;
    }
    const initial = await api.filterPanel({});
    assert.ok(initial.rows.length);
    assert.deepEqual(await api.filterPanel({ genre: 'obsolete' }), initial);
    const defaults = fixture(name);
    await defaults.api.category(arg([]));
    const defaultKey = name === 'av123' ? 'recent' : source.defaultFeed;
    assert.equal(defaults.calls[0].key, defaultKey);
    const feed = source.feeds.find(f => f.key === defaultKey);
    for (const opt of feed.options || []) {
      assert.deepEqual(defaults.calls[0].options[opt.key], structuredClone(opt.default));
    }
    const agenda = new Set(['']);
    let checked = 0;
    for (const genre of agenda) {
      const panel = await fixture(name).api.filterPanel({ genre });
      assert.ok(panel.rows.length && panel.rows.length <= 20);
      assert.equal(new Set(panel.rows.map(r => r.type)).size, panel.rows.length);
      const all = new Set();
      const base = genre ? { genre } : {};
      const mix = { ...base };
      for (const r of panel.rows) {
        assert.ok(r.name && r.type && r.items.length > 0 && r.items.length <= 512);
        assert.equal(r.selectType, 'single');
        for (const opt of r.items) {
          assert.ok(opt.name && opt.id && opt.id.length <= 256 && !all.has(opt.id));
          all.add(opt.id);
          if (r.type === 'genre') {
            agenda.add(opt.id);
            continue;
          }
          mix[r.type] = opt.id;
          const one = fixture(name);
          const scope = { ...base };
          if (name === 'redgifs' && genre.includes('~') && r.type === 'sort') {
            scope.tag = row(panel, 'tag').items[0].id;
            assert.deepEqual(ids(await one.api.category(arg([genre, opt.id]))), []);
          }
          const result = await one.api.category(arg([opt.id, ...Object.values(scope), opt.id]));
          assert.deepEqual(ids(result), ['one', 'two'], genre + ' ' + opt.id);
          const byKey = fixture(name);
          await byKey.api.category(arg({ ...scope, [r.type]: opt.id }));
          assert.deepEqual(byKey.calls, one.calls);
          const sent = one.calls[0];
          const def = source.feeds.find(f => f.key === sent.key);
          const spec = def.options?.find(o => o.key === r.type);
          const data = spec?.dynamic ? dynamic({ filter: r.type, values: sent.options }) : spec?.values;
          const expected = data?.find(x => x.label === opt.name)?.value;
          if (spec) assert.deepEqual(sent.options[r.type], spec.type === 'multi' ? [expected] : expected);
          else assert.equal(name, 'stripchat-asia');
          checked++;
        }
      }
      const storage = new Map();
      const first = fixture(name, storage);
      const result = await first.api.category(arg(Object.values(mix)));
      assert.deepEqual(ids(result), ['one', 'two'], genre);
      assert.equal(first.calls[0].key, genre.split('~')[0] || defaultKey);
      assert.ok(result.hasMore && result.nextOffset === 12 && result.sessionId);
      for (const token of [{ sessionId: result.sessionId }, { cursor: result.nextCursor }]) {
        const next = fixture(name, storage);
        const page = await next.api.category(arg(mix, { ...token, offset: 12, seenIds: ['one', 'two'] }));
        assert.deepEqual(ids(page), ['three']);
        assert.equal(page.page, 2);
        assert.equal(page.hasMore, false);
        assert.equal(page.nextOffset, 0);
        assert.deepEqual(next.calls[0].options, first.calls[0].options);
      }
      checked++;
    }
    const bad = fixture(name);
    for (const value of [['https://bad.invalid/'], ['__proto__'], ['constructor'], { bogus: 'bad' }, ['|x=y'], [null, 3]]) {
      assert.deepEqual(ids(await bad.api.category(arg(value))), []);
    }
    assert.equal(bad.calls.length, 0);
    const empty = fixture(name, undefined, dynamic, () => ({ items: [], hasNext: true }));
    assert.equal((await empty.api.category(arg({}))).hasMore, false);
    const duplicate = await defaults.api.category(arg({}, { seenIds: ['one', 'two'] }));
    assert.deepEqual(ids(duplicate), []);
    assert.equal(duplicate.hasMore, false);
    const reset = fixture(name);
    await reset.api.category(arg({}));
    assert.deepEqual(reset.calls[0], defaults.calls[0]);
    t.diagnostic(name + ' panels=' + agenda.size + ' selections=' + checked);
  });
}

test('dynamic ids retain order, namesakes and long values across fresh runtimes', async () => {
  const data = Array.from({ length: 512 }, (_, i) => ({ value: 'key-' + i, label: 'Same' }));
  data[511].value = 'z'.repeat(300);
  const get = () => [{ value: '', label: '全部' }, data[0], ...data];
  const { api } = fixture('eroasmr', undefined, get);
  const choices = row(await api.filterPanel(), 'category').items;
  assert.equal(choices.length, 512);
  assert.equal(new Set(ids({ items: choices })).size, 512);
  assert.ok(choices[511].id.length <= 256);
  for (const i of [0, 99, 100, 153, 190, 511]) {
    const next = fixture('eroasmr', undefined, () => [...data].reverse());
    await next.api.category(arg([choices[i].id]));
    assert.equal(next.calls[0].options.category, data[i].value);
  }
  const stale = fixture('eroasmr', undefined, () => [data[0]]);
  assert.deepEqual(ids(await stale.api.category(arg([choices[511].id]))), []);
  assert.equal(stale.calls.length, 0);
});

test('reject forged values, stale combinations and unrelated continuation handles', async () => {
  const storage = new Map();
  const { api } = fixture('huangdou', storage);
  const panel = await api.filterPanel({ genre: 'category' });
  const first = row(panel, 'category').items[0].id;
  const other = row(panel, 'category').items[1].id;
  const page = await api.category(arg(['category', first]));
  const bad = fixture('huangdou', storage);
  for (const input of [
    arg(['category', first, other]), arg(['category', 'ranking']), arg(['ranking', first]),
    arg({ genre: 'category', category: 'https://bad.invalid/' }),
    arg(['category', other], { page: 2, sessionId: page.sessionId }),
    arg(['category', first], { page: 2, cursor: 'https://bad.invalid/' }),
  ]) assert.deepEqual(ids(await bad.api.category(input)), []);
  assert.equal(bad.calls.length, 0);
});

for (const name of ['drama91', 'huangdou']) {
  test(name + ' real feed receives two simultaneous choices and the next page', async () => {
    const { api, source } = load(name);
    const seen = [];
    source.document = async (path, params) => { seen.push(structuredClone(params)); };
    source.list = () => ({ items: [item('entry')], hasNext: false });
    const panel = await api.filterPanel({ genre: 'category' });
    const category = row(panel, 'category').items[1].id;
    const sort = row(panel, 'sort').items[1].id;
    await api.category(arg([sort, 'category', category], { page: 2 }));
    await api.category(arg({ genre: 'category', category: 'manju', sort: 'new' }, { offset: 12 }));
    assert.equal(seen[0].key, 'dongman-sm');
    assert.equal(seen[0].sort, 'new');
    assert.equal(seen[0].page, 2);
    assert.deepEqual(seen[0], seen[1]);
  });
}

test('jasmr retains rating defaults and sends a selected rating as an array', async () => {
  const { api, source } = load('jasmr');
  const calls = [];
  source.json = async (_, query) => { calls.push(query); return { results: [], totalCount: 0 }; };
  await api.category(arg({ age: 'general', date: 'year', sort: 'likesDescending' }));
  await api.category(arg([]));
  assert.ok(calls[0].all && !calls[0].r15 && !calls[0].r18);
  assert.equal(calls[0].date, 'year');
  assert.equal(calls[0].sort, 'likesDescending');
  assert.ok(calls[1].all && calls[1].r15 && calls[1].r18);
  assert.equal(calls[1].sort, 'viewsDescending');
});

test('hanime changes the brand row and filters the full source before pagination', async () => {
  function create() {
    const { api, source } = load('hanime');
    source.records = async () => Array.from({ length: 52 }, (_, i) => ({
      id: String(i), tags: [i < 26 ? 'alpha' : 'beta'], brand: i < 26 ? 'one' : 'two', views: i,
    }));
    source.item = value => item(value.id);
    return api;
  }
  const root = await create().filterPanel();
  const [a, b] = ['alpha', 'beta'].map(s => row(root, 'genre').items.find(i => i.name.includes(s)).id);
  const brand = async genre => row(await create().filterPanel({ genre }), 'brand').items[0];
  assert.equal((await brand(a)).name, 'one');
  const other = await brand(b);
  assert.equal(other.name, 'two');
  assert.deepEqual(ids(await create().category(arg([a, other.id]))), []);
  const start = await create().category(arg([other.id, b]));
  assert.equal(start.items.length, 24);
  const next = await create().category(arg([b, other.id], { offset: start.nextOffset }));
  assert.deepEqual(ids(next), ['27', '26']);
  assert.equal(next.hasMore, false);
});

for (const name of ['ixxx', 'spankbang']) {
  test(name + ' preserves both native 200-item ranges and checks the leaf', async () => {
    function create() {
      const { api, source } = load(name);
      source.categoryDirectory = async () => Array.from({ length: 209 }, (_, i) => ({ value: '/c/a' + i, label: 'Leaf ' + i }));
      source.categoryListing = async category => ({ items: [item(category)], hasNext: false });
      return api;
    }
    const root = await create().filterPanel({ genre: 'categories' });
    assert.equal(row(root, 'category').items.length, 200);
    const genre = row(root, 'genre').items.find(i => i.name.includes('201')).id;
    const panel = await create().filterPanel({ genre });
    const leaf = row(panel, 'category').items.at(-1);
    assert.equal(leaf.name, 'Leaf 208');
    assert.deepEqual(ids(await create().category(arg([genre, leaf.id]))), ['/c/a208']);
    assert.deepEqual(ids(await create().category(arg(['categories', leaf.id]))), []);
    assert.deepEqual(ids(await create().category(arg([genre]))), []);
  });
}

test('redgifs resolves group, native range, tag and sort with fresh metadata', async () => {
  function create() {
    const { api, source } = load('redgifs');
    source.tagDirectory = async () => Array.from({ length: 230 }, (_, i) => ({ name: 'a' + (100 + i), count: 230 - i }));
    source.api = async (_, q) => ({ gifs: [item(q.search_text + '-' + q.order)], pages: 1 });
    source.item = x => x;
    return api;
  }
  const root = await create().filterPanel({ genre: 'categories' });
  const group = row(root, 'genre').items.find(i => i.name.endsWith(' · A')).id;
  const menu = await create().filterPanel({ genre: group });
  const genre = row(menu, 'genre').items.find(i => i.name.includes('201–230')).id;
  const panel = await create().filterPanel({ genre });
  const result = await create().category(arg([genre, row(panel, 'tag').items.at(-1).id, row(panel, 'sort').items.at(-1).id]));
  assert.deepEqual(ids(result), ['a329-latest']);
});

for (const name of ['feed51cg', 'feedheiliao', 'feedmrds']) {
  test(name + ' applies native list paths and restores the right cursor', async () => {
    const storage = new Map(), requests = [];
    function create() {
      const { api, source } = load(name, storage);
      source.catalog = async (kind, p) => {
        assert.equal(p, 1);
        return [{ value: '/' + kind + '/alpha/', label: 'Alpha' }];
      };
      source.document = async path => { requests.push(path); };
      source.cards = (_, p) => ({ items: [item(String(p))], hasNext: p === 1 });
      return api;
    }
    const leaf = row(await create().filterPanel({ genre: 'tag' }), 'tag').items[0].id;
    const first = await create().category(arg(['tag', leaf]));
    const second = await create().category(arg([leaf], { sessionId: first.sessionId, offset: first.nextOffset }));
    assert.deepEqual(ids(second), ['2']);
    assert.equal(requests[0], '/tag/alpha/');
    assert.match(requests[1], /^\/tag\/alpha\/(?:page\/)?2\/$/);
    await create().category(arg(['tag', 'tag|tag=/tag/unlisted/']));
    assert.equal(requests.length, 2);
  });
}

test('stripchat-asia narrows the existing three branches without changing normal category', async () => {
  const { api, source } = load('stripchat-asia');
  const requests = [];
  source.json = async path => { requests.push(decodeURIComponent(path)); return { models: [], totalCount: 0 }; };
  const panel = await api.filterPanel();
  await api.category(arg([row(panel, 'language').items[1].id]));
  assert.equal(requests.length, 1);
  assert.ok(requests[0].includes('tagLanguageJapanese'));
  await api.category({ id: 'asia', page: 1 });
  assert.equal(requests.length, 4);
});

test('asmrhoney promotes region and creator into genre and validates their tag before listing', async () => {
  function create() {
    const { api, source } = load('asmrhoney');
    source.catalog = async () => ({
      audio: { albums: [], tracks: [] },
      clips: ['one', 'two', 'three'].map((creator, i) => ({
        creator, slug: String(i), status: 'published', tags: ['topic-' + i],
      })),
      creators: new Map(['one', 'two', 'three'].map((slug, i) => [slug,
        { slug, displayName: slug, region: i === 0 ? 'zh' : 'western' }])),
    });
    source.data = async () => ({ triggers: [0, 1, 2].map(i => ({ slug: 'topic-' + i })) });
    source.item = v => item(v.creator);
    return api;
  }
  const genres = async genre => row(await create().filterPanel({ genre }), 'genre').items;
  const region = (await genres('')).find(x => x.name === '视频 · 欧美').id;
  const creator = (await genres(region)).find(x => x.name.endsWith(' · two')).id;
  const panel = await create().filterPanel({ genre: creator });
  assert.deepEqual(Array.from(row(panel, 'tag').items, i => i.name), ['topic-1']);
  const good = [creator, row(panel, 'tag').items[0].id, row(panel, 'sort').items.at(-1).id];
  assert.deepEqual(ids(await create().category(arg(good))), ['two']);
  assert.deepEqual(ids(await create().category(arg([creator, 'videos|tag=topic-2']))), []);
  assert.deepEqual(ids(await create().category(arg(['videos|region=western', 'videos|creator=two']))), ['two']);
  assert.deepEqual(ids(await create().category(arg([creator.replace(/two$/, 'gone')]))), []);
});

test('rule34video limits categories to the selected source group and offset', async () => {
  function create() {
    const { api, source } = load('rule34video');
    source.catalog = async (group, offset) => ({
      groups: ['categories', 'other'].map(slug => ({ slug, name: slug })),
      total: 112, items: [{ n: 'Leaf', url: '/tags/' + group + '-' + offset + '/' }],
    });
    source.page = async path => {
      const doc = { path: new URL(path).pathname, querySelectorAll: () => [] };
      return { doc };
    };
    source.cards = doc => [item(doc.path)];
    return api;
  }
  const root = await create().filterPanel({ genre: 'categories' });
  const group = row(root, 'genre').items.find(i => i.name.endsWith(' · other')).id;
  const groups = await create().filterPanel({ genre: group });
  const genre = row(groups, 'genre').items.find(i => i.name.endsWith('101–112')).id;
  const leaf = row(await create().filterPanel({ genre }), 'category').items[0].id;
  assert.deepEqual(ids(await create().category(arg([genre, leaf]))), ['/tags/other-100/']);
  assert.deepEqual(ids(await create().category(arg([group, leaf]))), []);
});

test('xlovecam resolves a real directory hierarchy without accepting raw addresses', async () => {
  const paths = [];
  function create() {
    const { api, source } = load('xlovecam');
    source.page = async path => {
      paths.push(path);
      return { online: {
        filter: { data: [10, 11].map(id => ({ id, title: 'Group ' + id,
          itemList: [{ title: 'Same', uri: '/en/models/g-' + id + '/' }],
        })) },
        performerList: { performerList: [item('entry')] },
      } };
    };
    source.item = x => x;
    return api;
  }
  const genre = row(await create().filterPanel(), 'genre').items.at(-1).id;
  const leaf = row(await create().filterPanel({ genre }), 'category').items[0].id;
  const result = await create().category(arg([genre, leaf]));
  assert.deepEqual(ids(result), ['entry']);
  assert.equal(paths.at(-1), '/en/models/g-11/');
  assert.deepEqual(ids(await create().category(arg([leaf]))), []);
  assert.deepEqual(ids(await create().category(arg([genre, 'popular|category=/en/models/unknown/']))), []);
  assert.ok(paths.every(x => x === '/en/' || x === '/en/models/g-11/'));
});

test('known category bookmarks and keyed IDs agree, expired options fail closed', async () => {
  const first = fixture('drama91');
  await first.api.category(arg({ sort: 'category|sort=new', category: 'category|category=manju' }));
  assert.deepEqual(first.calls[0].options, { category: 'manju', sort: 'new' });
  const { api, calls } = fixture('fyptt', undefined, () => [{ value: '/tiktok-alpha/', label: 'Alpha' }]);
  await api.category(arg(['categories|category=/tiktok-alpha/']));
  await api.category(arg(['categories|category=/tiktok-gone/']));
  assert.equal(calls.length, 1);
  assert.equal(calls[0].options.category, '/tiktok-alpha/');
});

test('reject address-shaped dynamic IDs even in returned metadata, including keyed values', async () => {
  const entries = ['//bad.invalid/', 'https://bad.invalid/', 'alpha'];
  const { api, calls } = fixture('eroasmr', undefined, () => entries.map(value => ({ value, label: 'Example' })));
  assert.equal(row(await api.filterPanel(), 'category').items.length, 1);
  for (const category of entries.slice(0, 2)) {
    assert.deepEqual(ids(await api.category(arg({ category }))), []);
  }
  assert.deepEqual(ids(await api.category(arg(false))), []);
  assert.equal(calls.length, 0);
});

test('empty or default-only dynamic catalogs do not present a meaningless row', async () => {
  for (const choices of [[], [{ value: 'female', label: 'Default' }]]) {
    const { api } = fixture('cam4', undefined, () => choices);
    assert.equal((await api.filterPanel()).rows.length, 0);
  }
});

test('continuation stops when the source repeats a cursor or returns only previously seen results', async () => {
  const storage = new Map();
  const { api } = fixture('thumbzilla', storage, dynamic, (_, req) => ({
    items: [item(String(req.page))], hasNext: true, cursor: 'same',
  }));
  const first = await api.category(arg([]));
  const last = await api.category(arg([], { page: 2, sessionId: first.sessionId }));
  assert.deepEqual(ids(last), ['2']);
  assert.equal(last.hasMore, false);
  assert.equal(last.nextCursor, undefined);
});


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
