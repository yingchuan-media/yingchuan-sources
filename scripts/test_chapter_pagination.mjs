import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const image = n => 'https://static-tw.baozimh.com/synthetic/' + n + '.jpg';
const comic = {
  key: 'comic-baozimh',
  read: api => api.pages({ mangaId: '10101', chapterId: '3_1' }),
  stem: '/comic/chapter/10101/3_1',
  other: '/comic/chapter/10101/3_2.html',
  html: (n, next) => '<amp-img id="chapter-img-' + n + '" data-src="' + image(n) + '"></amp-img>' +
    (next ? '<a href="' + next + '">下一页</a>' : ''),
};
const novel = {
  key: 'novel-bilinovel',
  read: api => api.content({ bookId: '10101', chapterId: '5001' }),
  stem: '/novel/10101/5001',
  other: '/novel/10101/5002.html',
  html: (n, next = '') => '<script>var cfg={chapterid:"5001",url_next:"' + next + '"}</script>' +
    '<h1 id="atitle">标题 ' + n + '</h1><div id="acontent"><p>段落 ' + n + '</p></div><div id="toptext"></div>',
};

function page(site, n) {
  return site.stem + (n === 1 ? '' : '_' + n) + '.html';
}

function fixture(site, reply) {
  const file = new URL('../plugins/' + site.key + '.ycplugin', import.meta.url);
  const { manifest, files } = JSON.parse(readFileSync(file, 'utf8'));
  const calls = [];
  const host = {
    error: (code, message) => Object.assign(new Error(message), { code }),
    http: {
      async request(req) {
        const u = new URL(req.url);
        calls.push(req);
        assert.ok(calls.length <= 60, 'exceeded the client HTTP quota');
        assert.ok(manifest.permissions.http.includes(u.hostname));
        assert.equal(u.protocol, 'https:');
        const data = reply(calls.length, u);
        return typeof data === 'string' ? { status: 200, body: data } : data;
      },
    },
  };
  const api = Function('host', files[manifest.entry].replace('export default', 'return'))(host);
  return { read: () => site.read(api), calls };
}

for (const site of [comic, novel]) {
  test(site.key + ' collects all pages in order through the exact request limit', async () => {
    for (const count of [1, 3, 11, 12, 13, 15, 16, 17, 32, 59, 60]) {
      const { read, calls } = fixture(site, n => site.html(n, n < count ? page(site, n + 1) : ''));
      const result = await read();
      const ids = Array.from({ length: count }, (_, i) => i + 1);
      assert.deepEqual(calls.map(r => new URL(r.url).pathname), ids.map(n => page(site, n)));
      if (site === comic) {
        assert.deepEqual(result.images, ids.map(n => ({ url: image(n) })));
        assert.ok(calls.every(r => r.direct));
      } else {
        const paragraphs = ids.map(n => '段落 ' + n);
        assert.deepEqual(result, { title: '标题 1', paragraphs, text: paragraphs.join('\n') });
        assert.ok(calls.every((r, i) => r.headers.Referer === (i ? calls[i - 1].url :
          'https://www.bilinovel.com/novel/10101/catalog') && r.cookies.night === '0'));
      }
    }
  });

  test(site.key + ' fails before request 61 instead of returning a partial chapter', async () => {
    const { read, calls } = fixture(site, n => site.html(n, page(site, n + 1)));
    await assert.rejects(read(), { code: 'E_RATE_LIMIT', message: /60/ });
    assert.equal(calls.length, 60);
  });

  test(site.key + ' does not request another chapter or book', async () => {
    for (const target of [site.other, site.other.replace('/10101/', '/20202/'),
      page(site, 2).replace('/10101/', '/20202/'), page(site, 2).replace(site.stem, site.stem + '0')]) {
      const { read, calls } = fixture(site, () => site.html(1, target).replace('下一页', '下一章'));
      const result = await read();
      assert.equal((result.images || result.paragraphs).length, 1);
      assert.equal(calls.length, 1);
    }
  });

  test(site.key + ' validates local filenames and absolute chapter links', async () => {
    const { read, calls } = fixture(site, (n, url) => {
      if (n === 1) return site.html(n, page(site, 2).split('/').pop());
      if (n === 2) return site.html(n, url.origin + page(site, 3));
      return site.html(n);
    });
    const result = await read();
    assert.equal((result.images || result.paragraphs).length, 3);
    assert.deepEqual(calls.map(r => new URL(r.url).pathname), [1, 2, 3].map(n => page(site, n)));
  });

  test(site.key + ' rejects looping, missing, or untrusted continuations', async () => {
    for (const next of [page(site, 1), page(site, 2), page(site, 4),
      'https://foreign.invalid' + page(site, 3), page(site, 3) + '/extra']) {
      const { read, calls } = fixture(site, n => site.html(n, n === 1 ? page(site, 2) : next));
      await assert.rejects(read(), { code: 'E_PARSE' }, next);
      assert.equal(calls.length, 2);
    }
  });

  test(site.key + ' propagates broken and denied later pages', async () => {
    const empty = fixture(site, () => '<html></html>');
    await assert.rejects(empty.read(), { code: 'E_NOT_FOUND' });
    assert.equal(empty.calls.length, 1);
    const failures = [['<html></html>', 'E_PARSE'], [{ status: 403 }, site === comic ? 'E_PERMISSION' : 'E_HTTP']];
    if (site === comic) failures.push(['会员专属', 'E_PERMISSION'], ['请先登录', 'E_LOGIN_REQUIRED'],
      ['challenge_required', 'E_HTTP'], [{ status: 429 }, 'E_RATE_LIMIT'], [site.html(1), 'E_PARSE']);
    else failures.push([site.html(2).replace('段落 2', '内容加载失败'), 'E_PARSE'],
      [site.html(2).replace('chapterid:"5001"', 'chapterid:"5002"'), 'E_PARSE']);
    for (const [response, code] of failures) {
      const { read, calls } = fixture(site, n => n === 1 ? site.html(n, page(site, 2)) : response);
      await assert.rejects(read(), { code });
      assert.equal(calls.length, 2);
    }
    const denied = fixture(site, n => {
      if (n === 1) return site.html(1, page(site, 2));
      throw Object.assign(new Error('verification'), { code: 'E_CF_REQUIRED' });
    });
    await assert.rejects(denied.read(), { code: 'E_CF_REQUIRED' });
    assert.equal(denied.calls.length, 2);
  });
}

