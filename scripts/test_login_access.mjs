import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';

const root = new URL('../plugins/', import.meta.url);
const bundle = name => JSON.parse(readFileSync(new URL(name + '.ycplugin', root), 'utf8'));
const login = { code: 'E_LOGIN_REQUIRED' };
const denied = { code: 'E_PERMISSION' };

function fixture(name, handler, { settings = {}, cookies = {}, storage = new Map() } = {}) {
  const { manifest, files } = bundle(name);
  const calls = [];
  async function request(req) {
    const url = new URL(req.url);
    const call = { ...req, url, path: url.pathname, method: req.method || 'GET' };
    calls.push(call);
    if (!handler) throw new Error('Unexpected HTTP call to ' + url.hostname);
    const [status, body = {}] = await handler(call);
    return { status, url: url.href, headers: {}, body: typeof body === 'string' ? body : JSON.stringify(body) };
  }
  const host = {
    error: (code, message) => Object.assign(new Error(message), { code }),
    log() {}, storage, settings,
    html: { parse: () => ({ select: () => [], selectFirst: () => null }) },
    cookie: { get: (url, key) => cookies[new URL(url).hostname]?.[key] || '' },
    crypto: {
      hmac: () => 'fixture-signature', randomHex: n => 'ab'.repeat(n),
      sha1: () => 'fixture-digest', sha256: value => 'owner-' + value, md5: () => '0'.repeat(32),
    },
    http: { request, get: (url, opts) => request({ ...opts, url, method: 'GET' }) },
  };
  const code = files[manifest.entry].replace('export default ', 'return ');
  const api = vm.runInNewContext('(function () {\n' + code + '\n})()', { host, URL, URLSearchParams, TextEncoder, TextDecoder });
  return { api, calls, storage };
}

test('login descriptions distinguish guests, non-members and members across package and subscription', () => {
  const entries = ['subscription.json', ...readdirSync(new URL('../subscriptions/', root)).map(f => '../subscriptions/' + f)]
    .flatMap(f => JSON.parse(readFileSync(new URL(f, root), 'utf8')).plugins);
  for (const file of readdirSync(root).filter(f => f.endsWith('.ycplugin') && !f.startsWith('cloud-'))) {
    const name = file.replace('.ycplugin', '');
    const { manifest: m } = bundle(name);
    if (!m.permissions.login && name !== 'hp-pica') continue;
    if (m.permissions.login) {
      assert.equal(new URL(m.loginUrl).protocol, 'https:', name);
      const api = fixture(name).api;
      if (m.capabilities.includes('accountProfile')) assert.equal(typeof api.accountProfile, 'function', name);
    }
    assert.match(m.description, /游客/, name);
    assert.match(m.description, /非会员/, name);
    assert.match(m.description.replaceAll('非会员', ''), /会员/, name);
    const rows = entries.filter(e => e.id === m.id);
    assert.ok(rows.length, name);
    for (const row of rows) {
      assert.equal(row.version, m.version, name);
      assert.equal(row.description, m.description, name);
    }
  }
});

const settings = { account: 'fixture', password: '@@secret:password@@' };
function kanjuServer(options) {
  return ({ path, method }) => {
    if (path === '/v1/users/me') return [200, options.id
      ? { authenticated: true, id: options.id, nickname: 'Sample' }
      : { authenticated: false, id: 'guest' }];
    if (path === '/v1/users/password/login') {
      options.id = options.signInAs;
      return [options.loginStatus || 200];
    }
    if (path === '/v1/users/me/preferences' && method === 'PUT') return [options.confirmStatus || 200];
    if (path === '/v1/midnight-theater/access') return [options.access || 200, { allowed: options.allowed !== false }];
    if (path === '/v1/midnight-theater/discovery') return [200, { watching: [] }];
    if (path.startsWith('/v1/playback/episodes/')) return [options.playStatus || 401];
    if (path.startsWith('/v1/playback/adult-access/')) return [options.creditStatus || 402];
    throw new Error('Unexpected path ' + path);
  };
}

