'use strict'
const fs=require('node:fs'),assert=require('node:assert/strict')
const mm=x=>+(x*.0254).toFixed(3)
const angle=x=>((x%360)+360)%360
function verify(text,r){
 const parts=new Map(),names=new Map(),nets=new Map(),seen=new Set()
 let pcb=false,boards=0,outline
 for(const line of text.split(/\r?\n/)){
  if(!line.trim())continue
  const pos=line.indexOf('||')
  assert(pos>0,'记录格式不支持')
  const {id,type}=require('./strict')(line.slice(0,pos)),v=require('./strict')(line.slice(pos+2).replace(/\|$/,''))
  if(type==='DOCHEAD'){
   pcb=v.docType==='PCB'
   if(pcb)assert.equal(++boards,1,'仅支持一个 PCB 文档')
  }
  if(!pcb)continue
  if(['COMPONENT','ATTR','PAD_NET'].includes(type)){
   assert(typeof id==='string'&&id&&!seen.has(type+id),'重复或缺少记录 ID')
   seen.add(type+id)
  }
  if(type==='COMPONENT'){
   assert([v.x,v.y,v.angle].every(Number.isFinite)&&[1,2].includes(v.layerId),'非法位置、角度或层')
   parts.set(id,v)
  }
  if(type==='ATTR'&&v.key==='Designator'){
   assert(typeof v.value==='string'&&v.value.trim()&&!names.has(v.parentId),'空位号或重复位号属性')
   names.set(v.parentId,v.value)
  }
  if(type==='PAD_NET'){
   const [kind,parent,num]=require('./strict')(id)
   assert(kind==='PAD_NET'&&typeof num==='string'&&num.trim()&&typeof v.padNet==='string','无效网络记录')
   if(!nets.has(parent))nets.set(parent,new Map())
   const map=nets.get(parent)
   if(map.has(num))assert.equal(map.get(num),v.padNet,'同编号焊盘网络冲突')
   map.set(num,v.padNet)
  }
  if(type==='POLY'&&v.polyType==='BOARD_OUTLINE'){
   assert(!outline&&Array.isArray(v.path)&&v.path[0]==='R'&&v.path.length>=5&&v.path.slice(1).every(Number.isFinite)&&v.path[3]>0&&v.path[4]>0,'仅支持有效单矩形板框')
   outline=v.path
  }
 }
 assert(outline&&parts.size>0,'缺少板框或器件')
 for(const id of [...names.keys(),...nets.keys()])assert(parts.has(id),'孤立位号或网络')
 assert.equal(parts.size,r.parts.length,'器件数变化')
 assert.equal(new Set(names.values()).size,parts.size,'位号重复或丢失')
 const baseline=new Map(r.parts.map(p=>[p.ref,p]))
 assert.equal(baseline.size,r.parts.length,'基线位号重复')
 for(const [id,v] of parts){
  const ref=names.get(id),expected=baseline.get(ref)
  assert(expected,'未知位号 '+ref)
  assert([expected.x,expected.y,expected.angle].every(Number.isFinite),'非法基线')
  assert.deepEqual([mm(v.x),mm(-v.y),v.layerId,angle(v.angle)],[expected.x,expected.y,expected.layer,angle(expected.angle)],ref+' 位置、层或角度变化')
  assert.deepEqual(Object.fromEntries(nets.get(id)||[]),expected.nets,ref+' 焊盘网络变化')
 }
 if(r.outlineMil!==undefined)assert.deepEqual(outline,r.outlineMil,'板框变化')
 return {count:parts.size,size_mm:outline.slice(3,5).map(mm),outlineCompared:r.outlineMil!==undefined,status:'位置、层、角度和焊盘网络与基线一致'}
}
module.exports=verify
if(require.main===module){
 const [file,baseline]=process.argv.slice(2)
 try{console.log(JSON.stringify(verify(fs.readFileSync(file,'utf8'),require('./strict')(fs.readFileSync(baseline,'utf8')))))}
 catch(err){console.error(err.message);process.exitCode=1}
}
