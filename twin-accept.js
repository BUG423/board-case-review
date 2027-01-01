'use strict'
// Run without a shell, a model, OpenSCAD or EDA. Check the archived rendering,
// not an assumed match between the generator and the displayed parts.
const assert=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path'),os=require('node:os')
const {spawnSync}=require('node:child_process')
const {load,hash}=require('./bench')
const {sample}=require('./panel')
const src=(...s)=>path.join(__dirname,...s)
function run(log=console.log){
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'review-Twin-'))
 const out=(...p)=>path.join(tmp,...p)
 const archived=src('evidence','Twin-P1')
 const board=hash(fs.readFileSync(sample))
 const text=p=>fs.readFileSync(p,'utf8').replace(/\r\n?/g,'\n')
 function call(status,script,...args){
  const r=spawnSync(process.execPath,[src(script+'.js'),...args],{cwd:tmp,encoding:'utf8',windowsHide:true,timeout:60000})
  assert.equal(r.status,status,script+' '+(r.error||r.stderr||r.stdout))
  return r.stdout
 }
 try{
  const record=src('evidence','twin.json')
  call(0,'twin-agent','replay',record)
  call(0,'holdout-run','replay')
  const cmp=JSON.parse(call(0,'holdout-baseline'))
  assert.deepEqual(cmp,{count:12,controls:{first:8,motion:7,extraWidth:9,netWeb:9}})
  log('01  两组已归档选择复算一致。另拟 12 题全对，四种先看约束的固定策略最高 9 题。')
  call(0,'twin-agent','export',record,'T42',out('p1'))
  const review=out('p1','review.json')
  const {req,result}=load(review)
  assert.equal(req.pcb,board)
  assert.deepEqual([req.result.counts.pairs,req.result.counts.accepted],[2025,805])
  assert.deepEqual([req.result.separate.web,req.result.plans[0].web,req.result.plans[1].web],[.34,.82,1.14])
  assert.equal(result.measurement.web,.92)
  const measure=require('./panel-mesh').inspect(fs.readFileSync(out('p1','panel.stl')),result.spec)
  assert.deepEqual(measure,result.measurement)
  log('02  双窗独立扩孔净肋 0.34，联合方案 0.82 或 1.14。P1 量规名义肋反读 0.92 mm。')
  call(2,'twin-agent','export',record,'T83',out('hold'))
  assert.deepEqual(fs.readdirSync(out('hold')),['review.json'])
  const hold=out('hold','review.json')
  assert.equal(load(hold).req.result.issues[0].best,.74)
  call(1,'twin-carrier',hold,out('denied'))
  assert(!fs.existsSync(out('denied')))
  log('03  旧面板最多保留 0.74 mm，暂停，未生成可加工文件。')
  call(0,'twin-carrier',review,out('fixture'))
  const report=load(out('fixture','checks.json'))
  assert(report.ok&&report.freeFit.status==='REVIEW')
  assert.equal(report.freeFit.fixedPanel.drift,.274)
  assert.equal(text(out('fixture','carrier.scad')),text(path.join(archived,'carrier.scad')))
  log('04  原生板重新生成的草模与归档一致。夹具对中条件通过，松放仍须复核。')
  const measured=JSON.parse(call(0,'twin-carrier','--verify',review,archived))
  assert.deepEqual(measured,load(src('evidence','carrier-sections.json')))
  assert(measured.ok)
  const all=Object.values(measured.views)
  assert.deepEqual([all.length,all.flatMap(x=>x.lines).length],[7,20])
  assert.equal(hash(fs.readFileSync(sample)),board)
  log('05  实读 7 份 OpenSCAD STL 和 20 条截线。两处体积差 '+measured.delta.join(' / ')+' mm³。未验证实物。')
 }finally{fs.rmSync(tmp,{recursive:true,force:true})}
}
module.exports=run
if(require.main===module)try{run()}catch(e){console.error(e.message);process.exitCode=1}
