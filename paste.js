'use strict'
// Screen independent paste FILLs in a PCB source file. No Gerber inference.
const fs=require('node:fs')
const strict=require('./strict')
const native=require('./native/read')
const check=(ok,msg)=>{if(!ok) throw Error(msg)}
const finite=n=>Number.isFinite(n) && Math.abs(n)<=1e9
const label=s=>typeof s==='string' && s.trim() && s===s.trim()
const mm=mil=>Number((mil*0.0254).toFixed(7))
const distance=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1])
const layer=(id,flip)=>id===12 ? 12 : flip ? 3-id : id
const pasteSide=id=>id===7 ? 1 : id===8 ? 2 : null
const same=(a,b)=>!a || !b || a===12 || a===b
const near=0.05 // mil, centre association only

function records(text) {
  const docs=new Map()
  let doc
  // native.parse has already checked structural validity and duplicate keys.
  for(const raw of text.split(/\r?\n/)) {
    const line=raw.trim()
    if(!line) continue
    const split=line.indexOf('||')
    const {id,type}=strict(line.slice(0,split)), v=strict(line.slice(split+2).replace(/\|$/,''))
    if(type==='DOCHEAD') {
      doc={kind:v.docType,items:[],ids:new Set()}
      docs.set(v.uuid,doc)
    } else if(['FOOTPRINT','PCB'].includes(doc.kind)) {
      if(['PAD','FILL','COMPONENT'].includes(type)) {
        check(label(id) && !doc.ids.has(id),'缺失或重复的实体图元标识')
        doc.ids.add(id)
      }
      if(type==='LAYER' && typeof id==='string' && id.trimStart().startsWith('[')) {
        const key=strict(id)
        if(key[0]==='LAYER' && pasteSide(key[1])) {
          check(v.layerType===(key[1]===7?'TOP_PASTE_MASK':'BOT_PASTE_MASK'),'锡膏图层定义冲突')
        }
      }
      doc.items.push({id,type,v})
    }
  }
  return docs
}

function simple(points) {
  const cross=(p,q,t)=>(q[0]-p[0])*(t[1]-p[1])-(q[1]-p[1])*(t[0]-p[0])
  let area=0
  for(let i=0;i<points.length-1;i++) {
    const a=points[i], b=points[i+1]
    if(distance(a,b)<1e-8) return false
    area+=cross(points[0],a,b)
    for(let j=i+2;j<points.length-1;j++) {
      if(!i && j===points.length-2) continue
      const c=points[j], d=points[j+1]
      if([0,1].some(k=>Math.min(a[k],b[k])>Math.max(c[k],d[k]) ||
        Math.min(c[k],d[k])>Math.max(a[k],b[k]))) continue
      if(cross(a,b,c)*cross(a,b,d)<=0 && cross(c,d,a)*cross(c,d,b)<=0) return false
    }
  }
  return Math.abs(area)>1e-7
}
function corners([x,y],w,h,angle=0) {
  const a=angle*Math.PI/180, c=Math.cos(a),s=Math.sin(a)
  return [-w/2,w/2].flatMap(u=>[-h/2,h/2].map(v=>[x+u*c-v*s,y+u*s+v*c]))
}
function limits(pts) {
  return [0,1].map(k=>{
    const a=pts.map(p=>p[k])
    return [Math.min(...a),Math.max(...a)]
  })
}
function overlap(a,b) {
  if(distance(a.p,b.p)>a.radius+b.radius+1e-6) return false
  return !a.box || !b.box || a.box.every(([lo,hi],i)=>lo<=b.box[i][1]+1e-6 && hi>=b.box[i][0]-1e-6)
}
function shape(path) {
  if(!Array.isArray(path)) return null
  const [op,x,y,w,h,rot,r]=path
  if(op==='CIRCLE') return path.length===4 && [x,y,w].every(finite) && w>0 ? {p:[x,y],radius:w} : null
  if(op==='R') {
    if(path.length!==7 || ![x,y,w,h,r].every(finite) || rot!==0 || w<=0 || h<=0 ||
      r<0 || r>Math.min(w,h)/2) return null
    const p=[x+w/2,y-h/2]
    return {p,pts:corners(p,w,h),radius:Math.hypot(w,h)/2}
  }
  if(path.length>1024 || path[2]!=='L') return null
  const pts=[]
  for(let i=0;i<path.length;) {
    if(path[i]==='L') i++
    if(!finite(path[i]) || !finite(path[i+1])) return null
    pts.push([path[i],path[i+1]])
    i+=2
  }
  if(pts.length<4 || distance(pts[0],pts.at(-1))!==0 || !simple(pts)) return null
  const p=[0,1].map(k=>{
    const coordinates=pts.map(a=>a[k])
    return (Math.min(...coordinates)+Math.max(...coordinates))/2
  })
  return {p,pts,radius:Math.max(...pts.map(a=>distance(a,p)))}
}
function projection(fp,c) {
  const canvases=fp.items.filter(t=>t.type==='CANVAS')
  if(canvases.length!==1) return null
  const {originX,originY}=canvases[0].v
  if(![originX,originY,c.x,c.y,c.angle].every(finite)) return null
  const a=c.angle*Math.PI/180
  return ([x,y])=>{
    const u=x-originX, v=(y-originY)*(c.layerId===2?-1:1)
    return [c.x+u*Math.cos(a)-v*Math.sin(a),c.y+u*Math.sin(a)+v*Math.cos(a)]
  }
}

