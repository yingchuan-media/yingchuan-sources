import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';

const bundlePath = new URL('../plugins/music-netease.ycplugin', import.meta.url);
const bundle = JSON.parse(readFileSync(bundlePath, 'utf8'));

function createHarness(handler, { cookies = {}, storage = new Map() } = {}) {
  const calls = [];
  const payloads = [];
  const jar = new Map();
  for (const [hostName, map] of Object.entries(cookies)) {
    jar.set(hostName, { ...map });
  }
  const host = {
    error: (code, message) => Object.assign(new Error(message), { code }),
    log() {},
    storage: {
      get: k => storage.get(k),
      set: (k, v) => storage.set(k, v),
      remove: k => storage.delete(k),
    },
    cookie: {
      get: (url, name) => {
        const h = new URL(url).hostname;
        const m = jar.get(h) || {};
        return name ? (m[name] || '') : { ...m };
      },
      set: (url, name, value) => {
        const h = new URL(url).hostname;
        const m = jar.get(h) || {};
        m[name] = String(value);
        jar.set(h, m);
      },
    },
    crypto: {
      md5: s => crypto.createHash('md5').update(String(s), 'utf8').digest('hex'),
      randomHex: n => crypto.randomBytes(n).toString('hex'),
      aes: ({ mode = 'cbc', op = 'encrypt', key, iv, data, out }) => {
        if (mode === 'cbc' && op === 'encrypt' && String(data).startsWith('{')) {
          payloads.push(JSON.parse(data));
        }
        const alg = mode === 'ecb' ? 'aes-128-ecb' : 'aes-128-cbc';
        const keyBuf = Buffer.from(String(key), 'utf8');
        const ivBuf = mode === 'ecb' ? null : Buffer.from(String(iv), 'utf8');
        const cipher = op === 'encrypt'
          ? crypto.createCipheriv(alg, keyBuf, ivBuf)
          : crypto.createDecipheriv(alg, keyBuf, ivBuf);
        const buf = Buffer.concat([cipher.update(String(data), 'utf8'), cipher.final()]);
        return buf.toString(out === 'hex' ? 'hex' : 'base64');
      },
    },
    http: {
      async request(req) {
        const url = new URL(req.url);
        const call = {
          method: req.method || 'GET',
          url,
          path: url.pathname,
          query: url.searchParams,
          headers: req.headers || {},
          cookies: req.cookies || {},
          body: req.body || '',
          redirect: req.redirect,
        };
        calls.push(call);
        const [status, body = {}, headers = {}] = await handler(call);
        return {
          status,
          url: url.href,
          headers,
          body: req.responseType === 'json' && typeof body === 'object' ? body : (typeof body === 'string' ? body : JSON.stringify(body)),
        };
      },
    },
  };
  const code = bundle.files[bundle.manifest.entry].replace('export default ', 'return ');
  const api = vm.runInNewContext('(function () {\n' + code + '\n})()', {
    host, URL, URLSearchParams, TextEncoder, TextDecoder, BigInt,
  });
  return { api, calls, jar, storage, payloads };
}

test('manifest capabilities match exported functions', () => {
  const { api } = createHarness(() => [200, {}]);
  for (const cap of bundle.manifest.capabilities) {
    assert.equal(typeof api[cap], 'function', `missing export: ${cap}`);
  }
});

test('search uses cloudsearch/pc with pagination, cover URLs, and accurate hasMore', async () => {
  const { api, calls } = createHarness(({ path, body }) => {
    assert.equal(path, '/api/cloudsearch/pc');
    const p = new URLSearchParams(body);
    assert.equal(p.get('type'), '1');
    const offset = Number(p.get('offset'));
    if (offset === 0) {
      return [200, {
        code: 200,
        result: {
          songCount: 3,
          songs: [
            { id: 101, name: 'Song 1', ar: [{ id: 1, name: 'A1' }], al: { id: 11, name: 'Al1', picUrl: 'http://p1.music.126.net/1.jpg' }, dt: 200000, fee: 0 },
            { id: 102, name: 'Song 2', ar: [{ id: 2, name: 'A2' }], al: { id: 12, name: 'Al2', picUrl: 'https://p2.music.126.net/2.jpg' }, dt: 180000, fee: 1 },
          ],
        },
      }];
    }
    return [200, {
      code: 200,
      result: {
        songCount: 3,
        songs: [
          { id: 103, name: 'Song 3', ar: [{ id: 3, name: 'A3' }], al: { id: 13, name: 'Al3', picUrl: 'https://p2.music.126.net/3.jpg' }, dt: 210000, fee: 8 },
        ],
      },
    }];
  });

  const p1 = await api.search({ keyword: 'test', page: 1, limit: 2 });
  assert.equal(p1.items.length, 2);
  assert.equal(p1.items[0].cover, 'https://p1.music.126.net/1.jpg');
  assert.equal(p1.items[0].entitlement, 'full');
  assert.equal(p1.items[1].entitlement, 'preview');
  assert.equal(p1.hasMore, true);

  const p2 = await api.search({ keyword: 'test', page: 2, limit: 2 });
  assert.deepEqual(Array.from(p2.items, t => t.id), ['103']);
  assert.equal(p2.hasMore, false);
  assert.equal(calls.length, 2);
});

