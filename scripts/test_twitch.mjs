import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash, randomBytes} from 'node:crypto';

const pluginPath = new URL('../plugins/live-twitch.ycplugin', import.meta.url);
const preview = login => `https://static-cdn.jtvnw.net/previews-ttv/live_user_${login}-440x248.jpg`;
const avatar = login => `https://static-cdn.jtvnw.net/jtv_user_pictures/${login}-profile_image-150x150.png`;

function makeStream(login, extra = {}) {
  return {
    id: 'st-' + login,
    title: extra.title || `${login} 直播中`,
    viewersCount: extra.viewersCount ?? 12345,
    language: extra.language || 'ZH',
    isMature: Boolean(extra.isMature),
    previewImageURL: extra.previewImageURL !== undefined ? extra.previewImageURL : preview(login),
    broadcaster: {
      id: 'u-' + login,
      login,
      displayName: extra.displayName || login.toUpperCase(),
      profileImageURL: avatar(login),
    },
    game: extra.game === null ? null : (extra.game || {id: 'g-1', slug: 'just-chatting', displayName: '谈天说地'}),
  };
}

const masterM3u8 = [
  '#EXTM3U',
  '#EXT-X-TWITCH-INFO:NODE="video-weaver.hkg01"',
  '#EXT-X-MEDIA:TYPE=VIDEO,GROUP-ID="chunked",NAME="1080p60 (source)",AUTOSELECT=YES,DEFAULT=YES',
  '#EXT-X-STREAM-INF:BANDWIDTH=2600000,RESOLUTION=1920x1080,VIDEO="chunked",FRAME-RATE=60.000',
  'https://use21.playlist.ttvnw.net/v1/playlist/source.m3u8',
  '#EXT-X-MEDIA:TYPE=VIDEO,GROUP-ID="720p60",NAME="720p60",AUTOSELECT=YES,DEFAULT=YES',
  '#EXT-X-STREAM-INF:BANDWIDTH=3200000,RESOLUTION=1280x720,VIDEO="720p60",FRAME-RATE=60.000',
  'https://use21.playlist.ttvnw.net/v1/playlist/720p60.m3u8',
  '#EXT-X-MEDIA:TYPE=VIDEO,GROUP-ID="480p30",NAME="480p",AUTOSELECT=YES,DEFAULT=YES',
  '#EXT-X-STREAM-INF:BANDWIDTH=1400000,RESOLUTION=852x480,VIDEO="480p30",FRAME-RATE=30.000',
  'https://evil.example.org/hijack.m3u8',
  '#EXT-X-MEDIA:TYPE=VIDEO,GROUP-ID="360p30",NAME="360p",AUTOSELECT=YES,DEFAULT=YES',
  '#EXT-X-STREAM-INF:BANDWIDTH=800000,RESOLUTION=640x360,VIDEO="360p30",FRAME-RATE=30.000',
  'https://use21.playlist.ttvnw.net/v1/playlist/360p.m3u8',
  '#EXT-X-MEDIA:TYPE=VIDEO,GROUP-ID="audio_only",NAME="Audio Only",AUTOSELECT=NO,DEFAULT=NO',
  '#EXT-X-STREAM-INF:BANDWIDTH=160000,VIDEO="audio_only"',
  'https://use21.playlist.ttvnw.net/v1/playlist/audio.m3u8',
].join('\n');

