import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';

function plugin(name, respond, storage = new Map()) {
  const path = new URL('../plugins/' + name + '.ycplugin', import.meta.url);
  const {manifest, files} = JSON.parse(readFileSync(path, 'utf8'));
  const host = {
    error: (code, message) => Object.assign(new Error(message), {code}),
    storage,
    codec: {base64Decode: s => new TextDecoder('utf8', {fatal: true}).decode(Buffer.from(s, 'base64'))},
    http: {async get(url, opts = {}) {
      const u = new URL(url);
      assert.equal(u.protocol, 'https:');
      assert.ok(manifest.permissions.http.includes(u.hostname));
      const value = respond(u);
      if (typeof value === 'number') return {status: value, body: '{bad'};
      const text = typeof value === 'string' ? value : JSON.stringify(value);
      return {status: 200, body: opts.responseType === 'base64' ? Buffer.from(text).toString('base64') : text};
    }}
  };
  return Function('host', files[manifest.entry].replace('export default', 'return'))(host);
}

const parseError = {code: 'E_PARSE', message: /\S/};
const empty = {items: [], page: 1, hasMore: false};
const first = 'https://s-file-1.ykt.cbern.com.cn/zxx/ndrs/part1.json';
const second = 'https://s-file-2.ykt.cbern.com.cn/zxx/ndrs/part2.json';
const book = n => ({
  id: '00000000-0000-0000-0000-' + String(n).padStart(12, '0'),
  status: 'ONLINE', title: '合成分册' + n,
  custom_properties: {preview: {Slide1: 'https://r1-ndr.ykt.cbern.com.cn/synthetic/1.jpg'}}
});

for (const name of ['comic-smartedu', 'video-smartedu']) {
  test(name + ' rejects bad version data without replacing or refreshing a cached catalogue', async () => {
    const store = new Map();
    let version = {urls: [first], module_version: 1};
    const api = plugin(name, url => {
      if (url.pathname.endsWith('/data_version.json')) return version;
      assert.equal(url.href, first);
      return [book(1)];
    }, store);
    const original = await api.category({id: 'all'});
    store.get('catalog').updated = 0;
    const before = structuredClone(store.get('catalog'));
    for (version of [{module_version: 1}, {urls: null}, null, [], '{', ...[
      [], {}, false, 1, '', '  ', [null], [[first]], [first, null], first + ','
    ].map(urls => ({urls}))]) {
      await assert.rejects(api.category({id: 'all'}), parseError);
      assert.deepEqual(store.get('catalog'), before);
    }
    version = {urls: first, module_version: 1};
    assert.deepEqual(await api.category({id: 'all'}), original);
    assert.ok(store.get('catalog').updated > 0);
    assert.deepEqual(await api.category({page: 2}), {...empty, page: 2});
  });

  test(name + ' accepts both URL formats, keeps good rows and discards incomplete refreshes', async () => {
    const store = new Map();
    let version = {urls: first + ', ' + second};
    let part = [book(2)];
    const api = plugin(name, url => {
      if (url.pathname.endsWith('/data_version.json')) return version;
      if (url.href === first) return [null, book(1), 7, 'a,]"', [book(5)], {}, {...book(3), title: {}}];
      assert.equal(url.href, second);
      return part;
    }, store);
    const ids = async () => (await api.category({id: 'all'})).items.map(i => i.id);
    assert.deepEqual(await ids(), [book(1).id, book(2).id]);
    store.get('catalog').updated = 0;
    const before = structuredClone(store.get('catalog'));
    version = {urls: [first, second], module_version: 2};
    for (part of [null, {}, '[{bad}]', '[null,]', '[,{}]', '[{}] trailing', '[{}']) {
      await assert.rejects(ids(), parseError);
      assert.deepEqual(store.get('catalog'), before);
    }
    part = [book(1), null, {...book(4), tag_list: [null, {tag_dimension_id: 'zxxxk', tag_name: '语文'}]}];
    assert.deepEqual(await ids(), [book(1).id, book(4).id]);
    assert.deepEqual((await api.category({id: '2:语文'})).items.map(i => i.id), [book(4).id]);
  });
}

const article = digit => '20250101/' + digit.repeat(32);
const link = digit => '/video/' + article(digit) + '/c.html';

