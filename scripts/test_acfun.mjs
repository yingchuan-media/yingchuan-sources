import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const {manifest,files} = JSON.parse(readFileSync(new URL('../plugins/video-acfun.ycplugin',import.meta.url)));
const base = 'https://www.acfun.cn';
const image = 'https://imgs.acfun.cn/user.jpg';
function plugin(respond) {
  function request(url,options,form) {
    const u = new URL(url);
    assert.equal(u.origin,base);
    assert.ok(options.headers.Referer.startsWith(base+'/'));
    const value = respond(u,form,options);
    return {status:200,body:typeof value==='string' ? value : JSON.stringify(value)};
  }
  const host = {
    error:(code,message)=>Object.assign(new Error(message),{code}),
    http:{get:request,post:(url,form,options)=>request(url,options,form)}
  };
  return new Function('host',files[manifest.entry].replace('export default','return'))(host);
}
const parts = [51,52,53].map(id=>({id,title:'P'+id,visibleType:id===52?0:1,sourceStatus:3}));
function detail(part=1) {
  const v = {status:2,dougaId:42,title:'Title',videoList:parts,
    user:{id:8,name:'A &amp; B',headCdnUrls:[{url:image}]},
    currentVideoId:parts[part-1].id,currentVideoInfo:parts[part-1]};
  return 'window.videoInfo = '+JSON.stringify(v)+';\n';
}

test('AcFun exposes the creator without renumbering available parts',async()=>{
  const api = plugin(()=>detail());
  for (const name of ['person','danmaku','comments','commentReplies']) {
    assert.ok(manifest.capabilities.includes(name));
    assert.equal(typeof api[name],'function');
  }
  for (const name of ['person.sort','video.comments','video.commentReplies']) {
    assert.equal(manifest.requiredCapabilities[name],1);
  }
  const d = await api.detail({id:'42'});
  assert.deepEqual(d.lines[0].episodes.map(x=>x.id),['1:51','3:53']);
  const [creator] = d.cast;
  assert.deepEqual([creator.id,creator.name,creator.role,creator.avatar],['8','A & B','作者',image]);
});

test('AcFun loads danmaku by part ID, follows the cursor and normalizes timing, color and mode',async()=>{
  const seen = [];
  const a = {danmakuId:1,position:1500,mode:5,color:255,body:' A ',likeCount:3};
  const api = plugin((url,form,options)=>{
    if (!form) {
      assert.equal(url.pathname,'/v/ac42_3');
      return detail(3);
    }
    assert.equal(url.pathname,'/rest/pc-direct/new-danmaku/list');
    assert.equal(options.bodyType,'form');
    assert.equal(form.enableAdvanced,'true');
    assert.equal(form.asc,'true');
    assert.ok(options.timeout>0 && options.timeout<=10000);
    assert.equal(form.resourceId,'53');
    assert.equal(form.resourceType,9);
    seen.push(form.pcursor);
    const danmakus = seen.length===1 ? [a,{...a,danmakuId:2,mode:4,position:0,color:0}] :
      [a,{...a,danmakuId:3,mode:1,position:50,color:null},{position:-1,body:'bad'},{position:0,body:' '}];
    return {result:0,pcursor:'2',danmakus};
  });
  const {items} = await api.danmaku({id:'42',episodeId:'3:53'});
  assert.deepEqual(seen,['1','2']);
  assert.deepEqual(items.map(x=>[x.time,x.mode,x.color]),[[0,'bottom','#000000'],[0.05,'scroll','#FFFFFF'],[1.5,'top','#0000FF']]);
  assert.equal(items[2].likes,3);
  assert.equal(items[2].text,'A');
});

test('AcFun preserves completed danmaku pages when a later page fails',async()=>{
  const api = plugin((url,form)=>{
    if (!form) return detail();
    if (form.pcursor==='1') return {result:0,pcursor:'2',danmakus:[{position:50,body:'ok'}]};
    throw new Error('timeout');
  });
  const r = await api.danmaku({id:'42',episodeId:'1:51'});
  assert.equal(r.truncated,true);
  assert.deepEqual(r.items.map(x=>x.text),['ok']);
});