for (const name of ['video-kanju', 'video-kanju-adult']) {
  test(name + ' prefers an existing session and verifies automatic login after expiry', async () => {
    const state = { id: 'one', signInAs: 'two' };
    const { api, calls, storage } = fixture(name, kanjuServer(state), { settings });
    assert.equal((await api.accountProfile()).id, 'one');
    assert.equal(calls.length, 1);
    state.id = null;
    assert.equal((await api.accountProfile()).id, 'two');
    assert.deepEqual(calls.map(c => c.method), ['GET', 'GET', 'POST', 'GET']);
    const post = calls[2];
    assert.equal(post.url.origin, 'https://kanju.ai');
    assert.equal(post.redirect, 'manual');
    assert.equal(JSON.parse(post.body).password, settings.password);
    assert.ok(!JSON.stringify([...storage]).includes(settings.password));
    await api.accountLogout();
    state.id = null;
    assert.equal((await api.accountProfile()).loggedIn, false);
    assert.equal(calls.filter(c => c.method === 'POST').length, 1);
  });

  test(name + ' never retries a rejected password or falls back to account creation', async () => {
    const { api, calls } = fixture(name, kanjuServer({ loginStatus: 401 }), { settings });
    await assert.rejects(api.accountProfile(), login);
    await assert.rejects(api.accountProfile(), { code: 'E_RATE_LIMIT' });
    assert.equal(calls.filter(c => c.method === 'POST').length, 1);
    const disabled = fixture(name, kanjuServer({}), { settings: { ...settings, autoLogin: 'off' } });
    assert.equal((await disabled.api.accountProfile()).loggedIn, false);
    assert.equal(disabled.calls.length, 1);
  });
}

test('Kanju honors the host cookie boundary and reports a rejected episode', async () => {
  const { api, calls } = fixture('video-kanju', kanjuServer({ id: 'one' }), {
    settings, cookies: { 'kanju51.com': { ai_movie_session: 'fixture' } },
  });
  await assert.rejects(api.play({ id: '42' }), login);
  assert.ok(calls.every(c => c.url.hostname === 'kanju51.com' && !c.headers.Cookie && !c.body));
});

test('midnight access requires a confirmed session, separate consent, and server authorization', async () => {
  const guest = fixture('video-kanju-adult', kanjuServer({}));
  await assert.rejects(guest.api.home(), login);
  assert.deepEqual(guest.calls.map(c => c.path), ['/v1/users/me']);
  const basic = fixture('video-kanju-adult', kanjuServer({ id: 'one', allowed: false }));
  await assert.rejects(basic.api.home(), denied);
  assert.ok(basic.calls.every(c => c.method === 'GET'));
  const state = { id: 'one' };
  const { api, calls } = fixture('video-kanju-adult', kanjuServer(state), { settings: { autoConfirm: 'on' } });
  await api.home();
  await api.home();
  state.id = 'two';
  state.access = 403;
  await assert.rejects(api.home(), denied);
  assert.equal(calls.filter(c => c.method === 'PUT').length, 1);
  assert.equal(calls.at(-1).path, '/v1/midnight-theater/access');
  assert.equal(calls.filter(c => c.path.endsWith('/discovery')).length, 2);
});

test('midnight legacy session recovery does not retry charges or log in on permission denial', async () => {
  const storage = new Map([['auto.account', 'legacy'], ['auto.password', 'local-fixture']]);
  const { api, calls } = fixture('video-kanju-adult', kanjuServer({ signInAs: 'one' }), { storage });
  await assert.rejects(api.play({ episodeId: 'cat:123|test' }), { code: 'E_RATE_LIMIT' });
  assert.equal(calls.filter(c => c.path.includes('adult-access')).length, 1);
  assert.equal(calls.filter(c => c.path.includes('password/login')).length, 1);
  assert.ok(!calls.some(c => c.path.includes('register') || c.path.includes('captcha')));
});

test('YouTube Music reuses only its own session and respects the account response', async () => {
  const cookies = { 'music.youtube.com': { SAPISID: 'sample' } };
  const state = { loggedOut: false };
  const { api, calls } = fixture('music-ytmusic', ({ path }) => {
    if (path.endsWith('/account_menu')) return [200, { responseContext: { mainAppWebResponseContext: state } }];
    return [200, { playabilityStatus: { status: 'UNPLAYABLE' } }];
  }, { cookies });
  assert.equal((await api.accountProfile()).loggedIn, true);
  assert.match(calls[0].headers.Authorization, /^SAPISIDHASH /);
  await assert.rejects(api.play({ id: 'a1234567890' }), denied);
  assert.equal(calls.length, 2);
  assert.ok(calls.every(c => c.url.origin === 'https://music.youtube.com' && !c.headers.Cookie));
  state.loggedOut = true;
  assert.equal((await api.accountProfile()).loggedIn, false);
  const guest = fixture('music-ytmusic', () => [200, { playabilityStatus: { status: 'LOGIN_REQUIRED' } }]);
  await assert.rejects(guest.api.play({ id: 'a1234567890' }), login);
  assert.equal(guest.calls.length, 1);
  assert.ok(!guest.calls[0].headers.Authorization);
});

