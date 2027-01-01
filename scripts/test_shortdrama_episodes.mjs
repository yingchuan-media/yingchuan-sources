import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

function fixture(key, posts, title = '合成') {
  const file = new URL('../plugins/shortdrama-' + key + '.ycplugin', import.meta.url);
  const { manifest, files } = JSON.parse(readFileSync(file, 'utf8'));
  const origin = 'https://' + manifest.permissions.http[0];
  const cover = id => origin + '/video/synthetic/' + id + '.jpg';
  const page = id => origin + '/content/post_' + id + '.html';
  const anchors = posts.map(([id, label]) =>
    '<a href="' + page(id) + '">微短剧《' + title + '》' + label + '</a>');
  const split = Math.ceil(posts.length / 2);
  const host = {
    error: (code, message) => Object.assign(new Error(message), { code }),
    http: {
      async get(url) {
        const u = new URL(url);
        assert.equal(u.origin, origin);
        const post = posts.find(([id]) => url === page(id));
        if (post) {
          const [id, , count = 1] = post;
          const body = Array.from({ length: count }, (_, i) =>
            'var playerOpt = ' + JSON.stringify({
              cover: cover(id), src: 'https://gdvideo.southcn.com/synthetic/' + id + '-' + i + '-sd.mp4',
            }) + ';').join('');
          return { status: 200, body };
        }
        assert.match(u.pathname, /\/(?:index(?:_2)?\.html)?$/);
        const body = u.pathname.endsWith('/index_2.html') ? anchors.slice(split).join('') :
          '<a href="/index_2.html">2</a>' + anchors.slice(0, split).join('');
        return { status: 200, body };
      },
    },
  };
  const api = Function('host', files[manifest.entry].replace('export default', 'return'))(host);
  return { api, cover, page };
}

for (const key of ['gdjct', 'gzjjjc']) {
  test(key + ' keeps the first post and cover as a reverse archive grows past ten', async () => {
    const numbers = '一 二 三 四 五 六 七 八 九 十 十一 十二 十三 十四 十五 十六 十七 十八 十九 二十 二十一'.split(' ');
    for (const limit of [10, 11, 12, 20, 21]) {
      const rows = numbers.slice(0, limit).map((n, i) => [10001 + i, '第' + n + '集']);
      const { api, cover } = fixture(key, rows.slice().reverse());
      const item = { id: '10001', title: '合成', cover: cover(10001) };
      assert.deepEqual((await api.category()).items, [item]);
      assert.deepEqual((await api.home()).items, [item]);
      assert.deepEqual((await api.search({ keyword: '合成' })).items, [item]);
      const detail = await api.detail({ id: item.id });
      assert.equal(detail.cover, item.cover);
      assert.deepEqual(detail.lines, [{ name: '官方', episodes: rows.map(([id, name]) =>
        ({ id: id + '-0', name, cover: cover(id) })) }]);
    }
  });

  test(key + ' mixes Chinese and decimal ordinals without rewriting subtitles or post IDs', async () => {
    const rows = [
      [608, '第01集：开场'], [502, '第二集'], [124, '第 9 集'], [308, '第十集'],
      [241, '第11集：转折'], [425, '第十九集'], [176, '第二十集'], [220, '第二十一集'],
      [107, '第22集'], [320, '第九十九集'], [150, '第100集'],
    ];
    const { api, cover, page } = fixture(key, rows.slice().reverse(), '第七集的故事');
    const { items } = await api.category();
    assert.equal(items[0].id, '608');
    const detail = await api.detail({ id: '608' });
    assert.deepEqual(detail.lines[0].episodes, rows.map(([id, name]) => ({
      id: id + '-0', name, cover: cover(id),
    })));
    const play = await api.play({ id: '608', episodeId: '220-0' });
    assert.equal(play.streams[0].headers.Referer, page(220));
    assert.equal(play.streams[0].url, 'https://gdvideo.southcn.com/synthetic/220-0-sd.mp4');
  });

  test(key + ' preserves the source order of ties and unnumbered posts after numbered episodes', async () => {
    const { api } = fixture(key, [
      [9, '花絮2026'], [8, '第十十集'], [7, '第二集（上）'], [6, '第2集（下）'],
      [5, '第1集'], [4, '第1期'], [3, '番外'], [2, '第零集'],
    ]);
    assert.equal((await api.category()).items[0].id, '5');
    const detail = await api.detail({ id: '5' });
    assert.deepEqual(detail.lines[0].episodes.map(e => e.id), ['5-0', '7-0', '6-0', '9-0', '8-0', '4-0', '3-0', '2-0']);
  });

  test(key + ' keeps the original order and names for unnumbered multi-clip articles', async () => {
    const { api, cover } = fixture(key, [[42, '', 2], [15, '番外']]);
    assert.equal((await api.category()).items[0].id, '42');
    const detail = await api.detail({ id: '42' });
    assert.deepEqual(detail.lines[0].episodes, [
      { id: '42-0', name: '第1集', cover: cover(42) },
      { id: '42-1', name: '第2集', cover: cover(42) },
      { id: '15-0', name: '番外', cover: cover(15) },
    ]);
  });
}
