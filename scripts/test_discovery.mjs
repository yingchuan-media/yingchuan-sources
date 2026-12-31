import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {build} from './discovery/build.mjs';

const bundles = build();
const read = name => readFileSync(new URL('../extensions/' + name + '.ycplugin', import.meta.url), 'utf8');
function load(name, body, status = 200) {
  const {manifest,files} = JSON.parse(read(name));
  const host = {
    error:(code, message) => Object.assign(new Error(message), {code}),
    http:{get: async (url, options) => {
      assert.equal(new URL(url).protocol, 'https:');
      assert.ok(manifest.permissions.http.includes(new URL(url).hostname));
      assert.ok(options.headers['User-Agent'].startsWith('YingchuanSources/'));
      return {status,body:typeof body === 'string' ? body : JSON.stringify(body)};
    }}
  };
  return Function('host', files[manifest.entry].replace('export default','return'))(host);
}
const rss = items => '<rss version="2.0"><channel>' + items + '</channel></rss>';
const item = (link, more = '') => '<item><title><![CDATA[A & B]]></title><link>' + link +
  '</link><description><![CDATA[<p>简介</p><script>unsafe()</script>]]></description>' + more + '</item>';

test('market packages match their offline source and use disjoint feed IDs', () => {
  const seen = new Set();
  for (const [file, bytes] of bundles) {
    const name = file.replace('.ycplugin','');
    assert.equal(read(name), bytes, 'Run node scripts/discovery/build.mjs to refresh ' + file);
    const {manifest} = JSON.parse(bytes);
    assert.equal(manifest.update.url.split('/').pop(),file);
    assert.equal(manifest.adult,false);
    const plugin = load(name);
    for (const cap of manifest.capabilities) assert.equal(typeof plugin[cap],'function');
    if (manifest.type !== 'rss') continue;
    const {groups, feeds} = plugin.feeds();
    assert.equal(new Set(feeds.map(f => f.id)).size,feeds.length);
    for (const feed of feeds) {
      assert.ok(groups.some(g => g.id === feed.groupId));
      assert.ok(!seen.has(feed.url), feed.url);
      seen.add(feed.url);
    }
  }
});

test('film updates use China Standard Time, stable links and safe, deduplicated summaries', async () => {
  const link = 'https://www.1905.com/mdb/film/245/';
  const good = item(link,'<pubDate>2026-12-31 15:50:36</pubDate><guid>245</guid>');
  const p = load('rss-cinema',rss(good + good + item('https://www.1905.com.invalid/1')));
  const args = {feedId:'film'};
  const result = await p.articles(args);
  assert.equal(result.items.length,1);
  assert.equal(result.hasMore,false);
  const row = result.items[0];
  assert.equal(row.link,link);
  assert.equal(row.id,'film:245');
  assert.equal(row.publishedAtMs, Date.parse('2026-12-31T07:50:36Z'));
  assert.equal(row.content,'简介');
  assert.deepEqual(await p.article({...args,id:row.id}),row);
  assert.equal((await p.articles({...args,query:'简介'})).items.length,1);
  assert.equal((await p.articles({...args,query:'not present'})).items.length,0);
  assert.equal((await p.articles({...args,page:2})).items.length,0);
  await assert.rejects(p.articles({feedId:'invalid'}),{code:'E_NOT_FOUND'});
  await assert.rejects(p.article({...args,id:'unknown'}),{code:'E_NOT_FOUND'});
  await assert.rejects(p.articles({...args,filter:'unread'}),{code:'E_UNSUPPORTED'});
  for (const invalid of ['<!DOCTYPE rss>' + rss(good),'<html>Check</html>',rss(''),rss(item('javascript:alert(1)'))])
    await assert.rejects(load('rss-cinema',invalid).articles(args),{code:'E_PARSE'});
  for (const status of [202,403,429]) await assert.rejects(load('rss-cinema',rss(good),status).articles(args),
    {code:status === 429 ? 'E_RATE_LIMIT' : 'E_HTTP'});
});

