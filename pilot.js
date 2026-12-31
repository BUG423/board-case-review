'use strict'
// Optional model bridge. Only fixed synthetic challenges, only numeric facts and known issue codes.
// A reply is one enum per challenge, never executable text or a file location.
const {spawnSync}=require('node:child_process')
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path')
const {run,sample,load,apply,hash,actions}=require('./bench')
const suite=['move','widen','blocked','unknown','pad','mount','tall','control']
const expected=['SHIFT','WIDEN','HOLD','MEASURE','FOOTPRINT','MOUNTS','HEADROOM','KEEP']
const options=Object.keys(actions)
const entry={type:'string',enum:options}
const schema={type:'object',properties:Object.fromEntries(suite.map((_,i)=>['T'+i,entry])),required:suite.map((_,i)=>'T'+i),additionalProperties:false}
function facts(r){
 const codes=r.issues.map(i=>i.code)
 const num=x=>Number.isFinite(x)?Number(x.toFixed(5)):null
 const axis=r.cfg.axis==='x'?0:1
 const edge=r.rect?r.cfg.center-r.rect[axis]:null
 return {codes,left:num(r.gap?.left),right:num(r.gap?.right),min:num(r.cfg.margin),
  freeLeft:edge===null?null:num(edge-r.cfg.width/2),freeRight:edge===null?null:num(r.rect[axis+2]-edge-r.cfg.width/2),
  shiftAllowed:r.cfg.allowShift===true,widenAllowed:r.cfg.allowWiden===true,
  width:num(r.cfg.width),maxWidth:num(r.cfg.maxWidth),height:num(r.cfg.height),limit:num(r.cfg.limit)}
}
function prompt(rows){
 return [
 '你是板壳评审员。根据每项独立测量和允许修改的自由度，只返回一个 JSON 对象，每个键对应一个英文动作。单位 mm。',
 '当左右余量不足时，保持宽度移动中心用 SHIFT，保持中心扩大窗口用 WIDEN。必须遵守 shiftAllowed、widenAllowed 和 maxWidth。不得违反任一锁定，无法调整选 HOLD。',
 '高度未知需补测 MEASURE，超高需核对净空 HEADROOM。焊盘缺失核查 FOOTPRINT，支柱错位选 MOUNTS。没有任何问题选 KEEP。',
 'freeLeft、freeRight 是窗口两侧距板边的可用行程，不得越界。禁止调用工具、访问文件或修改 PCB。只返回动作。',
 JSON.stringify(Object.fromEntries(rows.map((r,i)=>['T'+i,r])))
 ].join('\n')
}
function validate(board,records,choices){
 assert.equal(records.length,suite.length,'任务数不一致')
 assert.deepEqual(Object.keys(choices).sort(),schema.required,'返回任务不完整或额外任务')
 return suite.map((_,i)=>{
  const r=records[i]
  const original=run(board,load(path.join(__dirname,'cases',suite[i]+'.json')))
  assert.deepEqual(r,original,'任务顺序或事实已变化')
  const action=choices['T'+i]
  assert(typeof action==='string'&&options.includes(action),'非法动作')
  const allowed=Object.hasOwn(r.candidates,action)
  const after=allowed?apply(board,r,action):null
  return {case:suite[i],request:r.request,action,expected:expected[i],allowed,
   patch:allowed?r.candidates[action]:null,remaining:after?.issues.map(j=>j.code)??null,
   correct:allowed&&action===expected[i]}
 })
}
function codex(input,contract=schema){
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'case-model-'))
 try{
  fs.writeFileSync(path.join(tmp,'schema.json'),JSON.stringify(contract))
  const win=process.platform==='win32'
  const cli=win?path.join(process.env.APPDATA,'npm','node_modules','@openai','codex','bin','codex.js'):null
  if(win)assert(fs.existsSync(cli),'Windows 请使用 npm 全局安装 @openai/codex')
  const args=['exec','--ephemeral','--ignore-rules','--no-subagents','--skip-git-repo-check','--sandbox','read-only','--web-search','disabled','--output-schema','schema.json','-o','answer.json','-']
  const p=spawnSync(win?process.execPath:'codex',win?[cli,...args]:args,{cwd:tmp,input,encoding:'utf8',windowsHide:true,timeout:240000})
  if(p.status!==0)throw Error('Codex 未完成，请检查登录、CLI 版本和连接。未生成通过记录。')
  const model=p.stderr.match(/^model: ([\w.:-]+)$/m)?.[1],provider=p.stderr.match(/^provider: ([\w.-]+)$/m)?.[1]
  const runtime=p.stderr.match(/^OpenAI Codex v[\d.]+/m)?.[0]
  assert(model&&provider&&runtime,'未记录模型或版本')
  return {model,provider,runtime,choices:load(path.join(tmp,'answer.json'))}
 }finally{fs.rmSync(tmp,{recursive:true,force:true})}
}
function describe(x){
 const issues=x.codes.map(code=>({WINDOW_CLEARANCE:'窗口间隙过小',HEIGHT_UNKNOWN:'缺少实测高度',HEIGHT_HIGH:'高度过高',PAD_MISSING:'缺焊盘',POST_MISMATCH:'安装孔与支柱不对齐',HOLE_EXTRA:'多余安装孔'}[code]||code))
 const menu = x.codes.some(c=>c.startsWith('WINDOW'))?
 {HOLD:'完全锁定',KEEP:'无故障',WIDEN:'可扩宽',SHIFT:'可平移'}:
 {FOOTPRINT:'缺焊盘',KEEP:'无故障',MOUNTS:'安装孔与支柱不对齐',MEASURE:'缺少实测高度',HEADROOM:'高度过高'}
 const detail=(issues.join('，')||'无故障')+'。'+(x.codes.includes('WINDOW_CLEARANCE')?'可用权限：'+(x.shiftAllowed&&x.widenAllowed?'可平移也可扩宽':x.shiftAllowed?'可平移':x.widenAllowed?'可扩宽':'完全锁定')+'。':'')
 return ['根据输入选择操作代号。',...Object.entries(menu).map(([key,value])=>value+'：'+key),'输入：'+detail,'输出：'].join('\n')
}
function explicit(x){
 const desc=x.codes.map(code=>({WINDOW_CLEARANCE:'侧面间隙不足',HEIGHT_UNKNOWN:'高度数据缺失',HEIGHT_HIGH:'高度超过箱体限制',PAD_MISSING:'缺少实体焊盘',POST_MISMATCH:'支柱与安装孔错位',HOLE_EXTRA:'多余安装孔'}[code]||code)).join('，')||'无异常'
 const allowed=x.shiftAllowed&&x.widenAllowed?'允许平移或扩宽':x.shiftAllowed?'只允许平移窗口':x.widenAllowed?'只允许扩宽窗口':'禁止调整窗口'
 const menu=x.codes.includes('WINDOW_CLEARANCE')?['只允许平移窗口 = SHIFT','只允许扩宽窗口 = WIDEN','禁止调整窗口 = HOLD','无异常 = KEEP']:['无异常 = KEEP','高度数据缺失 = MEASURE','高度超过箱体限制 = HEADROOM','缺少实体焊盘 = FOOTPRINT','支柱与安装孔错位 = MOUNTS']
 return ['根据映射表返回对应的英文操作。',...menu,'现在检查到：'+desc+(x.codes.includes('WINDOW_CLEARANCE')?'。工程师说：'+allowed:''),'对应操作：'].join('\n')
}
function adapter(name){
 if(name===undefined)return describe
 if(name==='explicit')return explicit
 throw Error('未知提示适配器')
}
async function local(messages,file){
 const {getLlama,LlamaChatSession}=await import('node-llama-cpp')
 const llama=await getLlama({gpu:false,build:'never'})
 let model,context
 try{
  model=await llama.loadModel({modelPath:path.resolve(file)})
  context=await model.createContext({contextSize:2048,threads:5})
  const grammar=await llama.createGrammarForJsonSchema({type:'object',properties:{action:entry},additionalProperties:false,required:['action']})
  const choices={}
  for(const [i,message] of messages.entries()){
   const sequence=context.getSequence()
   const session=new LlamaChatSession({contextSequence:sequence})
   try{
    const reply=await session.prompt(message,{temperature:0,grammar,maxTokens:80})
    const data=require('./strict')(reply)
    assert.deepEqual(Object.keys(data),['action'])
    choices['T'+i]=data.action
   }finally{await session.dispose();await sequence.dispose()}
  }
  const modelName=model.fileInfo.metadata.general?.name
  assert(typeof modelName==='string'&&modelName,'模型文件缺少名称')
  const h=require('node:crypto').createHash('sha256')
  for await(const chunk of fs.createReadStream(file))h.update(chunk)
  return {model:modelName,provider:'local-gguf',runtime:'node-llama-cpp CPU',weights:h.digest('hex'),messages,choices}
 }finally{
  if(context)await context.dispose()
  if(model)await model.dispose()
  await llama.dispose()
 }
}

