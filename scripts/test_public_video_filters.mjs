import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';

// Synthetic responses only. Recreate the plug-in between the panel and every
// page, including continuations where the client sends sessionId but no cursor.
function fixture(name, reply = () => assert.fail('unexpected request'), storage = new Map()) {
  const path = new URL('../plugins/video-' + name + '.ycplugin', import.meta.url);
  const {manifest, files} = JSON.parse(readFileSync(path));
  const script = files[manifest.entry];
  assert.ok(manifest.capabilities.includes('filterPanel'));
  assert.equal(manifest.integrity.files[manifest.entry], 'sha256-' + createHash('sha256').update(script).digest('base64'));
  const calls = [];
  function get(url, options = {}) {
    const u = new URL(url);
    assert.equal(u.protocol, 'https:');
    assert.ok(manifest.permissions.http.includes(u.hostname));
    calls.push(u);
    const data = reply(u);
    if (typeof data === 'number') return {status: data, body: ''};
    const text = typeof data === 'string' ? data : JSON.stringify(data);
    return {status: 200, body: options.responseType === 'base64' ? Buffer.from(text).toString('base64') : text};
  }
  function instance() {
    const host = {
      error: (code, message) => Object.assign(new Error(message), {code}),
      storage, http: {get},
      codec: {
        base64Decode: text => Buffer.from(text, 'base64').toString(),
        convert: (text, from, to) => Buffer.from(text, from).toString(to),
      },
    };
    // Exercise public feed dispatch without invoking any platform authentication.
    const stubs = name === 'douyin' ? 'dyCall = (...args) => reply(...args);' :
      name === 'youtube' ? 'ytPost = (...args) => reply(...args);' : '';
    return Function('host', 'reply', script.replace('export default', stubs + '\nreturn'))(host, reply);
  }
  async function panel(genre = '') {
    const {rows} = await instance().filterPanel({genre});
    assert.ok(rows.length <= 20);
    const ids = new Set();
    for (const row of rows) {
      assert.ok(row.type && row.name && row.items.length > 0 && row.items.length <= 512);
      assert.equal(row.selectType, 'single');
      for (const {id, name} of row.items) {
        assert.ok(id && id.length <= 256 && name && !ids.has(id), id);
        ids.add(id);
      }
    }
    return Object.fromEntries(rows.map(r => [r.type, r.items.map(i => i.id)]));
  }
  async function query(filters, extra = {}) {
    const {category} = instance();
    const out = await category({id: '__filter', filters, ...extra});
    if (out.hasMore) {
      assert.ok(out.items.length);
      assert.equal(out.nextOffset, out.page * 12);
    }
    assert.equal(new Set(out.items.map(i => i.id)).size, out.items.length);
    return out;
  }
  const ids = async (...args) => (await query(...args)).items.map(i => i.id);
  return {instance, calls, panel, query, ids};
}

const many = (n, fn) => Array.from({length: n}, (_, i) => fn(i));
const next = result => ({
  page: Math.floor(result.nextOffset / 12) + 1, offset: result.nextOffset,
  seenIds: result.items.map(i => i.id), sessionId: result.sessionId,
});

test('NASA only forwards listed topics, advances 24 results with stride 12, and clears the query', async () => {
  const f = fixture('nasa', u => {
    const row = nasa_id => ({data: [{nasa_id, media_type: 'video', title: 'Item'}]});
    const page = u.searchParams.get('page');
    return {collection: {metadata: {total_hits: 48}, items: [row('a'), row(page), row(page)]}};
  });
  const {topic} = await f.panel();
  for (const id of topic) {
    const a = await f.query([id]);
    assert.equal(f.calls.at(-1).searchParams.get('q'), id);
    assert.deepEqual(await f.ids({topic: id}, next(a)), ['2']);
  }
  await f.query([]);
  assert.equal(f.calls.at(-1).searchParams.has('q'), false);
  for (const bad of [['Mars', 'Webb'], ['Mars&x=1'], {topic: ['Mars']}, {wrong: 'Mars'}]) {
    assert.deepEqual(await f.ids(bad), []);
  }
  assert.equal(f.calls.length, topic.length * 2 + 1);
});

