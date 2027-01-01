// Rebuild with node scripts/build_video_kuaishou.mjs. No network or account state.
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const entry = 'main.js';
const hosts = ['www.kuaishou.com', 'v.kuaishou.com', 'live.kuaishou.com'];
const code = String.raw`// yc1. Only canonical IDs cross from discovery to detail and playback.
// No DOM, URL constructor, network, storage or implicit browser navigation.
const web = 'https://www.kuaishou.com';
const live = 'https://live.kuaishou.com';
const sections = [
  ['videos', '短视频', web + '/brilliant', '在快手官网发现短视频、查看短视频热榜。也可在映川搜索框粘贴快手分享整句、作品 ID 或作者主页链接。'],
  ['recommend', '推荐', web + '/new-reco', '到快手官网浏览推荐内容。登录后可按账号偏好查看。'],
  ['nearby', '同城', web + '/samecity', '在官网选择城市或按需授权位置，查看同城内容。插件不读取位置。'],
  ['theater', '小剧场', web + '/theater/0', '到官网小剧场查看精选、短剧和榜单。付费剧集按官网权限观看。'],
  ['following', '我的关注', web + '/myFollow', '请在快手官网登录，再查看关注的作者和动态。账号和关注列表由官网管理。'],
  ['live', '直播', live + '/', '前往快手直播官网。映川的快手直播插件单独提供直播功能。'],
  ['home', '首页', web + '/', '在官网搜索作品、作者或直播，按需登录后使用点赞、收藏和评论。'],
];

function route(id, title, url, action, desc) {
  return { id, title, url, action, desc };
}

function section(row) {
  return route('nav:' + row[0], '快手官网 · ' + row[1], row[2], '在官网打开' + row[1], row[3]);
}

function card(r) {
  return { id: r.id, title: r.title, remarks: r.action };
}

function page(args, routes) {
  const offset = args.offset == null ? 0 : args.offset;
  const number = args.page == null ? Math.floor(offset / 12) + 1 : args.page;
  if (!Number.isSafeInteger(offset) || offset < 0 || !Number.isSafeInteger(number) || number < 1)
    throw host.error('E_PARSE', '快手页码无效');
  const first = number === 1 && offset === 0;
  const seen = Array.isArray(args.seenIds) ? args.seenIds : [];
  const items = first ? routes.filter(r => seen.indexOf(r.id) === -1).map(card) : [];
  return { items, page: number, hasMore: false };
}

function choices() {
  return sections.map(row => ({ id: row[0], name: row[1] }));
}

function filtered(args) {
  if (args.id !== '__filter') return sections.filter(row => row[0] === args.id);
  const filters = args.filters == null ? {} : args.filters;
  if (typeof filters !== 'object') return [];
  let selected = '';
  for (const key of Object.keys(filters)) {
    const value = filters[key];
    if (value == null || value === '') continue;
    if ((!Array.isArray(filters) && key !== 'genre') || typeof value !== 'string' ||
        (selected && selected !== value)) return [];
    selected = value;
  }
  return selected ? sections.filter(row => row[0] === selected) : sections;
}

// Validate the typed ID again on every call. No URL, token or title from
// pasted prose is reused verbatim as a playback target.
function word(value) {
  return value && value.length <= 80 && value === value.trim() &&
    /^[a-zA-Z0-9_ \-\u00c0-\u02af\u0370-\u052f\u3040-\u30ff\u3400-\u9fff\uac00-\ud7a3]+$/.test(value);
}

function direct(kind, value) {
  const id = kind + ':' + value;
  if (kind === 'nav') {
    const row = sections.find(row => row[0] === value);
    return row ? section(row) : null;
  }
  if (kind === 'query' && word(value))
    return route(id, '去快手官网搜索「' + value + '」', web + '/search/video?searchKey=' + encodeURIComponent(value),
      '官网搜索入口', '在快手官网查找作品、作者或直播。结果在官网展示，可能需要登录。');
  if (kind === 'tag' && word(value))
    return route(id, '快手官网话题 #' + value, web + '/hashtag/' + encodeURIComponent(value),
      '打开官网话题', '到官网查看该话题下的公开作品。');
  if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]{2,63}$/.test(value)) return null;
  if (kind === 'work')
    return route(id, '快手作品 ' + value, web + '/short-video/' + value,
      '官网观看与评论', '按作品 ID 直达快手官网。可在作品页查看详情、评论与关联作品，点击头像访问作者主页。点赞、收藏、关注或发表评论可能需要登录。');
  if (kind === 'author')
    return route(id, '快手作者主页 ' + value, web + '/profile/' + value,
      '打开官网作者主页', '查看该作者在官网公开的作品与直播动态。关注作者请在官网操作。');
  if (kind === 'share')
    return route(id, '快手分享链接 ' + value, 'https://v.kuaishou.com/' + value,
      '打开官方分享短链', '未展开短链，类型和有效期由快手确认。打开后可能转到作品、作者主页或直播间。');
  if (kind === 'room')
    return route(id, '快手直播间 ' + value, live + '/u/' + value,
      '打开官网直播间', '这是快手直播官网入口。开播状态与互动权限请在官网查看。');
  return null;
}

function decode(s) {
  try { return decodeURIComponent(s); } catch (_) { return null; }
}

// Never decode an authority or a path separator. Only the hashtag segment
// and individual query values can contain UTF-8 escapes.
function link(text) {
  const match = /^https:\/\/(www\.kuaishou\.com|v\.kuaishou\.com|live\.kuaishou\.com)(\/[^?#]*)?(?:\?([^#]*))?(?:#([a-z0-9_-]*))?$/i.exec(text);
  if (!match || (match[2] && match[2].indexOf('//') !== -1)) return null;
  const origin = 'https://' + match[1].toLowerCase();
  const path = (match[2] || '/').replace(/\/$/, '') || '/';
  // Search is the sole web query emitted by this plugin. An incoming share
  // can include known attribution fields. Drop them before constructing IDs.
  if (origin === web && path === '/search/video') {
    const term = /^(?:searchKey|keyword|q)=([^&]+)$/.exec(match[3] || '');
    return term ? direct('query', decode(term[1].replace(/\+/g, ' ')) || '') : null;
  }
  let photo = '';
  const seen = Object.create(null);
  if (match[3]) {
    for (const part of match[3].split('&')) {
      const pair = /^([a-zA-Z0-9_-]{1,64})=(.*)$/.exec(part);
      if (!pair || seen[pair[1]]) return null;
      seen[pair[1]] = true;
      if (pair[1] === 'photoId') {
        if (origin !== web || path !== '/new-reco' || !/^[a-zA-Z0-9_-]{3,64}$/.test(pair[2])) return null;
        photo = pair[2];
      } else if (!/^(?:shareId|shareToken|shareMethod|shareResourceType|shareChannel|shareMode|shareObjectId|shareTime|shareSource|kpn|kpf|cc|subBiz|source|userId|authorId|fid|timestamp|utm_source|utm_medium|utm_campaign)$/.test(pair[1]) ||
                 !/^[a-zA-Z0-9_+=-]{0,512}$/.test(pair[2])) return null;
    }
  }
  if (photo) return direct('work', photo);
  const row = sections.find(item => item[2] === origin + path);
  if (row) return section(row);
  if (origin === 'https://v.kuaishou.com') return direct('share', path.slice(1));
  if (origin === live && path.indexOf('/u/') === 0) return direct('room', path.slice(3));
  if (origin !== web) return null;
  const item = /^\/(short-video|profile|hashtag)\/([^/]+)$/.exec(path);
  if (!item) return null;
  if (item[1] === 'hashtag') return direct('tag', decode(item[2]) || '');
  return direct(item[1] === 'profile' ? 'author' : 'work', item[2]);
}

function resolve(raw, search) {
  if (typeof raw !== 'string' || raw.length > 4096 ||
      /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff\\]/.test(raw)) return null;
  const value = raw.trim();
  if (!value) return null;
  if (!search) {
    const typed = /^(nav|work|author|room|share|tag|query):(.+)$/.exec(value);
    if (typed) return direct(typed[1], typed[2]);
  }
  const start = value.search(/https:\/\//i);
  if (start >= 0) {
    const before = value.slice(0, start);
    if (before && !/[\s，。！？：:、【（《「“‘(<"'\u3400-\u9fff]$/.test(before)) return null;
    const text = value.slice(start);
    const token = /^[^\s，。！？、；）】》」”’<>"',!()]+/.exec(text)[0];
    // Punctuation may delimit prose after the path, never split an authority.
    const authority = /^https:\/\/[^/?#\s]+/i.exec(text);
    const after = text.slice(token.length);
    if (!authority || authority[0].length > token.length || /^\S*@|^\s*[@.:?#&=]/.test(after)) return null;
    // Copied shares may include a date alongside the link.
    const rest = (before + ' ' + after).replace(/(?:^|\s)(?:\d{4}\/)?\d{1,2}\/\d{1,2}(?=\s|$)/g, ' ');
    if (/[\/\\]|[a-z][a-z0-9+.-]*:|%[a-f0-9]{2}|[a-z0-9-]\.[a-z]{2,}/i.test(rest)) return null;
    return link(token);
  }
  const work = /^(?:(?:作品\s*(?:ID)?|photoId|ID)\s*[:：=]?\s*)?(3x[a-z0-9_-]{4,30}|[1-9]\d{7,19})$/i.exec(value);
  if (work) return direct('work', work[1]);
  if (!search) return null;
  if (/^#[^#]+#?$/.test(value)) return direct('tag', value.slice(1).replace(/#$/, ''));
  return direct('query', value);
}

function required(raw) {
  const target = resolve(raw, false);
  if (!target) throw host.error('E_PARSE', '请提供有效的快手 HTTPS 分享链接或作品 ID');
  return target;
}

export default {
  async home(args = {}) {
    const categories = choices().map(choice => ({ id: choice.id, name: choice.name, group: '快手官网' }));
    return Object.assign({ categories }, page(args, sections.map(section)));
  },
  async category(args = {}) {
    return page(args, filtered(args).map(section));
  },
  async filterPanel() {
    return { rows: [{ type: 'genre', name: '官网分区', selectType: 'single', items: choices() }] };
  },
  async search(args = {}) {
    const target = resolve(args.keyword, true);
    return page(args, target ? [target] : []);
  },
  async detail(args = {}) {
    const r = required(args.id || args.seriesId);
    return { title: r.title, desc: r.desc, lines: [{ name: '快手官网', episodes: [{ id: r.id, name: r.action }] }] };
  },
  async play(args = {}) {
    const r = required(args.episodeId || args.id || args.seriesId);
    return { streams: [{ name: r.action, url: r.url, format: 'web', allowOffline: false }] };
  },
};
`;