for (const [name, id, wrap, bad] of [
  ['video-ccctalks', 'demo', events => ({events}), [[], {}, {events: null}, {events: {}}, {events: '[]'}]],
  ['video-xinhua', 'm0', rows => rows, [{}, {items: []}, {list: null}, false, '"[]"']]
]) {
  test(name + ' distinguishes an empty page from invalid data and recovers on the next request', async () => {
    let body = wrap([]);
    const api = plugin(name, () => body);
    assert.deepEqual(await api.category({id}), empty);
    for (body of [...bad, null, '{']) await assert.rejects(api.category({id}), parseError);
    body = wrap([null]);
    assert.deepEqual(await api.category({id}), empty);
    body = wrap([{guid: 'demo', publishUrl: link('a'), title: '合成标题'}]);
    assert.equal((await api.category({id})).items[0].title, '合成标题');
  });
}

test('CCC filters malformed conferences and events before sorting, searching and paging', async () => {
  let conferences = [null, {}, {acronym: 'old', title: '旧会议', event_last_released_at: '2024'},
    {acronym: 'demo', title: '新会议', event_last_released_at: '2025'}];
  const events = [{guid: 'a', title: '第一场'}, null, 7, {}, {guid: '\ud800', title: '异常'},
    {guid: 'c', title: {}}, {guid: 'b ', title: '第二场'}, {guid: 'a', title: '重复'}];
  const api = plugin('video-ccctalks', url => {
    if (url.pathname === '/public/conferences') return {conferences};
    assert.equal(url.pathname, '/public/conferences/demo');
    return {events};
  });
  const result = await api.category({id: 'demo'});
  assert.deepEqual(result.items.map(i => i.id), ['a', 'b%20']);
  assert.deepEqual((await api.home()).categories.map(c => c.id), ['demo', 'old']);
  assert.deepEqual((await api.search({keyword: '第二'})).items.map(i => i.id), ['b%20']);
  conferences = null;
  await assert.rejects(api.category({id: 'all'}), parseError);
  conferences = [];
  assert.deepEqual(await api.category({id: 'all'}), empty);
});

test('Xinhua keeps valid current and legacy articles, ignores null, bad links and posters', async () => {
  const legacy = 'video/2018-01/01/c_1234567.htm';
  const rows = [{title: '一', publishUrl: link('a')}, null, false, {}, {title: '坏链接', publishUrl: {}},
    {title: {}, publishUrl: link('b')}, {title: '海报', publishUrl: link('c'), content: '<p><img src="/a"></p>'},
    {showTitle: '二', publishUrl: 'http://www.xinhuanet.com/' + legacy, titleImages: [{imageUrl: 1}]}];
  const api = plugin('video-xinhua', () => rows);
  const result = await api.category({id: 'm0'});
  assert.deepEqual(result.items.map(i => [i.id, i.title]), [[article('a'), '一'], ['www.xinhuanet.com:' + legacy, '二']]);
});

test('Xinhua JSONP validates the list, skips malformed records and preserves server pagination', async () => {
  let body;
  const api = plugin('video-xinhua', () => 'cb(' + JSON.stringify(body) + ');');
  for (body of [null, {}, {status: 0, data: {list: {}}}]) {
    await assert.rejects(api.category({id: 'vlog'}), parseError);
  }
  body = {status: 0, totalnum: '25', data: {list: [null, {LinkUrl: {}, Title: '坏链接'},
    {LinkUrl: link('a'), Title: '甲'}, {LinkUrl: link('b'), Title: '乙'}]}};
  const page = await api.category({id: 'vlog'});
  assert.deepEqual(page.items.map(i => i.id), [article('a'), article('b')]);
  assert.equal(page.hasMore, true);
});

for (const name of ['comic-smartedu', 'video-smartedu', 'video-ccctalks', 'video-xinhua']) {
  test(name + ' home classifies malformed, empty and null responses and recovers', async () => {
    const store = new Map();
    const smart = name.endsWith('-smartedu');
    const meeting = {conferences: [{acronym: 'demo', title: '合成会议'}]};
    let body;
    const api = plugin(name, url => body(url), store);
    for (const bad of ['{bad', '', 'null', '{}']) {
      body = () => bad;
      await assert.rejects(api.home(), parseError);
      if (name === 'video-ccctalks') {
        body = url => url.pathname.endsWith('/conferences') ? meeting : bad;
        await assert.rejects(api.home(), parseError);
      }
    }
    body = () => 403;
    await assert.rejects(api.home(), {code: smart ? 'E_PERMISSION' : 'E_HTTP'});
    assert.equal(store.size, 0);

    body = url => {
      if (smart) return url.href === first ? [book(1)] : {urls: [first]};
      if (name === 'video-ccctalks') {
        return url.pathname.endsWith('/conferences') ? meeting : {events: [{guid: 'demo', title: '合成演讲'}]};
      }
      return '<a href="' + link('a') + '">合成新闻</a>';
    };
    const result = await api.home();
    assert.equal(result.items.length, 1);
    assert.ok(result.categories.length);
  });
}