test('Xinhua switches between all existing HTML, JSON and paged node columns', async () => {
  const link = '/video/20250101/' + 'a'.repeat(32) + '/c.html';
  const f = fixture('xinhua', u => {
    if (u.hostname === 'dawa.news.cn') {
      const row = {LinkUrl: link, Title: '栏目'};
      return 'cb(' + JSON.stringify({status: 0, data: {list: [row]}, totalnum: 25}) + ')';
    }
    if (u.hostname === 'sikeapi.news.cn') return [{publishUrl: link, title: '栏目'}];
    if (/xrlianghui|shuziren|yitongchufa/.test(u.pathname)) {
      return '<video src="https://vodpub1.v.news.cn/clip.mp4"><img alt="栏目"></video>';
    }
    return '<a href="' + link + '">栏目</a>';
  });
  const {channel} = await f.panel();
  for (const id of channel) assert.equal((await f.ids({channel: id})).length, 1, id);
  assert.equal(new Set(f.calls.map(String)).size, channel.length);
  assert.deepEqual(await f.ids(['dex'], {page: 2, seenIds: await f.ids(['dex'])}), []);
  assert.equal(f.calls.at(-1).searchParams.get('pgnum'), '2');
});

test('ICAC requests only the selected season, and weather regions come from the complete directory', async () => {
  const seasons = fixture('icac', u => {
    const year = u.pathname.split('/').at(-2);
    return '<div data-vid="www.icac.org.hk/icac/drama/video/d' + year + '_1.mp4">';
  });
  const {year} = await seasons.panel();
  for (const id of year) assert.deepEqual(await seasons.ids({year: id}), [id]);
  assert.equal(seasons.calls.length, 2);
  assert.deepEqual(await seasons.ids([]), year);
  const weather = fixture('weathernews', () => ['east', 'west', 'east'].map(id =>
    '<a href="https://mwsgvs.weathernews.jp/jpmobile/update/' + id + '.mp4">' + id + '</a>').join(''));
  const {area} = await weather.panel();
  assert.deepEqual(area, ['east', 'west']);
  for (const id of area) assert.deepEqual(await weather.ids([id]), [id]);
  assert.deepEqual(await weather.ids({area: 'missing'}), []);
  assert.deepEqual(await weather.ids({}), area);
});

test('The Paper keeps startTime scoped to the selected channel across fresh contexts', async () => {
  const f = fixture('thepaper', u => {
    const id = u.pathname.split('_')[1], t = u.searchParams.get('startTime');
    const data = {nodeInfo: {nodeId: id}, startTime: '1700000000000', hasNext: !t,
      list: [{contId: id + (t ? '2' : '1'), name: '新闻', videos: {url: 'https://cloudvideo.thepaper.cn/clip.mp4'}}]};
    const props = {pageProps: {data: u.pathname.startsWith('/channel_') ? {data} : data}};
    return '<script id="__NEXT_DATA__">' + JSON.stringify({props}) + '</script>';
  });
  for (const id of (await f.panel()).channel) {
    const first = await f.query([id]);
    assert.deepEqual(await f.ids({channel: id}, next(first)), [id + '2']);
    assert.equal(f.calls.at(-1).searchParams.get('startTime'), '1700000000000');
  }
});

test('Douyin only routes public feeds, distinct tags and the live continuation', async () => {
  const f = fixture('douyin', (_, path, params) => {
    const q = new URLSearchParams(params);
    if (path === '/webcast/feed/') {
      const item = {type: 1, data: {id: '1' + q.get('maxtime'), title: '直播'}};
      return {data: [item], extra: {max_time: '5'}};
    }
    const tag = path.includes('/module/') ? q.get('tag_id') || '0' : 'feed';
    const item = {aweme_id: tag + '-' + q.get('refresh_index'), desc: '作品', video: {}};
    return {aweme_list: [item, item], has_more: 1};
  });
  for (const id of (await f.panel()).channel) {
    assert.ok(!id.startsWith('my:'));
    const first = await f.query([id]);
    const actual = await f.ids({channel: id}, next(first));
    assert.deepEqual(actual, [id === 'live:hot' ? 'live:15' : id.split(':')[+id.startsWith('pick:')] + '-2']);
  }
  assert.deepEqual(await f.ids(['my:history']), []);
  assert.deepEqual(await f.ids(['pick:0x']), []);
  assert.deepEqual(await f.ids([]), ['0-1']);
});

