// Activity pages carry attribution. Never fetch a claim or purchase URL here.
function publicUrl(value, hosts) {
  const host = typeof value === 'string' && value.match(/^https:\/\/([a-z0-9.-]+)\/[^\s<>"'\\\u0000-\u001f]*$/i)?.[1];
  return host && hosts.includes(host.toLowerCase()) ? value : '';
}

function giveaway(item) {
  const link = publicUrl(item.gamerpower_url,['www.gamerpower.com']);
  const id = String(item.id || '');
  if (!/^\d+$/.test(id) || !link || item.type !== 'Game' || item.status !== 'Active') return;
  const end = item.end_date && item.end_date !== 'N/A' ? item.end_date + '（原站时间）' : '未说明';
  const content = ['GamerPower · 游戏本体赠送', '平台　' + (item.platforms || '见活动说明'),
    '截止　' + end, '请到原文确认地区、账号和领取条件。历史记录可能已经过期。', item.description]
    .filter(Boolean).join('\n');
  return {id, link, author:'GamerPower', content, cover:publicUrl(item.thumbnail,media),
    publishedAtMs:Date.parse(String(item.published_date || '').replace(' ','T')) || 0};
}

function price(item) {
  // CheapShark returns an already percent-encoded deal ID. Do not double encode it.
  const id = item.dealID;
  if (String(item.storeID) !== '1' || String(item.isOnSale) !== '1' ||
      typeof id !== 'string' || !/^(?:[a-zA-Z0-9._~-]|%[0-9a-fA-F]{2}){1,256}$/.test(id) ||
      !/^\d+(?:\.\d{1,2})?$/.test(String(item.salePrice))) return;
  const content = ['Steam · 折后 ' + item.salePrice + ' 美元',
    item.normalPrice ? '原价 ' + item.normalPrice + ' 美元' : '',
    '按 CheapShark 折扣评分取前 20 项。币种、区域和价格以实际商店为准，可能含附加内容。']
    .filter(Boolean).join('\n');
  return {id, link:'https://www.cheapshark.com/redirect?dealID=' + id, author:'CheapShark',
    cover:publicUrl(item.thumb,media),content,publishedAtMs:Number(item.lastChange) * 1000 || 0};
}

async function listing(feedId) {
  const feed = sources.find(f => f.id === feedId);
  if (!feed) throw host.error('E_NOT_FOUND','没有此订阅');
  const {status,body} = await host.http.get(feed.url,{timeout:20000,headers:{
    Accept:'application/json','User-Agent':'YingchuanSources/1.0 (+https://github.com/yingchuan-media/yingchuan-sources)'
  }});
  const games = feed.format === 'giveaway';
  if (status === 429) throw host.error('E_RATE_LIMIT','请求过于频繁，请稍后再试');
  if (status !== 200 && !(games && status === 201)) throw host.error('E_HTTP','订阅请求失败 ' + status);
  let doc;
  try { doc = JSON.parse(body); } catch { throw host.error('E_PARSE','订阅返回的格式有误'); }
  if (games && status === 201 && doc?.status === 0 && /no active giveaways/i.test(doc.status_message)) return [];
  if (status !== 200 || !Array.isArray(doc)) throw host.error('E_PARSE','没有收到有效的活动列表');
  const entries = new Map();
  for (const item of doc) {
    if (typeof item?.title !== 'string' || !item.title.trim()) continue;
    const row = games ? giveaway(item) : price(item);
    if (!row || entries.has(row.id)) continue;
    const content = clipText(row.content);
    entries.set(row.id, {...row, id:feedId + ':' + row.id, feedId, title:clipText(item.title.trim()),
      content, summary:clipText(content,600), tags:[feed.name]});
  }
  if (doc.length && !entries.size) throw host.error('E_PARSE','未解析到有效活动，请稍后重试');
  return [...entries.values()];
}
