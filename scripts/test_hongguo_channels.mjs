import assert from 'node:assert/strict';
import fs from 'node:fs';
import {test} from 'node:test';

const bundle=JSON.parse(fs.readFileSync(new URL('../plugins/shortdrama-hongguo.ycplugin',import.meta.url),'utf8'));
function instance() {
  const requests=[];
  const row=(id,title,vertical=true,disabled=false)=>({series_id:id,title,vertical,disable_play:disabled,content_type:vertical?1:5,cover:'',episode_cnt:1});
  const video=row('7100000000000000001','测试电影',false);
  const drama=row('7100000000000000002','测试视听');
  const fixtures={
    14:{tab_type:14,title:'电影',has_more:false,cell_data:[
      {cell_id_str:'7100000000000000100',cell_name:'精选影视',video_data:[video]},
      {cell_id_str:'7100000000000000101',cell_name:'为你推荐',cell_data:[{video_data:[video,row('7100000000000000003','不可播放',false,true)]}]},
    ]},
    19:{tab_type:19,title:'大视听',has_more:false,cell_data:[
      {cell_id_str:'7100000000000000109',cell_name:'banner',picture_data:[{title:'装饰入口'}]},
      {cell_id_str:'7100000000000000102',cell_name:'精选新剧',video_data:[drama]},
    ]},
  };
  const fake=async(origin,path,pairs)=>{
    requests.push({origin,path,pairs});
    const type=Number(new Map(pairs).get('tab_type'));
    return {code:0,data:{tab_item:[fixtures[type]]}};
  };
  const host={error:(code,message)=>Object.assign(new Error(message),{code}),storage:{get:()=>null,set:()=>{}},log:()=>{}};
  const code=bundle.files['main.js'].replace('export default {','const plugin = {');
  const p=new Function('host','fake',code+'\nsignedAppRequest=fake; return plugin;')(host,fake);
  return {p,requests};
}

test('film and audiovisual categories return only playable videos without duplicate works',async()=>{
  const {p}=instance();
  const film=await p.category({id:'channel:14',page:1});
  assert.deepEqual(film.items.map(x=>x.title),['测试电影']);
  assert.equal(film.items[0].orientation,'landscape');
  assert.equal(film.hasMore,false);
  const audio=await p.category({id:'channel:19',page:1});
  assert.deepEqual(audio.items.map(x=>x.title),['测试视听']);
});

test('filter panel uses real sections and routes filter requests to the selected channel',async()=>{
  const {p,requests}=instance();
  const panel=await p.filterPanel({genre:'movie'});
  const sections=panel.rows.find(r=>r.type==='channel_section');
  assert.deepEqual(sections.items.map(x=>x.name),['精选影视','为你推荐']);
  const genre=panel.rows.find(r=>r.type==='genre');
  assert.ok(genre.items.some(x=>x.id==='movie'));
  assert.ok(!genre.items.some(x=>x.name==='漫画'||x.name==='经典'));
  const r=await p.category({id:'__filter',filters:['movie',sections.items[0].id],page:1});
  assert.equal(r.items.length,1);
  assert.equal(new Map(requests.at(-1).pairs).get('tab_type'),'14');
  const audiovisual=await p.filterPanel({genre:'audiovisual'});
  assert.deepEqual(audiovisual.rows.find(r=>r.type==='channel_section').items.map(x=>x.name),['精选新剧']);
});

test('channel ids and reading genres cannot silently become the short-drama catalogue',async()=>{
  const {p}=instance();
  await assert.rejects(()=>p.category({id:'channel:9',page:1}));
  await assert.rejects(()=>p.filterPanel({genre:'comic'}));
  await assert.rejects(()=>p.category({id:'__filter',filters:['movie','channel_section:999'],page:1}));
});
