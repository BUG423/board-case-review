'use strict'
const fs = require('node:fs')
const check = (ok, reason) => { if(!ok) throw new Error(reason) }
const label = s => typeof s === 'string' && s.trim().length > 0 && s.trim() === s
const valid = x => Number.isFinite(x) && Math.abs(x) <= 1e12
const mm = mil => Number((mil * 0.0254).toFixed(8))
const xy = (x,y) => [mm(x),mm(-y)]
const hasHole = v => v.layerId === 12 && v.fillStyle === 'SOLID'
const ring = v => v.path?.length === 1 && v.path[0]?.[0] === 'CIRCLE'

function records(text) {
  const docs = new Map()
  let doc
  let lineNo = 0
  for (const raw of text.replace(/^\uFEFF/,'').split(/\r?\n/)) {
    lineNo++
    const line = raw.trim()
    if (!line) continue
    const separator = line.indexOf('||')
    let header, value
    try {
      if(separator < 2) throw Error()
      header = JSON.parse(line.slice(0,separator))
      value = JSON.parse(line.slice(separator+2).replace(/\|$/,''))
    } catch {
      throw Error('第 '+lineNo+' 行记录格式不支持')
    }
    check(label(header?.type) && value && typeof value === 'object' && !Array.isArray(value),
      '第 '+lineNo+' 行缺少记录类型或载荷')
    const {type,id} = header
    if (type === 'DOCHEAD') {
      check(label(value.uuid) && label(value.docType) && !docs.has(value.uuid), '文档标识缺失或重复')
      doc = {kind:value.docType,items:[]}
      docs.set(value.uuid,doc)
    } else {
      check(doc,'缺少 DOCHEAD')
      if (doc.kind === 'PCB' || doc.kind === 'FOOTPRINT') doc.items.push({type,id,v:value})
    }
  }
  return docs
}
function datum(doc) {
  const canvases = doc.items.filter(x=>x.type === 'CANVAS')
  if (canvases.length !== 1) return null
  const {originX,originY}=canvases[0].v
  return [originX,originY].every(valid) ? [originX,originY] : null
}
function parse(text) {
  const docs = records(text)
  const boards = [...docs.values()].filter(d=>d.kind === 'PCB')
  check(boards.length===1,'必须恰有一个 PCB 文档')
  const board = boards[0]
  const warnings = [], holes = [], footprintHoles = [], padCenters = [], outlines = []
  const components = new Map(), attrs = new Map(), links = new Map(), refs = new Set()
  const origin = datum(board)
  if(!origin) warnings.push('画布原点缺失或重复，无法换算标尺读数')
  const usedIds = new Set()
  for(const {type,id,v} of board.items) {
    if(['COMPONENT','FILL','POLY','ATTR','PAD_NET'].includes(type)){
      check(label(id) && !usedIds.has(id),'图元标识缺失或重复')
      usedIds.add(id)
    }
    if(type === 'COMPONENT') {
      check([v.x,v.y,v.angle].every(valid) && [1,2].includes(v.layerId),'器件坐标、角度或层无效')
      components.set(id,v)
    }
    if(type === 'ATTR' && ['Designator','Footprint'].includes(v.key)) {
      if(!attrs.has(v.parentId)) attrs.set(v.parentId,new Map())
      const fields = attrs.get(v.parentId)
      check(!fields.has(v.key) && label(v.value),'位号或封装属性重复或为空')
      fields.set(v.key,v.value)
    }
    if(type === 'PAD_NET') {
      let fields
      try {fields = JSON.parse(id)} catch {throw Error('PAD_NET 标识错误')}
      check(Array.isArray(fields) && fields.length===4 && fields[0]==='PAD_NET' &&
        fields.every(x=>typeof x==='string') && label(fields[1]) && typeof v.padNet==='string',
        'PAD_NET 格式不支持')
      const [,parent,num,local] = fields
      if(!links.has(parent)) links.set(parent,[])
      links.get(parent).push({num,local,net:v.padNet})
    }
    if(type === 'POLY' && v.polyType === 'BOARD_OUTLINE') outlines.push(v.path)
    if(type === 'FILL' && v.layerId===12) {
      if(!hasHole(v) || !ring(v)) {warnings.push('板内非标准圆孔或槽未计入 holes');continue}
      const [,x,y,r] = v.path[0]
      check(v.path[0].length===4 && [x,y,r].every(valid) && r>0,'安装孔参数无效')
      holes.push([...xy(x,y),mm(r)])
    }
    if(type === 'PAD') warnings.push('游离焊盘未归属到器件')
  }
  for(const parent of [...attrs.keys(),...links.keys()]) {
    check(components.has(parent),'位号、封装或网络指向未知器件')
  }
  const parts = []
  for(const [id,c] of components) {
    const fields = attrs.get(id)
    const ref = fields?.get('Designator')
    check(label(ref) && !refs.has(ref),'器件位号缺失或重复')
    refs.add(ref)
    const footprint = docs.get(fields.get('Footprint'))
    check(footprint?.kind === 'FOOTPRINT',ref+' 缺少实际封装文档')
    const localPads = new Map()
    const base = datum(footprint)
    function project(u,v) {
      const dx = u-base[0], dy = (v-base[1])*(c.layerId===2 ? -1 : 1)
      const t = c.angle*Math.PI/180
      return xy(c.x + dx*Math.cos(t) - dy*Math.sin(t), c.y + dx*Math.sin(t) + dy*Math.cos(t))
    }
    if(!base) warnings.push(ref+' 封装原点缺失或重复，局部坐标未投影')
    for (const item of footprint.items) {
      if (item.type === 'PAD') {
        check(label(item.id) && !localPads.has(item.id) && typeof item.v.num==='string',
          ref+' 局部焊盘标识重复、缺失或无编号字段')
        if(!label(item.v.num)) warnings.push(ref+' 存在未编号焊盘')
        const {centerX,centerY,num} = item.v
        check([centerX,centerY].every(valid),ref+' 焊盘中心无效')
        if(base) {
          const [x,y] = project(centerX,centerY)
          padCenters.push({ref,num,x,y})
        }
        localPads.set(item.id,item.v.num)
      }
      if (item.type === 'FILL' && item.v.layerId===12) {
        if(!hasHole(item.v) || !ring(item.v) || !base) {
          warnings.push(ref+' 非标准封装孔或原点未知，未投影')
          continue
        }
        const [,u,v,r] = item.v.path[0]
        check(item.v.path[0].length===4 && [u,v,r].every(valid) && r>0,'封装孔参数无效')
        footprintHoles.push({ref,hole:[...project(u,v),mm(r)]})
      }
    }
    const mapped = new Set(), nets = new Map()
    const pads = [...localPads.values()]
    if(!pads.length) warnings.push(ref+' 封装内无 PAD')
    for(const {num,local,net} of links.get(id) || []) {
      if(local && localPads.get(local)!==num || !local && !pads.includes(num)) {
        warnings.push(ref+' PAD_NET '+num+' 找不到同编号实体焊盘')
        continue
      }
      if(local) mapped.add(local)
      else {
        const matches = [...localPads.keys()].filter(k=>localPads.get(k)===num)
        if(matches.length===1) mapped.add(matches[0])
        else warnings.push(ref+' 同编号焊盘缺少局部 ID')
      }
      check(!nets.has(num) || nets.get(num)===net,ref+' 同编号焊盘网络冲突')
      nets.set(num,net)
    }
    for(const [local,num] of localPads) {
      if(!mapped.has(local)) warnings.push(ref+' 焊盘 '+num+' 未找到对应 PAD_NET')
    }
    const [x,y] = xy(c.x,c.y)
    parts.push({ref,x,y,layer:c.layerId,angle:c.angle,pads,nets:Object.fromEntries(nets)})
  }
  if(!parts.length) warnings.push('板上无器件')
  const p = outlines.length===1 && outlines[0]
  let rect = null
  if(p && p[0]==='R' && p[5]===0 && p.slice(1,5).every(valid) && p[3]>0 && p[4]>0) {
    rect = [...xy(p[1],p[2]),mm(p[3]),mm(p[4])]
  } else warnings.push('非单一未旋转矩形板框，未提取外接矩形')
  return {parts,holes,warnings,displayOrigin:origin ? xy(...origin) : null,rect,footprintHoles,padCenters}
}
function read(file) {return parse(fs.readFileSync(file,'utf8'))}
module.exports = Object.assign(read,{read,parse})
if(require.main===module) {
  try {
    check(process.argv.length===3,'用法 node native/read.js 输入.epcb2')
    console.log(JSON.stringify(read(process.argv[2]),null,2))
  } catch(error) {
    console.error(error.message)
    process.exitCode=1
  }
}
