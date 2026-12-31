'use strict'
const assert = require('node:assert/strict')
const test = require('node:test')
const path = require('node:path')
const {spawnSync} = require('node:child_process')
const {sample,load,run,apply} = require('./bench')
const {assess} = require('./tolerance')
const file = name=>path.join(__dirname,'cases',name+'.json')
const fixture = name=>load(file(name))
function trial(edit=()=>{}) {
  const cfg=fixture('control'), b=fixture('tolerance')
  edit(cfg,b)
  return assess(sample,cfg,b)
}
const codes = r => r.issues.map(i=>i.code)

test('合成预算从实际原生板复核，输出最坏余量与输入指纹',()=>{
  const r=trial()
  assert.equal(r.status,'PASS')
  assert.equal(r.stage,'worst-case')
  assert.deepEqual([r.window.left,r.window.right,r.window.maxWidth],[.35,.35,7.06])
  assert.deepEqual([r.stack.high,r.stack.low,r.stack.gap],[7.2,7.9,.7])
  assert.equal(r.mount.guaranteed,true)
  assert.deepEqual(r.mount.pairs.map(p=>p.gap),[.084,.084])
  assert.notEqual(r.budgetHash,trial((c,b)=>{b.stack.partGrowth=.11}).budgetHash)
})
test('按轴而非输入顺序匹配，不能把大半径插入件算到另一个孔',()=>{
  for(const order of [false,true]) {
    const r=trial((cfg,b)=>{
      b.mount.inserts[0].radius=1.4
      if(order) {cfg.posts.reverse(); b.mount.inserts.reverse()}
    })
    assert.equal(r.status,'REVIEW')
    assert.deepEqual(codes(r),['INSERT_FIT'])
    assert.deepEqual(r.mount.pairs.filter(x=>!x.fit).map(p=>p.hole),[[26.67,16.51,1.524]])
  }
})
test('名义偏心刚好允许，圆柱插入的最坏偏心量仍需叠加',()=>{
  const r=trial((cfg,b)=>{
    cfg.posts[0]=[4.01,3.81,1.574]
    b.mount.inserts[1].axis=[4.01,3.81]
    b.mount.inserts[1].radius=1.574
  })
  assert.equal(r.stage,'worst-case')
  assert.deepEqual(codes(r),['INSERT_FIT'])
  const p=r.mount.pairs[0]
  assert.deepEqual([p.offset,p.worstOffset,p.minRadius,p.maxInsert,p.gap],[.2,.29,1.494,1.594,-.39])
})
test('半径、中心误差在径向余量临界点的两侧',()=>{
  assert.equal(trial((_c,b)=>{b.mount.minGap=.084}).status,'PASS')
  for(const change of [
    b=>{b.mount.holeRadiusLoss+=.034001},
    b=>{b.mount.holePositionError+=.034001},
    b=>{b.mount.inserts[1].radiusGrowth+=.034001},
    b=>{b.mount.inserts[1].positionError+=.034001},
    b=>{b.assemblyShift+=.034001}
  ]) assert.deepEqual(codes(trial((_c,b)=>change(b))),['INSERT_FIT'])
})
test('窗口移位或扩宽后必须重算，名义临界通过不代表量产裕量',()=>{
  const budget=fixture('tolerance')
  const widen=apply(sample,run(sample,fixture('widen')),'WIDEN')
  assert.equal(widen.issues.length,0)
  assert.equal(widen.cfg.width,7.4)
  const r=assess(sample,widen.cfg,budget)
  assert.deepEqual(codes(r),['WINDOW_GAP'])
  assert.deepEqual([r.window.left,r.window.right],[.15,.95])
  const revised=assess(sample,{...widen.cfg,width:7.7},budget)
  assert.equal(revised.window.left,.3)
  assert.equal(revised.status,'PASS')
  const moved=apply(sample,run(sample,fixture('move')),'SHIFT')
  assert.equal(assess(sample,moved.cfg,budget).status,'PASS')
})
test('开窗向内、向外和靠板边三个方向均检查',()=>{
  for(const field of ['centerError','edgeError','bodyCenterError','bodyEdgeGrowth']) {
    const r=trial((_cfg,b)=>{b.window[field]+=.050001})
    assert.deepEqual(codes(r),['WINDOW_GAP'])
  }
  assert.deepEqual(codes(trial(cfg=>{cfg.maxWidth=7.05})),['WINDOW_WIDTH'])
  const r=trial(cfg=>{cfg.axis='y'; cfg.center=10.16;cfg.width=20.32;cfg.maxWidth=21})
  assert.deepEqual(codes(r),['WINDOW_EDGE'])
})
test('净空必须包含器件增高、焊装基座误差与壳顶下沉',()=>{
  for(const field of ['partGrowth','seatRise','ceilingLoss','minGap']) {
    assert.equal(trial((_c,b)=>{b.stack[field]+=.5}).status,'PASS')
    assert.deepEqual(codes(trial((_c,b)=>{b.stack[field]+=.500001})),['STACK_GAP'])
  }
})
test('不确定性与名义失败不能被零误差或放宽预算覆盖',()=>{
  for(const name of ['unknown','move','pad','tall','mount']) {
    const r=assess(sample,fixture(name),fixture('tolerance'))
    assert.equal(r.status,'REVIEW')
    assert.equal(r.stage,'nominal')
    assert.ok(r.issues.length>0)
    assert.equal(r.mount,undefined)
  }
})
test('遗漏、重复、未知字段和非法量纲不推定为零',()=>{
  for(const edit of [
    c=>{delete c.tol},
    c=>{delete c.radiusTol},
    (_c,b)=>{delete b.assemblyShift},
    (_c,b)=>{b.stack.partGrowth=null},
    (_c,b)=>{b.window.centerError=-.1},
    (_c,b)=>{b.window.bodyCenterError='0'},
    (_c,b)=>{b.window.positionError=0},
    (_c,b)=>{b.mount.inserts.pop()},
    (_c,b)=>{b.mount.inserts[0].axis=b.mount.inserts[1].axis},
    (_c,b)=>{b.mount.inserts[0].axis=[1,2]},
    (_c,b)=>{b.mount.kind='screw'},
    (_c,b)=>{b.mount.inserts[0].radius=0},
    (_c,b)=>{b.mount.holePositionError=Infinity},
    (_c,b)=>{b.window.edgeError=Number.MAX_VALUE}
  ]) assert.throws(()=>trial(edit))
})
test('命令行使用退出码区分通过、待复核和输入错误',()=>{
  for(const [args,status] of [
    [[file('control'),file('tolerance'),sample],0],
    [[file('unknown'),file('tolerance')],2],
    [[file('control'),file('move')],1]
  ]) {
    const p=spawnSync(process.execPath,[path.join(__dirname,'tolerance.js'),...args],
      {encoding:'utf8',windowsHide:true})
    assert.equal(p.status,status,p.stderr)
    if(status!==1) assert.equal(JSON.parse(p.stdout).status,status?'REVIEW':'PASS')
  }
})
