'use strict'

// Independent STL cross-check. No CAD construction code or mesh sidecar is used.
const fs=require('node:fs'),path=require('node:path')
const {hash,load,run,apply,sample}=require('./bench')
const EPS=1e-8, maxBytes=16*1024*1024, maxFaces=80000
const check=(condition,msg)=>{if(!condition)throw Error(msg)}
const valid=n=>Number.isFinite(n)&&Math.abs(n)<=1e6
const pair=x=>Array.isArray(x)&&x.length===2&&x.every(valid)
const segment=x=>pair(x)&&x[1]-x[0]>EPS
const minus=(a,b)=>a.map((v,i)=>v-b[i])
const cross=([a,b,c],[x,y,z])=>[b*z-c*y,c*x-a*z,a*y-b*x]
const dot=(a,b)=>a.reduce((s,x,i)=>s+x*b[i],0)
const rounded=x=>Number(x.toFixed(9))

// Exact binary length takes precedence, since binary headers can start "solid".
function* records(buf){
  const count=buf.length>=84?buf.readUInt32LE(80):0
  if(count>0&&84+count*50===buf.length){
    check(count<=maxFaces,'二进制三角面数量超限')
    for(let i=0;i<count;i++){
      const start=84+50*i
      const vec=off=>[0,4,8].map(k=>buf.readFloatLE(start+off+k))
      yield [vec(0),vec(12),vec(24),vec(36)]
    }
    return
  }
  const text=new TextDecoder('utf-8',{fatal:true}).decode(buf)
  check(!text.includes('\0'),'二进制 STL 长度或面数不符')
  const rows=text.trim().split(/\r?\n/).map(s=>s.trim()).filter(Boolean)
  const n=(rows.length-2)/7
  check(Number.isInteger(n)&&n>0&&n<=maxFaces&&/^solid(?:\s|$)/i.test(rows[0])&&
    /^endsolid(?:\s|$)/i.test(rows.at(-1)),'需要单实体 ASCII STL 或完整二进制 STL')
  const vector=(row,tag)=>{
    check(tag.test(row),'缺少正常的法向或顶点记录')
    const fields=row.replace(tag,'').split(/\s+/)
    check(fields.length===3&&fields.every(t=>/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(t)),
      'STL 坐标不是有效数字')
    return fields.map(Number)
  }
  for(let i=1;i<rows.length-1;i+=7){
    check(/^outer\s+loop$/i.test(rows[i+1])&&/^endloop$/i.test(rows[i+5])&&/^endfacet$/i.test(rows[i+6]),'三角面记录不完整')
    yield [vector(rows[i],/^facet\s+normal\s+/i),...[2,3,4].map(j=>vector(rows[i+j],/^vertex\s+/i))]
  }
}

function mesh(buf){
  const ids=new Map(),edges=new Map(),errors=new Map(),faces=[]
  let origin,volume6=0,zeroNormals=0
  const bad=(code,i)=>{if(!errors.has(code))errors.set(code,{code,firstFacet:i})}
  function id(p){
    const key=p.join(',')
    if(!ids.has(key))ids.set(key,ids.size)
    return ids.get(key)
  }
  for(const [declared,a,b,c] of records(buf)){
    const i=faces.length+1
    check([declared,a,b,c].every(p=>p.every(valid)),'坐标或法向越界')
    const n=cross(minus(b,a),minus(c,a)),len=Math.hypot(...n),d=Math.hypot(...declared)
    check(len>1e-14,'退化三角面 '+i)
    if(d===0)zeroNormals++
    else if(dot(declared,n)/(d*len)<0.99999)bad('NORMAL_MISMATCH',i)
    origin??=a
    volume6+=dot(minus(a,origin),n)
    const tri=[a,b,c],indexes=tri.map(id)
    for(let k=0;k<3;k++){
      const x=indexes[k],y=indexes[(k+1)%3],sign=x<y?1:-1
      const key=Math.min(x,y)*(maxFaces*3+1)+Math.max(x,y)
      if(!edges.has(key))edges.set(key,sign)
      else if(edges.get(key)===0)bad('NON_MANIFOLD_EDGE',i)
      else{
        if(edges.get(key)===sign)bad('EDGE_DIRECTION',i)
        edges.set(key,0)
      }
    }
    faces.push({tri,n,len,indexes})
  }
  const issues=[...errors.values()]
  if([...edges.values()].some(v=>v!==0))issues.push({code:'OPEN_MESH'})
  if(volume6<=0)issues.push({code:'VOLUME_SIGN'})
  if(zeroNormals)issues.push({code:'NORMAL_MISSING',count:zeroNormals})
  return {faces,issues,volume:volume6/6}
}

