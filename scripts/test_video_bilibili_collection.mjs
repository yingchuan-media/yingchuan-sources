import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const here = 'BV1ab3cd4EFG';
const next = 'BV2ab3cd4EFG';
const last = 'BV3ab3cd4EFG';
const post = {bvid: here, title: '视频一', owner: {mid: 17, name: '作者'}, aid: 23,
  pages: [{cid: 21, part: '上'}, {cid: 22, part: '下'}]};

function source(view, others = []) {
  const {files, manifest} = JSON.parse(readFileSync(new URL('../plugins/video-bilibili.ycplugin', import.meta.url)));
  const calls = [];
  const storage = new Map([['bili_anon_v1', {key: 'a'.repeat(32), exp: Date.now() + 60000}]]);
  const host = {
    crypto: {md5: () => 'fixture'},
    storage: {get: k => storage.get(k), set: (k, v) => storage.set(k, v), remove: k => storage.delete(k)},
    error: (code, message) => Object.assign(new Error(message), {code}),
    http: {get: async url => {
      const u = new URL(url);
      calls.push(u.pathname);
      assert.equal(u.hostname, 'api.bilibili.com');
      const data = u.pathname === '/x/web-interface/view' ? view :
        u.pathname === '/x/web-interface/archive/related' ? others :
        u.pathname === '/x/web-interface/popular' ? {list: others, no_more: true} : null;
      assert.notEqual(data, null, u.pathname);
      return {status: 200, body: JSON.stringify({data, code: 0})};
    }},
  };
  const ctx = vm.createContext({host}, {codeGeneration: {strings: false, wasm: false}});
  vm.runInContext(files[manifest.entry].replace('export default', 'globalThis.plugin ='), ctx, {timeout: 1000});
  return {plugin: ctx.plugin, calls};
}

test('B站 distinguishes charging-only content from a paid season, an entitlement and a title', async () => {
  const rows = [
    {...post, is_upower_exclusive: true, is_upower_play: true},
    {...post, bvid: next, is_charging_arc: 1},
    {...post, bvid: last, badge: {text: '充电专属'}},
    {...post, bvid: 'BV4ab3cd4EFG', title: '充电专属 评测', rights: {pay: 1}, is_chargeable_season: true},
    {...post, bvid: 'BV5ab3cd4EFG', is_upower_exclusive: 'false', is_upower_play: true},
  ];
  const {plugin, calls} = source(post, rows);
  const page = await plugin.category({id: 'popular', page: 1});
  assert.deepEqual(Array.from(page.items, item => item.badges?.[0]), ['充电专属', '充电专属', '充电专属', undefined, undefined]);
  assert.deepEqual(calls, ['/x/web-interface/popular']);
});

test('B站 keeps charging markers on detail and recommendations without additional requests', async () => {
  const {plugin, calls} = source({...post, is_upower_exclusive: true}, [{...post, bvid: next, is_charging_arc: '1'}]);
  const d = await plugin.detail({id: here});
  assert.equal(d.badges?.[0], '充电专属');
  assert.equal(d.recommendations[0].badges?.[0], '充电专属');
  assert.equal(d.lines[0].episodes.length, 2);
  assert.deepEqual(calls, ['/x/web-interface/view', '/x/web-interface/archive/related']);
});

test('a collection keeps the source order and the full list, separate from the current parts', async () => {
  const members = Array.from({length: 72}, (_, index) => {
    const bvid = 'BV' + String(index + 1).replaceAll('0', 'z').padStart(10, 'a');
    return {bvid, title: '第' + (72 - index) + '讲', arc: {duration: 120}};
  });
  members[71] = {bvid: here, title: '当前视频'};
  const section = {title: '专题', episodes: [
    {bvid: next, title: '第二篇', arc: {duration: 65, pic: '//i0.hdslb.com/example.jpg', is_charging_arc: true}},
    {bvid: next, title: '同一 BV 的另一 P'},
    {bvid: 'bad'}, null, {bvid: last, title: '无效广告', is_ad: true},
  ]};
  const view = {...post, is_upower_exclusive: true, ugc_season: {
    id: 8, title: '作品精选', mid: 17, sections: [section, {title: '正片', episodes: members}],
  }};
  const {plugin, calls} = source(view, [{...post, bvid: last}]);
  const d = await plugin.detail({id: here});
  assert.equal(d.videoCollection.title, '作品精选');
  const [a, b] = d.videoCollection.sections;
  assert.equal(a.title, '专题');
  assert.deepEqual(Array.from(a.items, x => x.id), [next]);
  assert.equal(a.items[0].cover, 'https://i0.hdslb.com/example.jpg');
  assert.equal(a.items[0].duration, '1:05');
  assert.equal(a.items[0].badges[0], '充电专属');
  assert.deepEqual(Array.from(b.items, x => x.id), members.map(x => x.bvid));
  assert.equal(b.items[71].badges[0], '充电专属');
  assert.deepEqual(Array.from(d.lines[0].episodes, x => x.id), [here + ':21', here + ':22']);
  assert.deepEqual(Array.from(d.recommendations, x => x.id), [last]);
  assert.deepEqual(calls, ['/x/web-interface/view', '/x/web-interface/archive/related']);
});

test('orphaned, malformed or foreign collections do not replace valid parts', async () => {
  const a = {bvid: here, title: '本篇'};
  const b = {bvid: next, title: '下一篇'};
  for (const [mid, episodes] of [[17, null], [17, [a]], [17, [b]], [18, [a, b]]]) {
    const {plugin} = source({...post, ugc_season: {id: 7, title: '专题', mid, sections: [{episodes}]}});
    const d = await plugin.detail({id: here});
    assert.equal(d.videoCollection, undefined);
    assert.equal(d.lines[0].episodes.length, 2);
  }
});