export function bundle() {
  const digest = 'sha256-' + createHash('sha256').update(code).digest('base64');
  return {
    manifest: {
      schema: 1,
      id: 'com.yingchuan.video.kuaishou',
      name: '快手短视频',
      version: '1.0.0',
      author: { name: 'YingChuan', contact: 'https://www.kuaishou.com/' },
      description: '在快手官网浏览短视频、推荐、同城、小剧场、关注和直播。可粘贴分享整句、作者主页或作品 ID。关键词搜索、观看、评论与登录均在官网完成。',
      type: 'video',
      adult: false,
      language: ['zh'],
      minAppVersion: '1.6.52',
      entry,
      permissions: { http: hosts, media: hosts, storage: false, login: false },
      capabilities: ['home', 'category', 'filterPanel', 'search', 'detail', 'play'],
      requiredCapabilities: { 'playback.webPage': 1 },
      update: { url: 'https://raw.githubusercontent.com/yingchuan-media/yingchuan-sources/v2/plugins/video-kuaishou.ycplugin', channel: 'stable' },
      integrity: { files: { [entry]: digest } },
    },
    files: { [entry]: code },
  };
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  writeFileSync(new URL('../plugins/video-kuaishou.ycplugin', import.meta.url), JSON.stringify(bundle(), null, 2) + '\n');
}
