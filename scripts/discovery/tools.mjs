// Keep the recipes declarative so the same package runs on desktop and Android.
const input = (id, label, placeholder) => ({id, type:'textField', label, placeholder, required:true, action:'execute'});
const field = (key, title) => ({component:'card', title, path:'$.' + key, data:true});
const label = (key, equals, text) => ({component:'text', path:'$.' + key, equals, text});
const picture = (path, src, alt) => ({component:'image', path, bind:{src}, alt});
const card = (path, title, components) => ({component:'card', path, bind:{title}, components, data:true});
const note = text => ({component:'text', text});
const ua = 'YingchuanSources/1.0 (+https://github.com/yingchuan-media/yingchuan-sources)';

function query(id, name, description, url, inputs, components, options = {}) {
  const {css, empty = '请检查关键词或稍后重试。'} = options;
  const headers = {Accept:css ? 'text/html' : 'application/json', 'User-Agent':ua};
  return {id, name, description, mode:'recipe', featured:true, recipe:{
    inputs, request:{method:'GET', url, headers, responseType:css ? 'text' : 'json', timeoutMs:20000, retries:0},
    extract:css ? {type:'css', rule:css, attr:'text', each:true} : {type:'jsonpath',rule:'$'},
    output:{type:'components', components, empty:{component:'empty', title:'暂无结果', text:empty}}
  }};
}

const steamSearch = 'https://store.steampowered.com/search/?category1=998&maxprice=free&l=schinese&cc=cn';
const steamRow = 'a.search_result_row[href*="/app/"]';
const f2p = {css:steamRow + ':has(.discount_final_price.free):not(:has(.discount_pct)) .title'};
const titles = [{component:'card',path:'$',data:true}];
const steam = {
  key:'steam', name:'Steam 免费游戏查询', category:'Steam 游戏',
  description:'浏览中国区免费游玩游戏、按名称搜索，或查看限时减免 100% 的游戏。仅显示商店首屏中标为免费的游戏本体。',
  items:[
    query('popular','Steam 免费游玩','中国区首屏的免费游戏，可能含游戏内购买。',steamSearch,[],titles,f2p),
    query('search','搜索 Steam 免费游戏','输入游戏名，按免费游玩标记筛选首屏。试用版、付费游戏和 DLC 不列出。',
      steamSearch + '&term={term}',[input('term','游戏名','Dota')],titles,f2p),
    query('giveaways','Steam 限时全免','仅列出中国区优惠首屏中折扣 100% 且现价为零的游戏。实际领取条件以商店为准。',
      steamSearch + '&specials=1',[],titles,{
        css:steamRow + ':has(.discount_block[data-discount="100"][data-price-final="0"]) .title',
        empty:'当前搜索页没有符合条件的限时全免游戏。'
      })
  ]
};

function epicSchedule(url,media) {
  const period = (key,title) => ({
    component:'column', path:'$.promotions.' + key, components:[{
      component:'column', path:'$.promotionalOffers', components:[
        {component:'heading', path:'$.discountSetting.discountPercentage', equals:0, text:title},
        field('startDate','开始时间（UTC）'), field('endDate','结束时间（UTC）')
      ]
    }]
  });
  return {
    key:'epic', name:'Epic 免费游戏查询', category:'Epic 游戏商城',
    description:'查看中国区 Epic 免费游戏活动和下期预告，按活动时段区分。未开始的优惠需等到开放后领取。',
    media,
    items:[query('schedule','Epic 本期限免与下期预告','活动时间为 UTC，北京时间需加 8 小时。请在商城确认实际价格和领取条件。',
      url,[],[
        note('Epic 游戏商城 · 中国区\n请核对活动时间，未公布时段的项目不计入限免。\nhttps://store.epicgames.com/zh-CN/free-games'),
        card('$.data.Catalog.searchStore.elements','$.title',[
          picture('$.keyImages[0]','$.url','游戏封面'),
          period('promotionalOffers','本期活动'),period('upcomingPromotionalOffers','下期预告'),
          {component:'card',title:'本期截止（UTC）',bind:{text:{
            path:'$.promotions.promotionalOffers[0].promotionalOffers[0].endDate',default:'暂无本期活动'
          }}},
          field('productSlug','商店商品路径')
        ]),
        note('另见 Epic 常驻免费榜单\nhttps://store.epicgames.com/collection/top-free-to-play?lang=zh-CN')
      ],{empty:'当前没有公布的免费游戏安排。'})]
  };
}

const github = {
  key:'github', name:'GitHub 版本查询', category:'开源软件',
  description:'按公开仓库查看最新正式版本和最近发布记录，区分正式版与预发布版，附发布页链接。',
  items:['latest','recent'].map((kind,i) => {
    const fields = [field('tag_name','版本标签'),field('name','发布名称'),
      label('prerelease',true,'预发布版'),label('prerelease',false,'正式版'),
      field('published_at','发布时间（UTC）'),field('html_url','GitHub 发布页')];
    return query(kind, i ? '最近发布记录' : '最新正式版本',
      i ? '查看最近 10 条公开发布，可能包含预发布版。' : '仅查最新正式发布。没有正式版、仓库不存在或未公开时可能返回 404。',
      'https://api.github.com/repos/{owner}/{repo}/releases' + (i ? '?per_page=10' : '/latest'),
      [input('owner','所有者','microsoft'),input('repo','仓库名','PowerToys')],
      i ? [card('$','$.tag_name',fields.slice(1))] : fields);
  })
};

