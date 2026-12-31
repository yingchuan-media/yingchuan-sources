import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

function load(name, host, capabilities) {
  const pack = JSON.parse(readFileSync(new URL('../plugins/video-' + name + '.ycplugin',import.meta.url)));
  for (const cap of capabilities) assert.ok(pack.manifest.capabilities.includes(cap));
  host.error = (code,message) => Object.assign(new Error(message),{code});
  const context = vm.createContext({host}, {codeGeneration:{strings:false,wasm:false}});
  vm.runInContext(pack.files[pack.manifest.entry].replace('export default','globalThis.loadedPlugin ='),context,{timeout:1000});
  return context.loadedPlugin;
}

const id = 'BV1ab3cd4EFG';
const choice = {id, episodeId:id + ':2', accountId:'123', confirmed:true};
function bili({owner = '123', change = false, failure = null, page = 2} = {}) {
  const calls = [];
  const storage = new Map([['bili_anon_v1',{key:'_'.repeat(32),exp:Date.now()+60000}]]);
  const api = load('bilibili',{
    storage:{get:key=>storage.get(key), set:(k,v)=>storage.set(k,v)},
    cookie:{get:(_,key) => key === 'DedeUserID' ? owner : key === 'bili_jct' ? 'test' : ''},
    http:{
      async get(url) {
        const u = new URL(url);
        assert.equal(u.pathname, '/x/web-interface/view');
        assert.equal(u.searchParams.get('bvid'),id);
        if (change) owner = '456';
        return {status:200,body:JSON.stringify({code:0,data:{bvid:id,aid:91,pages:[{cid:page,duration:42}]}})};
      },
      async post(url, form, options) {
        calls.push({url,form,options});
        if (failure instanceof Error) throw failure;
        return {status:200,body:JSON.stringify(failure || {code:0,data:{}})};
      },
    },
  }, ['videoAction','videoMessages']);
  return {api,calls};
}

const cases = [
  ['like','/x/web-interface/archive/like',{},{aid:'91',like:1}],
  ['unlike','/x/web-interface/archive/like',{},{aid:'91',like:2}],
  ['coin','/x/web-interface/coin/add',{coins:1},{aid:'91',multiply:1,select_like:0}],
  ['triple','/x/web-interface/archive/like/triple',{},{aid:'91'}],
  ['comment','/x/v2/reply/add',{message:'  你好  '},{type:1,oid:'91',message:'你好'}],
  ['danmaku','/x/v2/dm/post',{message:'你好',second:15},{type:1,oid:'2',pid:'91',progress:15000,msg:'你好'}],
];
for (const [action,path,params,fields] of cases) {
  test('bilibili confirmed ' + action + ' has the right target and sends once', async () => {
    const {api,calls} = bili();
    const result = await api.videoAction({...choice,action,...params});
    assert.equal(result.ok,true);
    assert.equal(calls.length,1);
    const [{url,form,options}] = calls;
    assert.equal(url,'https://api.bilibili.com' + path);
    assert.equal(options.redirect,'manual');
    for (const [k,v] of Object.entries(fields)) assert.equal(form[k],v);
    assert.equal(form.accountId,undefined);
    assert.equal(form.confirmed,undefined);
    assert.equal(form.csrf,'test');
  });
}

test('bilibili rejects stale owner, missing confirmation, invalid part or cost, and invalid text', async () => {
  for (const opts of [{owner:''},{owner:'456'},{change:true},{page:8}]) {
    const {api,calls} = bili(opts);
    assert.equal((await api.videoAction({...choice,action:'like'})).ok,false);
    assert.equal(calls.length,0);
  }
  const {api,calls} = bili();
  for (const spec of [
    {action:'coin',coins:3},{action:'coin',coins:'2'},{action:'coin',coins:1,confirmed:false},
    {action:'comment',message:' '},{action:'comment',message:'文'.repeat(1001)},
    {action:'danmaku',message:'好',second:42},{action:'danmaku',message:'a'.repeat(100),second:1},
    {action:'danmaku',message:'好',second:-3},{action:'danmaku',message:'好',second:1.1},
    {action:'like',episodeId:'BV2ab3cd4EFG:2'}, {action:'unknown'},
  ]) assert.equal((await api.videoAction({...choice,...spec})).ok,false);
  assert.equal(calls.length,0);
  assert.equal(api.videoMessages().url,'https://message.bilibili.com/');
});

test('bilibili never replays ambiguous results or reports a partial triple as a success', async () => {
  for (const failure of [new Error('mock-private-error'),{code:-412,message:'mock-private-error'},{code:0,data:{like:true,coin:false,fav:true}}]) {
    const {api,calls} = bili({failure});
    const result = await api.videoAction({...choice,action:'triple'});
    assert.equal(result.ok,false);
    assert.equal(calls.length,1);
    assert.doesNotMatch(result.message,/mock-private/);
  }
});

function cinema(data, html = '') {
  const requests = [];
  const api = load('cinema',{
    storage:{get:()=>null,set(){}},settings:{},
    http:{
      async request(options) {
        requests.push(options.url);
        return {status:200,body:JSON.stringify(data)};
      },
      async get(url) {
        requests.push(url);
        return {status:200,body:html};
      },
    },
  },['videoTrailer']);
  return {api,requests};
}

test('cinema links to canonical public trailer pages only', async () => {
  for (const data of [{id:'123',trailer:{id:81}},{trailers:[{url:'https://movie.douban.com/trailer/81/?test=1'}]}]) {
    const {api,requests} = cinema(data);
    const result = await api.videoTrailer({id:'db:tv:123'});
    assert.equal(result.url,'https://movie.douban.com/trailer/81/');
    assert.equal(requests.length,1);
    assert.match(requests[0],/\/tv\/123$/);
  }
  const {api,requests} = cinema({},'<a href="/trailer/99/">预告片</a>');
  assert.equal((await api.videoTrailer({id:'db:movie:123'})).url,'https://movie.douban.com/trailer/99/');
  assert.equal(requests.at(-1),'https://movie.douban.com/subject/123/');
});

test('cinema rejects a different subject, non-Douban links and invalid selections', async () => {
  const {api,requests} = cinema({trailer:{id:'../81',url:'https://other.example/trailer/81/'}},'<a href="https://other.example/trailer/81/">');
  for (const id of ['bgm:33','db:movie:../81','db:movie:0','']) assert.equal((await api.videoTrailer({id})).url,undefined);
  assert.equal(requests.length,0);
  assert.equal((await api.videoTrailer({id:'123'})).url,undefined);
  assert.equal((await cinema({id:'999',trailer:{id:'123'}}).api.videoTrailer({id:'123'})).url,undefined);
});