test('AcFun refuses wrong or hidden parts and distinguishes no danmaku from a failed response',async()=>{
  const api = plugin((url,form)=>{
    assert.equal(form,undefined);
    return detail(url.pathname.endsWith('_2') ? 2 : 1);
  });
  for (const episodeId of ['1:53','2:52','3:51','bad']) {
    await assert.rejects(api.danmaku({id:'42',episodeId}));
  }
  const empty = plugin((u,f)=>f ? {result:0,danmakus:[],pcursor:'no_more'} : detail());
  assert.deepEqual(await empty.danmaku({id:'42',episodeId:'1:51'}),{items:[]});
  const failed = plugin((u,f)=>f ? {result:403,danmakus:[]} : detail());
  await assert.rejects(failed.danmaku({id:'42',episodeId:'1:51'}));
});

const comment = (commentId,content='text')=>({sourceId:42,commentId,content,userName:'name',headUrl:[{url:image}],
  likeCount:4,timestamp:1700000000555,ipLocation:'region'});
test('AcFun comments use the submission ID, deduplicate featured rows and preserve the time feed',async()=>{
  const api = plugin(url=>{
    assert.equal(url.pathname,'/rest/pc-direct/comment/list');
    assert.equal(url.searchParams.get('sourceId'),'42');
    assert.equal(url.searchParams.get('sourceType'),'3');
    return {result:0,curPage:Number(url.searchParams.get('page')),totalPage:2,commentCount:60,pcursor:'no_more',
      rootComments:[{...comment(1,'[size=12]Hi &amp; bye[/size][emot=acfun,1/]'),subCommentCount:9},
        comment(2),{...comment(3),isDelete:true},{...comment(4),sourceId:99}],
      hotComments:[comment(2)],stickyComments:[comment(5)],godComments:[comment(2)],
      subCommentsMap:{1:{subComments:Array.from({length:6},(_,i)=>comment(10+i))}}};
  });
  const hot = await api.comments({id:'42',episodeId:'3:53',page:1,sort:'hot'});
  assert.deepEqual(hot.items.map(x=>x.id),['5','2','1']);
  assert.equal(hot.hasMore,true);
  assert.equal(hot.total,60);
  const time = await api.comments({id:'42',sort:'time'});
  assert.deepEqual(time.items.map(x=>x.id),['1','2']);
  const c = time.items[0];
  assert.equal(c.content,'Hi & bye[表情]');
  assert.deepEqual([c.time,c.avatar,c.likes,c.replyCount,c.replies.length],[1700000000,image,4,9,5]);
  const last = await api.comments({id:'42',sort:'hot',page:2});
  assert.deepEqual(last.items.map(x=>x.id),['1','2']);
  assert.equal(last.hasMore,false);
});

test('AcFun reserves space for every ordinary comment when featured rows exceed the client limit',async()=>{
  const rootComments = Array.from({length:50},(_,i)=>({...comment(i+1),timestamp:1000*(i+1)}));
  const hotComments = Array.from({length:60},(_,i)=>comment(i+101));
  const api = plugin(()=>({result:0,curPage:1,totalPage:2,commentCount:110,rootComments,hotComments}));
  const hot = await api.comments({id:'42'});
  assert.equal(hot.items.length,100);
  assert.deepEqual(hot.items.slice(-50).map(x=>x.id),rootComments.map(x=>String(x.commentId)));
  const byTime = await api.comments({id:'42',sort:'time'});
  assert.equal(byTime.items[0].id,'50');
});

test('AcFun reply pages belong to the requested parent and submission',async()=>{
  const api = plugin(url=>{
    assert.equal(url.pathname,'/rest/pc-direct/comment/sublist');
    assert.equal(url.searchParams.get('sourceId'),'42');
    const parent = url.searchParams.get('rootCommentId');
    assert.ok(parent);
    return {result:0,curPage:2,totalPage:2,subCommentCount:11,rootComment:comment(9),
      subComments:[comment(20,'answer')]};
  });
  const args = {id:'42',parentId:'9',page:2};
  const r = await api.commentReplies(args);
  assert.deepEqual([r.page,r.hasMore,r.total,r.items[0].content],[2,false,11,'answer']);
  await assert.rejects(api.commentReplies({...args,parentId:'8'}));
  await assert.rejects(api.commentReplies({...args,page:1}));
});

