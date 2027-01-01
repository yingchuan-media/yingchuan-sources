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

for (const [key, domain] of [['video-fcjav', 'fcjav.com'], ['video-javct', 'javct.net']]) {
  const card = (id, slug = id) => {
    const link = '<a href="/v/' + slug + '">';
    const pic = image(domain, id);
    return key === 'video-fcjav'
      ? '<div class="ml-item">' + link + '<img data-original="' + pic + '"><h2>' + title(id) + '</h2></a></div>'
      : '<div class="card">' + link + '<img data-src="' + pic + '" alt="' + title(id) + '"></a></div>';
  };
  for (const method of ['home', 'category', 'search']) {
    test(key + ' ' + method + ' skips only a malformed card and preserves pagination', async () => {
      for (const slug of ['10102', 'bad%ZZ', 'bad%', 'bad%E0%A4', 'bad%ED%A0%80']) {
        const html = card(ids[0]) + card(ids[1], slug) + card(ids[2]) + '<a href="/pg-2">Next</a>';
        const { items, hasMore } = await load(key, html)[method]({ keyword: '合成', page: 1 });
        const expected = slug === '10102' ? ids : [ids[0], ids[2]];
        assert.deepEqual(items.map(i => [i.id, i.title, i.cover]),
          expected.map(id => [id, id + ' ' + title(id), image(domain, id)]));
        assert.equal(hasMore, true);
      }
    });
  }

  test(key + ' still decodes valid UTF-8 once and deduplicates decoded IDs', async () => {
    const html = card(ids[0], '%E7%94%B2') + card(ids[1], '甲') + card(ids[2], '%25ZZ');
    const { items } = await load(key, html).home();
    assert.deepEqual(items.map(i => [i.id, i.cover]),
      [['甲', image(domain, ids[0])], ['%ZZ', image(domain, ids[2])]]);
  });
}
