'use strict'
// Manual observations only. Never infer a clearance from the CAD file.
const fs=require('node:fs'),assert=require('node:assert/strict')
const {isDeepStrictEqual}=require('node:util')
const {load,hash}=require('./bench')
const {sample,fixture,prepare,apply,fingerprint,json}=require('./panel')
const points=['J1L','J1R','J2L','J2R','web']
function blank(){
 const req=prepare(sample,load(fixture),'Twin P1')
 const {spec,assets}=apply(req,{id:req.id,choice:'P1'})
 const target={pcb:req.pcb,problem:fingerprint(req.p),panel:hash(assets.stl)}
 assert.deepEqual(target,{
  pcb:'7e41641b38f8b7618c26c5ad66fc54c1577c73395f72906ccab1261e55c7db32',
  problem:'4bdff5bba6dc10afe25a16be79c20c46ff1bd23607786b299c20c66e82d24bd2',
  panel:'ecefd278214118089a178743c21d709c4963c5efe8fe9005588a221b44fbbc52'
 },'原板、约束或量规已变，当前版本只支持夹具对中的 Twin P1')
 return {schema:'Twin-P1/1',unit:'mm',sectionHeight:8.5,target,windows:spec.windows,
  source:null,uncertaintyConfirmed:null,runs:[1,2,3].map(run=>({
   run,remounted:null,centered:null,
   ...Object.fromEntries(points.map(k=>[k,{value:null,u:null}]))
  }))}
}
function fields(obj,names,where){
 assert(obj&&Object.getPrototypeOf(obj)===Object.prototype&&
  Object.keys(obj).every(k=>names.includes(k)),where+' 不是规定对象或含额外字段')
}
function um(x,pos,key){
 if(x==null)return null
 assert(Number.isFinite(x),key+' 须为有限数或 null')
 const n=Math.round(x*1000)
 assert(x===n/1000&&n>=(pos?1:0)&&n<=50800,
  key+' 须为 0.001 mm 整数倍，读数非负，不确定度为正，均不得超过板宽')
 return n
}
function audit(form){
 const template=blank(),issues=[],rows=[]
 fields(form,Object.keys(template),'测量表')
 for(const key of ['schema','unit','sectionHeight','target','windows'])
  assert(isDeepStrictEqual(form[key],template[key]),key+' 与当前 Twin P1 不符')
 const source=form.source??null
 assert([null,'MEASURED','SIMULATED'].includes(source),'来源应为 MEASURED、SIMULATED 或 null')
 const issue=(run,point,code)=>issues.push({run,point,code})
 if(!source)issue(null,'source','UNDECLARED')
 function confirm(v,run,key){
  assert(v==null||typeof v==='boolean',key+' 必须为布尔值或 null')
  if(v!==true)issue(run,key,'UNCONFIRMED')
 }
 confirm(form.uncertaintyConfirmed,null,'uncertaintyConfirmed')
 const runs=form.runs??[]
 assert(Array.isArray(runs)&&runs.length<=3,'只接收三次独立复装')
 const seen=new Set()
 for(const item of runs){
  if(item==null)continue
  fields(item,Object.keys(template.runs[0]),'复装记录')
  assert([1,2,3].includes(item.run)&&!seen.has(item.run),'复装编号应是互不重复的 1、2、3')
  seen.add(item.run)
 }
 const ribs=[]
 for(const run of [1,2,3]){
  const item=runs.find(v=>v?.run===run)
  if(!item){issue(run,'run','MISSING');continue}
  confirm(item.remounted,run,'remounted')
  confirm(item.centered,run,'centered')
  const lows={}
  for(const point of points){
   const p=item[point]??{},key=run+'.'+point
   fields(p,['value','u'],key)
   const v=um(p.value,false,key+'.value'),u=um(p.u,true,key+'.u')
   const required=point==='web'?800:300
   if(v==null||u==null){
    if(v==null)issue(run,point+'.value','MISSING')
    if(u==null)issue(run,point+'.u','MISSING')
    continue
   }
   const lo=v-u,hi=v+u
   lows[point]=lo
   const status=hi<required?'BELOW':lo<=required?'BORDERLINE':'ABOVE'
   if(status!=='ABOVE')issue(run,point,status)
   rows.push({run,point,value:p.value,u:p.u,lower:lo/1000,upper:hi/1000,
    required:required/1000,reserve:(lo-required)/1000,status})
   if(point==='web'){
    ribs.push({lo,hi})
    if(lo>1020||hi<820)issue(run,point,'OUTSIDE_P1')
   }
  }
  // For the prescribed 8 mm envelope a 9.08 mm cut may be 0.10 mm wider.
  for(const ref of ['J1','J2'])if(lows[ref+'L']!=null&&lows[ref+'R']!=null&&
    lows[ref+'L']+lows[ref+'R']>1180)issue(run,ref,'OUTSIDE_P1')
 }
 // Same panel throughout. The three intervals for the minimum web must overlap.
 if(ribs.length===3&&Math.max(...ribs.map(r=>r.lo))>Math.min(...ribs.map(r=>r.hi)))
  issue(null,'web','INCONSISTENT')
 const sampleOnly=source==='MEASURED'&&!issues.length&&rows.length===15
 return {source,status:sampleOnly?'DECLARED_SAMPLE_SECTION_OK':
  source==='SIMULATED'?'SIMULATED_ONLY':'REVIEW',sampleOnly,
  scope:'手工录入，不能证明来源或复装独立性。仅限同一夹具对中样件的水平截面，不作批次、制造或安全签核。',
  unit:'mm',sectionHeight:template.sectionHeight,target:template.target,issues,rows}
}
function main(){
 const [mode,file,...rest]=process.argv.slice(2)
 assert(!rest.length&&(['blank','check'].includes(mode))&&(file||mode==='blank'),
  'node twin-measure.js blank [全新文件.json] 或 check 测量表.json')
 if(mode==='blank'){
  const out=json(blank())
  if(file)fs.writeFileSync(file,out,{flag:'wx'})
  else process.stdout.write(out)
  return
 }
 const report=audit(load(file))
 process.stdout.write(json(report))
 if(!report.sampleOnly)process.exitCode=2
}
module.exports={blank,audit}
if(require.main===module)try{main()}catch(e){
 console.error(e.syscall?'文件访问失败，请检查输入，输出禁止覆盖。':
  e instanceof SyntaxError?'JSON 格式无效':e.message)
 process.exitCode=1
}
