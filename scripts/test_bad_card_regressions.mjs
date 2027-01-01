import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const ids = ['10101', '10102', '10103'];
const title = id => '合成项目' + id;
const image = (domain, id) => 'https://' + domain + '/synth/' + id + '.jpg';

function load(key, body) {
  const file = new URL('../plugins/' + key + '.ycplugin', import.meta.url);
  const { manifest, files } = JSON.parse(readFileSync(file, 'utf8'));
  const host = {
    error: (code, message) => Object.assign(new Error(message), { code }),
    log() {},
    html: { parse: () => ({ select: () => [] }) },
    http: {
      async request({ url, method = 'GET' }) {
        assert.equal(method, 'GET');
        assert.ok(manifest.permissions.http.includes(new URL(url).hostname));
        return { status: 200, body, url };
      },
      get(url) { return this.request({ url }); },
    },
  };
  return Function('host', files[manifest.entry].replace('export default', 'return'))(host);
}

test('Subvod uses the approved browser session and reports interactive challenges', async () => {
  const file = new URL('../plugins/shortdrama-subvod.ycplugin', import.meta.url);
  const { manifest } = JSON.parse(readFileSync(file, 'utf8'));
  assert.equal(manifest.permissions.cloudflare, true);
  assert.deepEqual(manifest.permissions.http, ['www.sub807.com']);
  const api = load('shortdrama-subvod', '<form action="/__xsg_hv_gate.php"></form>');
  await assert.rejects(api.home(), { code: 'E_CF_REQUIRED' });
});

for (const method of ['home', 'search']) {
  test('Subvod ' + method + ' keeps three adjacent titles and covers paired', async () => {
    const domain = 'www.sub807.com';
    const cards = ids.map(id => {
      const pic = image(domain, id);
      const inner = method === 'home'
        ? '<img data-original="' + pic + '"><div class="module-poster-item-title">' + title(id) + '</div>'
        : '<img data-xsg-c="' + pic + '"><h3>' + title(id) + '</h3>';
      return '<a class="module-poster-item" href="/detail/' + id + '.html">' + inner + '</a>';
    });
    for (const gap of ['', ' '.repeat(1700)]) {
      const api = load('shortdrama-subvod', cards.join(gap));
      const { items } = await api[method]({ keyword: '合成', page: 1 });
      assert.deepEqual(items.map(i => [i.id, i.title, i.cover]),
        ids.map(id => [id, title(id), image(domain, id)]));
    }
  });
}
