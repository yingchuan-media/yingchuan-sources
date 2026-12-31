  // The two clients expose the same read-only sharepage schema.
  async function sharePageCall(path, params, json) {
    const api = /* DRIVE_API */;
    const headers = /* DRIVE_HEADERS */;
    const reply = await request(api+'/1/clouddrive/share/sharepage/'+path, {
      params:{pr:'/* DRIVE_PR */',fr:'pc',...params},json,headers,
    });
    requireValue(reply.data && (reply.status==null || reply.status===200));
    return reply;
  }
  async function list(q) {
    const token=await sharePageCall('token',{}, {pwd_id:q.resource,passcode:q.pass});
    const stoken=token.data.stoken;
    requireValue(typeof stoken==='string' && stoken);
    const response=await sharePageCall('detail',{
      pwd_id:q.resource,stoken,pdir_fid:q.parent||'0',_page:q.page,_size:batchSize,
      _fetch_total:1,_sort:'file_type:asc,file_name:asc',
    });
    requireValue(Array.isArray(response.data.list));
    return listing(response.data.list.map(v=>({
      id:v.fid,name:v.file_name,dir:v.dir===true || v.file_type===0,
      stoken,shareFile:v.share_fid_token,url:v.download_url,
    })),response.metadata?._total??response.data.total,q.page);
  }
  async function resolve(q,file) {
    if (file.url) return file.url;
    requireValue(typeof file.shareFile==='string' && file.shareFile);
    const {data}=await sharePageCall('download',{}, {
      pwd_id:q.resource,stoken:file.stoken,fid_list:[file.id],fid_token_list:[file.shareFile],
    });
    const rows=Array.isArray(data)?data:data.list;
    const result=rows?.find(row=>row.fid==null || String(row.fid)===String(file.id));
    return result?.download_url;
  }