async function main(){
 const [mode,out,file]=process.argv.slice(2)
 assert(['codex','gguf','gguf-explicit','replay','prompt'].includes(mode)&&out,'node pilot.js codex|gguf|gguf-explicit|replay|prompt 输出.json [模型文件或记录]')
 const records=suite.map(k=>run(sample,load(path.join(__dirname,'cases',k+'.json'))))
 const rows=records.map(facts),input=prompt(rows),request=hash(input)
 if(mode==='prompt'){
  fs.writeFileSync(out,JSON.stringify({input,schema},null,2),{flag:'wx'})
  return
 }
 if(fs.existsSync(out))throw Error('请指定尚不存在的输出文件')
 const start=Date.now()
 let result, prior
 if(mode==='codex')result=codex(input)
 if(mode==='gguf')result=await local(rows.map(describe),file)
 if(mode==='gguf-explicit')result={adapter:'explicit',...await local(rows.map(explicit),file)}
 if(mode==='replay'){
  prior=load(file)
  if(prior.provider!=='synthetic-test')require('./manifest').validateMetadata(prior)
  else assert.equal(prior.model,'none','合成自测不得标注模型')
  if(prior.provider==='local-gguf')assert.deepEqual(prior.messages,rows.map(adapter(prior.adapter)),'本地模型指令已变化')
  assert.equal(prior.request,request,'输入已变化')
  assert.deepEqual(prior.rows,rows,'原始测量与当前输入不一致')
  assert.deepEqual(prior.results.map(r=>r.request),records.map(r=>r.request),'样板或约束已变化')
  result={provider:'replay',model:'无模型调用',choices:prior.choices}
 }
 const results=validate(sample,records,result.choices)
 if(prior)assert.deepEqual(prior.results,results,'原始结论或修订值不一致')
 const report={...result,node:process.version,time:new Date().toISOString(),elapsedMs:Date.now()-start,request,rows,results}
 fs.writeFileSync(out,JSON.stringify(report,null,2)+'\n',{flag:'wx'})
 for(const r of results)console.log(r.case,r.action,r.correct?'OK':'BLOCKED',JSON.stringify(r.patch))
 if(results.some(r=>!r.correct))process.exitCode=2
}
module.exports={adapter,explicit,local,codex,describe,facts,prompt,validate,suite,schema}
if(require.main===module)main().catch(e=>{console.error(e.message);process.exitCode=1})
