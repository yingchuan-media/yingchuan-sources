// node scripts/render_hp_filters.mjs [--write [baseline-plugins-directory]]
// Only the first install needs a baseline. Subsequent renders preserve release versions.
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const root = fileURLToPath(new URL('../plugins/', import.meta.url));
const write = process.argv[2] === '--write';
const baseline = process.argv[3];
const start = '// BEGIN scripts/render_hp_filters.mjs';
const end = '// END scripts/render_hp_filters.mjs';
const entry = 'async function category(arg) {';
const redirect = "\n  if (arg && arg.id === '__filter') return __hpQuery(arg);";

// Plugin code. IDs are lookups, never decoded as addresses or request parameters.
function __hpKey(text) {
  let a = 1, b = 7;
  for (let i = 0; i < text.length; i++) {
    a = Math.imul(a ^ text.charCodeAt(i), 16777619);
    b = Math.imul(b, 31) + text.charCodeAt(i);
  }
  return '#' + (a >>> 0).toString(36) + '-' + (b >>> 0).toString(36);
}

async function __hpChoices(feed, opt, options) {
  const parents = {};
  for (const key of opt.dependsOn || []) {
    if (options[key] == null || options[key] === '') return [];
    parents[key] = options[key];
  }
  const values = opt.dynamic
    ? await __invoke('filterOptions', [{ scope: 'feed', feed, filter: opt.key, values: parents }, 'yc-filter'])
    : opt.values;
  const choices = new Map();
  for (const row of values || []) {
    if (!row || !['string', 'number'].includes(typeof row.value)) continue;
    const raw = String(row.value), name = String(row.label || '').trim();
    if (!raw.trim() || !name || /[\x00-\x1f\x7f]/.test(raw + name) || /^(?:[a-z][\w+.-]*:)?[\/\\]{2}/i.test(raw.trim())) continue;
    const key = typeof row.value === 'number' ? ':' + raw : /^[\w-]{1,100}$/.test(raw) ? raw : __hpKey(raw);
    if (!choices.has(key)) choices.set(key, { key, value: row.value, name, id: feed + '|' + opt.key + '=' + key });
  }
  return [...choices.values()];
}

// Only genre reloads the panel. Promote dependent parents to this row and
// keep directory ranges separate from real filters. Stay within 512 items/row.
function __hpBranches(menu, items, selected) {
  const index = items.findIndex(x => x.id === selected || selected.startsWith(x.id + '~'));
  const room = 512 - menu.length;
  const first = Math.max(0, Math.min(items.length - room, index - Math.floor(room / 2)));
  menu.push(...items.slice(first, first + room));
  return items[index];
}

async function __hpModel(genre, picks) {
  const feeds = __hpFeeds();
  const root = genre.split('~')[0] || __hpDefault;
  const feed = feeds.find(f => f.key === root);
  if (!feed) return null;
  const menu = feeds.length > 1 ? feeds.map(f => ({ id: f.key, name: f.label })) : [];
  const rows = [], options = {}, used = new Set();
  let path = root, label = feed.label, required = '';
  for (const opt of feed.options || []) {
    const k = opt.key;
    if (opt.default !== undefined) options[k] = opt.default;
    if (!opt.dynamic && !opt.values?.length) continue;
    const parent = feed.options.some(child => child.dependsOn?.includes(k));
    const selected = picks?.filter(p => p.type === k || (!p.type && p.id.startsWith(root + '|' + k + '=')));
    if (picks && !selected.length && !(parent && (genre.includes('~') || picks.length))) continue;
    const values = await __hpChoices(root, opt, options);
    const visible = values.filter(v => v.value !== opt.default || v.name !== '全部');
    const pick = selected?.[0];
    if (pick) {
      const match = values.find(v => pick.id === v.id || (pick.type && pick.id === String(v.value)) || pick.id === root + '|' + k + '=' + v.value);
      if (!match || selected.length > 1) return null;
      options[k] = opt.type === 'multi' ? [match.value] : match.value;
      used.add(k);
    }
    if (parent) {
      const branches = visible.map(v => ({
        id: path + '~' + v.key, name: label + ' · ' + v.name, value: v.value,
      }));
      const branch = __hpBranches(menu, branches, genre);
      if (pick && branch && options[k] !== branch.value) return null;
      const active = branch || branches.find(v => v.value === options[k]) || (opt.default == null ? branches[0] : null);
      if (active) {
        options[k] = active.value;
        path = active.id;
        label = active.name;
      }
      if (__hpLeaf && (branch || pick)) required = __hpLeaf;
    } else if (visible.length && !(visible.length === 1 && visible[0].value === opt.default)) {
      rows.push({ type: k, name: opt.label, selectType: 'single', items: visible.map(({ id, name }) => ({ id, name })) });
    }
  }
  const items = menu.map(({ id, name }) => ({ id, name }));
  if (genre && !items.some(i => i.id === genre) && genre !== root) return null;
  if (items.length) rows.unshift({ type: 'genre', name: __hpLeaf ? '栏目索引' : '栏目', selectType: 'single', items });
  if (picks && (used.size !== picks.length || (required && !used.has(required)))) return null;
  return { rows, key: root, options };
}

