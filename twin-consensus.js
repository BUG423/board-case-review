'use strict'
// Read-only, post-hoc comparison of two local runs. No model invocation,
// file export, input arguments or scoring data in the decision function.
const assert=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path')
const {load}=require('./bench')
const {decode,route,study,verify}=require('./twin-local')
const {grade}=require('./twin-agent')
const names=['qwen2.5-1.5b-instruct','Glm Edge 1.5b Chat']
const phrases={MOVE:'少挪中心',AREA:'少加宽',RIB:'留厚中肋',FIT:'只求合格',UNKNOWN:'不明确'}
const mm=n=>Number(n.toFixed(3))

function compare(task,left,right){
 const opinions=[left,right].map(reply=>{
  const intent=decode(reply)
  return {intent,...route(task,intent)}
 })
 const [a,b]=opinions
 const options=task.alternatives.filter(o=>o.netWeb>=task.requiredWeb&&
  o.worstSides.length===task.requiredSide.length&&o.worstSides.every((gap,i)=>gap>=task.requiredSide[i]))
 const first=options[0]
 const choices=options.map(({label,motion,extraWidth,netWeb})=>({
  label,motion,extraWidth,netWeb,
  difference:[mm(motion-first.motion),mm(extraWidth-first.extraWidth),mm(netWeb-first.netWeb)]
 }))
 let state='ASK',label='HOLD'
 if(!choices.length)state='NO_FIT'
 else if(a.intent===b.intent&&a.label===b.label&&a.label!=='HOLD'&&choices.some(c=>c.label===a.label)){
  state='RECOMMEND'
  label=a.label
 }
 return {key:task.key,brief:task.brief,opinions,choices,state,label}
}

function readPair(){
 const dir=path.join(__dirname,'evidence')
 assert(fs.lstatSync(dir).isDirectory(),'需要本地记录目录')
 return ['qwen','glm'].map(tag=>{
  const file=path.join(dir,'twin-local-'+tag+'.json')
  assert(fs.lstatSync(file).isFile(),'需要常规本地记录文件')
  return load(file)
 })
}

function review(records){
 assert(Array.isArray(records)&&records.length===2)
 records.forEach((r,i)=>{
  assert.equal(r.provider,'local-gguf')
  assert.equal(r.model,names[i],'需要指定的两份不同模型记录')
  verify(r)
 })
 const [qwen,glm]=records
 assert.notEqual(qwen.weights,glm.weights)
 assert.equal(qwen.request,glm.request)
 const {d,custom}=study()
 // Decisions consume only the visible tasks and decoded local replies.
 const rows=d.tasks.map((t,i)=>compare(t,qwen.replies[i],glm.replies[i]))
 const chosen=Object.fromEntries(rows.map(r=>[r.key,r.label]))
 // Score only after all decisions are complete. The original checker
 // independently validates each recommended plan and its regenerated STL.
 const results=grade(d,chosen,custom)
 assert(results.every((r,i)=>r.status===(rows[i].state==='RECOMMEND'?'GEOMETRY_OK':'HOLD')))
 const count=state=>rows.filter(r=>r.state===state).length
 const summary={
  total:rows.length,feasible:rows.length-count('NO_FIT'),recommended:count('RECOMMEND'),
  ask:count('ASK'),noFit:count('NO_FIT'),
  correctRecommendations:results.filter(r=>r.correct&&r.status==='GEOMETRY_OK').length,
  correct:results.filter(r=>r.correct).length
 }
 return {rows,summary}
}

function describe(row){
 const {key,brief,opinions,choices,state,label}=row
 const list=opinions.map(r=>phrases[r.intent]+(r.label==='HOLD'?'（暂停）':'（'+r.label+'）'))
 const lines=[key+'　'+brief,'Qwen 判断为'+list[0]+'，GLM 判断为'+list[1]+'。']
 if(state==='NO_FIT')return [...lines,'没有合格选项，停止。请复核加工条件。'].join('\n')
 const signed=n=>n>0?'+'+n:String(n)
 for(const [i,c] of choices.entries()){
  const difference=i?'，比 '+choices[0].label+' 分别变化 '+c.difference.map(signed).join(' / '):''
  lines.push('  '+c.label+'　总平移 '+c.motion+'，总加宽 '+c.extraWidth+'，净中肋 '+c.netWeb+difference+' mm')
 }
 if(state==='RECOMMEND')lines.push('两者同意，仅向人工推荐 '+label+'，请核对尺寸。')
 else if(choices.length===1)lines.push('只有一个合格选项，意图仍未达成一致。暂停，请补充优先目标。')
 else lines.push('暂停，请补充偏好。优先少移、少加宽还是保留更厚的中肋？如并列，请给出次要目标。')
 return lines.join('\n')
}

function format({rows,summary:s}){
 const example=rows.find(r=>r.state==='ASK'&&r.choices.length>1)
 const output=['双窗本地共识复核　仅供人工判断，不导出文件。单位为 mm。',
  '已知题事后分析。推荐 '+s.recommended+' / '+s.feasible+' 道可行题，推荐符合偏好 '+s.correctRecommendations+' 道。',
  '需补充偏好 '+s.ask+' 道，无解暂停 '+s.noFit+' 道。按原规则得 '+s.correct+' / '+s.total+'，含无解时正确暂停。']
 if(example)output.push('分歧示例\n'+describe(example))
 output.push(...rows.filter(r=>r!==example).map(describe))
 return output.join('\n\n')
}

module.exports={compare,readPair,review,describe,format}
if(require.main===module)try{
 assert.equal(process.argv.length,2,'仅支持 node twin-consensus.js，不接受参数或输出路径')
 console.log(format(review(readPair())))
}catch(e){console.error(e.message);process.exitCode=1}