function space(page,total=43) {
  let html = '<div id="ac-space-video-list">';
  for (let n=total-(page-1)*20; n>Math.max(0,total-page*20); n--) {
    html += '<a href="/v/ac'+n+'" class="ac-space-video weblog-item"><img src="//imgs.acfun.cn/cover.jpg">'+
      '<p class="title line">Video &amp; '+n+'</p><p class="date">2026/01/02</p></a>';
  }
  html += '</div>';
  if (page>1) return JSON.stringify({html})+'/*<!-- fetch-stream -->*/';
  return '<div id="ac-space-info" data-uid="8"><span class="text-overflow name">A</span></div>'+
    '<li data-index="video" data-count="'+total+'"></li>'+html+
    '<div class="pagination"></div><a href="/v/ac99"><p class="title">Other</p></a>';
}

test('AcFun author works traverse both orders with a partial last page and no gaps',async()=>{
  const api = plugin(url=>{
    assert.equal(url.pathname,'/u/8');
    if (!url.search) return space(1);
    assert.equal(url.searchParams.get('quickViewId'),'ac-space-video-list');
    assert.equal(url.searchParams.get('ajaxpipe'),'1');
    assert.equal(url.searchParams.get('order'),'newest');
    assert.equal(url.searchParams.get('type'),'video');
    return space(Number(url.searchParams.get('page')));
  });
  for (const sort of ['pubdate','oldest']) {
    const ids = [];
    for (let page=1; page<=3; page++) {
      const r = await api.person({id:'8',page,sort});
      assert.equal(r.person.name,'A');
      assert.equal(r.total,43);
      assert.equal(r.hasMore,page<3);
      assert.equal(r.works.length,page===3 ? 3 : 20);
      assert.equal(r.works[0].cover,'https://imgs.acfun.cn/cover.jpg');
      assert.equal(r.works[0].pubDate,Date.parse('2026-01-02T00:00:00+08:00')/1000);
      ids.push(...r.works.map(x=>x.id));
    }
    assert.deepEqual(ids,Array.from({length:43},(_,i)=>String(sort==='oldest'?i+1:43-i)));
  }
});

test('AcFun preserves both source cover hosts and filters unrelated and unsafe URLs',async()=>{
  for (const [host,allowed] of [['https://imgs.aixifan.com',true],['https://cdn.aixifan.com',true],
    ['https://cdn.aixifan.com.example.org',false],['http://imgs.aixifan.com',false]]) {
    const html = space(1,1).replace('//imgs.acfun.cn',host);
    const result = await plugin(()=>html).person({id:'8'});
    assert.equal(result.works[0].cover,allowed?host+'/cover.jpg':'');
  }
});

test('AcFun rejects an unrelated profile or broken page, and supports an empty creator',async()=>{
  const api = plugin(()=>space(1,0));
  assert.deepEqual((await api.person({id:'8'})).works,[]);
  await assert.rejects(api.person({id:'9'}));
  await assert.rejects(plugin(url=>url.search?'{}':space(1)).person({id:'8',page:2}));
});

test('AcFun validates external identifiers and pagination before sending requests',async()=>{
  let requests = 0;
  const api = plugin(()=>{requests++; return {};});
  await assert.rejects(api.person({id:'8&other=1'}));
  await assert.rejects(api.person({id:'8',page:-1}));
  await assert.rejects(api.comments({id:'42',page:'2&x=3'}));
  await assert.rejects(api.comments({id:'https://example.org'}));
  await assert.rejects(api.commentReplies({id:'42',parentId:'9&x=2'}));
  await assert.rejects(api.danmaku({id:'42',episodeId:'1:53#bad'}));
  assert.equal(requests,0);
});