async function filterPanel(arg) {
  const panel = await __hpModel(String(arg?.genre || '')) || await __hpModel('');
  return { rows: panel.rows };
}

async function __hpQuery(arg) {
  const page = Math.max(1, parseInt(arg.page, 10) || Math.floor(Number(arg.offset || 0) / 12) + 1);
  const empty = { items: [], page, hasMore: false, nextOffset: 0 };
  const filters = arg.filters ?? [], picks = [], genres = new Set();
  if (!Number.isSafeInteger(page) || typeof filters !== 'object') return empty;
  const entries = Array.isArray(filters) ? filters.map(id => ['', id]) : Object.entries(filters);
  for (const [type, id] of entries) {
    if (id === '' || id == null) continue;
    if (typeof id !== 'string') return empty;
    if (type === 'genre' || (!type && !id.includes('|'))) genres.add(id);
    else if (!picks.some(p => p.id === id && p.type === type)) picks.push({ type, id });
  }
  if (genres.size > 1) return empty;
  const legacy = picks.find(p => /^[\w-]+\|[\w-]+=/.test(p.id));
  const genre = [...genres][0] || legacy?.id.split('|')[0] || '';
  const model = await __hpModel(genre, picks);
  if (!model) return empty;
  const { key, options } = model;
  // The filter clients echo sessionId, not nextCursor. Only accept a cursor
  // returned by this feed for this exact selection and page in plugin storage.
  const scope = JSON.stringify([key, options]);
  const store = 'hp.filter.cursors';
  const handle = arg.cursor || arg.sessionId;
  let cursor;
  if (page > 1 && handle) {
    const previous = (host.storage.get(store) || []).find(x => x.id === handle && x.scope === scope && x.page === page);
    if (!previous) return empty;
    cursor = previous.cursor;
  }
  const result = await __invoke('feed', [key, { page, cursor, options }]);
  const seen = new Set(Array.isArray(arg.seenIds) ? arg.seenIds.map(String) : []);
  const items = __flattenPage(result).filter(x => x.id && !seen.has(x.id));
  const next = result?.cursor == null ? '' : String(result.cursor);
  const hasMore = !!result?.hasNext && items.length > 0 && (!next || next !== cursor);
  const out = { items, page, hasMore, nextOffset: hasMore ? page * 12 : 0 };
  if (hasMore && next) {
    const id = __hpKey(JSON.stringify([scope, page, next]));
    const list = (host.storage.get(store) || []).filter(x => x.id !== id).slice(-7);
    list.push({ id, scope, page: page + 1, cursor: next });
    host.storage.set(store, list);
    out.nextCursor = out.sessionId = id;
  }
  return out;
}

// A fixed feed without facets needs only a feed picker.
async function __hpChannels(genre, picks) {
  const items = __PARK_DEF.feeds.map(f => ({ id: f.key, name: f.label }));
  const key = genre || __PARK_DEF.defaultFeed;
  if (picks?.length || !items.some(i => i.id === key)) return null;
  return { key, options: {}, rows: [{ type: 'genre', name: '栏目', selectType: 'single', items }] };
}

function generate(def) {
  const feeds = def.feeds;
  const opts = feeds.flatMap(f => f.options || []);
  if (!opts.length && feeds.length > 1) {
    return [__hpKey, __hpChannels, filterPanel, __hpQuery].join('\n\n').replace('function __hpChannels(', 'function __hpModel(');
  }
  let source = '__PARK_DEF.feeds';
  let initial = def.anonymousDefaultFeed || def.defaultFeed;
  if (def.key === 'av123') {
    // Recommendations require a non-portable in-memory context. Keep them on home.
    source += ".filter(f => f.key !== 'recommended')";
    initial = 'recent';
  } else if (def.key === 'jasmr') {
    // Both feeds use the same listing. The actual sort row covers both defaults.
    source += ".filter(f => f.key === 'popular')";
  } else if (def.key === 'stripchat_asia') {
    // The normal feed aggregates these exact language queries. Keep its definition untouched.
    source += ".map(f => ({ ...f, options: [{ key: 'language', label: '语言', values: __hpLanguages }] }))";
  } else if (feeds.length === 1 && !opts.some(o => o.dynamic || o.values?.length > 1)) {
    return '';
  }
  const parents = opts.filter(o => opts.some(child => child.dependsOn?.includes(o.key)) &&
    o.type !== 'number').map(o => o.key);
  const leaf = parents.includes('tagGroup') ? 'tag' : parents.some(k => k === 'group' || k === 'range') ? 'category' : '';
  return [
    'const __hpFeeds = () => ' + source + ';',
    'const __hpDefault = ' + JSON.stringify(initial) + ';',
    'const __hpLeaf = ' + JSON.stringify(leaf) + ';',
    '', [__hpKey, __hpChoices, __hpBranches, __hpModel, filterPanel, __hpQuery].join('\n\n'),
  ].join('\n');
}

