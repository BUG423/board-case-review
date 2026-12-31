'use strict'
const test=require('node:test')
const assert=require('node:assert/strict')
const render=require('./render')
const {analyze, hash, apply, run, sample}=require('./bench')

const config={ref:'J1',pins:['1','2'],posts:[[3,4,1]],height:5,limit:6,
  axis:'x',body:[6,3],center:15.4,width:7,margin:0.3,maxWidth:9,allowShift:true,allowWiden:false}
const layout={parts:[{ref:'J1',x:15,y:10,angle:0,pads:['1','2'],layer:1}],
  holes:[[3,4,1]],rect:[0,0,30,20]}
function model(patch={},board=layout) {
  const cfg={...config,...patch},pcb=hash(JSON.stringify(board))
  return {...analyze(board,cfg),cfg,pcb,request:hash(JSON.stringify([pcb,cfg]))}
}
test('报告展示真实单侧余量、变更方向与证据',()=>{
  const b=model(),a=model({center:15})
  const html=render(b,a,'SHIFT')
  for(const entry of [b.pcb,b.request,a.request,'-0.400','+0.400','0.100','0.500',
    '调整前记录','本次检查范围内通过','0.300','@media print','viewport','default-src \'none\''])
    assert.ok(html.includes(entry),entry)
  assert.doesNotMatch(html,/NaN|undefined|Infinity|https?:|<script|<iframe|\ssrc=/)
  assert.throws(()=>render(b,{...a,pcb:'another'},'SHIFT'),/不一致/)
})
test('实际板输入复算只改变约束副本，报告不修改数据',()=>{
  const b=run(sample,require('./cases/widen.json'))
  const a=apply(sample,b,'WIDEN')
  const expected=structuredClone([b,a])
  const html=render(b,a,'WIDEN')
  assert.deepEqual([b,a],expected)
  assert.match(html,/扩大开窗/)
  assert.match(html,/复算余量/)
  assert.equal(a.pcb,b.pcb)
})
test('待测、残缺孔轴和超限值均不画成合格',()=>{
  const b=model({posts:null,height:null,center:null})
  const html=render(b,null,'SCAN')
  assert.match(html,/待复核/)
  assert.match(html,/暂不绘图/)
  assert.match(html,/无法计算余量/)
  assert.doesNotMatch(html,/本次检查范围内通过|NaN|undefined|Infinity/)
  const bad=render(model({height:7,posts:[[3,5,1.2]]}))
  assert.match(bad,/最近孔轴距离 1\.000 mm/)
  assert.match(bad,/孔减支柱的半径差 -0\.200 mm/)
  assert.match(bad,/壳内限高 6\.000 mm/)
})
test('旋转和 Y 轴方向为上、下，负值明确提示重叠',()=>{
  const b=model({axis:'y',center:11},{...layout,parts:[{...layout.parts[0],angle:90}]})
  const html=render(b)
  assert.match(html,/Y 轴开窗/)
  assert.match(html,/上侧余量 -0\.500/)
  assert.match(html,/下侧余量 1\.500/)
  assert.match(html,/与窗口边缘重叠/)
  assert.match(html,/rotate\(-90\)/)
})
test('将工程内文本、告警和无效输入作为纯文本处理',()=>{
  const attack='</title><script>alert("x")</script><img src=x>'
  const b=model({ref:attack,pins:[attack]},{
    ...layout,parts:[{...layout.parts[0],ref:attack,pads:[attack+'x']}],warnings:[attack]})
  const html=render(b)
  assert.match(html,/&lt;script&gt;/)
  assert.doesNotMatch(html,/<script|<img|<iframe/)
  assert.doesNotThrow(()=>render(model({pins:[{toString:null}]})))
})
