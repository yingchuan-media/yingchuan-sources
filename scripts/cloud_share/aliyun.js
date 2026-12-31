  async function list(q) {
    const api='https://api.alipan.com';
    const options={anonymous:true,headers:{Referer:'https://www.alipan.com/'}};
    const auth=await request(api+'/v2/share_link/get_share_token',{
      ...options,json:{share_id:q.resource,share_pwd:q.pass},
    });
    requireValue(typeof auth.share_token==='string' && auth.share_token);
    const headers={...options.headers,'x-share-token':auth.share_token};
    let marker='', page;
    const seen=new Set();
    // Markers belong to the share and directory. Never reuse one across them.
    for(let i=1;i<=q.page;i++) {
      requireValue(i<=32 && !seen.has(marker));
      seen.add(marker);
      page=await request(api+'/adrive/v3/file/list',{headers,anonymous:true,json:{
        share_id:q.resource,parent_file_id:q.parent||'root',marker,limit:batchSize,
        order_by:'name',order_direction:'ASC',
      }});
      requireValue(Array.isArray(page.items));
      marker=page.next_marker||'';
      if (i<q.page) requireValue(typeof marker==='string' && marker);
    }
    return listing(page.items.map(v=>({id:v.file_id,name:v.name,dir:v.type==='folder',headers,
      url:v.download_url})),null,q.page,!!marker);
  }
  async function resolve(q,file) {
    if (file.url) return file.url;
    const data=await request('https://api.alipan.com/v2/file/get_share_link_download_url',{
      headers:file.headers,anonymous:true,json:{share_id:q.resource,file_id:file.id,expire_sec:600},
    });
    return data.download_url;
  }
