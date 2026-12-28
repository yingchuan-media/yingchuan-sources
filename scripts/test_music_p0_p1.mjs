import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

function loadMusicPlugin(file, responder) {
  const bundle = JSON.parse(readFileSync(new URL(`../plugins/${file}`, import.meta.url), 'utf8'));
  const store = new Map();
  const host = {
    error: (code, message) => Object.assign(new Error(message), { code }),
    storage: {
      get: k => store.get(k) ?? null,
      set: (k, v) => store.set(k, String(v)),
      remove: k => store.delete(k),
    },
    cookies: { getAll: () => [], get: () => '' },
    codec: {
      base64Decode: s => Buffer.from(String(s || ''), 'base64').toString('utf8'),
      md5: s => String(s || ''),
    },
    http: {
      async request(opts) {
        const res = await responder(opts.url, opts);
        return { status: 200, headers: {}, body: res };
      },
      async get(url, opts = {}) {
        const res = await responder(url, { ...opts, method: 'GET' });
        return { status: 200, headers: {}, body: typeof res === 'string' ? res : JSON.stringify(res) };
      },
    },
  };
  const api = new Function('host', bundle.files[bundle.manifest.entry].replace('export default', 'return'))(host);
  return { manifest: bundle.manifest, api };
}

test('music-netease exposes P0/P1 capabilities and handles category/search/newSongs/newAlbums/artists', async () => {
  const { manifest, api } = loadMusicPlugin('music-netease.ycplugin', url => {
    if (url.includes('/api/playlist/list')) {
      return { playlists: [{ id: 101, name: '华语热播', coverImgUrl: 'http://p1.music.126.net/a.jpg', trackCount: 50, playCount: 250000, creator: { nickname: '精选君' } }] };
    }
    if (url.includes('/api/search/get/web') && url.includes('type=1000')) {
      return { result: { playlists: [{ id: 202, name: '周杰伦合集', coverImgUrl: 'http://p1.music.126.net/b.jpg', trackCount: 40, playCount: 900000, creator: { nickname: '乐迷' } }] } };
    }
    if (url.includes('/api/v1/discovery/new/songs')) {
      return { data: [{ id: 303, name: '新歌一', artists: [{ id: 88, name: '歌手甲' }], album: { id: 99, name: '新专', picUrl: 'http://p1.music.126.net/c.jpg' }, duration: 215000 }] };
    }
    if (url.includes('/api/album/new')) {
      return { albums: [{ id: 404, name: '冬日新碟', picUrl: 'http://p1.music.126.net/d.jpg', publishTime: 1735689600000, size: 10, company: '厂牌', artists: [{ id: 88, name: '歌手甲' }] }] };
    }
    if (url.includes('/api/playlist/hottags')) {
      return { tags: [{ name: '华语', playlistTag: { category: 0 } }, { name: '电子', playlistTag: { category: 1 } }] };
    }
    if (url.includes('/api/artist/top') || url.includes('/api/artist/list')) {
      return { artists: [{ id: 3684, name: '林俊杰', img1v1Url: 'http://p2.music.126.net/e.jpg', musicSize: 600, albumSize: 70 }] };
    }
    return {};
  });

  for (const cap of ['searchPlaylists', 'newSongs', 'newAlbums', 'playlistCategories', 'artists']) {
    assert.ok(manifest.capabilities.includes(cap), `missing cap ${cap}`);
    assert.equal(typeof api[cap], 'function', `missing fn ${cap}`);
  }
  const catPl = await api.playlists({ category: '华语', limit: 10 });
  assert.equal(catPl.items[0].id, '101');
  assert.equal(catPl.items[0].cover, 'https://p1.music.126.net/a.jpg');

  const sp = await api.searchPlaylists({ keyword: '周杰伦' });
  assert.equal(sp.items[0].id, '202');

  const ns = await api.newSongs({ area: 'zh' });
  assert.equal(ns.items[0].id, '303');
  assert.equal(ns.items[0].artist, '歌手甲');

  const na = await api.newAlbums({ area: 'all' });
  assert.equal(na.items[0].id, '404');
  assert.equal(na.items[0].trackCount, 10);

  const cats = await api.playlistCategories();
  assert.ok(cats.categories.some(c => c.name === '华语'));

  const arts = await api.artists({ area: 'all' });
  assert.equal(arts.items[0].name, '林俊杰');
});

