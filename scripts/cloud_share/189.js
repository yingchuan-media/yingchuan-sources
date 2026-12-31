  const shareApi='https://cloud.189.cn/api/open/';
  async function list(q) {
    const params={shareCode:q.resource,...(q.pass?{accessCode:q.pass}:{})};
    const info=await request(shareApi+'share/getShareInfoByCodeV2.action',{params});
    requireValue(!info.errorCode && info.shareId!=null);
    const shareId=checkedId(info.shareId);
    if (info.isFolder===false || Number(info.isFolder)===0) {
      requireValue(!q.parent && q.page===1);
      return listing([{id:info.fileId,name:info.fileName,dir:false,shareId,url:info.downloadUrl}],1,1);
    }
    const v=await request(shareApi+'share/listShareDir.action',{params:{
      ...params,shareId,fileId:q.parent||checkedId(info.fileId),pageNum:q.page,pageSize:batchSize,
      isFolder:true,orderBy:'filename',descending:false,
    }});
    const folder=v.fileListAO;
    requireValue(Array.isArray(folder?.fileList) || Array.isArray(folder?.folderList));
    const dirs=(folder.folderList||[]).map(r=>({id:r.id,name:r.name,dir:true}));
    const files=(folder.fileList||[]).map(r=>({id:r.id,name:r.name,dir:false,shareId,url:r.downloadUrl}));
    return listing(dirs.concat(files),folder.count??v.count,q.page);
  }
  async function resolve(q,file) {
    if (file.url) return file.url;
    const data=await request(shareApi+'file/getFileDownloadUrl.action',{params:{
      shareId:file.shareId,fileId:file.id,dt:1,
    }});
    return data.fileDownloadUrl||data.downloadUrl;
  }
