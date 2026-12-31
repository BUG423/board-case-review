'use strict'
// Host tool for an arbitrary board: no automatic upload, no command strings.
// Model chooses one authorised tool. Geometry decides whether a revision can be saved.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path')
const {run,sample,load,apply,summary,actions,hash}=require('./bench')
const {facts,local,describe}=require('./pilot')
const {assess}=require('./tolerance')
function moveForBudget(file,cfg,budget,before){
 const edges=before.input.edges
 const k=cfg.axis==='x'?0:1
 const required=cfg.width/2+budget.window.edgeError+budget.window.centerError+budget.assemblyShift
 const lo=before.rect[k]+required,hi=before.rect[k]+before.rect[k+2]-required
 if(lo>hi)return null
 const target=(Math.min(...edges)+Math.max(...edges))/2
 const center=Number(Math.min(hi,Math.max(lo,target)).toFixed(8))
 const shifted={...cfg,center}
 const s=assess(file,shifted,budget)
 assert.equal(s.pcb,before.pcb,'重新定位时板文件已变化')
 return s.status==='PASS'?shifted:null
}
function plan(file,cfg,budget){
 const before=run(file,cfg)
 const id=hash(JSON.stringify([before.request,budget]))
 const checks=assess(file,cfg,budget)
 assert.equal(before.pcb,checks.pcb,'输入板已变化')
 const options=Object.keys(before.candidates)
 if(!before.issues.length&&checks.status!=='PASS'){
  options.length=0
  if(checks.issues.every(i=>['WINDOW_GAP','WINDOW_EDGE'].includes(i.code))){
   if(cfg.allowShift===true&&moveForBudget(file,cfg,budget,before))options.push('SHIFT')
   if(cfg.allowWiden===true&&!checks.issues.some(i=>i.code==='WINDOW_EDGE'))options.push('WIDEN')
  }
  options.push('HOLD')
 }
 const p={id,before,checks,options,forecast:{}}
 for(const action of options.filter(a=>['SHIFT','WIDEN'].includes(a))){
  const t=attempt(file,cfg,budget,{id,action},p)
  p.forecast[action]={valid:t.valid,center:t.candidate.cfg.center,width:t.candidate.cfg.width,
   issues:t.proof.issues.map(i=>i.code),window:t.proof.window??null}
 }
 if(Object.keys(p.forecast).length&&!Object.values(p.forecast).some(f=>f.valid)&&!options.includes('HOLD'))options.push('HOLD')
 return p
}
function finish(file,cfg,budget,decision){
 const p=plan(file,cfg,budget)
 return attempt(file,cfg,budget,decision,p)
}
function attempt(file,cfg,budget,decision,p){
 const {before,checks,options,id}=p
 assert.deepEqual(Object.keys(decision).sort(),['action','id'],'只允许请求指纹和动作')
 const {action}=decision
 assert.equal(decision.id,id,'板、约束或公差预算已更新，拒绝旧决策')
 assert(options.includes(action),'工具未授权或条件不满足')
 const nominal=Object.hasOwn(before.candidates,action)?apply(file,before,action):
  action==='SHIFT'?run(file,moveForBudget(file,cfg,budget,before)):before
 const trace=[{step:'INPUT',check:checks}]
 const check=r=>{
  const s=assess(file,r.cfg,budget)
  assert.equal(s.pcb,before.pcb,'PCB 已改变')
  return s
 }
 let candidate=nominal,proof=check(nominal)
 if(nominal.request!==before.request)trace.push({step:'NOMINAL',check:proof,width:nominal.cfg.width,center:nominal.cfg.center})
 if(action==='SHIFT'&&proof.status!=='PASS'){
  const feasible=moveForBudget(file,cfg,budget,before)
  if(feasible){
   candidate=run(file,feasible)
   proof=check(candidate)
   trace.push({step:'EDGE',check:proof,width:feasible.width,center:feasible.center})
  }
 }
 // Only expand when explicitly authorised. Search to the next 1 um in width.
 if(action==='WIDEN'&&proof.stage==='worst-case'&&proof.issues.length&&
    proof.issues.every(i=>i.code==='WINDOW_GAP')){
  const deficit=cfg.margin-Math.min(proof.window.left,proof.window.right)
  const width=Math.ceil((nominal.cfg.width+2*deficit)*1000-1e-8)/1000
  if(width>cfg.maxWidth)trace.push({step:'BLOCK',width,reason:'超过最大窗宽'})
  else{
   candidate=run(file,{...nominal.cfg,width})
   proof=check(candidate)
   trace.push({step:'BUDGET',check:proof,width})
  }
 }
 assert.equal(candidate.pcb,before.pcb)
 for(const k of Object.keys(cfg))if(k!==(action==='SHIFT'?'center':action==='WIDEN'?'width':''))assert.deepEqual(candidate.cfg[k],cfg[k])
 const valid=proof.status==='PASS'
 const revised=valid&&candidate.request!==before.request?candidate.cfg:null
 return {id,action,trace,valid,revised,before,candidate,proof}
}
function request(p){
 return {id:p.id,observations:facts(p.before),forecast:p.forecast,checks:p.checks.issues.map(i=>i.code),
  tools:Object.fromEntries(p.options.map(k=>[k,actions[k]])),
  instruction:'仅返回 id、action 两字段。使用允许的工具，优先保留锁定条件。缺测不可猜值。'}
}
async function main(){
 const [input,budgetName,decisionFile,out,file=sample,...more]=process.argv.slice(2)
 assert(input&&budgetName&&!more.length,'node assist.js 约束.json 公差.json [决策.json|--plan|--local=模型.gguf [新目录 [板.epcb2]]]')
 const cfg=load(input),budget=load(budgetName),p=plan(file,cfg,budget)
 if(!decisionFile||decisionFile==='--plan'){
  const text=JSON.stringify(request(p),null,2)
  if(out)fs.writeFileSync(out,text+'\n',{flag:'wx'})
  console.log(text)
  return
 }
 assert(out&&!fs.existsSync(out),'必须指定未存在的输出目录')
 let decision,model
 if(decisionFile.startsWith('--local=')){
  const x=facts(p.before)
  if(!x.codes.length&&p.checks.status!=='PASS'){
   x.codes=p.checks.issues.map(i=>['WINDOW_GAP','WINDOW_EDGE'].includes(i.code)?'WINDOW_CLEARANCE':i.code)
  }
  x.shiftAllowed=!!p.forecast.SHIFT?.valid
  x.widenAllowed=!!p.forecast.WIDEN?.valid
  const message=p.options.length===1&&p.options[0]==='HOLD'?
    '目前没有允许的合格改动。原因为 '+x.codes.join(', ')+'。选择工具：HOLD 暂停，KEEP 无故障，MEASURE 补测数据。仅输出动作代号。':describe(x)
  model=await local([message],decisionFile.slice(8))
  decision={id:p.id,action:model.choices.T0}
 }else decision=load(decisionFile)
 const result=finish(file,load(input),load(budgetName),decision)
 console.log(summary(result.before))
 console.log('动作',result.action)
 for(const s of result.trace)console.log(s.step,s.reason||s.check.status,'宽',s.width??cfg.width,'最坏左余量',s.check?.window?.left??'待复核')
 assert.equal(plan(file,load(input),load(budgetName)).id,p.id,'复算期间输入已改变，未写出')
 const json=v=>JSON.stringify(v,null,2)+'\n'
 fs.mkdirSync(out)
 fs.writeFileSync(path.join(out,'trace.json'),json({...result,model,budget}),{flag:'wx'})
 if(result.revised)fs.writeFileSync(path.join(out,'revised.json'),json(result.revised),{flag:'wx'})
 if(!result.valid)process.exitCode=2
}
module.exports={plan,finish,request}
if(require.main===module)main().catch(e=>{console.error(e.message);process.exitCode=1})