test('Atom alternate links, RSS authors, article-specific images and discussion permalinks', async () => {
  const image = 'https://images.tmtpost.com/post/1.png?a=1&amp;b=2';
  const atom = '<feed><entry><id>blog-8</id><title>One</title><author><name>author</name></author>' +
    '<link rel="self" href="https://feed.cnblogs.com/post/8"/><link href="https://www.cnblogs.com/a/p/8" rel="alternate"/>' +
    '<summary>Example &amp; text</summary><published>2026-12-26T11:00:00Z</published></entry></feed>';
  const entries = {
    'cn-home': atom,
    'cn-news':rss(item('https://news.cnblogs.com/n/1/','<pubDate>Thu, 31 Dec 2026 03:28:00 GMT</pubDate>')),
    tmt:rss(item('https://www.tmtpost.com/1.html','<content:encoded><![CDATA[<img src="' + image + '"/>]]></content:encoded>')),
    qbit:rss(item('https://www.qbitai.com/news/1','<dc:creator>Author</dc:creator>')),
    hn:rss(item('https://other.example/posts/1','<comments>https://news.ycombinator.com/item?id=123</comments>'))
  };
  const rows = {};
  for (const [feedId,doc] of Object.entries(entries)) {
    const p=load('rss-techplus',doc);
    const {items}=await p.articles({feedId});
    assert.equal(items.length,1);
    assert.equal(items[0].feedId,feedId);
    rows[feedId] = await p.article({feedId,id:items[0].id});
    assert.deepEqual(rows[feedId],items[0]);
  }
  assert.equal(rows['cn-home'].author,'author');
  assert.equal(rows['cn-home'].summary,'Example & text');
  assert.equal(rows['cn-news'].publishedAtMs, Date.parse('2026-12-31T03:28:00Z'));
  assert.equal(rows.tmt.cover,image.replace('&amp;','&'));
  assert.equal(rows.qbit.author,'Author');
  assert.equal(rows.hn.link,'https://news.ycombinator.com/item?id=123');
  assert.equal(rows.hn.id,'hn:' + rows.hn.link);
  const insert = '<img src="https://images.tmtpost.com/uploads/images/2023/tkrss/banner.png"/>';
  const withInsert = entries.tmt.replace('<img ',insert+'<img ');
  const withoutArt = entries.tmt.replace(/<img [^>]*>/,insert);
  assert.equal((await load('rss-techplus',withInsert).articles({feedId:'tmt'})).items[0].cover,rows.tmt.cover);
  assert.equal((await load('rss-techplus',withoutArt).articles({feedId:'tmt'})).items[0].cover,'');
  const bad = entries.tmt.replace('images.tmtpost.com/', 'images.tmtpost.com.invalid/');
  assert.equal((await load('rss-techplus',bad).articles({feedId:'tmt'})).items[0].cover,'');
});

test('Steam announcement images and local filter are preserved across all channels',async () => {
  const cover='https://clan.fastly.steamstatic.com/images/1.png';
  for (const feedId of ['steam-main','steam-570','steam-730']) {
    const body=rss(item('https://store.steampowered.com/news/app/570/view/42',
      '<pubDate>Thu, 31 Dec 2026 15:47:25 +0000</pubDate><enclosure type="image/png" url="'+cover+'"/>'));
    const p=load('rss-games',body);
    const [row]=(await p.articles({feedId,query:'a & b'})).items;
    assert.equal(row.cover,cover);
    assert.equal(row.publishedAtMs,Date.parse('2026-12-31T15:47:25Z'));
    assert.equal((await p.article({feedId,id:row.id})).cover,cover);
  }
});

test('Steam only includes free base games even when a paid package is offered on the same page',async () => {
  const card=(id,price,tag='app') => '<a class="search_result_row" data-ds-appid="'+id+'" href="https://store.steampowered.com/'+tag+'/'+id+'/">' +
    '<img src="https://shared.fastly.steamstatic.com/a.jpg"/><span class="title">Game '+id+'</span><span class="platform_img win"></span>' +
    '<div data-price-final="10300">'+price+'</div></a>';
  const free='<div class="discount_final_price free">免费</div>';
  const rejected = card(2,'<div class="discount_final_price">¥60.00</div>')+card(3,free,'bundle')+
    card(4,'<div data-discount="100">'+free+'</div>')+card(5,'<div class="discount_final_price free">试玩</div>');
  const p=load('rss-games',{success:1,results_html:card(1,free).repeat(2)+rejected,total_count:1200});
  const result=await p.articles({feedId:'steam-free'});
  assert.equal(result.hasMore,false);
  assert.deepEqual(result.items.map(x=>x.id),['steam-free:1']);
  assert.equal(result.items[0].link,'https://store.steampowered.com/app/1/');
  assert.match(result.items[0].cover,/steamstatic\.com/);
  assert.match(result.items[0].content,/Windows/);
  await assert.rejects(load('rss-games',{success:1,results_html:'invalid',total_count:15}).articles({feedId:'steam-free'}),{code:'E_PARSE'});
});

