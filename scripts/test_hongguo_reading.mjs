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
function instance({ordinary = false, denied = false, invalid = false, jsonPages = false, encryptedPages = false, invalidImageKey = false, gzip = true, cryptStatus = 1} = {}) {
  const requests = [];
  const store = {};
  const book = (id, genre) => ({book_id: id, book_name: 'Synthetic book', genre, thumb_url: '', serial_count: '2',
    abstract: id === '102' ? undefined : '合成简介'});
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
      book_info: book(p.get('book_id'), p.get('book_id') === '101' ? '1' : ordinary ? '0' : '6'),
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
    assert.deepEqual(home.categories.map(c=>c.id), [`reading:${tab}`, `reading:${tab}:10`, ...(kind==='novel'?['reading:2']:[])]);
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
  assert.deepEqual((await p.search({kind:'novel',keyword:'test'})).items.map(x=>x.id),['novel:102','novel:103']);
});
test('novel lists and details keep the standard desc and legacy description in sync', async () => {
  const {p} = instance({ordinary:true});
  const home = await p.home({kind:'novel'});
  const category = await p.category({kind:'novel',id:'reading:11',page:1});
  const search = await p.search({kind:'novel',keyword:'合成'});
  const detail = await p.detail({kind:'novel',id:'novel:103'});
  for (const item of [home.items[0], category.items[0], search.items[1], detail]) {
    assert.equal(item.description, '合成简介');
    assert.equal(item.desc, item.description);
  }
  assert.equal(search.items[0].id, 'novel:102');
  assert.equal(search.items[0].description, '');
  assert.equal(search.items[0].desc, '');
});
test('refused or invalid chapters fail explicitly without empty success', async () => {
  for (const opts of [{denied:true},{invalid:true}]) {
    const {p} = instance(opts);
    await assert.rejects(()=>p.content({kind:'novel',bookId:'novel:102',chapterId:'201'}));
  }
});

function catalogInstance({denied = false} = {}) {
  const requests = [];
  const book = (id, genre = '1') => ({book_id: id, book_name: 'Book ' + id, genre});
  const fake = async (origin, path, pairs) => {
    const q = new Map(pairs); requests.push({path, q});
    if (denied) return {code: 1001, message: 'login required'};
    const tab = Number(q.get('tab_type'));
    const genre = tab === 9 ? '1' : tab === 2 ? '0' : '6';
    if (path.includes('bookmall/tab')) return {code: 0, data: {tab_item: [{
      tab_type: tab, has_more: false, bottom_unlimited: true, cell_data: [
        {cell_id_str: '20', cell_name: 'Ranks', book_data: [book('301', genre)],
          rank_with_category_data: {rank_algo_list: [{rank_algo: 159, rank_name: 'Recommended'}], category_list: [{category_id: 0, category_name: 'All'}]},
          cell_url: 'dragon8662://lynxview?url=' + encodeURIComponent('sslocal://lynxview?surl=' + encodeURIComponent('https://reading.snssdk.com/template.js?algo_type_ids=159%2C161&algo_type_names=Recommended%2CFemale'))},
        {cell_id_str: '21', cell_name: 'Topics', picture_data: [
          {title: 'Adventure', category_id: 779, book_List: [book('302', genre)]},
          {title: 'Decoration'},
        ], category_recommend_data: [{category_id: 777, category_name: 'Dynamic topic', genre}, {category_id: 778, category_name: 'Wrong kind', genre: '5'}]},
        {cell_id_str: '22', cell_name: 'Feed', cell_data: [{book_data: [book('303', genre), book('304', '5')]}]},
      ],
    }]}};
    if (path.includes('cell/change')) {
      const offset = Number(q.get('offset') || 0);
      const id = offset === 0 ? '401' : offset === 2 ? '401' : '402';
      return {code: 0, data: {has_more: offset < 4, next_offset: offset === 0 ? 0 : offset + 2, session_id: 'catalog-session', cell_view: {
        picture_data: [{category_id: Number(q.get('category_id') || 779), book_List: [book(id, genre), book('999', '5')]}],
      }}};
    }
    throw Error('Unexpected catalogue path ' + path);
  };
  const host = {error: (c,m) => Object.assign(Error(m), {code:c}), log: () => {}, storage: {get:()=>null,set:()=>{}}};
  const code = bundle.files['main.js'].replace('export default {', 'const plugin = {');
  const p = new Function('host','fake',code + '\nsignedAppRequest=fake;return plugin;')(host,fake);
  return {p, requests};
}

