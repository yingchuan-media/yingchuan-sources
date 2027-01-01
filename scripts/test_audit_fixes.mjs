import assert from 'node:assert/strict';
import {createCipheriv, createDecipheriv, createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import vm from 'node:vm';
import {gunzipSync, gzipSync, inflateSync} from 'node:zlib';

function loadPlugin(relPath, {cookies = {}, cookieReturnObject = true, settings = {}, handler} = {}) {
  const raw = JSON.parse(readFileSync(new URL(relPath, import.meta.url), 'utf8'));
  const {manifest, files} = raw;
  const storage = new Map();
  const requests = [];
  const host = {
    version: {app: '1.6.50', spec: 'yc1'},
    has: () => true,
    error: (code, message) => Object.assign(new Error(message), {code}),
    log() {},
    settings,
    storage: {
      get: k => (storage.has(k) ? storage.get(k) : null),
      set: (k, v) => storage.set(k, v),
      remove: k => storage.delete(k),
    },
    crypto: {
      md5: s => createHash('md5').update(String(s)).digest('hex'),
      sha1: s => createHash('sha1').update(String(s)).digest('hex'),
      sha256: s => createHash('sha256').update(String(s)).digest('hex'),
      random: n => 'a'.repeat(n * 2),
      randomHex: n => 'a'.repeat(n * 2),
    },
    cookie: {
      get(url, name) {
        const hostName = new URL(url).hostname;
        const bag = cookies[hostName] || {};
        if (name) return bag[name] ?? null;
        if (cookieReturnObject) {
          // Simulate Android/iOS plain object WITHOUT custom toString()
          return {...bag};
        }
        return Object.entries(bag).map(([k, v]) => `${k}=${v}`).join('; ');
      },
      set() {},
    },
    http: {
      async request(req) {
        requests.push(req);
        if (!handler) throw new Error('Unexpected HTTP request: ' + req.url);
        return handler(req);
      },
      async get(url, opts = {}) {
        const req = {...opts, url, method: 'GET'};
        requests.push(req);
        if (!handler) throw new Error('Unexpected HTTP GET: ' + url);
        return handler(req);
      },
    },
  };
  const code = files[manifest.entry].replace('export default', 'globalThis.__plugin =');
  const ctx = {
    host,
    URL,
    URLSearchParams,
    console: {log() {}, warn() {}, error() {}},
  };
  // Intentionally omit TextEncoder / TextDecoder to test Android/iOS QuickJS compatibility
  vm.runInNewContext(code, ctx, {filename: relPath});
  return {api: ctx.__plugin, manifest, storage, requests};
}

test('YouTube reads plain object cookies (Android/iOS) without custom toString and omits forbidden Cookie header', async () => {
  const {api, requests} = loadPlugin('../plugins/video-youtube.ycplugin', {
    cookies: {'www.youtube.com': {SAPISID: 'sap_val_123', SID: 'sid_val_456', '__Secure-3PAPISID': 'sap3p_789'}},
    cookieReturnObject: true,
    handler: async req => {
      if (req.url.includes('/youtubei/v1/account/account_menu')) {
        return {
          status: 200,
          headers: {},
          body: JSON.stringify({
            responseContext: {mainAppWebResponseContext: {loggedOut: false}},
            actions: [{
              openPopupAction: {
                popup: {
                  multiPageMenuRenderer: {
                    header: {
                      activeAccountHeaderRenderer: {
                        accountName: {simpleText: 'MobileUser'},
                        channelHandle: {simpleText: '@mobile'},
                      },
                    },
                  },
                },
              },
            }],
          }),
        };
      }
      return {status: 200, headers: {}, body: '{}'};
    },
  });

  const prof = await api.accountProfile();
  assert.equal(prof.loggedIn, true);
  assert.equal(prof.nickname, 'MobileUser');
  assert.equal(requests.length, 1);
  assert.match(requests[0].headers.Authorization || '', /SAPISIDHASH /);
  assert.ok(!Object.keys(requests[0].headers || {}).some(k => k.toLowerCase() === 'cookie'));
});

test('Douyin reads plain object cookies (Android/iOS) and passes guest live cookies via req.cookies', async () => {
  const {api} = loadPlugin('../plugins/video-douyin.ycplugin', {
    cookies: {'www.douyin.com': {sessionid: 'dy_sess_ok', ttwid: 'dy_ttwid_1'}},
    cookieReturnObject: true,
    handler: async req => {
      assert.ok(!Object.keys(req.headers || {}).some(k => k.toLowerCase() === 'cookie'));
      if (req.url.includes('/aweme/v1/web/user/profile/self/')) {
        return {status: 200, headers: {}, body: JSON.stringify({status_code: 0, user: {uid: '12345', nickname: 'DyMobile', sec_uid: 'sec_1'}})};
      }
      return {status: 200, headers: {}, body: '{}'};
    },
  });

  const prof = await api.accountProfile();
  assert.equal(prof.loggedIn, true);
  assert.equal(prof.nickname, 'DyMobile');
});

test('Pixiv sends manual phpsessid via req.cookies, handles accountProfile failures safely, and clears storage on logout', async () => {
  const {api, manifest, storage, requests} = loadPlugin('../plugins/hp-pixiv.ycplugin', {
    settings: {phpsessid: '12345_secret_pixiv'},
    handler: async req => {
      assert.ok(!Object.keys(req.headers || {}).some(k => k.toLowerCase() === 'cookie'));
      if (req.url.includes('www.pixiv.net')) {
        assert.equal(req.cookies?.PHPSESSID, '12345_secret_pixiv');
      }
      throw Object.assign(new Error('network error'), {code: 'E_NETWORK'});
    },
  });

  assert.ok(manifest.capabilities.includes('accountLogout'));
  assert.deepEqual(JSON.parse(JSON.stringify(await api.accountProfile())), {loggedIn: false});
  assert.ok(requests.length >= 1);

  storage.set('park.cookies', {'https://www.pixiv.net/': {PHPSESSID: 'stale'}});
  storage.set('park.store', {user: 'stale'});
  assert.deepEqual(JSON.parse(JSON.stringify(await api.accountLogout())), {ok: true});
  assert.equal(storage.has('park.cookies'), false);
  assert.equal(storage.has('park.store'), false);
});

test('Bilinovel passes night=0 via req.cookies instead of forbidden Cookie header', async () => {
  const {api, requests} = loadPlugin('../plugins/novel-bilinovel.ycplugin', {
    handler: async () => ({status: 200, headers: {}, body: '<html><body></body></html>'}),
  });
  await api.detail({id: '1234'}).catch(() => {});
  assert.ok(requests.length >= 1);
  assert.ok(!Object.keys(requests[0].headers || {}).some(k => k.toLowerCase() === 'cookie'));
  assert.equal(requests[0].cookies?.night, '0');
});

test('Fanqie slim bundle works without native TextEncoder/Buffer and runs full native crypto + gzip/gunzip App chapter flow', async () => {
  const rawText = readFileSync(new URL('../plugins/novel-fanqie.ycplugin', import.meta.url), 'utf8');
  assert.ok(Buffer.byteLength(rawText, 'utf8') < 150_000, 'novel-fanqie bundle should stay slim (< 150KB)');
  const raw = JSON.parse(rawText);
  const code = raw.files[raw.manifest.entry].replace('export default', 'globalThis.__plugin =');
  assert.ok(!code.includes('node_modules/pako') && !code.includes('require_aes_js') && !code.includes('require_buffer'));

  const regKey = Buffer.from('ac25c67ddd8f38c1b37a2348828e222e', 'hex');
  const contentKey = Buffer.from('00112233445566778899aabbccddeeff', 'hex');
  const iv = Buffer.from('0123456789abcdef', 'utf8');
  const regCipher = createCipheriv('aes-128-cbc', regKey, iv);
  const keyB64 = Buffer.concat([iv, regCipher.update(contentKey), regCipher.final()]).toString('base64');
  const chCipher = createCipheriv('aes-128-cbc', contentKey, iv);
  const chGz = gzipSync(Buffer.from('<p>番茄原生解密第一章🚀</p><p>第二段内容。</p>', 'utf8'));
  const contentB64 = Buffer.concat([iv, chCipher.update(chGz), chCipher.final()]).toString('base64');

  const storage = new Map();
  const calls = [];
  const ctx = {
    host: {
      error: (c, m) => Object.assign(new Error(m), {code: c}),
      log() {},
      storage: {get: k => storage.get(k) ?? null, set: (k, v) => storage.set(k, v), remove: k => storage.delete(k)},
      cookie: {get: () => null},
      crypto: {
        md5: (s, o = {}) => createHash('md5').update(Buffer.from(s, o.in || 'utf8')).digest(o.out || 'hex'),
        sha512: (s, o = {}) => createHash('sha512').update(Buffer.from(s, o.in || 'utf8')).digest(o.out || 'hex'),
        aes: o => {
          const key = Buffer.from(o.key, o.keyEncoding || 'utf8');
          const ivBuf = Buffer.from(o.iv, o.ivEncoding || o.keyEncoding || 'utf8');
          const data = Buffer.from(o.data, o.in || (o.op === 'encrypt' ? 'utf8' : 'base64'));
          const alg = `aes-${key.length * 8}-${(o.mode || 'cbc').toLowerCase()}`;
          const c = o.op === 'encrypt' ? createCipheriv(alg, key, ivBuf) : createDecipheriv(alg, key, ivBuf);
          if (o.padding === 'none') c.setAutoPadding(false);
          return Buffer.concat([c.update(data), c.final()]).toString(o.out || (o.op === 'encrypt' ? 'base64' : 'utf8'));
        },
        randomHex: n => 'ab'.repeat(n),
      },
      codec: {
        gunzip: b64 => {
          const b = Buffer.from(b64, 'base64');
          return ((b[0] === 0x1f && b[1] === 0x8b) ? gunzipSync(b) : inflateSync(b)).toString('utf8');
        },
      },
      http: {
        request: async req => {
          calls.push(req);
          assert.ok(!Object.keys(req.headers || {}).some(k => k.toLowerCase() === 'cookie'));
          if (req.url.includes('/service/2/device_register/')) {
            // Verify ttEncrypt envelope header (tc\x05\x10\x00\x00)
            const bodyBuf = Buffer.from(req.body, 'base64');
            assert.equal(bodyBuf.subarray(0, 6).toString('hex'), '746305100000');
            return {status: 200, headers: {}, body: Buffer.from(JSON.stringify({device_id_str: '7300000000000000001', install_id_str: '7300000000000000002'})).toString('base64')};
          }
          if (req.url.includes('/reading/crypt/registerkey')) {
            assert.ok(req.headers['x-gorgon'] && req.headers['x-helios'] && req.headers['x-medusa']);
            return {status: 200, headers: {}, body: Buffer.from(JSON.stringify({code: 0, data: {key: keyB64, keyver: 1}})).toString('base64')};
          }
          if (req.url.includes('/reading/reader/full/v')) {
            assert.ok(req.headers['x-gorgon'] && req.headers['x-medusa']);
            return {status: 200, headers: {}, body: Buffer.from(JSON.stringify({code: 0, data: {title: '第一章', content: contentB64, key_version: 1, compress_status: 1}})).toString('base64')};
          }
          throw new Error('Unexpected URL: ' + req.url);
        },
      },
    },
    URL,
    console: {log() {}, warn() {}, error() {}},
  };
  vm.runInNewContext(code, ctx, {filename: 'novel-fanqie.ycplugin'});
  assert.equal(typeof ctx.TextEncoder, 'function');
  assert.equal(typeof ctx.TextDecoder, 'function');
  const encoded = new ctx.TextEncoder().encode('番茄测试🚀');
  assert.equal(new ctx.TextDecoder().decode(encoded), '番茄测试🚀');

  const res = await ctx.__plugin.content({bookId: '10001', chapterId: '20001'});
  assert.equal(res.title, '第一章');
  assert.deepEqual(Array.from(res.paragraphs, p => p.text), ['番茄原生解密第一章🚀', '第二段内容。']);
  assert.equal(calls.length, 3);
  assert.ok(storage.has('fanqie.device.v1'));
});

test('Douyu and Huya declare permissions.storage = true', () => {
  for (const name of ['video-douyu', 'video-huya']) {
    const {manifest} = JSON.parse(readFileSync(new URL(`../plugins/${name}.ycplugin`, import.meta.url), 'utf8'));
    assert.equal(manifest.permissions.storage, true, name);
  }
});

test('Login HP plugins clear park.cookies on accountLogout and accountProfile returns loggedIn:false on error', async () => {
  for (const name of ['hp-cool18', 'hp-fanbox', 'hp-fansly', 'hp-jasmr', 'hp-myfans', 'hp-storiesonline']) {
    const {api, manifest, storage} = loadPlugin(`../plugins/${name}.ycplugin`, {
      handler: async () => { throw Object.assign(new Error('offline'), {code: 'E_NETWORK'}); },
    });
    assert.ok(manifest.capabilities.includes('accountLogout'), name);
    storage.set('park.cookies', {k: 'v'});
    storage.set('park.store', {x: 1});
    assert.deepEqual(JSON.parse(JSON.stringify(await api.accountLogout())), {ok: true});
    assert.equal(storage.has('park.cookies'), false, name);
    assert.equal(storage.has('park.store'), false, name);
  }

  for (const [name, cookies] of [
    ['hp-ehentai', {'e-hentai.org': {ipb_member_id: '12345'}}],
    ['hp-fansly', {'fansly.com': {session_active_session: 'sess'}}],
    ['music-bilibili', {'api.bilibili.com': {SESSDATA: 's'}}],
  ]) {
    const {api} = loadPlugin(`../plugins/${name}.ycplugin`, {
      cookies,
      handler: async () => { throw Object.assign(new Error('offline'), {code: 'E_NETWORK'}); },
    });
    assert.deepEqual(JSON.parse(JSON.stringify(await api.accountProfile())), {loggedIn: false}, name);
  }
});

test('Ximalaya keeps explicit milliseconds and legacy durations aligned for short and long tracks', async () => {
  const seconds = [8, 10, 11, 120, 10000, 10001];
  const docs = seconds.map((duration, i) => ({id: i + 1, title: 'Test', duration, isFree: true}));
  const {api} = loadPlugin('../plugins/music-ximalaya.ycplugin', {
    handler: async req => {
      assert.equal(new URL(req.url).pathname, '/revision/search');
      return {status: 200, body: {data: {result: {response: {docs}}}}};
    },
  });
  const {items} = await api.search({keyword: 'Test'});
  assert.equal(items.length, docs.length);
  items.forEach((track, i) => {
    assert.equal(track.durationMs, seconds[i] * 1000);
    assert.equal(track.duration > 10000 ? track.duration : track.duration * 1000, track.durationMs);
    assert.equal(track.entitlement, 'full');
  });
});

test('Ximalaya guest metadata and public results respect paid flags even with a URL', async () => {
  const docs = [
    {id: 1, title: 'Free', isPaid: false, isFree: true},
    {id: 2, title: 'Paid', isPaid: true, isFree: false},
    {id: 3, title: 'Paid', isPaid: 1, isFree: '0'},
    {id: 4, title: 'Free episode', isPaid: true, isFree: true},
  ];
  const {api} = loadPlugin('../plugins/music-ximalaya.ycplugin', {
    handler: async req => {
      const path = new URL(req.url).pathname;
      if (path === '/revision/search') return {status: 200, body: {data: {result: {docs}}}};
      assert.match(path, /^\/mobile\/track\/[1-4]$/);
      const trackInfo = {...docs[Number(path.at(-1)) - 1], playUrl64: 'https://fixture.xmcdn.com/unused'};
      return {status: 200, body: {data: {trackInfo}}};
    },
  });
  const {items} = await api.search({keyword: 'Test'});
  assert.equal(items.length, docs.length);
  for (const t of items) {
    if (t.id === '1' || t.id === '4') {
      assert.equal(t.entitlement, 'full');
      assert.equal((await api.play({id: t.id})).entitlement, 'full');
    } else {
      assert.equal(t.entitlement, 'unavailable');
      await assert.rejects(api.play({id: t.id}), {code: 'E_LOGIN_REQUIRED'});
    }
  }
});

test('Ximalaya sends session cookies via req.cookies instead of forbidden Cookie header', async () => {
  const {api, storage, requests} = loadPlugin('../plugins/music-ximalaya.ycplugin', {
    handler: async req => {
      assert.ok(!Object.keys(req.headers || {}).some(k => k.toLowerCase() === 'cookie'));
      if (req.url.includes('/revision/user/basic')) {
        return {
          status: 200,
          headers: {},
          body: JSON.stringify({ret: 200, data: {uid: 123456, nickName: '喜马用户', isLogin: true, isVip: true}}),
        };
      }
      return {status: 200, headers: {}, body: '{}'};
    },
  });
  storage.set('xm_token', '123456&secret_tok_abc');
  const prof = await api.accountProfile();
  assert.equal(prof.loggedIn, true);
  assert.equal(prof.nickname, '喜马用户');
  assert.equal(requests.length, 1);
  assert.equal(requests[0].cookies?.['1&_token'], '123456&secret_tok_abc');
  assert.match(requests[0].cookies?.['1&_device'] || '', /^android&.+&3\.4\.10$/);
  assert.equal(requests[0].cookies?.channel, 'and-f5');
  assert.equal(requests[0].cookies?.impl, 'com.ximalaya.ting.lite');
  assert.equal(requests[0].cookies?.appid, '1463');
});

test('Douyu, Huya, and CC propagate upstream errors in home() and CC search() when all tasks fail', async () => {
  for (const name of ['video-douyu', 'video-huya', 'video-cc']) {
    const {api} = loadPlugin(`../plugins/${name}.ycplugin`, {
      handler: async () => ({status: 503, headers: {}, body: 'upstream unavailable'}),
    });
    await assert.rejects(api.home(), {code: 'E_HTTP'}, `${name} home() should propagate HTTP error`);
  }

  // CC search() throws when all parallel requests fail
  const ccFail = loadPlugin('../plugins/video-cc.ycplugin', {
    handler: async () => ({status: 502, headers: {}, body: 'bad gateway'}),
  });
  await assert.rejects(ccFail.api.search({keyword: '梦幻西游'}), {code: 'E_HTTP'});

  // CC search() preserves partial hits when at least one parallel request succeeds
  const ccPartial = loadPlugin('../plugins/video-cc.ycplugin', {
    handler: async req => {
      if (req.url.includes('start=0')) {
        return {
          status: 200,
          headers: {},
          body: JSON.stringify({
            lives: [{ccid: 88888, title: '梦幻西游高手对决', nickname: '主播甲', gametype: 1, cover: 'https://cc.fp.ps.netease.com/a.jpg', visitor: 1200}],
          }),
        };
      }
      return {status: 502, headers: {}, body: 'partial fail'};
    },
  });
  const sr = await ccPartial.api.search({keyword: '梦幻西游'});
  assert.equal(sr.items.length, 1);
  assert.equal(sr.items[0].id, 'live:88888');
});

test('Qishui propagates errors in search, charts, playlistDetail, and accountPlaylists while supporting normal flows', async () => {
  const errPlugin = loadPlugin('../plugins/music-qishui.ycplugin', {
    cookies: {'beta-luna.douyin.com': {sessionid: 'qs_sess'}},
    handler: async req => {
      if (req.url.includes('/luna/me/playlists')) return {status: 401, headers: {}, body: '{}'};
      return {status: 503, headers: {}, body: '{}'};
    },
  });
  await assert.rejects(errPlugin.api.search({keyword: '晴天'}), {code: 'E_HTTP'});
  await assert.rejects(errPlugin.api.charts(), {code: 'E_HTTP'});
  await assert.rejects(errPlugin.api.playlistDetail({id: '7056260582723930113'}), {code: 'E_HTTP'});
  await assert.rejects(errPlugin.api.accountPlaylists(), {code: 'E_LOGIN_REQUIRED'});

  const okPlugin = loadPlugin('../plugins/music-qishui.ycplugin', {
    cookies: {'beta-luna.douyin.com': {sessionid: 'qs_sess'}},
    handler: async req => {
      if (req.url.includes('/luna/pc/search/track') || req.url.includes('/luna/search/block')) {
        return {
          status: 200,
          headers: {},
          body: {
            result_groups: [{
              data: [{
                entity: {
                  track: {
                    id: 't100',
                    name: '夜曲',
                    duration: 226000,
                    artists: [{id: 'a1', name: '周杰伦'}],
                    album: {id: 'al1', name: '十一月的萧邦', url_cover: {urls: ['https://p1.music.douyin.com/c.jpg']}},
                  },
                },
              }],
            }],
          },
        };
      }
      if (req.url.includes('/luna/discover/mix')) {
        return {
          status: 200,
          headers: {},
          body: {
            inner_block: [{
              title: '热门',
              resources: [{entity: {playlist: {id: 'pl1', title: '汽水热歌榜', url_cover: {urls: ['https://p1.music.douyin.com/p.jpg']}}}}],
            }],
          },
        };
      }
      if (req.url.includes('/luna/playlist/detail')) {
        return {
          status: 200,
          headers: {},
          body: {
            media_resources: [{
              entity: {
                track_wrapper: {
                  track: {
                    id: 't100',
                    name: '夜曲',
                    duration: 226000,
                    artists: [{id: 'a1', name: '周杰伦'}],
                    album: {id: 'al1', name: '十一月的萧邦', url_cover: {urls: ['https://p1.music.douyin.com/c.jpg']}},
                  },
                },
              },
            }],
          },
        };
      }
      if (req.url.includes('/luna/me/playlists')) {
        return {
          status: 200,
          headers: {},
          body: {playlists: [{id: 'my1', title: '我喜欢的音乐', count_tracks: 12}]},
        };
      }
      if (req.url.includes('/qishui/share/track')) {
        return {
          status: 200,
          headers: {},
          body: '<script>_ROUTER_DATA = {"loaderData":{"track_page":{"audioWithLyricsOption":{"url":"https://v1.douyinvod.com/song.m4a","lyric":{"content":"[00:00.00]夜曲"}}}}};</script>',
        };
      }
      return {status: 200, headers: {}, body: {}};
    },
  });
  const sr = await okPlugin.api.search({keyword: '夜曲'});
  assert.equal(sr.items[0].id, 't100');
  const ch = await okPlugin.api.charts();
  assert.equal(ch.items[0].id, 'pl1');
  assert.equal(ch.items[0].tracks[0].title, '夜曲');
  const pls = await okPlugin.api.playlists();
  assert.equal(pls.items[0].id, 'pl1');
  const ap = await okPlugin.api.accountPlaylists();
  assert.equal(ap.items[0].id, 'my1');
  const played = await okPlugin.api.play({id: 't100'});
  assert.equal(played.url, 'https://v1.douyinvod.com/song.m4a');
  const lrc = await okPlugin.api.lyrics({id: 't100'});
  assert.match(lrc.lrc, /夜曲/);
  assert.deepEqual(JSON.parse(JSON.stringify(await okPlugin.api.accountLogout())), {ok: true});
});

test('AcFun and Bilibili calibrate minAppVersion to 1.6.50', () => {
  for (const name of ['video-acfun', 'video-bilibili']) {
    const {manifest} = JSON.parse(readFileSync(new URL(`../plugins/${name}.ycplugin`, import.meta.url), 'utf8'));
    assert.equal(manifest.minAppVersion, '1.6.50', name);
  }
});

test('All 5 RSS extensions pass explicit 15000ms timeout on initial fetch and retry', async () => {
  const xml = '<rss><channel><item><title>Item 1</title><guid>g1</guid><link>https://example.org/1</link><description>Body</description></item></channel></rss>';
  for (const name of ['rss-discovery', 'rss-product', 'rss-reading', 'rss-techcn', 'rss-techworld']) {
    const raw = JSON.parse(readFileSync(new URL(`../extensions/${name}.ycplugin`, import.meta.url), 'utf8'));
    const calls = [];
    const host = {
      error: (code, message) => Object.assign(new Error(message), {code}),
      http: {
        async get(url, opts = {}) {
          calls.push({url, opts});
          if (calls.length === 1) throw Object.assign(new Error('timeout'), {code: 'E_TIMEOUT'});
          return {status: 200, headers: {}, body: name === 'rss-discovery' ? JSON.stringify({data: [{id: 't1', title: 'Test', permalink: '/u/t1', user: {name: 'U'}}]}) : xml};
        },
      },
    };
    const api = new Function('host', raw.files[raw.manifest.entry].replace('export default', 'return'))(host);
    const {feeds} = await api.feeds();
    const feedId = name === 'rss-discovery' ? 'audius' : feeds[0].id;
    const res = await api.articles({feedId});
    assert.ok(res.items.length >= 1, name);
    assert.equal(calls.length, 2, `${name} should retry once on E_TIMEOUT`);
    assert.equal(calls[0].opts.timeout, 15000, `${name} initial timeout`);
    assert.equal(calls[1].opts.timeout, 15000, `${name} retry timeout`);
  }
});
