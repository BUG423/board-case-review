'use strict'
const test=require('node:test')
const assert=require('node:assert/strict')
const path=require('node:path')
const {load}=require('./bench')
const {prompt,decode,route,study,evaluate,verify}=require('./twin-local')
const read=name=>load(path.join(__dirname,'evidence','twin-local-'+name+'.json'))

test('每题只给同一份菜单和独立需求，模型输入不含数值菜单、题号或评分字段',()=>{
 const s=study()
 assert.equal(s.messages.length,12)
 for(const [i,m] of s.messages.entries()){
  const task=s.d.tasks[i]
  assert.equal(m,prompt('')+task.brief)
  assert(!m.includes(task.key))
  assert(!/requiredWeb|worstSides|alternatives|goal|policy|target/.test(m))
 }
 const replies=s.messages.map(()=>'{ "intent": "RIB" }')
 const a=evaluate(s,replies)
 const b=evaluate({...s,custom:{...s.custom,policy:s.custom.policy.map(p=>p==='web'?'shift':p)}},replies)
 assert.deepEqual(a.choices,b.choices)
 assert.notDeepEqual(a.results,b.results)
})

test('无解、无法理解、含糊、同分或无偏好多解都应停下',()=>{
 const option=(label,netWeb,motion,extraWidth,left=.31)=>({label,netWeb,motion,extraWidth,worstSides:[left,.3]})
 const task={requiredWeb:.8,requiredSide:[.3,.3],alternatives:[
  option('C',1.1,.2,.8),option('B',.8,.4,.2),option('A',1.5,0,0,.299)
 ]}
 assert.equal(route(task,'MOVE').label,'C')
 assert.equal(route(task,'RIB').label,'C')
 assert.equal(route(task,'AREA').label,'B')
 assert.equal(route(task,'FIT').label,'HOLD')
 assert.equal(route(task,'misc').label,'HOLD')
 for(const value of ['not json','{}','null','{"intent":"MOVE","extra":1}',
  '{"intent":"MOVE","intent":"AREA"}','{"intent":"UNKNOWN"}','{"intent":"OPEN"}']){
  assert.equal(decode(value),'UNKNOWN')
  assert.equal(route(task,decode(value)).label,'HOLD')
 }
 task.alternatives[1].motion=.2
 assert.equal(route(task,'MOVE').reason,'TIE')
 task.requiredWeb=1
 assert.equal(route(task,'FIT').reason,'ONLY_FIT')
 assert.equal(route(task,'UNKNOWN').label,'HOLD')
 task.requiredWeb=1.2
 assert.equal(route(task,'RIB').reason,'NO_FIT')
})

test('两个本机首轮记录可以离线复核，不能替换提示、回复、记录动作或评分',()=>{
 const a=read('qwen'),b=read('glm')
 assert.deepEqual(a.messages,b.messages)
 assert.equal(a.request,b.request)
 assert.notEqual(a.weights,b.weights)
 for(const r of [a,b]){
  const summary=verify(r)
  assert.equal(summary.total,12)
  assert.equal(summary.noFit,3)
  assert.equal(summary.blocked,0)
  assert.equal(summary.correct,summary.correctGeometry+summary.noFit)
  for(const change of [
   q=>q.messages[0]+='*',q=>q.settings.temperature=.1,q=>q.replies.pop(),
   q=>q.replies[0]=decode(q.replies[0])==='MOVE'?'{"intent":"RIB"}':'{"intent":"MOVE"}',
   q=>q.rows[2].alternatives.reverse(),q=>q.results[0].correct=!q.results[0].correct,
   q=>q.choices[q.rows[0].key]='?',q=>q.weights='0'.repeat(64)
  ]){
   const bad=structuredClone(r)
   change(bad)
   assert.throws(()=>verify(bad))
  }
 }
})
