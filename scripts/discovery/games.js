function steamRows(feed, doc) {
  if (!doc?.success || typeof doc.results_html !== 'string')
    throw host.error('E_PARSE', 'Steam 未返回搜索列表');
  const rows = [];
  const cards = doc.results_html.match(/<a\b[^>]*\bsearch_result_row\b[^>]*>[\s\S]*?<\/a>/gi) || [];
  if (!cards.length && doc.total_count !== 0) throw host.error('E_PARSE', '无法识别 Steam 搜索结果');
  for (const card of cards) {
    const app = attr(card, 'href').match(/^https:\/\/store\.steampowered\.com\/app\/(\d+)(?:\/|$)/);
    if (!app || attr(card, 'data-ds-appid') !== app[1]) continue;
    const title = plain(card.match(/<span class="title">([\s\S]*?)<\/span>/i)?.[1] || '');
    // The search filter can also return priced games with free demos or bundles.
    const price = card.match(/<div class="discount_final_price free">([^<]+)<\/div>/i);
    if (!title || !price || !/^(免费(?:开玩|游玩)?|free(?: to play)?)$/i.test(plain(price[1])) ||
        /\bdata-discount="(?:[1-9]\d*)"/.test(card)) continue;
    const platforms = [['win','Windows'],['mac','macOS'],['linux','Linux']].filter(pair =>
      card.includes('platform_img ' + pair[0])).map(pair => pair[1]);
    const summary = ['Steam 免费游玩', platforms.join(' · '), '游戏内可能另有付费内容，实际以商店为准。'].filter(Boolean).join('\n');
    const image = card.match(/<img\b[^>]*>/i)?.[0] || '';
    rows.push({id:feed.id + ':' + app[1], link:'https://store.steampowered.com/app/' + app[1] + '/',
      title, cover:allowed(attr(image, 'src'), media), author:'Steam', summary, content:summary, publishedAtMs:0});
  }
  return rows;
}

function beijing(ms) {
  return new Date(ms + 8 * 3600000).toISOString().slice(0,16).replace('T',' ');
}

function epicRows(feed, doc) {
  const games = doc?.data?.Catalog?.searchStore?.elements;
  if (!Array.isArray(games)) throw host.error('E_PARSE', 'Epic 未返回免费游戏安排');
  const rows = [];
  const now = Date.now();
  for (const game of games) {
    if (!game?.id || !game.title || !game.promotions) continue;
    const categories = (game.categories || []).map(c => c.path);
    if (!categories.includes('games') || categories.some(s => /^(addons|dlc|demos|trials)(\/|$)/.test(s))) continue;
    const slug = [game.productSlug, game.offerMappings?.[0]?.pageSlug, game.catalogNs?.mappings?.[0]?.pageSlug]
      .find(s => typeof s === 'string' && /^[a-z0-9][a-z0-9_-]*(?:\/home)?$/i.test(s));
    const link = 'https://store.epicgames.com/zh-CN/' + (slug ? 'p/' + slug.replace(/\/home$/, '') : 'free-games');
    const art = ['OfferImageWide','DieselStoreFrontWide','OfferImageTall','Thumbnail','VaultClosed']
      .map(type => (game.keyImages || []).find(image => image.type === type && allowed(image.url || '', media)))
      .find(Boolean);
    // A zero list price alone does not mean that the giveaway has started.
    for (const key of ['promotionalOffers','upcomingPromotionalOffers']) {
      for (const group of game.promotions[key] || []) {
        for (const offer of group.promotionalOffers || []) {
          const start = Date.parse(offer.startDate);
          const end = Date.parse(offer.endDate);
          if (!(start < end && now < end) || offer.discountSetting?.discountType !== 'PERCENTAGE' ||
              offer.discountSetting.discountPercentage !== 0) continue;
          // At a rollover the CDN may still file a started offer under "upcoming".
          // Keep its published schedule, without presenting it as redeemable.
          const started = start <= now;
          if (started && key === 'promotionalOffers' && game.price?.totalPrice?.discountPrice !== 0) continue;
          const pending = started && key === 'upcomingPromotionalOffers';
          const range = beijing(start) + ' 至 ' + beijing(end) + '（北京时间）';
          const summary = '限免时段 ' + range + (pending ? '\n商店仍标记为预告，活动状态可能尚未同步。' : '')
            + '\n请在商店确认所在地区、实际价格及可领取状态。';
          rows.push({id:feed.id + ':' + game.id + ':' + start, title:game.title,
            link, author:'Epic 游戏商城', publishedAtMs:start, updatedAtMs:start,
            summary, content:summary, cover:art?.url || ''});
        }
      }
    }
  }
  return rows;
}

function parseFeed(feed, body) {
  if (feed.format === 'news') return fromXml(feed, body);
  let doc;
  try { doc = JSON.parse(body); } catch (_) { throw host.error('E_PARSE', '游戏商店没有返回有效数据'); }
  return feed.format === 'steam' ? steamRows(feed, doc) : epicRows(feed, doc);
}