test('music-qq exposes P0/P1 capabilities including artist/album/searchPlaylists/newSongs/newAlbums/artists', async () => {
  const { manifest, api } = loadMusicPlugin('music-qq.ycplugin', (url, opts) => {
    if (url.includes('fcg_get_diss_by_tag.fcg')) {
      return { data: { list: [{ dissid: '7701', dissname: '国语情歌', imgurl: 'http://qpic.y.qq.com/x.jpg', song_count: 35, listennum: 120000, creator: { name: 'QQ精选' } }] } };
    }
    if (url.includes('client_music_search_songlist')) {
      return { data: { list: [{ dissid: '8801', dissname: '<em>周杰伦</em>精选', imgurl: 'http://qpic.y.qq.com/y.jpg', song_count: 50, listennum: 500000, creator: { name: '乐迷' } }] } };
    }
    if (url.includes('fcg_get_diss_tag_conf.fcg')) {
      return { data: { categories: [{ categoryGroupName: '语种', items: [{ categoryId: 165, categoryName: '国语' }] }] } };
    }
    if (url.includes('musicu.fcg')) {
      const body = JSON.parse(opts.body);
      if (body.new_song) {
        return { new_song: { data: { songlist: [{ mid: 'm1', name: '规矩', singer: [{ mid: 'sm1', name: '张艺兴' }], album: { mid: 'am1', name: '规矩' }, interval: 200 }] } } };
      }
      if (body.new_album) {
        return { new_album: { data: { albums: [{ mid: 'am2', name: '大人后', release_time: '2026-12-27', song_num: 8, singers: [{ mid: 'sm2', name: '歌手乙' }] }] } } };
      }
      if (body.singerList) {
        return { singerList: { data: { singerlist: [{ singer_mid: '0025NhlN2yWrP4', singer_name: '周杰伦' }] } } };
      }
      if (body.singerSongList) {
        return {
          singerSongList: { data: { songList: [{ songInfo: { mid: 'm2', name: '发如雪', singer: [{ mid: '0025NhlN2yWrP4', name: '周杰伦' }], album: { mid: 'am3', name: '十一月的萧邦' }, interval: 299 } }] } },
          singerAlbum: { data: { albumList: [{ albumMid: 'am3', albumName: '十一月的萧邦', singerName: '周杰伦', publishDate: '2005-11-01', totalNum: 12 }] } },
        };
      }
      if (body.req && body.req.method === 'GetAlbumSongList') {
        return { req: { data: { songList: [{ songInfo: { mid: 'm3', name: '以父之名', singer: [{ mid: '0025NhlN2yWrP4', name: '周杰伦' }], album: { mid: 'am4', name: '叶惠美' }, interval: 340 } }] } } };
      }
    }
    return {};
  });

  for (const cap of ['searchPlaylists', 'artist', 'album', 'newSongs', 'newAlbums', 'playlistCategories', 'artists']) {
    assert.ok(manifest.capabilities.includes(cap), `missing cap ${cap}`);
    assert.equal(typeof api[cap], 'function', `missing fn ${cap}`);
  }
  assert.equal((await api.playlists({ category: '华语' })).items[0].id, '7701');
  assert.equal((await api.searchPlaylists({ keyword: '周杰伦' })).items[0].name, '周杰伦精选');
  assert.equal((await api.newSongs({ area: 'all' })).items[0].id, 'm1');
  assert.equal((await api.newAlbums({ area: 'zh' })).items[0].id, 'am2');
  assert.ok((await api.playlistCategories()).categories.some(c => c.name === '国语'));
  assert.equal((await api.artists({ area: 'zh' })).items[0].name, '周杰伦');
  const art = await api.artist({ id: '0025NhlN2yWrP4', name: '周杰伦' });
  assert.equal(art.hotSongs[0].title, '发如雪');
  assert.equal(art.albums[0].id, 'am3');
  const alb = await api.album({ id: 'am4', name: '叶惠美' });
  assert.equal(alb.tracks[0].title, '以父之名');
});

test('music-kugou exposes playlists, playlistDetail, searchPlaylists, and newSongs', async () => {
  const { manifest, api } = loadMusicPlugin('music-kugou.ycplugin', url => {
    if (url.includes('/plist/index')) {
      return { plist: { list: { info: [{ specialid: 3823475, specialname: '经典华语', username: '酷狗精选', imgurl: 'http://imge.kugou.com/{size}/a.jpg', songcount: 105, playcount: 66000000 }] } } };
    }
    if (url.includes('/api/v3/special/song')) {
      return { data: { info: [{ hash: 'H123', filename: '周杰伦 - 晴天', remark: '叶惠美', duration: 269, trans_param: { union_cover: 'http://imge.kugou.com/{size}/b.jpg' } }] } };
    }
    if (url.includes('/api/v3/search/special')) {
      return { data: { info: [{ specialid: 6409645, specialname: '<em>周杰伦</em>热歌', nickname: '酷乐推荐', imgurl: 'http://imge.kugou.com/{size}/c.jpg', songcount: 80, playcount: 410000 }] } };
    }
    if (url.includes('m.kugou.com/?json=true')) {
      return { data: [{ hash: 'H999', songname: '新单曲', authors: [{ author_name: '周深', sizable_avatar: 'http://singerimg.kugou.com/{size}/d.jpg' }], duration: 210 }] };
    }
    return {};
  });

  for (const cap of ['playlists', 'playlistDetail', 'searchPlaylists', 'newSongs']) {
    assert.ok(manifest.capabilities.includes(cap), `missing cap ${cap}`);
    assert.equal(typeof api[cap], 'function', `missing fn ${cap}`);
  }
  const pls = await api.playlists({ limit: 10 });
  assert.equal(pls.items[0].id, '3823475');
  assert.equal(pls.items[0].cover, 'https://imge.kugou.com/400/a.jpg');
  const detail = await api.playlistDetail({ id: '3823475' });
  assert.equal(detail.tracks[0].title, '晴天');
  assert.equal(detail.tracks[0].artist, '周杰伦');
  const sp = await api.searchPlaylists({ keyword: '周杰伦' });
  assert.equal(sp.items[0].name, '周杰伦热歌');
  const ns = await api.newSongs();
  assert.equal(ns.items[0].artist, '周深');
});

