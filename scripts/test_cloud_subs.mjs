// Exercise the packaged page/cache/lookup code without using any account or network.
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {test} from 'node:test';
import vm from 'node:vm';

const load = name => JSON.parse(readFileSync(new URL('../plugins/' + name, import.meta.url)));
for (const row of load('subscription.json').plugins.filter(p=>p.type==='cloud')) {
  test(row.id + ' Subs is one level, scoped, paged and optional', async () => {
    const script = load(row.manifest).files['main.js'];
    assert.match(script, /parentId\s*:/);
    const data = new Map();
    const host = {
      storage:{get:k=>structuredClone(data.get(k)),set:(k,v)=>data.set(k,structuredClone(v)),remove:k=>data.delete(k)},
      error:(code,msg)=>Object.assign(new Error(msg),{code}),
    };
    const ctx = vm.createContext({host},{codeGeneration:{strings:false,wasm:false}});
    vm.runInContext(script.replace('export default','globalThis.api ='),ctx,{timeout:1000});
    const {readCloudFolder,subtitlesFor} = ctx;
    const video='film.mp4';
    const folder=(scope,arg,pages,name)=>readCloudFolder(arg,scope,async page=>({
      total:null,rows:pages[page-1].map(([id,name,kind])=>({id,name,kind})),marker:page<pages.length?String(page+1):'',more:page<pages.length,
    }),({id,name,kind='subtitle'})=>({entry:{id,name,kind,remoteId:id},item:{id},sub:{id,name}}),name);
    const parent = [[['file:v',video,'file']],[['dir:child','SuBs','dir']]];
    const arg = {id:'dir:root',scanVersion:1};
    const key='account1:root';
    const {scan}=await folder(key,arg,parent);
    await folder(key,{...arg,cursor:scan.nextCursor},parent);
    const childPages = [[['file:a','film.en.srt'],['file:b','other.srt']],
      [['file:c','film.zh.srt'],['dir:deep','Subs','dir']]];
    let opened = 0;
    const child = async options => {
      opened++;
      assert.equal(options.id,'dir:child');
      return folder('account1:child',options,childPages,video);
    };
    const missing = () => {throw Error('unexpected parent')};
    const hit = await subtitlesFor(key,video,missing,child);
    assert.deepEqual(Array.from(hit,s=>s.name),['film.zh.srt','film.en.srt']);
    assert.equal(opened,1);
    assert.equal((await subtitlesFor('account2:root',video,missing,child)).length,0);
    assert.equal(opened,1);
    const duplicate = async options => folder('account1:child',options,[[['file:a','film.en.srt']]],video);
    const lookup = () => folder('fresh',argWithoutCursor,[[['file:a','film.en.srt'],...parent[1]]],video);
    const argWithoutCursor = {id:arg.id};
    assert.equal((await subtitlesFor('fresh',video,lookup,duplicate)).length,1);
    assert.equal((await subtitlesFor('fresh',video,lookup,missing)).length,1);
    const runaway = options=>folder('large',options,Array.from({length:17},(_,i)=>[['x'+i,'film.zh.srt']]),video);
    assert.equal((await subtitlesFor(key,video,missing,runaway)).length,0);
  });
}