test('YouTube uses public categories only and continues both browse and search', async () => {
  const paths = new Set();
  const f = fixture('youtube', (kind, body) => {
    if (!body.continuation) paths.add(body.query || body.browseId);
    else assert.equal(body.continuation, kind + '-2');
    const videoId = body.continuation ? 'bbbbbbbbbbb' : 'aaaaaaaaaaa';
    const contents = [{videoRenderer: {videoId, title: {simpleText: '栏目'}}}];
    contents.push({continuationItemRenderer: {continuationEndpoint: {continuationCommand: {token: kind + '-2'}}}});
    return {richGridRenderer: {contents}};
  });
  const {channel} = await f.panel();
  for (const id of channel) {
    assert.ok(!id.startsWith('my:'));
    const first = await f.query([id]);
    assert.deepEqual(await f.ids({channel: id}, next(first)), ['bbbbbbbbbbb']);
  }
  assert.equal(paths.size, channel.length);
  assert.deepEqual(await f.ids(['my:subs']), []);
  assert.deepEqual(await f.ids(['not-a-channel']), []);
});


test('AcFun scopes rank periods to each channel, keeps subchannels mutually exclusive and resets to DAY', async () => {
  const f = fixture('acfun', u => {
    if (u.pathname === '/bangumilist') return '<li class="ac-mod-li"><a data-aid="42" title="剧场">';
    if (u.pathname.startsWith('/v/list')) {
      const sid = u.pathname.match(/list(\d+)/)[1];
      return '<div class="list-content-item"><h1 class="list-content-title"><a href="/v/ac' + sid + '">分区</a></h1>';
    }
    const id = (u.searchParams.get('channelId') || '') + u.searchParams.get('rankPeriod');
    return {rankList: [{status: 2, contentType: 2, dougaId: id, title: '作品'}]};
  });
  const {genre, section} = await f.panel();
  assert.deepEqual(await f.ids([]), ['DAY']);
  for (const option of section) assert.deepEqual(await f.ids([option]), [option]);
  const visited = new Set();
  for (const root of genre) {
    const child = await f.panel(root);
    if (root === 'bangumi') {
      assert.equal(child.section, undefined);
      assert.deepEqual(await f.ids([root]), ['aa42']);
      assert.deepEqual(await f.ids([root, 'DAY']), []);
      continue;
    }
    const cid = root.slice(8);
    assert.deepEqual(await f.ids({genre: root}), [cid + 'DAY', cid + 'WEEK']);
    for (const opt of child.section) {
      const isSub = opt.startsWith('sub:');
      const expected = [isSub ? opt.slice(4) : cid + opt];
      assert.deepEqual(await f.ids([opt, root]), expected);
      assert.deepEqual(await f.ids({genre: root, section: opt}), expected);
      if (isSub) visited.add(opt);
    }
  }
  const home = await f.instance().home();
  const subIds = home.categories.map(c => c.id).filter(id => id.startsWith('sub:'));
  assert.deepEqual([...visited], subIds);
  const before = f.calls.length;
  for (const bad of [['channel:1', 'sub:206'], ['channel:1', 'THREE_DAYS'], ['sub:106', 'DAY']]) {
    assert.deepEqual(await f.ids(bad), []);
  }
  assert.equal(f.calls.length, before);
  assert.deepEqual(await f.ids({}), ['DAY']);
});

