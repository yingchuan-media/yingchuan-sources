import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';

const bundle = JSON.parse(readFileSync(new URL('../plugins/music-bilibili.ycplugin', import.meta.url), 'utf8'));
const { manifest } = bundle;
const bvid = 'BV1xx411c7mD';
const searchPath = '/x/web-interface/wbi/search/type';
const playPath = '/x/player/wbi/playurl';
const cover = 'https://i0.hdslb.com/bfs/archive/cover.jpg';
const audioUrl = 'https://audio.bilivideo.com/synthetic.m4s';
const video = {
  bvid, aid: 101, cid: 201, title: '合辑', pic: cover, owner: { name: '作者' },
  pages: [
    { cid: 201, page: 1, part: '上篇', duration: 65 },
    { cid: 202, page: 2, part: '下篇', duration: 150 },
  ],
};

function loadPlugin(respond, profile = { isLogin: false }) {
  const storage = new Map();
  const host = {
    error: (code, message) => Object.assign(new Error(message), { code }),
    crypto: { md5: s => createHash('md5').update(String(s)).digest('hex') },
    cookies: { get: () => '', getAll: () => [] },
    storage: {
      get: k => storage.get(k) ?? null,
      set: (k, v) => storage.set(k, v),
      remove: k => storage.delete(k),
    },
    http: {
      async request(req) {
        const url = new URL(req.url);
        assert.equal(req.method || 'GET', 'GET');
        if (url.href === 'https://www.bilibili.com/') return { status: 200, body: '<html></html>' };
        assert.equal(url.origin, url.pathname.startsWith('/x/passport-login/') ?
          'https://passport.bilibili.com' : 'https://api.bilibili.com');
        const path = url.pathname;
        if (path === searchPath || path === playPath) {
          assert.match(url.searchParams.get('w_rid') || '', /^[a-f0-9]{32}$/);
          assert.match(url.searchParams.get('wts') || '', /^\d+$/);
        }
        let body;
        if (path === '/x/web-interface/nav') {
          const image = 'https://i0.hdslb.com/bfs/wbi/0123456789abcdef0123456789abcdef.png';
          body = { code: profile.isLogin ? 0 : -101, data: { ...profile, wbi_img: { img_url: image, sub_url: image } } };
        } else if (path === '/x/web-interface/view') {
          assert.equal(url.searchParams.get('bvid'), bvid);
          body = { code: 0, data: video };
        } else {
          body = respond(path, url.searchParams);
        }
        return { status: 200, body: JSON.stringify(body) };
      },
    },
  };
  const code = bundle.files[manifest.entry].replace('export default', 'globalThis.api =');
  return vm.runInNewContext(code + '\napi', { host });
}

test('guest search cleans titles, normalizes covers and keeps the upstream page boundary', async () => {
  assert.equal(manifest.id, 'com.yingchuan.music.bilibili');
  assert.equal(manifest.type, 'music');
  const api = loadPlugin((path, params) => {
    assert.equal(path, searchPath);
    assert.equal(params.get('search_type'), 'video');
    assert.equal(params.get('tids'), '3');
    assert.equal(params.get('keyword'), '合唱 & 演奏');
    const page = Number(params.get('page'));
    return { code: 0, data: { page, numPages: 2, result: [
      { bvid, title: '<em class="keyword">合唱</em> &amp; 演奏', author: '作者',
        duration: '03:05', pic: cover.slice(6) },
      { bvid: '../invalid', title: '无效' },
    ] } };
  });
  const result = await api.search({ keyword: '合唱 & 演奏', page: 1 });
  assert.equal(result.items.length, 1);
  const [track] = result.items;
  assert.equal(track.id, bvid);
  assert.equal(track.title, '合唱 & 演奏');
  assert.equal(track.artist, '作者');
  assert.equal(track.duration, 185);
  assert.equal(track.cover, cover);
  assert.equal(result.hasMore, true);
  assert.equal((await api.search({ keyword: '合唱 & 演奏', page: 2 })).hasMore, false);
});

