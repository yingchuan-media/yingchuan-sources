import assert from 'node:assert/strict';
import crypto from 'node:crypto';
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

test('movie channel selector exposes genre filters and paginates via cell/change',async()=>{
  const requests=[];
  const row=(id,title,subTitle='')=>({series_id:id,title,sub_title:subTitle,duration:6120,vertical:false,disable_play:false,content_type:5,cover:'',episode_cnt:1});
  const tab14={
    tab_type:14,title:'电影',has_more:false,
    cell_data:[
      {
        cell_id_str:'7309671837091233818',cell_name:'精选影视',
        video_data:[row('7100000000000000010','经典片1','超过二十四个字符的完整电影简介不应该直接出现在封面角标上\n第二行')],
        cell_selector:{outer_row:{items:[
          {show_name:'经典电影',selector_item_id:''},
          {show_name:'喜剧',selector_item_id:'cate_303'},
          {show_name:'动作',selector_item_id:'cate_302,cate_309'},
        ]}},
      },
      {cell_id_str:'7287483961339543608',cell_name:'为你推荐',video_data:[row('7100000000000000011','推荐片1')]},
    ],
  };
  const fake=async(origin,path,pairs)=>{
    requests.push({origin,path,pairs});
    const map=new Map(pairs);
    if(path.includes('/bookmall/cell/change/')){
      const off=Number(map.get('offset')||0);
      const sel=map.get('selected_items')||'';
      if(off===0){
        return {code:0,data:{has_more:true,next_offset:0,session_id:'sess-1',cell_view:{video_data:[
          row('7100000000000000021',sel==='cate_303'?'喜剧1':'推荐1','很长的简介文本不应该直接写入 remarks 字段里\n换行内容'),
          row('7100000000000000022',sel==='cate_303'?'喜剧2':'推荐2'),
        ]}}};
      }
      return {code:0,data:{has_more:false,next_offset:4,session_id:'sess-1',cell_view:{video_data:[
        row('7100000000000000023',sel==='cate_303'?'喜剧3':'推荐3'),
      ]}}};
    }
    return {code:0,data:{tab_item:[tab14]}};
  };
  const host={error:(code,message)=>Object.assign(new Error(message),{code}),storage:{get:()=>null,set:()=>{}},log:()=>{}};
  const code=bundle.files['main.js'].replace('export default {','const plugin = {');
  const p=new Function('host','fake',code+'\nsignedAppRequest=fake; return plugin;')(host,fake);

  const panel=await p.filterPanel({genre:'movie'});
  const selRow=panel.rows.find(r=>r.type==='channel_selector');
  assert.deepEqual(selRow.items.map(x=>x.name),['经典电影','喜剧','动作']);
  const comedy=selRow.items.find(x=>x.name==='喜剧');

  const pg1=await p.category({id:'__filter',filters:['movie',comedy.id],page:1});
  assert.deepEqual(pg1.items.map(x=>x.title),['喜剧1','喜剧2']);
  assert.equal(pg1.items[0].remarks,'102分钟');
  assert.equal(pg1.hasMore,true);
  assert.equal(pg1.nextOffset,2);

  const pg2=await p.category({id:'__filter',filters:['movie',comedy.id],page:2,offset:pg1.nextOffset,sessionId:pg1.sessionId,seenIds:pg1.items.map(x=>x.id)});
  assert.deepEqual(pg2.items.map(x=>x.title),['喜剧3']);
  assert.equal(pg2.hasMore,false);
  const lastParams=new Map(requests.at(-1).pairs);
  assert.equal(lastParams.get('selected_items'),'cate_303');
  assert.equal(lastParams.get('offset'),'2');
});

function createDeviceHarness({store=new Map(), httpHandler, clock=Date}) {
  const logs=[];
  const httpCalls=[];
  const host={
    error:(code,message)=>Object.assign(new Error(message),{code}),
    log:(...args)=>logs.push(args.join(' ')),
    storage:{
      get:(k)=>store.has(k)?store.get(k):null,
      set:(k,v)=>{if(v===null||v===undefined) store.delete(k); else store.set(k,v);},
      remove:(k)=>store.delete(k),
    },
    crypto:{
      randomHex:(n)=>crypto.randomBytes(n).toString('hex'),
      md5:(s)=>crypto.createHash('md5').update(String(s)).digest('hex'),
      sha256:(s)=>crypto.createHash('sha256').update(String(s)).digest('hex'),
    },
    http:{
      allowed:()=>true,
      request:async(opts)=>{
        httpCalls.push(opts);
        return await httpHandler(opts);
      },
    },
  };
  const code=bundle.files['main.js'].replace('export default {','const plugin = {');
  const api=new Function('host','Date',code+'\nreturn { plugin, ensureDevice };')(host,clock);
  return {ensureDevice:api.ensureDevice, logs, httpCalls, store};
}