function createPlugin(handler, {cookies = {}, cookieMode = 'map', storage = new Map()} = {}) {
  const {manifest, files} = JSON.parse(readFileSync(pluginPath, 'utf8'));
  const calls = [];
  async function request(req) {
    const u = new URL(req.url);
    assert.ok(manifest.permissions.http.includes(u.hostname), `Unauthorized host: ${u.hostname}`);
    calls.push({url: u.href, host: u.hostname, method: req.method || 'GET', headers: req.headers || {}, body: req.body});
    const out = await handler({url: u, method: req.method || 'GET', headers: req.headers || {}, body: req.body});
    if (out instanceof Error) throw out;
    if (typeof out === 'number') return {status: out, body: ''};
    const status = out?.status ?? 200;
    const rawBody = out?.body !== undefined ? out.body : out;
    return {status, body: typeof rawBody === 'string' ? rawBody : JSON.stringify(rawBody)};
  }
  const host = {
    error: (code, message) => Object.assign(new Error(message), {code}),
    log() {},
    storage: {
      get: k => storage.get(k),
      set: (k, v) => storage.set(k, v),
      remove: k => storage.delete(k),
    },
    crypto: {
      randomHex: n => randomBytes(n).toString('hex'),
      sha256: s => createHash('sha256').update(String(s)).digest('hex'),
    },
    cookie: {
      get(url, name) {
        const h = new URL(url).hostname;
        assert.ok(manifest.permissions.http.includes(h), `Unauthorized cookie host: ${h}`);
        const bag = cookies[h] || {};
        if (cookieMode === 'header') {
          return Object.entries(bag).map(([k, v]) => `${k}=${v}`).join('; ');
        }
        if (name) return bag[name] ?? null;
        return {...bag};
      },
    },
    http: {
      request,
      get: (url, opts = {}) => request({...opts, url, method: 'GET'}),
    },
  };
  const api = new Function('host', files[manifest.entry].replace('export default', 'return'))(host);
  return {api, manifest, calls, storage};
}

test('manifest 声明与权限白名单规范，区分游客、非会员和会员', () => {
  const {manifest} = JSON.parse(readFileSync(pluginPath, 'utf8'));
  assert.equal(manifest.type, 'live');
  assert.equal(manifest.adult, false);
  assert.equal(manifest.loginUrl, 'https://www.twitch.tv/login');
  assert.equal(manifest.permissions.login, true);
  assert.equal(manifest.permissions.cookieShare, undefined);
  assert.deepEqual(manifest.capabilities, ['home', 'category', 'search', 'detail', 'play', 'accountProfile', 'accountLogout']);
  assert.match(manifest.description, /游客/);
  assert.match(manifest.description, /非会员/);
  assert.match(manifest.description.replaceAll('非会员', ''), /会员/);
});

test('游客首页、语言与游戏分区正常返回并去重，不虚假翻页且拦截关注分区', async () => {
  const {api, calls} = createPlugin(({body}) => {
    const {query, variables} = JSON.parse(body);
    if (query.includes('games(first: 60)')) {
      return {
        data: {
          streams: {
            pageInfo: {hasNextPage: true},
            edges: [
              {cursor: 'c1', node: makeStream('alice', {viewersCount: 54621})},
              {cursor: 'c2', node: makeStream('alice', {title: 'dup'})},
              {cursor: 'c3', node: makeStream('bob', {previewImageURL: 'https://evil.example.org/x.jpg'})},
            ],
          },
          games: {
            edges: [
              {node: {id: '1', slug: 'just-chatting', displayName: '谈天说地'}},
              {node: {id: '2', slug: 'league-of-legends', displayName: 'League of Legends'}},
            ],
          },
        },
      };
    }
    if (variables?.options?.languages?.[0] === 'ZH') {
      return {data: {streams: {pageInfo: {hasNextPage: true}, edges: [{cursor: 'zh1', node: makeStream('zrush')}]}}};
    }
    if (variables?.slug === 'league-of-legends') {
      return {data: {game: {id: '2', slug: 'league-of-legends', displayName: 'League of Legends', streams: {pageInfo: {hasNextPage: false}, edges: [{cursor: 'l1', node: makeStream('faker')}]}}}};
    }
    if (variables?.slug === 'missing-game') {
      return {data: {game: null}};
    }
    assert.fail('unexpected query');
  });

  const h = await api.home();
  assert.equal(h.hasMore, false);
  assert.equal(h.categories[0].id, 'all');
  assert.equal(h.categories[0].isHome, true);
  assert.ok(!h.categories.some(c => c.id === 'following'));
  assert.deepEqual(h.categories.map(c => c.id), ['all', 'lang:ZH', 'lang:EN', 'lang:JA', 'lang:KO', 'game:just-chatting', 'game:league-of-legends']);
  assert.deepEqual(h.items.map(x => x.id), ['alice', 'bob']);
  assert.equal(h.items[0].cover, preview('alice'));
  assert.equal(h.items[0].subtitle, '5.5万 人观看 · 谈天说地');
  assert.equal(h.items[1].cover, undefined);
  assert.equal(calls[0].headers.Authorization, undefined);

  const zh = await api.category({id: 'lang:ZH', page: 1});
  assert.deepEqual(zh.items.map(x => x.id), ['zrush']);
  assert.equal(zh.hasMore, false);

  const lol = await api.category({id: 'game:league-of-legends', page: 1});
  assert.deepEqual(lol.items.map(x => x.id), ['faker']);

  const page2 = await api.category({id: 'lang:ZH', page: 2});
  assert.deepEqual(page2, {items: [], page: 2, hasMore: false});

  await assert.rejects(api.category({id: 'following'}), {code: 'E_LOGIN_REQUIRED'});
  await assert.rejects(api.category({id: 'game:missing-game'}), {code: 'E_NOT_FOUND'});
  await assert.rejects(api.category({id: 'bad:cat'}), {code: 'E_PARSE'});
  await assert.rejects(api.category({id: 'all', page: 0}), {code: 'E_PARSE'});
});

