import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';

const { manifest, files } = JSON.parse(readFileSync(new URL('../plugins/video-playav.ycplugin', import.meta.url), 'utf8'));
const source = '(function () {' + files[manifest.entry].replace('export default', 'return') + '})()';
const origin = 'https://playav.tv';
const picture = origin + '/synth/10101.jpg';
const card = (id, src) => '<a class="thumbnail" href="/v/' + id + '/sid/1/nid/1/"><img data-src="' +
  src + '" alt="Example ' + id + '"></a>';
const meta = value => '<meta content="' + value + '" property="og:image">';
const poster = value => "<video poster='" + value + "'></video>";

// Only the metadata elements in these synthetic pages are needed.
function parse(text) {
  const nodes = [...text.matchAll(/<(meta|video)\b([^>]*)>/gi)].map(([, tag, attrs]) => {
    const data = Object.fromEntries([...attrs.matchAll(/([\w-]+)=(["'])(.*?)\2/g)]
      .map(([, key, , value]) => [key, value.replaceAll('&amp;', '&')]));
    return { tag, attr: name => data[name] || '' };
  });
  return {
    selectFirst(selector) {
      if (selector === 'meta[property="og:image"]') return nodes.find(n => n.tag === 'meta' && n.attr('property') === 'og:image');
      if (selector === 'video[poster]') return nodes.find(n => n.tag === 'video' && n.attr('poster'));
      throw new Error('Unexpected selector ' + selector);
    },
  };
}

// Every call creates a new JS context. Only JSON-compatible storage crosses calls.
async function invoke(method, body, args = {}, store = new Map(), status = 200) {
  const requests = [];
  const host = {
    error: (code, message) => Object.assign(new Error(message), { code }),
    url: { resolve: (base, rel) => new URL(rel, base).href },
    html: { parse },
    storage: { get: key => structuredClone(store.get(key)), set: (key, value) => store.set(key, structuredClone(value)) },
    http: {
      async get(url) {
        requests.push(url);
        const u = new URL(url);
        assert.equal(u.origin, origin);
        assert.match(u.pathname, /^\/(?:t|s|v)\//);
        if (method === 'detail') assert.equal(u.pathname, '/v/' + args.id + '/sid/1/nid/1/');
        return { status, url: origin + '/section/page.html', body };
      },
    },
  };
  const api = runInNewContext(source, { host });
  const result = await api[method](args);
  assert.equal(requests.length, 1);
  return result;
}

const detail = (body, store, id = '10101') => invoke('detail', '<h1>Example ' + id + '</h1>' + body, { id }, store);

test('a direct detail reads its own Open Graph image with the original request headers', async () => {
  const result = await detail(meta(picture) + poster('/synth/other.jpg'));
  assert.equal(result.cover, picture);
  assert.equal(result.coverHeaders.Referer, origin + '/');
  assert.ok(result.coverHeaders['User-Agent']);
  assert.equal(result.lines[0].episodes[0].id, '10101');
});

test('poster and declared media hosts resolve against the final page address', async () => {
  const result = await detail(meta('//unlisted.invalid/bad.jpg') + poster('images/1.jpg?a=1&amp;b=2'));
  assert.equal(result.cover, origin + '/section/images/1.jpg?a=1&b=2');
  assert.equal((await detail(poster('//img.omutf.com/synth/1.jpg'))).cover, 'https://img.omutf.com/synth/1.jpg');
  assert.equal((await detail(meta('//img.hwzcfz.com/synth/1.jpg'))).cover, 'https://img.hwzcfz.com/synth/1.jpg');
});

test('structured artwork preserves the title, tags, episode and actor metadata', async () => {
  const data = { vod_data: { vod_name: 'Example', vod_pic: '/synth/10101.jpg', vod_class: 'A,B', vod_actor: 'X/Y' } };
  const result = await detail('<script>player_aaaa=' + JSON.stringify(data) + '</script>');
  assert.equal(result.cover, picture);
  assert.equal(result.title, 'Example');
  assert.equal(result.tags.join(','), 'A,B');
  assert.equal(result.actors.join(','), 'X,Y');
  assert.equal(result.lines[0].episodes[0].name, 'Example');
});

for (const method of ['home', 'category', 'search']) {
  test(method + ' transfers only the matching cover across fresh contexts', async () => {
    const store = new Map();
    const page = await invoke(method, card(10101, picture) + card(10102, '/synth/second.jpg'),
      { id: '21', keyword: 'Example', page: 1 }, store);
    assert.equal(page.items[0].cover, picture);
    assert.equal((await detail('', store)).cover, picture);
    assert.equal((await detail('', store, '10102')).cover, origin + '/synth/second.jpg');
    assert.equal((await detail('', store, '10103')).cover, '');
    assert.equal((await detail(meta('/synth/new.jpg'), store)).cover, origin + '/synth/new.jpg');
  });
}

test('list, detail and storage fallback exclude undeclared and malformed addresses', async () => {
  for (const value of ['//playav.tv.invalid/a.jpg', '//notplayav.tv/a.jpg', '//sub.img.omutf.com/a.jpg',
    'https://playav.tv:443@other.invalid/1.jpg', 'https://playav.tv:8443/a.jpg', 'data:text/plain,a', 'javascript:bad']) {
    const store = new Map();
    const page = await invoke('home', card(10101, value), {}, store);
    assert.equal(page.items[0].cover, '');
    assert.equal((await detail(meta(value) + poster(value), store)).cover, '');
  }
});

test('cache size stays bounded and only one batch is written per list', async () => {
  const store = new Map();
  let writes = 0;
  const storage = { get: k => store.get(k), set(k, v) { writes++; store.set(k, v); } };
  for (let page = 0; page < 5; page++) {
    const html = Array.from({ length: 20 }, (_, i) => {
      const id = 10000 + page * 20 + i;
      return card(id, '/synth/' + id + '.jpg');
    }).join('');
    await invoke('home', html, {}, storage);
  }
  assert.equal(writes, 5);
  assert.equal(store.size, 1);
  assert.equal((await detail('', store, '10000')).cover, '');
  assert.equal((await detail('', store, '10099')).cover, origin + '/synth/10099.jpg');
});

test('storage failure does not prevent parsing, refusal does not return a cached detail', async () => {
  const unavailable = { get() { throw new Error('offline'); }, set() { throw new Error('full'); } };
  assert.equal((await invoke('home', card(10101, picture), {}, unavailable)).items[0].cover, picture);
  assert.equal((await detail(meta(picture), unavailable)).cover, picture);
  assert.equal((await detail('', unavailable)).cover, '');
  const store = new Map();
  await invoke('home', card(10101, picture), {}, store);
  await assert.rejects(invoke('detail', '', { id: '10101' }, store, 403), { code: 'E_NETWORK' });
});

test('plain src is transferred once, a newer empty list card clears the old cover', async () => {
  const store = new Map();
  const html = card(10101, '/synth/10101.jpg?p=a%2Fb&amp;q=2').replace('data-src=', 'src=');
  const page = await invoke('home', html, {}, store);
  assert.equal(page.items[0].cover, picture + '?p=a%2Fb&q=2');
  assert.equal((await detail('', store)).cover, page.items[0].cover);
  await invoke('home', card(10101, ''), {}, store);
  assert.equal((await detail('', store)).cover, '');
});

test('cached values are rechecked against permissions when the page has no art', async () => {
  const store = new Map();
  await invoke('home', card(10101, picture), {}, store);
  assert.equal(store.size, 1);
  const [key, value] = [...store][0];
  store.set(key, JSON.parse(JSON.stringify(value).replace('playav.tv', 'unlisted.invalid')));
  assert.equal((await detail('', store)).cover, '');
});
