'use strict'
const test=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path')
const {spawnSync}=require('node:child_process')
const {compare,readPair,review,describe,format}=require('./twin-consensus')
const reply=intent=>JSON.stringify({intent})
const task={
 key:'SYNTHETIC',brief:'比较两个候选',requiredWeb:.80,requiredSide:[.30,.30],
 alternatives:[
  {label:'A',netWeb:.80,motion:.12,extraWidth:.48,worstSides:[.30,.30]},
  {label:'B',netWeb:.92,motion:.18,extraWidth:.36,worstSides:[.32,.30]},
  {label:'C',netWeb:1.1,motion:.08,extraWidth:.20,worstSides:[.299,.40]}
 ]
}

test('只比较两条意图与合格选项，完全相同的错误意图也可能通过',()=>{
 const a=compare(task,reply('AREA'),reply('AREA'))
 assert.equal(a.state,'RECOMMEND')
 assert.equal(a.label,'B')
 assert.deepEqual(a.choices.map(c=>c.label),['A','B'])
 assert.deepEqual(a.choices[1].difference,[.06,-.12,.12])
 const altered={...task,goal:'shift',target:'A',correct:false}
 assert.deepEqual(compare(altered,reply('AREA'),reply('AREA')),a)
 assert.equal(compare(altered,reply('MOVE'),reply('MOVE')).label,'A')
})

test('理解不同，即使选中同一候选也不推荐，未决和不合格一律暂停',()=>{
 for(const [x,y] of [['AREA','RIB'],['MOVE','AREA'],['FIT','FIT'],['MOVE','UNKNOWN']]){
  const row=compare(task,reply(x),reply(y))
  assert.equal(row.state,'ASK')
  assert.equal(row.label,'HOLD')
  assert.match(describe(row),/补充偏好/)
 }
 assert.equal(compare(task,'bad reply',reply('MOVE')).state,'ASK')
 const sole={...task,requiredWeb:.90}
 assert.equal(compare(sole,reply('MOVE'),reply('AREA')).state,'ASK')
 assert.equal(compare(sole,reply('FIT'),reply('FIT')).state,'RECOMMEND')
 const none={...task,requiredWeb:.93}
 const blocked=compare(none,reply('RIB'),reply('RIB'))
 assert.equal(blocked.state,'NO_FIT')
 assert.equal(blocked.label,'HOLD')
 assert.deepEqual(blocked.choices,[])
})

test('仅复算两份指定的本地记录，不取云端记录，不写出文件',t=>{
 const read=fs.readFileSync
 const evidence=[]
 t.mock.method(fs,'readFileSync',(file,...args)=>{
  if(typeof file==='string'&&path.basename(path.dirname(file))==='evidence')evidence.push(path.basename(file))
  return read(file,...args)
 })
 for(const fn of ['writeFileSync','appendFileSync','mkdirSync','createWriteStream']){
  t.mock.method(fs,fn,()=>assert.fail('只读复算不应写文件'))
 }
 const checked=review(readPair())
 assert.deepEqual(evidence,['twin-local-qwen.json','twin-local-glm.json'])
 assert.deepEqual(checked.summary,{total:12,feasible:9,recommended:2,ask:7,noFit:3,correctRecommendations:2,correct:5})
 const printed=format(checked)
 assert.match(printed,/分歧示例/)
 assert.match(printed,/5 \/ 12/)
 for(const row of checked.rows){
  assert(printed.includes(row.key))
  assert.equal(row.state==='RECOMMEND',row.label!=='HOLD')
  if(row.choices.length>1)assert.match(describe(row),/总平移.*总加宽.*净中肋.*分别变化/)
 }
 const issue=checked.rows.find(r=>r.key==='H99')
 assert.equal(issue.state,'ASK')
})

test('拒绝重复、跨模型、提示被换或结果被改的记录以及外部输入参数',()=>{
 const [q,g]=readPair()
 assert.throws(()=>review([q,q]))
 assert.throws(()=>review([q,{...g,provider:'openai'}]))
 for(const edit of [
  r=>r.replies.pop(),r=>r.messages[1]+='*',r=>r.results[0].correct=!r.results[0].correct,
  r=>r.rows[1].requiredWeb=0,r=>r.weights=q.weights
 ]){
  const altered=structuredClone(g)
  edit(altered)
  assert.throws(()=>review([q,altered]))
 }
 const call=spawnSync(process.execPath,[require.resolve('./twin-consensus'),'--export'],{encoding:'utf8'})
 assert.equal(call.status,1)
 assert.match(call.stderr,/不接受参数/)
})
