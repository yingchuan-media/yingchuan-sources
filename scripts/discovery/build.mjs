// Run with node scripts/discovery/build.mjs [--check]. No network access.
import {createHash} from 'node:crypto';
import {readFileSync, writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {tools} from './tools.mjs';

const base = 'https://raw.githubusercontent.com/yingchuan-media/yingchuan-sources/v2/';
const folder = new URL('../../extensions/', import.meta.url);
const read = file => readFileSync(new URL(file, import.meta.url), 'utf8').replaceAll('\r\n','\n').trimEnd();
const feed = (id, name, groupId, url, format = 'rss', site = new URL(url).hostname) =>
  ({id, name, groupId, url, format, site});
const steam = 'https://store.steampowered.com/';
const epic = 'https://store-site-backend-static.ak.epicgames.com/freeGamesPromotions?locale=zh-CN&country=CN&allowCountries=CN';
const epicMedia = ['cdn1.epicgames.com','cdn2.epicgames.com','cdn3.epicgames.com','cdn4.epicgames.com','cdn1-epicgames-1251447533.file.myqcloud.com'];
const steamMedia = ['clan.fastly.steamstatic.com','clan.akamai.steamstatic.com','shared.fastly.steamstatic.com','shared.akamai.steamstatic.com','shared.cloudflare.steamstatic.com'];
const readings = [
  {
    key:'cinema', version:'1.0.1', name:'1905 电影网影片库', description:'最近更新的影片资料、简介和原站链接。资料更新时间与上映日期可能不同。',
    groups:{film:'电影资料'}, feeds:[feed('film','1905 影片库更新','film','https://www.1905.com/rss.php?rssid=73')]
  },
  {
    key:'techplus', version:'1.0.1', name:'科技与开发者社区', description:'博客园首页与新闻、钛媒体、量子位和 Hacker News 讨论。订阅摘要附原站入口。',
    groups:{tech:'科技与产业', dev:'开发者社区'},
    feeds:[
      feed('tmt','钛媒体','tech','https://www.tmtpost.com/rss.xml','firstImage'),
      feed('qbit','量子位','tech','https://www.qbitai.com/feed'),
      feed('cn-home','博客园首页','dev','https://feed.cnblogs.com/blog/sitehome/rss','atom','www.cnblogs.com'),
      feed('cn-news','博客园新闻','dev','https://feed.cnblogs.com/news/rss','rss','news.cnblogs.com'),
      feed('hn','Hacker News','dev','https://news.ycombinator.com/rss','discussion')
    ], media:['images.tmtpost.com']
  },
  {
    key:'games', version:'1.0.1', name:'Steam 与 Epic 游戏动态', description:'Steam 新闻、Dota 2 与 CS2 公告，另有 Steam 免费游玩精选和 Epic 限免日程。商店采用中国区公开数据，领取以商店为准。',
    groups:{free:'免费游戏', news:'游戏公告'},
    feeds:[
      feed('steam-free','Steam 免费游玩精选','free',steam+'search/results/?category1=998&maxprice=free&l=schinese&cc=cn&start=0&count=50&infinite=1','steam'),
      feed('epic','Epic 限免日程','free',epic,'epic','store.epicgames.com'),
      feed('steam-main','Steam 新闻','news',steam+'feeds/news/?l=schinese','news'),
      feed('steam-570','Dota 2 公告','news',steam+'feeds/news/app/570/?l=schinese','news'),
      feed('steam-730','CS2 公告','news',steam+'feeds/news/app/730/?l=schinese','news')
    ], media:[...steamMedia,...epicMedia]
  },
  {
    key:'deals', version:'1.0.1', name:'软件限免与优惠资讯', description:'反斗限免、免费资源网络社群、AI 羊毛牧场、V2EX 免费赠送，以及海外软件与英国优惠。历史记录可能过期，付费折扣和试用请看原文。',
    groups:{resources:'中文限免与资源', overseas:'海外优惠'},
    feeds:[
      feed('apprcn','反斗限免','resources','https://free.apprcn.com/feed/','firstImage'),
      feed('apprcn-net','反斗限免网络工具','resources','https://free.apprcn.com/category/net/feed/','firstImage'),
      feed('ai-welfare','AI 羊毛牧场','resources','https://ai-yangmao.com/rss.xml'),
      feed('free-resources','免费资源网络社群','resources','https://free.com.tw/feed/'),
      feed('v2-free','V2EX 免费赠送','resources','https://www.v2ex.com/feed/free.xml','atom'),
      feed('gotd','Giveaway of the Day 软件限免','overseas','https://feeds.feedburner.com/giveawayoftheday/feed','summaryImage','www.giveawayoftheday.com'),
      feed('gotd-games','Game Giveaway of the Day','overseas','https://feeds.feedburner.com/GameGiveawayOfTheDay','summaryImage','game.giveawayoftheday.com'),
      feed('hotuk','HotUKDeals 英国热门优惠','overseas','https://www.hotukdeals.com/rss/trending','mediaImage')
    ], media:['freeapp.macapp8.com','giveawayoftheday.com','images.hotukdeals.com']
  },
  {
    key:'gameoffers', version:'1.0.1', name:'游戏赠送与折扣榜', description:'来自 GamerPower 的游戏本体赠送、CheapShark 的 Steam 美元折扣榜。不同平台和地区的领取条件以活动原文为准。',
    groups:{giveaway:'游戏赠送',price:'付费折扣'},
    feeds:[
      ...Object.entries({all:'热门游戏赠送',pc:'PC',steam:'Steam','epic-games-store':'Epic',gog:'GOG'}).map(([platform,name])=>
        feed('gp-'+platform,'GamerPower '+name,'giveaway','https://www.gamerpower.com/api/giveaways?'+
          (platform==='all'?'':'platform='+platform+'&')+'type=game&sort-by=popularity','giveaway')),
      feed('steam-prices','CheapShark Steam 美元折扣','price','https://www.cheapshark.com/api/1.0/deals?storeID=1&onSale=1&pageSize=20&sortBy=DealRating','prices')
    ], media:['www.gamerpower.com','shared.fastly.steamstatic.com','shared.akamai.steamstatic.com','shared.cloudflare.steamstatic.com','cdn.akamai.steamstatic.com','cdn.cloudflare.steamstatic.com','cdn.fastly.steamstatic.com','cdn.cheapshark.com']
  }
];

function makePackage(type, {key, name, description, media = [], version = '1.0.0'}, hosts, script) {
  const filename = type + '-' + key + '.ycplugin';
  const permissions = {http:[...new Set(hosts)], ...(media.length ? {media} : {})};
  const digest = createHash('sha256').update(script).digest('base64');
  const manifest = {
    schema:1, id:'com.yingchuan.' + type + '.' + key, name, version,
    author:{name:'YingChuan'}, description, type, adult:false, minAppVersion:'1.6', entry:'main.js',
    permissions, capabilities:type === 'rss' ? ['feeds','articles','article'] : ['catalog'],
    ...(type === 'tool' ? {toolApiVersion:1} : {}),
    integrity:{files:{'main.js':'sha256-' + digest}},
    update:{url:base + 'extensions/' + filename}
  };
  return [filename, JSON.stringify({manifest, files:{'main.js':script}}, null, 2) + '\n'];
}

export function build() {
  const packages = [];
  const api = read('reader-api.js');
  for (const entry of readings) {
    const groups = Object.entries(entry.groups).map(([id,name]) => ({id,name}));
    const parsers = {games:'games.js', deals:'deals.js', gameoffers:'offers.js'};
    const parser = parsers[entry.key];
    const code = ['const groups = ' + JSON.stringify(groups) + ';',
      'const sources = ' + JSON.stringify(entry.feeds) + ';',
      'const media = ' + JSON.stringify(entry.media || []) + ';',
      parser ? read(parser) : 'const parseFeed = fromXml;',
      ...(entry.key === 'gameoffers' ? [] : [read('reading.js')]),
      '', api, ''].join('\n');
    const hosts = entry.feeds.flatMap(f => [new URL(f.url).hostname, f.site]);
    packages.push(makePackage('rss', entry, hosts, code));
  }
  for (const entry of tools(epic, epicMedia)) {
    const catalog = {categories:[{id:entry.key, name:entry.category}], tools:entry.items.map(item => ({...item,category:entry.key}))};
    const code = 'export default {\n  catalog() {\n    return ' + JSON.stringify(catalog, null, 2).replaceAll('\n','\n    ') + ';\n  }\n};\n';
    packages.push(makePackage('tool', entry, entry.items.map(item => new URL(item.recipe.request.url).hostname), code));
  }
  return packages;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  for (const [name, data] of build()) {
    const file = new URL(name, folder);
    if (process.argv.includes('--check')) {
      if (readFileSync(file, 'utf8') !== data) throw new Error('Rebuild ' + name);
    } else {
      writeFileSync(file, data);
    }
  }
}
