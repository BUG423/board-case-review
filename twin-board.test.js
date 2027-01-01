'use strict'
const test=require('node:test'),assert=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path'),{createHash}=require('node:crypto')
const {read}=require('./native/read')
const {checkPaths,verify,gap}=require('./native/Twin/verify')
const design=require('./native/Twin/build')
const plot=require('./native/Twin/plot')
const evidence=require('./native/Twin/evidence.json')
const file=name=>path.join(__dirname,'native','Twin',name)
const digest=name=>createHash('sha256').update(fs.readFileSync(file(name))).digest('hex')
const mm=v=>Number((v*.0254).toFixed(8))
const board=read(file('pcb/Twin.epcb2'))
const frame=()=>structuredClone(evidence.runs[0])

test('Twin 原生索引和 PCB 可从零逐字节重建，板与实跑记录绑定',()=>{
 const {project,source}=design()
 assert.equal(fs.readFileSync(file('Twin.eprj3'),'utf8'),project)
 assert.equal(fs.readFileSync(file('pcb/Twin.epcb2'),'utf8'),source)
 assert.equal(digest('Twin.eprj3'),evidence.projectSha256)
 assert.equal(digest('pcb/Twin.epcb2'),evidence.pcbSha256)
 const idx=JSON.parse(project)
 const boardId=JSON.parse(idx.config.split('\n')[0].split('||')[1].slice(0,-1)).uuid
 const meta=source.split('\n').find(s=>s.startsWith('{"type":"META"')&&s.includes('"title":"Twin"'))
 assert.equal(JSON.parse(meta.split('||')[1].slice(0,-1)).board,boardId)
})
test('Twin 板框、孔径、接口朝向及 10.16 mm 中心距对应外壳坐标',()=>{
 assert.deepEqual(board.warnings,[])
 assert.deepEqual(board.displayOrigin,[0,0])
 assert.deepEqual(board.rect,[0,0,50.8,30.48])
 assert.deepEqual(board.holes,[[3.81,3.81,1.524],[46.99,3.81,1.524],[3.81,26.67,1.524],[46.99,26.67,1.524]])
 assert.deepEqual(board.parts.map(p=>[p.ref,p.x,p.y,p.angle,p.layer]),[
  ['J1',20.32,25.4,0,1],['J2',30.48,25.4,0,1],['R1',25.4,9.144,0,1],['R2',25.4,17.526,0,1]])
 assert.equal(Number((board.parts[1].x-board.parts[0].x).toFixed(2)),10.16)
})
test('Twin 解析得到的每个实体接点与两次编辑器独立读回一致',()=>{
 assert.equal(evidence.runs.length,2)
 assert.notEqual(evidence.runs[0].drc.checkedAt,evidence.runs[1].drc.checkedAt)
 assert.equal(evidence.validation.error+evidence.validation.warning,0)
 const projected=board.padCenters.map(p=>[p.num,board.parts.find(c=>c.ref===p.ref).nets[p.num],p.x,p.y]).sort()
 assert.equal(projected.length,9)
 const tracks=design().source.trim().split('\n').filter(s=>s.startsWith('{"type":"LINE"')).map(s=>JSON.parse(s.split('||')[1].slice(0,-1))).filter(p=>p.layerId===1)
  .map(p=>[p.netName,p.startX,p.startY,p.endX,p.endY,p.width]).sort()
 for(const run of evidence.runs){
  assert.deepEqual(run.pads.map(([pin,net,x,y])=>[pin,net,mm(x),mm(-y)]).sort(),projected)
  assert.deepEqual(run.tracks,tracks)
  const distances=verify(run)
  assert.equal(mm(distances.spacing),.762)
  assert.equal(mm(distances.toEdge),4.191)
  assert(distances.toHole>381)
 }
})
test('Twin 即使端点标识仍在，断线、浮岛和错误编号也须拒绝',()=>{
 const open=frame()
 open.tracks.splice(open.tracks.findIndex(x=>x[0]==='TAP'),1)
 assert.throws(()=>checkPaths(open),/open end|missing terminal/)
 const island=frame()
 island.tracks.push(['GND',250,-300,250,-380,12])
 assert.throws(()=>checkPaths(island),/disconnected island/)
 const swapped=frame()
 swapped.pads[1][0]='8'
 assert.throws(()=>verify(swapped))
})
test('Twin 同网直角、数值非正交斜线与异网穿越有独立反例',()=>{
 const corner=frame()
 const i=corner.tracks.findIndex(r=>r[0]==='TAP'&&r[1]===1000&&r[2]===-590)
 corner.tracks.splice(i,1,['TAP',1000,-590,1200,-590,12],['TAP',1200,-590,1200,-790,12])
 assert.throws(()=>checkPaths(corner),/right angle/)
 const skew=frame()
 skew.tracks[i][1]++
 assert.throws(()=>checkPaths(skew),/Non-octilinear/)
 const a={a:[0,0],b:[10,10],r:1}
 assert.equal(gap(a,{a:[0,10],b:[10,0],r:1}),-2)
 assert.equal(gap(a,{a:[10,10],b:[10,10],r:2}),-3)
 assert.equal(gap({a:[0,0],b:[0,30],r:6},{a:[20,5],b:[20,80],r:6}),8)
})
test('Twin 图示由已验证坐标重绘，铜线或 DRC 证据异常时拒绝出图',()=>{
 assert.equal(fs.readFileSync(file('board.svg'),'utf8').replace(/\r\n/g,'\n'),plot())
 for(const patch of [{state:'failed'},{totalCount:1},{failedItems:1}]){
  const sample=frame()
  Object.assign(sample.drc,patch)
  assert.throws(()=>plot(sample))
 }
 const sample=frame()
 sample.tracks[0][5]=1
 assert.throws(()=>plot(sample))
})
