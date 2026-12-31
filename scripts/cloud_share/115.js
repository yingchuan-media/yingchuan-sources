  const shareApi='https://webapi.115.com/share/';
  async function list(q) {
    const {data}=await request(shareApi+'snap',{params:{
      share_code:q.resource,receive_code:q.pass,cid:q.parent||'0',
      offset:(q.page-1)*batchSize,limit:batchSize,
    }});
    requireValue(Array.isArray(data?.list));
    return listing(data.list.map(v=>({
      id:v.fid||v.cid,name:v.n,dir:!v.fid,url:v.download_url||v.url?.url,
    })),data.count,q.page);
  }
  async function resolve(q,file) {
    if (file.url) return file.url;
    const {data}=await request(shareApi+'downurl',{params:{
      share_code:q.resource,receive_code:q.pass,file_id:file.id,
    }});
    return data?.url?.url||data?.download_url;
  }