test('music-catalog aggregates P0/P1 capabilities across wy/tx/kg prefixes', async () => {
  const { manifest, api } = loadMusicPlugin('music-catalog.ycplugin', (url, opts) => {
    if (url.includes('/api/playlist/list')) {
      return { playlists: [{ id: 11, name: '网易华语', coverImgUrl: 'http://p1.music.126.net/1.jpg', trackCount: 30, playCount: 50000 }] };
    }
    if (url.includes('fcg_get_diss_by_tag.fcg')) {
      return { data: { list: [{ dissid: '22', dissname: 'QQ华语', imgurl: 'http://qpic.y.qq.com/2.jpg', song_count: 20, listennum: 40000 }] } };
    }
    if (url.includes('/api/v3/special/song')) {
      return { data: { info: [{ hash: 'K1', filename: '林俊杰 - 江南', duration: 265 }] } };
    }
    if (url.includes('/api/v1/discovery/new/songs')) {
      return { data: [{ id: 501, name: '网易新歌', artists: [{ id: 1, name: 'A' }], album: { id: 2, name: 'Alb', picUrl: 'http://p1.music.126.net/3.jpg' }, duration: 200000 }] };
    }
    if (url.includes('/api/album/new')) {
      return { albums: [{ id: 601, name: '网易新碟', picUrl: 'http://p1.music.126.net/4.jpg', publishTime: 1735689600000, size: 9, artists: [{ id: 1, name: 'A' }] }] };
    }
    if (url.includes('/api/artist/top')) {
      return { artists: [{ id: 701, name: '林俊杰', img1v1Url: 'http://p1.music.126.net/5.jpg', musicSize: 500, albumSize: 60 }] };
    }
    if (url.includes('/api/v1/artist/701')) {
      return { artist: { id: 701, name: '林俊杰', picUrl: 'http://p1.music.126.net/5.jpg', briefDesc: '简介' }, hotSongs: [{ id: 501, name: '江南', artists: [{ id: 701, name: '林俊杰' }], album: { id: 601, name: '第二天堂', picUrl: '' }, duration: 240000 }] };
    }
    if (url.includes('/api/artist/albums/701')) {
      return { hotAlbums: [{ id: 601, name: '第二天堂', picUrl: '', publishTime: 1086307200000, size: 15 }] };
    }
    if (url.includes('/api/v1/album/601')) {
      return { album: { id: 601, name: '第二天堂', artist: { name: '林俊杰' }, picUrl: '' }, songs: [{ id: 501, name: '江南', artists: [{ id: 701, name: '林俊杰' }], album: { id: 601, name: '第二天堂', picUrl: '' }, duration: 240000 }] };
    }
    if (url.includes('musicu.fcg')) {
      const body = JSON.parse(opts.body);
      if (body.new_song) return { new_song: { data: { songlist: [] } } };
      if (body.new_album) return { new_album: { data: { albums: [] } } };
      if (body.singerList) return { singerList: { data: { singerlist: [] } } };
    }
    return {};
  });

  for (const cap of ['searchPlaylists', 'newSongs', 'newAlbums', 'playlistCategories', 'artists', 'artist', 'album']) {
    assert.ok(manifest.capabilities.includes(cap), `missing cap ${cap}`);
    assert.equal(typeof api[cap], 'function', `missing fn ${cap}`);
  }
  const catPls = await api.playlists({ category: '华语' });
  assert.deepEqual(catPls.items.map(x => x.id), ['wy:11', 'tx:22']);
  assert.equal((await api.playlistDetail({ id: 'kg:99' })).tracks[0].title, '江南');
  assert.equal((await api.newSongs({ area: 'zh' })).items[0].title, '网易新歌');
  assert.equal((await api.newAlbums({ area: 'all' })).items[0].id, 'wy:601');
  assert.equal((await api.artists({ area: 'all' })).items[0].id, 'wy:701');
  assert.equal((await api.artist({ id: 'wy:701' })).hotSongs[0].title, '江南');
  assert.equal((await api.album({ id: 'wy:601' })).tracks[0].title, '江南');
});