function render(script, code, def) {
  if (def.feeds.some(f => f.options?.some(o => o.dynamic))) {
    const guard = "if (!Array.isArray(rows) || rows.length > 500) throw new ParkError(ErrorCode.PARSE, '动态筛选选项无效');";
    const prelude = [
      "const panel = args[1] === 'yc-filter';",
      "            if (panel && Array.isArray(rows)) {",
      "              const ids = new Set();",
      "              rows = rows.filter(r => r?.value !== '' && !ids.has(r?.value) && ids.add(r?.value));",
      "            }",
      "            " + guard.replace('> 500', '> (panel ? 512 : 500)'),
    ].join('\n');
    if (script.includes(guard)) {
      script = script.replace('const rows = await loadFilterOptions.call(this, input);', 'let rows = await loadFilterOptions.call(this, input);')
        .replace(guard, () => prelude);
    } else if (!script.includes(prelude)) throw Error('Unknown Park option validator');
  }
  if (def.key === 'stripchat_asia') {
    const tags = "const tags = ['tagLanguageChinese', 'tagLanguageJapanese', 'tagLanguageKorean'];";
    const labels = ['中文', '日语', '韩语'];
    const languages = [...tags.matchAll(/'(\w+)'/g)].map(([, value], i) => ({ value, label: labels[i] }));
    code = 'const __hpLanguages = ' + JSON.stringify(languages) + ';\n' + code;
    script = script.replace(tags, "const tags = __hpLanguages.map(x => x.value).filter(tag => !req.language || req.language === tag);");
    code = code.replace('[key, { page, cursor, options }]', '[key, { page, cursor, options, language: options.language }]');
  }
  const block = start + '\n' + code.replaceAll('\r\n', '\n') + '\n' + end;
  if (script.includes(start)) {
    if (!script.includes(end) || !script.includes(entry + redirect)) throw Error('Incomplete filter adapter');
    return script.slice(0, script.indexOf(start)) + block + script.slice(script.indexOf(end) + end.length);
  }
  if (!script.includes(entry) || script.includes('filterPanel')) throw Error('Unknown category implementation');
  const split = script.lastIndexOf('export default ');
  const exports = script.slice(split).replace(/home, category, (search, )?detail, play/g, 'home, category, filterPanel, $1detail, play');
  if (!exports.includes('filterPanel')) throw Error('Unknown video exports');
  return script.slice(0, split).replace(entry, () => block + '\n\n' + entry + redirect) + exports;
}

let checked = 0;
for (const file of readdirSync(root).filter(f => /^hp-.*\.ycplugin$/.test(f))) {
  const path = join(root, file);
  const original = readFileSync(path, 'utf8');
  const pkg = JSON.parse(original);
  const { manifest: m, files } = pkg;
  if (!['video', 'shortdrama'].includes(m.type)) continue;
  const script = files[m.entry];
  const def = vm.runInNewContext(script.slice(0, script.lastIndexOf('export default ')) + '\n__PARK_DEF', { host: {} }, { timeout: 2000 });
  const code = generate(def);
  if (!code) continue;
  checked++;
  const output = render(script, code, def);
  if (!m.capabilities.includes('filterPanel')) {
    if (!write || !baseline) throw Error(file + ' needs --write and the original plugins directory');
    const original = JSON.parse(readFileSync(join(baseline, file), 'utf8')).manifest;
    const version = original.version.replace(/\d+$/, n => String(Number(n) + 1));
    if (original.id !== m.id || ![original.version, version].includes(m.version)) throw Error('Review version of ' + file);
    m.version = version;
    m.capabilities.push('filterPanel');
  }
  files[m.entry] = output;
  m.integrity.files[m.entry] = 'sha256-' + createHash('sha256').update(output).digest('base64');
  const updated = (JSON.stringify(pkg, null, 2) + '\n').replaceAll('\n', original.includes('\r\n') ? '\r\n' : '\n');
  if (updated === original) continue;
  if (!write) throw Error(file + ' needs a filter refresh');
  if (readFileSync(path, 'utf8') !== original) throw Error('Concurrent change to ' + file);
  writeFileSync(path, updated);
  console.log(file, m.version);
}
console.log('Checked', checked, 'filter adapters');