function qrPlugin(respond) {
  const storage = new Map();
  const cookies = new Map();
  const cookieKey = (scope, name) => `${new URL(scope).origin}|${name}`;
  const request = (url, options, form) => {
    const u = new URL(url);
    assert.ok(u.origin === base || u.origin === 'https://scan.acfun.cn');
    assert.ok(options.headers.Referer.startsWith(base + '/'));
    const value = respond(u, form, options);
    if (value && typeof value === 'object' && 'status' in value && 'body' in value) {
      return {
        status: value.status,
        headers: value.headers || {},
        body: typeof value.body === 'string' ? value.body : JSON.stringify(value.body),
      };
    }
    return {
      status: 200,
      headers: {},
      body: typeof value === 'string' ? value : JSON.stringify(value),
    };
  };
  const host = {
    error: (code, message) => Object.assign(new Error(message), {code}),
    http: {get: request, post: (url, form, options) => request(url, options, form)},
    storage: {
      get: key => storage.get(key),
      set: (key, val) => storage.set(key, val),
      remove: key => storage.delete(key),
    },
    cookie: {
      get: (scope, name) => cookies.get(cookieKey(scope, name)) || '',
      set: (scope, name, val) => {
        if (!val) cookies.delete(cookieKey(scope, name));
        else cookies.set(cookieKey(scope, name), String(val));
      },
    },
  };
  const api = new Function('host', files[manifest.entry].replace('export default', 'return'))(host);
  return {api, storage, cookies, cookieKey};
}

