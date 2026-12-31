'use strict'
// First validate JSON syntax. Then compare decoded member names inside each
// object. JSON.parse alone silently accepts a second value for an existing key.
function parse(text){
 const s=text.replace(/^\uFEFF/,'')
 const result=JSON.parse(s,(_k,v)=>{
  if(typeof v==='number'&&!Number.isFinite(v))throw Error('JSON 数值超出有限范围')
  return v
 })
 const scopes=[]
 for(const token of s.matchAll(/"(?:[^"\\]|\\.)*"\s*:|"(?:[^"\\]|\\.)*"|[{}]/g)){
  const v=token[0]
  if(v==='{')scopes.push(new Set())
  else if(v==='}')scopes.pop()
  else if(v.endsWith(':')){
   const name=JSON.parse(v.slice(0,-1))
   const fields=scopes.at(-1)
   if(fields.has(name))throw Error('JSON 对象存在同名字段')
   fields.add(name)
  }
 }
 return result
}
module.exports=parse