test('Pixiv validates a browser session with the origin instead of relying on the manual field', async () => {
  const cookies = { 'www.pixiv.net': { PHPSESSID: 'from-browser' } };
  let status = 200;
  const { api, calls } = fixture('hp-pixiv', () => [status, { error: false, body: { following: 0 } }],
    { cookies, settings: { phpsessid: '@@secret:phpsessid@@' } });
  assert.equal((await api.accountProfile()).loggedIn, true);
  assert.equal(calls[0].path, '/ajax/user/extra');
  assert.ok(!calls[0].headers.Cookie);
  status = 401;
  assert.equal((await api.accountProfile()).loggedIn, false);
});

test('E-Hentai checks the server identity against the current domain only', async () => {
  let id = '42';
  const { api, calls } = fixture('hp-ehentai', () => [200, 'var apiuid = ' + id + ';'],
    { cookies: { 'e-hentai.org': { ipb_member_id: '42' } } });
  assert.equal((await api.accountProfile()).loggedIn, true);
  id = '43';
  assert.equal((await api.accountProfile()).loggedIn, false);
  assert.ok(calls.every(c => c.url.origin === 'https://e-hentai.org' && !c.headers?.Cookie));
});

test('Fansly requires a validated site session and does not save it a second time', async () => {
  const cookies = { 'fansly.com': {} };
  const { api, calls, storage } = fixture('hp-fansly', ({ path }) => {
    if (path.endsWith('/versioning')) return [200, { success: true, response: { ts: Date.now() } }];
    if (path.endsWith('/device/id')) return [200, { success: true, response: '123456789012345' }];
    if (path.endsWith('/account/me')) return [200, { success: true, response: { account: { id: '123456789012345', username: 'GuestResult' } } }];
    throw new Error(path);
  }, { cookies });
  assert.equal((await api.accountProfile()).loggedIn, false);
  assert.equal(calls.length, 0);
  cookies['fansly.com'].session_active_session = JSON.stringify({ id: '123456789012345', token: 'synthetic-account-value' });
  assert.equal((await api.accountProfile()).nickname, 'GuestResult');
  assert.ok(!JSON.stringify([...storage]).includes('synthetic-account-value'));
  delete cookies['fansly.com'].session_active_session;
  assert.equal((await api.accountProfile()).loggedIn, false);
});

for (const [name, id] of [
  ['hp-drama91', 'duanju/1'], ['hp-huangdou', '1'], ['hp-jasmr', 'RJ12345'],
  ['hp-soop', 'test/1'], ['hp-soop-recording', '1'], ['hp-soop-shortvideo', '1'],
  ['hp-myfans', '1'],
]) {
  test(name + ' reports login and access denials separately at playback', async () => {
    for (const [status, expected] of [[401, login], [403, denied]]) {
      const { api } = fixture(name, () => [status]);
      await assert.rejects(api.play({ id, episodeId: '1' }), expected);
    }
  });
}

for (const [name, type] of [['hp-soop-recording', 'REVIEW'], ['hp-soop-shortvideo', 'CATCH']]) {
  test(name + ' differentiates authentication from a paid recording', async () => {
    const data = { title_no: 1, file_type: type, vod_category: '00130000', hash_tags: ['비키니'], adult_status: 'notLogin' };
    const { api } = fixture(name, () => [200, { result: 1, data }]);
    await assert.rejects(api.play({ id: '1' }), login);
    data.adult_status = 'success';
    data.is_paid = true;
    await assert.rejects(api.play({ id: '1' }), denied);
  });
}

