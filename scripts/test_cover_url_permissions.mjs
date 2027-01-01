import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const pages = {
  'comic-manwa': 'manwaul.cc',
  'video-pornhub': 'pornhub.com',
  'video-redtube': 'redtube.com',
  'video-xnxx': 'xnxx.com',
  'video-xvideos': 'xvideos.com',
  'video-youporn': 'youporn.com',
  'video-tx634': '634.tv',
  'shortdrama-shanekids': 'tvriyv.shanekids.com',
};
function card(key, url, id = '10101') {
  const alt = ' alt="Example ' + id + '"';
  switch (key) {
    case 'shortdrama-shanekids':
      return '<a class="card" href="/drama/' + id + '" title="Example"><img src="' + url + '"></a>';
    case 'comic-manwa':
      return '<ul class="manga-list-2"><li><a href="/book/' + id + '" title="Example"><img data-src="' + url + '"></a></li></ul>';
    case 'video-pornhub':
      return '<div data-video-vkey="' + id + '"><img class="videoThumb"' + alt + ' data-src="' + url + '"></div>';
    case 'video-redtube':
      return '<div class="video_block_wrapper"><a href="/' + id + '"><img data-src="' + url + '"' + alt + '></a></div>';
    case 'video-xnxx':
    case 'video-xvideos':
      return '<div class="thumb-block"><a href="/video.' + id + '/test"><img data-src="' + url + '"' + alt + '></a></div>';
    case 'video-youporn':
      return '<div data-video-id="' + id + '"><img data-poster="' + url + '"' + alt + '></div>';
    case 'video-tx634':
      return '<a class="stui-vodlist__thumb lazyload" href="/index.php/vod/play/id/' + id +
        '/sid/1/nid/1.html" title="Example ' + id + '" data-original="' + url + '"></a>';
  }
}

function permitted(host, rules) {
  return rules.some(d => d.startsWith('*.') ? host === d.slice(2) || host.endsWith(d.slice(1)) : d === host);
}

// Small DOM fixture for the selectors used by the comic and short drama plugins.
function parse(html) {
  const img = { attr: name => html.match(new RegExp(' ' + name + '="([^"]*)"'))?.[1].replaceAll('&amp;', '&') || '' };
  const anchor = { attr: name => name === 'href' ? '/book/10101' : 'Example', selectFirst: s => s === 'img' ? img : null };
  const li = { selectFirst: s => s === 'img' ? img : s.startsWith('a[') ? anchor : null };
  return {
    select: s => {
      if (s === 'a.card') return [{ ...anchor, attr: name => name === 'href' ? '/drama/10101' : 'Example' }];
      if (s === 'ul.manga-list-2 li' || s === 'ul.book-list li') return [li];
      if (s === '.rank-list') return [{ select: () => [anchor] }];
      if (s === '.detail-list-select a.chapteritem') return [{ attr: n => n === 'href' ? '/chapter/1' : 'One' }];
      return [];
    },
    selectFirst: s => {
      if (s === 'title' || s === 'h1') return { text: () => 'Example' };
      if (s === 'meta[property="og:image"]') {
        return { attr: () => html.match(/property="og:image" content="([^"]+)"/)?.[1] || '' };
      }
      return s === '.detail-main-cover img' ? img : null;
    },
  };
}

function load(key, body) {
  const { manifest, files } = JSON.parse(readFileSync(new URL('../plugins/' + key + '.ycplugin', import.meta.url), 'utf8'));
  const { http, media } = manifest.permissions;
  const finalUrl = 'https://' + pages[key] + '/section/page.html?p=1';
  assert.ok(permitted(new URL(finalUrl).hostname, http));
  async function request({ url }) {
    const u = new URL(url);
    assert.ok(permitted(u.hostname, http));
    assert.doesNotMatch(u.pathname, /\.(?:jpg|png|webp)$/i);
    return { status: 200, body: body.startsWith('{') ? body : '<html>' + body + '<!--' + ' '.repeat(350) + '--></html>', url: finalUrl };
  }
  const host = {
    error: (code, message) => Object.assign(new Error(message), { code }),
    http: { request, get: url => request({ url }), allowed: url => permitted(new URL(url).hostname, http) },
    url: { resolve: (base, rel) => new URL(rel, base).href },
    storage: new Map([['base', { url: 'https://manwaur.cc' }]]),
    html: { parse }, log() {},
  };
  const api = Function('host', files[manifest.entry].replace('export default', 'return'))(host);
  return { api, rules: [...http, ...media] };
}

