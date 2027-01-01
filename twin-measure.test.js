'use strict'
const test=require('node:test'),assert=require('node:assert/strict')
const fs=require('node:fs'),os=require('node:os'),path=require('node:path')
const {spawnSync}=require('node:child_process')
const {blank,audit}=require('./twin-measure')

// Synthetic, in memory. No entry here is a physical observation.
function synthetic(){
 const f=blank()
 f.source='SIMULATED'
 f.uncertaintyConfirmed=true
 f.runs.forEach((r,i)=>{
  r.centered=r.remounted=true
  for(const [k,n] of Object.entries({J1L:460+i,J1R:620-i,J2L:620+i,J2R:460-i,web:920+i}))
   r[k]={value:n/1000,u:.02}
 })
 return f
}
test('空白表没有预填读数、来源或确认，不产生实物结论',()=>{
 const f=blank(),r=audit(f)
 assert.equal(f.runs[0].J1L.value,null)
 assert.equal(f.source,null)
 assert.equal(r.sampleOnly,false)
 assert.equal(r.rows.length,0)
 assert.equal(r.issues.filter(i=>i.code==='MISSING').length,30)
})
test('模拟即使十五项都达标也只能显示模拟',()=>{
 const r=audit(synthetic())
 assert.equal(r.status,'SIMULATED_ONLY')
 assert.equal(r.sampleOnly,false)
 assert.equal(r.rows.length,15)
 assert.deepEqual(r.issues,[])
 assert(r.rows.every(v=>v.status==='ABOVE'))
})
test('用内存桩验证声明实测分支，仅三次复装都留余量才通过样件截面',()=>{
 const f=synthetic()
 f.source='MEASURED' // exercise branch only, never serialize this stub
 const r=audit(f)
 assert.equal(r.status,'DECLARED_SAMPLE_SECTION_OK')
 assert.equal(r.sampleOnly,true)
 for(const edit of [x=>x.uncertaintyConfirmed=false,x=>x.runs[2].remounted=null,
  x=>x.runs[1].centered=false,x=>x.runs.pop(),x=>delete x.runs[0].web.u]){
  const g=structuredClone(f)
  edit(g)
  assert.equal(audit(g).sampleOnly,false)
 }
})
test('每个读数独立扣减，恰好卡边、低于下限和缺测均标到复装次数及测项',()=>{
 const f=synthetic()
 f.runs[0].J1L.value=.32
 f.runs[1].J2R.value=.279
 f.runs[2].web.value=null
 f.runs[2].J1R.value=.321
 const r=audit(f)
 assert.deepEqual(r.issues,[
  {run:1,point:'J1L',code:'BORDERLINE'},
  {run:2,point:'J2R',code:'BELOW'},
  {run:3,point:'web.value',code:'MISSING'}
 ])
 assert.equal(r.rows[0].lower,.3)
 assert.equal(r.rows.find(x=>x.run===3&&x.point==='J1R').reserve,.001)
})
test('同一中肋的读数区间不相交、超过 P1 包络均提示',()=>{
 const f=synthetic()
 f.runs[0].web.value=.82
 f.runs[1].J1L.value=1
 const r=audit(f)
 assert.deepEqual(r.issues.map(i=>i.code),['BORDERLINE','OUTSIDE_P1','INCONSISTENT'])
})
test('拒绝错版、附加字段、重复编号、非法精度、零不确定度和未知来源',()=>{
 for(const edit of [x=>x.target.pcb='old',x=>x.windows[0].width=10,x=>x.sectionHeight=7,
  x=>x.comment='extra',x=>x.runs[1].run=1,x=>x.runs.push(x.runs[0]),
  x=>x.runs[0].J1L.value=.1234,x=>x.runs[1].web.value='1',
  x=>x.runs[2].web.u=0,x=>x.source='UNKNOWN']){
  const f=synthetic()
  edit(f)
  assert.throws(()=>audit(f))
 }
})
test('命令行只写全新模板，模拟和缺测退出 2，重复键退出 1',t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'twin-observe-'))
 const file=path.join(dir,'blank.json')
 t.after(()=>{fs.unlinkSync(file);fs.rmdirSync(dir)})
 const run=mode=>spawnSync(process.execPath,[path.join(__dirname,'twin-measure.js'),mode,file],
  {encoding:'utf8',windowsHide:true})
 assert.equal(run('blank').status,0)
 assert.equal(run('blank').status,1)
 assert.equal(run('check').status,2)
 fs.writeFileSync(file,JSON.stringify(synthetic()))
 const sim=run('check')
 assert.equal(sim.status,2)
 assert.equal(JSON.parse(sim.stdout).status,'SIMULATED_ONLY')
 fs.writeFileSync(file,'{"source":null,"source":null}')
 assert.equal(run('check').status,1)
})
