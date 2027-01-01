// Run node scripts/build_video_tiktok.mjs to regenerate the single-file yc1 bundle.
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';

const main = String.raw`const site = 'https://www.tiktok.com';
const navigation = [
  ['foryou', '推荐', '/foryou', '浏览 For You 推荐内容。'],
  ['explore', '探索', '/explore', '在探索页按 TikTok 当前提供的主题发现作品。'],
  ['live', '直播', '/live', '浏览正在直播的频道。是否可观看由 TikTok 决定。'],
  ['following', '关注', '/following', '登录后查看关注动态。'],
  ['friends', '好友', '/friends', '登录后查看好友动态。'],
  ['messages', '消息', '/messages', '登录后在官网查看和管理消息。'],
  ['upload', '发布作品', '/tiktokstudio/upload', '在官网登录后自行选择和发布作品。插件不会上传文件。'],
  ['login', '登录', '/login', '在 TikTok 官网登录后，可从个人主页查看喜欢和收藏。映川不读取账号资料。']
];
const sections = navigation.map(row => ({id: row[0], name: row[1]}));
const categories = [{id: 'home', name: '官网入口', isHome: true}].concat(sections);
// These may occur on shared URLs. Strip them before persisting the ID.
const tracking = new Set([
  '_r', '_t', 't', 'lang', 'is_from_webapp', 'is_copy_url', 'sender_device', 'sender_web_id',
  'share_app_id', 'share_item_id', 'share_link_id', 'share_id', 'share_source', 'share_type',
  'share_time', 'share_scene', 'share_action', 'share_iid', 'share_version', 'share_token',
  'share_author_id', 'share_region', 'shareId', 'utm_source', 'utm_medium', 'utm_campaign',
  'utm_content', 'utm_term', 'refer', 'enter_from', 'region', 'u_code', 'user_id', 'sec_uid',
  'social_share_type', 'tt_from', 'timestamp', 'preview_pb', 'source', 'checksum', 'enable_checksum',
  'link_reflow_popup_iteration_sharer', 'ug_btm', 'ug_photo_idx', 'ugbiz_name', 'item_author_type',
  'is_follow', 'mid', 'btm_from', 'sharer_language'
]);
const userPattern = /^[A-Za-z0-9_][A-Za-z0-9_.]{0,23}$/;
const numberPattern = /^[0-9]{1,20}$/;
const shortPattern = /^[A-Za-z0-9_-]{4,64}$/;
const termPattern = /^[\p{L}\p{N} ._@~-]+$/u;
const controls = /[\x00-\x1f\x7f-\x9f\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]/;

function pageNumber(page) {
  if (page == null) return 1;
  if (!Number.isSafeInteger(page) || page < 1) throw host.error('E_PARSE', '无效的页码');
  return page;
}

function page(items, n) {
  return {items: n === 1 ? items : [], page: n, hasMore: false};
}

function sectionOf(filters) {
  if (filters == null) return 'home';
  if (typeof filters !== 'object') return null;
  let section = '';
  for (const key of Object.keys(filters)) {
    const value = filters[key];
    if (value == null || value === '') continue;
    if ((!Array.isArray(filters) && key !== 'genre') ||
        !sections.some(item => item.id === value) || (section && value !== section)) return null;
    section = value;
  }
  return section || 'home';
}

function entry(path, title, kind, info) {
  return Object.assign({url: site + path, title, kind}, info);
}

function nav(row) {
  return entry(row[2], 'TikTok 官网 · ' + row[1], '官网入口', {desc: row[3]});
}

function card(item) {
  return {id: 'tt:' + item.url, title: item.title, remarks: item.kind, tags: ['TikTok', item.kind]};
}

function category(args) {
  const n = pageNumber(args.page);
  const filter = args.id === '__filter';
  const id = filter ? sectionOf(args.filters) : args.id;
  if (filter && args.offset != null && (!Number.isSafeInteger(args.offset) || args.offset < 0)) {
    throw host.error('E_PARSE', '无效的偏移量');
  }
  if (n > 1 || (filter && args.offset > 0)) return page([], n);
  const rows = navigation.filter(row => id === 'home' || id === row[0]);
  if (!filter && !rows.length) throw host.error('E_NOT_FOUND', '无此 TikTok 分区');
  const seen = filter && Array.isArray(args.seenIds) ? args.seenIds : [];
  return page(rows.map(nav).map(card).filter(item => !seen.includes(item.id)), n);
}

function validUser(name) {
  return userPattern.test(name) && !name.endsWith('.') && !name.includes('..');
}

function profile(name) {
  return entry('/@' + name, '@' + name + ' · 作者主页', '作者主页', {name, embedType: 'rich'});
}

function topic(tag) {
  if (!/^[\p{L}\p{N}_]{1,64}$/u.test(tag)) return null;
  return entry('/tag/' + encodeURIComponent(tag), '#' + tag + ' · TikTok 话题', '官网话题');
}

function searchPage(text, path) {
  const q = text.trim().replace(/ +/g, ' ');
  if (!q || q.length > 96 || !termPattern.test(q) || q.includes('..') ||
      /(^|[ @])[a-z0-9_-]+(?:\.[a-z0-9_-]+)*\.[a-z]{2,}(?:[ .]|$)/i.test(q) ||
      /(?:^| )\d+(?:\.\d+){3}(?: |$)/.test(q)) return null;
  const section = {'/search/user': '用户', '/search/live': '直播', '/search/video': '视频'}[path] || '';
  return entry(path + '?q=' + encodeURIComponent(q), '到 TikTok 官网搜索' + section + '“' + q + '”', '官网搜索入口',
    {desc: '点击后由 TikTok 官网搜索。结果和筛选项以官网为准。'});
}

function share(hostname, key, prefix) {
  if (!shortPattern.test(key)) return null;
  return {
    url: 'https://' + hostname + prefix + key + '/',
    title: '打开 TikTok 分享链接 · ' + key, kind: '官网短链接',
    desc: '仅识别了官方短链接，未展开。请手动打开并在官网确认分享内容。'
  };
}

function player(id, playlist) {
  return site + '/player/v1' + (playlist ? '?listType=playlist&list=' + id + '&' : '/' + id + '?') +
    'autoplay=0&muted=1&force_muted=1';
}

function playerOnly(id, playlist) {
  if (!numberPattern.test(id)) return null;
  return {
    url: player(id, playlist), title: 'TikTok ' + (playlist ? '合集' : '作品') + '链接 · ' + id,
    kind: '官方播放器', desc: '仅有播放器 ID。作品可见性和播放权限以 TikTok 为准。'
  };
}

// Parse components separately. Never decode an authority, follow a short link or
// use the original query as a navigation target. JSC/QuickJS need no DOM or URL API.
function parseLink(raw) {
  if (typeof raw !== 'string' || raw.length > 2048 || controls.test(raw) || /[\s\\<>]/.test(raw)) return null;
  const match = /^https:\/\/([a-z0-9.]+)(\/[^?#]*)?(?:\?([^#]*))?(?:#(.*))?$/i.exec(raw);
  if (!match) return null;
  const hostname = match[1].toLowerCase();
  if (!['www.tiktok.com', 'tiktok.com', 'm.tiktok.com', 'vm.tiktok.com', 'vt.tiktok.com'].includes(hostname)) return null;
  let path, query;
  try {
    const parts = (match[2] || '/').split('/').map(part => decodeURIComponent(part));
    if (parts.some(part => /[\/\\?#%:<>]/.test(part) || controls.test(part) || part === '.' || part === '..')) return null;
    path = parts.join('/');
    if (path.includes('//')) return null;
    if (path.endsWith('/')) path = path.slice(0, -1);
    query = Object.create(null);
    for (const pair of (match[3] || '').split('&')) {
      if (!pair) {
        if (match[3] != null) return null;
        continue;
      }
      const eq = pair.indexOf('=');
      const key = eq < 0 ? pair : pair.slice(0, eq);
      const val = eq < 0 ? '' : decodeURIComponent(pair.slice(eq + 1).replace(/\+/g, ' '));
      if (!/^[a-zA-Z0-9_-]+$/.test(key) || query[key] != null ||
          controls.test(val) || /[\\%<>:]|\/\//.test(val)) return null;
      query[key] = val;
    }
    const keys = Object.keys(query);
    if (path.startsWith('/search')) {
      if (keys.length !== 1 || !query.q) return null;
    } else if (path === '/player/v1' || path.startsWith('/player/v1/')) {
      const list = path === '/player/v1';
      if (list && (query.listType !== 'playlist' || !numberPattern.test(query.list || ''))) return null;
      if (keys.length !== (list ? 2 : 0) &&
          (keys.length !== (list ? 5 : 3) || query.autoplay !== '0' || query.muted !== '1' || query.force_muted !== '1')) return null;
    } else if (keys.some(key => !tracking.has(key))) return null;
    if (match[4] && !/^[\p{L}\p{N}_.-]+$/u.test(match[4])) return null;
  } catch (_) { return null; }

  const parts = path.slice(1).split('/');
  if (hostname === 'vm.tiktok.com' || hostname === 'vt.tiktok.com') {
    return parts.length === 1 ? share(hostname, parts[0], '/') : null;
  }
  if (parts[0] === 't' && parts.length === 2) return share('www.tiktok.com', parts[1], '/t/');
  if (!path) return nav(navigation[0]);
  const row = navigation.find(row => row[2] === path);
  if (row) return nav(row);
  if (/^\/search(?:\/(?:video|user|live))?$/.test(path)) return searchPage(query.q || '', path);
  if (parts[0] === 'tag' && parts.length === 2) return topic(parts[1]);
  if (path === '/player/v1' && query.listType === 'playlist') return playerOnly(query.list || '', true);
  const embed = /^\/(?:player\/v1|embed\/v2|embed|share\/video)\/([0-9]+)$/.exec(path);
  if (embed) return playerOnly(embed[1], false);

  const name = parts[0].slice(1);
  if (parts[0][0] !== '@' || !validUser(name)) return null;
  if (parts.length === 1) return profile(name);
  if (parts.length === 2 && parts[1] === 'live') {
    return entry(path, '@' + name + ' · 直播入口', '官网直播', {name});
  }
  if (parts.length !== 3) return null;
  const type = parts[1], key = parts[2];
  if (type === 'playlist') {
    const playlist = /^(.+)-([0-9]{1,20})$/.exec(key);
    if (!playlist || key.length > 120 || !termPattern.test(key)) return null;
    return entry('/@' + name + '/playlist/' + encodeURIComponent(key), playlist[1] + ' · @' + name,
      '合集链接', {name, playlist: true, post: playlist[2]});
  }
  if ((type !== 'video' && type !== 'photo') || !numberPattern.test(key)) return null;
  const kind = type === 'video' ? '视频链接' : '图文链接';
  return entry(path, '@' + name + ' · ' + kind + ' ' + key, kind, {name, post: key, embedType: type === 'video' ? 'video' : ''});
}

function input(keyword) {
  if (typeof keyword !== 'string' || keyword.length > 4096) return null;
  const text = keyword.trim();
  if (!text || controls.test(text.replace(/[\r\n\t]/g, ''))) return null;
  const at = text.search(/https:\/\//i);
  if (at !== -1) {
    const before = text.slice(0, at);
    if ((before && !/[\s，。；：、！“「《（【("'\[:\p{Script=Han}]$/u.test(before)) ||
        /[\\/%=<>]|(?:javascript|data|blob|file|https?):|[a-z][a-z0-9+.-]*:$/i.test(before) || /https?:\/\//i.test(text.slice(at + 8))) return null;
    const raw = text.slice(at);
    if (/^https:\/\/[^/?#\s]*[。．｡](?=\S)/i.test(raw)) return null;
    const link = raw.split(/[\s，。；！、“”「」《》（）【】"'()\[\]]/)[0].replace(/[,!;]+$/, '');
    return parseLink(link);
  }
  if (text[0] === '@') return validUser(text.slice(1)) ? profile(text.slice(1)) : null;
  if (text[0] === '#') return topic(text.slice(1));
  if (/^[1-9][0-9]{16,19}$/.test(text)) return playerOnly(text, false);
  return searchPage(text, '/search');
}

// Detail and play are separate host calls. Derive actions again from a canonical
// identifier instead of storing mutable URLs or trusting the selected episode.
function fromId(id) {
  const item = typeof id === 'string' && id.startsWith('tt:') && parseLink(id.slice(3));
  if (!item || 'tt:' + item.url !== id) throw host.error('E_PARSE', '无效的 TikTok 入口');
  return item;
}

function actions(item) {
  const result = [];
  if (item.post) {
    result.push(['', '官方播放器（静音）', player(item.post, item.playlist)]);
    result.push(['site:', item.playlist ? '打开原站合集' : '打开原站作品与评论', item.url]);
  } else {
    result.push(['', item.kind === '官方播放器' ? '官方播放器（静音）' : '打开 TikTok 官网', item.url]);
  }
  if (item.name && item.kind !== '作者主页') result.push(['author:', '查看作者主页', profile(item.name).url]);
  if (item.name && item.kind !== '官网直播') result.push(['live:', '查看作者直播状态', profile(item.name).url + '/live']);
  return result;
}

function plain(value, max) {
  if (typeof value !== 'string' || value.length > max || /[<>\ud800-\udfff]/u.test(value)) return '';
  const text = value.trim().replace(/\s+/g, ' ');
  return controls.test(text) ? '' : text;
}

// Optional public fields only. Never load HTML, scripts, CDN data or extra links.
async function metadata(item) {
  if (!item.embedType) return null;
  try {
    const response = await host.http.request({
      method: 'GET', url: site + '/oembed?url=' + encodeURIComponent(item.url),
      timeout: 4000, redirect: 'manual', omitCookies: true
    });
    if (response.status !== 200 || typeof response.body !== 'string' || response.body.length > 65536) return null;
    const data = JSON.parse(response.body);
    if (!data || data.type !== item.embedType ||
        (data.provider_name != null && data.provider_name !== 'TikTok') ||
        (data.provider_url != null && data.provider_url !== site && data.provider_url !== site + '/') ||
        (item.post && data.embed_product_id != null && data.embed_product_id !== item.post)) return null;
    if (data.author_url != null || !item.post || !data.embed_product_id) {
      const author = parseLink(data.author_url);
      if (!author || author.kind !== '作者主页' || author.name.toLowerCase() !== item.name.toLowerCase()) return null;
    }
    const meta = {title: plain(data.title, 4096), author: plain(data.author_name, 120), desc: plain(data.description, 4096)};
    const image = data.thumbnail_url;
    if (typeof image === 'string' && image.length <= 512 &&
        /^https:\/\/www\.tiktok\.com\/(?:[\w-]+\/)*[\w-]+\.(?:jpe?g|png|webp|avif)$/.test(image)) meta.cover = image;
    return meta;
  } catch (_) {
    // A blocked or offline oEmbed must not disable a user-supplied official link.
    return null;
  }
}

async function detail({id}) {
  const item = fromId(id);
  const meta = await metadata(item);
  const lines = actions(item).map(([prefix, name]) => ({name, episodes: [{id: prefix + id, name}]}));
  const note = item.desc || (item.kind === '作者主页' ? '在官网查看该作者公开的作品和合集。' :
    item.post ? '官方播放器默认静音，不自动播放。若无法内嵌，请选择原站入口。' :
    item.kind === '官网直播' ? '开播状态和互动权限以 TikTok 官网为准。' : '请在 TikTok 官网查看。');
  const desc = [];
  if (meta && meta.title && meta.title.length > 100) desc.push(meta.title);
  if (meta && meta.desc && meta.desc !== meta.title) desc.push(meta.desc);
  desc.push(note);
  if (!meta && item.embedType) desc.push('未取得公开资料，仅显示链接信息。');
  desc.push('登录、互动及内容可见范围由 TikTok 管理。');
  const title = meta && meta.title && meta.title.length <= 100 ? meta.title : item.title;
  const result = {title, desc: desc.join('\n'), tags: ['TikTok', item.kind], lines};
  if (item.name) result.author = (meta && meta.author ? meta.author + ' ' : '') + '@' + item.name;
  if (meta && meta.cover) result.cover = meta.cover;
  return result;
}

function play({id, line, episodeId}) {
  if (typeof episodeId !== 'string') throw host.error('E_PARSE', '缺少 TikTok 播放入口');
  const base = episodeId.replace(/^(site|author|live):/, '');
  const item = fromId(base);
  const action = actions(item).find(([prefix, name]) =>
    (id == null || id === base) && prefix + base === episodeId && (line == null || line === '' || line === name));
  if (!action) throw host.error('E_NOT_FOUND', '无此 TikTok 播放入口');
  return {streams: [{name: action[1], url: action[2], format: 'web', allowOffline: false}]};
}

export default {
  async home() {
    return Object.assign({categories}, category({id: 'home'}));
  },
  async category(args) { return category(args); },
  async filterPanel() {
    return {rows: [{type: 'genre', name: '官网分区', selectType: 'single', items: sections}]};
  },
  async search({keyword, page: value}) {
    const n = pageNumber(value);
    const item = n === 1 && input(keyword);
    return page(item ? [card(item)] : [], n);
  },
  async detail(args) { return detail(args); },
  async play(args) { return play(args); }
};
`;

