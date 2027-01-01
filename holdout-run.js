'use strict'
// Independent scenarios, frozen prompt and action menu shared with twin-agent.
// Do not use the expected policy as part of the model input.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path')
const {batch,grade,verify}=require('./twin-agent')
const {prepare,sample,fixture,json}=require('./panel')
const {load}=require('./bench')
const {codex}=require('./pilot')
const recorded=path.join(__dirname,'evidence/twin-holdout.json')
function setup(){
 const items=require('./holdout')({prepare,sample,fixture,load})
 const keys=items.map(t=>t.key),policy=items.map(t=>t.goal)
 assert(keys.every(k=>/^[A-Za-z0-9_]{1,12}$/.test(k))&&new Set(keys).size===items.length)
 assert(policy.every(p=>['web','growth','shift','stop','single'].includes(p)))
 const d=batch(items.map(t=>prepare(sample,t.p,t.note)),keys)
 return {d,custom:{keys,policy}}
}
function summary(d,custom,record){
 const results=verify(d,record,custom)
 const score=rows=>rows.filter(r=>r.correct).length
 const baseline={}
 for(const choice of ['A','B','C','HOLD']){
  const choices=Object.fromEntries(custom.keys.map(k=>[k,choice]))
  baseline[choice]=score(grade(d,choices,custom))
 }
 return {total:results.length,correct:score(results),baseline,blocked:results.filter(r=>r.status==='BLOCKED').length,
  refused:results.filter(r=>r.status==='HOLD').length,geometry:results.filter(r=>r.status==='GEOMETRY_OK').length}
}
function main(){
 const [mode,out]=process.argv.slice(2)
 const {d,custom}=setup()
 if(mode==='prompt'){console.log(json({input:d.prompt,schema:d.schema}));return}
 let record
 if(mode==='codex'){
  assert(out&&!fs.existsSync(out),'需要新记录路径')
  const start=Date.now(),reply=codex(d.prompt,d.schema)
  record={...reply,node:process.version,elapsedMs:Date.now()-start,time:new Date().toISOString(),tasks:d.tasks,
    request:d.request,results:grade(d,reply.choices,custom)}
  assert.deepEqual(setup(),{d,custom},'调用期间样板或任务发生变化')
  fs.writeFileSync(out,json(record),{flag:'wx'})
 }else{
  assert(mode==='replay','node holdout-run.js prompt | codex 新档案.json | replay [档案.json]')
  record=load(out||recorded)
  console.log('仅复验已归档动作，不重新调用模型或认证签发者')
 }
 const view=summary(d,custom,record)
 console.log(json(view))
 if(view.correct!==view.total)process.exitCode=2
}
module.exports={setup,summary,recorded}
if(require.main===module)try{main()}catch(e){console.error(e.message);process.exitCode=1}
