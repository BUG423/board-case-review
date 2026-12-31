'use strict'
const test=require('node:test')
const assert=require('node:assert/strict')
const {spawnSync}=require('node:child_process')
const os=require('node:os'),fs=require('node:fs'),path=require('node:path')
const {parse,run}=require('./paste')

// A synthetic circular contact at a non-zero local offset. All lengths in mil.
const atom=(type,id,v)=>[{type,id},v]
const doc=(docType,uuid)=>atom('DOCHEAD',uuid,{docType,uuid})
const encode=a=>a.map(([h,v])=>JSON.stringify(h)+'||'+JSON.stringify(v)+'|').join('\n')
const item=(a,id)=>a.find(([h])=>h.id===id)[1]
const fill=(id,paths,layerId=7)=>atom('FILL',id,{layerId,fillStyle:'SOLID',width:0,path:paths})
const disk=(x=27,y=39,r=9)=>['CIRCLE',x,y,r]
const part=(id='q',ref='X92',x=350)=>[
  atom('COMPONENT',id,{x,y:-225,layerId:1,angle:0}),
  atom('ATTR',id+'-ref',{key:'Designator',parentId:id,value:ref}),
  atom('ATTR',id+'-package',{key:'Footprint',parentId:id,value:'demo'}),
  atom('PAD_NET',JSON.stringify(['PAD_NET',id,'K','land']),{padNet:'DATA'})
]
function fixture(paths=[disk()]) {
  return [doc('FOOTPRINT','demo'),atom('CANVAS','datum',{originX:17,originY:19}),
    atom('PAD','land',{layerId:1,num:'K',centerX:27,centerY:39,padOffsetX:0,padOffsetY:0,
      padAngle:0,specialPad:[],hole:null,defaultPad:{padType:'ELLIPSE',width:34,height:34}}),
    fill('opening',paths),doc('PCB','teaching'),atom('CANVAS','grid',{originX:40,originY:-35}),
    atom('POLY','frame',{polyType:'BOARD_OUTLINE',layerId:11,width:2,path:['R',0,0,900,500,0,0]}),
    atom('NET','DATA',{}),...part()]
}
const result=items=>parse(encode(items))
const one=items=>result(items).rows[0]
test('非零局部和板级原点，独立圆形开口与同面实体中心一致',()=>{
  const r=parse(Buffer.from('\uFEFF'+encode(fixture()).replace(/\n/g,'\r\n')))
  assert.equal(r.status,'CENTER_ALIGNED')
  assert.deepEqual(r.rows[0].centerMm,[9.144,5.207])
  assert.deepEqual(r.rows[0].rulerMm,[8.128,4.318])
  assert.deepEqual(r.rows[0].candidates,[{ref:'X92',num:'K',distanceMm:0}])
})
test('移位到无同面焊盘区域，保留定位信息',()=>{
  const r=result(fixture([disk(127)]))
  assert.equal(r.status,'REVIEW')
  assert.equal(r.counts.orphanCandidates,1)
  assert.equal(r.rows[0].code,'ORPHAN_CANDIDATE')
  assert.equal(r.rows[0].ref,'X92')
})
test('板级开口与底面翻转、旋转后的封装相遇，跨面重合不采信',()=>{
  const a=fixture()
  Object.assign(item(a,'q'),{layerId:2,angle:90})
  a.push(fill('under',[disk(370,-215)],8),fill('above',[disk(370,-215)],7))
  const r=result(a)
  const bottom=r.rows.filter(x=>x.side===2)
  assert.deepEqual(bottom.map(x=>x.code),['SPLIT_OR_DUPLICATE','SPLIT_OR_DUPLICATE'])
  assert.ok(bottom.some(x=>x.ref===null) && bottom.some(x=>x.ref==='X92'))
  assert.ok(bottom.every(x=>x.candidates[0].distanceMm===0))
  assert.equal(r.rows.find(x=>x.side===1).code,'ORPHAN_CANDIDATE')
  item(a,'opening').layerId=8
  const local=result(a).rows.find(x=>x.ref==='X92')
  assert.equal(local.side,1)
  assert.equal(local.code,'ORPHAN_CANDIDATE')
})
test('贯穿焊盘按正反面分别归类，两个面各一个不算分窗',()=>{
  const a=fixture()
  item(a,'land').layerId=12
  a.push(fill('back',[disk(360,-205)],8))
  assert.deepEqual(result(a).rows.map(x=>x.code),['CENTER_ALIGNED','CENTER_ALIGNED'])
})
test('同一填充多条并列路径分别核对，分割钢网需复核',()=>{
  const r=result(fixture([disk(19,39,4),disk(35,39,4),disk(93,39,4)]))
  assert.equal(r.counts.fills,1)
  assert.equal(r.counts.openings,3)
  assert.deepEqual(r.rows.map(x=>x.code),['SPLIT_OR_DUPLICATE','SPLIT_OR_DUPLICATE','ORPHAN_CANDIDATE'])
  assert.deepEqual(r.rows.map(x=>x.path),[1,2,3])
})
test('矩形及直线闭合多边形支持，偏心、过大和多盘相邻均保留疑义',()=>{
  assert.equal(one(fixture([['R',20,44,14,10,0,0]])).code,'CENTER_ALIGNED')
  assert.equal(one(fixture([[20,44,'L',34,44,34,34,20,34,20,44]])).code,'CENTER_ALIGNED')
  assert.equal(one(fixture([disk(39)])).code,'OFFSET_OR_PARTIAL')
  assert.equal(one(fixture([disk(27,39,22)])).code,'EXTENT_EXCEEDS_PAD')
  const a=fixture([disk(49,39,12)])
  a.push(...part('second','X93',394))
  assert.equal(one(a).code,'MULTIPLE_CANDIDATES')
})
test('封装开口落在别的封装焊盘上，单列误归属',()=>{
  const a=fixture([disk(127)])
  a.push(...part('other','X94',450))
  assert.deepEqual(result(a).rows.map(x=>x.code),['OTHER_COMPONENT','ORPHAN_CANDIDATE'])
})
test('角度与细长盘包围框参与排除，线宽保守计入',()=>{
  const a=fixture([disk(59,39,4)])
  const p=item(a,'land')
  p.defaultPad={padType:'RECT',width:82,height:14,radius:0}
  assert.equal(one(a).code,'OFFSET_OR_PARTIAL')
  p.padAngle=90
  assert.equal(one(a).code,'ORPHAN_CANDIDATE')
  item(a,'opening').width=22
  assert.equal(one(a).code,'OFFSET_OR_PARTIAL')
})
test('圆弧、开路径、自交、非法尺寸、未支持填充与缺失原点均不判孤立',()=>{
  for(const bad of [[],[[]],[disk(90,0,-2)],[[1,2,'ARC',90,3,4]],[[0,0,'L',2,0,2,4]],
    [[0,0,'L',5,5,0,5,5,0,0,0]],[['R',0,0,14,14,30,0]]]) {
    assert.equal(one(fixture(bad)).code,'GEOMETRY_UNKNOWN')
  }
  const a=fixture([disk(102)])
  item(a,'opening').fillStyle='OUTLINE'
  assert.equal(one(a).code,'GEOMETRY_UNKNOWN')
  assert.equal(one(fixture().filter(([h])=>h.id!=='datum')).centerMm,null)
})
test('异形或偏移焊盘与未归属焊盘不能误判为空白',()=>{
  const a=fixture(), p=item(a,'land')
  p.padOffsetX=5
  assert.equal(one(a).code,'GEOMETRY_UNKNOWN')
  p.padOffsetX=0
  p.defaultPad={padType:'POLYGON',path:[16,28,'L',38,28,38,50,16,50,16,28]}
  assert.equal(one(a).code,'GEOMETRY_UNKNOWN')
  p.specialPad=[{}]
  item(a,'opening').path=[disk(110)]
  assert.equal(one(a).code,'GEOMETRY_UNKNOWN')
  const b=fixture([disk(116)])
  b.push(atom('PAD','floating',{layerId:1}))
  assert.equal(one(b).code,'GEOMETRY_UNKNOWN')
})
test('缺少独立图形、非 FILL 图形或无效层不会返回整板通过',()=>{
  const a=fixture().filter(([h])=>h.id!=='opening')
  assert.deepEqual(result(a).issues,['NO_EXPLICIT_FILL'])
  a.push(atom('POLY','stroke',{layerId:7,polyType:'NORMAL'}))
  assert.ok(result(a).issues.includes('OTHER_PASTE_GRAPHIC'))
  const b=fixture()
  item(b,'opening').layerId='7'
  assert.ok(result(b).issues.includes('FILL_LAYER_UNKNOWN'))
  assert.equal(result(b).status,'REVIEW')
})
test('重复标识、重复 JSON 键、图层冲突、无效字节统一拒绝',()=>{
  const a=fixture()
  a.splice(2,0,fill('opening',[disk()]))
  assert.throws(()=>result(a))
  const b=fixture()
  b.push(atom('LAYER',JSON.stringify(['LAYER',7]),{layerType:'TOP'}))
  assert.throws(()=>result(b))
  assert.throws(()=>parse(encode(fixture()).replace('"width":0','"width":1,"width":0')))
  assert.throws(()=>parse(Buffer.from([0x80])))
})
test('文件入口与命令行仅使用合成临时板，状态码区分正常、待核与拒绝',t=>{
  const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'paste-screen-')),file=path.join(tmp,'teaching.epcb2')
  t.after(()=>{fs.rmSync(file,{force:true});fs.rmdirSync(tmp)})
  for(const [data,code] of [[encode(fixture()),0],[encode(fixture([disk(125)])),2],['invalid',1]]) {
    fs.writeFileSync(file,data)
    const cmd=spawnSync(process.execPath,[path.join(__dirname,'paste.js'),file],{encoding:'utf8'})
    assert.equal(cmd.status,code,cmd.stderr)
    if(code!==1) assert.deepEqual(JSON.parse(cmd.stdout),run(file))
  }
})
