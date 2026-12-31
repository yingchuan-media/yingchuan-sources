  const shareApi='https://yun.123pan.com/b/api/share/';
  const publicOptions={anonymous:true,headers:{Referer:'https://yun.123pan.com/',platform:'web'}};
  async function list(q) {
    const {data}=await request(shareApi+'get',{...publicOptions,params:{
      shareKey:q.resource,SharePwd:q.pass,parentFileId:q.parent||'0',
      limit:batchSize,Page:q.page,next:0,orderBy:'file_id',orderDirection:'desc',
    }});
    requireValue(Array.isArray(data?.InfoList));
    return listing(data.InfoList.map(v=>({id:v.FileId,name:v.FileName,dir:v.Type===1,meta:v})),
      data.Total,q.page,String(data.Next)==='-1'?false:undefined);
  }
  async function resolve(q,file) {
    const v=file.meta;
    if (v.DownloadURL) return v.DownloadURL;
    const {data}=await request(shareApi+'download/info',{...publicOptions,json:{
      shareKey:q.resource,SharePwd:q.pass,fileId:file.id,etag:v.Etag,s3keyFlag:v.S3KeyFlag,size:v.Size,
    }});
    return data?.DownloadURL;
  }