test('searchPlaylists uses cloudsearch/pc type=1000 with creator and count metadata', async () => {
  const { api } = createHarness(({ path, body }) => {
    assert.equal(path, '/api/cloudsearch/pc');
    const p = new URLSearchParams(body);
    assert.equal(p.get('type'), '1000');
    return [200, {
      code: 200,
      result: {
        playlistCount: 1,
        playlists: [{
          id: 9988, name: '华语精选', coverImgUrl: 'http://p1.music.126.net/pl.jpg',
          trackCount: 88, playCount: 250000, creator: { nickname: '编辑部' },
        }],
      },
    }];
  });
  const res = await api.searchPlaylists({ keyword: '华语', page: 1, limit: 10 });
  assert.equal(res.items.length, 1);
  assert.equal(res.items[0].id, '9988');
  assert.equal(res.items[0].cover, 'https://p1.music.126.net/pl.jpg');
  assert.equal(res.items[0].playCountText, '25万');
  assert.equal(res.hasMore, false);
});

test('legacy playlist and artist discovery preserve search pages, tags and area filters', async () => {
  const { api, calls } = createHarness(({ path, query }) => {
    if (path === '/api/search/get/web') {
      assert.equal(query.get('s'), 'R&B');
      assert.equal(query.get('type'), '1000');
      assert.equal(query.get('limit'), '5');
      assert.equal(query.get('offset'), '10');
      return [200, { result: { playlists: [{ id: 42, name: '编辑精选' }], playlistCount: 11 } }];
    }
    if (path === '/api/playlist/hottags') {
      return [200, { tags: [{ playlistTag: { name: '小众乐队', category: 1 } }] }];
    }
    if (path === '/api/artist/list') {
      assert.equal(query.get('area'), '16');
      return [200, { artists: [{ id: 13, name: '歌手' }] }];
    }
    return [200, {}];
  });
  const page = await api.searchPlaylists({ keyword: 'R&B', page: 3, limit: 5 });
  assert.equal(page.items[0].id, '42');
  assert.equal(page.hasMore, false);
  const cats = await api.playlistCategories();
  assert.ok(cats.categories.some(c => c.name === '小众乐队' && c.group === '风格'));
  assert.equal((await api.artists({ area: 'kr' })).items[0].id, '13');
  assert.equal(calls.length, 6);
});

test('empty search pages and explicit denials do not trigger legacy discovery requests', async () => {
  for (const response of [{ result: { playlists: [] }, artists: [] }, { code: 403 }]) {
    const { api, calls } = createHarness(() => [200, response]);
    assert.equal((await api.searchPlaylists({ keyword: 'empty' })).items.length, 0);
    assert.equal((await api.artists()).items.length, 0);
    assert.deepEqual(calls.map(c => c.path), ['/api/cloudsearch/pc', '/api/v1/artist/list']);
  }
});

test('playlistDetail completes truncated v6 playlists via v3/song/detail in original trackIds order', async () => {
  const { api, calls } = createHarness(({ path, body }) => {
    if (path === '/api/v6/playlist/detail') {
      return [200, {
        code: 200,
        playlist: {
          id: 777,
          name: '大歌单',
          coverImgUrl: 'https://p1.music.126.net/cover.jpg',
          trackCount: 4,
          tracks: [
            { id: 10, name: 'Inline', ar: [{ id: 1, name: 'A' }], al: { id: 1, name: 'Al', picUrl: 'https://p1.music.126.net/10.jpg' }, dt: 190000 },
          ],
          trackIds: [{ id: 30 }, { id: 10 }, { id: 20 }, { id: 40 }],
        },
      }];
    }
    if (path === '/api/v3/song/detail') {
      const ids = JSON.parse(new URLSearchParams(body).get('c')).map(x => x.id);
      assert.deepEqual(ids, [30, 20, 40]);
      // Intentionally return out of order to verify reordering by trackIds
      return [200, {
        code: 200,
        songs: [40, 30, 20].map(id => ({
          id, name: 'Track ' + id, ar: [{ id: 2, name: 'B' }],
          al: { id: id, name: 'Al', picUrl: `https://p1.music.126.net/${id}.jpg` }, dt: 200000,
        })),
      }];
    }
    throw new Error('Unexpected path ' + path);
  });

  const detail = await api.playlistDetail({ id: '777' });
  assert.deepEqual(Array.from(detail.tracks, t => t.id), ['30', '10', '20', '40']);
  assert.equal(calls.length, 2);
});