// Outer disks cover all pad rotations. Unknown geometry must never eliminate
// a pad from an orphan search. Polygonal pads can only exclude distant sites.
function padEnvelope(v,project) {
  const d=v.defaultPad, center=[v.centerX,v.centerY]
  if(!project || !center.every(finite) || !Array.isArray(v.specialPad) || v.specialPad.length) return null
  const shift=Math.hypot(v.padOffsetX,v.padOffsetY)
  if(!finite(shift)) return null
  const p=project(center)
  if(d.padType==='POLYGON') {
    const s=shape(d.path)
    if(!s) return null
    const extent=s.radius+Math.max(distance(s.p,center),Math.hypot(...s.p))
    return {p,radius:extent+shift,uncertain:true}
  }
  if(![d.width,d.height,v.padAngle].every(finite)) return null
  const radius=d.padType==='RECT'?Math.hypot(d.width,d.height)/2:Math.max(d.width,d.height)/2
  const box=shift?null:limits(corners(center,d.width,d.height,v.padAngle).map(project))
  return {p,radius:radius+shift,uncertain:shift>0,box}
}
function opening(s,project,width) {
  const p=project(s.p)
  const raw=s.pts ? limits(s.pts.map(project)) : p.map(x=>[x-s.radius,x+s.radius])
  return {p,radius:s.radius+width,raw,box:raw.map(([lo,hi])=>[lo-width,hi+width])}
}
function parse(input) {
  const text=input instanceof Uint8Array ? new TextDecoder('utf-8',{fatal:true}).decode(input) : input
  const board=native.parse(text), d=records(text)
  const root=[...d.values()].find(x=>x.kind==='PCB')
  const pads=[], openings=[], issues=new Set()
  const blockedSides=new Set()
  let fills=0
  function collect(items,ref,project,flip) {
    for(const {type,v} of items) {
      if(type==='PAD') {
        if(!ref) {
          const id=[1,2,12].includes(v.layerId)?v.layerId:12
          blockedSides.add(id)
          issues.add('UNOWNED_PAD')
        } else {
          const side=layer(v.layerId,flip), env=padEnvelope(v,project)
          if(env) pads.push({ref,num:v.num,side,...env})
          else {blockedSides.add(side);issues.add('PAD_GEOMETRY_UNKNOWN')}
        }
        continue
      }
      const face=pasteSide(v.layerId)
      if(type!=='FILL') {
        if(face && !['LAYER','ACTIVE_LAYER','LAYER_PHYS'].includes(type)) issues.add('OTHER_PASTE_GRAPHIC')
        continue
      }
      if(!face) {
        if(!Number.isInteger(v.layerId) || v.layerId<=0) issues.add('FILL_LAYER_UNKNOWN')
        continue
      }
      fills++
      const side=layer(face,flip)
      const paths=Array.isArray(v.path) && v.path.length ? v.path : [null]
      for(const [i,path] of paths.entries()) {
        const s=project && v.fillStyle==='SOLID' && finite(v.width) && v.width>=0 && shape(path)
        const geometry=s ? opening(s,project,v.width) : null
        openings.push({ref,side,fill:fills,path:i+1,geometry})
      }
    }
  }
  collect(root.items,null,p=>p,false)
  const attr=new Map()
  for(const {type,v} of root.items) if(type==='ATTR' && ['Designator','Footprint'].includes(v.key)) {
    if(!attr.has(v.parentId)) attr.set(v.parentId,{})
    attr.get(v.parentId)[v.key]=v.value
  }
  for(const {type,id,v} of root.items) if(type==='COMPONENT') {
    const {Designator,Footprint}=attr.get(id)
    const fp=d.get(Footprint)
    collect(fp.items,Designator,projection(fp,v),v.layerId===2)
  }
  if(!fills) issues.add('NO_EXPLICIT_FILL')
  if(board.warnings.length) issues.add('PCB_READER_WARNING')
  const blocked=side=>blockedSides.has(12) || blockedSides.has(side)
  const assigned=new Map()
  let work=0
  const rows=openings.map(({geometry:g,...item})=>{
    const centerMm=g?[mm(g.p[0]),mm(-g.p[1])]:null
    const rulerMm=centerMm && board.displayOrigin ?
      centerMm.map((x,k)=>Number((x-board.displayOrigin[k]).toFixed(7))) : null
    const row={...item,centerMm,rulerMm,code:'GEOMETRY_UNKNOWN',candidates:[]}
    if(!g || blocked(item.side)) return row
    work+=pads.length
    if(work>5000000) {issues.add('SCAN_LIMIT');return row}
    const hits=pads.filter(p=>same(p.side,item.side) && overlap(g,p))
    row.candidates=hits.map(p=>({ref:p.ref,num:p.num,distanceMm:mm(distance(p.p,g.p))}))
    if(!hits.length) {row.code='ORPHAN_CANDIDATE';return row}
    if(hits.some(p=>p.uncertain)) return row
    if(hits.length>1) {row.code='MULTIPLE_CANDIDATES';return row}
    const pad=hits[0]
    if(item.ref!==null && pad.ref!==item.ref) {row.code='OTHER_COMPONENT';return row}
    if(!assigned.has(pad)) assigned.set(pad,new Map())
    const faces=assigned.get(pad)
    if(!faces.has(item.side)) faces.set(item.side,[])
    faces.get(item.side).push(row)
    if(distance(pad.p,g.p)>near) row.code='OFFSET_OR_PARTIAL'
    else if(g.raw.some(([a,b],k)=>a<pad.box[k][0]-near || b>pad.box[k][1]+near))
      row.code='EXTENT_EXCEEDS_PAD'
    else row.code='CENTER_ALIGNED'
    return row
  })
  for(const faces of assigned.values()) for(const group of faces.values()) {
    if(group.length>1) for(const row of group) row.code='SPLIT_OR_DUPLICATE'
  }
  const counts={fills,openings:rows.length,aligned:0,orphanCandidates:0,unknown:0,review:0}
  for(const row of rows) {
    if(row.code==='CENTER_ALIGNED') counts.aligned++
    else counts.review++
    if(row.code==='ORPHAN_CANDIDATE') counts.orphanCandidates++
    if(row.code==='GEOMETRY_UNKNOWN') counts.unknown++
  }
  return {status:issues.size || counts.review?'REVIEW':'CENTER_ALIGNED',counts,
    issues:[...issues],pcbWarnings:board.warnings,rows}
}
function run(file){return parse(fs.readFileSync(file))}
module.exports={parse,run}
if(require.main===module) {
  try{
    check(process.argv.length===3,'用法 node paste.js 电路板.epcb2')
    const result=run(process.argv[2])
    console.log(JSON.stringify(result,null,2))
    process.exitCode=result.status==='REVIEW'?2:0
  } catch(error) {
    console.error(error.code || error.message)
    process.exitCode=1
  }
}