test('BV search and playlist detail preserve each part and playback selects its own CID', async () => {
  const api = loadPlugin((path, params) => {
    assert.equal(path, playPath);
    assert.equal(params.get('cid'), '202');
    const audio = [
      { id: 30216, bandwidth: 64000, codecs: 'mp4a.40.2', baseUrl: 'https://audio.bilivideo.com/low.m4s' },
      { id: 30280, bandwidth: 192000, codecs: 'mp4a.40.2',
        base_url: 'https://audio.bilivideo.com.invalid/original.m4s', backup_url: [audioUrl] },
    ];
    return { code: 0, data: { dash: { audio } } };
  });
  const { items } = await api.search({ keyword: bvid });
  const { tracks } = await api.playlistDetail({ id: bvid });
  assert.deepEqual(Array.from(items, t => t.duration), [65, 150]);
  assert.notEqual(items[0].id, items[1].id);
  assert.deepEqual(Array.from(items, t => t.id), Array.from(tracks, t => t.id));
  const link = 'https://www.bilibili.com/video/' + bvid + '/?p=2&from=test';
  assert.equal((await api.search({ keyword: link })).items[0].id, tracks[1].id);
  await assert.rejects(api.search({ keyword: link.replace('p=2', 'p=3') }), { code: 'E_NOT_FOUND' });
  await assert.rejects(api.play({ id: bvid + ':203' }), { code: 'E_NOT_FOUND' });
  const stream = await api.play({ id: tracks[1].id });
  assert.equal(stream.url, audioUrl);
  assert.ok(stream.quality);
  assert.match(stream.headers.Referer, /^https:\/\/www\.bilibili\.com\//);
  assert.ok(!Object.keys(stream.headers).some(key => key.toLowerCase() === 'cookie'));
});

test('rate limits surface as errors instead of empty search results', async () => {
  const api = loadPlugin(path => {
    assert.equal(path, searchPath);
    return { code: -352, message: '请求受限' };
  });
  await assert.rejects(api.search({ keyword: '演奏' }), { code: 'E_RATE_LIMIT' });
});

test('a video-only response never becomes an audio URL', async () => {
  let requestedCid;
  const api = loadPlugin((path, params) => {
    assert.equal(path, playPath);
    requestedCid = params.get('cid');
    const videoUrl = 'https://video.bilivideo.com/video.mp4';
    return { code: 0, data: { dash: { audio: [], video: [{ baseUrl: videoUrl }] }, durl: [{ url: videoUrl }] } };
  });
  await assert.rejects(api.play({ id: bvid }), { code: /^E_/ });
  assert.equal(requestedCid, '201');
});

test('charts, new songs and collection search keep the original video identity', async () => {
  const api = loadPlugin((path, params) => {
    if (path === '/x/web-interface/ranking/v2') {
      assert.equal(params.get('rid'), '1003');
      return { code: 0, data: { list: [video, video] } };
    }
    if (path === '/x/centralization/interface/new/music') {
      return { code: 0, data: { list: [{ bvid, music_title: '新作', author: '乐团', cover }] } };
    }
    assert.equal(path, searchPath);
    assert.equal(params.get('keyword'), '钢琴 合集');
    return { code: 0, data: { result: [video], numPages: 1 } };
  });
  for (const name of manifest.capabilities) assert.equal(typeof api[name], 'function', name);
  const [chart] = (await api.charts()).items;
  assert.deepEqual(Array.from(chart.tracks, t => t.id), [bvid]);
  const [song] = (await api.newSongs({ limit: 1 })).items;
  assert.deepEqual([song.id, song.title, song.artist, song.cover], [bvid, '新作', '乐团', cover]);
  assert.equal((await api.album({ id: song.albumId })).tracks.length, 2);
  const [playlist] = (await api.searchPlaylists({ keyword: '钢琴' })).items;
  assert.equal(playlist.id, bvid);
  assert.equal((await api.playlistDetail(playlist)).tracks.length, 2);
});

test('a small client page can span two server pages without skipping tracks', async () => {
  const ids = Array.from({ length: 30 }, (_, i) => 'BV1xx411c7' + String(i).padStart(2, '0'));
  const api = loadPlugin((path, params) => {
    assert.equal(path, searchPath);
    const page = Number(params.get('page'));
    const result = ids.slice((page - 1) * 20, page * 20).map(bvid => ({ ...video, bvid }));
    return { code: 0, data: { result, numPages: 2 } };
  });
  const all = [];
  for (let page = 1; page <= 2; page++) {
    const { items, hasMore } = await api.search({ keyword: '器乐', limit: 15, page });
    all.push(...items.map(t => t.id));
    assert.equal(hasMore, page === 1);
  }
  assert.deepEqual(all, ids);
});

test('only offered audio qualities are selected and preview status survives', async () => {
  const flac = 'https://lossless.bilivideo.cn/test.m4s';
  const api = loadPlugin(path => {
    assert.equal(path, playPath);
    return { code: 0, data: { is_preview: 1, dash: {
      flac: { audio: { baseUrl: flac } },
      audio: [
        { id: 30280, baseUrl: audioUrl },
        { id: 30232, baseUrl: audioUrl + '?standard' },
        { bandwidth: 999999, baseUrl: 'https://a.bilivideo.com@other.invalid/test' },
      ],
    } } };
  });
  const high = await api.play({ id: bvid, quality: 'high' });
  assert.equal(high.url, audioUrl);
  assert.equal(high.entitlement, 'preview');
  assert.equal((await api.play({ id: bvid, quality: 'standard' })).url, audioUrl + '?standard');
  assert.equal((await api.play({ id: bvid, quality: 'lossless' })).url, flac);
  await assert.rejects(loadPlugin(() => ({ code: -10403 })).play({ id: bvid }), { code: 'E_PERMISSION' });
});

test('QR confirmation checks the account and its read-only folders page through videos', async () => {
  const token = 'synthetic-qr-token';
  const poll = [86101, 86090, 0];
  const api = loadPlugin((path, params) => {
    if (path.endsWith('/qrcode/generate')) {
      return { code: 0, data: { qrcode_key: token, url: 'https://passport.bilibili.com/fixture' } };
    }
    if (path.endsWith('/qrcode/poll')) {
      assert.equal(params.get('qrcode_key'), token);
      return { code: 0, data: { code: poll.shift() } };
    }
    if (path === '/x/v3/fav/folder/created/list-all') {
      assert.equal(params.get('up_mid'), '931');
      return { code: 0, data: { list: [{ id: 71, title: '我的合集', media_count: 3, cover }] } };
    }
    assert.equal(path, '/x/v3/fav/resource/list');
    assert.equal(params.get('media_id'), '71');
    const first = params.get('pn') === '1';
    const medias = first ? [{ ...video, type: 2, attr: 1 }, { ...video, type: 12 }] :
      [{ type: 2, bvid, title: '收藏曲', upper: { name: '作者' }, cover }];
    return { code: 0, data: { info: { title: '我的合集' }, has_more: first, medias } };
  }, { mid: 931, isLogin: true, uname: '用户' });
  const qr = await api.authQrStart();
  for (const status of ['waiting', 'scanned', 'confirmed']) assert.equal((await api.authQrPoll(qr)).status, status);
  const [folder] = (await api.accountPlaylists()).items;
  const { tracks } = await api.playlistDetail(folder);
  assert.deepEqual(Array.from(tracks, t => t.id), [bvid]);
  assert.equal(tracks[0].artist, '作者');
  assert.equal(api.accountMusicWrite, undefined);
  await assert.rejects(loadPlugin().accountPlaylists(), { code: 'E_LOGIN_REQUIRED' });
});