test('charts reads toplist/detail and enriches short charts in a single batched song/detail call', async () => {
  const { api, calls } = createHarness(({ path, query, body }) => {
    if (path === '/api/toplist/detail') {
      return [200, {
        code: 200,
        list: [
          { id: 1, name: '飙升榜', updateFrequency: '每天更新', coverImgUrl: 'https://p1.music.126.net/c1.jpg' },
          { id: 2, name: '潜力榜', updateFrequency: '每周四更新', coverImgUrl: 'https://p1.music.126.net/c2.jpg' },
        ],
      }];
    }
    if (path === '/api/v6/playlist/detail') {
      const id = query.get('id');
      if (id === '1') {
        return [200, {
          playlist: {
            tracks: [{ id: 11, name: 'S11', ar: [{ name: 'A' }], al: { picUrl: 'https://p1.music.126.net/s11.jpg' }, dt: 180000 }],
            trackIds: [{ id: 11 }],
          },
        }];
      }
      return [200, {
        playlist: {
          tracks: [{ id: 21, name: 'S21', ar: [{ name: 'B' }], al: { picUrl: 'https://p1.music.126.net/s21.jpg' }, dt: 180000 }],
          trackIds: [{ id: 21 }, { id: 22 }],
        },
      }];
    }
    if (path === '/api/v3/song/detail') {
      const ids = JSON.parse(new URLSearchParams(body).get('c')).map(x => x.id);
      assert.deepEqual(ids, [22]);
      return [200, {
        songs: [{ id: 22, name: 'S22', ar: [{ name: 'C' }], al: { picUrl: 'https://p1.music.126.net/s22.jpg' }, dt: 180000 }],
      }];
    }
    throw new Error('Unexpected path ' + path);
  });

  const res = await api.charts({ limit: 2 });
  assert.equal(res.items.length, 2);
  assert.deepEqual(Array.from(res.items[1].tracks, t => t.id), ['21', '22']);
  assert.equal(calls.filter(c => c.path === '/api/v3/song/detail').length, 1);
});

test('playlistCategories, playlists(category), newSongs, newAlbums, and artists respect filters', async () => {
  const { api, calls } = createHarness(({ path, query, body }) => {
    if (path === '/api/playlist/catalogue') {
      return [200, {
        categories: { '0': '语种', '1': '风格' },
        sub: [
          { name: '全部', category: 0, hot: true },
          { name: '流行', category: 1, hot: true },
          { name: '华语', category: 0, hot: true },
          { name: '蓝调', category: 1, hot: false },
        ],
      }];
    }
    if (path === '/api/playlist/list') {
      const cat = query.get('cat');
      return [200, {
        playlists: [{ id: cat === '华语' ? 1 : 2, name: cat + '歌单', coverImgUrl: 'https://p1.music.126.net/p.jpg', trackCount: 20, playCount: 12000 }],
      }];
    }
    if (path === '/api/v1/discovery/new/songs') {
      const aid = query.get('areaId');
      return [200, {
        data: [{ id: Number(aid) + 100, name: 'New ' + aid, artists: [{ id: 1, name: 'S' }], album: { id: 1, name: 'Al', picUrl: 'https://p1.music.126.net/n.jpg' }, duration: 200000 }],
      }];
    }
    if (path === '/api/album/new') {
      const area = query.get('area');
      return [200, {
        albums: [{ id: 500, name: 'Alb ' + area, artists: [{ id: 9, name: 'Art' }], picUrl: 'https://p1.music.126.net/a.jpg', publishTime: 1735689600000, size: 10, company: 'Label', type: '专辑' }],
      }];
    }
    if (path === '/api/v1/artist/list') {
      const p = new URLSearchParams(body);
      return [200, {
        artists: [{ id: Number(p.get('area')) + 1000, name: 'Artist ' + p.get('area'), picUrl: 'https://p1.music.126.net/ar.jpg', musicSize: 80, albumSize: 8 }],
      }];
    }
    throw new Error('Unexpected path ' + path);
  });

  const cats = await api.playlistCategories();
  assert.deepEqual(Array.from(cats.categories, c => `${c.name}:${c.group}`), ['流行:风格', '华语:语种', '蓝调:风格']);

  const plZh = await api.playlists({ category: '华语', limit: 6 });
  const plPop = await api.playlists({ category: '流行', limit: 6 });
  assert.notEqual(plZh.items[0].id, plPop.items[0].id);

  const nsJp = await api.newSongs({ area: 'jp', limit: 5 });
  assert.equal(nsJp.items[0].id, '108');
  const naEn = await api.newAlbums({ area: 'en', limit: 5 });
  assert.equal(naEn.items[0].name, 'Alb EA');
  const arKr = await api.artists({ area: 'kr', limit: 5 });
  assert.equal(arKr.items[0].id, '1016');
  assert.equal(calls.find(c => c.path === '/api/v1/artist/list').method, 'POST');
});