const tvFields = [field('id','剧集编号'),picture('$.image','$.medium','剧集海报'),
  field('premiered','首播日期'),field('language','语言'),field('status','播出状态'),field('url','TVmaze 资料页')];
const tvmaze = {
  key:'tvmaze', name:'TVmaze 追剧日历', category:'剧集资料',
  description:'搜索剧名，按编号查看下一集的播出日期与台站时间。TVmaze 数据按 CC BY-SA 提供，中文无结果时可用原名。',
  media:['static.tvmaze.com'],
  items:[
    query('search','剧名查编号','同名作品请对照首播日期和语言。中文无结果时可尝试原名。',
      'https://api.tvmaze.com/search/shows?q={name}',[input('name','剧名','三体 / Sherlock')],
      [{component:'column',path:'$',components:[card('$.show','$.name',tvFields)]},note('数据来自 TVmaze · CC BY-SA')]),
    query('next','下一集播出时间','输入 TVmaze 剧集编号。日期和时间沿用原播出地区，未定档时没有下一集时间。',
      'https://api.tvmaze.com/shows/{id}?embed=nextepisode',[input('id','剧集编号','83')],
      [field('name','剧名'), ...tvFields, label('status','Ended','已完结'),
        {component:'column',path:'$._embedded.nextepisode',components:[
          field('season','季'),field('number','集'),field('name','下一集名称'),
          field('airdate','播出日期'),field('airtime','当地时间'),field('airstamp','带时区的播出时间'),
          field('url','下一集资料页')
        ]},note('数据来自 TVmaze · CC BY-SA。没有下一集信息时请以原站公布为准。')])
  ]
};

const wikipedia = {
  key:'wikipedia', name:'中文维基百科', category:'百科查询',
  description:'按关键词查找中文维基百科条目，返回前 10 个页面的标题、编号和原文链接。',
  items:[query('search','百科条目查询','可查人物、作品与主题。网络可用性取决于所在地区。',
    'https://zh.wikipedia.org/w/api.php?action=query&format=json&formatversion=2&generator=search&gsrsearch={word}&gsrlimit=10&gsrnamespace=0&prop=info&inprop=url&utf8=1',
    [input('word','关键词','刘慈欣')],[card('$.query.pages','$.title',[field('pageid','页面编号'),field('fullurl','维基百科原文')])])]
};

const developer = {
  key:'devsearch', name:'Stack Overflow 与 Hacker News', category:'技术检索',
  description:'按关键词查找 Stack Overflow 问题及 Hacker News 相关文章。展示标题、互动数据与来源。',
  items:[
    query('stackoverflow','Stack Overflow 问题搜索','按相关性查看前 10 个问题，显示回答数和原文。',
      'https://api.stackexchange.com/2.3/search/advanced?order=desc&sort=relevance&q={term}&site=stackoverflow&pagesize=10',
      [input('term','关键词','Flutter')],[card('$.items','$.title',[
        field('owner.display_name','提问者'),field('answer_count','回答数'),label('is_answered',true,'已有有效回答'),
        label('is_answered',false,'尚无有效回答'),field('link','Stack Overflow 原文')
      ])]),
    query('hn','Hacker News 文章搜索','通过 Algolia 查询相关度较高的前 10 篇文章，外部链接由社区用户提交。',
      'https://hn.algolia.com/api/v1/search?query={term}&tags=story&hitsPerPage=10',
      [input('term','关键词','Rust')],[card('$.hits','$.title',[
        field('author','提交者'),field('points','得分'),field('num_comments','评论数'),field('created_at','发布时间'),
        field('objectID','Hacker News 讨论编号'),field('url','原文地址')
      ])])
  ]
};

const appstore = {
  key:'appstore', name:'App Store 应用查询', category:'应用资料',
  description:'查询中国区 App Store 中的 iPhone 应用版本、开发者、更新时间和商店链接。',
  items:[query('software','应用版本查询','按应用名称查看中国区至多 10 条结果。仅展示文字资料，价格与可用性以商店为准。',
    'https://itunes.apple.com/search?term={term}&country=cn&entity=software&limit=10',
    [input('term','应用名','VLC')],[card('$.results','$.trackName',[
      field('artistName','开发者'),field('version','当前版本'),field('currentVersionReleaseDate','更新时间'),
      field('minimumOsVersion','最低系统版本'),field('formattedPrice','商店标价'),field('trackViewUrl','App Store 链接')
    ])])]
};

export function tools(epicUrl,epicMedia) {
  return [steam, epicSchedule(epicUrl,epicMedia), github, tvmaze, wikipedia, developer, appstore];
}
