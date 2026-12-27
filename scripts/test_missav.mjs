import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';

const {manifest, files} = JSON.parse(
  readFileSync(new URL('../plugins/video-missav.ycplugin', import.meta.url), 'utf8'),
);

function load(page) {
  const host = {
    http: {request: async ({url}) => {
      const target = new URL(url);
      assert.ok(manifest.permissions.http.includes(target.hostname));
      return {status: 200, url, body: page(target) + ' '.repeat(2100)};
    }},
    url: {resolve: (base, path) => new URL(path, base).href},
    storage: new Map(),
    error: (code, message) => Object.assign(new Error(message), {code}),
  };
  return new Function('host', files[manifest.entry].replace('export default', 'return'))(host);
}

for (const prefix of ['', 'missav_media-', 'missav_mrst_one-']) {
  test(`MissAV parses ${prefix || 'legacy '}cards across home, category, search and detail`, async () => {
    const cdn = 'https://d-surrit.mrstcdn.store/example-1/';
    const card = `<div class="${prefix}thumbnail ${prefix}group">
      <a href="https://missav.media/cn/example-1">
        <video data-src="https://example.invalid/preview.mp4"></video>
        <img data-src="${cdn}cover-t.jpg" src="data:," alt="Fallback">
        <span class="${prefix}bottom-1 ${prefix}right-1">10:02</span>
      </a>
      <div class="${prefix}my-2"><a href="/cn/example-1">Example</a></div>
    </div>`;
    const plugin = load(url => url.pathname === '/cn/example-1'
      ? `<meta property="og:image" content="${cdn}cover-n.jpg">`
      : card + card);
    for (const result of [
      await plugin.home(),
      await plugin.category({id: 'weekly-hot', page: 2}),
      await plugin.search({keyword: 'example', page: 1}),
    ]) {
      assert.deepEqual(result.items, [
        {id: 'example-1', title: 'Example', cover: cdn + 'cover-t.jpg', remarks: '10:02'},
      ]);
    }
    assert.equal((await plugin.detail({id: 'example-1'})).cover, cdn + 'cover-n.jpg');
  });
}