test('artist uses head/info/get for real bio and loads up to 50 albums', async () => {
  const { api } = createHarness(({ path, query }) => {
    if (path === '/api/v1/artist/6452') {
      return [200, {
        artist: { id: 6452, name: '周杰伦', briefDesc: '', picUrl: 'https://p1.music.126.net/old.jpg' },
        hotSongs: [{ id: 1, name: '晴天', ar: [{ id: 6452, name: '周杰伦' }], al: { id: 10, name: '叶惠美', picUrl: 'https://p1.music.126.net/10.jpg' }, dt: 269000 }],
      }];
    }
    if (path === '/api/artist/head/info/get') {
      return [200, {
        data: { artist: { id: 6452, name: '周杰伦', avatar: 'https://p1.music.126.net/avatar.jpg', briefDesc: '华语流行男歌手' } },
      }];
    }
    if (path === '/api/artist/albums/6452') {
      assert.equal(query.get('limit'), '50');
      return [200, { hotAlbums: [{ id: 10, name: '叶惠美', picUrl: 'https://p1.music.126.net/10.jpg', publishTime: 1059609600000, size: 11 }] }];
    }
    throw new Error('Unexpected path ' + path);
  });

  const detail = await api.artist({ id: '6452', name: '周杰伦' });
  assert.equal(detail.bio, '华语流行男歌手');
  assert.equal(detail.cover, 'https://p1.music.126.net/avatar.jpg');
  assert.equal(detail.albums.length, 1);
  assert.equal(detail.albums[0].yearText, '2003');
});

test('authQrPoll absorbs body cookie on 803 and accountProfile preserves cache on network error', async () => {
  let profileMode = 'ok';
  const { api, jar, storage } = createHarness(({ path, url }) => {
    if (path === '/api/login/qrcode/unikey') {
      assert.equal(url.hostname, 'interface.music.163.com');
      return [200, { code: 200, unikey: 'qr-key-1' }];
    }
    if (path === '/api/login/qrcode/client/login') {
      return [200, { code: 803, cookie: 'MUSIC_U=tok_123;;__csrf=csrf_456; Path=/' }];
    }
    if (path.endsWith('/nuser/account/get')) {
      if (profileMode === 'ok') return [200, { code: 200, profile: { userId: 42, nickname: 'Tester', avatarUrl: 'http://p1.music.126.net/u.jpg', vipType: 11 } }];
      if (profileMode === 'neterr') throw new Error('timeout');
      return [200, { code: 200, profile: null }];
    }
    if (path === '/api/user/playlist') {
      return [200, {
        playlist: [
          { id: 2, name: '普通歌单', specialType: 0, trackCount: 10, coverImgUrl: 'https://p1.music.126.net/2.jpg', subscribed: true },
          { id: 1, name: '我喜欢的音乐', specialType: 5, trackCount: 99, coverImgUrl: 'https://p1.music.126.net/1.jpg', subscribed: false },
        ],
      }];
    }
    throw new Error('Unexpected path ' + path);
  });

  const qr = await api.authQrStart();
  assert.equal(qr.token, 'qr-key-1');
  const poll = await api.authQrPoll({ token: qr.token });
  assert.equal(poll.status, 'confirmed');
  assert.equal(jar.get('music.163.com').MUSIC_U, 'tok_123');
  assert.equal(jar.get('music.163.com').__csrf, 'csrf_456');

  const prof = await api.accountProfile();
  assert.equal(prof.loggedIn, true);
  assert.equal(storage.get('ne_uid'), '42');
  assert.equal(storage.get('ne_vip'), '1');

  const pls = await api.accountPlaylists();
  assert.deepEqual(Array.from(pls.items, p => p.id), ['1', '2']);

  profileMode = 'neterr';
  const netRes = await api.accountProfile();
  assert.equal(netRes.loggedIn, false);
  assert.equal(storage.get('ne_uid'), '42');

  profileMode = 'loggedout';
  const outRes = await api.accountProfile();
  assert.equal(outRes.loggedIn, false);
  assert.equal(storage.get('ne_uid'), undefined);
});

test('daily falls back to weapi when eapi returns empty for a logged-in session', async () => {
  const { api, calls } = createHarness(({ path, body }) => {
    if (path === '/eapi/v3/discovery/recommend/songs') return [200, { code: 200, data: { dailySongs: [] } }];
    if (path === '/weapi/v1/discovery/recommend/songs') {
      const p = new URLSearchParams(body);
      assert.ok(p.get('params').length > 20);
      assert.equal(p.get('encSecKey').length, 256);
      return [200, {
        code: 200,
        data: { dailySongs: [{ id: 88, name: 'Daily Weapi', ar: [{ name: 'A' }], al: { picUrl: 'https://p1.music.126.net/d.jpg' }, dt: 200000 }] },
      }];
    }
    throw new Error('Unexpected path ' + path);
  }, { cookies: { 'music.163.com': { MUSIC_U: 'tok_1' } }, storage: new Map([['ne_vip', '0'], ['ne_uid', '1']]) });

  const daily = await api.daily({ limit: 10 });
  assert.equal(daily.personalized, true);
  assert.deepEqual(Array.from(daily.items, t => t.id), ['88']);
  assert.ok(calls.some(c => c.path === '/weapi/v1/discovery/recommend/songs'));
});