test('AcFun declares QR login permissions, runs scanResult -> acceptResult, persists cookies and loads profile', async () => {
  assert.equal(manifest.permissions.login, true);
  assert.equal(manifest.permissions.storage, true);
  assert.ok(manifest.permissions.http.includes('scan.acfun.cn'));
  assert.equal(manifest.loginUrl, 'https://www.acfun.cn/login/');
  for (const cap of ['authQrStart', 'authQrPoll', 'accountProfile', 'accountLogout']) {
    assert.ok(manifest.capabilities.includes(cap));
  }

  const calls = [];
  const {api, cookies, cookieKey} = qrPlugin((url, _form, options) => {
    calls.push({origin: url.origin, pathname: url.pathname, params: Object.fromEntries(url.searchParams), timeout: options.timeout});
    if (url.pathname === '/rest/pc-direct/qr/start') {
      assert.equal(url.searchParams.get('type'), 'WEB_LOGIN');
      return {
        result: 0,
        expireTime: 120000,
        imageData: 'iVBORw0KGgoAAAANSUhEUg==',
        qrLoginToken: '1.token_acfun_demo_1234567890',
        qrLoginSignature: 'sig_initial_12345678',
        next: 'scanResult',
      };
    }
    if (url.pathname === '/rest/pc-direct/qr/scanResult') {
      assert.equal(url.searchParams.get('qrLoginToken'), '1.token_acfun_demo_1234567890');
      assert.equal(url.searchParams.get('qrLoginSignature'), 'sig_initial_12345678');
      return {
        result: 0,
        qrLoginSignature: 'sig_accept_87654321',
        next: 'acceptResult',
      };
    }
    if (url.pathname === '/rest/pc-direct/qr/acceptResult') {
      assert.equal(url.searchParams.get('qrLoginToken'), '1.token_acfun_demo_1234567890');
      assert.equal(url.searchParams.get('qrLoginSignature'), 'sig_accept_87654321');
      return {
        status: 200,
        headers: {
          'set-cookie': 'acPasstoken=tok_abc123==; Domain=.acfun.cn; Path=/; HttpOnly, auth_key=668899; Domain=.acfun.cn; Path=/, ac_username=AcFun%E7%94%A8%E6%88%B7; Path=/',
        },
        body: {result: 0, status: 'ACCEPTED'},
      };
    }
    if (url.pathname === '/rest/pc-direct/user/personalInfo') {
      return {
        result: 0,
        info: {
          userId: 668899,
          userName: '测试猴子',
          headUrl: image,
          level: 15,
          signature: 'AC娘赛高',
        },
      };
    }
    throw new Error('Unexpected URL: ' + url.href);
  });

  const started = await api.authQrStart();
  assert.equal(started.token, '1.token_acfun_demo_1234567890');
  assert.equal(started.qrImage, 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUg==');
  assert.equal(started.expiresIn, 120);
  assert.equal(started.extra.longPoll, true);

  // First poll: scanResult -> scanned, stores next signature for acceptResult
  const p1 = await api.authQrPoll({token: started.token, extra: started.extra});
  assert.equal(p1.status, 'scanned');

  // Second poll: caller still passes initial extra; plugin reads updated step/signature from storage
  const p2 = await api.authQrPoll({token: started.token, extra: started.extra});
  assert.equal(p2.status, 'confirmed');
  assert.equal(p2.profile.loggedIn, true);
  assert.equal(p2.profile.id, '668899');
  assert.equal(p2.profile.nickname, '测试猴子');
  assert.equal(p2.profile.avatar, image);
  assert.equal(p2.profile.level, 15);
  assert.equal(p2.profile.subtitle, 'LV15 · AC娘赛高');
  assert.equal(cookies.get(cookieKey(base, 'acPasstoken')), 'tok_abc123==');
  assert.equal(cookies.get(cookieKey(base, 'auth_key')), '668899');

  // Logout clears cookies
  const logout = await api.accountLogout();
  assert.equal(logout.ok, true);
  assert.equal(cookies.has(cookieKey(base, 'acPasstoken')), false);
  assert.equal(cookies.has(cookieKey(base, 'auth_key')), false);
});

test('AcFun handles QR expiry codes (100400002 / 10), timeout, rejection, and unauthenticated profile', async () => {
  for (const expiredCode of [100400002, 10]) {
    const {api} = qrPlugin(url => {
      if (url.pathname === '/rest/pc-direct/qr/start') {
        return {result: 0, expireTime: 120000, imageData: 'QUJD', qrLoginToken: '1.token_exp_1234567890', qrLoginSignature: 'sig_exp_12345678'};
      }
      return {result: expiredCode, error_msg: 'expired'};
    });
    const s = await api.authQrStart();
    const r = await api.authQrPoll({token: s.token, extra: s.extra});
    assert.equal(r.status, 'expired');
  }

  const {api: anonApi} = qrPlugin(() => ({status: 401, body: {result: -401, error_msg: 'user not login'}}));
  assert.deepEqual(await anonApi.accountProfile(), {loggedIn: false});

  const {api: timeoutApi} = qrPlugin(url => {
    if (url.pathname === '/rest/pc-direct/qr/start') {
      return {result: 0, expireTime: 120000, imageData: 'QUJD', qrLoginToken: '1.token_to_1234567890', qrLoginSignature: 'sig_to_12345678'};
    }
    throw Object.assign(new Error('timeout'), {code: 'E_TIMEOUT'});
  });
  const s2 = await timeoutApi.authQrStart();
  const waiting = await timeoutApi.authQrPoll({token: s2.token, extra: s2.extra});
  assert.equal(waiting.status, 'waiting');
});

test('AcFun exposes full 73-category tree, paginates subchannels, merges channel DAY+WEEK, and plays bangumi', async () => {
  const api = plugin(url => {
    if (url.pathname === '/rest/pc-direct/rank/channel') {
      const period = url.searchParams.get('rankPeriod');
      const cid = url.searchParams.get('channelId');
      if (cid === '1' && period === 'DAY') {
        return {rankList: [{dougaId: '101', title: '日榜动画', coverUrl: image, userName: 'UP1', status: 2, contentType: 2, durationSec: 125}]};
      }
      if (cid === '1' && period === 'WEEK') {
        return {rankList: [
          {dougaId: '101', title: '日榜动画', coverUrl: image, userName: 'UP1', status: 2, contentType: 2, durationSec: 125},
          {dougaId: '102', title: '周榜补齐动画', coverUrl: image, userName: 'UP2', status: 2, contentType: 2, durationSec: 3661},
        ]};
      }
      return {rankList: [{dougaId: '999', title: '全站第一', coverUrl: image, userName: 'UP0', status: 2, contentType: 2}]};
    }
    if (url.pathname === '/v/list106/index.htm') {
      assert.equal(url.searchParams.get('quickViewId'), 'listwrapper');
      assert.equal(url.searchParams.get('ajaxpipe'), '1');
      return JSON.stringify({
        html: `<div class='list-wrapper' data-totalCount='4282'>
          <div class='list-content-item'>
            <a class='list-content-top' href='/v/ac49127488'><div class='list-content-data'><span class='viewCount'>681</span></div>
            <img class='list-content-cover' src='https://imgs.aixifan.com/demo.jpg'/><span class='video-time'>02:19</span></a>
            <h1 class='list-content-title'><a href='/v/ac49127488' title='动画综合精选'>动画综合精选</a></h1>
            <a class='list-content-uplink' title='测试UP'>UP:测试UP</a>
          </div>
        </div>`,
      });
    }
    if (url.pathname === '/bangumilist') {
      assert.equal(url.searchParams.get('quickViewId'), 'bangumi-list');
      return JSON.stringify({
        html: `<div class="ac-mod-list" data-totalcount="122" data-pageSize="42"><ul class="ac-mod-ul">
          <li class="ac-mod-li" data-aid="6147910">
            <a href="https://www.acfun.cn/bangumi/aa6147910" title="大风歌"><img data-original="https://imgs.aixifan.com/dfg.jpg"/></a>
            <a class="ac-mod-title" title="大风歌">大风歌</a>
            <div class="ac-mod-info">全42集</div>
          </li>
        </ul></div>`,
      });
    }
    if (url.pathname === '/bangumi/aa6147910') {
      const bd = {bangumiTitle: '大风歌', introduction: '历史剧', coverImgHInfo: {thumbnailImageCdnUrl: 'https://tx-free-imgs.acfun.cn/dfg.jpg'}};
      const bl = {items: [
        {itemId: 2204184, videoId: 39342251, episodeName: '第1集', title: '01', needPay: false, paidForUser: true},
        {itemId: 2204185, videoId: 39342252, episodeName: '第2集', title: 'VIP', needPay: true, paidForUser: false},
      ]};
      return 'window.pageInfo = window.bangumiData = ' + JSON.stringify(bd) + ';\nwindow.bangumiList = ' + JSON.stringify(bl) + ';\n';
    }
    if (url.pathname === '/bangumi/aa6147910_36188_2204184') {
      const ks = JSON.stringify({adaptationSet: [{representation: [{qualityLabel: '1080P', url: 'https://ali-video.acfun.cn/dfg1.m3u8'}]}]});
      return 'window.pageInfo = window.bangumiData = ' + JSON.stringify({currentVideoInfo: {id: 39342251, ksPlayJson: ks}}) + ';\n';
    }
    throw new Error('Unexpected URL: ' + url.href);
  });

  const home = await api.home();
  assert.ok(home.categories.length >= 70);
  assert.ok(home.categories.some(c => c.id === 'bangumi' && c.name === '番剧剧场'));
  assert.ok(home.categories.some(c => c.id === 'sub:106' && c.group === '动画'));

  const ch1 = await api.category({id: 'channel:1', page: 1});
  assert.deepEqual(ch1.items.map(x => x.id), ['101', '102']);
  assert.equal(ch1.items[0].duration, '2:05');
  assert.equal(ch1.items[1].duration, '1:01:01');

  const sub106 = await api.category({id: 'sub:106', page: 1});
  assert.equal(sub106.items.length, 1);
  assert.equal(sub106.items[0].id, '49127488');
  assert.equal(sub106.items[0].duration, '02:19');
  assert.equal(sub106.hasMore, true);

  const bgList = await api.category({id: 'bangumi', page: 1});
  assert.equal(bgList.items[0].id, 'aa6147910');
  assert.equal(bgList.hasMore, true);

  const bgDetail = await api.detail({id: 'aa6147910'});
  assert.equal(bgDetail.title, '大风歌');
  assert.deepEqual(bgDetail.lines[0].episodes.map(e => e.id), ['aa:6147910:2204184:39342251']);

  const bgPlay = await api.play({id: 'aa6147910', episodeId: 'aa:6147910:2204184:39342251'});
  assert.equal(bgPlay.streams[0].url, 'https://ali-video.acfun.cn/dfg1.m3u8');
});