const domains = ['www.tiktok.com', 'vm.tiktok.com', 'vt.tiktok.com'];
const manifest = {
  schema: 1,
  id: 'com.yingchuan.video.tiktok',
  name: 'TikTok',
  version: '1.0.0',
  author: { name: 'YingChuan' },
  description: '粘贴 TikTok 视频、图文、合集或分享链接，输入 @账号、#话题 或关键词。支持官方静音播放器和公开作品、作者资料。推荐、探索、直播、搜索、评论和登录后操作均在官网完成。',
  type: 'video',
  adult: false,
  minAppVersion: '1.6.52',
  entry: 'main.js',
  permissions: { http: domains, media: domains },
  capabilities: ['home', 'category', 'filterPanel', 'search', 'detail', 'play'],
  requiredCapabilities: { 'playback.webPage': 1 },
  integrity: { files: { 'main.js': 'sha256-' + createHash('sha256').update(main).digest('base64') } },
  update: { url: 'https://raw.githubusercontent.com/yingchuan-media/yingchuan-sources/v2/plugins/video-tiktok.ycplugin' },
};
const bundle = { manifest, files: { 'main.js': main } };
writeFileSync(new URL('../plugins/video-tiktok.ycplugin', import.meta.url), JSON.stringify(bundle, null, 2) + '\n');