test('play distinguishes transport failure from explicit unavailable response and marks trials as preview', async () => {
  const netFail = createHarness(() => { throw new Error('ECONNRESET'); });
  await assert.rejects(netFail.api.play({ id: '123', quality: 'standard' }), { code: 'E_NETWORK' });

  const noCopy = createHarness(({ path }) => {
    if (path.includes('/player/url/v1')) return [200, { code: 200, data: [{ id: 123, url: null, code: -110 }] }];
    return [302, '', { location: 'https://music.163.com/404' }];
  });
  const emptyRes = await noCopy.api.play({ id: '123', quality: 'standard' });
  assert.deepEqual({ ...emptyRes }, {});

  const trial = createHarness(() => [200, {
    code: 200,
    data: [{ id: 123, url: 'https://m7.music.126.net/t.mp3', br: 128000, type: 'mp3', level: 'standard', freeTrialInfo: { start: 0, end: 45 } }],
  }]);
  const trialRes = await trial.api.play({ id: '123', quality: 'standard' });
  assert.equal(trialRes.entitlement, 'preview');
  assert.match(trialRes.quality, /45s试听/);
});

test('podcasts and podcastDetail normalize djprogram radios and episode mainSong tracks', async () => {
  const { api } = createHarness(({ path, query }) => {
    if (path === '/api/personalized/djprogram') {
      return [200, {
        code: 200,
        result: [
          { program: { id: 1, name: 'Ep1', radio: { id: 901, name: '科技电台', picUrl: 'http://p1.music.126.net/r1.jpg', category: '知识', programCount: 42, subCount: 18000, desc: '深度科技', dj: { nickname: '主播A' } } } },
          { program: { id: 2, name: 'Ep2', radio: { id: 901, name: '科技电台', picUrl: 'http://p1.music.126.net/r1.jpg', category: '知识', programCount: 42 } } },
        ],
      }];
    }
    if (path === '/api/dj/program/byradio') {
      assert.equal(query.get('radioId'), '901');
      return [200, {
        code: 200,
        count: 42,
        more: true,
        programs: [{
          id: 5001,
          name: '第 1 期：开篇',
          coverUrl: 'http://p1.music.126.net/ep1.jpg',
          duration: 360000,
          radio: { id: 901, name: '科技电台', picUrl: 'https://p1.music.126.net/r1.jpg', dj: { nickname: '主播A' } },
          mainSong: { id: 88801, name: 'raw name', duration: 360000, fee: 0 },
        }],
      }];
    }
    throw new Error('Unexpected path ' + path);
  });

  const shows = await api.podcasts({ limit: 10 });
  assert.equal(shows.items.length, 1);
  assert.equal(shows.items[0].id, '901');
  assert.equal(shows.items[0].cover, 'https://p1.music.126.net/r1.jpg');
  assert.equal(shows.items[0].subCountText, '2万');

  const detail = await api.podcastDetail({ id: '901', page: 1, limit: 20 });
  assert.equal(detail.total, 42);
  assert.equal(detail.hasMore, true);
  assert.equal(detail.tracks.length, 1);
  assert.equal(detail.tracks[0].id, '88801');
  assert.equal(detail.tracks[0].title, '第 1 期：开篇');
  assert.equal(detail.tracks[0].cover, 'https://p1.music.126.net/ep1.jpg');
  assert.equal(detail.tracks[0].duration, 360);
});

test('comments fetches read-only hot and latest comments across song/playlist/album targets', async () => {
  const { api, calls } = createHarness(({ path, query }) => {
    if (path === '/api/v1/resource/comments/R_SO_4_186016') {
      const offset = Number(query.get('offset'));
      return [200, {
        code: 200,
        total: 100,
        more: offset === 0,
        hotComments: [{ commentId: 1, content: '热评内容', time: 1700000000000, timeStr: '2023-11-14', likedCount: 999, user: { nickname: '乐迷', avatarUrl: 'http://p1.music.126.net/u.jpg' }, beReplied: [{ user: { nickname: '原评' }, content: '被回复' }] }],
        comments: [{ commentId: 2, content: '最新评论', time: 1700001000000, timeStr: '刚刚', likedCount: 5, user: { nickname: '路人', avatarUrl: 'https://p1.music.126.net/u2.jpg' } }],
      }];
    }
    if (path === '/api/v1/resource/comments/A_PL_0_3778678') {
      return [200, { code: 200, total: 1, more: false, hotComments: [], comments: [{ commentId: 3, content: '歌单评', time: 1700002000000, user: { nickname: 'A' } }] }];
    }
    throw new Error('Unexpected path ' + path);
  });

  const p1 = await api.comments({ id: '186016', targetType: 'song', page: 1, limit: 20 });
  assert.equal(p1.total, 100);
  assert.equal(p1.hasMore, true);
  assert.equal(p1.hotItems.length, 1);
  assert.equal(p1.hotItems[0].isTop, true);
  assert.equal(p1.hotItems[0].avatar, 'https://p1.music.126.net/u.jpg');
  assert.equal(p1.hotItems[0].replies.length, 1);
  assert.equal(p1.items.length, 1);

  const p2 = await api.comments({ id: '186016', targetType: 'song', page: 2, limit: 20 });
  assert.equal(p2.hotItems.length, 0);
  assert.equal(p2.hasMore, false);

  const pl = await api.comments({ id: '3778678', targetType: 'playlist', page: 1, limit: 10 });
  assert.equal(pl.items[0].content, '歌单评');
  assert.ok(calls.every(c => c.method === 'GET'));
});

