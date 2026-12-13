import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const bundle = JSON.parse(
  fs.readFileSync(new URL('../plugins/video-av01.ycplugin', import.meta.url), 'utf8'),
);

function loadPlugin(httpHandler) {
  const store = new Map();
  const host = {
    http: {
      get: (url, opts) => httpHandler('GET', url, opts),
      post: (url, body, opts) => httpHandler('POST', url, { ...opts, body }),
    },
    storage: {
      get: (k) => (store.has(k) ? store.get(k) : null),
      set: (k, v) => store.set(k, v),
    },
    url: {
      resolve: (base, rel) => new URL(rel, base).toString(),
      encodeForm: (obj) => new URLSearchParams(obj).toString(),
    },
    error: (code, message) => Object.assign(new Error(message), { code }),
  };
  const code = bundle.files['main.js'].replace(
    /export\s+default\s+/,
    'globalThis.__plugin = ',
  );
  const ctx = vm.createContext({
    host,
    URL,
    URLSearchParams,
    Date,
    Math,
    JSON,
    Number,
    String,
    Object,
    Array,
    RegExp,
    Error,
    encodeURIComponent,
    decodeURIComponent,
  });
  vm.runInContext(code, ctx);
  return ctx.__plugin;
}

test('AV01 signs variant requests with segment_path=hls, rewrites decoy/legacy hosts onto streamcdn, and refreshes access_token', async () => {
  const seenUrls = [];
  const plugin = loadPlugin(async (_method, url) => {
    seenUrls.push(url);
    if (url.includes('/edge/geo.js')) {
      return {
        status: 200,
        body: JSON.stringify({
          token_v2: 'geo_tok',
          expires: Math.floor(Date.now() / 1000) + 600,
          ip: '1.2.3.4',
        }),
      };
    }
    if (url.includes('/cdn-access')) {
      return {
        status: 200,
        body: JSON.stringify({
          access_token: 'jwt_real_token',
          expires_at: Math.floor(Date.now() / 1000) + 1800,
        }),
      };
    }
    if (url.endsWith('/master.m3u8')) {
      return {
        status: 200,
        body: [
          '#EXTM3U',
          '#EXT-X-STREAM-INF:BANDWIDTH=4000000,RESOLUTION=1920x1080',
          'index90-sv3-v1-a1.m3u8',
        ].join('\n'),
      };
    }
    if (url.includes('/index90-sv3-v1-a1.m3u8')) {
      assert.ok(url.includes('access_token=jwt_real_token'), 'variant URL must carry access_token');
      assert.ok(url.includes('segment_path=hls'), 'variant URL must request segment_path=hls');
      return {
        status: 200,
        body: [
          '#EXTM3U',
          '#EXT-X-VERSION:6',
          '#EXT-X-MAP:URI="https://rental168.streamcdn.net/hls/init-sv3-v1-a1.mp4?access_token=old_tok"',
          '#EXTINF:9.009,',
          'https://streaming.av01.media/hls/file90-1-sv3-v1-a1.m4s',
          '#EXTINF:9.009,',
          'https://customers.iw01.xyz/fmp4/20261211a/vid/map/file90-2-sv3-v1-a1.m4s?ro=1&access_token=old',
          '#EXT-X-ENDLIST',
        ].join('\n'),
      };
    }
    throw new Error('Unexpected URL: ' + url);
  });

  const res = await plugin.play({ id: '229067' });
  assert.equal(res.streams.length, 1);
  assert.ok(
    seenUrls.some((u) => u.startsWith('https://www.av01.media/api/v1/videos/229067/cdn-access')),
    'cdn-access must request www.av01.media first',
  );
  const manifest = res.streams[0].hlsManifest;
  assert.ok(
    manifest.includes('#EXT-X-MAP:URI="https://rental168.streamcdn.net/hls/init-sv3-v1-a1.mp4?access_token=jwt_real_token"'),
    'init map on streamcdn must refresh access_token',
  );
  assert.ok(
    manifest.includes('https://rental168.streamcdn.net/hls/file90-1-sv3-v1-a1.m4s?access_token=jwt_real_token'),
    'decoy streaming.av01.media segment must rewrite onto active streamcdn host with access_token',
  );
  assert.ok(
    manifest.includes('https://rental168.streamcdn.net/hls/file90-2-sv3-v1-a1.m4s?ro=1&access_token=jwt_real_token'),
    'legacy customers.iw01.xyz /fmp4/.../map/ segment must rewrite to /hls/ on streamcdn, preserve ro=1, and refresh access_token',
  );
  assert.ok(
    !manifest.includes('streaming.av01.media') && !manifest.includes('customers.iw01.xyz'),
    'decoy/retired hosts must not remain in rewritten manifest',
  );
});

test('AV01 play fails explicitly when cdn-access token is unavailable', async () => {
  const plugin = loadPlugin(async (_method, url) => {
    if (url.endsWith('/master.m3u8')) {
      return { status: 200, body: '#EXTM3U\n#EXT-X-ENDLIST\n' };
    }
    return { status: 502, body: 'bad gateway' };
  });

  await assert.rejects(
    () => plugin.play({ id: '229067' }),
    (err) => err && err.code === 'E_PLAY',
  );
});
