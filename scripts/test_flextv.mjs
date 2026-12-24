import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
const path = new URL('../plugins/shortdrama-flextv.ycplugin',import.meta.url);
const {manifest,files}=JSON.parse(readFileSync(path));
const js=files[manifest.entry];
const id='样本-ABC123', origin='https://www.flextv.cc/tc';
const asset='https://resources-sgp-auth.flextv.cc/sample.m3u8';
const entry=n=>origin+'/episodes/episode-'+n+'-'+encodeURIComponent(id);
function fixture(opt={}){
 const mock=[];
 function store(x){mock.push(x);return mock.length-1}
 function obj(o){return Object.fromEntries(Object.entries(o).map(([k,v])=>[k,store(v)]))}
 const series_id='ABC123', series_name='公开样本', cover='https://file-cdn.flextv.cc/cover.jpg';
 const episodes=[1,2,3,4,5].map(n=>store(obj({series_id,series_no:n,duration:20,
    unit_price:n===3?8:0,is_charge:n===4?1:0,...(n===2 ? opt.ep:{}),...(n===5?{series_id:'foreign'}:{})})));
 const detail=store(obj({series_id,series_name,cover,...opt.detail})),list=store(episodes);
 const play_info=store(obj({duration:20,is_trial:0,video_url:asset,...opt.play}));
 store({detail,list,play_info});
 const data='<script id="__NUXT_DATA__">'+JSON.stringify(mock)+'</script>';
 const calls=[];
 const api=new Function('host',js.replace('export default','return'))({
  error:(code,message)=>Object.assign(new Error(message),{code}),
  http:{get:async url=>{
    calls.push(url);
    assert.ok(url===origin || [1,2,3,4,5].some(n=>url===entry(n)));
    const anchor='<a href="/tc/episodes/episode-1-'+id+'">公开样本</a>';
    return {status:200,body:url===origin ? anchor+anchor+data : '<link rel="canonical" href="'+(opt.canonical||url)+'">'+data};
  }}
 });
 return {api,calls};
}
test('limited permissions and correct digest',()=>{
 assert.deepEqual(manifest.permissions.http,['www.flextv.cc']);
 assert.equal(manifest.integrity.files[manifest.entry],'sha256-'+createHash('sha256').update(js).digest('base64'));
});
test('deduplicate cards and search the current catalog',async()=>{
 const {api}=fixture();
 const h=await api.home();
 assert.equal(h.items.length,1);assert.equal(h.items[0].id,id);
 assert.equal((await api.search({keyword:'样本'})).items.length,1);
 assert.equal((await api.search({keyword:'无结果'})).items.length,0);
});
test('only free entries on this show and resolve selected episode',async()=>{
 const {api,calls}=fixture();
 assert.deepEqual((await api.detail({id})).lines[0].episodes.map(x=>x.id),['1','2']);
 const s=(await api.play({id,episodeId:'2'})).streams[0];
 assert.equal(s.url,asset);assert.equal(s.format,'hls');assert.equal(calls.at(-1),entry(2));
});
test('reject wrong show, wrong episode, changed prices, trials and untrusted hosts',async()=>{
 for(const opts of [{canonical:entry(1)},{detail:{series_id:'other'}},{ep:{is_charge:1}},{ep:{unit_price:10}},
    {ep:{unit_price:null}},{play:{is_trial:1}},{play:{duration:5}},
    {play:{video_url:asset.replace('.cc/','.cc.bad/') }},{play:{video_url:asset.replace('https:','http:')}}]){
    const {api}=fixture(opts);
    await assert.rejects(api.play({id,episodeId:'2'}));
 }
});
test('malformed input rejected before the HTTP call',async()=>{
 const {api,calls}=fixture();
 for(const bad of ['../a-XYZ','/站点-88','a%2F-01','a#-x'])await assert.rejects(api.detail({id:bad}));
 for(const episodeId of ['0','-1','1/2','1?','b','01'])await assert.rejects(api.play({id,episodeId}));
 assert.equal(calls.length,0);
});