test('accountCloud and accountPlayRecord handle guest, logged-in, and hidden-record states', async () => {
  const guest = createHarness(() => [200, { code: 301 }]);
  const gCloud = await guest.api.accountCloud({ page: 1, limit: 50 });
  assert.equal(gCloud.items.length, 0);
  const gRec = await guest.api.accountPlayRecord({ range: 'week' });
  assert.equal(gRec.items.length, 0);

  let hideRecord = false;
  const authed = createHarness(({ path, query }) => {
    if (path === '/api/cloud/get') {
      return [200, {
        code: 200,
        count: 2,
        size: 10485760,
        maxSize: 107374182400,
        hasMore: false,
        data: [
          { songId: 7001, bitrate: 999, simpleSong: { id: 7001, name: '云盘无损曲', ar: [{ id: 1, name: '独立音乐人' }], al: { id: 2, name: '专辑', picUrl: 'http://p1.music.126.net/c1.jpg' }, dt: 240000, fee: 1 } },
          { songId: 7002, songName: '自传 Demo', artist: '我自己', album: '未发行', bitrate: 320 },
        ],
      }];
    }
    if (path === '/api/v1/user/detail/42') {
      return [200, { code: 200, level: 9, listenSongs: 12345, peopleCanSeeMyPlayRecord: !hideRecord }];
    }
    if (path === '/api/v1/play/record') {
      if (hideRecord) return [200, { code: -2, msg: '无权限访问' }];
      const type = query.get('type');
      const row = { playCount: type === '1' ? 12 : 88, score: 100, song: { id: 8001, name: '单曲循环', ar: [{ id: 9, name: '歌手' }], al: { id: 8, name: '专', picUrl: 'https://p1.music.126.net/r.jpg' }, dt: 200000 } };
      return [200, type === '1' ? { code: 200, weekData: [row] } : { code: 200, allData: [row] }];
    }
    throw new Error('Unexpected path ' + path);
  }, { cookies: { 'music.163.com': { MUSIC_U: 'tok_42' } }, storage: new Map([['ne_uid', '42'], ['ne_vip', '0']]) });

  const cloud = await authed.api.accountCloud({ page: 1, limit: 50 });
  assert.equal(cloud.total, 2);
  assert.equal(cloud.usedBytes, 10485760);
  assert.equal(cloud.items.length, 2);
  assert.equal(cloud.items[0].entitlement, 'full');
  assert.equal(cloud.items[0].quality, '云盘无损');
  assert.equal(cloud.items[1].id, '7002');

  const week = await authed.api.accountPlayRecord({ range: 'week' });
  assert.equal(week.level, 9);
  assert.equal(week.listenSongs, 12345);
  assert.equal(week.recordVisible, true);
  assert.equal(week.items[0].playCount, 12);

  const all = await authed.api.accountPlayRecord({ range: 'all' });
  assert.equal(all.items[0].playCount, 88);

  hideRecord = true;
  const hidden = await authed.api.accountPlayRecord({ range: 'week' });
  assert.equal(hidden.recordVisible, false);
  assert.equal(hidden.items.length, 0);
});

// Observe only the synthetic input sent into the host AES adapter, never a real session.
const owner = '42';
const signedIn = { accountId: owner };
const own = { id: 80, creator: { userId: 42 }, specialType: 0, name: 'Owned' };
const saved = { id: 81, userId: 52, subscribed: true, specialType: 0, name: 'Saved' };
const heart = { id: 82, userId: 42, specialType: 5, name: 'Liked' };

function accountFixture({ csrf = 'sample', intercept = () => undefined } = {}) {
  const h = createHarness(call => {
    const fake = intercept(call, h.jar);
    if (fake !== undefined) return fake;
    if (call.path === '/api/nuser/account/get') {
      return [200, { code: 200, profile: { userId: 42 } }];
    }
    if (call.path === '/api/user/playlist') {
      return [200, { code: 200, playlist: [own, saved, heart] }];
    }
    if (call.path === '/api/v6/playlist/detail') {
      const pl = [own, saved, heart].find(p => String(p.id) === call.query.get('id'));
      return [200, { code: 200, playlist: pl && { ...pl, trackIds: [{ id: 4 }, { id: 6 }, 4, 9] } }];
    }
    if (call.path.startsWith('/weapi/')) {
      return [200, { code: '200', playlist: { id: 83 } }];
    }
    throw new Error('Unexpected route: ' + call.path);
  }, {
    cookies: { 'music.163.com': { MUSIC_U: 'sample_session', __csrf: csrf } },
    storage: new Map([['ne_uid', owner]]),
  });
  return h;
}

