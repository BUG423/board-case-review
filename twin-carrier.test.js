'use strict'
const test=require('node:test'),assert=require('node:assert/strict')
const fs=require('node:fs'),os=require('node:os'),path=require('node:path')
const {spawnSync}=require('node:child_process')
const {carrier}=require('./twin-carrier')
const panel=require('./panel')
const {read}=require('./native/read')
const {load}=require('./bench')
const board=()=>read(panel.sample)
const p=load(panel.fixture)
const req=panel.prepare(panel.sample,p,'优先减少双窗总平移')
const resultFor=choice=>{
  const {assets,...result}=panel.apply(req,{choice,id:req.id})
  return result
}
const make=()=>resultFor('P1').spec
test('按板框反转前后轴，四柱、四环与板孔一致',()=>{
  const {scad,checks}=carrier(board(),make())
  assert(checks.ok)
  assert.deepEqual(checks.board.points.J1,[20.32,5.08])
  assert.deepEqual(checks.board.points.J2,[30.48,5.08])
  assert.deepEqual(checks.board.holes,[[3.81,3.81,1.524],[46.99,3.81,1.524],[3.81,26.67,1.524],[46.99,26.67,1.524]])
  assert(scad.includes('holes='+JSON.stringify(checks.board.holes)))
  for(const mode of ['base','lid','panel','pcb','interfaces','assembly','exploded'])assert(scad.includes('view_mode=="'+mode+'"'))
  assert(scad.includes('rotate([90,0,0])'))
  assert.equal(checks.mount.residual,.149)
  assert.deepEqual(checks.z.gaps.map(z=>[z.lower,z.upper]),[[.28,.13],[.28,.13]])
  assert.deepEqual([checks.z.pcbTop,checks.z.bodyTop],[4.5,12.5])
  assert.equal(checks.z.clearance.overSupport,.1)
})
test('夹具合格不推导松放合格，量化四柱纯平移反例与离散步长边界',()=>{
  for(const choice of ['P1','P2']){
    const {aligned,freeFit}=carrier(board(),resultFor(choice).spec).checks
    assert.equal(aligned.status,'PASS')
    assert(aligned.selected.safe)
    assert.equal(aligned.counts.accepted,805)
    assert.equal(freeFit.status,'REVIEW')
    assert(!freeFit.selectedFixed.safe)
    assert.equal(freeFit.fixedPanel.drift,.274)
    assert.equal(freeFit.fixedPanel.counts.pairs,961)
    assert.equal(freeFit.fixedPanel.counts.accepted,0)
    assert.deepEqual(freeFit.fixedPanel.issues,[{code:'RIB',best:.78,shortfall:.02}])
    assert.equal(freeFit.fixedPanel.continuousWebUpperBound,.812)
    assert.equal(freeFit.opposite.drift,.774)
    assert(freeFit.opposite.continuousWebUpperBound<0)
    assert.equal(freeFit.opposite.status,'REVIEW')
    assert(freeFit.rotation.pcbAngleUpperDeg>.64&&freeFit.rotation.pcbAngleUpperDeg<.65)
    assert(freeFit.rotation.pcbNoseDisplacementUpper>.35)
  }
})
test('限高变化必须复核，不能靠 XY 两窗合格掩盖',()=>{
  const spec=make()
  spec.windows[0].height=8.96
  const {checks}=carrier(board(),spec)
  assert(!checks.ok)
  assert(checks.aligned.selected.safe)
  assert.equal(checks.z.gaps[0].upper,.09)
  assert.deepEqual(checks.issues,[{code:'SLOT_Z'}])
  const wrong=make()
  wrong.windows[1].center-=.3
  assert(!carrier(board(),wrong).checks.ok)
})
test('拒绝错误板、互换位号、超出适配范围的板孔与包络',()=>{
  for(const tweak of [b=>b.holes.pop(),b=>b.holes[1][2]=1.48,b=>b.holes[0][1]+=.1,
    b=>b.parts[0].angle=90,b=>b.parts[1].y-=.1,b=>b.parts.pop(),b=>b.warnings.push('不明孔')]){
    const b=board()
    tweak(b)
    assert.throws(()=>carrier(b,make()))
  }
  const spec=make()
  ;[spec.windows[0].ref,spec.windows[1].ref]=['J2','J1']
  assert.throws(()=>carrier(board(),spec))
  const problem=structuredClone(p)
  problem.slots[1].body=7.4
  assert.throws(()=>carrier(board(),make(),problem))
})
test('从完整复核记录重算，拒绝篡改、旧版本和覆盖，松放风险始终保留',t=>{
  const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'twin-scan-'))
  t.after(()=>fs.rmSync(tmp,{recursive:true,force:true}))
  const name=path.join(tmp,'review.json'),dir=path.join(tmp,'carrier')
  const write=data=>fs.writeFileSync(name,JSON.stringify(data))
  const run=(...args)=>spawnSync(process.execPath,[require.resolve('./twin-carrier'),...args],{encoding:'utf8'})
  const result=resultFor('P1')
  const altered=structuredClone(result)
  altered.spec.windows[0].width+=.1
  write({req,result:altered})
  assert.equal(run(name,dir).status,1)
  assert(!fs.existsSync(dir))
  write({req,result:resultFor('HOLD')})
  assert.equal(run(name,dir).status,1)
  write({req,result})
  assert.equal(run(name,dir,panel.sample).status,0)
  const trace=load(path.join(dir,'checks.json'))
  assert.equal(trace.mode,'REVIEW')
  assert.equal(trace.freeFit.status,'REVIEW')
  assert.equal(trace.pcb,req.pcb)
  assert.equal(run(name,dir,panel.sample).status,1)
  assert.equal(run('--verify',name,dir).status,1)
  result.spec.windows[1].bottom=3
  write(result.spec)
  const bad=path.join(tmp,'z')
  assert.equal(run(name,bad).status,2)
  assert(!fs.existsSync(path.join(bad,'carrier.scad')))
  assert(!load(path.join(bad,'checks.json')).ok)
})
test('Twin-review.json 仅接受网页可达的真实联合方案，重算所有结果和新 STL',t=>{
  const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'twin-web-'))
  t.after(()=>fs.rmSync(tmp,{recursive:true,force:true}))
  const name=path.join(tmp,'Twin-review.json'),dir=path.join(tmp,'out')
  const run=(...args)=>spawnSync(process.execPath,[require.resolve('./twin-carrier'),...args],{encoding:'utf8'})
  const makeReport=(problem,i)=>{
    const {source,pcb,result}=panel.prepare(panel.sample,problem,'网页版')
    const view=result.plans[i]
    if(!view)return {source,pcb,p:problem,result,view:result.separate,measurement:null}
    const spec=panel.specFor(problem,view)
    const mesh=require('./panel-mesh')
    const measurement=mesh.inspect(mesh.build(spec).stl,spec)
    return {source,pcb,p:problem,result,view,measurement}
  }
  const execute=(record,dest=dir)=>{
    fs.writeFileSync(name,JSON.stringify(record,null,2))
    return run(name,dest,panel.sample)
  }
  for(const bad of [
    a=>a.pcb='old',a=>a.source.holes[0][0]+=1,a=>a.p.slots[1].margin=.01,
    a=>a.result.counts.accepted++,a=>a.view=a.result.separate,a=>a.view.moves[0].width+=.5,
    a=>a.measurement=null,a=>a.measurement.ok=false,a=>a.measurement.webRaw+=.001,
    a=>a.measurement.facets++,a=>a.extra='invalid',a=>a.windows=[]]){
    const copy=JSON.parse(JSON.stringify(makeReport(p,0)))
    bad(copy)
    assert.equal(execute(copy).status,1)
    assert(!fs.existsSync(dir))
  }
  assert.equal(execute(makeReport({...p,drift:.274},0)).status,1)
  assert(!fs.existsSync(dir))
  assert.equal(execute(makeReport(p,1)).status,0)
  const trace=load(path.join(dir,'checks.json'))
  assert.equal(trace.mode,'BROWSER')
  assert.equal(trace.freeFit.status,'REVIEW')
  assert.deepEqual(trace.aligned.selected.moves,req.result.plans[1].moves)
  assert.equal(execute(makeReport({...p,drift:.274,step:.01},0),path.join(tmp,'fine')).status,0)
  const fine=load(path.join(tmp,'fine','checks.json'))
  assert.equal(fine.freeFit.fixedPanel.status,'PASS')
  assert.equal(fine.freeFit.status,'REVIEW')
})