test('搜索合并精确频道、主播匹配与分区在播房间并去重', async () => {
  const {api} = createPlugin(({body}) => {
    const {variables} = JSON.parse(body);
    if (variables.q === 'caseoh_') {
      return {
        data: {
          exact: {id: 'u0', login: 'caseoh_', displayName: 'caseoh_', profileImageURL: avatar('caseoh_'), stream: makeStream('caseoh_')},
          users: {
            edges: [
              {node: {id: 'u0', login: 'caseoh_', displayName: 'caseoh_', stream: makeStream('caseoh_')}},
              {node: {id: 'u1', login: 'caseoh_offline', displayName: 'offline', stream: null}},
              {node: {id: 'u2', login: 'caseoh_fan', displayName: 'fan', stream: makeStream('caseoh_fan')}},
            ],
          },
          cats: {
            edges: [{node: {id: 'g1', slug: 'just-chatting', displayName: '谈天说地', streams: {edges: [{node: makeStream('cat_host')}]}}}],
          },
        },
      };
    }
    return {
      data: {
        users: {edges: []},
        cats: {
          edges: [{node: {id: 'g2', slug: 'league-of-legends', displayName: 'League of Legends', streams: {edges: [{node: makeStream('pobelter')}]}}}],
        },
      },
    };
  });

  const s1 = await api.search({keyword: 'caseoh_', page: 1});
  assert.deepEqual(s1.items.map(x => x.id), ['caseoh_', 'caseoh_fan', 'cat_host']);
  assert.equal(s1.hasMore, false);

  const s2 = await api.search({keyword: '英雄联盟', page: 1});
  assert.deepEqual(s2.items.map(x => x.id), ['pobelter']);

  assert.deepEqual(await api.search({keyword: '   '}), {items: [], page: 1, hasMore: false});
  assert.deepEqual(await api.search({keyword: 'caseoh_', page: 2}), {items: [], page: 2, hasMore: false});
});

