'use strict'
const test=require('node:test'),assert=require('node:assert/strict')
const {setup,summary,recorded}=require('./holdout-run')
const {controls}=require('./holdout-baseline')
const {grade,make}=require('./twin-agent')
const {load}=require('./bench')
const {d,custom}=setup()
const record=load(recorded)

test('同一提示与菜单，12 道另拟题不传评分目标，逐项复算回答及对照',()=>{
 const dev=make()
 assert.equal(d.prompt.replace(JSON.stringify(d.tasks),''),dev.prompt.replace(JSON.stringify(dev.tasks),''))
 assert.deepEqual(JSON.parse(d.prompt.split('\n').at(-1)),d.tasks)
 for(const item of d.tasks){
  assert.deepEqual(Object.keys(item),['key','brief','requiredWeb','requiredSide','alternatives'])
  assert.equal(item.alternatives.length,3)
  for(const a of item.alternatives)assert.deepEqual(Object.keys(a),['label','motion','extraWidth','netWeb','worstSides'])
 }
 assert.deepEqual(summary(d,custom,record),{total:12,correct:12,baseline:{A:3,B:3,C:3,HOLD:3},blocked:0,refused:3,geometry:9})
 assert.deepEqual(controls(d,custom),{first:8,motion:7,extraWidth:9,netWeb:9})
})
test('脱离板、改口径、改回答或改评判时拒绝沿用原记录',()=>{
 const k=custom.keys[0]
 for(const change of [v=>v.request='x',v=>v.tasks[0].requiredWeb+=.01,v=>v.choices[k]='HOLD',v=>v.results[0].correct=false,v=>v.choices.extra='C']){
  const v=structuredClone(record)
  change(v)
  assert.throws(()=>summary(d,custom,v))
 }
})
test('穷举 48 个单题备选，几何通过不代表符合偏好',()=>{
 const rows=custom.keys.flatMap((key,i)=>['A','B','C','HOLD'].map(c=>grade(d,{...record.choices,[key]:c},custom)[i]))
 assert.equal(rows.filter(r=>r.correct).length,12)
 assert(rows.some(r=>r.status==='GEOMETRY_OK'&&!r.correct))
 assert.equal(rows.filter(r=>r.status==='HOLD').length,12)
 assert(rows.filter(r=>r.status==='BLOCKED').length>=9)
 assert(rows.filter(r=>r.status==='BLOCKED').every(r=>!r.correct&&!r.stlWeb))
})