test('ensureDevice registers via fqnovel applog host first and falls back from direct to proxy',async()=>{
  const store=new Map();
  const h=createDeviceHarness({
    store,
    httpHandler:async(opts)=>{
      if(opts.direct){
        throw new Error('网络请求失败（' + new URL(opts.url).host + '）：error sending request');
      }
      return {
        status:200,
        body:JSON.stringify({
          device_id_str:'2917424248135947',
          install_id_str:'2917424248140043',
          device_token:'tok-1',
          klink_egdi:'egdi-1',
        }),
      };
    },
  });
  const dev=await h.ensureDevice(false);
  assert.equal(dev.device_id,'2917424248135947');
  assert.equal(dev.iid,'2917424248140043');
  assert.equal(new URL(h.httpCalls[0].url).host,'log5-applog-lf.fqnovel.com');
  assert.equal(h.httpCalls[0].direct,true);
  assert.equal(h.httpCalls.at(-1).direct,false);
  assert.equal(new URL(h.httpCalls.at(-1).url).host,'log5-applog-lf.fqnovel.com');
  assert.equal(h.logs.length,0);
  assert.equal(store.get('hg.device.v1').device_id,'2917424248135947');
});

test('a slow direct failure still tries the configured proxy on that same registration host', async()=>{
  let now=1700000000000;
  class Clock extends Date { static now(){ return now; } }
  const h=createDeviceHarness({clock:Clock,httpHandler:async opts=>{
    if(opts.direct){now+=6000;throw new Error('direct connection timed out');}
    return {status:200,body:JSON.stringify({device_id_str:'2917424248135947',install_id_str:'2917424248140043'})};
  }});
  const dev=await h.ensureDevice(false);
  assert.equal(dev.device_id,'2917424248135947');
  assert.equal(h.httpCalls.length,2);
  assert.equal(new URL(h.httpCalls[0].url).host,new URL(h.httpCalls[1].url).host);
  assert.equal(h.httpCalls[1].direct,false);
  assert.equal(h.logs.length,0);
});

test('ensureDevice coalesces concurrent calls, cools down after failure across runtimes, and recovers on forceRefresh',async()=>{
  const store=new Map();
  let shouldSucceed=false;
  const h1=createDeviceHarness({
    store,
    httpHandler:async(opts)=>{
      if(!shouldSucceed) throw new Error('网络请求失败（' + new URL(opts.url).host + '）：error sending request');
      return {
        status:200,
        body:JSON.stringify({device_id_str:'3550742945756844',install_id_str:'3550742945203900'}),
      };
    },
  });
  const [d1,d2]=await Promise.all([h1.ensureDevice(false),h1.ensureDevice(false)]);
  assert.equal(d1.device_id,d2.device_id);
  assert.equal(h1.logs.length,1);
  assert.ok(store.has('hg.device.fail.v1'));

  // Fresh runtime within cooldown must NOT hit network or spam logs.
  const h2=createDeviceHarness({
    store,
    httpHandler:async()=>{throw new Error('should not be called during cooldown');},
  });
  const d3=await h2.ensureDevice(false);
  assert.equal(d3.registeredAt,0);
  assert.equal(h2.httpCalls.length,0);
  assert.equal(h2.logs.length,0);

  // forceRefresh bypasses cooldown and clears failure marker upon success.
  shouldSucceed=true;
  const h3=createDeviceHarness({
    store,
    httpHandler:async()=>({
      status:200,
      body:JSON.stringify({device_id_str:'3550742945756844',install_id_str:'3550742945203900'}),
    }),
  });
  const d4=await h3.ensureDevice(true);
  assert.equal(d4.device_id,'3550742945756844');
  assert.equal(store.has('hg.device.fail.v1'),false);
  assert.equal(store.get('hg.device.v1').device_id,'3550742945756844');
});

test('ensureDevice reuses existing hg.player.v5.v1 identity when hg.device.v1 is absent',async()=>{
  const store=new Map([
    ['hg.player.v5.v1',{device_id:'2284105550016332',iid:'2284105550020428',cdid:'11111111-2222-4333-8444-555555555555',openudid:'0123456789abcdef',registeredAt:1700000000000}],
  ]);
  const h=createDeviceHarness({
    store,
    httpHandler:async()=>{throw new Error('should not register when player v5 identity exists');},
  });
  const dev=await h.ensureDevice(false);
  assert.equal(dev.device_id,'2284105550016332');
  assert.equal(h.httpCalls.length,0);
  assert.equal(store.get('hg.device.v1').device_id,'2284105550016332');
});
