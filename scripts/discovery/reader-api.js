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