for (const [key, domain] of Object.entries(pages)) {
  test(key + ' keeps approved HTTPS covers and resolves relative URLs', async () => {
    const path = '/synth/10101.jpg?i=1&amp;size=2';
    const variants = [path, '//' + domain + path, 'https://' + domain + path, '..' + path, 'thumb.jpg'];
    for (const raw of variants) {
      const { api, rules } = load(key, card(key, raw));
      const first = await api.home();
      assert.equal(first.items.length, 1);
      const category = await api.category({ id: first.categories[0].id, page: 1 });
      const search = await api.search({ keyword: 'test', page: 1 });
      const rows = [first, category, search];
      if (key === 'comic-manwa') rows.push(await api.category({ id: 'rank:hot', page: 1 }));
      for (const row of rows) {
        const expected = 'https://' + domain + (raw === 'thumb.jpg' ? '/section/thumb.jpg' : '/synth/10101.jpg?i=1&size=2');
        assert.equal(row.items[0]?.cover, expected);
        assert.ok(permitted(new URL(row.items[0].cover).hostname, rules));
      }
    }
  });

  test(key + ' ignores foreign and malformed covers without losing the card', async () => {
    for (const raw of ['https://' + domain + '.invalid/a.jpg', '//not' + domain.split('.').slice(-2).join('.') + '/a.jpg',
      'https://' + domain + ':443@bad.invalid/a.jpg', 'https://' + domain + ':8080/a.jpg',
      '//unlisted.invalid/a.jpg', 'data:text/plain,a.jpg', 'javascript:bad.jpg', '///unlisted.invalid/a.jpg']) {
      const { api } = load(key, card(key, raw));
      const first = await api.home();
      const category = await api.category({ id: first.categories[0].id, page: 1 });
      for (const result of [first, category, await api.search({ keyword: 'test', page: 1 })]) {
        assert.equal(result.items.length, 1);
        assert.ok(!result.items[0].cover, raw);
      }
    }
  });

  test(key + ' checks detail covers against the same rules', async () => {
    for (const raw of ['/synth/1.jpg', '//' + domain + '/synth/1.jpg', 'https://unlisted.invalid/synth/1.jpg']) {
      const html = '<h1 data-drama-id="1" data-seq="1">Example</h1><meta property="og:title" content="Example">' +
        '<meta property="og:image" content="' + raw + '"><img data-src="' + raw + '">';
      const { api } = load(key, html);
      const id = ['video-xvideos', 'video-xnxx'].includes(key) ? '/video.10101/test'
        : key === 'video-youporn' ? '/watch/10101/' : '10101';
      const row = await api.detail({ id });
      assert.equal(row.cover || '', raw.startsWith('/') ? 'https://' + domain + '/synth/1.jpg' : '');
    }
  });
}

test('TX634 keeps the original order while dropping undeclared cover domains', async () => {
  const key = 'video-tx634';
  const hosts = ['img.thjpg12.top', 'img.thjpg16.vip', 'img.thjpg15.vip', 'img.98jpg1.vip', 'img.98jpg2.vip'];
  const html = hosts.map((h, i) => card(key, 'https://' + h + '/synth/a.jpg', String(10101 + i))).join('');
  const { api, rules } = load(key, html);
  assert.deepEqual(hosts.map(h => permitted(h, rules)), [false, true, false, true, false]);
  for (const page of [await api.home(), await api.category({ id: '1', page: 1 }), await api.search({ keyword: 'test' })]) {
    assert.deepEqual(page.items.map(i => i.id), hosts.map((_, i) => String(10101 + i)));
    assert.deepEqual(page.items.map(i => i.cover || ''), hosts.map(h => permitted(h, rules) ? 'https://' + h + '/synth/a.jpg' : ''));
  }
});

