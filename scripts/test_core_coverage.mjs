import assert from 'node:assert/strict';
import {createHash, createHmac} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import vm from 'node:vm';

function loadBundle(relPath, {cookies = {}, settings = {}, storageInit = {}, handler} = {}) {
  const raw = JSON.parse(readFileSync(new URL(relPath, import.meta.url), 'utf8'));
  const {manifest, files} = raw;
  const storage = new Map(Object.entries(storageInit));
  const requests = [];

  async function doReq(req) {
    const u = new URL(req.url);
    assert.equal(u.protocol, 'https:', `non-HTTPS request in ${manifest.id}: ${req.url}`);
    const allowed = manifest.permissions?.http || [];
    const hostOk = allowed.some(rule => {
      if (rule.startsWith('*.')) return u.hostname.endsWith(rule.slice(1)) || u.hostname === rule.slice(2);
      return u.hostname === rule;
    });
    assert.ok(hostOk, `undeclared host ${u.hostname} in ${manifest.id}`);
    requests.push(req);
    if (!handler) throw new Error(`Unexpected HTTP call in ${manifest.id}: ${req.url}`);
    const res = await handler(req, u);
    if (req.responseType === 'json' && res && typeof res.body === 'string') {
      return {...res, body: JSON.parse(res.body)};
    }
    return res;
  }

  const host = {
    version: {app: '1.6.51', spec: 'yc1'},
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
      hmac: (alg, key, data) => createHmac(alg.replace('-', ''), String(key)).update(String(data)).digest('hex'),
      random: n => 'a'.repeat(n * 2),
      randomHex: n => 'a'.repeat(n * 2),
    },
    codec: {
      convert: (s, from, to) => Buffer.from(String(s), from === 'base64' ? 'base64' : 'utf8').toString(to === 'base64' ? 'base64' : 'utf8'),
      base64Decode: s => Buffer.from(String(s || ''), 'base64').toString('utf8'),
      base64Encode: s => Buffer.from(String(s || ''), 'utf8').toString('base64'),
    },
    cookie: {
      get(url, name) {
        const bag = cookies[new URL(url).hostname] || {};
        if (name) return bag[name] ?? null;
        return {...bag};
      },
      set(url, name, value) {
        const h = new URL(url).hostname;
        cookies[h] = cookies[h] || {};
        cookies[h][name] = String(value);
      },
    },
    http: {
      request: req => doReq(req),
      get: (url, opts = {}) => doReq({...opts, url, method: 'GET'}),
      post: (url, body, opts = {}) => doReq({...opts, url, method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body)}),
    },
  };

  const code = files[manifest.entry].replace('export default', 'globalThis.__plugin =');
  const ctx = {
    host,
    URL,
    URLSearchParams,
    console: {log() {}, warn() {}, error() {}},
  };
  vm.runInNewContext(code, ctx, {filename: relPath});
  return {api: ctx.__plugin, manifest, storage, requests};
}

// ==================== 5 Cloud Drive Plugins ====================

