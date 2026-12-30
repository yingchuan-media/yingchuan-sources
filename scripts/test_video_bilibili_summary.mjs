import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const id='BV1ab3cd4EFG';
const other='BV2ab3cd4EFG';
const pic='//i0.hdslb.com/mock/sample.jpg';
function fixture(reply) {
  const {files,manifest}=JSON.parse(readFileSync(new URL('../plugins/video-bilibili.ycplugin',import.meta.url)));
  assert.ok(manifest.capabilities.includes('videoSummary'));
  const calls=[];
  const storage=new Map([['bili_anon_v1',{key:'_'.repeat(32),exp:Date.now()+60000}]]);
  const host={
    storage:{get:key=>storage.get(key), set:(key,v)=>storage.set(key,v), remove:key=>storage.delete(key)},
    crypto:{md5:()=> 'fixture'},
    error:(code,message)=>Object.assign(new Error(message),{code}),
    http:{get:async(url,options)=>{
      const u=new URL(url);
      calls.push({u,options});
      assert.equal(u.hostname,'api.bilibili.com');
      const data=u.pathname==='/x/web-interface/view' ?
        {title:'城市',desc:'原简介',pic,aid:101,owner:{name:'示例'},pages:[{cid:1,part:'上'},{cid:2,part:'下'}]} :
        reply(u);
      if (data instanceof Error) throw data;
      return {status:200,body:JSON.stringify({code:0,data})};
    }},
  };
  const ctx=vm.createContext({host},{codeGeneration:{strings:false,wasm:false}});
  vm.runInContext(files[manifest.entry].replace('export default','globalThis.plugin ='),ctx,{timeout:1000});
  return {client:ctx.plugin,calls,storage};
}

test('detail preserves both parts, rejects self, ads, malformed and duplicate recommendations',async()=>{
  const item={bvid:other,title:'远景',pic,owner:{name:'示例'}};
  const {client,calls}=fixture(u=>{
    assert.equal(u.pathname,'/x/web-interface/archive/related');
    assert.equal(u.searchParams.get('bvid'),id);
    return [{...item,bvid:id},{...item,bvid:'bad'},{...item,bvid:'BV3ab3cd4EFG',is_ad:1},item,item];
  });
  const detail=await client.detail({id});
  assert.equal(detail.lines[0].episodes.length,2);
  assert.equal(detail.recommendations.length,1);
  assert.equal(detail.recommendations[0].id,other);
  assert.equal(detail.recommendations[0].cover,'https:'+pic);
  assert.equal(detail.desc,'原简介');
  assert.equal(calls.length,2);
  assert.ok(calls[1].options.timeout<=2500);
});

test('missing suggestions do not prevent playing a video',async()=>{
  const {client}=fixture(()=>new Error('offline'));
  const detail=await client.detail({id});
  assert.equal(detail.recommendations.length,0);
  assert.equal(detail.lines[0].episodes[1].id,id+':2');
});

test('summary is requested only for the selected part, with safe chapter order and no persisted text',async()=>{
  const {client,calls,storage}=fixture(u=>{
    assert.equal(u.pathname,'/x/web-interface/view/conclusion/get');
    assert.equal(u.searchParams.get('bvid'),id);
    assert.equal(u.searchParams.get('cid'),'2');
    return {code:0,model_result:{
      summary:'<p>湖畔的四季</p>',outline:[
        {title:'春',timestamp:0},{title:'夏',timestamp:60},
        {title:'重复',timestamp:60},{title:'回退',timestamp:3},{title:'无效',timestamp:'100'},
      ],
    }};
  });
  await assert.rejects(client.videoSummary({id,episodeId:other+':2'}));
  assert.equal(calls.length,0);
  const result=await client.videoSummary({id,episodeId:id+':2'});
  assert.equal(result.status,'ready');
  assert.equal(result.summary,'湖畔的四季');
  assert.deepEqual(Array.from(result.chapters,c=>c.second),[0,60]);
  assert.equal(JSON.stringify([...storage]).includes('湖畔'),false);
  assert.equal(calls.length,1);
});

test('pending and unavailable summaries never poll or synthesize content',async()=>{
  for(const [value,status] of [[{code:1,stid:'0'},'pending'],[{code:-1},'unavailable'],[{},'unavailable']]){
    const {client,calls}=fixture(()=>value);
    const result=await client.videoSummary({id,episodeId:id+':1'});
    assert.equal(result.status,status);
    assert.equal(result.summary,undefined);
    assert.equal(calls.length,1);
  }
});