test('Blender combines site categories and sort without widening video eligibility', async () => {
  const f = fixture('blender', u => {
    if (u.pathname.endsWith('/categories')) return {1: '场景', 2: '场景'};
    const v = {name: '模型', uuid: 'model', licence: {id: 2}, privacy: {id: 1}, isLocal: true};
    return {data: [v, {...v, uuid: 'other', isLocal: false}], total: 40};
  });
  const {category, sort} = await f.panel();
  assert.deepEqual(category, ['cat:1', 'cat:2']);
  assert.equal(f.calls.length, 1);
  for (const c of category) for (const s of sort) {
    assert.deepEqual(await f.ids([s, c]), ['model']);
    const params = f.calls.at(-1).searchParams;
    assert.equal(params.get('categoryOneOf'), c.slice(4));
    assert.equal(params.get('sort'), s);
    assert.deepEqual(await f.ids({category: c, sort: s}, {offset: 12, seenIds: ['model']}), []);
    assert.equal(f.calls.at(-1).searchParams.get('start'), '20');
  }
  await f.query([category[0]]);
  assert.equal(f.calls.at(-1).searchParams.get('sort'), '-publishedAt');
  await f.query([]);
  assert.equal(f.calls.at(-1).searchParams.get('sort'), '-views');
  assert.equal(f.calls.at(-1).searchParams.get('categoryOneOf'), null);
  assert.deepEqual(await f.ids(['cat:1&isLocal=false']), []);
});

test('SmartEdu intersects every tag before pagination, scopes options to stage and never fetches lessons', async () => {
  const row = (i, names) => ({id: '00000000-0000-0000-0000-' + String(i).padStart(12, '0'),
    title: '课本' + i, status: 'ONLINE', tag_list: names.map((tag_name, j) => ({
      tag_name, tag_dimension_id: ['zxxxd', 'zxxnj', 'zxxxk', 'zxxbb', 'zxxcc'][j],
    }))});
  const labels = ['小学', '一年级', '语文', '甲版', '上册'];
  const rows = [
    ...labels.map((_, j) => row(40 + j, labels.map((label, k) => k === j ? '不同' : label))),
    row(60, ['高中', '高一', '物理', '乙版', '下册']),
    ...many(25, i => row(i, labels)), row(0, labels),
  ];
  const f = fixture('smartedu', u => u.pathname.endsWith('data_version.json') ?
    {urls: 'https://s-file-1.ykt.cbern.com.cn/zxx/ndrs/part_1.json'} : rows);
  const selected = Object.fromEntries(['genre', 'grade', 'subject', 'edition', 'volume']
    .map((key, i) => [key, i + ':' + labels[i]]));
  const all = await f.panel();
  const children = await f.panel(selected.genre);
  for (const [key, id] of Object.entries(selected)) assert.ok(children[key].includes(id));
  assert.ok(all.grade.includes('1:高一') && !children.grade.includes('1:高一'));
  const ids = Object.values(selected).reverse();
  const first = await f.query([...ids, ids[0]]);
  assert.equal(first.items.length, 24);
  assert.deepEqual(await f.ids(selected, next(first)), [row(24, labels).id]);
  for (const id of ids) assert.equal((await f.ids(ids.filter(v => v !== id), {page: 2})).length, 2);
  assert.deepEqual(await f.ids([selected.genre, '1:高一']), []);
  assert.deepEqual(await f.ids(['1:已删除']), []);
  assert.deepEqual(await f.ids([]), await f.ids({}));
  assert.equal(f.calls.length, 2);
});

