// Run the installed yc1 entries against synthetic, provider-shaped responses.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const ticket='b'.repeat(32),resource='share_DEMO',sharePass='u9Nc';
const domains={quark:'quark.cn',uc:'uc.cn',aliyun:'alipan.com','115':'115cdn.com',
  '123pan':'123pan.cn',baidu:'baidupcs.com','189':'ctyun.cn','139':'yun.139.com'};
const directory='folder12', name='电影.mp4', id='501', title='短片';
function client(n){
  const bundle=JSON.parse(readFileSync(new URL('../plugins/cloud-'+n+'.ycplugin',import.meta.url)));
  const m=bundle.manifest,code=bundle.files[m.entry];
  assert.ok(m.capabilities.includes('cloudShare'));
  assert.equal(m.integrity.files[m.entry],'sha256-'+createHash('sha256').update(code).digest('base64'));
  const state={calls:[],removed:false,denied:false,unsafe:false};
  state.url='https://files.'+domains[n]+'/sample.mp4';
  function reply(r){
    const u=new URL(r.url), path=u.pathname, v=Object.fromEntries(u.searchParams);
    assert.ok(m.permissions.http.some(x=>x===u.hostname || (x.startsWith('*.') && u.hostname.endsWith(x.slice(1)))));
    assert.equal(r.redirect,'manual');
    assert.equal(r.oauth,false);
    assert.doesNotMatch(path,/transfer|save|delete|recycle|copy|rename|\/move|\/upload/);
    const link=state.unsafe?'https://unlisted.example/movie.mp4':state.url;
    const payload=r.body?.startsWith('{')?JSON.parse(r.body):v;
    const fileName=state.removed?'renamed.mp4':name;
    switch(n){
      case 'quark': case 'uc':
        if (path.endsWith('/token')){
          assert.equal(payload.passcode,sharePass);
          return {data:{stoken:'volatile'}};
        }
        if(path.endsWith('/download')){
          assert.equal(payload.pwd_id,resource);
          assert.deepEqual(payload.fid_list,[id]);
          return {data:[{fid:id,download_url:link}]};
        }
        assert.equal(v.stoken,'volatile');
        return {data:{list:[{fid:directory,file_name:title,dir:true},{fid:id,file_name:fileName,
          dir:false,file_type:1,share_fid_token:'item-only'}]},metadata:{_total:2}};
      case 'aliyun':
        if(path.endsWith('/get_share_token'))return {share_token:'temporary'};
        assert.equal(r.headers['x-share-token'],'temporary');
        if(path.endsWith('download_url'))return {download_url:link};
        return {items:[{file_id:directory,type:'folder',name:title},{file_id:id,type:'file',name:fileName}]};
      case '123pan':
        assert.equal(r.omitCookies,true);
        if(path.endsWith('/download/info'))return {code:0,data:{DownloadURL:link}};
        assert.equal(v.SharePwd,sharePass);
        return {code:0,data:{InfoList:[{Type:1,FileName:title,FileId:directory},
          {Type:0,FileName:fileName,FileId:id,Size:10,Etag:'e',S3KeyFlag:'f'}],Next:'-1'}};
      case '115':
        assert.equal(v.receive_code,sharePass);
        if(path.endsWith('/downurl'))return {state:true,data:{url:{url:link}}};
        return {state:true,data:{list:[{cid:directory,n:title},{fid:id,n:fileName}]}};
      case 'baidu':
        if (path.endsWith('/verify')) return {errno:0};
        return {errno:0,list:[{isdir:1,path:'/folder12',server_filename:title},
          {isdir:0,fs_id:id,server_filename:fileName,dlink:link}]};
      case '189':
        if(path.includes('InfoByCode'))return {isFolder:true,shareId:'a',fileId:'root'};
        if(path.includes('DownloadUrl'))return {fileDownloadUrl:link};
        return {fileListAO:{fileList:[{id,name:fileName}],folderList:[{id:directory,name:title}]}};
      case '139':
        assert.match(r.body,/<linkID>share_DEMO<\/linkID>/);
        return '<result resultCode="0"><getOutLinkInfoRes><nodNum>2</nodNum><caLst><outLinkCaInfo><caID>'+directory+
          '</caID><caName>'+title+'</caName></outLinkCaInfo></caLst><coLst><outLinkCoInfo><coID>'+id+
          '</coID><coName>'+fileName+'</coName><playUrl>'+link+'</playUrl></outLinkCoInfo></coLst></getOutLinkInfoRes></result>';
    }
  }
  const host={error:(code,msg)=>Object.assign(new Error(msg),{code}),
    http:{request:async r=>{
      state.calls.push(r);
      if (state.denied) return {status:403,body:'private-error'};
      const res=reply(r);
      return {status:200,body:typeof res==='string'?res:JSON.stringify(res)};
    }}};
  const env=vm.createContext({host},{codeGeneration:{strings:false,wasm:false}});
  vm.runInContext(code.replace('export default','globalThis.plugin ='),env,{timeout:1000});
  const plugin=env.plugin;
  const browse=(filters={})=>plugin.category({id:'yc:share',page:1,filters:{ticket,resource,sharePass,...filters}});
  return {state,browse,plugin};
}

for (const n of Object.keys(domains)) {
  test(n+' share opens folders, checks file membership again and resolves only authorized media',async()=>{
    const {state,browse,plugin}=client(n);
    const result=await browse();
    assert.equal(result.hasMore,false);
    assert.equal(result.items.length,2);
    const [folder,file]=result.items;
    assert.ok(folder.id.startsWith('dir:share:'+ticket+':'));
    assert.equal(file.title,name);
    assert.doesNotMatch(JSON.stringify(result),/share_DEMO|u9Nc|volatile|item-only|temporary|https/);
    const child=await browse({folder:folder.id});
    const item=child.items[1];
    const detail=await plugin.detail({id:item.id});
    const episodeId=detail.lines[0].episodes[0].id;
    const play=()=>plugin.play({id:item.id,episodeId,shareResource:resource,sharePass});
    assert.equal((await play()).streams[0].url,state.url);
    state.unsafe=true;
    await assert.rejects(play,/分享/);
    state.unsafe=false;
    state.removed=true;
    await assert.rejects(play,/分享/);
    await assert.rejects(()=>plugin.play({episodeId}),/分享/);
  });
  test(n+' share rejects cross-share directories, unsafe parameters and permission failures',async()=>{
    const {state,browse}=client(n);
    for(const f of [{folder:'dir:share:'+('a'.repeat(32))+':other'},{resource:'https://fake.example'},
       {sharePass:'ab&password'},{ticket:'abc'}]) await assert.rejects(()=>browse(f),/分享/);
    assert.equal(state.calls.length,0);
    state.denied=true;
    await assert.rejects(()=>browse(),e=>e.code==='E_PERMISSION' && !e.message.includes('private-error'));
    assert.equal(state.calls.length,1);
  });
}
