import {card, field, picture, query} from './recipe.mjs';

const board = (id, name, url, css, scope, attr = 'text') =>
  query(id, name, scope, url, [], [
    {component:'link',title:name+' · 原站',url},
    {component:'card',path:'$',data:true}
  ], {css, attr, empty:'当前网页没有可展示的结果，可能是榜单为空或页面结构有变化。请到原站核对。'});

const baiduTabs = {
  realtime:'实时热搜',new_entertainment:'文娱榜',livelihood:'民生榜',finance:'财经榜',
  sports:'体育榜',internation_news:'国际榜',novel:'小说榜',movie:'电影榜',teleplay:'电视剧榜'
};
const baidu = {
  key:'baidutop', name:'百度热搜榜', category:'百度热搜',
  description:'按官网顺序浏览实时、文娱、民生、财经、体育、国际、小说、电影和电视剧九个榜单。仅列公开榜页标题，含原站置顶项。',
  items:Object.entries(baiduTabs).map(([tab,name])=>board(tab, '百度'+name,
    'https://top.baidu.com/board?tab='+tab,
    ['novel','movie','teleplay'].includes(tab)
      ? 'a[data-category-rank-body] [data-category-rank-title]'
      : 'a[data-rank-body] [data-rank-title-text]',
    '查看默认榜页的标题，顺序含原站置顶项。细分筛选和详情请到原站查看。'))
};

const tech = {
  key:'hotlist', name:'应用与开发热榜', category:'应用与开发',
  description:'查看中国区 App Store 免费和付费应用、GitHub 每日到每月趋势、Hacker News 首页热门讨论。',
  media:['is1-ssl.mzstatic.com','is2-ssl.mzstatic.com','is3-ssl.mzstatic.com','is4-ssl.mzstatic.com','is5-ssl.mzstatic.com'],
  items:[
    ...['free','paid'].map((type,index)=>query('apps-'+type,'App Store '+(index?'付费':'免费')+'榜',
      '中国区前 50 项。免费排行包括长期免费应用，可能含内购，实际价格请到商店核对。',
      'https://rss.marketingtools.apple.com/api/v2/cn/apps/top-'+type+'/50/apps.json',[],[
        {component:'card',title:'榜单更新时间',path:'$.feed.updated'},
        card('$.feed.results','$.name',[
          picture('$','$.artworkUrl100','应用图标'),field('artistName','开发者'),field('url','App Store')
        ])
      ])),
    ...Object.entries({daily:'今日',weekly:'本周',monthly:'本月'}).map(([since,period])=>
      board('github-'+since,'GitHub '+period+'趋势','https://github.com/trending?since='+since,
        'article.Box-row h2 a[href]','依次列出公开仓库路径，可复制到 github.com 后打开。','href')),
    query('hn','Hacker News 热门','Algolia 首页标签下按相关性返回的前 30 项。原文地址来自用户提交。',
      'https://hn.algolia.com/api/v1/search?tags=front_page&hitsPerPage=30',[],[
        card('$.hits','$.title',[field('author','提交者'),field('points','得分'),field('num_comments','评论数'),
          field('objectID','讨论编号'),field('url','原文地址')])
      ])
  ]
};

const rd = 'https://readhub.cn/';
const news = {
  key:'headlines',name:'Readhub 热榜与知乎日报',category:'今日热点',
  description:'浏览 Readhub 24 小时热榜、热门话题、早报、AI 等五个资讯频道，以及知乎日报首页标题。仅展示标题和栏目入口。',
  items:[
    board('hot','Readhub 24 小时热榜',rd+'hot','ol a[href^="/topic/"][href*="tab=daily"]',
      '按 24 小时榜页当前顺序显示。仅含当天榜页。'),
    board('topics','Readhub 热门话题',rd,'main [data-id] > div > div > a[href^="/topic/"]',
      '查看首页主话题，不混入相关报道。'),
    board('daily','Readhub 每日早报',rd+'daily','main a[href^="/topic/"]','查看当期早报的话题标题。'),
    ...Object.entries({ai:'AI',tech:'科技动态',finance:'财经快讯',medical:'医疗产业',car:'汽车'}).map(([id,name])=>
      board(id,'Readhub '+name,rd+'news/'+id,'main article a[href][target="_blank"]','只列原站首屏加载的资讯标题。')),
    board('zhihudaily','知乎日报最新内容','https://daily.zhihu.com/','a.link-button[href^="/story/"] span.title',
      '按日报首页顺序列出文章标题，含此前日期发布的内容。')
  ]
};

export const trends = [baidu, tech, news];
