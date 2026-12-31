// Keep the recipes declarative so the same package runs on desktop and Android.
export const input = (id, label, placeholder) => ({id, type:'textField', label, placeholder, required:true, action:'execute'});
export const field = (key, title) => ({component:'card', title, path:'$.' + key, data:true});
export const label = (key, equals, text) => ({component:'text', path:'$.' + key, equals, text});
// Bind an image URL from its containing object. Android parses a scalar root as JSON.
export const picture = (path, src, alt) => ({component:'image', path, bind:{src}, alt});
export const card = (path, title, components) => ({component:'card', path, bind:{title}, components, data:true});
export const note = text => ({component:'text', text});
const ua = 'YingchuanSources/1.0 (+https://github.com/yingchuan-media/yingchuan-sources)';

export function query(id, name, description, url, inputs, components, options = {}) {
  const {css, attr = 'text', json, empty = '请检查关键词或稍后重试。'} = options;
  const headers = {Accept:css ? 'text/html' : 'application/json', 'User-Agent':ua, ...options.headers};
  const body = json ? {body:{$json:json}} : {};
  if (json) headers['Content-Type'] = 'application/json; charset=utf-8';
  return {id, name, description, mode:'recipe', featured:true, recipe:{
    inputs, request:{method:json ? 'POST' : 'GET', url, headers, ...body, responseType:css ? 'text' : 'json', timeoutMs:20000, retries:0},
    extract:css ? {type:'css', rule:css, attr, each:true} : {type:'jsonpath',rule:'$'},
    output:{type:'components', components, empty:{component:'empty', title:'暂无结果', text:empty}}
  }};
}