test('liked IDs use the verified user’s own special playlist with no 500-track truncation', async () => {
  const h = accountFixture();
  const list = await h.api.accountPlaylists();
  assert.deepEqual(Array.from(list.items, p => [p.id, p.isLiked, p.isOwned, p.isSubscribed]), [
    ['82', true, true, false], ['80', false, true, false], ['81', false, false, true],
  ]);
  const liked = await h.api.accountLikedSongs(signedIn);
  assert.equal(liked.ok, true);
  assert.equal(liked.playlistId, '82');
  assert.deepEqual(Array.from(liked.ids), ['4', '6', '9']);
  const ids = Array.from({ length: 650 }, (_, i) => ({ id: i + 1 }));
  const large = accountFixture({ intercept({ path }) {
    if (path === '/api/v6/playlist/detail') return [200, { code: 200, playlist: { ...heart, trackIds: ids } }];
  } });
  const full = await large.api.accountLikedSongs(signedIn);
  assert.deepEqual(Array.from(full.ids), ids.map(item => String(item.id)));
  assert.ok(large.calls.every(c => c.method === 'GET'));
});

test('writes send one encrypted form per explicit action and keep new playlists private', async () => {
  const cases = [
    ['like', { trackId: '4' }, 'song/like', { trackId: '4', like: 'true' }],
    ['unlike', { trackId: '4' }, 'song/like', { trackId: '4', like: 'false' }],
    ['create', { name: '  周末  ' }, 'playlist/create', { name: '周末', type: 'NORMAL', privacy: '10' }],
    ['rename', { playlistId: '80', name: '周六' }, 'playlist/update/name', { id: '80', name: '周六' }],
    ['delete', { playlistId: '80' }, 'playlist/delete', { pid: '80' }],
    ['add', { playlistId: '80', trackId: '4' }, 'playlist/manipulate/tracks', { pid: '80', trackIds: '[4]', op: 'add', imme: 'true' }],
    ['remove', { playlistId: '80', trackId: '4' }, 'playlist/manipulate/tracks', { pid: '80', trackIds: '[4]', op: 'del', imme: 'true' }],
    ['subscribe', { playlistId: '81' }, 'playlist/subscribe', { id: '81', t: 1 }],
    ['unsubscribe', { playlistId: '81' }, 'playlist/unsubscribe', { id: '81' }],
  ];
  for (const [action, args, route, fields] of cases) {
    const h = accountFixture();
    const result = await h.api.accountMusicWrite({ ...signedIn, action, ...args });
    assert.equal(result.ok, true, action);
    if (action === 'create') assert.equal(result.playlistId, '83');
    const writes = h.calls.filter(c => c.method === 'POST');
    assert.equal(writes.length, 1);
    const req = writes[0];
    assert.equal(req.path, '/weapi/' + route);
    assert.equal(req.url.origin, 'https://music.163.com');
    assert.equal(req.redirect, 'manual');
    assert.equal(req.cookies.MUSIC_U, 'sample_session');
    assert.equal(req.query.get('csrf_token'), 'sample');
    const form = new URLSearchParams(req.body);
    assert.deepEqual([...form.keys()], ['params', 'encSecKey']);
    assert.match(form.get('encSecKey'), /^[0-9a-f]{256}$/);
    assert.ok(form.get('params').length > 20);
    assert.deepEqual(h.payloads, [{ ...fields, csrf_token: 'sample' }]);
  }
});

test('scrobble uses only the reported seconds, and obtains missing CSRF before posting', async () => {
  const h = accountFixture({ csrf: '', intercept({ path }, jar) {
    if (path === '/discover') {
      jar.get('music.163.com').__csrf = 'fresh';
      return [200, '<html></html>'];
    }
  } });
  const result = await h.api.accountScrobble({ ...signedIn, trackId: '88', seconds: 47 });
  assert.equal(result.ok, true);
  assert.deepEqual(h.calls.map(c => c.path), ['/api/nuser/account/get', '/discover', '/weapi/scrobble']);
  assert.equal(h.calls.at(-1).query.get('csrf_token'), 'fresh');
  assert.deepEqual(h.payloads, [{ id: '88', sourceid: '0', time: '47', total: '0', csrf_token: 'fresh' }]);
});

