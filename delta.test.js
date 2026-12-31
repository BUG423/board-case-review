const {checkHoles}=require('./delta'),test=require('node:test'),assert=require('node:assert/strict')
const h=[[0,0,1.6],[20,0,1.6],[20,40,1.6],[0,40,1.6]]
test('孔序变化',()=>assert(checkHoles([...h].reverse(),h)))
test('末孔记录截断',()=>assert.throws(()=>checkHoles(h.slice(0,3),h),/孔数/))
test('同轴重复代替末孔',()=>assert.throws(()=>checkHoles([...h.slice(0,3),h[0]],h),/孔位/))
test('孔径偏差',()=>assert.throws(()=>checkHoles([...h.slice(0,3),[0,40,1.4]],h),/半径/))