test('TED sorts and filters the full sitemap including dates beyond the first screen', async () => {
  const lines = many(27, i => {
    const day = i < 25 ? '2024-02-' + String(i + 1).padStart(2, '0') : i === 25 ? '2025-01-01' : '2025-02-01';
    return '<url><loc>https://www.ted.com/talks/s_' + i + '</loc><video:title>演讲</video:title>' +
      '<video:publication_date>' + day + '</video:publication_date></url>';
  });
  const f = fixture('ted', () => '<urlset>' + lines.join('') + '</urlset>');
  const {year, month, sort} = await f.panel();
  for (const y of year) for (const m of month) for (const s of sort) {
    assert.deepEqual(await f.ids([m, y, s]), await f.ids({month: m, year: y, sort: s}));
  }
  const picks = ['month:02', '2024', 'asc'];
  const first = await f.query(picks);
  assert.equal(first.items[0].id, 's_0');
  assert.deepEqual(await f.ids(picks, next(first)), ['s_24']);
  assert.equal((await f.ids([]))[0], 's_26');
  assert.deepEqual(await f.ids(['month:01', '2024']), []);
  assert.equal(f.calls.length, 1);
});


test('CGTN filters complete on-page sections, pages locally and drops removed headings', async () => {
  const article = n => '<a href="https://news.cgtn.com/news/2026-01-01/' + n + '/p.html">标题 ' + n + '</a>';
  const f = fixture('cgtn', () => '<div class="title">NEWS</div>' + article('a') +
    '<h2 class="title">IN DEPTH</h2>' + many(25, article).join(''));
  const {channel} = await f.panel();
  assert.deepEqual(channel, ['all', 'latest', 'group:NEWS', 'group:IN DEPTH']);
  assert.equal((await f.ids(['group:NEWS'])).length, 1);
  const first = await f.query({channel: 'group:IN DEPTH'});
  assert.equal(first.items.length, 24);
  assert.match((await f.ids(['group:IN DEPTH'], next(first)))[0], /\/24\//);
  assert.deepEqual(await f.ids(['group:REMOVED']), []);
  assert.deepEqual(await f.ids(['all']), await f.ids([]));
});

test('China News uses the listed section or series only and retains zero-based server paging', async () => {
  const article = n => '/shipin/2026/01-01/news' + n + '.shtml';
  const f = fixture('chinanews', u => {
    if (u.pathname.endsWith('index.shtml')) return '<a href="/shipin/special.shtml">栏目</a>';
    if (u.pathname.endsWith('special.shtml')) return '<a href="' + article(10) + '">专题</a>';
    const currentpage = Number(u.searchParams.get('pager'));
    const docs = [{title: '标题', url: article(currentpage)}];
    return 'specialcnsdata = ' + JSON.stringify({docs, currentpage, totalpages: 2}) + ';';
  });
  const {channel} = await f.panel();
  const sections = new Set();
  for (const id of channel.filter(c => c !== 'all' && !c.startsWith('series:'))) {
    const first = await f.query([id]);
    sections.add(f.calls.at(-1).pathname);
    assert.deepEqual(await f.ids({channel: id}, next(first)), [article(1)]);
    assert.equal(f.calls.at(-1).searchParams.get('pager'), '1');
  }
  assert.equal(sections.size, channel.length - 2);
  assert.deepEqual(await f.ids(['series:special']), [article(10)]);
  assert.deepEqual(await f.ids(['all']), []);
  assert.deepEqual(await f.ids([]), [article(0)]);
});

test('Knews separates public replay, programme and featured columns, excluding malformed routes', async () => {
  const f = fixture('knews', u => {
    if (u.pathname === '/huikan/') return '{id:"x",title:"短",cover:0}{id:"column5",title:"电视",cover:0}'.repeat(2);
    if (u.pathname === '/program/column5') {
      return 'share_info={title:"电视",share_cover:b,cover:"cover",pc_share_url:"https://www.kankanews.com/detail/clip1"}';
    }
    const replay = u.host.startsWith('live.');
    return (replay ? '<div class="new-item">' : '') + '<a href="' + (replay ?
      'https://www.kankanews.com/detail/clip2' : '/detail/clip3') + '"><img alt="新闻" src="/cover"></a>';
  });
  assert.deepEqual((await f.panel()).channel, ['all', 'replay', 'tv-column5']);
  assert.deepEqual(await f.ids([]), ['clip3']);
  assert.deepEqual(await f.ids(['replay']), ['clip2']);
  assert.deepEqual(await f.ids({channel: 'tv-column5'}), ['clip1']);
  assert.deepEqual(await f.ids(['tv-x']), []);
  assert.equal(f.calls.length, 4);
});

test('Phoenix reloads only the selected branch and rejects cross-branch bookmarks', async () => {
  const row = base62Id => ({title: '栏目', base62Id});
  const f = fixture('ifeng', u => {
    if (u.pathname.startsWith('/season/')) return {code: 0, data: {code: 1, data: [row('Tvitem7')]}};
    if (u.pathname.startsWith('/api/')) {
      return 'getVideoStream(' + JSON.stringify({code: 0, data: {data: [row('Vitem88')]}}) + ');';
    }
    const data = u.hostname === 'v.ifeng.com' ? {
      navData: [{children: many(2, () => ({title: '专题', url: '/shanklist/v/27-1-'}))}], feed: [row('Vitem00')],
    } : {subNav: [{title: '电视', dynamicid: 123}, {title: '过长', dynamicid: '1'.repeat(13)}], newsList: [row('TVitem1')]};
    return 'var allData = ' + JSON.stringify(data) + ';';
  });
  assert.deepEqual((await f.panel()).channel, ['27-1-', 'tv-123']);
  assert.deepEqual((await f.panel('all')).channel, ['27-1-']);
  assert.deepEqual((await f.panel('tv')).channel, ['tv-123']);
  assert.equal(f.calls.length, 4);
  assert.deepEqual(await f.ids({genre: 'tv', channel: 'tv-123'}), ['Tvitem7']);
  assert.deepEqual(await f.ids(['27-1-', 'all']), ['Vitem88']);
  assert.deepEqual(await f.ids(['tv']), ['TVitem1']);
  assert.deepEqual(await f.ids([]), ['Vitem00']);
  assert.deepEqual(await f.ids(['tv', '27-1-']), []);
  assert.deepEqual(await f.ids(['tv-123', 'all']), []);
  assert.equal(f.calls.length, 8);
});

test('Open courses keep topic and directory selectors exclusive and resume without shared storage', async () => {
  function reply(u) {
    if (u.hostname === 'open.163.com') {
      const id = u.pathname.replace(/\//g, '') || 'home';
      return '<h2 class="ciTitle">数学</h2><a href="/newview/search/历史">历史</a>' +
        '<a href="/newview/movie/free?pid=' + id + '"><img src="//a.126.net/poster" alt="课程"></a>';
    }
    const q = u.searchParams;
    const second = q.get('cursor') === 'page2';
    if (second) assert.equal(q.get('searchId'), 'sample');
    return {code: 200, data: {list: [{type: 1, title: q.get('keyword'), plid: second ? 'two' : 'one'}],
      searchId: 'sample', cursor: second ? '-1' : 'page2'}};
  }
  const f = fixture('open163', reply);
  const {channel} = await f.panel();
  for (const id of channel) {
    const first = await f.query({channel: id});
    if (!id.startsWith('topic:')) {
      assert.equal(first.items[0].id, (id === 'all' ? 'home' : id) + ':');
      continue;
    }
    assert.equal(first.items[0].title, id.slice(6));
    const fresh = fixture('open163', reply);
    assert.deepEqual(await fresh.ids([id], next(first)), ['two:']);
    assert.deepEqual(await fresh.ids([id], {...next(first), cursor: first.nextCursor}), ['two:']);
    assert.deepEqual(await fresh.ids(['topic:其他'], next(first)), []);
    assert.equal(fresh.calls.length, 2);
  }
  const denied = fixture('open163', () => 403);
  await assert.rejects(denied.query(['topic:数学']), {code: 'E_HTTP'});
  assert.equal(denied.calls.length, 1);
});


test('CCC lists 512 meetings in order, reads a whole year and resumes across conferences', async () => {
  const conferences = many(512, i => ({
    acronym: i === 511 ? 'old ' : 'c' + i, title: 'Conference',
    event_last_released_at: i < 2 ? '2025-12-01' : '2024-12-01',
  }));
  const f = fixture('ccctalks', u => {
    if (u.pathname === '/public/conferences') return {conferences: [...conferences, conferences[0], {acronym: '../outside', title: 'x'}]};
    const c = u.pathname.split('/').at(-1);
    return {events: many(c === 'c0' ? 25 : 1, i => ({guid: c.replace('%20', '') + '-' + i, title: 'Talk'}))};
  });
  const {genre, conference} = await f.panel();
  assert.equal(conference.length, 512);
  assert.deepEqual(conference.slice(0, 511), many(511, i => 'c' + i));
  assert.deepEqual((await f.panel(genre[0])).conference, ['c0', 'c1']);
  assert.deepEqual(await f.ids({genre: genre[1], conference: conference.at(-1)}), ['old-0']);
  assert.ok(f.calls.at(-1).pathname.endsWith('/old%20'));
  assert.deepEqual(await f.ids([genre[1], 'c0']), []);
  const first = await f.query([genre[0]]);
  assert.equal(first.items.length, 24);
  const second = await f.query([genre[0]], next(first));
  assert.deepEqual(second.items.map(i => i.id), ['c0-24']);
  const last = await f.query({genre: genre[0]}, next(second));
  assert.deepEqual(last.items.map(i => i.id), ['c1-0']);
  assert.equal(last.hasMore, false);
  assert.deepEqual(await f.ids([genre[1]], next(first)), []);
  assert.deepEqual(await f.ids([], {page: 2}), ['c0-24']);
  assert.deepEqual(await f.ids(['removed']), []);
  assert.deepEqual((await fixture('ccctalks', () => ({conferences: []})).panel()), {});
});

test('CCTV keeps same-label columns past 100, validates site membership and walks empty and duplicate columns', async () => {
  const docs = many(150, i => ({
    column_website: 'https://tv.cctv.com/lm/c' + i + '/', column_name: '节目',
    column_firstclass: i < 4 ? '科教' : '体育',
  }));
  docs.push(docs[0], {...docs[0], column_website: 'https://other.invalid/lm/xyz/'});
  const f = fixture('cctv', u => {
    const p = Number(u.searchParams.get('p'));
    if (u.pathname.endsWith('columnSearch')) {
      return {response: {docs: docs.slice((p - 1) * 100, p * 100), numFound: docs.length}};
    }
    if (u.pathname.startsWith('/lm/')) return 'topicID="TOPC' + u.pathname.match(/\d+/)[0] + '"';
    const id = u.searchParams.get('id');
    const guid = (id === 'TOPC2' ? 'TOPC0' : id) + '-' + p;
    return {data: {total: id === 'TOPC149' ? 21 : 1, list: id === 'TOPC1' ? [] : [{guid, title: '节目'}]}};
  });
  const {column} = await f.panel();
  assert.deepEqual(column, ['news', ...many(150, i => 'column:lm/c' + i)]);
  const group = 'group:科教';
  assert.deepEqual((await f.panel(group)).column, column.slice(1, 5));
  const first = await f.query([group]);
  assert.deepEqual(await f.ids([group], next(first)), ['TOPC3-1']);
  const id = column.at(-1);
  const a = await f.query({column: id, genre: 'group:体育'});
  assert.deepEqual(await f.ids([id, 'group:体育'], next(a)), ['TOPC149-2']);
  assert.deepEqual(await f.ids([group, id]), []);
  assert.deepEqual(await f.ids(['column:lm/removed']), []);
  assert.deepEqual(await f.ids([]), ['TOPC1451528971114112-1']);
  assert.ok(!f.calls.some(u => u.pathname.includes('removed')));
});

test('RTHK links DTT selectors to programme IDs and uses the archive channel without changing the selected series', async () => {
  const program = 'dtt32/programme/series';
  const f = fixture('rthk', u => {
    if (u.pathname === '/tv') return '<a href="/tv/' + program + '">节目</a>'.repeat(2) +
      '<a href="/tv/dtt31/programme/second">节目</a><a href="https://other.invalid/tv/dtt11/programme/x">其他</a>';
    if (u.pathname === '/tv/catchUp') {
      assert.equal(u.searchParams.get('c'), 'dtt31');
      assert.equal(u.searchParams.get('p'), 'series');
      return {status: 1, content: [{id: '2', title: '第二集', cover: 'https://www.rthk.hk/cover'}]};
    }
    return '<a data-nextpage="2" href="' + u.pathname + '/episode/1">第一集</a>';
  });
  assert.deepEqual((await f.panel()).program, ['all', program, 'dtt31/programme/second']);
  const group = 'group:DTT32';
  assert.deepEqual((await f.panel(group)).program, [program]);
  const first = await f.query([group]);
  assert.deepEqual(await f.ids([group], next(first)), [program + '/episode/2']);
  assert.deepEqual(await f.ids([program, group]), [program + '/episode/1']);
  assert.deepEqual(await f.ids({genre: 'group:DTT31', program}), []);
  assert.deepEqual(await f.ids([]), ['dtt31/programme/hkcc/episode/1']);
});

test('Filter dispatch fails closed on foreign paths, malformed values and invalid pages for every public package', async () => {
  const names = [
    'acfun', 'blender', 'ccctalks', 'cctv', 'cgtn', 'chinanews', 'douyin', 'icac', 'ifeng',
    'knews', 'nasa', 'open163', 'rthk', 'smartedu', 'ted', 'thepaper', 'weathernews', 'xinhua', 'youtube',
  ];
  for (const name of names) {
    const f = fixture(name);
    for (const input of [
      ['https://other.invalid/'], ['column:lm/../other'], ['series:../x'], ['dtt31/programme/../../other'],
      ['topic:../x'], ['tv-1?x=2'], ['x'.repeat(257)], [true], [{id: 'all'}], 'all',
    ]) assert.deepEqual(await f.ids(input), [], name);
    await assert.rejects(f.query([], {page: 0}), {code: 'E_PARSE'});
    assert.equal(f.calls.length, 0);
  }
});


test('A directory over 512 options stays reachable through its native groups, including the final ID', async () => {
  const conferences = many(553, i => ({title: '同名', acronym: 'key' + i,
    event_last_released_at: i < 400 ? '2025-01-01' : '2024-01-01'}));
  const f = fixture('ccctalks', u => u.pathname === '/public/conferences' ? {conferences} :
    {events: [{guid: u.pathname.split('/').at(-1), title: '演讲'}]});
  const {genre, conference} = await f.panel();
  assert.equal(conference, undefined);
  const ids = [];
  for (const year of genre) ids.push(...(await f.panel(year)).conference);
  assert.deepEqual(ids, conferences.map(c => c.acronym));
  assert.deepEqual(await f.ids([genre.at(-1), ids.at(-1)]), ['key552']);
});

test('Missing menus, whitespace, and reset without redundant menu requests', async () => {
  assert.deepEqual(await fixture('cgtn', () => '<html></html>').panel(), {});
  const cgtn = fixture('cgtn', () => '<div class="title">NEWS  </div>' +
    '<a href="https://news.cgtn.com/news/2026-01-01/news/p.html">标题</a>');
  assert.equal((await cgtn.panel()).channel.at(-1), 'group:NEWS');
  assert.equal((await cgtn.ids(['group:NEWS'])).length, 1);
  const single = fixture('weathernews', () => '<a href="https://mwsgvs.weathernews.jp/jpmobile/update/east.mp4">东部</a>');
  assert.deepEqual(await single.panel(), {});
  const cctv = fixture('cctv', u => {
    assert.ok(u.pathname.endsWith('getVideoListByColumn'));
    return {data: {total: 0, list: []}};
  });
  const reset = await cctv.query({});
  assert.equal(reset.hasMore, false);
  assert.deepEqual(reset.items, []);
  assert.equal(cctv.calls.length, 1);
  const denied = fixture('ifeng', () => 403);
  await assert.rejects(denied.panel('tv'), {code: 'E_HTTP'});
  assert.equal(denied.calls.length, 1);
});
