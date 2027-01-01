// yc1 packages are standalone. Keep the shared selection and pagination contract
// in sync with node scripts/sync_video_category_filters.mjs [--write].
// Each plugin supplies filterRows(genre), listCategory and, for compound rows,
// loadFiltered. Only the marked helper block and its digest are regenerated.
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const plugins = '911bl 91porn eporner fcjav hanime1 hqporner jable javct javgg missav playav pornhub redtube thdh xnxx xvideos youporn'.split(' ');
const compound = new Set(['eporner', 'hanime1', 'javct']);
const start = '// BEGIN sync_video_category_filters.mjs';
const end = '// END sync_video_category_filters.mjs';

function filterRow(type, name, source) {
  const items = [];
  const seen = new Set();
  for (const option of source) {
    const id = option.id;
    const label = String(option.name || '').trim().slice(0, 40);
    if (!id || id === 'all' || id.length > 256 || !label || seen.has(id)) continue;
    seen.add(id);
    items.push({ id, name: label });
    if (items.length === 512) break;
  }
  return { type, name, selectType: 2, items };
}

function categoryRows(source) {
  const row = filterRow('category', '栏目', source);
  return row.items.length > 1 ? [row] : [];
}

// Both keyed bookmarks and the unordered ID list must match the current index.
function filterSelection(rows, filters) {
  const selected = Object.create(null);
  if (filters == null) return selected;
  if (typeof filters !== 'object') return null;
  const list = Array.isArray(filters);
  for (const key of Object.keys(filters)) {
    const value = filters[key];
    if (value == null || value === '' || value === 'all') continue;
    if (typeof value !== 'string' && typeof value !== 'number') return null;
    const id = String(value);
    const row = rows.find(r => r.items.some(item => item.id === id));
    if (!row || (!list && key !== row.type && !(row.type === 'category' && key === 'genre'))) return null;
    if (selected[row.type] && selected[row.type] !== id) return null;
    selected[row.type] = id;
  }
  return selected;
}

async function filterCategory(arg) {
  // Android and Swift convert offsets to pages in steps of 12, independent of item count.
  const requested = Math.floor(Number(arg.page) || (Number(arg.offset) || 0) / 12 + 1);
  const page = Number.isSafeInteger(requested) && requested > 0 ? requested : 1;
  const rows = await filterRows();
  const selected = filterSelection(rows, arg.filters);
  const empty = { items: [], page, hasMore: false };
  if (!rows.length || !selected) return empty;
  const result = await loadFiltered(selected, page, rows);
  if (!result) return empty;
  const seen = new Set((Array.isArray(arg.seenIds) ? arg.seenIds : []).map(filterItemId));
  const items = result.items.filter(item => {
    const id = filterItemId(item.id);
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  });
  return { items, page, hasMore: items.length > 0 && !!result.hasMore, nextOffset: page * 12 };
}

export function sharedFilterCode(id) {
  if (!plugins.includes(id)) throw new Error('Unknown plugin');
  const parts = [filterRow];
  if (!compound.has(id)) {
    parts.push(categoryRows);
    parts.push(`function loadFiltered(selected, page, rows) {
  const id = selected.category || rows[0].items[0].id;
  return listCategory({ id, page }, true);
}`);
  }
  const identity = id === '91porn' ? 'viewKey(value) || String(value)' : 'String(value)';
  parts.push('function filterItemId(value) { return ' + identity + '; }');
  return [start, ...parts, filterSelection, filterCategory, end].join('\n\n').replace(/\r\n/g, '\n');
}

function sync(id, write) {
  const file = new URL('../plugins/video-' + id + '.ycplugin', import.meta.url);
  const raw = readFileSync(file, 'utf8');
  const { files, manifest } = JSON.parse(raw);
  const code = files[manifest.entry];
  const from = code.indexOf(start), to = code.indexOf(end);
  if (from < 0 || to < from) throw new Error(id + ' missing helper block');
  const updated = code.slice(0, from) + sharedFilterCode(id) + code.slice(to + end.length);
  if (code === updated) return;
  if (!write) throw new Error(id + ' needs --write');
  const digest = 'sha256-' + createHash('sha256').update(updated).digest('base64');
  const next = raw.replace(JSON.stringify(code), () => JSON.stringify(updated))
    .replace(manifest.integrity.files[manifest.entry], digest);
  if (readFileSync(file, 'utf8') !== raw) throw new Error(id + ' changed on disk');
  writeFileSync(file, next);
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  for (const id of plugins) sync(id, process.argv.includes('--write'));
}
