const {test}=require('node:test'),assert=require('node:assert/strict')
const {project,clearance}=require('./window')
test('非零原点需要先减去偏置',()=>{
  const points=[100,500].map(x=>project([x,20],[50,20],[800,0],0)[0])
  assert(!clearance(points,20.32,14,0.5).pass)
  assert(clearance(points,26.67,14,0.5).pass)
})
test('旋转后按侧壁纵轴检查开关本体',()=>{
  const p=[-250,250].map(x=>project([x,0],[0,0],[200,-1000],270)[1])
  assert(!clearance(p,25.4,12,0.4).pass)
  assert(clearance(p,25.4,14,0.4).pass)
})
test('两侧分别判断余量和公差临界值',()=>{
  assert(clearance([0,4],2,5,0.5).pass)
  assert(!clearance([0,4],2.2,5,0.5).pass)
  assert.throws(()=>clearance([],0,4,0))
})
