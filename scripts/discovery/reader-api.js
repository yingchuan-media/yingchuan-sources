// Keep UTF-16 limits without expanding long strings into arrays of code points.
function clipText(text, limit = text.length) {
  if (text.length > limit) {
    const last = text.charCodeAt(limit - 1);
    text = text.slice(0, last >= 0xd800 && last <= 0xdbff ? limit - 1 : limit);
  }
  // In Unicode mode a valid pair is one non-BMP character, outside this range.
  return /[\ud800-\udfff]/u.test(text) ? text.replace(/[\ud800-\udfff]/gu, '\ufffd') : text;
}

export default {
  feeds() {
    return {groups, feeds:sources.map(({id, name, groupId, url}) => ({id, name, groupId, url}))};
  },
  async articles({feedId, page = 1, query, filter}) {
    if (filter && filter !== 'all') throw host.error('E_UNSUPPORTED', '请在本地筛选阅读状态');
    const key = String(query || '').trim().toLowerCase();
    const entries = (await listing(feedId)).filter(row => !key ||
      [row.title, row.summary, row.author, ...row.tags].join(' ').toLowerCase().includes(key));
    const start = (Math.max(1,page) - 1) * 500;
    return {items:entries.slice(start, start + 500), hasMore:start + 500 < entries.length};
  },
  async article({feedId, id}) {
    const row = (await listing(feedId)).find(item => item.id === id);
    if (!row) throw host.error('E_NOT_FOUND', '此条目已移出当前列表，请查看原文');
    return row;
  }
};
