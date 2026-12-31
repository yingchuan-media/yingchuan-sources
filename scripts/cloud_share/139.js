  function field(xml,name) {
    const match=new RegExp('<'+name+'(?:\\s[^>]*)?>([\\s\\S]*?)</'+name+'>','i').exec(xml);
    if (!match) return '';
    const text=match[1].trim();
    if (name==='getOutLinkInfoRes') return text;
    if (text.startsWith('<![CDATA[') && text.endsWith(']]>')) return text.slice(9,-3);
    return text.replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"').replace(/&amp;/g,'&');
  }
  async function list(q) {
    const first=(q.page-1)*batchSize+1;
    const text='<getOutLinkInfo><getOutLinkInfoReq><linkID>'+q.resource+'</linkID><passwd>'+q.pass+
      '</passwd><pCaID>'+checkedId(q.parent||'root')+'</pCaID><bNum>'+first+'</bNum><eNum>'+
      (first+batchSize-1)+'</eNum></getOutLinkInfoReq></getOutLinkInfo>';
    const raw=await request('https://openapi.yun.139.com/open-ai-space/richlifeApp/idaasV3/devapp/getOutLinkInfo',
      {headers:{Accept:'application/xml'},text});
    requireValue(!/<!DOCTYPE|<!ENTITY/i.test(raw) && /resultCode=["'](?:0|000000)["']/.test(raw));
    const data=field(raw,'getOutLinkInfoRes');
    requireValue(data);
    const rows=[];
    const parts=/<outLink(Ca|Co)Info(?:\s[^>]*)?>([\s\S]*?)<\/outLink\1Info>/gi;
    let match;
    while ((match=parts.exec(data))) {
      const prefix=match[1].toLowerCase(), row=match[2];
      const dir=prefix==='ca';
      const label=field(row,prefix+'Name');
      const suffix=field(row,'coSuffix').replace(/^\./,'');
      rows.push({id:field(row,prefix+'ID'),dir,
        name:dir || !suffix || label.toLowerCase().endsWith('.'+suffix.toLowerCase())?label:label+'.'+suffix,
        url:field(row,'downloadUrl')||field(row,'playUrl')});
    }
    return listing(rows,field(data,'nodNum'),q.page);
  }
  async function resolve(q,file) {
    return file.url;
  }