test('catalog discovers picture topics, recommendation metadata and nested-link ranks without hardcoded taxonomy', async () => {
  const {p} = catalogInstance();
  const home = await p.home({kind:'comic'});
  assert.deepEqual(home.items.map(x=>x.id), ['comic:301','comic:302','comic:303']);
  for (const name of ['Adventure','Dynamic topic','Female']) assert.ok(home.categories.some(c=>c.name===name), name);
  assert.ok(!home.categories.some(c=>c.name==='Decoration'||c.name==='Wrong kind'));
  const topic = home.categories.find(c=>c.name==='Dynamic topic');
  const r = await p.category({kind:'comic',id:topic.id,page:1});
  assert.deepEqual(r.items.map(x=>x.id),['comic:401']);
  await assert.rejects(()=>p.category({kind:'comic',id:topic.id.replace('777','12345')}));
});

test('cell pagination consumes raw rows and survives duplicate-only pages while preserving cursor and session', async () => {
  const {p, requests} = catalogInstance();
  const home = await p.home({kind:'comic'});
  const topic = home.categories.find(c=>c.name==='Adventure');
  const first = await p.category({kind:'comic',id:topic.id,page:1});
  assert.equal(first.hasMore,true);
  assert.equal(first.nextOffset,2);
  const second = await p.category({kind:'comic',id:topic.id,page:2,offset:first.nextOffset,sessionId:first.sessionId,seenIds:first.items.map(x=>x.id)});
  assert.deepEqual(second.items,[]);
  assert.equal(second.hasMore,true);
  assert.equal(second.nextOffset,4);
  const third = await p.category({kind:'comic',id:topic.id,page:3,offset:second.nextOffset,sessionId:second.sessionId,seenIds:first.items.map(x=>x.id)});
  assert.deepEqual(third.items.map(x=>x.id),['comic:402']);
  assert.equal(third.hasMore,false);
  assert.equal(requests.at(-1).q.get('session_id'),'catalog-session');
  assert.equal(requests.at(-1).q.get('category_id'),'779');
  assert.equal(requests.at(-1).q.get('filter_ids'),'401');
});

test('bottom unlimited feed paginates independently of completed tab layout and filter panel stays in reading kind', async () => {
  const {p, requests} = catalogInstance();
  const r = await p.category({kind:'comic',id:'reading:9',page:1});
  assert.equal(r.hasMore,true);
  assert.equal(requests.at(-1).q.get('cell_id'),'22');
  const panel = await p.filterPanel({kind:'comic'});
  const topic = panel.rows.flatMap(r=>r.items).find(c=>c.name==='Adventure');
  assert.ok(topic);
  const filtered = await p.category({kind:'comic',id:'__filter',filters:[topic.id],page:1});
  assert.deepEqual(filtered.items.map(x=>x.id),['comic:401']);
  assert.equal(requests.at(-1).q.get('tab_type'),'9');
  await assert.rejects(()=>p.category({kind:'novel',id:topic.id,page:1}));
});

test('novel catalog exposes both ordinary novels and classics with distinct upstream channels', async () => {
  const {p,requests} = catalogInstance();
  const home = await p.home({kind:'novel'});
  assert.ok(home.categories.some(c=>c.id==='reading:2'));
  assert.ok(home.categories.some(c=>c.id==='reading:11'));
  const ordinary = await p.category({kind:'novel',id:'reading:2',page:1});
  assert.ok(ordinary.items.every(x=>x.kind==='novel'));
  assert.equal(requests.at(-1).q.get('tab_type'),'2');
});

test('reading metadata permission errors are surfaced without transport retries', async () => {
  const {p,requests} = catalogInstance({denied:true});
  await assert.rejects(()=>p.home({kind:'comic'}));
  assert.equal(requests.length,1);
});

test('ordinary novel directory and content accept genre zero', async () => {
  const {p} = instance({ordinary:true});
  const detail = await p.detail({kind:'novel',id:'novel:103'});
  assert.equal(detail.id,'novel:103');
  assert.equal(detail.chapters.length,2);
  const content = await p.content({kind:'novel',bookId:'novel:103',chapterId:'201'});
  assert.deepEqual(content.paragraphs,['First & line','Second 中 line']);
});

test('metadata fallback is bounded and never retries HTTP or permission errors', async () => {
  const code = bundle.files['main.js'].replace('export default {', 'const plugin = {');
  for (const failure of ['E_HTTP','E_PARSE','E_NETWORK','malformed']) {
    let requests = 0;
    const host = {error:(code,message)=>Object.assign(Error(message),{code}),http:{request:async()=>{
      requests++;
      return {status:200,body:JSON.stringify({code:0,data:{ok:true}})};
    }}};
    const signed = async()=>{
      if(failure==='malformed') return {code:0,data:{}};
      throw host.error(failure,'synthetic failure');
    };
    const request = new Function('host','signed',code+'\nsignedAppRequest=signed;ensureDevice=async()=>({});listQueryStr=()=>"";return readingMetadata;')(host,signed);
    if(failure==='E_HTTP'){
      await assert.rejects(()=>request('/reading/test',[],r=>r.data.ok));
      assert.equal(requests,0);
    }else{
      const response=await request('/reading/test',[],r=>r.data.ok);
      assert.equal(response.data.ok,true);
      assert.equal(requests,1);
    }
  }
});