test('Baozimh counts mirror attempts against one chapter budget', async () => {
  for (const count of [30, 31]) {
    const { read, calls } = fixture(comic, n => n % 2 ? { status: 503 } :
      comic.html(n / 2, n / 2 < count ? page(comic, n / 2 + 1) : ''));
    if (count === 30) assert.equal((await read()).images.length, count);
    else await assert.rejects(read(), { code: 'E_RATE_LIMIT' });
    assert.equal(calls.length, 60);
  }
  const exhausted = fixture(comic, n => n === 60 ? { status: 503 } : comic.html(n, page(comic, n + 1)));
  await assert.rejects(exhausted.read(), { code: 'E_RATE_LIMIT' });
  assert.equal(exhausted.calls.length, 60);
});

test('Baozimh handles numbered navigation, previous links and overlapping images', async () => {
  const { read } = fixture(comic, n => comic.html(n) + (n === 1
    ? "<a href='" + page(comic, 3) + "'>3</a><a href='" + page(comic, 2) + "'>2</a>"
    : '<a href="' + page(comic, n - 1) + '">上一页</a>' + comic.html(1, n === 2 ? page(comic, 3) : '')));
  assert.deepEqual((await read()).images, [1, 2, 3].map(n => ({ url: image(n) })));
});

test('Baozimh rejects a repeated next link even with nested labels', async () => {
  const { read, calls } = fixture(comic, n => comic.html(n, page(comic, 2))
    .replace('下一页', '<span>下一頁</span>'));
  await assert.rejects(read(), { code: 'E_PARSE' });
  assert.equal(calls.length, 2);
});

test('Bilinovel rejects malformed page data even if the response includes an illustration', async () => {
  const { read, calls } = fixture(novel, n => n === 1 ? novel.html(n, page(novel, 2)) :
    novel.html(n).replace('段落 2', '內容加載失敗<img src="https://www.bilinovel.com/fallback.png">'));
  await assert.rejects(read(), { code: 'E_PARSE' });
  assert.equal(calls.length, 2);
});

test('Bilinovel retains illustration-only pages and deduplicates illustration metadata', async () => {
  const img = '<img data-src="https://www.bilinovel.com/synthetic.png">';
  const { read } = fixture(novel, n => novel.html(n, n === 1 ? page(novel, 2) : '')
    .replace('段落 ' + n, (n === 1 ? '段落 1' : '') + img));
  const result = await read();
  assert.deepEqual(result.paragraphs, ['段落 1']);
  assert.deepEqual(result.images, [{ url: 'https://www.bilinovel.com/synthetic.png',
    headers: { Referer: 'https://www.bilinovel.com/' } }]);
});
