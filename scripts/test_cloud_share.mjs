// Synthetic transport only. Evaluate the same entry and checksum shipped to users.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

function fixture(provider, reply) {
  const {manifest, files} = JSON.parse(readFileSync(
    new URL('../plugins/cloud-' + provider + '.ycplugin', import.meta.url)));
  const script = files[manifest.entry];
  assert.ok(manifest.capabilities.includes('cloudShare'));
  assert.equal(manifest.integrity.files[manifest.entry],
    'sha256-' + createHash('sha256').update(script).digest('base64'));
  const calls = [], storage = new Map();
  const host = {
    error: (code, message) => Object.assign(new Error(message), {code}),
    crypto: {sha256: s => createHash('sha256').update(s).digest('hex')},
    storage: {get:k=>storage.get(k), set:(k,v)=>storage.set(k,v), remove:k=>storage.delete(k)},
    http: {request: async r => {
      assert.equal(r.method, 'GET');
      assert.equal(r.redirect, 'manual');
      assert.equal(r.omitCookies, true);
      assert.equal(r.oauth, provider !== 'pcloud');
      const url = new URL(r.url);
      assert.ok(manifest.permissions.http.includes(url.hostname));
      calls.push(url);
      const out = reply(url);
      return {status:out.status ?? 200, body:JSON.stringify(out), headers:{}};
    }},
  };
  const ctx = vm.createContext({host}, {codeGeneration:{strings:false, wasm:false}});
  vm.runInContext(script.replace('export default', 'globalThis.client ='), ctx, {timeout:1000});
  return {client:ctx.client, calls, storage,
    browse:(filters,page=1)=>ctx.client.category({id:'yc:share',filters,page})};
}

const ticket = 'a'.repeat(32);
const code = 'demo_public_991';
const publicArgs = {ticket,resource:code};

test('pCloud nested folders paginate without persisting codes or prefetching links', async () => {
  const rows = Array.from({length:101}, (_,i)=>({
    isfolder:false,fileid:101+i,name:'片段'+i+'.mp4',
  }));
  const {client,browse,storage,calls} = fixture('pcloud',u=>{
    assert.equal(u.searchParams.get('code'),code);
    if (u.pathname === '/showpublink') return {result:0,metadata:{isfolder:true,folderid:1,contents:[
      {isfolder:false,fileid:12,name:'notes.txt'},
      {isfolder:true,folderid:2,name:'课堂',contents:rows},
    ]}};
    assert.equal(u.pathname, '/getpublinkdownload');
    assert.equal(u.searchParams.get('fileid'), '201');
    return {result:0,hosts:['edge.pcloud.com'],path:'/sample.mp4'};
  });
  const root = await browse(publicArgs);
  assert.equal(root.items.length,1);
  const child = {...publicArgs,folder:root.items[0].id};
  const page = await browse(child);
  assert.equal(page.items.length,100);
  assert.equal(page.hasMore,true);
  const last = await browse(child,2);
  assert.equal(last.items.length,1);
  assert.equal(last.hasMore,false);
  const id = last.items[0].id;
  const detail = await client.detail({id});
  assert.equal(detail.lines[0].episodes[0].name,'片段100.mp4');
  assert.equal(JSON.stringify([detail, [...storage], root, last]).includes(code),false);
  assert.equal(calls.length,3);
  await assert.rejects(client.play({episodeId:id}),{code:'E_PARSE'});
  assert.equal(calls.length,3);
  const play = await client.play({episodeId:id,shareResource:code});
  assert.equal(play.streams[0].url,'https://edge.pcloud.com/sample.mp4');
  await assert.rejects(browse({...child,folder:'dir:public:404'}), {code:'E_PARSE'});
});

test('pCloud single-file links stay anonymous and reject foreign download hosts', async () => {
  const {client,browse,calls} = fixture('pcloud',u=>{
    if (u.pathname === '/showpublink') return {result:0,metadata:{isfolder:false,fileid:1,name:'海岸.webm'}};
    assert.ok(!u.searchParams.has('fileid'));
    return {result:0,hosts:['pcloud.com.invalid'],path:'/x.webm'};
  });
  await assert.rejects(browse({...publicArgs,resource:'bad&extra=1'}),{code:'E_PARSE'});
  assert.equal(calls.length,0);
  const {items} = await browse(publicArgs);
  await assert.rejects(client.play({episodeId:items[0].id,shareResource:code}),{code:'E_PERMISSION'});
});

test('Google file links keep downloads in the native OAuth proxy', async () => {
  const {client,browse,calls} = fixture('googledrive',u=>{
    if (u.pathname.endsWith('/about')) return {user:{permissionId:'myself'}};
    assert.equal(u.pathname,'/drive/v3/files/movie_abc');
    assert.equal(u.searchParams.has('alt'),false);
    return {id:'movie_abc',name:'时间.mp4',mimeType:'video/mp4',capabilities:{canDownload:true}};
  });
  await assert.rejects(browse({resource:'../file'}));
  assert.equal(calls.length,0);
  const {items} = await browse({resource:'movie_abc'});
  const detail = await client.detail({id:items[0].id});
  const value = await client.play({episodeId:detail.lines[0].episodes[0].id});
  assert.match(value.streams[0].url,/\/files\/movie_abc\?alt=media&supportsAllDrives=true$/);
  assert.equal(calls.length,2);
});

test('Google folder links allow scoped traversal and respect blocked downloads', async () => {
  const {browse} = fixture('googledrive',u=>{
    if (u.pathname.endsWith('/about')) return {user:{permissionId:'a'}};
    if (u.pathname.endsWith('/files/folder')) return {id:'folder',name:'资料',mimeType:'application/vnd.google-apps.folder'};
    if (u.pathname.endsWith('/files/locked')) return {id:'locked',mimeType:'video/mp4',capabilities:{canDownload:false}};
    const root=u.searchParams.get('q').includes("'folder'");
    return {files:root?[{id:'child',name:'附录',mimeType:'application/vnd.google-apps.folder'}]:
      [{id:'inner',name:'示范.mkv',mimeType:'video/x-matroska'}]};
  });
  const root=await browse({resource:'folder'});
  assert.equal(root.items[0].id,'dir:child');
  const child=await browse({resource:'folder',folder:root.items[0].id});
  assert.equal(child.items[0].title,'示范.mkv');
  await assert.rejects(browse({resource:'locked'}),{code:'E_PERMISSION'});
});

test('OneDrive uses a matching drive ID and never redeems the share', async () => {
  const drive='abcdef1234567890', resource=drive+'!876';
  const {client,browse,calls} = fixture('onedrive',u=>{
    if (u.pathname.endsWith('/me/drive')) return {id:'personal'};
    assert.equal(u.pathname,'/v1.0/drives/'+drive+'/items/'+resource);
    return {id:resource,name:'电影.mp4',file:{},parentReference:{driveId:drive},
      '@microsoft.graph.downloadUrl':'https://files.1drv.com/test.mp4'};
  });
  await assert.rejects(browse({resource,drive:'aa11bb22'}));
  assert.equal(calls.length,0);
  const {items}=await browse({drive,resource});
  const result=await client.play({episodeId:items[0].id});
  assert.equal(result.streams[0].url,'https://files.1drv.com/test.mp4');
  assert.equal(calls.length,3);
});

test('OneDrive does not turn denial of a shared item into an account logout', async () => {
  const {browse}=fixture('onedrive',()=>({status:403}));
  await assert.rejects(browse({resource:'12345678!1',drive:'12345678'}),{code:'E_PERMISSION'});
});
