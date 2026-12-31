// Bundled with a fixed list of feeds. Only those URLs can be fetched.
function decode(value) {
  const names = {amp:'&', lt:'<', gt:'>', quot:'"', apos:"'", nbsp:' ', ndash:'–', mdash:'—', hellip:'…'};
  return value.replace(/&(amp|lt|gt|quot|apos|nbsp|ndash|mdash|hellip|#\d{1,7}|#x[\da-fA-F]{1,6});/g, (_, k) => {
    if (k[0] !== '#') return names[k];
    const n = k[1] === 'x' ? parseInt(k.slice(2), 16) : Number(k.slice(1));
    return n > 0 && n <= 0x10ffff && (n < 0xd800 || n > 0xdfff) ? String.fromCodePoint(n) : '';
  });
}

function attr(node, key) {
  const m = node.match(new RegExp('\\s' + key + '\\s*=\\s*(["\\x27])([^<>]*?)\\1', 'i'));
  return m ? decode(m[2]).trim() : '';
}

function field(item, name) {
  const m = item.match(new RegExp('<' + name + '(?:\\s[^>]*)?>([\\s\\S]*?)</' + name + '>', 'i'));
  const value = (m?.[1] || '').trim();
  return value.startsWith('<![CDATA[') && value.endsWith(']]>') ?
    value.slice(9, -3).trim() : decode(value);
}

function plain(value) {
  return decode(value.replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<(?:br\b[^>]*|\/(?:p|div|li|h[1-6]))>/gi, '\n')
    .replace(/<[^>]*>/g, ' ')).replace(/[^\S\n]+/g, ' ').replace(/ *\n\s*/g, '\n').trim();
}

function dateMs(value) {
  if (/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(value))
    return Date.parse(value.replace(' ', 'T') + '+08:00') || 0;
  const rss = value.match(/^(?:[A-Za-z]{3},\s*)?(\d{1,2}) ([A-Za-z]{3}) (\d{4}) (\d\d:\d\d:\d\d) (GMT|UTC|[+-]\d{4})$/);
  if (!rss) return Date.parse(value) || 0;
  const month = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ').indexOf(rss[2]) + 1;
  const zone = rss[5].length === 5 ? rss[5].slice(0,3) + ':' + rss[5].slice(3) : 'Z';
  return Date.parse(rss[3] + '-' + String(month).padStart(2,'0') + '-' + rss[1].padStart(2,'0')
    + 'T' + rss[4] + zone) || 0;
}

function allowed(url, hosts) {
  const host = url.match(/^https:\/\/([a-z0-9.-]+)\/[^\s<>"'\\\u0000-\u001f]*$/i)?.[1];
  return host && hosts.includes(host.toLowerCase()) ? url : '';
}

function fromXml(feed, body) {
  const atom = feed.format === 'atom';
  const valid = atom ? /<feed\b[^>]*>[\s\S]*<\/feed>\s*$/i : /<rss\b[^>]*>\s*<channel\b[\s\S]*<\/channel>\s*<\/rss>\s*$/i;
  if (!valid.test(body) || /<!DOCTYPE|<!ENTITY/i.test(body))
    throw host.error('E_PARSE', '没有收到有效的订阅文档');
  const items = body.match(atom ? /<entry\b[^>]*>[\s\S]*?<\/entry>/gi : /<item\b[^>]*>[\s\S]*?<\/item>/gi) || [];
  const rows = [];
  for (const item of items) {
    let link = field(item, 'link');
    let author = field(item, 'dc:creator') || field(item, 'author');
    let content = field(item, 'description');
    let cover = '';
    if (atom) {
      const links = item.match(/<link\b[^>]*>/gi) || [];
      const alt = links.find(l => attr(l, 'rel') === 'alternate') || links.find(l => !attr(l, 'rel'));
      link = attr(alt || '', 'href');
      author = field(author, 'name');
      content = field(item, 'summary') || field(item, 'content');
    } else if (feed.format === 'discussion') {
      // HN links to unrelated domains. Only navigate to the corresponding HN conversation.
      link = field(item, 'comments');
      if (!/^https:\/\/news\.ycombinator\.com\/item\?id=\d+$/.test(link)) continue;
      const source = field(item, 'link').match(/^https?:\/\/([a-z0-9.-]+)\//i)?.[1];
      content = source ? '原文来自 ' + source + '。打开讨论页查看原文和评论。' : '打开讨论页查看原帖和评论。';
    } else if (feed.format === 'firstImage') {
      const html = field(item, 'content:encoded');
      // The same tkrss inserts are rotated between unrelated articles.
      const image = (html.match(/<img\b[^>]*>/gi) || []).find(tag => {
        const url = allowed(attr(tag, 'src'), media);
        return url && !url.includes('/tkrss/');
      });
      cover = attr(image || '', 'src');
    } else if (feed.format === 'news') {
      const image = (item.match(/<enclosure\b[^>]*>/gi) || []).find(tag => /^image\//i.test(attr(tag, 'type')));
      cover = attr(image || '', 'url');
    }
    link = allowed(link, [feed.site]);
    const title = plain(field(item, 'title'));
    if (!title || !link) continue;
    const text = plain(content) || title;
    const key = field(item, atom ? 'id' : 'guid') || link;
    rows.push({id:feed.id + ':' + key, title, link, author:plain(author),
      publishedAtMs:dateMs(field(item, atom ? 'published' : 'pubDate') || field(item, 'updated')),
      cover:allowed(cover, media), content:text, summary:text.slice(0,600)});
  }
  if (!rows.length) throw host.error('E_PARSE', '未解析到有效条目');
  return rows;
}

async function listing(feedId) {
  const feed = sources.find(f => f.id === feedId);
  if (!feed) throw host.error('E_NOT_FOUND', '没有此订阅');
  const json = feed.format === 'steam' || feed.format === 'epic';
  const {status, body} = await host.http.get(feed.url, {timeout:20000, headers:{
    'User-Agent':'YingchuanSources/1.0 (+https://github.com/yingchuan-media/yingchuan-sources)',
    Accept:json ? 'application/json' : 'application/rss+xml, application/atom+xml, application/xml, text/xml'
  }});
  if (status === 429) throw host.error('E_RATE_LIMIT', '请求过于频繁，请稍后再试');
  if (status !== 200) throw host.error('E_HTTP', '订阅请求失败 ' + status);
  if (!body) throw host.error('E_PARSE', '空的订阅响应');
  const entries = parseFeed(feed, body);
  const rows = new Map();
  for (const entry of entries) {
    if (!rows.has(entry.id)) rows.set(entry.id, {...entry, feedId, tags:[feed.name]});
  }
  return [...rows.values()];
}

export default {
  feeds() {
    return {groups, feeds:sources.map(({id, name, groupId, url}) => ({id, name, groupId, url}))};
  },
  async articles({feedId, page = 1, query, filter}) {
    if (filter && filter !== 'all') throw host.error('E_UNSUPPORTED', '请在本地筛选阅读状态');
    const key = String(query || '').trim().toLowerCase();
    const entries = (await listing(feedId)).filter(row => !key ||
      [row.title, row.summary, row.author, ...row.tags].join(' ').toLowerCase().includes(key));
    const start = (Math.max(1,page) - 1) * 500;
    return {items:entries.slice(start, start + 500), hasMore:start + 500 < entries.length};
  },
  async article({feedId, id}) {
    const row = (await listing(feedId)).find(item => item.id === id);
    if (!row) throw host.error('E_NOT_FOUND', '此条目已移出当前列表，请查看原文');
    return row;
  }
};
