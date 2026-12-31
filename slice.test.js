'use strict'
const assert=require('node:assert/strict'),test=require('node:test')
const {inspect,coupon}=require('./slice')
const files=require('./tooling').build()

test('盲读实际量规 STL，A 名义尺寸正确但装配不足，B 满足七条截线',()=>{
  const first=inspect(files['A-before.stl'],coupon('A'))
  assert.equal(first.status,'REVIEW')
  assert.deepEqual(first.lines.flatMap(l=>l.issues),[{code:'CLEARANCE'}])
  assert.deepEqual(first.lines[0].gap,[0.1,0.9])
  const final=inspect(files['B-shift.stl'],coupon('B'))
  assert.equal(final.status,'PASS')
  assert.deepEqual(final.lines.map(l=>l.open),[
    [[11.74,18.74]],[[8.16,12.16]],[[2.286,5.334]],[[14.986,18.034]],
    [[25.146,28.194]],[[2.286,5.334]],[]
  ])
  assert.deepEqual(final.lines[0].gap,[0.5,0.5])
  assert.deepEqual(final.lines[6].envelope,[0,1.6])
})
test('同样体积和面数的错版窗口可测出 0.40 mm 平移',()=>{
  const result=inspect(files['A-before.stl'],coupon('B'))
  assert.equal(result.status,'REVIEW')
  assert.deepEqual(result.lines[0].issues[0],{code:'EDGE_POSITION',index:0,delta:[0.4,0.4]})
})
test('法向与顶点绕序冲突、丢面时不把截线当成有效结果',()=>{
  const b=files['B-shift.stl']
  const reversed=inspect(b.replace('facet normal 0 0 1','facet normal 0 0 -1'),coupon('B'))
  assert.equal(reversed.issues[0].code,'NORMAL_MISMATCH')
  assert.equal(reversed.lines.length,0)
  const broken=inspect(b.replace(/facet normal[\s\S]*?endfacet\n/,''),coupon('B'))
  assert.equal(broken.issues[0].code,'OPEN_MESH')
  assert.equal(broken.status,'REVIEW')
})

// Three independent rectangular solids in a binary STL. The scan crosses
// a triangle seam on each end. No tooling.js mesh helper is involved here.
function stock(intervals,reverse=false) {
  const bytes=Buffer.alloc(84+12*50*intervals.length)
  bytes.write('solid binary test')
  bytes.writeUInt32LE(12*intervals.length,80)
  let cursor=84
  for(const [l,r] of intervals){
    const pts=[[l,0,0],[r,0,0],[r,1,0],[l,1,0],[l,0,1],[r,0,1],[r,1,1],[l,1,1]]
    for(const [normal,indices] of [
      [[0,0,-1],[0,3,2,1]],[[0,0,1],[4,5,6,7]],
      [[0,-1,0],[0,1,5,4]],[[0,1,0],[2,3,7,6]],
      [[-1,0,0],[3,0,4,7]],[[1,0,0],[1,2,6,5]]
    ]){
      const [a,b,c,d]=reverse?indices.reverse():indices
      for(const tri of [[a,b,c],[a,c,d]]){
        for(const num of [...normal.map(n=>reverse?-n:n),...tri.flatMap(i=>pts[i])]){
          bytes.writeFloatLE(num,cursor);cursor+=4
        }
        cursor+=2
      }
    }
  }
  return bytes
}
const line={id:'web',axis:'x',at:[0.5,0.5],range:[0,10],open:[[2,4],[5,8]],tol:0.005,minWeb:0.5,envelope:true}
const plan=patch=>({unit:'mm',lines:[{...line,...patch}]})
const good=[[0,2],[4,5],[8,10]]
test('二进制 STL 的共享面片边只计一次，可区分薄肋和两个开口连通',()=>{
  const intact=inspect(stock(good),plan())
  assert.equal(intact.status,'PASS')
  assert.deepEqual(intact.lines[0].solid,good)
  const thin=inspect(stock([[0,2],[4,4.25],[8,10]]),plan({open:[[2,4],[4.25,8]]}))
  assert.deepEqual(thin.lines[0].issues,[{code:'WEB_THIN',at:[4,4.25],width:0.25}])
  const missing=inspect(stock([[0,2],[8,10]]),plan())
  assert.deepEqual(missing.lines[0].open,[[2,8]])
  assert.deepEqual(missing.lines[0].issues.map(i=>i.code),['WEB_MISSING','OPENING_COUNT'])
})
test('外缘开口、过厚、相切和整体反向都不放行',()=>{
  const edge=inspect(stock([[4,5],[8,10]]),plan())
  assert(edge.lines[0].issues.some(i=>i.code==='OPEN_TO_EDGE'))
  const extra=inspect(stock([[0,2],[4,5],[8,12]]),plan())
  assert.deepEqual(extra.lines[0].issues,[{code:'OUTER_EXTENT'}])
  const tangent=inspect(stock(good),plan({at:[0,0.5]}))
  assert.equal(tangent.lines[0].issues[0].code,'AMBIGUOUS_LINE')
  assert.equal(tangent.lines[0].open,null)
  assert.equal(inspect(stock(good,true),plan()).issues[0].code,'VOLUME_SIGN')
})
test('拒绝非法截线和格式损坏，零法向保留警告',()=>{
  const sample=stock(good)
  for(const patch of [{unit:'cm'},{axis:0},{at:[1]},{tol:'1'},{tol:-1},{minWeb:0},
    {open:[[0,1]]},{open:[[3,4],[4,5]]},{range:[1,1]},{envelope:'false'}])
    assert.throws(()=>inspect(sample,plan(patch)))
  assert.throws(()=>inspect(sample.subarray(0,-1),plan()))
  sample.fill(0,84,96)
  const r=inspect(sample,plan())
  assert.equal(r.issues[0].code,'NORMAL_MISSING')
  assert.equal(r.status,'REVIEW')
})

test('扫过不同三角面和共享对角线，截线结果与解析长方体一致',()=>{
  const bytes=stock(good)
  for(let i=1;i<64;i++){
    const r=inspect(bytes,plan({at:[i/64,1-i/64]}))
    assert.equal(r.status,'PASS')
    assert.deepEqual(r.lines[0].open,line.open)
  }
  const floatEdges=inspect(stock([[0,2],[4,5],[8,9.99]]),plan({range:[0,9.99]}))
  assert.equal(floatEdges.status,'PASS')
})
