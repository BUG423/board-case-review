'use strict'
const test=require('node:test'),assert=require('node:assert/strict')
const {spawnSync}=require('node:child_process')
const fs=require('node:fs'),os=require('node:os'),path=require('node:path')
const {sample,fixture,apply,prepare,materialize,fingerprint}=require('./panel')
const {load}=require('./bench')
const {verify,grade,make,keys,archive,scenario}=require('./twin-agent')
const {inspect}=require('./panel-mesh')
const decision=(r,choice='P1')=>({id:r.id,choice})
function temporary(t){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'panel test-'))
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}))
 return name=>path.join(root,name)
}
test('审核请求绑定工程、尺寸、旧槽和本次文字意图',()=>{
 const a=scenario(0),b=scenario(1)
 assert.deepEqual(a.result,b.result)
 assert.throws(()=>apply(a,decision(b)))
 for(const edit of [r=>r.note='再试',r=>r.p.recut=true,r=>r.p.slots[0].allowShift=false,r=>r.p.slots[1].maxShift=.01,r=>r.result.plans[0].moves[0].width=10.4]){
  const changed=structuredClone(a)
  edit(changed)
  assert.throws(()=>apply(changed,decision(changed)))
 }
 const {id,...fake}=structuredClone(a)
 fake.p.recut=true
 const bad={id:fingerprint(fake),...fake}
 assert.throws(()=>apply(bad,decision(bad)))
 for(const choice of ['P3','0','A','__proto__','SHIFT',null,{},['P1']])assert.throws(()=>apply(a,decision(a,choice)))
 assert.throws(()=>apply(a,{...decision(a),path:'new'}))
})
test('错误定位、外边界、悬空意图和单板反向均不能产生请求',()=>{
 for(const edit of [p=>p.slots[0].ref='J3',p=>p.slots[1].x=30.479,p=>p.width=51,p=>p.minWeb=3.951]){
  const p=load(fixture)
  edit(p);assert.throws(()=>prepare(sample,p,'试验'))
 }
 assert.throws(()=>prepare(sample,load(fixture),'  '))
 const p=load(fixture)
 p.minWeb=3.869;p.edgeError=.131
 p.slots.forEach(s=>{s.body=2;s.width=3})
 const req=prepare(sample,p,'边缘相等')
 assert.equal(apply(req,decision(req)).status,'GEOMETRY_OK')
})
test('三版实际网格与预算比较，不能把名义中肋当作最坏中肋',()=>{
 for(const [n,choice,nominal,worst] of [[0,'P1',.92,.82],[1,'P2',1.24,1.14],[6,'P1',.90,.80]]){
  const req=scenario(n)
  const r=apply(req,decision(req,choice))
  assert.equal(r.measurement.web,nominal)
  assert.equal(req.result.plans[+choice[1]-1].web,worst)
  assert.deepEqual(r.measurement,inspect(r.assets.stl,r.spec))
 }
})
test('命令行文件绑定、输出新目录、禁止覆盖、变更后拒绝',t=>{
 const f=temporary(t),note=f('希望.txt'),req=f('输入.json'),ans=f('回答.json'),out=f('新建')
 const cli=(...a)=>spawnSync(process.execPath,[path.join(__dirname,'panel.js'),...a],{encoding:'utf8',windowsHide:true})
 fs.writeFileSync(note,'保留基准线')
 assert.equal(cli('plan',fixture,note,req,sample).status,0)
 fs.writeFileSync(ans,JSON.stringify(decision(load(req))))
 const run=dest=>cli('apply',fixture,note,ans,dest,sample)
 assert.equal(run(out).status,0)
 assert.equal(run(out).status,1)
 fs.appendFileSync(note,'，还要改行程')
 assert.equal(run(f('另建')).status,1)
 assert(!fs.existsSync(f('另建')))
 assert.deepEqual(load(path.join(out,'revised.json')).slots.map(s=>s.center),[20.4,30.4])
})
test('无解时只留审查记录，拒绝输出任何板壳修订',t=>{
 const f=temporary(t)
 for(const i of [2,3]){
  const r=scenario(i),out=f(String(i))
  assert.throws(()=>materialize(()=>scenario(i),decision(r),out))
  assert(!fs.existsSync(out))
  assert.equal(materialize(()=>scenario(i),decision(r,'HOLD'),out).status,'HOLD')
  assert.deepEqual(fs.readdirSync(out),['review.json'])
 }
})
test('8 题 × 4 个可选动作、历史模型记录与固定策略基线',()=>{
 const r=load(archive),d=make()
 assert.equal(verify(d,r).filter(x=>x.correct).length,8)
 assert(d.tasks.every(t=>t.alternatives.length===3))
 const stats=['A','B','C','HOLD'].map(c=>grade(d,Object.fromEntries(keys.map(k=>[k,c]))))
 assert.equal(Math.max(...stats.map(set=>set.filter(row=>row.correct).length)),4)
 const all=stats.flat()
 assert.equal(all.filter(x=>x.status==='BLOCKED').length,13)
 assert.equal(all.filter(x=>x.status==='GEOMETRY_OK').length,11)
 assert.equal(all.filter(x=>x.status==='HOLD').length,8)
 for(const alter of [x=>x.model=null,x=>x.choices.T07='Z',x=>x.results[1].web=2,x=>x.runtime='invalid',x=>x.tasks.reverse(),x=>x.results[0].correct=false,x=>x.tasks[1].brief='不变',x=>x.secret='x']){
  const copy=structuredClone(r)
  alter(copy)
  assert.throws(()=>verify(d,copy))
 }
})
