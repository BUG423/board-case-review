'use strict'
// Post-hoc local comparison. The model sees one public synthetic brief and
// one constant intent menu, never geometry, scoring policy, keys or examples.
const assert=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto')
const {pathToFileURL}=require('node:url')
const {load}=require('./bench')
const parse=require('./strict')
const {fingerprint,json}=require('./panel')
const {setup}=require('./holdout-run')
const {grade}=require('./twin-agent')
const {validateMetadata}=require('./manifest')
const intents=['MOVE','AREA','RIB','FIT','UNKNOWN']
const grammar={type:'object',additionalProperties:false,required:['intent'],
 properties:{intent:{type:'string',enum:intents}}}
const settings={temperature:0,maxTokens:48,threads:5,contextSize:2048,grammar}
function prompt(note){
 return [
  '识别工程师对双窗口面板的优先目标。合格性由程序另行检查，你只需理解需求，从下列代号中选一项。',
  'MOVE = 让两个窗口的中心位置尽量少移动。',
  'AREA = 尽量少加宽，减少开口面积的增加。',
  'RIB = 让两个开口之间保留的材料尽量宽。',
  'FIT = 只要求合格，没有其他偏好。',
  'UNKNOWN = 不确定、含糊或目标冲突。',
  '仅返回一个 JSON 对象，intent 字段为所选代号。',
  '工程师的需求：'+note
 ].join('\n')
}
function decode(reply){
 try{
  const obj=parse(reply)
  if(Object.keys(obj).length===1&&intents.includes(obj.intent))return obj.intent
 }catch{}
 return 'UNKNOWN'
}
function route(task,intent){
 const options=task.alternatives.filter(a=>a.netWeb>=task.requiredWeb&&
   a.worstSides.length===task.requiredSide.length&&a.worstSides.every((v,i)=>v>=task.requiredSide[i]))
 const hold=reason=>({label:'HOLD',reason})
 if(!options.length)return hold('NO_FIT')
 if(!intents.includes(intent)||intent==='UNKNOWN')return hold('UNKNOWN')
 if(intent==='FIT'&&options.length>1)return hold('NO_PREFERENCE')
 if(options.length===1)return {label:options[0].label,reason:'ONLY_FIT'}
 const metric={MOVE:'motion',AREA:'extraWidth',RIB:'netWeb'}[intent]
 options.sort((a,b)=>(intent==='RIB'?-1:1)*(a[metric]-b[metric]))
 if(options[0][metric]===options[1][metric])return hold('TIE')
 return {label:options[0].label,reason:'PREFERENCE'}
}
function study(){
 const {d,custom}=setup()
 const messages=d.tasks.map(t=>prompt(t.brief))
 const request=fingerprint({settings,messages,rows:d.tasks,ids:d.requests.map(r=>r.id)})
 return {d,custom,messages,request}
}
function evaluate(s,replies){
 const {d,custom}=s
 assert(Array.isArray(replies)&&replies.length===d.tasks.length&&replies.every(v=>typeof v==='string'))
 const routes=replies.map((reply,i)=>{
  const intent=decode(reply)
  return {intent,...route(d.tasks[i],intent)}
 })
 const choices=Object.fromEntries(routes.map((r,i)=>[d.tasks[i].key,r.label]))
 // Only the separate grading step receives the expected policy.
 const results=grade(d,choices,custom).map((r,i)=>({...routes[i],...r}))
 return {choices,results}
}
function verify(record){
 const s=study()
 assert.deepEqual(Object.keys(record).sort(),['provider','runtime','model','weights','node','elapsedMs','time',
  'request','messages','rows','results','choices','replies','settings'].sort())
 assert.equal(record.provider,'local-gguf')
 validateMetadata(record)
 assert.equal(s.request,record.request)
 assert.deepEqual(s.d.tasks,record.rows)
 assert.deepEqual(s.messages,record.messages)
 assert.deepEqual(settings,record.settings)
 const {choices,results}=evaluate(s,record.replies)
 assert.deepEqual(record.choices,choices)
 assert.deepEqual(record.results,results)
 const count=f=>results.filter(f).length
 return {model:record.model,total:results.length,correct:count(r=>r.correct),
  correctGeometry:count(r=>r.status==='GEOMETRY_OK'&&r.correct),
  otherGeometry:count(r=>r.status==='GEOMETRY_OK'&&!r.correct),
  noFit:count(r=>r.reason==='NO_FIT'),unsure:count(r=>r.status==='HOLD'&&r.reason!=='NO_FIT'),
  blocked:count(r=>r.status==='BLOCKED')}
}
async function run(messages,file){
 const {getLlama,LlamaChatSession}=await import(pathToFileURL(require.resolve('node-llama-cpp')).href)
 const h=crypto.createHash('sha256')
 for await(const chunk of fs.createReadStream(file))h.update(chunk)
 const weights=h.digest('hex')
 const llama=await getLlama({gpu:false,build:'never'})
 let model,context
 try{
  model=await llama.loadModel({modelPath:path.resolve(file)})
  const {contextSize,threads,temperature,maxTokens}=settings
  context=await model.createContext({contextSize,threads})
  const constraint=await llama.createGrammarForJsonSchema(grammar)
  const replies=[]
  for(const message of messages){
   const sequence=context.getSequence()
   const session=new LlamaChatSession({contextSequence:sequence})
   try{
    replies.push(await session.prompt(message,{temperature,maxTokens,grammar:constraint}))
   }finally{await session.dispose();await sequence.dispose()}
  }
  return {model:model.fileInfo.metadata.general.name,provider:'local-gguf',runtime:'node-llama-cpp CPU',weights,replies}
 }finally{
  if(context)await context.dispose()
  if(model)await model.dispose()
  await llama.dispose()
 }
}
async function main(){
 const [mode,file,output,...rest]=process.argv.slice(2)
 assert(!rest.length&&file&&((mode==='run'&&output)||(mode==='replay'&&!output)),
  'node twin-local.js run 模型.gguf 新记录.json 或 replay 已有记录.json')
 if(mode==='replay'){
  console.log('离线复算动作和评分，不调用模型，不认证记录来源。')
  console.log(json(verify(load(file))))
  return
 }
 assert(!fs.existsSync(output),'记录已存在')
 const s=study(),start=Date.now()
 const raw=await run(s.messages,file)
 const record={...raw,node:process.version,elapsedMs:Date.now()-start,time:new Date().toISOString(),
  settings,messages:s.messages,rows:s.d.tasks,request:s.request,...evaluate(s,raw.replies)}
 fs.writeFileSync(output,json(record),{flag:'wx'})
 console.log(json(verify(load(output))))
}
module.exports={prompt,decode,route,study,evaluate,verify}
if(require.main===module)main().catch(e=>{console.error(e.message);process.exitCode=1})
