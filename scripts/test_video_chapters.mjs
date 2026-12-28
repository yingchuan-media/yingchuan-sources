import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

function loadPlugin(relPath, hostOverrides = {}) {
  const raw = JSON.parse(readFileSync(new URL(relPath, import.meta.url), 'utf8'));
  const code = raw.files[raw.manifest.entry].replace('export default', 'return');
  const storage = new Map();
  const host = {
    error: (codeStr, message) => Object.assign(new Error(message), { code: codeStr }),
    crypto: { md5: () => '0123456789abcdef0123456789abcdef' },
    storage: {
      get: (k) => storage.get(k),
      set: (k, v) => storage.set(k, v),
      remove: (k) => storage.delete(k),
    },
    cookie: { get: () => '', set: () => {} },
    has: () => true,
    ...hostOverrides,
  };
  return { manifest: raw.manifest, api: new Function('host', code)(host), storage };
}

test('Bilibili play() extracts chapters from /x/player/wbi/v2 view_points even when need_login_subtitle is true', async () => {
  const { api } = loadPlugin('../plugins/video-bilibili.ycplugin', {
    http: {
      async get(url) {
        if (url.includes('/x/web-interface/nav')) {
          return {
            status: 200,
            body: JSON.stringify({
              code: 0,
              data: {
                wbi_img: {
                  img_url: 'https://i0.hdslb.com/bfs/wbi/7cd084941338484aae1ad9425b84077c.png',
                  sub_url: 'https://i0.hdslb.com/bfs/wbi/4932caff0ff746eab6f01bf08b70ac45.png',
                },
              },
            }),
          };
        }
        if (url.includes('/x/frontend/finger/spi')) {
          return { status: 200, body: JSON.stringify({ code: 0, data: { b_3: 'BUVID3_DEMO' } }) };
        }
        if (url.includes('/x/player/wbi/playurl')) {
          return {
            status: 200,
            body: JSON.stringify({
              code: 0,
              data: {
                quality: 80,
                durl: [{ url: 'https://upos-sz-mirrorcos.bilivideo.com/upgcxcode/demo.mp4' }],
              },
            }),
          };
        }
        if (url.includes('/x/player/wbi/v2')) {
          return {
            status: 200,
            body: JSON.stringify({
              code: 0,
              data: {
                bvid: 'BV1BvCXz3Evi',
                cid: 123456,
                need_login_subtitle: true,
                view_points: [
                  { type: 2, from: 0, to: 77, content: '视频开场' },
                  { type: 2, from: 77, to: 469, content: '3000-4000元配置' },
                  { type: 2, from: 469, to: 733, content: '总结推荐' },
                ],
                subtitle: { subtitles: [] },
              },
            }),
          };
        }
        throw new Error('Unexpected URL: ' + url);
      },
    },
  });

  const res = await api.play({ id: 'BV1BvCXz3Evi', episodeId: 'BV1BvCXz3Evi:123456' });
  assert.ok(Array.isArray(res.streams) && res.streams.length > 0);
  assert.deepEqual(res.chapters, [
    { title: '视频开场', startMs: 0, endMs: 77000 },
    { title: '3000-4000元配置', startMs: 77000, endMs: 469000 },
    { title: '总结推荐', startMs: 469000, endMs: 733000 },
  ]);
});

test('Douyin category() & play() preserve chapter_list timestamps, endMs, and detail', async () => {
  const { api } = loadPlugin('../plugins/video-douyin.ycplugin', {
    http: {
      async request(opts) {
        if (opts.url.includes('ttwid')) {
          return { status: 200, headers: { 'set-cookie': 'ttwid=mock_ttwid; Path=/' }, body: '{}' };
        }
        if (opts.url.includes('/aweme/v2/web/module/feed/')) {
          return {
            status: 200,
            headers: {},
            body: JSON.stringify({
              status_code: 0,
              has_more: 1,
              aweme_list: [
                {
                  aweme_id: '7716175981639208230',
                  desc: '亚马逊河探索',
                  create_time: 1700000000,
                  author: { nickname: '探索频道', sec_uid: 'sec_demo' },
                  statistics: { digg_count: 12000 },
                  video: {
                    duration: 420000,
                    cover: { url_list: ['https://p3.douyinpic.com/cover.jpg'] },
                    play_addr: { url_list: ['https://v26.douyinvod.com/demo.mp4'] },
                  },
                  chapter_list: [
                    { desc: '雨季影响', timestamp: 316000, detail: '河水淹没森林' },
                    { desc: '引言', timestamp: 4000, detail: '' },
                    { desc: '亚马逊河概况', timestamp: 64000, detail: '最大径流量' },
                  ],
                },
              ],
            }),
          };
        }
        throw new Error('Unexpected URL: ' + opts.url);
      },
    },
  });

  const cat = await api.category({ id: 'pick:300213', page: 1 });
  assert.equal(cat.items.length, 1);
  const playRes = await api.play({ id: '7716175981639208230', episodeId: '7716175981639208230' });
  assert.ok(playRes.streams.length > 0);
  assert.deepEqual(playRes.chapters, [
    { title: '引言', startMs: 4000, endMs: 64000 },
    { title: '亚马逊河概况', startMs: 64000, endMs: 316000, detail: '最大径流量' },
    { title: '雨季影响', startMs: 316000, endMs: 420000, detail: '河水淹没森林' },
  ]);
});
