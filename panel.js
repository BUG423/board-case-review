'use strict'
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const {hash,load}=require('./bench')
const {parse}=require('./native/read')
const {solve}=require('./panel-core')
const mesh=require('./panel-mesh')
const sample=path.join(__dirname,'native/Twin/pcb/Twin.epcb2')
const fixture=path.join(__dirname,'cases/twin.json')
const fingerprint=value=>hash(JSON.stringify(value))
const json=x=>JSON.stringify(x,null,2)+'\n'
function protocol(board,p) {
 const near=(x,y)=>Math.abs(x-y)<1e-7
 assert(board.rect&&!board.warnings.length,'板框或图元覆盖不足，请先处理读取警告')
 const [left,top,width,height]=board.rect
 assert(near(width,p.width),'面板宽度与矩形板不一致')
 let axis
 const refs=p.slots.map(s=>{
  const parts=board.parts.filter(j=>j.ref===s.ref)
  assert.equal(parts.length,1,'找不到唯一位号 '+s.ref)
  const j=parts[0]
  assert(j.layer===1&&j.angle===0&&j.pads.length>=1,'仅支持顶面零度且有实体焊盘的接口')
  assert(near(j.x-left,s.x),'板上横坐标与外部基准不一致')
  assert(j.y>=top&&j.y<=top+height,'器件原点在板外')
  assert(axis===undefined||near(axis,j.y),'两器件不在同一排')
  axis=j.y
  return {ref:s.ref,x:s.x,y:+(j.y-top).toFixed(8),pads:j.pads,nets:j.nets}
 })
 return {rect:board.rect,holes:board.holes,interfaces:refs}
}
function specFor(p,selected) {
 assert(selected&&selected.safe,'不能为未通过的方案生成面板')
 assert(Math.round(p.edgeError*1000)+Math.round(p.minWeb*1000)<=4000,'固定高度的面板上下边缘不满足要求')
 return {width:p.width,height:18,thickness:2,minWeb:p.minWeb,
  windows:selected.moves.map(({ref,center,width})=>({ref,center,width,bottom:4,height:9}))}
}
function prepare(file,p,note){
 assert(typeof note==='string'&&note.trim()&&note.length<=800,'需要描述本轮偏好')
 const result=solve(p)
 assert(Math.round(p.edgeError*1000)+Math.round(p.minWeb*1000)<=4000,'上下边缘过薄，无法用于固定高度面板')
 const bytes=fs.readFileSync(file)
 const board=parse(bytes),pcb=hash(bytes)
 const source=protocol(board,p)
 const proposal={version:1,pcb,source,p,note,result}
 return {id:fingerprint(proposal),...proposal}
}
function apply(req,answer) {
 const {id,...proposal}=req
 assert.equal(fingerprint(proposal),id,'请求内容已变化')
 assert.deepEqual(solve(req.p),req.result,'几何候选与当前输入不符')
 assert.deepEqual(Object.keys(answer).sort(),['choice','id'])
 assert.equal(req.id,answer.id,'板、外部约束或需求已变，决策作废')
 const {choice}=answer
 if(choice==='HOLD')return {choice,status:'HOLD',revised:null}
 assert(typeof choice==='string'&&/^P[1-3]$/.test(choice),'不接受计划外的命令')
 const selected=req.result.plans[Number(choice[1])-1]
 assert(selected?.safe,'不存在此可行方案')
 const revised={...req.p,slots:req.p.slots.map((s,i)=>({...s,center:selected.moves[i].center,width:selected.moves[i].width}))}
 const recheck=solve(revised)
 assert(recheck.before.safe,'修订后复读失败')
 assert.equal(recheck.before.web,selected.web)
 const spec=specFor(req.p,selected)
 const assets=mesh.build(spec)
 const measurement=mesh.inspect(assets.stl,spec)
 assert(measurement.ok,'STL 反读拒绝')
 const [a,b]=spec.windows
 const innerA=2*Math.round(a.center*1000)+Math.round(a.width*1000)
 const innerB=2*Math.round(b.center*1000)-Math.round(b.width*1000)
 assert.equal((innerB-innerA-4*Math.round(req.p.edgeError*1000))/2000,selected.web,'名义中肋复算不符')
 assert.equal(measurement.webRaw,Math.fround(innerB/2000)-Math.fround(innerA/2000),'中肋反读结果偏离')
 return {choice,status:'GEOMETRY_OK',revised,spec,measurement,assets}
}
// lstat also sees dangling links. Keep inode identities so an aborted run
// never recursively removes a directory or unlinks another run's files.
const stat=name=>fs.lstatSync(name,{bigint:true,throwIfNoEntry:false})
const same=(a,b)=>!!a&&!!b&&a.dev===b.dev&&a.ino===b.ino&&a.birthtimeNs===b.birthtimeNs
function discard(dir,owner,files){
 if(!same(owner,stat(dir)))return
 for(const [name,id] of files){
  const dest=path.join(dir,name)
  if(same(owner,stat(dir))&&same(id,stat(dest)))fs.unlinkSync(dest)
 }
 if(same(owner,stat(dir))&&!fs.readdirSync(dir).length)fs.rmdirSync(dir)
}
function vacant(dir){
 assert(!stat(dir),'请指定未存在的输出目录')
}
function publish(stage,dir,files){
 vacant(dir)
 if(process.platform==='win32'){
  // Windows refuses an existing destination directory, even an empty one.
  fs.renameSync(stage,dir)
  return
 }
 // POSIX rename can silently replace an empty directory. Reserve exclusively,
 // then link complete files without replacement, with review.json committed last.
 fs.mkdirSync(dir,{mode:0o700})
 const owner=stat(dir),linked=new Map()
 assert(owner?.isDirectory(),'输出目录已被替换')
 try{
  for(const [name,id] of files){
   assert(same(owner,stat(dir)),'输出目录已被替换')
   fs.linkSync(path.join(stage,name),path.join(dir,name))
   linked.set(name,id)
  }
 }catch(e){
  discard(dir,owner,linked)
  throw e
 }
}
function materialize(read,answer,dir,extra={}){
 assert(typeof dir==='string'&&dir,'请指定未存在的输出目录')
 dir=path.resolve(dir)
 vacant(dir)
 const req=read()
 const {assets,...result}=apply(req,answer)
 assert.equal(req.id,read().id,'输出前输入已发生变化')
 const data=new Map()
 if(assets){
  data.set('panel.stl',assets.stl)
  data.set('panel.svg',assets.svg)
  data.set('panel.scad',assets.scad)
  data.set('revised.json',json(result.revised))
 }
 data.set('review.json',json({req,result,extra}))
 const stage=fs.mkdtempSync(path.join(path.dirname(dir),'.twin-'))
 const owner=stat(stage),files=new Map()
 const check=()=>assert(owner?.isDirectory()&&same(owner,stat(stage)),'暂存目录已被替换')
 try{
  for(const [name,content] of data){
   check()
   const fd=fs.openSync(path.join(stage,name),'wx')
   try{
    files.set(name,fs.fstatSync(fd,{bigint:true}))
    fs.writeFileSync(fd,content)
   }finally{fs.closeSync(fd)}
  }
  if(assets){
   check()
   const verified=mesh.inspect(fs.readFileSync(path.join(stage,'panel.stl')),result.spec)
   assert.deepEqual(verified,result.measurement,'STL 回读与生成结果不一致')
   assert.deepEqual(load(path.join(stage,'revised.json')),result.revised)
  }
  assert.equal(req.id,read().id,'写出期间输入已改变，未签出复核记录')
  check()
  assert.equal(fs.readdirSync(stage).length,files.size,'暂存目录含意外文件')
  for(const [name,id] of files){
   const file=path.join(stage,name)
   assert(same(id,stat(file))&&fs.readFileSync(file).equals(Buffer.from(data.get(name))),'暂存内容已改变')
  }
  publish(stage,dir,files)
  return result
 }finally{
  discard(stage,owner,files)
 }
}
function main(){
 const [mode,cfg,note,decision,...tail]=process.argv.slice(2)
 assert(['plan','apply'].includes(mode)&&decision,'node panel.js plan 约束.json 偏好.txt 请求.json [板.epcb2] 或 apply 约束.json 偏好.txt 决策.json 新目录 [板.epcb2]')
 assert(tail.length<=(mode==='plan'?1:2),'多余参数')
 const input=tail[mode==='plan'?0:1]??sample
 const read=()=>prepare(input,load(cfg),new TextDecoder('utf-8',{fatal:true}).decode(fs.readFileSync(note)).trim())
 if(mode==='plan'){
  const req=read()
  fs.writeFileSync(decision,json(req),{flag:'wx'})
  console.log(req.id,req.result.status)
  for(const [i,p] of req.result.plans.entries())console.log('P'+(i+1),'总平移',p.shift,'总加宽',p.growth,'最坏中肋',p.web)
  console.log('HOLD 可暂停；只返回 id 和 choice。文字偏好需独立核对。')
  if(!req.result.plans.length)process.exitCode=2
 }else{
  const result=materialize(read,load(decision),tail[0])
  console.log(result.status,'只验声明尺寸，未作实物认证')
  if(!result.revised)process.exitCode=2
 }
}
module.exports={prepare,apply,materialize,protocol,specFor,sample,fixture,fingerprint,json}
if(require.main===module)try{main()}catch(e){console.error(e.message);process.exitCode=1}
