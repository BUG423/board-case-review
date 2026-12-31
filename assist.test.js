'use strict'
const assert=require('node:assert/strict'),test=require('node:test'),path=require('node:path')
const {plan,request,finish}=require('./assist'),{sample,load}=require('./bench')
const fixture=name=>load(path.join(__dirname,'cases',name+'.json'))
const b=fixture('tolerance')
function solve(c,action){
 const {id}=plan(sample,c,b)
 return finish(sample,c,b,{id,action})
}
test('先按名义尺寸修订，公差不足再修，锁定中心不变',()=>{
 const cfg=fixture('widen')
 const r=finish(sample,cfg,b,fixture('decision'))
 assert.deepEqual(r.trace.map(t=>t.check.status),['REVIEW','REVIEW','PASS'])
 assert.deepEqual(r.trace.slice(1).map(t=>t.check.window.left),[.15,.3])
 assert.deepEqual(r.revised,{...cfg,width:7.7})
 assert.equal(solve(r.revised,'KEEP').revised,null)
})
test('名义刚好通过时仍可请求公差修正',()=>{
 const r=solve({...fixture('widen'),width:7.4},'WIDEN')
 assert.equal(r.revised.width,7.7)
})
test('预算、中心、权限发生变化，旧动作即作废',()=>{
 const c=fixture('widen'),d=fixture('decision')
 assert.throws(()=>finish(sample,c,{...b,assemblyShift:0},d))
 assert.throws(()=>finish(sample,{...c,center:15.65},b,d))
 assert.throws(()=>finish(sample,c,b,{...d,exec:'test'}))
 assert.throws(()=>solve(c,'SHIFT'))
 assert.throws(()=>solve(fixture('blocked'),'WIDEN'))
})
test('越界、缺测、额外高度风险，均不产出伪合格约束',()=>{
 for(const r of [
  solve({...fixture('widen'),maxWidth:7.69},'WIDEN'),
  solve({...fixture('widen'),maxWidth:7.74},'WIDEN'),
  solve({...fixture('widen'),height:7.9},'WIDEN'),
  solve(fixture('unknown'),'MEASURE')
 ]){
  assert(!r.valid)
  assert.equal(r.revised,null)
 }
})
test('只平移时不扩宽，模型只读预设事实与允许工具',()=>{
 const c=fixture('move'),p=plan(sample,c,b)
 assert.deepEqual(solve(c,'SHIFT').revised,{...c,center:15.24})
 assert.doesNotMatch(JSON.stringify(request(p)),/PROBE|J1|\.epcb/)
})
test('名义合格但最坏单侧 0.20，保持窗宽自动回中',()=>{
 const cfg={...fixture('move'),center:15.39}
 const r=solve(cfg,'SHIFT')
 assert.equal(r.trace[0].check.window.left,0.20)
 assert.deepEqual(r.revised,{...cfg,center:15.24})
 assert.equal(r.proof.window.left,.35)
 assert.equal(r.proof.window.right,.35)
})
