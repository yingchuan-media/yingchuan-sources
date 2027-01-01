import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

function load(key, feedId, body) {
  const file = new URL('../extensions/rss-' + key + '.ycplugin', import.meta.url);
  const { manifest, files } = JSON.parse(readFileSync(file, 'utf8'));
  const host = {
    error: (code, message) => Object.assign(new Error(message), { code }),
    http: { get: async url => {
      assert.equal(url, feed.url);
      assert.ok(manifest.permissions.http.includes(new URL(url).hostname));
      return { status: 200, body };
    } },
  };
  const api = Function('host', files[manifest.entry].replace('export default', 'return'))(host);
  const feed = api.feeds().feeds.find(f => f.id === feedId);
  assert.ok(feed);
  return { api, media: manifest.permissions.media || [], feed };
}

const rss = items => '<rss version="2.0" xmlns:media="http://search.yahoo.com/mrss/"><channel>' +
  items + '</channel></rss>';
const item = (link, content, extra = '') => '<item><title>Article</title><link>' + link + '</link>' +
  '<description><![CDATA[' + content + ']]></description>' + extra + '</item>';
const atom = entries => '<feed xmlns="http://www.w3.org/2005/Atom" xmlns:media="http://search.yahoo.com/mrss/">' +
  entries + '</feed>';

for (const [feedId, domain] of Object.entries({
  ithome: 'ithome.com', oschina: 'oschina.net', bbc: 'bbc.com', v2ex: 'v2ex.com',
})) {
  test('reading binds each ' + feedId + ' thumbnail to its own article and declared domain', async () => {
    const rows = ['one', 'two', 'three'].map(id => {
      const link = 'https://www.' + domain + '/post/' + id;
      const cover = 'https://img.' + domain + '/' + id + '?a=1&amp;b=2';
      const tag = '<media:thumbnail width="80" url = \'' + cover + '\'/>';
      return feedId === 'v2ex'
        ? '<entry><title>Article</title><link href="' + link + '"/>' + tag + '</entry>'
        : item(link, 'Text', tag);
    });
    const { api, media } = load('reading', feedId,
      (feedId === 'v2ex' ? atom : rss)(rows.join('') + rows[0]));
    assert.ok(media.includes('*.' + domain));
    const { items } = await api.articles({ feedId });
    assert.deepEqual(items.map(x => x.cover),
      ['one', 'two', 'three'].map(id => 'https://img.' + domain + '/' + id + '?a=1&b=2'));
    assert.deepEqual(await api.article({ feedId, id: items[1].id }), items[1]);
  });
}

test('reading ignores body images, lookalike tags, undeclared hosts and other feeds', async () => {
  const good = 'https://img.ithome.com/ok';
  const thumb = url => '<media:thumbnail url="' + url + '"/>';
  const tags = ['https://img.ithome.com.invalid/a', 'https://notithome.com/b', 'https://img.bbc.com/c',
    'https://img.ithome.com@invalid.example/a', 'http://img.ithome.com/a', 'https://img.ithome.com:8888/a',
    'https://img.ithome.com/\\x'].map(thumb);
  tags.push('<!--' + thumb(good) + '-->', '<media:thumbnail-extra url="' + good + '"/>',
    '<media:thumbnail data-url="' + good + '"/>', '<img src="' + good + '"/>');
  const xml = rss(tags.map((tag, n) => item('https://www.ithome.com/' + n, thumb(good), tag)).join('') +
    item('https://www.ithome.com/valid', 'Body', tags[0] + thumb(good)));
  const { api } = load('reading', 'ithome', xml);
  const { items } = await api.articles({ feedId: 'ithome' });
  assert.equal(items.length, tags.length + 1);
  assert.deepEqual(items.filter(i => i.cover).map(i => i.cover), [good]);
});