test('missing sessions, mismatched owners, malformed IDs and fake times cannot cause a write', async () => {
  const guest = createHarness(() => { throw new Error('no remote calls'); }, {
    storage: new Map([['ne_uid', owner]]),
  });
  const like = { ...signedIn, action: 'like', trackId: '4' };
  for (const result of [
    await guest.api.accountMusicWrite(like),
    await guest.api.accountScrobble({ ...signedIn, trackId: '4', seconds: 30 }),
    await guest.api.accountLikedSongs(signedIn),
  ]) assert.equal(result.ok, false);
  assert.equal(guest.calls.length, 0);
  const h = accountFixture();
  for (const args of [
    { ...like, accountId: '' }, { ...like, accountId: '9' }, { ...like, action: 'scrobble' },
    { ...like, trackId: '-4' }, { ...like, trackId: '4,5' }, { ...like, action: 'toString' },
    { ...signedIn, action: 'delete', playlistId: '81' },
    { ...signedIn, action: 'delete', playlistId: '82' },
    { ...signedIn, action: 'rename', playlistId: '81', name: 'oops' },
    { ...signedIn, action: 'add', playlistId: '81', trackId: '6' },
    { ...signedIn, action: 'subscribe', playlistId: '80' },
    { ...signedIn, action: 'create', name: '  ' },
    { ...signedIn, action: 'create', name: '名'.repeat(41) },
  ]) assert.equal((await h.api.accountMusicWrite(args)).ok, false, JSON.stringify(args));
  for (const seconds of [0, 29, 30.1, 86401, NaN, Infinity, '120']) {
    assert.equal((await h.api.accountScrobble({ ...signedIn, trackId: '8', seconds })).ok, false);
  }
  assert.ok(h.calls.every(c => c.method === 'GET'));
});

test('a changed account, missing CSRF, or an untrusted playlist detail stops before the POST', async () => {
  for (const [code, intercept] of [
    ['ACCOUNT_CHANGED', ({ path }) => path === '/api/nuser/account/get'
      ? [200, { code: 200, profile: { userId: 99 } }] : undefined],
    ['INVALID_RESPONSE', ({ path }) => path === '/api/v6/playlist/detail'
      ? [200, { code: 200, playlist: { ...own, id: 33 } }] : undefined],
    ['ACCOUNT_CHANGED', ({ path }, jar) => {
      if (path === '/api/v6/playlist/detail') jar.get('music.163.com').MUSIC_U = 'different_session';
    }],
    ['FORBIDDEN', ({ path }) => path === '/api/v6/playlist/detail'
      ? [200, { code: 200, playlist: { ...own, specialType: null } }] : undefined],
    ['FORBIDDEN', ({ path }) => path === '/api/v6/playlist/detail'
      ? [200, { code: 200, playlist: { ...own, userId: 42, creator: { userId: 90 } } }] : undefined],
    ['CSRF_REQUIRED', ({ path }) => path === '/discover' ? [200, '<html></html>'] : undefined],
  ]) {
    const h = accountFixture({ csrf: code === 'CSRF_REQUIRED' ? '' : 'sample', intercept });
    const result = await h.api.accountMusicWrite({ ...signedIn, action: 'delete', playlistId: '80' });
    assert.equal(result.ok, false);
    assert.equal(result.code, code);
    assert.ok(h.calls.every(c => c.method === 'GET'));
  }
});

test('a partial or foreign liked playlist never replaces the current library', async () => {
  for (const playlist of [
    { ...heart, trackCount: 20, trackIds: [1] },
    { ...heart, userId: 90, trackIds: [1] },
    { ...heart, trackIds: [1, null] },
    { ...heart, trackIds: [1], specialType: 0 },
  ]) {
    const h = accountFixture({ intercept: ({ path }) => path === '/api/v6/playlist/detail'
      ? [200, { code: 200, playlist }] : undefined });
    const result = await h.api.accountLikedSongs(signedIn);
    assert.equal(result.ok, false);
    assert.equal(result.ids, undefined);
  }
});

test('scrobble accepts exact duration boundaries but never fabricates success', async () => {
  for (const seconds of [30, 86400]) {
    const h = accountFixture({ intercept: ({ path }) => path === '/weapi/scrobble'
      ? [200, { code: -462 }] : undefined });
    const result = await h.api.accountScrobble({ ...signedIn, trackId: '4', seconds });
    assert.equal(result.ok, false);
    assert.equal(result.verificationRequired, true);
    assert.equal(h.payloads.length, 1);
    assert.equal(h.payloads[0].time, String(seconds));
  }
});

test('refusals, verification and uncertain responses never turn into success or replay', async () => {
  for (const [status, body] of [
    [200, { code: '-462' }], [200, { code: 524 }], [200, { code: 301 }],
    [200, { code: 200, data: false }], [200, { code: 200, success: false }],
    [200, {}], [403, { code: 200 }], [307, {}], [503, null],
  ]) {
    const h = accountFixture({ intercept({ path }) {
      if (path === '/weapi/song/like') {
        if (!body) throw new Error('sensitive diagnostic');
        return [status, { ...body, message: 'sensitive diagnostic' }];
      }
    } });
    const result = await h.api.accountMusicWrite({ ...signedIn, action: 'like', trackId: '5' });
    assert.equal(result.ok, false);
    assert.equal(typeof result.code, 'string');
    assert.ok(result.message);
    assert.doesNotMatch(JSON.stringify(result), /sensitive diagnostic|sample_session/);
    if (body?.code === '-462') {
      assert.equal(result.code, '-462');
      assert.equal(result.verificationRequired, true);
    }
    assert.equal(h.calls.filter(c => c.method === 'POST').length, 1);
  }
});