function validate(plan){
  check(plan&&plan.unit==='mm'&&Array.isArray(plan.lines)&&plan.lines.length>=1&&plan.lines.length<=64&&
    Object.keys(plan).every(k=>['unit','lines'].includes(k)),'需要 unit=mm 与 1 至 64 条显式截线')
  const seen=new Set()
  for(const l of plan.lines){
    check(l&&Object.keys(l).every(k=>['id','axis','at','range','open','tol','minWeb','body','margin','envelope'].includes(k)),
      '未声明的截线字段')
    check(typeof l.id==='string'&&/^[a-zA-Z0-9_.-]{1,64}$/.test(l.id)&&!seen.has(l.id),'截线 ID 无效或重复')
    seen.add(l.id)
    check(['x','y','z'].includes(l.axis)&&pair(l.at)&&segment(l.range),'截线轴、固定坐标或范围无效')
    if(Object.hasOwn(l,'envelope'))check(typeof l.envelope==='boolean','envelope 必须为布尔值')
    check(valid(l.tol)&&l.tol>=0&&valid(l.minWeb)&&l.minWeb>EPS,'请提供非负公差与正的最小实体宽度')
    check(Array.isArray(l.open)&&l.open.length<=256,'缺少期望开口数组或数量超限')
    let last=l.range[0]
    for(const gap of l.open){
      check(segment(gap)&&gap[0]-last>EPS&&l.range[1]-gap[1]>EPS,'期望开口必须有序、互不接触且位于范围内部')
      last=gap[1]
    }
    if(Object.hasOwn(l,'body')||Object.hasOwn(l,'margin')){
      check(l.open.length===1&&segment(l.body)&&valid(l.margin)&&l.margin>=0,'器件包络仅支持单一窗口，须指定单侧要求')
    }
  }
}

// Intersect the axis line with each facet via barycentric coordinates in
// the orthogonal plane. Co-planar or ambiguous grazes produce no verdict.
function hits(faces,l){
  const axis='xyz'.indexOf(l.axis),[u,v]=[0,1,2].filter(k=>k!==axis)
  const [s,t]=l.at,raw=[]
  const area=(a,b)=>(a[u]-s)*(b[v]-t)-(a[v]-t)*(b[u]-s)
  for(const {tri,n,len,indexes} of faces){
    const [a,b,c]=tri
    if(s<Math.min(a[u],b[u],c[u])-EPS||s>Math.max(a[u],b[u],c[u])+EPS||
       t<Math.min(a[v],b[v],c[v])-EPS||t>Math.max(a[v],b[v],c[v])+EPS)continue
    if(Math.abs(n[axis])<=1e-12*len){
      for(let k=0;k<3;k++){
        const p=tri[k],q=tri[(k+1)%3]
        if(Math.abs(area(p,q))<=EPS*Math.hypot(p[u]-q[u],p[v]-q[v])&&
          s>=Math.min(p[u],q[u])-EPS&&s<=Math.max(p[u],q[u])+EPS&&
          t>=Math.min(p[v],q[v])-EPS&&t<=Math.max(p[v],q[v])+EPS)return null
      }
      continue
    }
    const determinant=(b[u]-a[u])*(c[v]-a[v])-(c[u]-a[u])*(b[v]-a[v])
    if(!determinant)return null
    const weights=[area(b,c),area(c,a),area(a,b)].map(w=>w/determinant)
    if(weights.some(w=>w< -1e-11))continue
    const at=weights.reduce((sum,w,i)=>sum+w*tri[i][axis],0)
    const on=indexes.filter((id,i)=>weights[i]>1e-11)
    raw.push({at,sign:Math.sign(n[axis]),on})
  }
  raw.sort((a,b)=>a.at-b.at)
  const unique=[]
  for(const h of raw){
    const prev=unique.at(-1)
    if(prev&&h.at-prev.at<=EPS){
      // Only coalesce seams on the same topological edge or vertex.
      if(h.sign!==prev.sign||h.on.length===3||prev.on.length!==h.on.length||
        !prev.on.every(id=>h.on.includes(id)))return null
    }else unique.push(h)
  }
  return unique
}

