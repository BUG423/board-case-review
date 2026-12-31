'use strict'
const test=require('node:test')
const assert=require('node:assert/strict')
const {spawnSync}=require('node:child_process')
const fs=require('node:fs')
const path=require('node:path')
const os=require('node:os')
const {extract,compare,analyze,run}=require('./symbols')
const native=require('./native/read')

// Deliberately small synthetic records. Neither fixture is a production file.
const row=(type,id,v={})=>[{type,id},v]
const head=(docType,uuid)=>row('DOCHEAD',uuid,{docType,uuid})
const attr=(parentId,key,value,partId)=>row('ATTR',parentId+'_'+key,{parentId,key,value,partId})
const encode=rows=>rows.map(([h,v])=>JSON.stringify(h)+'||'+JSON.stringify(v)+'|').join('\r\n')
const find=(rows,id)=>rows.find(([h])=>h.id===id)[1]
const instance=(id,partId,ref='Z93',uid='kit')=>[
  row('COMPONENT',id,{partId,attrs:{}}),attr(id,'Symbol','glyph'),attr(id,'Designator',ref),
  attr(id,'Device','kit-device'),attr(id,'Unique ID',uid)
]
function schematic(units=[['03','P6']]) {
  const r=[head('SYMBOL','glyph'),row('META','about',{docType:2})]
  const placements=[]
  for(const [i,pins] of units.entries()) {
    const part='unit'+i
    r.push(row('PART',part))
    for(const [j,num] of pins.entries()) {
      const p='pin'+i+'_'+j
      r.push(attr(p,'Pin Number',num,part),row('PIN',p,{partId:part,display:j!==0}),
        attr(p,'Pin Name','TEST '+j,part))
    }
    placements.push(...instance('inst'+i,part))
  }
  return [...r,head('DEVICE','kit-device'),row('META','default',{attributes:{Symbol:'glyph'}}),
    head('SCH_PAGE','work'),...placements]
}
function board(nums=['P6','03']) {
  const origin=row('CANVAS','datum',{originX:0,originY:0})
  const r=[head('FOOTPRINT','landing'),origin], links=[]
  for(const [i,num] of nums.entries()) {
    const id='pad'+i
    r.push(row('PAD',id,{num,layerId:1,defaultPad:{padType:'ELLIPSE',width:20,height:20},
      hole:null,specialPad:[],padOffsetX:0,padOffsetY:0,padAngle:0,centerX:i*55,centerY:0}))
    links.push(row('PAD_NET',JSON.stringify(['PAD_NET','station',num,id]),{padNet:'DEMO'}))
  }
  return [...r,head('PCB','panel'),origin,row('NET','DEMO'),
    row('POLY','edge',{layerId:11,width:1,polyType:'BOARD_OUTLINE',path:['R',0,0,800,650,0,0]}),
    row('COMPONENT','station',{layerId:1,x:340,y:-280,angle:0,attrs:{'Unique ID':'kit'}}),
    attr('station','Footprint','landing'),attr('station','Designator','Z93'),
    attr('station','Device','kit-device'),...links]
}
const scan=(s=schematic(),b=board())=>analyze(encode(s),encode(b))
const first=(s,b)=>scan(s,b).rows[0]
function blocked(s,code) {
  const r=first(s)
  assert.ok(r.issues.includes(code),JSON.stringify(r.issues))
  assert.equal(r.status,'REVIEW')
  assert.equal(r.pins,null)
  assert.equal(r.missingPads,null)
  assert.equal(r.extraPads,null)
}
test('跨文档独立提取隐藏脚、字母号和前导零，记录顺序与编号顺序无关',()=>{
  const report=analyze(Buffer.from('\uFEFF'+encode(schematic()).slice(0,-1)),Buffer.from(encode(board())))
  assert.equal(report.status,'MATCH')
  assert.deepEqual(report.rows[0].pins,['03','P6'])
  assert.deepEqual(report.rows[0].pads,['P6','03'])
  assert.deepEqual(report.rows[0].missingPads,[])
  assert.deepEqual(report.rows[0].extraPads,[])
  for(const id of ['kit-device','glyph','inst0','work']) assert.ok(!JSON.stringify(report).includes(id))
})
test('真实差集保留两侧方向和大小写，实体缺位不能靠网络补足',()=>{
  const r=first(undefined,board(['p6','3']))
  assert.deepEqual(r.missingPads,['03','P6'])
  assert.deepEqual(r.extraPads,['p6','3'])
  assert.deepEqual(r.issues,['PAD_MISSING','PAD_ROLE_UNKNOWN'])
  const b=board().filter(([h])=>h.id!=='pad0')
  assert.deepEqual(first(undefined,b).missingPads,['P6'])
  assert.ok(scan(undefined,b).issues.includes('PCB_READER_WARNING'))
})
test('空白、缺省、非字符串、集合式编号都不可从 PCB 补齐',()=>{
  for(const n of ['','  ','03 ',null,3,'03,P6','?','-',undefined])
    blocked(schematic([[n,'P6']]),'PIN_NUMBER_UNKNOWN')
  blocked(schematic().filter(([h])=>h.id!=='pin0_0_Pin Number'),'PIN_NUMBER_UNKNOWN')
  blocked(schematic([[]]),'NO_NUMBERED_PINS')
  assert.equal(first(undefined,board(['','03'])).missingPads,null)
  assert.ok(first(undefined,board([])).issues.includes('PAD_NUMBER_UNKNOWN'))
})
test('断开的父子关系、矛盾归属和重复属性阻断联合比较',()=>{
  for(const [id,k] of [['pin0_0_Pin Number','parentId'],['pin0_0_Pin Number','partId'],['pin0_0','partId']]) {
    const s=schematic()
    find(s,id)[k]='absent'
    blocked(s,'PIN_OWNER_UNKNOWN')
  }
  const s=schematic()
  s.splice(2,0,row('ATTR','dup',{...find(s,'pin0_0_Pin Number')}))
  blocked(s,'PIN_NUMBER_CONFLICT')
  for(const [id,code] of [['inst0_Symbol','SYMBOL_UNKNOWN'],['inst0','PART_UNKNOWN']]) {
    const s=schematic()
    find(s,id)[id==='inst0'?'partId':'value']='absent'
    blocked(s,code)
  }
})
test('完整多单元按位号合并且保留分组，仍需人工复核',()=>{
  const s=schematic([['03'],['P6','Y2']]), r=first(s)
  assert.equal(r.status,'REVIEW')
  assert.deepEqual(r.units,[['03'],['P6','Y2']])
  assert.deepEqual(r.pins,['03','P6','Y2'])
  assert.deepEqual(r.issues,['MULTI_UNIT','PAD_MISSING'])
  assert.deepEqual(r.missingPads,['Y2'])
})
test('同位号遗漏单元、单元重复和身份冲突均不合并',()=>{
  const s=schematic([['03'],['P6']])
  blocked(s.slice(0,-5),'UNIT_COVERAGE_UNKNOWN')
  for(const key of ['Unique ID','Device']) {
    const t=schematic([['03'],['P6']])
    find(t,'inst1_'+key).value='not-same'
    blocked(t,'IDENTITY_CONFLICT')
  }
  find(s,'inst1').partId='unit0'
  blocked(s,'UNIT_COVERAGE_UNKNOWN')
  blocked([...schematic(),...instance('again','unit0')],'UNIT_COVERAGE_UNKNOWN')
})
test('普通符号共用分开核对，实例复用、通道映射和交换覆盖待核对',()=>{
  const s=[...schematic(),...instance('another','unit0','Z94','second')]
  assert.deepEqual(scan(s).rows.map(r=>r.status),['MATCH','REVIEW'])
  assert.ok(scan(s).rows[1].issues.includes('SCHEMATIC_ONLY'))
  for(const k of ['Reuse Block','Channel ID']) blocked([...schematic(),attr('inst0',k,'use')],'REUSED_BLOCK')
  blocked([...schematic(),attr('inst0','Convert to PCB','no')],'PCB_CONVERSION_UNKNOWN')
  blocked([...schematic(),attr('inst0-pin0_0','Pin Number','12')],'PAGE_PIN_OVERRIDE')
  blocked([...schematic(),row('PIN_SWAP','x')],'PAGE_PIN_OVERRIDE')
  const t=schematic()
  find(t,'inst0').attrs={pinMap:{P6:'03'}}
  blocked(t,'INSTANCE_OVERRIDE')
  find(s,'another_Unique ID').value='kit'
  blocked(s,'IDENTITY_CONFLICT')
})
test('同号复用保留重数，不用唯一集合掩盖一脚多盘',()=>{
  const r=first(schematic([['03','P6','03']]),board(['03','P6','P6']))
  assert.deepEqual(r.repeatedPins,['03'])
  assert.deepEqual(r.repeatedPads,['P6'])
  assert.equal(r.pins.length,3)
  assert.equal(r.pads.length,3)
  assert.deepEqual(r.issues,['REPEATED_PIN','REPEATED_PAD'])
})
test('机械和散热接点提示互不混淆，无网络不直接认定为固定盘',()=>{
  const s=schematic()
  find(s,'pin0_0_Pin Name').value='Mounting Hole'
  find(s,'pin0_1_Pin Name').value='TAB'
  const b=board(['03','P6','MP1'])
  for(const [h,v] of b) if(h.type==='PAD_NET') v.padNet=''
  const r=first(s,b)
  assert.deepEqual(r.mechanicalPins,['03'])
  assert.deepEqual(r.contactPins,['P6'])
  assert.deepEqual(r.mechanicalPads,['MP1'])
  assert.deepEqual(r.extraPads,['MP1'])
  assert.ok(r.issues.includes('ALL_PADS_UNASSIGNED'))
})
test('位号仅有一侧、空白及未知对象，不把 PCB 当作脚号来源',()=>{
  const s=schematic()
  find(s,'inst0_Designator').value='Z95'
  let r=scan(s)
  assert.deepEqual(r.rows.map(x=>x.issues),[['SCHEMATIC_ONLY'],['PCB_ONLY']])
  assert.equal(r.rows[1].pins,null)
  for(const v of [' ','Z?',null]) {
    find(s,'inst0_Designator').value=v
    r=scan(s)
    assert.equal(r.counts.unknown,1)
    assert.equal(r.rows[0].pins,null)
    assert.ok(r.issues.includes('REFERENCE_UNKNOWN'))
  }
})
test('只过滤已知无位号辅助图元，失去位号的实际器件继续报告',()=>{
  for(const docType of [18,19,20,2]) {
    const s=[head('SYMBOL','aux'),row('META','info',{docType}),...schematic(),
      row('COMPONENT','mark'),attr('mark','Symbol','aux')]
    const r=scan(s)
    assert.equal(r.counts.ignored,docType===2 ? 0 : 1)
    assert.equal(r.status,docType===2 ? 'REVIEW' : 'MATCH')
  }
})
test('器件引用冲突时停止差集，缺失时降为仅位号，默认符号不同保留页面证据',()=>{
  const b=board()
  find(b,'station_Device').value='elsewhere'
  assert.equal(first(undefined,b).missingPads,null)
  assert.ok(first(undefined,b).issues.includes('DEVICE_CONFLICT'))
  const r=compare(extract(encode(schematic())),native.parse(encode(board())))
  assert.deepEqual(r.rows[0].issues,['REF_ONLY'])
  const s=schematic()
  find(s,'default').attributes.Symbol='alternate'
  assert.deepEqual(first(s).issues,['DEVICE_SYMBOL_DIFFERS'])
  assert.deepEqual(first(s).pins,['03','P6'])
})
test('相同位号与器件仍核对跨板实例，复用块和重复身份声明不能冒充一致',()=>{
  const b=board()
  find(b,'station').attrs['Unique ID']='swapped'
  assert.equal(first(undefined,b).identity,'IDENTITY_CONFLICT')
  assert.equal(first(undefined,b).missingPads,null)
  find(b,'station').attrs={}
  assert.deepEqual(first(undefined,b).issues,['DEVICE_ONLY'])
  find(b,'station').attrs={'Unique ID':'kit','Reuse Block':'array'}
  assert.equal(first(undefined,b).extraPads,null)
  const a=[...board(),attr('station','Unique ID','third')]
  assert.equal(first(undefined,a).extraPads,null)
})
test('畸形 JSON、重复键、重复图元、多页和无效 UTF-8 均拒绝',()=>{
  const s=schematic()
  for(const t of ['',encode(s).replace('"type"', '"ty\\u0070e":"BAD","type"'),
     encode([...s,head('SCH_PAGE','additional')]),encode([...s,head('DEVICE','glyph')]),
     encode([...s,row('COMPONENT','inst0')]),encode([row('COMPONENT','x')]),
     Buffer.concat([Buffer.from(encode(s)),Buffer.from([0xff])])]) assert.throws(()=>extract(t))
})
test('命令行三个退出码与文件 API 一致，临时文件只用合成输入',t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'symbol-fixture-'))
  const s=path.join(dir,'work.esch2'), b=path.join(dir,'panel.epcb2')
  t.after(()=>{for(const f of [s,b]) fs.rmSync(f,{force:true});fs.rmdirSync(dir)})
  fs.writeFileSync(b,encode(board()))
  for(const [input,status] of [[encode(schematic()),0],[encode(schematic([['P6']])),2],['bad row',1]]) {
    fs.writeFileSync(s,input)
    const cmd=spawnSync(process.execPath,[path.join(__dirname,'symbols.js'),s,b],{encoding:'utf8'})
    assert.equal(cmd.status,status,cmd.stderr)
    if(status!==1) assert.deepEqual(JSON.parse(cmd.stdout),run(s,b))
    else assert.equal(cmd.stdout,'')
  }
})
