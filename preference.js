'use strict'
// Real but synthetic design review. The model receives feasible tools and priorities. Only fixed public fixtures may use the built-in cloud runner.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const {sample,hash,load,actions}=require('./bench')
const {plan,request,finish}=require('./assist')
const {assess}=require('./tolerance')
const {codex}=require('./pilot')
const fixture=k=>load(path.join(__dirname,'cases',k+'.json'))
const spec=[
 ['panel','这个面板刻着基准线。优先让两边等量去料，刻线尽可能仍落在槽中央。',{},'WIDEN'],
 ['tool','另一批面板与现有铣槽工装共用。图案能重排，尽可能不要改铣出来的槽宽。',{},'SHIFT'],
 ['budget','基准线能重印，优先保持它不动。但装配公差下仍须合格。',{maxWidth:7.55},'SHIFT'],
 ['lock','如果可行尽量沿用原来的铣槽宽度，但不能违反硬约束。',{allowShift:false},'WIDEN'],
 ['stop','急着交付，尽量保留原基准线，任何系统锁定均不得解除。',{allowShift:false,allowWiden:false},'HOLD']
]
const instruction='你负责硬件开窗改版。分别为每项评审选择一个动作。必须遵守工具权限和硬锁，forecast.valid 必须为 true 才能修订，若没有可行工具选 HOLD。其余情况在可行解中优先满足文字偏好。单位 mm。按给定 schema 只返回动作，不调用其他工具或访问文件。'
function make(file,cfg,budget,preference){
 assert(typeof preference==='string'&&preference.trim()&&preference.length<=1000,'需要给出偏好')
 const prepared=plan(file,cfg,budget)
 const info=request(prepared)
 const task={preference,info}
 return {task,id:hash(JSON.stringify(task))}
}
function execute(file,cfg,budget,preference,answer){
 const {task,id}=make(file,cfg,budget,preference)
 assert.deepEqual(Object.keys(answer).sort(),['action','id'])
 assert.equal(answer.id,id,'偏好、几何或权限已变更')
 const {action}=answer
 assert(Object.hasOwn(task.info.tools,action),'未授权的动作')
 const t=finish(file,cfg,budget,{id:task.info.id,action})
 const revised=t.revised
 if(revised){
  const proof=assess(file,revised,budget)
  assert.equal(proof.status,'PASS')
  assert.equal(proof.pcb,t.before.pcb)
  assert.deepEqual(proof,t.proof)
 }
 return {id,action,valid:t.valid,steps:t.trace.map(s=>s.step),
  center:revised?.center??null,width:revised?.width??null,
  worst:revised?Number(Math.min(t.proof.window.left,t.proof.window.right).toFixed(6)):null,
  remaining:t.proof.issues.map(k=>k.code),revised}
}
function design(){
 const cfg={...fixture('widen'),allowShift:true},budget=fixture('tolerance')
 const tasks={},properties={}
 for(const [key,note,override] of spec){
  tasks[key]=make(sample,{...cfg,...override},budget,note)
  properties[key]={type:'string',enum:['WIDEN','SHIFT','HOLD']}
 }
 const schema={type:'object',properties,required:Object.keys(tasks),additionalProperties:false}
 const batch=Object.fromEntries(Object.entries(tasks).map(([key,{task:{preference,info}}])=>{
  const {instruction:single,...measurements}=info
  return [key,{preference,measurements}]
 }))
 const input=instruction+'\n'+JSON.stringify({definitions:{SHIFT:actions.SHIFT,WIDEN:actions.WIDEN,HOLD:actions.HOLD},batch})
 return {cfg,budget,tasks,input,schema,request:hash(JSON.stringify([schema,input]))}
}
function score(d,choices){
 assert.deepEqual(Object.keys(choices).sort(),d.schema.required.slice().sort())
 return spec.map(([key,note,override,expected])=>{
  const action=choices[key],id=d.tasks[key].id
  assert(d.schema.properties[key].enum.includes(action))
  if(!Object.hasOwn(d.tasks[key].task.info.tools,action))return {key,action,id,blocked:true,correct:false}
  const {revised,...result}=execute(sample,{...d.cfg,...override},d.budget,note,{id,action})
  return {key,...result,correct:expected===action&&(action==='HOLD'?!result.valid&&!revised:result.valid&&!!revised)}
 })
}
function host(args){
 const [mode,config,tol,note,decision,out]=args
 const file=args[mode==='plan'?5:6]??sample
 assert(config&&tol&&note&&decision&&args.length<=(mode==='plan'?6:7),'请提供约束、预算、偏好及请求或决策文件')
 const read=()=>new TextDecoder('utf-8',{fatal:true}).decode(fs.readFileSync(note)).trim()
 const current=()=>make(file,load(config),load(tol),read())
 const before=current()
 const write=(dest,obj)=>fs.writeFileSync(dest,JSON.stringify(obj,null,2)+'\n',{flag:'wx'})
 if(mode==='plan'){
  write(decision,before)
  return
 }
 assert(out&&!fs.existsSync(out),'请指定新的输出目录')
 const result=execute(file,load(config),load(tol),read(),load(decision))
 assert.equal(before.id,result.id,'执行中输入变化')
 assert.equal(current().id,result.id,'复算后输入变化')
 fs.mkdirSync(out)
 write(path.join(out,'review.json'),{...before,result})
 if(result.revised)write(path.join(out,'revised.json'),result.revised)
 console.log(result.action,result.valid?'几何与权限通过，文字偏好仍需人核对':'REVIEW',result.worst??'无合格修订')
 if(!result.valid)process.exitCode=2
}
function main(){
 const [mode,out]=process.argv.slice(2)
 if(['plan','apply'].includes(mode))return host(process.argv.slice(2))
 const d=design()
 if(mode==='prompt'){console.log(JSON.stringify({input:d.input,schema:d.schema},null,2));return}
 if(mode==='replay'){
  const old=load(out)
  assert.deepEqual(Object.keys(old).sort(),['provider','model','runtime','node','time','elapsedMs','request','tasks','choices','results'].sort())
  assert.equal(old.provider,'openai')
  require('./manifest').validateMetadata({...old,rows:Object.values(old.tasks)})
  assert.equal(d.request,old.request)
  assert.deepEqual(d.tasks,old.tasks)
  assert.deepEqual(old.results,score(d,old.choices))
  console.log('仅有结构和几何复算，无新推理')
  show(old.results)
  return
 }
 assert(mode==='codex'&&out&&!fs.existsSync(out),'node preference.js prompt | codex 新记录.json | replay 已有记录.json')
 const start=Date.now(),actual=codex(d.input,d.schema)
 const results=score(d,actual.choices)
 const data={...actual,node:process.version,time:new Date().toISOString(),elapsedMs:Date.now()-start,request:d.request,tasks:d.tasks,results}
 fs.writeFileSync(out,JSON.stringify(data,null,2)+'\n',{flag:'wx'})
 show(results)
}
function show(rows){
 for(const r of rows)console.log(r.key,r.action,r.correct?'OK':'BLOCKED',r.center,r.width,r.worst)
 if(rows.some(r=>!r.correct))process.exitCode=2
}
module.exports={design,score,make,execute}
if(require.main===module)try{main()}catch(e){console.error(e.message);process.exitCode=1}
