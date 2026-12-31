'use strict'
// End-to-end reader → policy tests. The only input is the public Coupon.
// Each case mutates its own in-memory copy, never the PCB or control file.
const fs = require('node:fs')
const path = require('node:path')
const test = require('node:test')
const assert = require('node:assert/strict')
const {parse} = require('./read')
const {analyze,load,sample} = require('../bench')

const original = fs.readFileSync(sample,'utf8')
const control = load(path.join(__dirname,'..','cases','control.json'))
const record = (h,v) => JSON.stringify(h)+'||'+JSON.stringify(v)+'|'
function edit(change) {
  let count = 0
  const source = original.trim().split(/\r?\n/).flatMap(line=>{
    const i = line.indexOf('||')
    const h = JSON.parse(line.slice(0,i)), v = JSON.parse(line.slice(i+2,-1))
    const replacement = change(h,v)
    if(replacement===undefined) return [line]
    count++
    return replacement
  })
  assert.ok(count>0,'样板记录变化，反例未命中目标')
  return source.join('\n')+'\n'
}
function replaceOnce(key,replacement) {
  const source = original.replace(key,replacement)
  assert.notEqual(source,original,'样板字段变化，反例未命中目标')
  return source
}
const rows = [
  {name:'基线可用，两个柱轴顺序互换仍一一配对',status:'KEEP',
    change:()=>original,patch:{posts:[...control.posts].reverse()}},
  {name:'删除首个板孔，定位未匹配的支柱',status:'REVIEW',
    change:()=>edit((h,v)=>h.type==='FILL' && v.path[0][1]===150 ? [] : undefined),
    code:'POST_MISMATCH',count:1},
  {name:'删除所有板孔，两个支柱均需复核',status:'REVIEW',
    change:()=>edit(h=>h.type==='FILL'?[]:undefined),code:'POST_MISMATCH',count:2},
  {name:'挖空失去层号，禁止当成安装孔',status:'REVIEW',
    change:()=>edit((h,v)=>{
      if(h.type==='FILL') {delete v.layerId; return [record(h,v)]}
    }),code:'POST_MISMATCH',count:2},
  {name:'板外孔与支柱故意完全对齐，仍须拦截',status:'REVIEW',
    change:()=>edit((h,v)=>{
      if(h.type==='FILL' && v.path[0][1]===150) {
        v.path[0][2]=600
        return [record(h,v)]
      }
    }),patch:{posts:[[3.81,-15.24,1.524],control.posts[1]]},code:'HOLE_OUTSIDE',count:1},
  {name:'实体焊盘全部丢失，残留网络不能证明焊盘存在',status:'REVIEW',
    change:()=>edit(h=>h.type==='PAD'?[]:undefined),code:'PADS_UNKNOWN',count:1},
  {name:'单个 PAD_NET 改成未声明网络，保留原读数并转人工复核',status:'REVIEW',
    change:()=>edit((h,v)=>{
      if(h.type==='PAD_NET' && v.padNet==='PROBE_B') return [record(h,{...v,padNet:'OTHER'})]
    }),code:'SCOPE_UNKNOWN',count:1,net:'OTHER'},
  {name:'独立记录重复定义 Designator',status:'REJECT',
    change:()=>edit((h,v)=>v.key==='Designator' ?
      [record(h,v),record({...h,id:'c001000000000018'},v)] : undefined),error:/位号或封装/},
  {name:'头部重复声明 COMPONENT 类型',status:'REJECT',
    change:()=>replaceOnce('"type":"COMPONENT"','"type":"PAD","type":"COMPONENT"'),error:/记录格式/},
  {name:'同一实体焊盘双写编号',status:'REJECT',
    change:()=>replaceOnce('"num":"1"','"num":"2","num":"1"'),error:/记录格式/},
  {name:'嵌套焊盘宽度先写零再写有效值',status:'REJECT',
    change:()=>replaceOnce('"width":70','"width":0,"width":70'),error:/记录格式/}
]

test('Coupon 原生记录与装配判定的交叉检查',async t=>{
  const baseline = analyze(parse(original),structuredClone(control))
  assert.deepEqual(baseline.issues,[])
  assert.deepEqual(baseline.candidates,{KEEP:{}})
  const observed = {KEEP:0,REVIEW:0,REJECT:0}
  for(const row of rows) await t.test(row.name,()=>{
    const source = row.change()
    if(row.status==='REJECT') {
      assert.throws(()=>parse(source),row.error)
      observed.REJECT++
      return
    }
    const result = analyze(parse(source),structuredClone({...control,...row.patch}))
    if(row.status==='KEEP') {
      assert.deepEqual(result.issues,[])
      assert.deepEqual(result.candidates,{KEEP:{}})
      observed.KEEP++
      return
    }
    const issues = result.issues.filter(x=>x.code===row.code)
    assert.equal(issues.length,row.count)
    if(row.code==='POST_MISMATCH') assert.deepEqual(issues[0].expected.post,control.posts[0])
    if(row.code==='HOLE_OUTSIDE') assert.ok(!result.issues.some(x=>x.code==='POST_MISMATCH'))
    if(row.net) assert.equal(result.p.nets['2'],row.net)
    for(const name of ['KEEP','SHIFT','WIDEN']) assert.ok(!Object.hasOwn(result.candidates,name))
    observed.REVIEW++
  })
  t.diagnostic('已通过断言的样例 '+JSON.stringify(observed))
  assert.equal(Object.values(observed).reduce((a,b)=>a+b,0),rows.length)
})
