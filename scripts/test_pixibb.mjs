import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import vm from 'node:vm';

const bundle = JSON.parse(readFileSync(new URL('../plugins/hp-pixibb.ycplugin',import.meta.url)));

function fixture(body,headers = {}) {
  const host = {
    storage:new Map(),
    error:(code,message)=>Object.assign(new Error(message),{code}),
    http:{request:async req=>{
      assert.equal(new URL(req.url).host,new URL(bundle.manifest.loginUrl).host);
      return {status:403,body,headers};
    }},
  };
  return vm.runInNewContext(bundle.files['main.js'].replace('export default ',''),{host, URL, URLSearchParams});
}

test('PixiBB distinguishes static rejection from a browser challenge',async()=>{
  const request = {id:'latest',page:1};
  for (const html of ['<title>Attention Required!</title>Sorry, you have been blocked','<title>Attention Required!</title>']){
    await assert.rejects(fixture(html).category(request),e=>e.code==='E_CF_BLOCKED' && !e.message.includes('打开站点'));
  }
  for (const [body,headers] of [['<title>Just a moment...</title>'],['',{'cf-mitigated':'challenge'}]]){
    await assert.rejects(fixture(body,headers).category(request),e=>e.code==='E_CF_REQUIRED' && e.message.includes('安全验证'));
  }
  await assert.rejects(fixture('Forbidden').category(request), e=>e.code==='E_HTTP');
});
