'use strict'
const test=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const vm=require('node:vm')
const {build,inspect}=require('./panel-mesh')
const slice=require('./slice')
const panel=()=>({width:50.8,height:18,thickness:2,minWeb:.8,windows:[
  {ref:'J1',center:20.32,width:9.2,bottom:4,height:9},
  {ref:'J2',center:30.48,width:9.2,bottom:4,height:9}]})
const codes=r=>r.issues.map(i=>i.code)
test('双窗面板实际贯通，中肋与矩形包络均从 STL 反读',()=>{
  const p=panel(),data=build(p),r=inspect(data.stl,p)
  assert(Buffer.isBuffer(data.stl))
  assert.equal(r.ok,true)
  assert.deepEqual(r.openings,[[15.72,24.92],[25.88,35.08]])
  assert.equal(r.web,.96)
  assert.equal(r.sections.length,3)
  assert.equal(r.euler,-2)
  assert.equal(r.facets,100)
  assert(Math.abs(r.volume-1497.6)<.0001)
  assert.deepEqual(r.marginToFrame[0],{left:15.72,right:25.88,bottom:4,top:5})
  assert.deepEqual(build({...p,windows:p.windows.toReversed()}),data)
  assert.match(data.svg,/width="210mm" height="297mm" viewBox="0 0 210 297"/)
  assert.match(data.svg,/x="15.72" y="5" width="9.2" height="9"/)
  assert.match(data.svg,/M0 0H100/)
  assert.match(data.scad,/slots=\[\[15.72,4,9.2,9\],\[25.88,4,9.2,9\]\]/)
  assert.match(data.scad,/linear_extrude/)
})
test('异宽错层窗口保留共享区，使用另一套截线算法复测',()=>{
  const p=panel()
  p.windows[1]={ref:'J2',center:31.25,width:10.5,bottom:6,height:8}
  const {stl}=build(p),r=inspect(stl,p)
  assert(r.ok)
  assert.deepEqual(r.openings,[[15.72,24.92],[26,36.5]])
  assert.equal(r.web,1.08)
  assert.deepEqual(r.sections.map(s=>s.openings.length),[0,1,2,1,0])
  const line=(id,axis,at,max,open)=>({id,axis,at,range:[0,max],open,tol:.000005,minWeb:.8,envelope:true})
  const proof=slice.inspect(stl,{unit:'mm',lines:[
    line('shared','x',[7.123,.311],p.width,[[15.72,24.92],[26,36.5]]),
    line('top','x',[13.7,1.612],p.width,[[26,36.5]]),
    line('left','y',[21.3,1.4],p.height,[[4,13]]),
    line('right','y',[30.5,.4],p.height,[[6,14]]),
    line('web','z',[25.3,8.45],2,[])
  ]})
  assert.equal(proof.status,'PASS')
  assert(proof.lines.every(s=>s.issues.length===0))
  assert(Math.abs(proof.signedVolume-r.volume)<1e-6)
})
test('几何无误但中肋低于要求时不得给出合格结果',()=>{
  const p=panel()
  p.minWeb=.96
  const {stl}=build(p)
  assert(inspect(stl,p).ok)
  const higher={...p,minWeb:.9600001}
  const evidence=inspect(stl,higher)
  assert.deepEqual(codes(evidence),['WEB_THIN'])
  assert(!evidence.ok)
  const bad=build(higher)
  assert.match(bad.svg,/中肋不足/)
  assert(!inspect(bad.stl,higher).ok)
})
test('等体积错版和厚度错误均被拒绝，仍返回错误版的实际尺寸',()=>{
  const p=panel()
  const moved=structuredClone(p)
  moved.windows[0].center+=.2
  moved.windows[1].bottom-=.4
  const wrong=inspect(build(moved).stl,p)
  assert(!wrong.ok)
  assert(codes(wrong).includes('EDGE_POSITION'))
  assert(codes(wrong).includes('WEB_THIN'))
  assert.equal(wrong.web,.76)
  assert.deepEqual(wrong.openings[0],[15.92,25.12])
  const thicker=inspect(build({...p,thickness:2.1}).stl,p)
  assert(!thicker.ok)
  assert.deepEqual(codes(thicker),['PANEL_SIZE'])
})
test('截断、缺面、坏数字、重复面和朝向错误的文件均不可验收',()=>{
  const p=panel(),{stl}=build(p)
  const malformed=(mutate,code)=>{
    const copy=Buffer.from(stl)
    const result=inspect(mutate(copy)||copy,p)
    assert.equal(result.ok,false)
    assert(codes(result).includes(code),JSON.stringify(result))
    assert.equal(result.web,null)
  }
  malformed(bytes=>bytes.subarray(0,-1),'STL_LENGTH')
  malformed(bytes=>{bytes.writeUInt32LE(99,80);return bytes.subarray(0,-50)},'OPEN_MESH')
  malformed(bytes=>{bytes.writeFloatLE(NaN,96)},'STL_NUMBER')
  malformed(bytes=>{bytes.copy(bytes,134,84,134)},'DUPLICATE_EDGE')
  malformed(bytes=>{bytes.writeFloatLE(1,92)},'NORMAL_MISMATCH')
  const slop=Buffer.concat([Buffer.alloc(11),stl,Buffer.alloc(4)])
  assert(inspect(slop.subarray(11,-4),p).ok)
})
test('禁止合并开窗、越界、无共享高度和危险标签',()=>{
  for(const mutate of [
    p=>p.windows.pop(),p=>p.windows[0].ref='J2',
    p=>p.windows[0].ref='<a href="u">',p=>p.thickness=NaN,
    p=>p.windows[0].width=Infinity,p=>p.windows[1].center='26',
    p=>p.windows[1].center=29.52,p=>p.windows[1].center=29,
    p=>p.windows[1].bottom=9,p=>p.windows[0].bottom=0,
    p=>p.windows[1].width=0,p=>p.windows[1].width=1e-10,
    p=>{p.windows[0].height=1;p.windows[1].bottom=5},
    p=>p.minWeb=-.1
  ]){
    const p=panel()
    mutate(p)
    assert.throws(()=>build(p))
  }
})
test('网页沙箱无 Buffer 与 require 时可直接使用，和 Node 输出字节一致',()=>{
  const browser=vm.createContext({})
  const source=fs.readFileSync(require.resolve('./panel-mesh'),'utf8')
  assert(!/<\/script/i.test(source))
  vm.runInContext(source,browser)
  const p=panel()
  const a=browser.PanelMesh.build(p)
  assert.equal(Object.prototype.toString.call(a.stl),'[object Uint8Array]')
  assert.deepEqual(Buffer.from(a.stl),build(p).stl)
  assert(browser.PanelMesh.inspect(a.stl,p).ok)
  assert(browser.PanelMesh.inspect(a.stl.buffer,p).ok)
  assert(inspect(a.stl,p).ok)
})
test('240 组不同尺寸的正交面板，固定种子验证各开窗独立变化',()=>{
  let state=0x88ee10a3
  const sample=k=>{state=(Math.imul(1664525,state)+1013904223)>>>0;return state%k}
  for(let i=0;i<240;i++){
    const p=panel()
    p.width=42+sample(1400)/100
    p.height=20+sample(400)/100
    p.thickness=1+sample(300)/100
    p.minWeb=.4+sample(200)/100
    const [a,b]=p.windows
    a.center=18+sample(200)/100
    b.center=30+sample(300)/100
    for(const w of p.windows){
      w.width=8+sample(200)/100
      w.bottom=1+sample(300)/100
      w.height=6+sample(800)/100
    }
    const evidence=inspect(build(p).stl,p)
    const expected=(b.center-a.center)-(a.width+b.width)/2
    assert.equal(evidence.ok,expected+1e-10>=p.minWeb)
    assert(Math.abs(expected-evidence.web)<.00001)
    assert(evidence.issues.every(i=>i.code==='WEB_THIN'))
  }
})