function measure(faces,l){
  const out={id:l.id,axis:l.axis,at:l.at,range:l.range,expected:l.open,tol:l.tol,minWeb:l.minWeb,
    solid:[],open:[],issues:[]}
  const all=hits(faces,l)
  if(!all||all.length%2||all.some((h,i)=>h.sign!==(i%2?1:-1))){
    out.issues.push({code:'AMBIGUOUS_LINE'})
    out.solid=out.open=null
    return out
  }
  out.envelope=all.length?[all[0].at,all.at(-1).at]:null
  out.checkEnvelope=l.envelope===true
  let [start,end]=l.range
  if(l.envelope){
    if(!out.envelope||out.envelope.some((x,i)=>Math.abs(x-l.range[i])>l.tol+EPS))
      out.issues.push({code:'OUTER_EXTENT'})
    else [start,end]=out.envelope
  }
  out.measuredRange=[start,end]
  let cursor=start
  for(let i=0;i<all.length;i+=2){
    const x=Math.max(start,all[i].at),y=Math.min(end,all[i+1].at)
    if(y-x<=EPS)continue
    if(x-cursor>EPS)out.open.push([cursor,x])
    out.solid.push([x,y])
    if(y-x<l.minWeb-EPS)out.issues.push({code:'WEB_THIN',at:[x,y],width:y-x})
    cursor=y
  }
  if(end-cursor>EPS)out.open.push([cursor,end])
  if(out.open.some(([a,b])=>a===start||b===end))out.issues.push({code:'OPEN_TO_EDGE'})
  for(let i=1;i<l.open.length;i++){
    const left=l.open[i-1][1],right=l.open[i][0]
    if(!out.solid.some(([a,b])=>Math.min(right,b)-Math.max(left,a)>EPS))
      out.issues.push({code:'WEB_MISSING',at:[left,right]})
  }
  if(out.open.length!==l.open.length)out.issues.push({code:'OPENING_COUNT'})
  else for(const [i,[a,b]] of out.open.entries()){
    const delta=[a-l.open[i][0],b-l.open[i][1]]
    if(delta.some(d=>Math.abs(d)>l.tol+EPS))out.issues.push({code:'EDGE_POSITION',index:i,delta})
  }
  if(l.body&&out.open.length===1&&out.open[0][0]!==start&&out.open[0][1]!==end){
    const [x,y]=out.open[0]
    out.body=l.body
    out.margin=l.margin
    out.gap=[l.body[0]-x,y-l.body[1]]
    if(Math.min(...out.gap)<l.margin-EPS)out.issues.push({code:'CLEARANCE'})
  }
  return out
}

function inspect(bytes,plan){
  validate(plan)
  const buf=Buffer.from(bytes)
  check(buf.length>0&&buf.length<=maxBytes,'STL 为空或超出 16 MiB')
  const {faces,issues,volume}=mesh(buf)
  const lines=issues.some(i=>i.code!=='NORMAL_MISSING')?[]:plan.lines.map(l=>measure(faces,l))
  const status=issues.length||lines.some(l=>l.issues.length)?'REVIEW':'PASS'
  return JSON.parse(JSON.stringify({status,unit:'mm',stl:hash(buf),plan:hash(JSON.stringify(plan)),facets:faces.length,
    signedVolume:volume,issues,lines},(k,v)=>typeof v==='number'?rounded(v):v))
}

// Derive expected sections independently from the original PCB and constraints.
// Depth, thickness and scan tolerances are public Coupon demo assumptions.
function coupon(version){
  check(['A','B'].includes(version),'量规只支持 A 或 B')
  const before=run(sample,load(path.join(__dirname,'cases/move.json')))
  const r=version==='B'?apply(sample,before,'SHIFT'):before
  const [x0,y0,w,h]=r.rect
  check(x0===0&&y0===0&&r.cfg.axis==='x'&&r.p.angle===0&&r.input.holes.length===2,'样板基准变化')
  const {center,width,body,margin}=r.cfg, cy=h-r.p.y, z=0.8
  function cut(id,axis,at,max,open,extra={}){
    return {id,axis,at,range:[0,max],envelope:true,open:[open],tol:0.005,minWeb:0.50,...extra}
  }
  const lines=[
    cut('slotX','x',[cy,z],w,[center-width/2,center+width/2],
      {body:[r.p.x-body[0]/2,r.p.x+body[0]/2],margin}),
    cut('slotY','y',[center,z],h,[cy-2,cy+2])
  ]
  r.input.holes.forEach(([x,y,radius],i)=>{
    lines.push(cut('bore'+(i+1)+'X','x',[h-y,z],w,[x-radius,x+radius]),
      cut('bore'+(i+1)+'Y','y',[x,z],h,[h-y-radius,h-y+radius]))
  })
  lines.push({id:'stockZ',axis:'z',at:[8.13,7.11],range:[0,1.6],envelope:true,open:[],tol:0.005,minWeb:0.50})
  return {unit:'mm',lines}
}
module.exports={inspect,coupon}
if(require.main===module){
  try{
    const [file,arg,version,...extra]=process.argv.slice(2)
    check(file&&arg&&!extra.length&&(arg==='--coupon'?version:version===undefined),'用法 node slice.js 模型.stl --coupon A 或 node slice.js 模型.stl 截线.json')
    check(fs.statSync(file).size<=maxBytes,'STL 超出 16 MiB')
    if(arg!=='--coupon')check(fs.statSync(arg).size<=256*1024,'截线 JSON 超出 256 KiB')
    const result=inspect(fs.readFileSync(file),arg==='--coupon'?coupon(version):load(arg))
    console.log(JSON.stringify(result,null,2))
    if(result.status==='REVIEW')process.exitCode=2
  }catch(e){console.error(e.message);process.exitCode=1}
}
