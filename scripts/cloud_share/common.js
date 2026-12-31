// Attach only a host-provided opaque ticket to a media item. A new play
// request reloads the same page and checks membership before resolving a file.
const ycPublicShare = (() => {
  const batchSize = 100;
  const blocked = () => host.error('E_PERMISSION', '当前分享无法读取或未开放播放，请检查账号、有效期和提取码，或打开原分享');
  const requireValue = ok => { if (!ok) throw blocked(); };
  const checkedId = (v, path = false) => {
    if (typeof v === 'number') requireValue(Number.isSafeInteger(v) && v >= 0);
    requireValue(typeof v === 'number' || typeof v === 'string');
    const id = String(v);
    requireValue(path ? /^\/[^\0-\x1f\\]{0,1023}$/.test(id) && !id.split('/').includes('..')
      : /^[a-zA-Z0-9_:@.-]{1,192}$/.test(id) && id !== '.' && id !== '..');
    return id;
  };
  const checkFolder = value => checkedId(value, typeof value === 'string' && value.startsWith('/'));
  const video = name => /\.(?:mp4|m4v|mov|mkv|avi|webm|ts|flv|m2ts|mpg|mpeg|wmv|3gp|rmvb|m3u8)$/i.test(name);
  const queryString = data => Object.keys(data).filter(k => data[k] != null)
    .map(k => encodeURIComponent(k)+'='+encodeURIComponent(String(data[k]))).join('&');
  async function request(url, options = {}) {
    const {params, json, form, text, headers, anonymous} = options;
    const req = {url: url+(params?'?'+queryString(params):''), method:'GET',
      timeout:12000, oauth:false, redirect:'manual', omitCookies:!!anonymous,
      headers:{Accept:'application/json',...headers}};
    if (json || form || text) {
      req.method='POST';
      req.headers['Content-Type']=form?'application/x-www-form-urlencoded':text?'application/xml':'application/json';
      req.body=form?queryString(form):text||JSON.stringify(json);
    }
    const r = await host.http.request(req);
    requireValue(r.status === 200 && typeof r.body==='string' && r.body.length < 4*1024*1024);
    if (text) return r.body;
    // Preserve 64-bit identifiers without rounding them in the JS engine.
    let v;
    try {
      v = JSON.parse(r.body.replace(/"(?:\\.|[^"\\])*"|(-?\d{16,})(?=\s*[,}\]])/g,
         (part,n)=>n ? '"'+n+'"' : part));
    } catch (_) { throw blocked(); }
    requireValue(v && typeof v === 'object' && v.success !== false && v.state !== false &&
      (!('errno' in v) || Number(v.errno)===0) && (!('code' in v) || [0,200].includes(Number(v.code))));
    return v;
  }
  function listing(rows, total, page, more) {
    requireValue(Array.isArray(rows) && rows.length <= 2000);
    return {rows, more: rows.length>0 && (typeof more==='boolean' ? more :
      Number.isSafeInteger(Number(total)) && Number(total)>0 ? page*batchSize < Number(total) :
      rows.length===batchSize)};
  }
  function context(ticket, resource, pass, parent, page) {
    requireValue(typeof ticket==='string' && /^[a-f0-9]{32}$/.test(ticket) &&
      typeof resource==='string' && /^[a-zA-Z0-9_-]{4,128}$/.test(resource) &&
      typeof pass==='string' && /^[a-zA-Z0-9]{0,16}$/.test(pass) &&
      Number.isInteger(page) && page>=1 && page<=10000);
    return {ticket, resource, pass, parent: parent ? checkFolder(parent) : '', page};
  }

  // PROVIDER

  function parseFile(id) {
    const match = /^file:share:([a-f0-9]{32}):(.{2,2400})$/.exec(id);
    requireValue(match);
    let fields;
    try { fields=JSON.parse(match[2]); } catch (_) {throw blocked();}
    requireValue(Array.isArray(fields) && fields.length===4);
    const [file,name,parent,page]=fields;
    requireValue(typeof name==='string' && video(name));
    return {ticket:match[1],file:checkedId(file),name,parent,page};
  }
  async function category(arg) {
    const f=arg.filters||{};
    const prefix='dir:share:'+f.ticket+':';
    if (f.folder) requireValue(typeof f.folder==='string' && f.folder.startsWith(prefix));
    const q=context(f.ticket,f.resource,f.sharePass||'',f.folder?.slice(prefix.length),arg.page ?? 1);
    const {rows,more}=await list(q);
    const items=[];
    const seen=new Set();
    for (const entry of rows) {
      const name=String(entry.name||'').trim();
      if (!name || /[\0-\x1f]/.test(name) || name.length>500 || (!entry.dir && !video(name))) continue;
      const id=entry.dir ? prefix+checkFolder(entry.id) : 'file:share:'+q.ticket+':'+
        JSON.stringify([checkedId(entry.id),name,q.parent,q.page]);
      if (seen.has(id)) continue;
      seen.add(id);
      items.push({id,title:name,cover:'',remarks:entry.dir?'文件夹':'分享视频'});
    }
    return {items,page:q.page,hasMore:more};
  }
  function detail(id) {
    const {name}=parseFile(id);
    return {id,title:name,cover:'',lines:[{name:'分享视频',episodes:[{id,name}]}]};
  }
  async function play(arg) {
    const {ticket,file,name,parent,page}=parseFile(arg.episodeId||arg.id);
    const q=context(ticket,arg.shareResource,arg.sharePass||'',parent,page);
    const {rows}=await list(q);
    const current=rows.find(r=>!r.dir && String(r.id)===file && String(r.name).trim()===name);
    requireValue(current);
    const url=await resolve(q,current);
    requireValue(typeof url==='string' && url.length<8192 && !/[\s\\]/.test(url));
    const hostName=/^https:\/\/([a-z0-9.-]+)(?::443)?(?:\/|$)/i.exec(url)?.[1]?.toLowerCase();
    requireValue(hostName && mediaDomains.some(domain=>hostName===domain || hostName.endsWith('.'+domain)));
    const format=/\.m3u8(?:[?#]|$)/i.test(url)?'hls':'mp4';
    return {streams:[{name:'分享视频',url,format}],expiresAt:Math.floor(Date.now()/1000)+60};
  }
  return {category,detail,play};
})();