test('FANBOX locks and site rejection take precedence over a cover preview', async () => {
  const locked = fixture('hp-fanbox', () => [200, { body: { id: 1, isRestricted: true } }]);
  await assert.rejects(locked.api.pages({ mangaId: '1', chapterId: '1' }), denied);
  const guest = fixture('hp-fanbox', () => [401]);
  await assert.rejects(guest.api.detail({ id: '1' }), login);
});

test('THDH follows the paginated catalog and stops at the last nonempty page', async () => {
  const prefix = '/index.php/vod/show/id/34';
  const card = id => `<a href="/index.php/vod/detail/id/${id}.html">
    <div class="module-poster-item-title">Item ${id}</div></a>`;
  const { api, calls } = fixture('video-thdh', ({ path }) => {
    if (path === prefix + '.html') {
      return [200, card(1) + card(1) + `<a href="${prefix}/page/2.html">2</a>`];
    }
    assert.equal(path, prefix + '/page/2.html');
    return [200, card(2) + `<div id="page">
      <a href="${prefix}/page/1.html">1</a>
      <span class="page-link page-number page-current display">2</span>
      <a class="page-next" href="${prefix}/page/2.html">Next</a>
      <a href="/index.php/vod/show/id/35/page/3.html">Other</a>
    </div>`];
  });
  const first = await api.category({ id: 't34', page: 1 });
  const last = await api.category({ id: 't34', page: 2 });
  assert.deepEqual(Array.from(first.items, item => item.id), ['1']);
  assert.equal(first.hasMore, true);
  assert.deepEqual(Array.from(last.items, item => item.id), ['2']);
  assert.equal(last.hasMore, false);
  assert.equal(calls.length, 2);
});

test('no access is inferred from poster paths or paid-page metadata', async () => {
  for (const [html, expected] of [['请先登录', login], ['您没有权限访问', denied], ['<div></div>', { code: 'E_NOT_FOUND' }]]) {
    const { api, calls } = fixture('video-thdh', () => [200, html]);
    await assert.rejects(api.play({ episodeId: '42:1:1' }), expected);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].path, '/index.php/vod/play/id/42/sid/1/nid/1.html');
  }
});

test('Pica requires a configured login and never creates an account in the background', async () => {
  const { api, calls } = fixture('hp-pica');
  await assert.rejects(api.home(), login);
  assert.equal(calls.length, 0);
});

test('web reader HTTP 401 requires login without forwarding credentials to mirrors', async () => {
  const comic = fixture('comic-baozimh', () => [401]);
  await assert.rejects(comic.api.pages({ mangaId: 'one', chapterId: '1' }), login);
  assert.equal(comic.calls.length, 1);
  const book = fixture('novel-fanqie', () => [401]);
  await assert.rejects(book.api.content({ chapterId: '1' }), login);
});

test('cinema restricts automatic login to the built-in Kanju service, even with a custom catalog', async () => {
  const storage = new Map([['kj_sig_v1', { key: 'fixture', ts: Date.now() }]]);
  const options = { ...settings, kanjuHost: 'https://kanju.ai' };
  const { api, calls } = fixture('video-cinema', kanjuServer({ signInAs: 'one' }), { storage, settings: options });
  assert.equal((await api.accountProfile()).id, 'one');
  assert.equal(calls.filter(c => c.method === 'POST').length, 1);
  assert.ok(calls.every(c => c.url.hostname === 'kanju.ai' && c.redirect === 'manual'));
  const custom = fixture('video-cinema', null, { settings: { ...settings, kanjuHost: 'https://other.example' } });
  await assert.rejects(custom.api.accountProfile(), denied);
  assert.equal(custom.calls.length, 0);
});

function picaServer({ path }) {
  if (path === '/cdn-cgi/trace') return [200, 'ip=192.0.2.8\n'];
  if (path === '/init') return [404];
  if (path === '/categories') return [200, { code: 200 }];
  if (path === '/auth/sign-in') return [200, { code: 200, data: { token: 'synthetic-session' } }];
  if (path === '/users/profile') return [200, { code: 200, data: { user: { name: 'tester' } } }];
  if (path === '/comics/leaderboard') return [200, { code: 200, data: { comics: [] } }];
  throw new Error('Unexpected path ' + path);
}

