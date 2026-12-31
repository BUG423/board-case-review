'use strict'
const test=require('node:test'),assert=require('node:assert/strict')
const path=require('node:path')
const {build,inspect,planar}=require('./tooling')
const {run,load,sample,hash,apply}=require('./bench')
const files=build()
const summary=JSON.parse(files['dimensions.json'])
const source=run(sample,load(path.join(__dirname,'cases/move.json')))

test('仅接受固定样板，A 保留缺陷，B 按真实候选平移，其他字段不变',()=>{
  assert.throws(()=>build({width:99}),/不接受/)
  const a=source,b=apply(sample,a,'SHIFT')
  assert.equal(a.pcb,summary.pcb)
  assert.deepEqual(summary.parts.map(p=>p.request),[a.request,b.request])
  assert.deepEqual(JSON.parse(files['B-shift.json']),{...a.cfg,center:15.24})
  assert.deepEqual(summary.parts.map(p=>p.issues),[['WINDOW_CLEARANCE'],[]])
  assert.deepEqual(summary.parts.map(p=>p.gapX),[[0.1,0.9],[0.5,0.5]])
  assert.deepEqual(summary.parts.map(p=>p.center),[[15.64,10.16],[15.24,10.16]])
  assert.deepEqual(summary.parts.map(p=>p.gapY),[0.5,0.5])
  for(const [name,digest] of Object.entries(summary.hashes))assert.equal(hash(files[name]),digest)
  assert.deepEqual(build(),files)
})

test('A4 双轴尺和量规按真实毫米输出，放大示意独立',()=>{
  const svg=files['gauge.svg']
  assert.match(svg,/width="210mm" height="297mm" viewBox="0 0 210 297"/)
  assert.match(svg,/<rect width="50" height="50"/)
  assert.equal(svg.match(/<circle cx="3.81" cy="3.81" r="1.524"/g).length,3)
  for(const x of [12.14,11.74])assert.ok(svg.includes('<rect x="'+x+'" y="8.16" width="7" height="4"/>'))
  assert.equal(svg.match(/transform="scale\(8\)"/g).length,2)
  assert.doesNotMatch(svg,/NaN|undefined|Infinity|<script|href=/)
})

test('STL 反读和独立截面核验，右手坐标孔心、倒角和窗口均与板图一致',()=>{
  for(const [i,name] of ['A-before.stl','B-shift.stl'].entries()){
    const faces=files[name].split('endfacet').slice(0,-1).map(f=>[...f.matchAll(/vertex (.+)/g)].map(m=>m[1].split(' ').map(Number)))
    const top=faces.filter(face=>face.every(p=>p[2]===1.6))
    let area=0
    for(const [a,b,c] of top){
      const twice=(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0])
      assert(twice>0)
      area+=twice/2
    }
    const nominal=30.48*20.32-0.5*1.2**2-7*4-2*Math.PI*1.524**2
    assert(area>nominal&&area-nominal<0.011)
    assert(Math.abs(area*1.6-summary.parts[i].mesh.volumeMM3)<1e-6)
    const points=new Set(top.flat().map(p=>p.slice(0,2).join(',')))
    assert(!points.has('0,20.32')&&points.has('0,19.12')&&points.has('1.2,20.32'))
    assert(points.has('2.286,16.51')&&points.has('28.194,3.81'))
    const aperture=i?[11.74,18.74]:[12.14,19.14]
    for(const x of aperture)for(const y of [8.16,12.16])assert(points.has([x,y].join(',')))
    assert.equal(summary.parts[i].mesh.euler,-4)
    assert.equal(summary.parts[i].mesh.closed,true)
  }
  assert.match(files['coupon.scad'],/3.81,16.51,1.524/)
  assert.match(files['coupon.scad'],/26.67,3.81,1.524/)
})

test('丢面、法向反转和跨版本错位均被拦截',()=>{
  const body=files['A-before.stl'],a=planar(source)
  assert.throws(()=>inspect(body.replace(/facet normal[\s\S]*?endfacet\n/,''),a),/闭合/)
  assert.throws(()=>inspect(body.replace('facet normal 0 0 1','facet normal 0 0 -1'),a),/法向/)
  assert.throws(()=>inspect(files['B-shift.stl'],a),/开窗/)
})