test('详情校验在播与下播状态，播放按清晰度降序过滤外域并保留自动画质', async () => {
  const {api} = createPlugin(({url, body}) => {
    if (url.hostname === 'gql.twitch.tv') {
      const {query, variables} = JSON.parse(body);
      if (query.includes('broadcastSettings')) {
        if (variables.login === 'live_ch') {
          return {
            data: {
              user: {
                id: 'u1', login: 'live_ch', displayName: 'LiveCH', description: '欢迎来玩',
                profileImageURL: avatar('live_ch'),
                broadcastSettings: {title: 'fallback', language: 'ZH', game: {slug: 'music', displayName: '音乐'}},
                stream: {
                  id: 's1', title: '深夜吉他', viewersCount: 880, language: 'ZH', isMature: true,
                  previewImageURL: preview('live_ch'), freeformTags: [{name: '音乐'}, {name: '中文'}],
                  game: {slug: 'music', displayName: '音乐'},
                },
              },
            },
          };
        }
        if (variables.login === 'off_ch') {
          return {data: {user: {id: 'u2', login: 'off_ch', displayName: 'OffCH', stream: null}}};
        }
        return {data: {user: null}};
      }
      if (query.includes('streamPlaybackAccessToken')) {
        return {
          data: {
            streamPlaybackAccessToken: {
              value: JSON.stringify({channel: variables.login, expires: Math.floor(Date.now() / 1000) + 1200}),
              signature: 'sig-123456',
              authorization: {isForbidden: false, forbiddenReasonCode: 'NONE'},
            },
          },
        };
      }
    }
    if (url.hostname === 'usher.ttvnw.net') {
      if (url.pathname.includes('/off_ch.m3u8')) return 404;
      if (url.pathname.includes('/bad_m3u8.m3u8')) return {status: 200, body: '<html>error</html>'};
      return {status: 200, body: masterM3u8};
    }
    assert.fail('unexpected url ' + url.href);
  });

  const d = await api.detail({id: 'LIVE_CH'});
  assert.equal(d.mode, 'live');
  assert.equal(d.title, '深夜吉他');
  assert.equal(d.cover, preview('live_ch'));
  assert.deepEqual(d.lines, [{name: 'Twitch 直播', episodes: [{id: 'live_ch', name: '直播间'}]}]);
  assert.match(d.desc, /原站标记：成熟内容/);

  await assert.rejects(api.detail({id: 'off_ch'}), {code: 'E_NOT_FOUND'});
  await assert.rejects(api.detail({id: 'ghost_ch'}), {code: 'E_NOT_FOUND'});
  await assert.rejects(api.detail({id: 'bad/id'}), {code: 'E_PARSE'});

  const p = await api.play({id: 'live_ch', episodeId: 'live_ch'});
  assert.deepEqual(p.streams.map(s => s.name), ['原画 1080p60', '720p60', '360p', '仅音频', '自动画质']);
  assert.ok(p.streams.every(s => !s.url.includes('evil.example.org')));
  assert.equal(p.streams[0].url, 'https://use21.playlist.ttvnw.net/v1/playlist/source.m3u8');

  await assert.rejects(api.play({id: 'off_ch', episodeId: 'off_ch'}), {code: 'E_NOT_FOUND'});
  await assert.rejects(api.play({id: 'bad_m3u8', episodeId: 'bad_m3u8'}), {code: 'E_PARSE'});
  await assert.rejects(api.play({id: 'a', episodeId: 'b'}), {code: 'E_PARSE'});
});

