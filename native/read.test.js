'use strict'
const fs = require('node:fs')
const path = require('node:path')
const test = require('node:test')
const assert = require('node:assert/strict')
const {read,parse} = require('./read')
const sample = path.join(__dirname,'Coupon','pcb','Coupon.epcb2')
const text = fs.readFileSync(sample,'utf8')
function modify(fn) {
  return text.trim().split(/\r?\n/).flatMap(line=>{
    const pos=line.indexOf('||')
    const h=JSON.parse(line.slice(0,pos)), v=JSON.parse(line.slice(pos+2,-1))
    if(fn(h,v)===false) return []
    return [JSON.stringify(h)+'||'+JSON.stringify(v)+'|']
  }).join('\n')
}
test('读出原创板卡的两个物理焊盘和两个安装孔',()=>{
  const result = read(sample)
  assert.deepEqual(result.parts,[{
    ref:'J1',x:15.24,y:10.16,layer:1,angle:0,pads:['1','2'],nets:{1:'PROBE_A',2:'PROBE_B'}
  }])
  assert.deepEqual(result.holes,[[3.81,3.81,1.524],[26.67,16.51,1.524]])
  assert.deepEqual(result.rect,[0,0,30.48,20.32])
  assert.deepEqual(result.warnings,[])
  assert.deepEqual(parse('\uFEFF'+text.trimEnd().replace(/\|$/,'')),result)
})
test('移动标尺零点不移动物理对象，主画布始终以 mil 入盘',()=>{
  const result = parse(modify(({type},v)=>{
    if(type==='CANVAS')Object.assign(v,{unit:'mil',originX:100,originY:-200})
  }))
  assert.deepEqual(result.displayOrigin,[2.54,5.08])
  assert.deepEqual(result.parts,parse(text).parts)
  assert.deepEqual(result.holes,parse(text).holes)
})
test('实体 PAD 缺失时绝不以 PAD_NET 伪造焊盘',()=>{
  const result = parse(modify(({type},v)=>!(type==='PAD'&&v.num==='2')))
  assert.deepEqual(result.parts[0].pads,['1'])
  assert.deepEqual(result.parts[0].nets,{1:'PROBE_A'})
  assert.match(result.warnings.join(),/PAD_NET 2/)
})
test('缺少 PAD_NET 仍保留实体 PAD，提示缺失映射',()=>{
  const result = parse(modify(({type},v)=>!(type==='PAD_NET'&&v.padNet==='PROBE_B')))
  assert.deepEqual(result.parts[0].pads,['1','2'])
  assert.match(result.warnings.join(),/焊盘 2/)
})
test('空网名和无局部 ID 的唯一映射保留原意',()=>{
  const result = parse(modify((h,v)=>{
    if(h.type==='PAD_NET'){
      const key=JSON.parse(h.id)
      key[3]=''
      h.id=JSON.stringify(key)
      v.padNet=''
    }
  }))
  assert.deepEqual(result.parts[0].nets,{1:'',2:''})
  assert.deepEqual(result.warnings,[])
})
test('无封装文档、重复文档、无法解析的数据均拒绝',()=>{
  assert.throws(()=>parse(modify((h,v)=>{if(v.key==='Footprint')v.value='missing'})),/实际封装/)
  assert.throws(()=>parse(text+'\n'+text),/文档标识/)
  assert.throws(()=>parse('broken\n'+text),/格式/)
})
test('坏半径、缺失坐标不得默认为 0',()=>{
  assert.throws(()=>parse(modify(({type},v)=>{if(type==='FILL')v.path[0][3]=0})),/安装孔/)
  assert.throws(()=>parse(modify(({type},v)=>{if(type==='COMPONENT')v.y=null})),/坐标/)
})
test('同编号实体焊盘不能短接两个网络',()=>{
  const source=modify((h,v)=>{
    if(h.type==='PAD') v.num='1'
    if(h.type==='PAD_NET'){
      const key=JSON.parse(h.id)
      key[2]='1'
      h.id=JSON.stringify(key)
    }
  })
  assert.throws(()=>parse(source),/网络冲突/)
})
test('非圆形槽与旋转板框不做圆孔、轴对齐矩形假设',()=>{
  const result=parse(modify(({type},v)=>{
    if(type==='FILL')v.path=[['R',0,0,100,200,0,0]]
    if(v.polyType==='BOARD_OUTLINE')v.path[5]=90
  }))
  assert.deepEqual(result.holes,[])
  assert.equal(result.rect,null)
  assert.equal(result.warnings.length,3)
})
test('实机交叉验证的非零原点、翻面、四个象限的焊盘投影',()=>{
  // Four rotations × two layers, independent native editor readings in mil.
  const expected = [[-65,-10],[-65,10],[10,-65],[-10,-65],[65,10],[65,-10],[-10,65],[10,65]]
  for(const [i,[dx,dy]] of expected.entries()) {
    const result = parse(modify(({type},v)=>{
      if(type==='CANVAS') Object.assign(v,{originX:15,originY:25})
      if(type==='PAD') v.centerY=15
      if(type==='COMPONENT') Object.assign(v,{layerId:i%2+1,angle:Math.floor(i/2)*90})
    }))
    const p = result.padCenters.find(x=>x.num==='1')
    assert.ok(Math.abs(p.x-(600+dx)*.0254)<1e-8)
    assert.ok(Math.abs(p.y-(400-dy)*.0254)<1e-8)
  }
})
