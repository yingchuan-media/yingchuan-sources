import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const { manifest, files } = JSON.parse(readFileSync(new URL('../plugins/video-thdh.ycplugin', import.meta.url), 'utf8'));
const origin = 'https://kigr.thdh.cc';
const id = '10101';
const playPath = (sid, nid, work = id) => '/index.php/vod/play/id/' + work + '/sid/' + sid + '/nid/' + nid + '.html';

function load(links, status = 200) {
  const requests = [];
  const html = '<h1>Example</h1>' + links.map(parts => '<a href="' + playPath(...parts) + '">Episode</a>').join('');
  const host = {
    error: (code, message) => Object.assign(new Error(message), { code }),
    http: {
      allowed: url => new URL(url).origin === origin,
      async get(url) {
        const u = new URL(url);
        assert.equal(u.origin, origin);
        requests.push(u.pathname);
        if (u.pathname === '/index.php/vod/detail/id/' + id + '.html') return { status: 200, body: html };
        const match = u.pathname.match(/^\/index\.php\/vod\/play\/id\/10101\/sid\/(\d+)\/nid\/(\d+)\.html$/);
        assert.ok(match, u.pathname);
        return { status, body: '<video src="/synthetic/' + match[1] + '-' + match[2] + '.mp4"></video>' };
      },
    },
  };
  const api = Function('host', files[manifest.entry].replace('export default', 'return'))(host);
  return { api, requests };
}

async function verify(links, expected) {
  const { api, requests } = load(links);
  const { title, lines } = await api.detail({ id });
  assert.equal(title, 'Example');
  assert.equal(requests.length, 1);
  assert.deepEqual(lines, expected);
  for (const [index, line] of lines.entries()) {
    for (const ep of line.episodes) {
      const [, sid, nid] = ep.id.split(':');
      const result = await api.play({ id, line: index, episodeId: ep.id });
      assert.equal(requests.at(-1), playPath(sid, nid));
      assert.equal(result.streams[0].url, origin + '/synthetic/' + sid + '-' + nid + '.mp4');
    }
  }
}

function line(sid, numbers) {
  return {
    name: '线路' + sid,
    episodes: numbers.map(nid => ({ id: id + ':' + sid + ':' + nid, name: '第' + nid + '集' })),
  };
}

test('single line keeps the three episode IDs and labels', () =>
  verify([[1, 1], [1, 2], [1, 3]], [line(1, [1, 2, 3])]));

test('a repeated feature link stays one feature', () =>
  verify([[1, 1], [1, 1]], [{ name: '高清直连', episodes: [{ id: '10101:1:1', name: '正片' }] }]));

test('the same episode numbers on two lines remain independently selectable', () =>
  verify([[1, 1], [1, 2], [1, 3], [2, 1], [2, 2], [2, 3]], [line(1, [1, 2, 3]), line(2, [1, 2, 3])]));

test('interleaved sparse lines retain first appearance and ignore duplicates and other works', () =>
  verify([[7, 4], [2, 4], [7, 4], [2, 8, '20202'], [7, 1], [2, 8], [2, 4], [5, 9]],
    [line(7, [4, 1]), line(2, [4, 8]), line(5, [9])]));

test('two single-episode lines keep distinct names and original numbers', () =>
  verify([[3, 6], [9, 6]], [line(3, [6]), line(9, [6])]));

test('a different work does not create any lines', () => verify([[1, 2, '20202']], []));

test('login and permission errors still stop the selected line', async () => {
  for (const [status, code] of [[401, 'E_LOGIN_REQUIRED'], [403, 'E_PERMISSION']]) {
    const { api, requests } = load([[1, 1], [2, 1]], status);
    await assert.rejects(api.play({ id, episodeId: '10101:2:1' }), { code });
    assert.deepEqual(requests, [playPath(2, 1)]);
  }
});
