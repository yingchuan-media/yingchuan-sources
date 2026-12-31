  async function list(q) {
    const surl=q.resource.startsWith('1')?q.resource.slice(1):q.resource;
    if (q.pass) {
      await request('https://pan.baidu.com/share/verify',{params:{surl},form:{pwd:q.pass}});
    }
    const reply=await request('https://pan.baidu.com/share/list',{params:{
      shorturl:surl,root:q.parent?0:1,dir:q.parent||undefined,order:'name',desc:0,showempty:0,
      page:q.page,num:batchSize,web:1,clienttype:0,
    }});
    requireValue(Array.isArray(reply.list));
    return listing(reply.list.map(v=>({id:Number(v.isdir)===1?v.path:v.fs_id,
      name:v.server_filename,dir:Number(v.isdir)===1,url:v.dlink})),reply.total,q.page);
  }
  async function resolve(q,file) {
    // The account's listing must provide a direct media URL. Never substitute
    // a private-drive file ID, transfer the file or sign a download on its behalf.
    return file.url;
  }
