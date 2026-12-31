// Some feeds put their lead image in the summary, others provide Media RSS.
function parseFeed(feed, body) {
  const rows = fromXml(feed, body);
  if (!['summaryImage','mediaImage'].includes(feed.format)) return rows;
  const covers = new Map();
  for (const item of body.match(/<item\b[^>]*>[\s\S]*?<\/item>/gi) || []) {
    const summary = feed.format === 'summaryImage';
    const tags = summary ? field(item,'description').match(/<img\b[^>]*>/gi)
      : item.match(/<media:(?:content|thumbnail)\b[^>]*>/gi);
    for (const tag of tags || []) {
      if (!summary && attr(tag,'medium') && attr(tag,'medium') !== 'image') continue;
      const cover = allowed(attr(tag,summary ? 'src' : 'url'),media);
      if (cover) {
        covers.set(field(item,'link'),cover);
        break;
      }
    }
  }
  for (const row of rows) row.cover = covers.get(row.link) || '';
  return rows;
}