function game(id, start, end, {preview=false, discount=0, price=0, category='games', slug=id}={}) {
  const offers=[{promotionalOffers:[{startDate:start, endDate:end,
    discountSetting:{discountType:'PERCENTAGE',discountPercentage:discount}}]}];
  return {
    id,title:id,productSlug:slug, categories:[{path:category}], price:{totalPrice:{discountPrice:price}},
    keyImages:[{type:'OfferImageWide',url:'https://cdn1.epicgames.com/art.png'}],
    promotions:{promotionalOffers:preview?[]:offers,upcomingPromotionalOffers:preview?offers:[]}
  };
}

test('Epic checks the promotion window, not just the list price, including a stale cache at rollover',async t => {
  const start='2026-12-30T16:00:00.000Z';
  const change='2026-12-31T16:00:00.000Z';
  const end='2027-01-07T16:00:00.000Z';
  const now=t.mock.method(Date,'now',() => Date.parse(change)-1);
  const games=[
    game('past',start,change), game('next',change,end,{preview:true,price:9900}),
    game('discount',start,end,{discount:50}),game('paid',start,end,{price:2000}),
    game('dlc',start,end,{category:'addons'}),game('expired',start,start),
    game('bad-time','bad',end),{id:'ordinary',title:'Not a giveaway',promotions:null}
  ];
  const make=() => load('rss-games',{data:{Catalog:{searchStore:{elements:games}}}});
  const args={feedId:'epic'};
  const before=await make().articles(args);
  assert.deepEqual(before.items.map(it=>it.title),['past','next']);
  const upcoming=before.items[1];
  assert.match(upcoming.summary,/2027-01-01 00:00 至 2027-01-08 00:00/);
  now.mock.mockImplementation(() => Date.parse(change));
  const pending=await make().articles(args);
  assert.equal(pending.items.length,1);
  assert.equal(pending.items[0].id,upcoming.id);
  assert.match(pending.items[0].summary,/商店仍标记为预告/);
  games[1]=game('next',change,end,{slug:'next/home'});
  games.push(games[1]);
  const {items}=await make().articles(args);
  assert.equal(items.length,1);
  assert.equal(items[0].link,'https://store.epicgames.com/zh-CN/p/next');
  assert.equal(items[0].id,upcoming.id);
  assert.equal(items[0].cover,'https://cdn1.epicgames.com/art.png');
  assert.doesNotMatch(items[0].summary,/仍标记为预告/);
  games[1].productSlug='//evil.invalid';
  assert.equal((await make().articles(args)).items[0].link,'https://store.epicgames.com/zh-CN/free-games');
  now.mock.mockImplementation(() => Date.parse(end));
  assert.deepEqual((await make().articles(args)).items,[]);
  await assert.rejects(load('rss-games',{}).articles(args),{code:'E_PARSE'});
});

test('tool recipes require only declared inputs and render public results without credentials',() => {
  for (const [filename] of bundles) {
    if (!filename.startsWith('tool-')) continue;
    const name=filename.replace('.ycplugin','');
    const {manifest}=JSON.parse(read(name));
    const {tools,categories}=load(name).catalog();
    assert.equal(new Set(tools.map(t=>t.id)).size, tools.length);
    for (const {mode,category,recipe} of tools) {
      assert.equal(mode,'recipe');
      assert.ok(categories.some(g=>g.id===category));
      const {request,inputs,output}=recipe;
      const radar = name === 'tool-huibao';
      assert.equal(request.method,radar ? 'POST' : 'GET');
      assert.equal(new URL(request.url).protocol,'https:');
      assert.ok(manifest.permissions.http.includes(new URL(request.url).hostname));
      assert.equal(request.retries,0);
      const headers = ['Accept','User-Agent'];
      const dynamic = [...request.url.matchAll(/\{(\w+)\}/g)].map(m=>m[1]);
      if (radar) {
        assert.match(request.url,/^https:\/\/agent\.hbradar\.ran9lab\.com\/api\/v1\/public\/(?:search_deals|get_deal)$/);
        headers.push('Content-Type');
        assert.equal(request.headers['Content-Type'],'application/json; charset=utf-8');
        assert.deepEqual(Object.keys(request.body),['$json']);
        for (const v of Object.values(request.body.$json)) {
          if (typeof v === 'object') dynamic.push(v.$value);
        }
      } else assert.equal(request.body,undefined);
      if (name==='tool-daily' && request.url.startsWith('https://zh.wikipedia.org/')) {
        headers.push('Accept-Language');
        assert.equal(request.headers['Accept-Language'],'zh-CN');
      }
      assert.deepEqual(Object.keys(request.headers).sort(),headers.sort());
      assert.deepEqual(dynamic.sort(),inputs.map(i=>i.id).sort());
      assert.ok(inputs.every(i=>i.required));
      assert.equal(output.type,'components');
      assert.equal(output.empty.component,'empty');
    }
  }
});