test('cloud-115 enforces guest login, starts QR, loads profile/home/search, and logs out', async () => {
  const guest = loadBundle('../plugins/cloud-115.ycplugin');
  assert.deepEqual(JSON.parse(JSON.stringify(await guest.api.accountProfile())), {loggedIn: false});
  await assert.rejects(guest.api.home(), {code: 'E_LOGIN_REQUIRED'});
  await assert.rejects(guest.api.search({keyword: '电影'}), {code: 'E_LOGIN_REQUIRED'});

  const {api} = loadBundle('../plugins/cloud-115.ycplugin', {
    cookies: {'115.com': {UID: '10001_A1_1', CID: 'cid_val'}},
    handler: async (req, u) => {
      if (u.pathname === '/api/1.0/web/1.0/token') {
        return {status: 200, headers: {}, body: JSON.stringify({state: 1, data: {uid: 'qr115', sign: 'sig1', time: 1700000000, qrcode: 'https://115.com/scan/dg-qr115'}})};
      }
      if (u.hostname === 'my.115.com') {
        return {status: 200, headers: {}, body: JSON.stringify({state: true, data: {user_id: '10001', user_name: '115测试', vip: 1, space: {used: 1024, all: 2048}}})};
      }
      if (u.pathname === '/files') {
        return {status: 200, headers: {}, body: JSON.stringify({state: true, count: 2, data: [{cid: 'dir1', n: '电影库'}, {fid: 'f1', pc: 'pc1', n: 'demo.mp4', s: 52428800, iv: 1}]})};
      }
      if (u.pathname === '/files/search') {
        return {status: 200, headers: {}, body: JSON.stringify({state: true, count: 1, data: [{fid: 'f1', pc: 'pc1', n: 'demo.mp4', s: 52428800, iv: 1}]})};
      }
      return {status: 200, headers: {}, body: '{}'};
    },
  });

  const qr = await api.authQrStart();
  assert.equal(qr.token, 'qr115');
  assert.match(qr.qrUrl, /^https:\/\/115\.com\//);
  const prof = await api.accountProfile();
  assert.equal(prof.loggedIn, true);
  assert.equal(prof.nickname, '115测试');
  const h = await api.home();
  assert.ok(h.categories.length >= 1);
  assert.equal(h.items.length, 2);
  const sr = await api.search({keyword: 'demo'});
  assert.equal(sr.items.length, 1);
  assert.deepEqual(JSON.parse(JSON.stringify(await api.accountLogout())), {ok: true});
});

test('cloud-aliyun enforces guest login, starts QR, lists folder, loads profile, and clears session on logout', async () => {
  const guest = loadBundle('../plugins/cloud-aliyun.ycplugin');
  assert.deepEqual(JSON.parse(JSON.stringify(await guest.api.accountProfile())), {loggedIn: false});
  await assert.rejects(guest.api.home(), {code: 'E_LOGIN_REQUIRED'});

  const validSession = {
    accessToken: 'tok_ok',
    refreshToken: 'ref_ok',
    driveId: 'drv_1',
    defaultDriveId: 'drv_1',
    resourceDriveId: 'drv_res',
    expiresAt: Date.now() + 3600_000,
    nickname: '阿里缓存',
  };
  const {api, storage} = loadBundle('../plugins/cloud-aliyun.ycplugin', {
    storageInit: {ali_session_v1: validSession},
    handler: async (req, u) => {
      if (u.pathname.includes('/qrcode/generate.do')) {
        return {status: 200, headers: {}, body: JSON.stringify({content: {data: {ck: 'ck_ali', t: 1700000, codeContent: 'https://www.aliyundrive.com/o/qr'}}})};
      }
      if (u.pathname === '/v2/user/get') {
        return {status: 200, headers: {}, body: JSON.stringify({nick_name: '阿里用户', avatar: 'https://example.com/a.jpg', vip_identity: 'svip'})};
      }
      if (u.pathname === '/v2/databox/get_personal_info') {
        return {status: 200, headers: {}, body: JSON.stringify({personal_space_info: {used_size: 1000, total_size: 5000}})};
      }
      if (u.pathname === '/adrive/v3/file/list') {
        return {status: 200, headers: {}, body: JSON.stringify({items: [{file_id: 'f1', name: 'sample.mkv', type: 'file', category: 'video', size: 1048576}], next_marker: ''})};
      }
      return {status: 200, headers: {}, body: '{}'};
    },
  });

  const qr = await api.authQrStart();
  assert.equal(qr.token, 'ck_ali');
  const prof = await api.accountProfile();
  assert.equal(prof.loggedIn, true);
  assert.equal(prof.nickname, '阿里用户');
  const h = await api.home();
  assert.equal(h.items.length, 1);
  assert.deepEqual(JSON.parse(JSON.stringify(await api.accountLogout())), {ok: true});
  assert.equal(storage.has('ali_session_v1'), false);
});

test('cloud-baidu enforces guest login, starts QR, lists directory, loads profile, and logs out', async () => {
  const guest = loadBundle('../plugins/cloud-baidu.ycplugin');
  assert.deepEqual(JSON.parse(JSON.stringify(await guest.api.accountProfile())), {loggedIn: false});
  await assert.rejects(guest.api.home(), {code: 'E_LOGIN_REQUIRED'});

  const {api, storage} = loadBundle('../plugins/cloud-baidu.ycplugin', {
    cookies: {'pan.baidu.com': {BDUSS: 'bduss_val', STOKEN: 'stoken_val'}},
    handler: async (req, u) => {
      if (u.pathname === '/v2/api/getqrcode') {
        return {status: 200, headers: {}, body: 'tangram_guid_1({"sign":"bd_sign","imgurl":"passport.baidu.com/qr.png","errno":0})'};
      }
      if (u.pathname === '/api/loginStatus') {
        return {status: 200, headers: {}, body: JSON.stringify({errno: 0, login_info: {uk: 999, username: '百度测试'}})};
      }
      if (u.pathname === '/rest/2.0/xpan/nas') {
        return {status: 200, headers: {}, body: JSON.stringify({errno: 0, uk: 999, baidu_name: '百度用户', vip_type: 2})};
      }
      if (u.pathname === '/api/list') {
        return {status: 200, headers: {}, body: JSON.stringify({errno: 0, list: [{fs_id: 123, path: '/movie.mp4', server_filename: 'movie.mp4', isdir: 0, size: 2097152}]})};
      }
      return {status: 200, headers: {}, body: JSON.stringify({errno: 0})};
    },
  });

  const qr = await api.authQrStart();
  assert.equal(qr.token, 'bd_sign');
  const prof = await api.accountProfile();
  assert.equal(prof.loggedIn, true);
  assert.equal(prof.nickname, '百度用户');
  const h = await api.home();
  assert.equal(h.items.length, 1);
  storage.set('baidu_svip_cache_v1', {svip: true});
  assert.deepEqual(JSON.parse(JSON.stringify(await api.accountLogout())), {ok: true});
});

test('cloud-quark enforces guest login, starts QR, lists folder, loads profile, and logs out', async () => {
  const guest = loadBundle('../plugins/cloud-quark.ycplugin');
  assert.deepEqual(JSON.parse(JSON.stringify(await guest.api.accountProfile())), {loggedIn: false});
  await assert.rejects(guest.api.home(), {code: 'E_LOGIN_REQUIRED'});

  const {api} = loadBundle('../plugins/cloud-quark.ycplugin', {
    cookies: {'drive-pc.quark.cn': {__pus: 'qk_pus_1'}},
    handler: async (req, u) => {
      if (u.pathname === '/cas/ajax/getTokenForQrcodeLogin') {
        return {status: 200, headers: {}, body: JSON.stringify({status: 2000000, data: {members: {token: 'qk_tok'}}})};
      }
      if (u.pathname === '/1/clouddrive/member') {
        return {status: 200, headers: {}, body: JSON.stringify({status: 200, code: 0, data: {member_type: 'SUPER_VIP', use_capacity: 1024, total_capacity: 4096}})};
      }
      if (u.pathname === '/account/info') {
        return {status: 200, headers: {}, body: JSON.stringify({success: true, data: {nickname: '夸克用户', avatarUri: 'https://example.com/q.jpg'}})};
      }
      if (u.pathname === '/1/clouddrive/file/sort') {
        return {status: 200, headers: {}, body: JSON.stringify({status: 200, code: 0, data: {list: [{fid: 'qf1', file_name: 'clip.mp4', file: true, category: 1, size: 1024000}]}, metadata: {_total: 1}})};
      }
      return {status: 200, headers: {}, body: JSON.stringify({status: 200, code: 0, data: {}})};
    },
  });

  const qr = await api.authQrStart();
  assert.equal(qr.token, 'qk_tok');
  const prof = await api.accountProfile();
  assert.equal(prof.loggedIn, true);
  assert.equal(prof.nickname, '夸克用户');
  const h = await api.home();
  assert.equal(h.items.length, 1);
  assert.deepEqual(JSON.parse(JSON.stringify(await api.accountLogout())), {ok: true});
});

test('cloud-uc enforces guest login, starts QR, lists folder, loads profile, and logs out', async () => {
  const guest = loadBundle('../plugins/cloud-uc.ycplugin');
  assert.deepEqual(JSON.parse(JSON.stringify(await guest.api.accountProfile())), {loggedIn: false});
  await assert.rejects(guest.api.home(), {code: 'E_LOGIN_REQUIRED'});

  const {api} = loadBundle('../plugins/cloud-uc.ycplugin', {
    cookies: {'pc-api.uc.cn': {__pus: 'uc_pus_1'}},
    handler: async (req, u) => {
      if (u.pathname === '/cas/ajax/getTokenForQrcodeLogin') {
        return {status: 200, headers: {}, body: JSON.stringify({status: 2000000, data: {members: {token: 'uc_tok'}}})};
      }
      if (u.pathname === '/1/clouddrive/config') {
        return {status: 200, headers: {}, body: JSON.stringify({status: 200, code: 0, data: {}})};
      }
      if (u.pathname === '/account/info') {
        return {status: 200, headers: {}, body: JSON.stringify({success: true, data: {nickname: 'UC用户'}})};
      }
      if (u.pathname === '/1/clouddrive/file/sort') {
        return {status: 200, headers: {}, body: JSON.stringify({status: 200, code: 0, data: {list: [{fid: 'uf1', file_name: 'ep01.mp4', file: true, category: 1, size: 1024000}]}, metadata: {_total: 1}})};
      }
      return {status: 200, headers: {}, body: JSON.stringify({status: 200, code: 0, data: {}})};
    },
  });

  const qr = await api.authQrStart();
  assert.equal(qr.token, 'uc_tok');
  const prof = await api.accountProfile();
  assert.equal(prof.loggedIn, true);
  assert.equal(prof.nickname, 'UC用户');
  const h = await api.home();
  assert.equal(h.items.length, 1);
  assert.deepEqual(JSON.parse(JSON.stringify(await api.accountLogout())), {ok: true});
});

// ==================== Core Regular Plugins ====================

test('video-renren supports home, search, detail, trailer play, profile, and logout', async () => {
  const {api} = loadBundle('../plugins/video-renren.ycplugin', {
    storageInit: {rr_token: 'tok_rr_1'},
    handler: async (req, u) => {
      if (u.pathname === '/m-station/app/category') {
        return {status: 200, headers: {}, body: JSON.stringify({code: '0000', data: [{name: '美剧', target: 'US'}]})};
      }
      if (u.pathname === '/m-station/top/home') {
        return {status: 200, headers: {}, body: JSON.stringify({code: '0000', data: []})};
      }
      if (u.pathname === '/m-station/app/page') {
        return {status: 200, headers: {}, body: JSON.stringify({code: '0000', data: {sections: [{content: [{id: 101, title: '示例剧集', cover: 'https://img.example.com/1.jpg'}]}]}})};
      }
      if (u.pathname === '/m-station/search/drama') {
        return {status: 200, headers: {}, body: JSON.stringify({code: '0000', data: {searchDramaList: [{id: 101, title: '示例剧集', cover: 'https://img.example.com/1.jpg'}]}})};
      }
      if (u.pathname === '/m-station/drama/page') {
        return {status: 200, headers: {}, body: JSON.stringify({code: '0000', data: {dramaInfo: {id: 101, title: '示例剧集', cover: 'https://img.example.com/1.jpg'}, episodeList: [{sid: 'ep1', episodeNo: 1, title: '第1集'}]}})};
      }
      if (u.pathname === '/m-station/user/profile') {
        return {status: 200, headers: {}, body: JSON.stringify({code: '0000', data: {user: {id: 88, nickName: '人人剧迷', level: 5}}})};
      }
      return {status: 200, headers: {}, body: JSON.stringify({code: '0000', data: {}})};
    },
  });

  const h = await api.home();
  assert.ok(h.categories.some(c => c.id === 'pos:US'));
  const sr = await api.search({keyword: '示例'});
  assert.equal(sr.items[0].id, '101');
  const d = await api.detail({id: '101'});
  assert.equal(d.title, '示例剧集');
  const tr = await api.play({episodeId: 'trailer:' + encodeURIComponent('https://cdn.example.com/preview.m3u8')});
  assert.equal(tr.url, 'https://cdn.example.com/preview.m3u8');
  const prof = await api.accountProfile();
  assert.equal(prof.loggedIn, true);
  assert.equal(prof.nickname, '人人剧迷');
  await api.accountLogout();
  assert.deepEqual(JSON.parse(JSON.stringify(await api.accountProfile())), {loggedIn: false});
});

test('novel-qimao supports home, category, search, detail, chapters, and content', async () => {
  const book = {book_id: '2001', title: '测试仙侠', author: '作者甲', image_link: 'https://cdn.wtzw.com/b.jpg', words_num: 120000, is_over: '0', score: '9.2', category_1_name: '仙侠'};
  const {api} = loadBundle('../plugins/novel-qimao.ycplugin', {
    handler: async (req, u) => {
      if (u.pathname === '/api/rank/book-list') {
        return {status: 200, headers: {}, body: JSON.stringify({code: 1, data: {table_data: [book], page_data: {count: 40, page_size: 20}}})};
      }
      if (u.pathname === '/api/search/result') {
        return {status: 200, headers: {}, body: JSON.stringify({code: 1, data: {search_list: [book], page_data: {count: 1, page_size: 20}}})};
      }
      if (u.pathname === '/api/book-detail/main-info') {
        return {status: 200, headers: {}, body: JSON.stringify({code: 1, data: {book_detail: {...book, catalogue_num: 2}}})};
      }
      if (u.pathname === '/api/book-detail/intro') {
        return {status: 200, headers: {}, body: JSON.stringify({code: 1, data: {intro: '这是一本测试小说简介。'}})};
      }
      if (u.pathname === '/api/book/chapter-list') {
        return {status: 200, headers: {}, body: JSON.stringify({code: 1, data: {chapters: [{id: 'c1', title: '第一章 启程', is_vip: '0', words: 2500}]}})};
      }
      if (u.pathname === '/api/book/chapter') {
        return {status: 200, headers: {}, body: JSON.stringify({code: 1, data: {chapter: {title: '第一章 启程', is_vip: '0'}, content: '<p>第一段正文内容。</p><p>第二段正文内容。</p>'}})};
      }
      return {status: 200, headers: {}, body: JSON.stringify({code: 1, data: {}})};
    },
  });

  const h = await api.home();
  assert.ok(h.categories.length >= 1);
  assert.equal(h.items[0].id, '2001');
  assert.equal(h.hasMore, true);
  const sr = await api.search({keyword: '仙侠'});
  assert.equal(sr.items[0].title, '测试仙侠');
  const d = await api.detail({id: '2001'});
  assert.equal(d.desc, '这是一本测试小说简介。');
  const chs = await api.chapters({id: '2001'});
  assert.equal(chs.chapters[0].id, 'c1');
  const body = await api.content({bookId: '2001', chapterId: 'c1'});
  assert.equal(body.paragraphs.length, 2);
  assert.match(body.text, /第一段正文内容/);
});

test('novel-wikisource supports curated home, search, detail/chapters, and zh-hans content', async () => {
  const {api} = loadBundle('../plugins/novel-wikisource.ycplugin', {
    handler: async (req, u) => {
      const action = u.searchParams.get('action');
      if (action === 'query' && u.searchParams.get('list') === 'search') {
        return {status: 200, headers: {}, body: JSON.stringify({query: {search: [{title: '道德经/第一章', snippet: '道可道'}]}, continue: {sroffset: 30}})};
      }
      if (action === 'parse') {
        const page = u.searchParams.get('page');
        if (page === '道德经') {
          return {status: 200, headers: {}, body: JSON.stringify({parse: {title: '道德经', displaytitle: '道德经', text: {'*': '<div><a href="/wiki/%E9%81%93%E5%BE%B7%E7%BB%8F/%E7%AC%AC%E4%B8%80%E7%AB%A0">第一章</a></div>'}}})};
        }
        return {status: 200, headers: {}, body: JSON.stringify({parse: {title: '道德经/第一章', displaytitle: '道德经/第一章', text: {'*': '<div class="mw-parser-output"><p>道可道，非常道。名可名，非常名。</p></div>'}}})};
      }
      return {status: 200, headers: {}, body: '{}'};
    },
  });

  const h = await api.home();
  assert.ok(h.categories.length >= 1);
  assert.ok(h.items.length >= 1);
  const sr = await api.search({keyword: '道德经'});
  assert.equal(sr.items[0].id, '道德经');
  const chs = await api.chapters({id: '道德经'});
  assert.equal(chs.chapters[0].id, '道德经/第一章');
  const content = await api.content({bookId: '道德经', chapterId: '道德经/第一章'});
  assert.ok(content.paragraphs.length >= 1);
  assert.match(content.paragraphs.join('\n'), /道可道，非常道/);
});

test('comic-mangadex restricts ratings to safe/suggestive, skips external chapters, and resolves pages', async () => {
  const mangaObj = {
    id: 'm-101',
    attributes: {title: {zh: '示例漫画', en: 'Sample Manga'}, description: {zh: '中文简介'}, status: 'ongoing', tags: []},
    relationships: [
      {type: 'cover_art', attributes: {fileName: 'cov.jpg'}},
      {type: 'author', attributes: {name: '漫画作者'}},
    ],
  };
  const {api, requests} = loadBundle('../plugins/comic-mangadex.ycplugin', {
    handler: async (req, u) => {
      if (u.pathname === '/manga') {
        return {status: 200, headers: {}, body: JSON.stringify({data: [mangaObj], total: 1})};
      }
      if (u.pathname === '/manga/m-101') {
        return {status: 200, headers: {}, body: JSON.stringify({data: mangaObj})};
      }
      if (u.pathname === '/manga/m-101/feed') {
        return {
          status: 200,
          headers: {},
          body: JSON.stringify({
            total: 2,
            data: [
              {id: 'ch-ext', attributes: {chapter: '1', translatedLanguage: 'zh', pages: 10, externalUrl: 'https://external.example/1'}},
              {id: 'ch-1', attributes: {chapter: '1', translatedLanguage: 'zh', pages: 2, title: '第一话'}},
            ],
          }),
        };
      }
      if (u.pathname === '/at-home/server/ch-1') {
        return {status: 200, headers: {}, body: JSON.stringify({baseUrl: 'https://uploads.mangadex.org', chapter: {hash: 'h1', dataSaver: ['p1.jpg', 'p2.jpg']}})};
      }
      return {status: 200, headers: {}, body: '{}'};
    },
  });

  const h = await api.home();
  assert.equal(h.items[0].id, 'm-101');
  assert.equal(h.items[0].cover, 'https://uploads.mangadex.org/covers/m-101/cov.jpg.256.jpg');
  assert.match(requests[0].url, /contentRating%5B%5D=safe/);
  assert.doesNotMatch(requests[0].url, /pornographic|erotica/);
  const sr = await api.search({keyword: '示例'});
  assert.equal(sr.items[0].title, '示例漫画');
  const d = await api.detail({id: 'm-101'});
  assert.deepEqual(Array.from(d.chapters, c => c.id), ['ch-1']);
  const p = await api.pages({chapterId: 'ch-1'});
  assert.deepEqual(Array.from(p.images, i => i.url), ['https://uploads.mangadex.org/data-saver/h1/p1.jpg', 'https://uploads.mangadex.org/data-saver/h1/p2.jpg']);
});

// ==================== Remaining 6 Extension Plugins ====================

test('rss-techcn and rss-techworld parse RSS/Atom, reject unsafe links, deduplicate, and pass timeout', async () => {
  const rssDoc = '<rss><channel>' +
    '<item><title><![CDATA[科技快讯 &amp; 评测]]></title><guid>id-1</guid><link>https://example.org/post-1</link><description><![CDATA[<p>科技正文</p>]]></description></item>' +
    '<item><title>Duplicate</title><guid>id-1</guid><link>https://example.org/post-1</link></item>' +
    '<item><title>XSS</title><guid>id-2</guid><link>javascript:alert(1)</link></item>' +
    '</channel></rss>';
  const atomDoc = '<feed><entry><id>a-1</id><title>Atom Entry</title><link rel="alternate" href="https://example.org/atom-1"/><updated>2026-12-29T00:00:00Z</updated><content>Atom Body</content></entry></feed>';

  for (const name of ['rss-techcn', 'rss-techworld']) {
    const {api, requests} = loadBundle(`../extensions/${name}.ycplugin`, {
      handler: async (req, u) => ({status: 200, headers: {}, body: u.pathname.includes('atom') ? atomDoc : rssDoc}),
    });
    const {feeds, groups} = await api.feeds();
    assert.ok(feeds.length >= 5, name);
    assert.ok(groups.length >= 1, name);
    for (const feed of feeds) {
      const a = await api.articles({feedId: feed.id, page: 1});
      assert.equal(a.items.length, 1, `${name}:${feed.id}`);
      assert.match(a.items[0].link, /^https:\/\//);
      assert.ok((await api.article({feedId: feed.id, id: a.items[0].id})).content);
      assert.equal((await api.articles({feedId: feed.id, query: 'nonexistent'})).items.length, 0);
    }
    assert.ok(requests.every(r => r.timeout === 15000), `${name} explicit timeout`);
  }
});

test('tool-freedictionary, tool-hko, tool-pokeapi, and tool-usgs expose valid read-only recipes', async () => {
  for (const name of ['tool-freedictionary', 'tool-hko', 'tool-pokeapi', 'tool-usgs']) {
    const {api, manifest} = loadBundle(`../extensions/${name}.ycplugin`);
    assert.equal(manifest.type, 'tool', name);
    assert.equal(manifest.toolApiVersion, 1, name);
    const {tools} = await api.catalog();
    assert.ok(Array.isArray(tools) && tools.length >= 1, name);
    for (const tool of tools) {
      const {request, inputs = [], output} = tool.recipe;
      assert.equal(request.method, 'GET', `${name}:${tool.id}`);
      const u = new URL(request.url.replace(/\{\w+\}/g, 'sample'));
      assert.equal(u.protocol, 'https:', `${name}:${tool.id}`);
      assert.ok(manifest.permissions.http.includes(u.hostname), `${name}:${tool.id} host ${u.hostname}`);
      assert.ok(Number(request.timeoutMs || request.timeout) >= 5000, `${name}:${tool.id} explicit timeout`);
      const placeholders = [...request.url.matchAll(/\{(\w+)\}/g)].map(m => m[1]).sort();
      const inputIds = Array.from(inputs, i => i.id).sort();
      assert.deepEqual(placeholders, inputIds, `${name}:${tool.id} placeholders match inputs`);
      assert.ok(Array.isArray(output?.components) && output.components.length >= 1, `${name}:${tool.id} output`);
    }
  }
});
