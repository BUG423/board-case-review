'use strict'
const fs = require('node:fs')
const strict = require('../strict')
const check = (ok, reason) => { if(!ok) throw new Error(reason) }
const label = s => typeof s === 'string' && s.trim().length > 0 && s.trim() === s
const valid = x => Number.isFinite(x) && Math.abs(x) <= 1e12
const mm = mil => Number((mil * 0.0254).toFixed(8))
const xy = (x,y) => [mm(x),mm(-y)]
const hasHole = v => v.layerId === 12 && v.fillStyle === 'SOLID'
const ring = v => v.path?.length === 1 && v.path[0]?.[0] === 'CIRCLE'
const positive = x => valid(x) && x>0
const width = v => valid(v.width) && v.width>=0

// Returns an inscribed disk radius in mm. For non-circular shapes, intersection
// of those disks proves overlap, but disjoint disks do not prove clearance.
function inspectPad(v,ref,warn) {
  const {num,layerId,defaultPad:pad,hole} = v
  const prefix = ref+' 焊盘 '+num
  check([1,2,12].includes(layerId),prefix+' 层无效')
  check(pad && typeof pad==='object',prefix+' 缺少默认焊盘')
  check(hole===null || (hole && valid(hole.width) && valid(hole.height) &&
    hole.height>=0 && (hole.holeType==='ROUND' ? hole.width===hole.height :
      hole.holeType==='SLOT' && hole.width>=hole.height && hole.height>0)),prefix+' 孔径参数无效')
  if(layerId===12 && v.plated===true && !hole?.width)warn(prefix+' 多层镀通标记无有效钻孔，需核实定义')
  check([v.padOffsetX,v.padOffsetY,v.padAngle].every(valid),prefix+' 偏移或角度无效')
  if(pad.padType==='POLYGON') {
    check(Array.isArray(pad.path) && pad.path.length>=6,prefix+' 多边形路径无效')
    warn('存在多边形焊盘，仅核对中心和编号')
    return 0
  }
  check(['ELLIPSE','RECT','OVAL'].includes(pad.padType) &&
    positive(pad.width) && positive(pad.height),prefix+' 焊盘尺寸无效')
  const min = Math.min(pad.width,pad.height), max = Math.max(pad.width,pad.height)
  if(pad.padType==='RECT') check(valid(pad.radius) && pad.radius>=0 && pad.radius<=min/2,
    prefix+' 焊盘圆角无效')
  if(hole && (hole.height>min || hole.width>max)) warn(prefix+' 钻孔超出默认焊盘，应复核钻孔和环宽')
  if(v.padOffsetX || v.padOffsetY || !Array.isArray(v.specialPad) || v.specialPad.length) {
    warn('存在偏移或特殊焊盘，仅核对中心和编号')
    return 0
  }
  if(pad.padType!=='ELLIPSE' || min!==max) warn('存在非圆焊盘，交叠仅以其内切圆初筛')
  return mm(min/2)
}
function coverage(outlines,parts,holes,pads,warn) {
  const frame = outlines.length===1 && outlines[0], p = frame?.path
  let rect = null
  if(frame && frame.layerId===11 && width(frame) && Array.isArray(p) &&
      p.length===7 && p[0]==='R' && p[5]===0 && p.slice(1).every(valid) &&
      p[3]>0 && p[4]>0 && p[6]>=0 && p[6]<=Math.min(p[3],p[4])/2) {
    rect = [...xy(p[1],p[2]),mm(p[3]),mm(p[4])]
  } else warn('无有效单一未旋转矩形板框，未提取外接矩形')
  const disks = holes.map(([x,y,r],i)=>({x,y,r,layer:12,name:'板孔 '+(i+1)})).concat(pads)
  if(rect) {
    const [left,top,w,h] = rect, corner = mm(p[6])
    // Signed distance to a rounded rectangle. Pin origins need not be copper.
    const outside = (x,y,r) => {
      const a = Math.abs(x-left-w/2)-w/2+corner
      const b = Math.abs(y-top-h/2)-h/2+corner
      return Math.hypot(Math.max(0,a),Math.max(0,b)) + Math.min(0,Math.max(a,b)) - corner + r > 1e-7
    }
    for(const {ref,x,y} of parts) if(outside(x,y,0)) warn(ref+' 放置原点在板框外')
    for(const {x,y,r,name} of disks) if(outside(x,y,r)) warn(name+' 超出板框')
  }
  disks.sort((a,b)=>(a.x-a.r)-(b.x-b.r))
  let comparisons = 0
  for(let i=0;i<disks.length;i++) {
    const a = disks[i]
    for(let j=i+1;j<disks.length;j++) {
      const b = disks[j]
      if(b.x-b.r > a.x+a.r+1e-7) break
      if(++comparisons>2000000) {
        warn('密集图元超出交叠初筛范围')
        return rect
      }
      if(a.layer!==12 && b.layer!==12 && a.layer!==b.layer) continue
      const d = Math.hypot(a.x-b.x,a.y-b.y)
      if(d<1e-7 || d+1e-7<a.r+b.r) warn(a.name+' 与 '+b.name+' 交叠，需复核')
    }
  }
  return rect
}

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
      header = strict(line.slice(0,separator))
      value = strict(line.slice(separator+2).replace(/\|$/,''))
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
  if(text instanceof Uint8Array) text = new TextDecoder('utf-8',{fatal:true}).decode(text)
  const docs = records(text)
  const boards = [...docs.values()].filter(d=>d.kind === 'PCB')
  check(boards.length===1,'必须恰有一个 PCB 文档')
  const board = boards[0]
  const warnings = [], holes = [], footprintHoles = [], padCenters = [], outlines = []
  const padDisks = [], netNames = new Set(), mappings = new Set(), notices = new Set()
  const warn = message => notices.add(message)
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
    if(type==='NET') {
      let name = id
      if(typeof id==='string' && id.trimStart().startsWith('[')) {
        const key = strict(id)
        check(Array.isArray(key) && key.length===2 && key[0]==='NET','NET 标识错误')
        name = key[1]
      }
      // Some editor exports include a separate ["NET",""] for unassigned pads.
      check((name==='' || label(name)) && !netNames.has(name),'网络配置标识无效或重复')
      netNames.add(name)
    }
    if(type === 'ATTR' && ['Designator','Footprint'].includes(v.key)) {
      if(!attrs.has(v.parentId)) attrs.set(v.parentId,new Map())
      const fields = attrs.get(v.parentId)
      check(!fields.has(v.key) && label(v.value),'位号或封装属性重复或为空')
      fields.set(v.key,v.value)
    }
    if(type === 'PAD_NET') {
      let fields
      try {fields = strict(id)} catch {throw Error('PAD_NET 标识错误')}
      check(Array.isArray(fields) && fields.length===4 && fields[0]==='PAD_NET' &&
        fields.every(x=>typeof x==='string') && label(fields[1]) && typeof v.padNet==='string',
        'PAD_NET 格式不支持')
      const [,parent,num,local] = fields
      const key = JSON.stringify(fields)
      check(!mappings.has(key),'PAD_NET 重复映射')
      mappings.add(key)
      if(!links.has(parent)) links.set(parent,[])
      links.get(parent).push({num,local,net:v.padNet})
    }
    if(type === 'POLY' && v.polyType === 'BOARD_OUTLINE') outlines.push(v)
    if(type === 'FILL' && v.layerId===12) {
      check(width(v),'安装孔线宽无效')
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
        const r = inspectPad(item.v,ref,warn)
        if(base) {
          const [x,y] = project(centerX,centerY)
          padCenters.push({ref,num,x,y})
          const native = item.v.layerId
          const layer = c.layerId===2 && native!==12 ? 3-native : native
          padDisks.push({x,y,r,layer,name:ref+' 焊盘 '+num})
        }
        localPads.set(item.id,item.v.num)
      }
      if (item.type === 'FILL' && item.v.layerId===12) {
        check(width(item.v),ref+' 封装孔线宽无效')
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
      let target = local
      if(!target) {
        const matches = [...localPads.keys()].filter(k=>localPads.get(k)===num)
        if(matches.length===1) target = matches[0]
        else warnings.push(ref+' 同编号焊盘缺少局部 ID')
      }
      if(target) {
        check(!mapped.has(target),ref+' 同一实体焊盘映射重复')
        mapped.add(target)
      }
      if(net && !netNames.has(net)) warn(ref+' 焊盘 '+num+' 无同名 NET 配置，需复核网络映射')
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
  const rect = coverage(outlines,parts,holes,padDisks,warn)
  for(const message of notices) warnings.push(message)
  return {parts,holes,warnings,displayOrigin:origin ? xy(...origin) : null,rect,footprintHoles,padCenters}
}
function read(file) {return parse(fs.readFileSync(file))}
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
