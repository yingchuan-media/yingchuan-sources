import assert from 'node:assert/strict';
import fs from 'node:fs';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import {test} from 'node:test';

const bundle = JSON.parse(fs.readFileSync(new URL('../plugins/shortdrama-hongguo.ycplugin', import.meta.url), 'utf8'));
const registerKey = 'ac25c67ddd8f38c1b37a2348828e222e';
const contentKey = '1234567890abcdef1234567890abcdef';
function encrypted(plain, key) {
  const iv = Buffer.alloc(16, 9);
  const cipher = crypto.createCipheriv('aes-128-cbc', Buffer.from(key, 'hex'), iv);
  return Buffer.concat([iv, cipher.update(plain), cipher.final()]).toString('base64');
}
function instance({denied = false, invalid = false, jsonPages = false, encryptedPages = false, invalidImageKey = false, gzip = true, cryptStatus = 1} = {}) {
  const requests = [];
  const store = {};
  const book = (id, genre) => ({book_id: id, book_name: 'Synthetic book', genre, thumb_url: '', serial_count: '2'});
  const fake = async (origin, path, pairs, body) => {
    requests.push({path, pairs, body});
    const p = new Map(pairs);
    if (path.includes('bookmall/tab')) {
      const type = Number(p.get('tab_type'));
      return {code: 0, data: {tab_item: [{tab_type: type, has_more: false, cell_data: [
        {cell_id_str: '10', cell_name: 'Books', book_data: [book('101', type === 9 ? '1' : '6'), book('101', '1')]},
        {cell_id_str: '11', cell_name: 'Decorative', picture_data: [{title: 'Ignore'}]},
      ]}]}};
    }
    if (path.includes('directory/all_items')) return {code: 0, data: {
      book_info: book(p.get('book_id'), p.get('book_id') === '101' ? '1' : '6'),
      item_data_list: [{item_id: '201', title: 'One'}, {item_id: '202', title: 'Two'}],
    }};
    if (path.includes('registerkey')) return {code: 0, data: {key: encrypted(Buffer.from(contentKey, 'hex'), registerKey), keyver: 1}};
    if (path.includes('reader/full')) {
      if (denied) return {code: 1001, message: 'login required'};
      const markup = p.get('book_id') === '101'
        ? jsonPages ? JSON.stringify({encrypt:encryptedPages,encrypt_key:invalidImageKey?'bad':'ab'.repeat(32),picInfos:[{picUrl:'https://a.fqnovelpic.com/one.jpg?x=1&y=2'},{picUrl:'https://a.fqnovelpic.com/two.jpg'},{picUrl:'javascript:alert(1)'}]})
          : '<p><img src="https://a.fqnovelpic.com/one.jpg?x=1&amp;y=2"><img src="https://a.fqnovelpic.com/two.jpg"><img src="javascript:alert(1)"></p>'
        : '<p>First &amp; line</p><p>Second &#x4e2d; line</p>';
      return {code: 0, data: {content: invalid ? 'Invalid' : encrypted(gzip ? zlib.gzipSync(markup) : Buffer.from(markup), contentKey), crypt_status: cryptStatus, compress_status: 1, key_version: 1}};
    }
    if (path.includes('search/tab')) return {code: 0, search_tabs: [{tab_type: 1, data: [
      {book_data: [book('101', '1'), book('102', '6'), book('103', '0')]},
    ], has_more: false}]};
    throw Error('Unexpected path ' + path);
  };
  const host = {
    error: (code, message) => Object.assign(Error(message), {code}), log: () => {},
    storage: {get: k => store[k], set: (k,v) => {store[k]=v;}},
    crypto: {
      randomHex: n => crypto.randomBytes(n).toString('hex'),
      aes: o => {
        const key = Buffer.from(o.key, o.keyEncoding || 'hex');
        const iv = Buffer.from(o.iv, o.ivEncoding || 'hex');
        const c = (o.op === 'encrypt' ? crypto.createCipheriv : crypto.createDecipheriv)(`aes-${key.length*8}-cbc`, key, iv);
        return Buffer.concat([c.update(Buffer.from(o.data, o.in || 'hex')), c.final()]).toString(o.out || 'hex');
      },
    },
    codec: {convert: (s, f, t) => Buffer.from(s, f).toString(t), gunzip: s => zlib.gunzipSync(Buffer.from(s,'base64')).toString('utf8')},
  };
  const code = bundle.files['main.js'].replace('export default {', 'const plugin = {');
  const p = new Function('host', 'fake', code + '\nsignedAppRequest=fake; ensureDevice=async()=>({device_id:"1234567890123456789"});return plugin;')(host, fake);
  return {p, requests};
}

