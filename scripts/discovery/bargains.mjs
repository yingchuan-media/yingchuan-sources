import {card, field, input, label, note, picture, query} from './recipe.mjs';

const xb = 'https://new.xianbao.fun/api/v1/';
// The rank endpoint has a different upper limit for each window.
const windows = [
  ['yixiaoshi','1 小时',30], ['sanxiaoshi','3 小时',50], ['liuxiaoshi','6 小时',50],
  ['shierxiaoshi','12 小时',100], ['ershisixiaoshi','24 小时',100], ['sishibaxiaoshi','48 小时',100],
  ['jintian','今天',300], ['zuotian','昨天',300], ['qiantian','前天',300],
  ['santian','3 天',300], ['wutian','5 天',300], ['qitian','7 天',300], ['shiwutian','15 天',300]
];
const caution = note('线报酷 · 按原站顺序展示。免单可能需要抽奖、返现或完成任务。活动资格、有效期与实付金额请以原文为准。');
const origin = [field('category.name','栏目'),field('published_text','发布时间'),field('url','线报原文')];
const xbRows = fields => [caution,card('$.data.items','$.title',[...fields,...origin])];
const keyword = input('term','关键词','咖啡、话费或消费券');
const priced = xbRows([field('price','参考价（元）'),field('id','线报编号')]);
const lifeMedia = ['img.jutuike.com','p0.meituan.net','p1.meituan.net'];

const xianbao = {
  key:'xianbao', name:'线报酷优惠榜', category:'优惠线报',
  description:'按 13 个时间段浏览热门线报，查询关键词、价格区间、生活权益和好单。优惠条件与活动时间以原站为准。',
  media:lifeMedia,
  items:[
    ...windows.map(([act,title,limit])=>query('rank-'+act,title+'热榜',
      '线报酷按热度排序，显示前 '+limit+' 条。可能包含已结束的活动。',
      xb+'rank?act='+act+'&limit='+limit,[],xbRows([field('comments','评论数')]),
      {empty:'这个时间段暂时没有上榜的线报。'})),
    query('search','优惠线报搜索','关键词发送至线报酷。按原站顺序查看前 20 条，未注明价格的条目不代表免费。',
      xb+'search?q={term}&limit=20',[keyword],priced),
    query('budget','按价格区间查优惠','以元为单位。仅查看有标价的前 20 条，起价不应大于上限。',
      xb+'search?q={term}&mip={low}&mxp={high}&limit=20',
      [input('term','商品名','耳机'),input('low','最低价（元）','50'),input('high','最高价（元）','200')],priced),
    query('price','按线报编号查价格','仅支持好单与微博线报，价格比较可能按件、重量或容量折算。',
      xb+'price?id={aid}',[input('aid','线报编号','请输入数字编号')],[
        field('data.article.title','商品'),field('data.verdict_label','线报酷价格判断'),
        field('data.price.current','本条参考总价（元）'),field('data.price.basis_label','比较口径'),
        field('data.price.sample_days','采样天数'),field('data.price.sample_points','采样点数'),
        field('data.article.url','线报原文')
      ],{empty:'这条线报暂时没有可用的价格记录。'}),
    query('life','生活权益','原站前 100 项。短链接可能含推广或需要打开其他应用，请自行核对域名与条件。',
      xb+'shenghuo?pageSize=100&with_cates=1',[],[
        note('活动窗口由线报酷提供。实际是否能领取，以对应平台显示为准。'),
        card('$.data.items','$.act_name',[
          picture('$','$.icon','平台图标'),field('cate_name','分类'),field('desc','说明'),
          field('start_date','开始日期'),field('end_date','结束日期'),field('h5','活动入口（可能含推广）')
        ])
      ]),
    query('shopping','好单特惠','查看线报酷好单频道的最新 20 条记录。可复制线报编号查价格。',xb+'feed?cate=haodan&limit=20',[],priced)
  ]
};