test('Pica signs in once with the selected account and never reuses a different user’s session', async () => {
  const options = { settings: { email: 'test-user', password: settings.password, channel: '1' }, storage: new Map() };
  const initial = fixture('hp-pica', picaServer, options);
  await initial.api.home();
  assert.equal(initial.calls.filter(c => c.path === '/auth/sign-in').length, 1);
  assert.ok(!JSON.stringify([...options.storage]).includes(settings.password));
  const same = fixture('hp-pica', picaServer, options);
  await same.api.home();
  assert.ok(!same.calls.some(c => c.path === '/auth/sign-in'));
  options.settings.email = 'other-user';
  const other = fixture('hp-pica', picaServer, options);
  await other.api.home();
  assert.equal(other.calls.filter(c => c.path === '/auth/sign-in').length, 1);
  assert.ok([...initial.calls, ...other.calls].filter(c => c.body?.includes(settings.password))
    .every(c => c.path === '/auth/sign-in' && c.url.origin === 'https://picaapi.picacomic.com'));
});

test('Pica can restore an existing local account, and stops on opt-out', async () => {
  const managedAccount = { email: 'legacy', password: 'test-only' };
  const storage = new Map([['park.store', { managedAccount }]]);
  const previous = fixture('hp-pica', picaServer, { storage });
  await previous.api.home();
  assert.equal(previous.calls.filter(c => c.path === '/auth/sign-in').length, 1);
  assert.ok(!previous.calls.some(c => c.path === '/auth/register'));
  assert.equal(storage.get('park.store').managedAccount.email, 'legacy');
  const optedOut = fixture('hp-pica', null, { storage, settings: { managedAccount: 'off' } });
  await assert.rejects(optedOut.api.home(), login);
  assert.equal(optedOut.calls.length, 0);
});

test('Pica retries an expired session only once and uses the renewed session for the read', async () => {
  const storage = new Map([['park.store', { credentials: { owner: 'owner-fixture' }, token: 'stale' }]]);
  const { api, calls } = fixture('hp-pica', req => {
    if (req.path === '/comics/leaderboard' && req.headers.authorization === 'stale') return [401];
    return picaServer(req);
  }, { storage, settings: { email: 'fixture', password: settings.password } });
  await api.home();
  assert.equal(calls.filter(c => c.path === '/auth/sign-in').length, 1);
  assert.deepEqual(calls.filter(c => c.path === '/comics/leaderboard').map(c => c.headers.authorization),
    ['stale', 'synthetic-session']);
});

test('simultaneous profile refreshes use a single login attempt', async () => {
  const { api, calls } = fixture('video-kanju-adult', kanjuServer({ signInAs: 'shared' }), { settings });
  const list = await Promise.all([api.accountProfile(), api.accountProfile()]);
  assert.deepEqual(list.map(item => item.id), ['shared', 'shared']);
  assert.equal(calls.filter(c => c.method === 'POST').length, 1);
});

test('failed confirmation cannot authorize content or trigger another login', async () => {
  const { api, calls } = fixture('video-kanju-adult', kanjuServer({ id: 'one', confirmStatus: 403 }),
    { settings: { ...settings, autoConfirm: 'on' } });
  await assert.rejects(api.home(), denied);
  assert.deepEqual(calls.map(c => c.method), ['GET', 'PUT']);
});

test('membership gates still apply to authenticated readers', async () => {
  const locked = fixture('comic-baozimh', () => [200, '会员专属']);
  await assert.rejects(locked.api.pages({ mangaId: 'one', chapterId: '1' }), denied);
  const gated = fixture('novel-fanqie', () => [200, '请先登录后阅读']);
  await assert.rejects(gated.api.content({ chapterId: '2' }), login);
});

test('site verification uses a previously confirmed browser state without setting cookies', async () => {
  const challenge = () => [200, '<div id="av-wrapper"></div>'];
  const fresh = fixture('hp-spankbang', challenge);
  await assert.rejects(fresh.api.home(), { code: 'E_CF_REQUIRED' });
  const previous = fixture('hp-spankbang', challenge, {
    cookies: { 'spankbang.com': { av: 'simple', age_pass: '1' } },
  });
  await previous.api.home();
  assert.ok(previous.calls.every(c => !c.headers.Cookie));
  const other = fixture('hp-ixxx', () => [200, '<dialog id="splash-page" open></dialog>']);
  await assert.rejects(other.api.home(), { code: 'E_CF_REQUIRED' });
  assert.ok(other.calls.every(c => !c.headers.Cookie));
});
