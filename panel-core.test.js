'use strict'
const test=require('node:test'),assert=require('node:assert/strict')
const {solve}=require('./panel-core')
const sample=require('./cases/twin.json')
const get=()=>structuredClone(sample)
test('分开扩孔都够，放到一起却失去中肋',()=>{
 const p=get(),f=solve(p)
 assert.deepEqual(p,sample)
 assert.equal(f.before.web,.86)
 assert.equal(f.before.safe,false)
 assert(f.separate.moves.every(x=>x.sufficient))
 assert.equal(f.separate.web,.34)
 assert.equal(f.separate.safe,false)
 assert.deepEqual(f.counts,{perSlot:[45,45],pairs:2025,accepted:805})
 assert.deepEqual(f.plans.map(x=>[x.shift,x.growth,x.web]),[[.24,.56,.82],[.4,.24,1.14]])
 assert(f.plans.every(x=>x.safe))
})
test('新开料可行，已开槽返修不能把削掉的材料加回来',()=>{
 const p=get()
 p.recut=true
 const r=solve(p)
 assert.equal(r.plans.length,0)
 assert.deepEqual(r.issues,[{code:'RIB',best:.74,shortfall:.06}])
 p.minWeb=.74
 for(const q of solve(p).plans)for(const [i,v] of q.moves.entries()){
  const s=p.slots[i]
  assert(v.width+1e-10>=s.width+2*(Math.abs(v.center-s.center)+p.edgeError))
 }
 assert.equal(solve(p).status,'PASS')
})
test('既有合格窗口不必再切，原宽与成品上限都受保护',()=>{
 const p=get()
 for(const s of p.slots){s.center=s.x;s.width=9;s.allowShift=false;s.allowWiden=false}
 p.recut=true
 const q=solve(p)
 assert(q.before.safe&&q.plans.length===1&&q.plans[0].growth===0)
 p.slots[0].maxWidth=9.099
 const bad=solve(p)
 assert(!bad.before.safe&&bad.status==='REVIEW')
 assert.deepEqual(bad.issues,[{code:'NO_SLOT',ref:'J1'}])
})
test('最坏毛坯宽度只差 1 µm 也不能放行',()=>{
 const p=get()
 for(const s of p.slots)s.maxWidth=9.02
 assert.equal(solve(p).plans.length,1)
 p.slots[0].maxWidth=9.019
 assert.equal(solve(p).plans.length,0)
})
test('硬锁、误差传递、边界和左右对称',()=>{
 const p=get()
 for(const s of p.slots)s.allowShift=false
 assert.deepEqual(solve(p).issues,[{code:'RIB',best:.34,shortfall:.46}])
 const f=solve({...get(),minWeb:1.14})
 assert(f.plans.length===1&&f.plans[0].safe)
 assert.equal(solve({...get(),minWeb:1.141}).status,'REVIEW')
 const x=get()
 x.slots[0].center=20.62
 const reverse={...get(),slots:x.slots.slice().reverse().map(s=>({...s,x:50.8-s.x,center:50.8-s.center}))}
 const costs=o=>solve(o).plans.map(f=>[f.growth,f.shift,f.web])
 assert.deepEqual(costs(reverse),costs(x))
})
test('中肋半微米差不能被四舍五入吞掉',()=>{
 const p=get()
 p.edgeError=0
 p.slots.forEach((s,i)=>{s.center=s.x;s.width=i?9.001:9;s.allowWiden=false;s.allowShift=false})
 p.minWeb=1.16
 assert.equal(solve(p).before.web,1.1595)
 assert.equal(solve(p).status,'REVIEW')
})
test('盲目添加字段、交换次序、未知宽度和爆炸搜索量均被拒绝',()=>{
 for(const edit of [p=>p.slots.reverse(),p=>p.body=1,p=>p.slots[1].body=null,p=>p.slots[0].ref='J2',p=>p.slots[0].body=16,p=>p.step=.001,p=>p.slots[1].maxShift=10,p=>p.drift=NaN,p=>p.minWeb=-1,p=>p.recut='false',p=>p.edgeError=.00001,p=>p.slots[0].allowShift=1]){
  const p=get()
  edit(p)
  assert.throws(()=>solve(p))
 }
})