const xmlFeeds = { reading: 'v2ex', product: 'huxiu', techcn: 'matrix', techworld: 'arch' };
for (const [key, feedId] of Object.entries(xmlFeeds)) {
  test(key + ' handles alternate links, whitespace, both quotes and query parameters', async () => {
    const records = [
      '<link rel = "self" href = "https://example.org/self"/><link href = \'https://example.org/0?a=1&amp;b=2\' rel = "alternate"/>',
      '<link rel="self" href="https://example.org/self"/><link\nhref\t=\t"https://example.org/1?a=1&amp;b=2"/>',
      '<link rel="self" href="https://example.org/self"/><link href="https://example.org/2?a=1&amp;b=2" rel="alternate"/>',
      '<link href="https://example.org/other"/><link data-href="https://example.org/false" rel="alternate" href="https://example.org/3?a=1&amp;b=2"/>',
      '<!--<link rel="alternate" href="https://example.org/comment"/>-->' +
        '<content><![CDATA[<link rel="alternate" href="https://example.org/body"/>]]></content>' +
        '<link rel="alternate" href="https://example.org/4?a=1&amp;b=2"/>',
    ];
    const xml = atom(records.map((links, i) => '<entry><title>Story ' + i + '</title>' + links +
      '<summary>Body</summary></entry>').join(''));
    const { api } = load(key, feedId, xml);
    const { items } = await api.articles({ feedId });
    assert.deepEqual(items.map(i => i.link), records.map((_, i) => 'https://example.org/' + i + '?a=1&b=2'));
    const self = atom('<entry><title>Self</title><link href="https://example.org/self" rel = "self"/></entry>');
    await assert.rejects(load(key, feedId, self).api.articles({ feedId }), { code: 'E_PARSE' });
    await assert.rejects(load(key, feedId, '<!DOCTYPE feed>' + xml).api.articles({ feedId }), { code: 'E_PARSE' });
  });

  test(key + ' retains the body cap without splitting a surrogate pair', async () => {
    const limit = key === 'reading' ? 12000 : 1000000;
    const raw = 'a'.repeat(limit - 1) + '😀Z';
    const { api } = load(key, feedId, rss(item('https://example.org/story', raw,
      '<category>One</category><category>Two</category><category>One</category>')));
    const [row] = (await api.articles({ feedId })).items;
    assert.equal(row.content.length, limit - 1);
    assert.equal(row.content, raw.slice(0, limit - 1));
    if (key !== 'reading') assert.deepEqual(row.tags, ['One', 'Two']);
  });
}

const feeds = { ...xmlFeeds, daily: 'cns-world', discovery: 'telegram', cinema: 'film',
  deals: 'ai-welfare', games: 'steam-main', gameoffers: 'gp-all', techplus: 'qbit' };

function sample(key, feedId, text) {
  if (key === 'discovery') return '<div data-post="telegram/1"><div class="tgme_widget_message_text">' +
    text + '</div></div>';
  if (key === 'gameoffers') return JSON.stringify([{ id: 1, title: 'Game', type: 'Game',
    gamerpower_url: 'https://www.gamerpower.com/test', status: 'Active', description: text }]);
  const { feed } = load(key, feedId, '');
  return rss(item(new URL('/article', feed.url).href, text));
}

for (const [key, feedId] of Object.entries(feeds)) {
  test(key + ' clips summaries on UTF-16 boundaries and keeps article text', async () => {
    const get = async text => {
      const { api } = load(key, feedId, sample(key, feedId, text));
      const [row] = (await api.articles({ feedId })).items;
      assert.deepEqual(await api.article({ feedId, id: row.id }), row);
      return row;
    };
    const prefix = (await get('Probe')).content.indexOf('Probe');
    assert.ok(prefix >= 0);
    for (const n of [598, 599, 600]) {
      const row = await get('甲'.repeat(n - prefix) + '😀Z');
      assert.ok(row.content.endsWith('😀Z'));
      assert.equal(row.summary, row.content.slice(0, n === 599 ? 599 : 600));
      assert.doesNotMatch(row.summary, /[\ud800-\udfff]/u);
    }
    const short = await get('A😀B');
    assert.equal(short.summary, short.content);
    const broken = await get('A\ud800B\udc00C😀D');
    assert.doesNotMatch(broken.content + broken.summary + broken.title, /[\ud800-\udfff]/u);
    assert.ok(broken.content.endsWith('C😀D'));
    if (key === 'discovery') {
      const row = await get('A'.repeat(89) + '😀');
      assert.equal(row.title, 'A'.repeat(89));
    }
  });
}
