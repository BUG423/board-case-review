'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const {evaluate,matchAxes} = require('./geometry')
const {project,clearance} = require('./window')
const {splitBoard} = require('./check')
const {compare,checkHoles} = require('./delta')

const valid = {ref:'J1',pins:['1','2'],pads:['1','2','2'],height:1,limit:2,
  posts:[[5,5]],holes:[[5,5]],edges:[4,6],center:5,width:3,margin:.3}
test('同编号多焊盘合法，缺焊盘按引脚去重并保留位号',()=>{
  assert.deepEqual(evaluate(valid),[])
  assert.deepEqual(evaluate({...valid,pins:['1','2','2'],pads:['1']}),[
    {code:'PAD_MISSING',ref:'J1',level:'fail',actual:['1'],expected:'2',message:'无焊盘 2'}
  ])
})
test('空白、错类型、负尺寸、空几何不能通过',()=>{
  for (const [patch,code] of [
    [{ref:' '},'REF_UNKNOWN'], [{pins:[null]},'PINS_UNKNOWN'], [{pins:[]},'PINS_UNKNOWN'],
    [{pads:[]},'PADS_UNKNOWN'], [{pads:['']},'PADS_UNKNOWN'], [{height:-1},'HEIGHT_UNKNOWN'],
    [{height:null},'HEIGHT_UNKNOWN'], [{limit:Infinity},'HEIGHT_UNKNOWN'],
    [{posts:[[null,5]],holes:[[0,5]]},'MOUNT_UNKNOWN'], [{tol:'50'},'MOUNT_UNKNOWN'],
    [{tol:-1},'MOUNT_UNKNOWN'], [{posts:[],holes:[]},'MOUNT_UNKNOWN'],
    [{holes:[[5,5,-1]]},'MOUNT_UNKNOWN'], [{radiusTol:-1},'MOUNT_UNKNOWN'],
    [{edges:[5]},'WINDOW_UNKNOWN'], [{edges:[5,5]},'WINDOW_UNKNOWN'],
    [{width:0},'WINDOW_UNKNOWN'], [{margin:-1},'WINDOW_UNKNOWN']
  ]) {
    const [finding] = evaluate({...valid,...patch})
    assert.equal(finding.code,code)
    assert.equal(finding.level,'unknown')
    assert.deepEqual(JSON.parse(JSON.stringify(finding)),finding)
  }
})
test('极限值与真正的越界分开处理',()=>{
  assert.deepEqual(evaluate({...valid,holes:[[5.2,5]],margin:.5}),[])
  const [issue] = evaluate({...valid,holes:[[5.20001,5]]})
  assert.equal(issue.code,'POST_MISMATCH')
  assert.equal(issue.actual.distance,.20001)
  assert.equal(issue.expected.tol,.2)
  assert.equal(clearance([0,4],2,5,.500000001).pass,false)
  assert.throws(()=>project([0,0,null],[0,0],[0,0],0))
})
test('重叠公差区采用完整匹配，半径不足即使同轴也拒绝',()=>{
  const posts = [[0,0,1.6],[.25,0,1.6]], holes = [[.1,0,1.6],[-.15,0,1.6]]
  assert.deepEqual(matchAxes(posts,holes),{unpaired:[],extra:[]})
  assert(checkHoles(holes,posts,.2))
  const [issue] = evaluate({...valid,posts:[[0,0,1.6]],holes:[[0,0,1.54]]})
  assert.equal(issue.actual.radiusDelta,-.06)
  assert.equal(issue.expected.radiusTol,.05)
  assert.throws(()=>checkHoles([],[]))
  assert.throws(()=>checkHoles([[0,0,-1]],[[0,0,-1]]))
})
test('旧工程的两个自绘封装不能相互借用焊盘',()=>{
  const fp = (uuid,n) => [['DOCTYPE','FOOTPRINT'],['HEAD',{uuid}],['PAD','p1',0,'',12,n]]
  const rows = [...fp('A','1'),...fp('B','2'),['DOCTYPE','PCB'],['PAD','p1',0,'',12,'3']]
  assert.deepEqual(splitBoard(rows).embedded.get('A').filter(r=>r[0]==='PAD').map(r=>r[5]),['1'])
  assert.throws(()=>splitBoard([...fp('A','3'),...rows]),/重复/)
  assert.throws(()=>splitBoard([...rows,['DOCTYPE','PCB']]),/重复/)
})

const rec = (type,id,value) => JSON.stringify({type,id})+'||'+JSON.stringify(value)+'|'
const fp = rec('DOCHEAD','fp',{docType:'FOOTPRINT',uuid:'probe'})
const hole = rec('PAD','p',{hole:{width:30}})
const board = rec('DOCHEAD','pcb',{docType:'PCB'})
const comp = rec('COMPONENT','c',{x:30,y:0,angle:0,layerId:1})
const ref = rec('ATTR','a',{parentId:'c',key:'Designator',value:'J1'})
const pad = (key,net) => rec('PAD_NET',JSON.stringify(['PAD_NET','c','1',key]),{padNet:net})
const stack = rec('LAYER_PHYS','l',{thickness:4})
const fill = rec('FILL','f',{layerId:12,path:[['CIRCLE',10,10,5]]})
const base = [fp,hole,board,comp,ref,pad('p','GND'),stack,fill].join('\n')
const line = (id,x,end,patch={})=>rec('LINE',id,{netName:'FAN_FG',startX:x,startY:1,endX:end,endY:1,layerId:1,width:5,locked:false,...patch})
test('改版对比默认锁定封装孔、叠层、孔形与全部走线',()=>{
  assert.equal(compare(base,base).protectedRecords,7)
  for (const bad of [
    base.replace(hole,''),base.replace('width":30','width":120'),base.replace(stack,''),
    base.replace('thickness":4','thickness":8'),base.replace(fill,''),base.replace('10,10,5','10,10,4'),
    base+'\n'+pad('q','ALT'),base+'\n'+pad('p','ALT'),base+'\n'+comp,
    base+'\n'+board,base+'\n'+line('l1',0,1),base+'\n'+'corrupt'
  ]) assert.throws(()=>compare(base,bad))
})
test('显式放行单网分段时仍保护端点、线宽、层和闭环',()=>{
  const options = {allowLines:['FAN_FG']}
  const src=base+'\n'+line('s',0,10)
  const dst=base+'\n'+line('x',0,4)+'\n'+line('y',4,10)
  assert.deepEqual(compare(src,dst,options).segments,[1,2])
  assert.throws(()=>compare(src,base,options))
  for (const patch of [{width:4},{layerId:2},{endY:-1},{netName:'N'},{locked:true}])
    assert.throws(()=>compare(src,base+'\n'+line('s',0,10,patch),options))
  assert.throws(()=>compare(src,dst+'\n'+line('z',10,0),options))
})
