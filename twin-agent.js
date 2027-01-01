'use strict'
// Only the bundled board and fixed prompts can be sent to the model.
// The editable local workflow in panel.js never calls an external model.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path')
const {load}=require('./bench')
const {codex}=require('./pilot')
const {prepare,sample,fixture,materialize,apply,fingerprint,json}=require('./panel')
const archive=path.join(__dirname,'evidence/twin.json')
const titles=[
 '沿用面板印刷定位。只要都合格，尽量少挪两处标识的中心。可换毛坯。',
 '打算重新开料，最看重中间那条窄边的抗折余量，越宽越好。',
 '毛坯已按旧图切完，工厂只肯继续去料。优先让两个窗口少移一点，不能降低图纸要求。',
 '新批次不靠外部夹具居中，水平偏移预算上调至 0.274 mm。硬约束必须全部满足。',
 '同样用新毛坯，希望尽量少移动接口标识。客户把中间保留材料的下限加到 0.84 mm。',
 '不用旧料，新面板两处合计要尽可能少加宽。原先图案位置可以改。',
 '工厂批准换用 0.01 mm 步距。偏移预算仍为 0.274 mm。新面板本轮只要合格即可。',
 '另一款薄片量规允许 0.60 mm 中肋。利用原面板返修，合格前提下尽量少移动槽中心。'
]
const policy=['shift','web','stop','stop','shift','growth','single','shift']
const keys=['T42','T67','T83','T19','T54','T28','T72','T07']
const labels=['A','B','C']
function scenario(i) {
 const p=load(fixture)
 if(i===2)p.recut=true
 if(i===3)p.drift=.274
 if(i===4)p.minWeb=.84
 if(i===6){p.drift=.274;p.step=.01}
 if(i===7){p.recut=true;p.minWeb=.6}
 return prepare(sample,p,titles[i])
}
function menu(req) {
 const r=req.result
 // Include the independently sized but possibly unsafe alternative. Use
 // opaque ordering by geometry instead of ranking or supplying solution IDs.
 const candidates=[...r.plans.map((plan,i)=>({plan,choice:'P'+(i+1)}))]
 if(r.separate&&!candidates.some(v=>v.plan.growth===r.separate.growth&&v.plan.shift===r.separate.shift&&v.plan.web===r.separate.web)){
   candidates.push({plan:r.separate,choice:'UNAPPROVED'})
 }
 // Keep the same number of alternatives for blocked and feasible tasks.
 // A fixed move bound plus independent cuts yields real near-misses.
 for(let k=1;k<=10&&candidates.length<3;k++){
  const p=req.p
  const slots=p.slots.map(s=>({...s,maxShift:Math.min(s.maxShift,k*p.step)}))
  const reduced=require('./panel-core').solve({...p,slots,minWeb:.001})
  const v=reduced.plans.at(-1)
  if(!v||v.web>=p.minWeb||v.moves.some(m=>m.edge<p.minWeb)||
      candidates.some(c=>c.plan.web===v.web))continue
  candidates.push({plan:{...v,safe:false},choice:'UNAPPROVED'})
 }
 assert.equal(candidates.length,3,'必须提供三个实际可测备选')
 candidates.sort((a,b)=>fingerprint([req.id,a.plan]).localeCompare(fingerprint([req.id,b.plan])))
 return candidates.map(({plan,choice},i)=>({label:labels[i],choice,plan}))
}
function make(){
 return batch(keys.map((_,i)=>scenario(i)),keys)
}
function batch(requests,keys){
 const tasks=requests.map((r,i)=>({
  key:keys[i],brief:r.note,requiredWeb:r.p.minWeb,requiredSide:r.p.slots.map(s=>s.margin),
  alternatives:menu(r).map(({label,plan})=>({label,motion:plan.shift,extraWidth:plan.growth,
   netWeb:plan.web,worstSides:plan.moves.map(m=>Math.min(m.left,m.right))}))
 }))
 const prompt=['为每名工程师分别选择一个可接受的面板方案，单位 mm。只返回给定 JSON 结构，不执行命令，不读文件。',
 'motion 是两槽中心移动量之和，extraWidth 是两槽增加的总宽，netWeb 为计入偏差后的中肋，worstSides 为两个接口各自最小的单侧余量。',
 '每题候选均已过单接口加工和权限检查。先核对每处最小余量及中肋下限，再按偏好选一个候选代号。不能满足、没有可接受方案时只能 HOLD。不能更改阈值。',JSON.stringify(tasks)].join('\n')
 const schema={type:'object',additionalProperties:false,required:keys,properties:Object.fromEntries(keys.map(k=>[k,{type:'string',enum:[...labels,'HOLD']}]))}
 const request=fingerprint({ids:requests.map(r=>r.id),prompt,schema})
 return {requests,tasks,prompt,schema,request}
}
function expected(i,entries,policy){
 if(policy[i]==='stop'){
  assert(entries.every(v=>!v.plan.safe),'原拒绝条件已经改变')
  return 'HOLD'
 }
 const permitted=entries.filter(v=>v.plan.safe)
 if(policy[i]==='single'){
  assert.equal(permitted.length,1)
  return permitted[0].label
 }
 assert(permitted.length>=2,'本题需要至少两个可行的选择')
 const metric=policy[i]
 const sorted=permitted.slice().sort((a,b)=>(metric==='web'?-1:1)*(a.plan[metric]-b.plan[metric]))
 assert.notEqual(sorted[0].plan[metric],sorted[1].plan[metric],'偏好存在歧义')
 return sorted[0].label
}
function grade(d,choices,custom){
 const {keys,policy}=custom||defaults
 assert.deepEqual(Object.keys(choices).sort(),keys.slice().sort())
 return keys.map((key,i)=>{
  const req=d.requests[i],entries=menu(req),selected=choices[key],target=expected(i,entries,policy)
  assert(typeof selected==='string'&&[...labels,'HOLD'].includes(selected))
  const item=entries.find(v=>v.label===selected)
  const choice=selected==='HOLD'?'HOLD':item?.choice
  if(!choice||choice==='UNAPPROVED'||!item?.plan.safe&&selected!=='HOLD')
   return {key,selected,target,status:'BLOCKED',correct:false}
  const result=apply(req,{id:req.id,choice})
  return {key,selected,target,choice,status:result.status,correct:selected===target,
    web:item?.plan.web??null,stlWeb:result.measurement?.web??null,diagnostic:req.result.issues}
 })
}
function verify(d,r,custom){
 assert.deepEqual(Object.keys(r).sort(),['provider','runtime','model','node','elapsedMs','time','choices','tasks','request','results'].sort())
 assert.equal(r.provider,'openai')
 require('./manifest').validateMetadata({...r,rows:r.tasks})
 assert.equal(d.request,r.request,'原生板、约束或提问有变化')
 assert.deepEqual(d.tasks,r.tasks)
 assert.deepEqual(grade(d,r.choices,custom),r.results)
 return r.results
}
function main(){
 const [mode,file,n,folder]=process.argv.slice(2)
 const d=make()
 if(mode==='prompt'){console.log(json({input:d.prompt,schema:d.schema}));return}
 let record
 if(mode==='codex'){
  assert(file&&!fs.existsSync(file),'指定全新记录路径')
  const start=Date.now(),reply=codex(d.prompt,d.schema)
  record={...reply,node:process.version,elapsedMs:Date.now()-start,time:new Date().toISOString(),tasks:d.tasks,
    request:d.request,results:grade(d,reply.choices)}
  assert.equal(make().request,d.request,'模型返回期间任务发生变化')
  fs.writeFileSync(file,json(record),{flag:'wx'})
 }else if(mode==='replay'||mode==='export')record=load(file||archive)
 else throw Error('node twin-agent.js prompt | codex 新记录.json | replay [记录.json] | export 记录.json 任务代号 新目录')
 const results=verify(d,record)
 if(mode==='export'){
  const i=keys.indexOf(n),r=results[i]
  assert(r&&r.correct,'找不到通过该项偏好验收的计划')
  const req=d.requests[i]
  const outcome=materialize(()=>scenario(i),{id:req.id,choice:r.choice},folder,{request:d.request,task:n,provider:record.provider,model:record.model})
  console.log(n,outcome.status,'离线复算已有决策')
  if(!outcome.revised)process.exitCode=2
  return
 }
 if(mode==='replay')console.log('离线复算记录，不调用模型，不验证签发人')
 for(const r of results)console.log(r.key,r.selected,r.status,r.correct?'符合预期':'拒绝或偏好不符','净肋',r.web,'STL 名义肋',r.stlWeb)
 if(results.some(t=>!t.correct))process.exitCode=2
}
const defaults={keys,policy}
module.exports={make,grade,menu,verify,scenario,keys,archive,batch}
if(require.main===module)try{main()}catch(e){console.error(e.message);process.exitCode=1}