test('reading home and section catalogs stay scoped and deduplicate', async () => {
  const {p} = instance();
  for (const [kind, tab] of [['comic', 9], ['novel', 11]]) {
    const home = await p.home({kind});
    assert.equal(home.items.length, 1);
    assert.equal(home.items[0].kind, kind);
    assert.deepEqual(home.categories.map(c=>c.id), [`reading:${tab}`, `reading:${tab}:10`]);
    await assert.rejects(()=>p.category({kind, id:`reading:${tab===9?11:9}`, page:1}));
    await assert.rejects(()=>p.category({kind, id:`reading:${tab}:99`, page:1}));
  }
});
test('comic detail and pages keep exact identifiers and image order', async () => {
  const {p,requests} = instance();
  const d = await p.detail({id:'comic:101'});
  assert.equal(d.chapters.length, 2);
  const pages = await p.pages({mangaId:d.id, chapterId:'202'});
  assert.deepEqual(pages.images, ['https://a.fqnovelpic.com/one.jpg?x=1&y=2','https://a.fqnovelpic.com/two.jpg']);
  assert.equal(requests.filter(r=>r.path.includes('registerkey')).length, 1);
  await p.pages({mangaId:d.id, chapterId:'201'});
  assert.equal(requests.filter(r=>r.path.includes('registerkey')).length, 1);
  await assert.rejects(()=>p.pages({mangaId:d.id,chapterId:'999'}));
});
test('classics expose chapters and decoded text through the novel contract', async () => {
  const {p} = instance();
  const d = await p.detail({kind:'novel',id:'novel:102'});
  assert.equal(d.id,'novel:102');
  assert.equal((await p.chapters({kind:'novel',id:d.id})).chapters.length,2);
  const c = await p.content({kind:'novel',bookId:d.id,chapterId:'202'});
  assert.deepEqual(c.paragraphs,['First & line','Second 中 line']);
});
test('real reader flags accept crypt_status zero and falsely marked gzip JSON pages', async () => {
  const {p} = instance({jsonPages:true,gzip:false,cryptStatus:0});
  const pages = await p.pages({mangaId:'comic:101',chapterId:'202'});
  assert.deepEqual(pages.images,['https://a.fqnovelpic.com/one.jpg?x=1&y=2','https://a.fqnovelpic.com/two.jpg']);
  const content = await p.content({kind:'novel',bookId:'novel:102',chapterId:'202'});
  assert.deepEqual(content.paragraphs,['First & line','Second 中 line']);
});

test('encrypted comic pages retain per-chapter AES-GCM metadata and nonce prefix', async () => {
  const {p} = instance({jsonPages:true,encryptedPages:true});
  const pages = await p.pages({mangaId:'comic:101',chapterId:'202'});
  assert.deepEqual(pages.images, [
    {url:'https://a.fqnovelpic.com/one.jpg?x=1&y=2',transform:{type:'aes',mode:'gcm',key:'ab'.repeat(32),keyEncoding:'hex',ivPrefixBytes:12}},
    {url:'https://a.fqnovelpic.com/two.jpg',transform:{type:'aes',mode:'gcm',key:'ab'.repeat(32),keyEncoding:'hex',ivPrefixBytes:12}},
  ]);
});

test('encrypted comic pages reject missing or malformed keys', async () => {
  const {p} = instance({jsonPages:true,encryptedPages:true,invalidImageKey:true});
  await assert.rejects(()=>p.pages({mangaId:'comic:101',chapterId:'202'}));
});
test('search filters real upstream book genres instead of returning videos', async () => {
  const {p} = instance();
  assert.deepEqual((await p.search({kind:'comic',keyword:'test'})).items.map(x=>x.id),['comic:101']);
  assert.deepEqual((await p.search({kind:'novel',keyword:'test'})).items.map(x=>x.id),['novel:102']);
});
test('refused or invalid chapters fail explicitly without empty success', async () => {
  for (const opts of [{denied:true},{invalid:true}]) {
    const {p} = instance(opts);
    await assert.rejects(()=>p.content({kind:'novel',bookId:'novel:102',chapterId:'201'}));
  }
});