test('网页登录核验账号资料、关注直播、游标分页、换号隔离与退出生效', async () => {
  const tokA = 'oauth_tok_user_A_' + randomBytes(8).toString('hex');
  const tokB = 'oauth_tok_user_B_' + randomBytes(8).toString('hex') + '==';
  const cookies = {'www.twitch.tv': {unique_id: 'guest123', 'twitch.lohp.countryCode': 'US'}};
  const storage = new Map();

  for (const cookieMode of ['map', 'header']) {
    storage.clear();
    cookies['www.twitch.tv'] = {unique_id: 'guest123'};
    const {api, calls} = createPlugin(({headers, body}) => {
      const auth = headers.Authorization || '';
      const {query, variables} = JSON.parse(body);
      if (auth === 'OAuth ' + tokA) {
        if (query.includes('followedLiveUsers')) {
          if (variables.after === 'f-c1') {
            return {data: {currentUser: {id: '1001', login: 'user_a', followedLiveUsers: null}}, errors: [{message: 'failed integrity check', extensions: {code: 'IntegrityCheckFailed'}}]};
          }
          return {
            data: {
              currentUser: {
                id: '1001', login: 'user_a',
                followedLiveUsers: {
                  pageInfo: {hasNextPage: true},
                  edges: [{cursor: 'f-c1', node: {id: 'f1', login: 'fav_one', displayName: 'FavOne', stream: makeStream('fav_one')}}],
                },
              },
            },
          };
        }
        if (query.includes('games(first: 60)')) {
          return {
            data: {
              currentUser: {id: '1001', login: 'user_a', displayName: 'UserA'},
              streams: {pageInfo: {hasNextPage: true}, edges: [{cursor: 's-c1', node: makeStream('top_one')}]},
              games: {edges: [{node: {id: '1', slug: 'just-chatting', displayName: '谈天说地'}}]},
            },
          };
        }
        if (query.includes('currentUser')) {
          return {data: {currentUser: {id: '1001', login: 'user_a', displayName: 'UserA', profileImageURL: avatar('user_a'), hasTurbo: true, hasPrime: false}}};
        }
      }
      if (auth === 'OAuth ' + tokB) {
        if (query.includes('followedLiveUsers')) {
          assert.equal(variables.after, undefined);
          return {
            data: {
              currentUser: {
                id: '2002', login: 'user_b',
                followedLiveUsers: {
                  pageInfo: {hasNextPage: false},
                  edges: [{cursor: 'b-c1', node: {id: 'f2', login: 'fav_two', displayName: 'FavTwo', stream: makeStream('fav_two')}}],
                },
              },
            },
          };
        }
        if (query.includes('currentUser')) {
          return {data: {currentUser: {id: '2002', login: 'user_b', displayName: 'UserB', profileImageURL: avatar('user_b'), hasTurbo: false, hasPrime: true}}};
        }
      }
      return {status: 401, body: {error: 'Unauthorized', status: 401}};
    }, {cookies, cookieMode, storage});

    // Only visitor cookies -> not logged in, zero HTTP requests
    assert.deepEqual(await api.accountProfile(), {loggedIn: false});
    assert.equal(calls.length, 0);

    // Malformed token with CRLF rejected without HTTP call
    cookies['www.twitch.tv']['auth-token'] = 'bad\r\ntoken12345';
    assert.deepEqual(await api.accountProfile(), {loggedIn: false});
    assert.equal(calls.length, 0);

    // Valid login A
    cookies['www.twitch.tv']['auth-token'] = tokA;
    const pA = await api.accountProfile();
    assert.equal(pA.loggedIn, true);
    assert.equal(pA.id, '1001');
    assert.equal(pA.nickname, 'UserA');
    assert.match(pA.subtitle, /Twitch Turbo/);
    assert.ok(!JSON.stringify(pA).includes(tokA));

    const hA = await api.home();
    assert.ok(hA.categories.some(c => c.id === 'following'));
    assert.equal(hA.hasMore, true);
    assert.equal(hA.nextCursor, 's-c1');

    const f1 = await api.category({id: 'following', page: 1});
    assert.deepEqual(f1.items.map(x => x.id), ['fav_one']);
    assert.equal(f1.hasMore, true);
    assert.equal(f1.nextCursor, 'f-c1');

    // Page 2 hits IntegrityCheckFailed -> graceful stop
    const f2 = await api.category({id: 'following', page: 2, cursor: 'f-c1'});
    assert.deepEqual(f2, {items: [], page: 2, hasMore: false});

    // Switch account A -> B immediately takes effect and isolates cursors
    cookies['www.twitch.tv']['auth-token'] = tokB;
    const pB = await api.accountProfile();
    assert.equal(pB.loggedIn, true);
    assert.equal(pB.id, '2002');
    assert.match(pB.subtitle, /Prime Gaming/);
    const fB = await api.category({id: 'following', page: 1});
    assert.deepEqual(fB.items.map(x => x.id), ['fav_two']);
    const fB2 = await api.category({id: 'following', page: 2});
    assert.deepEqual(fB2, {items: [], page: 2, hasMore: false});

    // Storage must never hold raw tokens
    assert.ok(!JSON.stringify([...storage.entries()]).includes(tokA));
    assert.ok(!JSON.stringify([...storage.entries()]).includes(tokB));

    // Logout clears state immediately
    assert.deepEqual(await api.accountLogout(), {ok: true});
    delete cookies['www.twitch.tv']['auth-token'];
    assert.deepEqual(await api.accountProfile(), {loggedIn: false});
    await assert.rejects(api.category({id: 'following'}), {code: 'E_LOGIN_REQUIRED'});
  }
});