const ai = 'https://ai-yangmao.com/api/agent/';
const aiListing = [
  note('AI 羊毛牧场 · 展示公开摘要。注册、地区、会员、绑卡等条件须另查详情。未列截止日期的活动也可能结束。'),
  label('degraded',true,'来源正在降级，可能是旧数据。'),
  label('coverageDegraded',true,'来源覆盖不完整，请稍后再查。'),
  card('$.offers','$.title',[
    field('platform','平台'),field('valueText','权益说明'),
    label('eligibility.status','unknown','需进一步核对资格'),
    label('claimMethod','app','需使用应用'),label('claimMethod','signup','需注册'),
    label('claimMethod','member','有会员条件'),label('claimMethod','form','需申请'),
    label('claimMethod','code','需兑换码'),label('claimMethod','auto','平台自动发放'),
    field('claimEnd','截止日期'),field('sourceTz','活动时区'),field('link','活动页'),field('id','权益编号')
  ]),
  {component:'card',title:'下一页偏移量',path:'$.nextOffset'}
];
const aiFilter = ai+'search?status=claimable&requirement=nopay&sort=end&limit=50';
const aiOffers = {
  key:'aiwelfare', name:'AI 羊毛与免费额度', category:'AI 权益',
  description:'查看 AI 羊毛牧场的免付费权益、即将截止的活动和原始依据。只查询公开信息，不代领或收集个人资格。',
  items:[
    query('zero','低门槛权益','原站 zero 筛选，按新增时间取前 50 项，仍可能要求安装或注册。',
      ai+'search?requirement=zero&status=claimable&sort=new&limit=50',[],aiListing),
    query('nopay','免付费权益','按截止时间排列，每次最多 50 项。有下一页时可复制偏移量继续查。',
      aiFilter,[],aiListing),
    query('more','继续查免付费权益','填入上次查询给出的下一页偏移量。',
      aiFilter+'&offset={offset}',[input('offset','下一页偏移量','使用来源返回值')],aiListing),
    query('ending','即将截止','原站标为即将结束的免付费活动，最多 50 项。',
      ai+'search?status=ending&requirement=nopay&limit=50',[],aiListing,{empty:'目前没有符合条件的临期活动。'}),
    query('find','搜索 AI 权益','向 AI 羊毛牧场发送关键词，返回最多 20 条免付费活动摘要。',
      ai+'search?status=claimable&requirement=nopay&q={term}&limit=20',[input('term','平台或关键词','Claude')],aiListing),
    query('details','权益详情与原始依据','请粘贴完整权益编号。下列步骤为来源提供的信息，需自行确认资格和活动时效。',
      ai+'offers/{offer}',[input('offer','权益编号','从权益摘要中复制')],[
        field('offer.title','活动'),field('offer.platform','平台'),field('offer.valueText','权益说明'),
        field('offer.membershipRequirement','会员条件'),field('offer.creditValidity','额度有效期'),
        field('offer.claimEnd','截止日期'),field('offer.sourceTz','活动时区'),
        field('offer.steps','活动步骤'),field('offer.evidence.url','原始依据'),field('offer.link','AI 羊毛牧场')
      ])
  ]
};

const radar = 'https://agent.hbradar.ran9lab.com/api/v1/public/';
const topics = {
  coffee:'咖啡奶茶',telecom:'话费流量',local_coupons:'地方消费券',redpackets:'平台红包',
  bank:'银行支付',ai:'AI 权益',ecommerce:'电商线报'
};
const radarRows = [
  note('惠报雷达 · 摘要可能省略条件，标为免费或免单的活动也可能需要抽奖。请复制活动编号核实详情。'),
  card('$.data.items','$.title',[
    field('summary','活动摘要'),field('display_price_text','显示价格'),
    {component:'card',path:'$.tags',title:'原站标签',each:false,separator:' · '},
    field('published_at','发布时间'),field('deal_id','活动编号')
  ])
];
const huibao = {
  key:'huibao', name:'惠报雷达优惠查询', category:'生活优惠',
  description:'按茶咖、话费、消费券、红包、银行支付、AI 和电商专题查询。可查活动说明，注意区分抽奖和直接领取。',
  items:[
    ...Object.entries(topics).map(([topic,name])=>query(topic,name+'优惠','按惠报雷达专题返回前 10 条摘要。',
      radar+'search_deals',[],radarRows,{json:{topic,limit:10}})),
    query('find','搜索惠报雷达','关键词发送至惠报雷达，显示前 10 条摘要。请勿输入个人资料。',
      radar+'search_deals',[keyword],radarRows,{json:{keyword:{$value:'term'},limit:10}}),
    query('details','核对优惠详情','输入惠报雷达活动编号。以主办方公布的活动条件为准，部分商品可能包含推广。',
      radar+'get_deal',[input('deal','活动编号','从摘要中复制')],[
        field('data.deal.title','活动'),field('data.deal.facts.mechanism.text','参与方式'),
        field('data.deal.facts.region.text','适用地区'),field('data.deal.facts.eligibility.text','参与条件'),
        field('data.deal.content_text','原文说明'),field('data.deal.published_at','发布时间'),
        label('data.deal.content_complete',false,'来源标记为信息不完整，请核对活动原文。'),
        note('惠报雷达专题与原文入口\nhttps://hbradar.ran9lab.com/')
      ],{json:{deal_id:{$value:'deal'}}})
  ]
};

export const bargains = [xianbao, aiOffers, huibao];