test('shanekids preserves an encoded path and query on an approved protocol-relative host', async () => {
  const raw = '//tvriyv.shanekids.com/synth/a%2Fb.jpg?key=a%2Bb&amp;n=2';
  const { api } = load('shortdrama-shanekids', card('shortdrama-shanekids', raw));
  assert.equal((await api.home()).items[0].cover, 'https://tvriyv.shanekids.com/synth/a%2Fb.jpg?key=a%2Bb&n=2');
});

test('TX634 suggestions never remap an undeclared source to a different CDN', async () => {
  const list = ['//img.98jpg2.vip/video/m3u8/test/a.jpg', '//img.98jpg1.vip/synth/a.jpg']
    .map((pic, id) => ({ id: String(id + 1), name: 'Example', pic }));
  const { api } = load('video-tx634', JSON.stringify({ list }));
  const result = await api.suggestions({ keyword: 'test' });
  assert.deepEqual(result.items.map(i => i.cover || ''), ['', 'https://img.98jpg1.vip/synth/a.jpg']);
});

test('exact HTTP permissions and wildcard media permissions stay distinct', async () => {
  for (const [key, domain, expected] of [
    ['comic-manwa', 'manwa.me', true],
    ['comic-manwa', 'img.manwa.me', false],
    ['comic-manwa', 'img.mwapimgs.cc', true],
    ['video-pornhub', 'img.phncdn.com', true],
    ['video-redtube', 'img.rdtcdn.com', true],
    ['video-xnxx', 'img.xnxx-cdn.com', true],
    ['video-xvideos', 'img.xvideos-cdn.com', true],
    ['video-youporn', 'img.ypncdn.com', true],
    ['shortdrama-shanekids', 'img.shanekids.com', true],
    ['shortdrama-shanekids', 'stream.megafile.media', true],
  ]) {
    const raw = '//' + domain + '/synth/1.jpg';
    const { api, rules } = load(key, card(key, raw));
    assert.equal(permitted(domain, rules), expected);
    assert.equal((await api.home()).items[0].cover || '', expected ? 'https:' + raw : '');
  }
});

test('list parsers use the next eligible image attribute', async () => {
  const blocked = '//unlisted.invalid/1.jpg';
  const path = '/synth/valid.jpg';
  for (const [key, attrs] of [
    ['comic-manwa', 'data-original="' + blocked + '" data-src="' + path + '"'],
    ['shortdrama-shanekids', 'src="' + blocked + '" data-src="' + path + '"'],
    ['video-pornhub', 'src="/blank.gif" data-image="' + blocked + '" data-mediumthumb="' + path + '"'],
    ['video-redtube', 'data-src="' + blocked + '" data-srcset="' + path + ' 1x, /2.jpg 2x"'],
    ['video-youporn', 'data-poster="' + blocked + '" data-src="' + path + '"'],
  ]) {
    const html = card(key, 'placeholder').replace(/(?:data-src|data-poster|src)="placeholder"/, attrs);
    const { api } = load(key, html);
    assert.equal((await api.home()).items[0].cover, 'https://' + pages[key] + path, key);
  }
});

test('thumbnail script and Open Graph fallback each decode HTML once', async () => {
  for (const key of ['video-xnxx', 'video-xvideos']) {
    for (const raw of ['/synth/1.jpg?a=1&amp;amp;t=2', '//unlisted.invalid/a.jpg']) {
      const html = "<script>html5player.setThumbUrl169('" + raw + "')</script>" +
        '<meta property="og:image" content="/synth/2.jpg?a=1&amp;amp;t=2">';
      const { api } = load(key, html);
      const expected = raw.startsWith('//') ? '2.jpg' : '1.jpg';
      const { cover } = await api.detail({ id: '/video.10101/test' });
      assert.equal(cover, 'https://' + pages[key] + '/synth/' + expected + '?a=1&amp;t=2');
    }
  }
});
