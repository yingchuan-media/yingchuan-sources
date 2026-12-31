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
      assert.equal(request.method,'GET');
      assert.equal(new URL(request.url).protocol,'https:');
      assert.ok(manifest.permissions.http.includes(new URL(request.url).hostname));
      assert.equal(request.retries,0);
      assert.deepEqual(Object.keys(request.headers).sort(),['Accept','User-Agent']);
      assert.deepEqual([...request.url.matchAll(/\{(\w+)\}/g)].map(m=>m[1]).sort(),inputs.map(i=>i.id).sort());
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
