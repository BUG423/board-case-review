'use strict'
// A cold, isolated acceptance run. No network, EDA installation, model or interactive shell required.
const fs=require('node:fs'),os=require('node:os'),path=require('node:path')
const assert=require('node:assert/strict'),{spawnSync}=require('node:child_process')
const {sample,load,hash}=require('./bench')
const {check}=require('./manifest')
function acceptance(log=console.log) {
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'board-case-'))
 const out=name=>path.join(tmp,name)
 const src=name=>path.join(__dirname,name)
 const fixture=name=>src('cases/'+name+'.json')
 const origin=hash(fs.readFileSync(sample))
 const runs=[]
 function cli(code,tool,...args){
  const p=spawnSync(process.execPath,[src(tool+'.js'),...args],{cwd:tmp,encoding:'utf8',timeout:60000,windowsHide:true})
  assert.equal(p.status,code,tool+' 预期退出 '+code+'，实际 '+p.status+' '+(p.stderr||p.error||''))
  runs.push([tool,p.status])
  return p.stdout+p.stderr
 }
 try{
  const {read}=require('./native/read')
  const board=read(sample)
  assert.deepEqual(board.parts.map(p=>[p.ref,p.pads]),[['J1',['1','2']]])
  assert.equal(board.holes.length,2)
  log('01  原生板  J1 有两个实体焊盘，两个孔，摘要 '+origin.slice(0,12))
  for(const [k,code,marker] of [['move',2,'WINDOW_CLEARANCE'],['widen',2,'WINDOW_CLEARANCE'],['blocked',2,'HOLD'],['unknown',2,'HEIGHT_UNKNOWN'],['pad',2,'PAD_MISSING'],['mount',2,'POST_MISMATCH'],['tall',2,'HEIGHT_HIGH'],['control',0,'KEEP']]){
   const r=cli(code,'bench',fixture(k),'SCAN',out(k),sample)
   assert(r.includes(marker),k+' 缺少 '+marker)
   assert.equal(load(out(k+'/evidence.json')).before.pcb,origin)
   assert(!fs.existsSync(out(k+'/revised.json')))
  }
  log('02  八个独立案例  七项保留问题，一项无需改动')
  assert.match(cli(1,'bench',fixture('widen'),'SHIFT',out('denied'),sample),/未获当前约束允许/)
  assert(!fs.existsSync(out('denied')))
  cli(0,'bench',fixture('move'),'SHIFT',out('move-ok'),sample)
  assert.equal(load(out('move-ok/revised.json')).center,15.24)
  log('03  修改权限  锁定时拒绝平移且不落盘，允许时移到 15.24 mm')
  cli(0,'bench',fixture('widen'),'WIDEN',out('nominal'),sample)
  const nominal=out('nominal/revised.json'),budget=fixture('tolerance')
  assert.equal(load(nominal).width,7.4)
  const rejected=JSON.parse(cli(2,'tolerance',nominal,budget,sample))
  assert.equal(rejected.status,'REVIEW')
  assert.equal(rejected.window.left,.15)
  cli(0,'assist',fixture('widen'),budget,fixture('decision'),out('fit'),sample)
  const chosen=out('fit/revised.json')
  assert.deepEqual(load(chosen),{...load(fixture('widen')),width:7.7})
  const ok=JSON.parse(cli(0,'tolerance',chosen,budget,sample))
  assert.equal(ok.status,'PASS')
  assert.equal(ok.pcb,origin)
  assert.deepEqual([ok.window.left,ok.window.right,ok.stack.gap,Math.min(...ok.mount.pairs.map(p=>p.gap))],[.3,1.1,.7,.084])
  log('04  预算复算  7.40 mm 不足，7.70 mm 最坏余量 0.30 mm，竖向 0.70 mm，径向 0.084 mm')
  cli(0,'tooling',out('gauge'))
  const a=JSON.parse(cli(2,'slice',out('gauge/A-before.stl'),'--coupon','A'))
  const b=JSON.parse(cli(0,'slice',out('gauge/B-shift.stl'),'--coupon','B'))
  assert.deepEqual(a.lines[0].gap,[.1,.9])
  assert.deepEqual(b.lines[0].gap,[.5,.5])
  log('05  独立 STL 截线  A 余量不足，B 平移后两侧均为 0.50 mm')
  const catalog=check()
  assert.equal(catalog.pcb,origin)
  assert(catalog.entries.every(r=>r.correct===8&&r.unresolved===5),'共同任务记录不符合发布说明')
  const models=new Set(catalog.entries.map(e=>e.model))
  log('06  档案复算  '+models.size+' 种模型，'+catalog.entries.length+' 份记录。每份命中 8 个动作，5 项保留未决')
  const preference=src('evidence/preferences.json')
  cli(0,'preference','replay',preference)
  assert.deepEqual(load(preference).choices,{panel:'WIDEN',tool:'SHIFT',budget:'SHIFT',lock:'WIDEN',stop:'HOLD'})
  assert.equal(hash(fs.readFileSync(sample)),origin)
  log('07  偏好对照  同板得出两个不同选择，双锁时暂停。输入未改变')
  log('复验符合公开预期。'+runs.length+' 次命令执行，未调用模型或 EDA，不代表实物合格。')
  return {runs,origin}
 }finally{fs.rmSync(tmp,{recursive:true,force:true})}
}
module.exports=acceptance
if(require.main===module)try{acceptance()}catch(e){console.error('复验中断',e.message);process.exitCode=1}
