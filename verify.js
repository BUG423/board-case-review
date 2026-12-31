const fs=require('node:fs'),assert=require('node:assert/strict')
const [file,baseline]=process.argv.slice(2)
const r=JSON.parse(fs.readFileSync(baseline)),parts=new Map(),refs=new Map(),nets=new Map()
let pcb=false,outline
for(const line of fs.readFileSync(file,'utf8').split(/\r?\n/)){
 if(!line.trim())continue
 const pos=line.indexOf('||')
 assert(pos>0,'记录格式不支持')
 const {id,type}=JSON.parse(line.slice(0,pos)),v=JSON.parse(line.slice(pos+2).replace(/\|$/,''))
 if(type==='DOCHEAD')pcb=v.docType==='PCB'
 if(!pcb)continue
 if(type==='COMPONENT')parts.set(id,v)
 if(type==='ATTR'&&v.key==='Designator')refs.set(id,v)
 if(type==='PAD_NET'){
  const [,parent,num]=JSON.parse(id)
  if(!nets.has(parent))nets.set(parent,new Map())
  const map=nets.get(parent)
  if(map.has(num))assert.equal(map.get(num),v.padNet,'同编号焊盘网络冲突')
  map.set(num,v.padNet)
 }
 if(type==='POLY'&&v.polyType==='BOARD_OUTLINE'){
  assert(!outline&&v.path[0]==='R','仅支持单矩形板框')
  outline=v.path
 }
}
assert(outline&&parts.size>0)
const mm=x=>+(x*.0254).toFixed(3)
const names=new Map([...refs.values()].map(v=>[v.parentId,v.value]))
assert.equal(parts.size,r.parts.length)
assert.equal(new Set(names.values()).size,parts.size)
for(const [id,v] of parts){
 const ref=names.get(id),expected=r.parts.find(x=>x.ref===ref)
 assert(expected,'未知位号 '+ref)
 assert.deepEqual([mm(v.x),mm(-v.y),v.layerId,v.angle%360],[expected.x,expected.y,expected.layer,expected.angle%360],ref)
 assert.deepEqual(Object.fromEntries(nets.get(id)||[]),expected.nets,ref)
}
console.log(JSON.stringify({count:parts.size,size_mm:outline.slice(3,5).map(mm),status:'位置、层、角度和焊盘网络与基线一致'}))