test('过期令牌、受限频道、地区限制与凭据回显拦截', async () => {
  const expiredTok = 'expired_tok_' + randomBytes(8).toString('hex');
  const validTok = 'valid_tok_' + randomBytes(8).toString('hex');

  // 1. Expired token -> accountProfile returns false (never throws), following rejects E_LOGIN_REQUIRED,
  //    restricted channel rejects E_LOGIN_REQUIRED, public channel falls back cleanly
  {
    const {api} = createPlugin(({url, headers, body}) => {
      if (url.hostname === 'gql.twitch.tv') {
        if (headers.Authorization === 'OAuth ' + expiredTok) return {status: 401, body: {error: 'Unauthorized'}};
        const {variables} = JSON.parse(body);
        if (variables.login === 'sub_only') {
          return {data: {streamPlaybackAccessToken: {value: '', signature: '', authorization: {isForbidden: true, forbiddenReasonCode: 'SUBSCRIBER_ONLY'}}}};
        }
        return {data: {streamPlaybackAccessToken: {value: '{"channel":"pub_ch"}', signature: 'sig-ok', authorization: {isForbidden: false, forbiddenReasonCode: 'NONE'}}}};
      }
      return {status: 200, body: masterM3u8};
    }, {cookies: {'twitch.tv': {'auth-token': expiredTok}}});

    assert.deepEqual(await api.accountProfile(), {loggedIn: false});
    await assert.rejects(api.category({id: 'following'}), {code: 'E_LOGIN_REQUIRED'});
    await assert.rejects(api.play({id: 'sub_only', episodeId: 'sub_only'}), {code: 'E_LOGIN_REQUIRED'});
    const pub = await api.play({id: 'pub_ch', episodeId: 'pub_ch'});
    assert.ok(pub.streams.length > 0);
  }

  // 2. Logged in but forbidden -> E_GEO for geo-block, E_PERMISSION for sub-only, E_PARSE for credential echo
  {
    const {api} = createPlugin(({url, headers, body}) => {
      assert.equal(headers.Authorization, 'OAuth ' + validTok);
      if (url.hostname === 'gql.twitch.tv') {
        const {variables} = JSON.parse(body);
        if (variables.login === 'geo_ch') {
          return {data: {streamPlaybackAccessToken: {value: '', signature: '', authorization: {isForbidden: true, forbiddenReasonCode: 'GEOBLOCKED'}}}};
        }
        if (variables.login === 'sub_ch') {
          return {data: {streamPlaybackAccessToken: {value: '', signature: '', authorization: {isForbidden: true, forbiddenReasonCode: 'SUBSCRIBER_ONLY'}}}};
        }
        if (variables.login === 'echo_ch') {
          return {data: {streamPlaybackAccessToken: {value: 'leak:' + validTok, signature: 'sig', authorization: {isForbidden: false}}}};
        }
      }
      assert.fail('should not fetch usher');
    }, {cookies: {'www.twitch.tv': {'auth-token': validTok}}});

    await assert.rejects(api.play({id: 'geo_ch', episodeId: 'geo_ch'}), {code: 'E_GEO'});
    await assert.rejects(api.play({id: 'sub_ch', episodeId: 'sub_ch'}), {code: 'E_PERMISSION'});
    await assert.rejects(api.play({id: 'echo_ch', episodeId: 'echo_ch'}), {code: 'E_PARSE'});
  }

  // 3. Network error during accountProfile still returns { loggedIn: false } instead of throwing
  {
    const {api} = createPlugin(() => Object.assign(new Error('offline'), {code: 'E_NETWORK'}), {
      cookies: {'www.twitch.tv': {'auth-token': validTok}},
    });
    assert.deepEqual(await api.accountProfile(), {loggedIn: false});
  }
});
