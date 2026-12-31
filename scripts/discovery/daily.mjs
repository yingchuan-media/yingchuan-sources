import {card, field, input, note, picture, query} from './recipe.mjs';

const poem = [field('content','诗句'),field('origin','出处'),field('author','作者'),field('category','分类'),
  {component:'link',title:'古诗词 · 一言',url:'https://gushi.ci/'}];
const quote = [field('hitokoto','一言'),field('from_who','作者'),field('from','出处'),
  {component:'link',title:'内容来自一言',url:'https://hitokoto.cn/'}];
const english = [field('dateline','句子日期'),field('content','英文'),field('note','译文'),
  picture('$','$.picture','每日一句配图'),note('金山词霸 · 每日一句')];
const dateInput = {...input('date','公历日期','2027-01-01'),type:'date'};
const iciba = 'https://open.iciba.com/dsapi/';

export const daily = {
  key:'daily',name:'每日一言、诗词与英语',category:'每日小组件',
  description:'按需刷新古诗词和一言，阅读今日英语或往日双语例句，按日期查看历史事件和农历。以工具卡片展示。',
  media:['staticedu-wps-cache.iciba.com'],
  items:[
    query('poem','今日诗词','每次请求一条古诗文名句及作者、出处。','https://v1.jinrishici.com/all.json',[],poem),
    query('farewell','离别诗词','在抒情类离别主题下随机读一句。','https://v1.jinrishici.com/shuqing/libie.json',[],poem),
    query('quote','每日一言','从一言的哲学类随机读一句，出处由投稿者提供。','https://v1.hitokoto.cn/?c=k&encode=json',[],quote),
    query('verse','一言诗词','从一言的诗词分类随机抽取。','https://v1.hitokoto.cn/?c=i&encode=json',[],quote),
    query('english','今日英语','金山词霸每日一句。当日还未更新时，请按返回日期阅读。',iciba,[],english),
    query('archive','按日期查英语','输入有效的公历日期，例如 2026-12-31。以返回日期为准。',iciba+'?date={date}',[dateInput],english),
    query('history','历史上的今天','输入两位月份和日期，例如 01 和 01。年份为负数表示公元前。',
      'https://zh.wikipedia.org/api/rest_v1/feed/onthisday/selected/{month}/{day}',
      [input('month','月份（两位）','01'),input('day','日期（两位）','01')],[
        note('中文维基百科 · 精选事件 · CC BY-SA。负数年份表示公元前。'),
        card('$.selected','$.text',[field('year','年份'),field('pages[0].content_urls.desktop.page','相关条目')])
      ],{headers:{'Accept-Language':'zh-CN'}}),
    query('lunar','公历查农历','请先核对日期有效性，按 YYYY-MM-DD 输入。例如 2027-02-06。',
      'https://data.weather.gov.hk/weatherAPI/opendata/lunardate.php?date={date}',[dateInput],[
        note('香港天文台 · 仅适用于有效公历日期。不存在的日期可能被原站自动顺延。'),
        field('LunarYear','农历年份与生肖'),field('LunarDate','农历月日')
      ])
  ]
};