test('Steam and Epic tools keep permanent games, discounts and promotions separate',() => {
  const [popular,search,giveaways]=load('tool-steam').catalog().tools.map(t=>t.recipe);
  for (const recipe of [popular,search,giveaways]) {
    const query=new URL(recipe.request.url).searchParams;
    assert.equal(query.get('category1'),'998');
    assert.equal(query.get('maxprice'),'free');
    assert.equal(recipe.extract.each,true);
    assert.match(recipe.extract.rule,/\/app\//);
  }
  assert.equal(search.extract.rule,popular.extract.rule);
  assert.match(search.extract.rule,/discount_final_price\.free/);
  assert.match(giveaways.extract.rule,/data-discount="100"/);
  assert.match(giveaways.extract.rule,/data-price-final="0"/);
  const epic=load('tool-epic').catalog().tools[0].recipe;
  const rules=epic.output.components.find(rule=>rule.path==='$.data.Catalog.searchStore.elements').components;
  for (const path of ['$.promotions.promotionalOffers','$.promotions.upcomingPromotionalOffers']) {
    const period=rules.find(r=>r.path===path).components[0].components;
    assert.deepEqual(period.map(p=>p.path),['$.discountSetting.discountPercentage','$.startDate','$.endDate']);
    assert.equal(period[0].equals,0);
  }
  assert.ok(rules.some(r=>r.bind?.text?.default==='暂无本期活动'));
});

test('library update keeps existing tool IDs and the bounded title and author searches',() => {
  const {tools}=load('tool-query').catalog();
  assert.deepEqual(tools.slice(0,4).map(t=>t.id),['city','weather','exchange','isbn']);
  for (const key of ['title','author']) {
    const recipe=tools.find(t=>t.id==='book-'+key).recipe;
    const url=new URL(recipe.request.url);
    assert.equal(url.hostname,'openlibrary.org');
    assert.equal(url.searchParams.get(key),'{term}');
    assert.equal(url.searchParams.get('limit'),'5');
    assert.ok(recipe.output.components[0].components.some(c=>c.path==='$.key'));
  }
});

function recipes(name) {
  return Object.fromEntries(load('tool-'+name).catalog().tools.map(({id,recipe})=>[id,recipe]));
}

test('public rankings select main titles and keep each time window distinct', () => {
  const tabs=recipes('baidutop');
  assert.deepEqual(Object.keys(tabs),['realtime','new_entertainment','livelihood','finance',
    'sports','internation_news','novel','movie','teleplay']);
  for (const [tab,r] of Object.entries(tabs)) {
    assert.equal(new URL(r.request.url).searchParams.get('tab'),tab);
    assert.equal(r.extract.attr,'text');
    assert.ok(r.extract.each);
    assert.equal(r.extract.rule,['novel','movie','teleplay'].includes(tab)
      ? 'a[data-category-rank-body] [data-category-rank-title]' : 'a[data-rank-body] [data-rank-title-text]');
    assert.equal(r.output.components[0].url,r.request.url);
  }
  const news=recipes('headlines');
  assert.match(news.hot.extract.rule,/tab=daily/);
  assert.match(news.topics.extract.rule,/\[data-id\] >/);
  assert.match(news.zhihudaily.extract.rule,/story/);
  for (const id of ['ai','tech','finance','medical','car'])
    assert.equal(new URL(news[id].request.url).pathname,'/news/'+id);
  const hot=recipes('hotlist');
  for (const since of ['daily','weekly','monthly']) {
    const r=hot['github-'+since];
    assert.equal(new URL(r.request.url).searchParams.get('since'),since);
    assert.equal(r.extract.attr,'href');
    assert.match(r.extract.rule,/h2 a\[href\]/);
  }
  for (const type of ['free','paid'])
    assert.ok(hot['apps-'+type].request.url.endsWith('/cn/apps/top-'+type+'/50/apps.json'));
  assert.equal(new URL(hot.hn.request.url).searchParams.get('tags'),'front_page');
});

test('coupon scopes keep hard caps, separate third-party deals, and never submit orders', () => {
  const xb=recipes('xianbao');
  const windows=Object.entries(xb).filter(([id])=>id.startsWith('rank-'));
  assert.deepEqual(windows.map(([,r])=>Number(new URL(r.request.url).searchParams.get('limit'))),
    [30,50,50,100,100,100,300,300,300,300,300,300,300]);
  for (const [id,r] of windows) {
    const url=new URL(r.request.url);
    assert.equal(url.searchParams.get('act'),id.slice(5));
    assert.equal(url.pathname,'/api/v1/rank');
    const [note,card]=r.output.components;
    assert.match(note.text,/抽奖/);
    assert.equal(card.path,'$.data.items');
    assert.ok(card.components.some(f=>f.path==='$.url'));
    assert.ok(Number(url.searchParams.get('limit'))*(card.components.length+1)+1<=2000);
  }
  assert.equal(new URL(xb.shopping.request.url).searchParams.get('cate'),'haodan');
  assert.ok(xb.shopping.output.components[1].components.some(c=>c.path==='$.price'));
  assert.match(xb.budget.request.url,/mip=\{low\}&mxp=\{high\}/);
  assert.match(xb.price.request.url,/price\?id=\{aid\}/);
  const radar=recipes('huibao');
  for (const [id,r] of Object.entries(radar)) {
    const args=r.request.body.$json;
    if (id==='details') assert.deepEqual(args,{deal_id:{$value:'deal'}});
    else {
      assert.deepEqual(args,id==='find'?{keyword:{$value:'term'},limit:10}:{topic:id,limit:10});
      assert.match(r.output.components[0].text,/抽奖/);
    }
    assert.doesNotMatch(JSON.stringify(r.output),/visibility_expires_at/);
  }
  const ai=recipes('aiwelfare');
  assert.equal(new URL(ai.zero.request.url).searchParams.get('requirement'),'zero');
  assert.equal(ai.more.request.url,ai.nopay.request.url+'&offset={offset}');
  assert.match(ai.ending.request.url,/status=ending/);
  assert.ok(ai.details.output.components.some(c=>c.path==='$.offer.evidence.url'));
});

test('image bindings use the containing object on both engines, not a scalar JSON root', () => {
  for (const [name,id,path] of [
    ['hotlist','apps-free','$.artworkUrl100'],['hotlist','apps-paid','$.artworkUrl100'],
    ['xianbao','life','$.icon'],
    ['daily','english','$.picture'],['daily','archive','$.picture']
  ]) {
    const rules=recipes(name)[id].output.components;
    const images=rules.flatMap(rule=>rule.components || [rule]).filter(c=>c.component==='image');
    assert.equal(images.length,1);
    assert.equal(images[0].path,'$');
    assert.equal(images[0].bind.src,path);
  }
});

test('daily cards keep attributions, the actual sentence date, and Chinese event names', () => {
  const day=recipes('daily');
  for (const r of [day.poem,day.farewell]) {
    assert.deepEqual(r.output.components.slice(0,3).map(c=>c.path),['$.content','$.origin','$.author']);
    assert.equal(r.output.components.at(-1).url,'https://gushi.ci/');
  }
  assert.equal(new URL(day.quote.request.url).searchParams.get('c'),'k');
  assert.equal(new URL(day.verse.request.url).searchParams.get('c'),'i');
  assert.equal(day.archive.request.url,day.english.request.url+'?date={date}');
  assert.equal(day.archive.output.components[0].path,'$.dateline');
  assert.equal(day.history.request.headers['Accept-Language'],'zh-CN');
  assert.match(day.history.request.url,/selected\/\{month\}\/\{day\}$/);
  assert.match(day.lunar.output.components[0].text,/有效公历日期/);
  assert.doesNotMatch(JSON.stringify(day),/\$\.tts|\$\.fenxiang_img/);
});

test('discount feeds keep each article cover, even across groups, and refuse unlisted images',async()=>{
  const sources={
    apprcn:['free.apprcn.com','freeapp.macapp8.com','content:encoded'],
    'apprcn-net':['free.apprcn.com','freeapp.macapp8.com','content:encoded'],
    gotd:['www.giveawayoftheday.com','giveawayoftheday.com','description'],
    'gotd-games':['game.giveawayoftheday.com','giveawayoftheday.com','description'],
    hotuk:['www.hotukdeals.com','images.hotukdeals.com','media']
  };
  const feedIds=load('rss-deals').feeds().feeds.map(f=>f.id);
  for (const [feedId,[site,host,type]] of Object.entries(sources)) {
    assert.ok(feedIds.includes(feedId));
    const row=(id,url)=>'<item><title>优惠 '+id+'</title><link>https://'+site+'/'+id+'</link>'+
      (type==='media' ? '<media:content medium="image" url="'+url+'"/>' :
        '<'+type+'><![CDATA[<img src="'+url+'">活动]]></'+type+'>')+'</item>';
    const cover='https://'+host+'/cover.webp';
    const plugin=load('rss-deals',rss(row(1,cover)+row(2,'https://'+host+'.invalid/fake.png')+row(1,cover)));
    const {items}=await plugin.articles({feedId});
    assert.deepEqual(items.map(r=>r.cover),[cover,'']);
    assert.equal((await plugin.article({feedId,id:items[0].id})).cover,cover);
    assert.equal((await plugin.articles({feedId,page:2})).items.length,0);
  }
  assert.ok(['ai-welfare','free-resources','v2-free'].every(id=>feedIds.includes(id)));
  await assert.rejects(load('rss-deals','<!DOCTYPE rss>'+rss('')).articles({feedId:'apprcn'}),{code:'E_PARSE'});
});

test('game giveaways return the official attribution page, distinguish empty lists and reject unrelated results',async()=>{
  const feedId='gp-all';
  const good={id:123,title:'Game',status:'Active',type:'Game',platforms:'PC',end_date:'N/A',
    published_date:'2026-12-24 10:00:00',gamerpower_url:'https://www.gamerpower.com/free-123',
    open_giveaway_url:'https://www.gamerpower.com/open/free-123',thumbnail:'https://www.gamerpower.com/thumb.jpg'};
  const plugin=load('rss-gameoffers',[good,good,{...good,id:456,type:'Loot'},{...good,id:2,status:'Expired'},
    {...good,id:99,gamerpower_url:'https://www.gamerpower.com.invalid/'},{...good,id:4,thumbnail:'http://example.invalid/bad'}]);
  const result=await plugin.articles({feedId});
  assert.deepEqual(result.items.map(r=>r.id),['gp-all:123','gp-all:4']);
  const row=await plugin.article({feedId,id:'gp-all:123'});
  assert.equal(row.cover,good.thumbnail);
  assert.equal(result.items[1].cover,'');
  assert.equal(row.link,good.gamerpower_url);
  assert.match(row.content,/截止　未说明/);
  assert.equal((await plugin.articles({feedId,query:'missing'})).items.length,0);
  const empty=load('rss-gameoffers',{status:0,status_message:'No active giveaways available at the moment'},201);
  assert.deepEqual((await empty.articles({feedId:'gp-steam'})).items,[]);
  await assert.rejects(empty.articles({feedId:'steam-prices'}),{code:'E_HTTP'});
  await assert.rejects(load('rss-gameoffers',{},201).articles({feedId}),{code:'E_PARSE'});
  await assert.rejects(load('rss-gameoffers','<html>').articles({feedId}),{code:'E_PARSE'});
  await assert.rejects(load('rss-gameoffers',{},429).articles({feedId}),{code:'E_RATE_LIMIT'});
  await assert.rejects(plugin.articles({feedId:'unknown'}),{code:'E_NOT_FOUND'});
});

test('Steam discounts use the exact encoded CheapShark redirect and USD price, never a fabricated free label',async()=>{
  const deal={title:'Sample',dealID:'abc%2FDEF%3D',salePrice:'4.99',normalPrice:'10.99',
    isOnSale:'1',storeID:'1',lastChange:1797191100,thumb:'https://shared.fastly.steamstatic.com/cover.jpg'};
  const p=load('rss-gameoffers',[deal,{...deal,dealID:'aa&bad=1'},{...deal,dealID:'f',storeID:3},
    {...deal,dealID:'abc',salePrice:null},{...deal,dealID:'off',isOnSale:'0'}]);
  const {items}=await p.articles({feedId:'steam-prices'});
  assert.equal(items.length,1);
  assert.equal(items[0].link,'https://www.cheapshark.com/redirect?dealID=abc%2FDEF%3D');
  assert.equal(items[0].publishedAtMs,1797191100000);
  assert.match(items[0].content,/4\.99 美元/);
  assert.doesNotMatch(items[0].content,/免费|赠送/);
  assert.equal(items[0].cover,deal.thumb);
});
