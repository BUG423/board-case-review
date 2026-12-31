'use strict'
// Worst-case scalar budget, not a statistical or full 3D assembly simulation.
const {run,sample,load,hash} = require('./bench')
const {leq} = require('./window')

function requireValue(ok,message) {
  if(!ok) throw new Error(message)
}
function objectAt(x,path,fields) {
  requireValue(x && typeof x==='object' && !Array.isArray(x),path+' 需要对象')
  for(const k of fields) requireValue(Object.hasOwn(x,k),path+'.'+k+' 需要明确给出')
  for(const k of Object.keys(x)) requireValue(fields.includes(k),path+' 不支持字段 '+k)
}
function finite(x,key) {
  requireValue(Number.isFinite(x),key+' 缺失、非数字或超出范围')
  return x
}
function dimension(x,key) {
  requireValue(finite(x,key)>=0,key+' 不得为负')
}
function sizes(x,path,fields) {
  objectAt(x,path,fields)
  for(const f of fields) dimension(x[f],path+'.'+f)
}
const axisKey = row=>JSON.stringify(row.slice(0,2))
const order = (a,b)=>a[0]-b[0] || a[1]-b[1]
function budget(b) {
  objectAt(b,'预算',['assemblyShift','window','stack','mount'])
  dimension(b.assemblyShift,'assemblyShift')
  sizes(b.window,'window',['centerError','edgeError','bodyCenterError','bodyEdgeGrowth'])
  sizes(b.stack,'stack',['partGrowth','seatRise','ceilingLoss','minGap'])
  const m=b.mount
  objectAt(m,'mount',['kind','holeRadiusLoss','holePositionError','minGap','inserts'])
  requireValue(m.kind==='round-insert','仅支持独立圆柱形插入件 round-insert')
  for(const f of ['holeRadiusLoss','holePositionError','minGap']) dimension(m[f],'mount.'+f)
  requireValue(Array.isArray(m.inserts) && m.inserts.length,'需为每个支柱提供插入件')
  const byAxis = new Map()
  for(const insert of m.inserts) {
    objectAt(insert,'插入件',['axis','radius','radiusGrowth','positionError'])
    requireValue(Array.isArray(insert.axis) && insert.axis.length===2 &&
      [...insert.axis].every(Number.isFinite),'插入件 axis 需要两个有限坐标')
    for(const f of ['radius','radiusGrowth','positionError']) dimension(insert[f],'插入件.'+f)
    requireValue(insert.radius>0,'插入件半径必须大于 0')
    const key=axisKey(insert.axis)
    requireValue(!byAxis.has(key),'重复插入件轴 '+key)
    byAxis.set(key,insert)
  }
  return byAxis
}
// Keep nominal matching and insertion safety in the same bipartite graph.
// A greedy nearest-neighbour assignment may consume the only safe hole for
// another insert. Each augmenting path may reassign earlier choices.
function assign(rows,n,safeOnly) {
  const owners=Array(n).fill(-1),chosen=Array(rows.length)
  function augment(i,seen) {
    for(const option of rows[i]){
      const j=option.index
      if((safeOnly && !option.fit) || seen.has(j)) continue
      seen.add(j)
      if(owners[j]<0 || augment(owners[j],seen)){
        owners[j]=i
        chosen[i]=option
        return true
      }
    }
    return false
  }
  for(let i=0;i<rows.length;i++) if(!augment(i,new Set())) return null
  return chosen
}
function fitPairs(posts,holes,tol,radiusTol,b,byAxis) {
  const m=b.mount
  requireValue(posts.length===holes.length && posts.length===byAxis.size && posts.length,
    '支柱、插入件与板孔必须一一对应')
  const sortedHoles=[...holes].sort(order)
  const rows=[...posts].sort(order).map(post=>{
    const pin=byAxis.get(axisKey(post))
    requireValue(pin,'插入件与支柱轴不一致 '+axisKey(post))
    const options=[]
    for(const [index,hole] of sortedHoles.entries()) {
      const offset=Math.hypot(post[0]-hole[0],post[1]-hole[1])
      if(!leq(offset,tol,post[0],post[1],hole[0],hole[1]) ||
        !leq(Math.abs(hole[2]-post[2]),radiusTol,hole[2],post[2])) continue
      const minRadius=hole[2]-m.holeRadiusLoss
      const maxInsert=finite(pin.radius+pin.radiusGrowth,'最大插入半径')
      const worstOffset=finite(offset+m.holePositionError+pin.positionError+b.assemblyShift,'最大偏心')
      const gap=finite(minRadius-maxInsert-worstOffset,'径向余量')
      const fit=leq(maxInsert+worstOffset+m.minGap,minRadius)
      options.push({index,post,hole,offset,minRadius,maxInsert,worstOffset,gap,required:m.minGap,fit})
    }
    return options.sort((a,b)=>b.gap-a.gap)
  })
  const guaranteed=assign(rows,holes.length,true)
  const chosen=guaranteed || assign(rows,holes.length,false)
  requireValue(chosen,'原始孔轴不能一一匹配')
  return {guaranteed:Boolean(guaranteed),pairs:chosen.map(({index,...data})=>data)}
}
function assess(file,cfg,b) {
  const byAxis=budget(b)
  dimension(cfg.tol,'tol')
  dimension(cfg.radiusTol,'radiusTol')
  const r=run(file,cfg)
  const evidence={unit:'mm',pcb:r.pcb,request:r.request,budgetHash:hash(JSON.stringify(b)),ref:r.p.ref}
  if(r.issues.length) return {...evidence,status:'REVIEW',stage:'nominal',issues:r.issues}
  const {window:w,stack:s,assemblyShift}=b
  const issues=[]
  const fail=(code,actual,required)=>issues.push({code,actual,required})
  const location=assemblyShift+w.centerError
  const shrink=finite(location+w.edgeError+w.bodyCenterError+w.bodyEdgeGrowth,'单侧预算')
  const left=finite(r.gap.left-shrink,'左侧余量')
  const right=finite(r.gap.right-shrink,'右侧余量')
  const maxWidth=finite(cfg.width+2*w.edgeError,'最大窗口宽度')
  if(!leq(shrink+cfg.margin,Math.min(r.gap.left,r.gap.right),cfg.center,cfg.width))
    fail('WINDOW_GAP',Math.min(left,right),cfg.margin)
  if(!leq(maxWidth,cfg.maxWidth)) fail('WINDOW_WIDTH',maxWidth,cfg.maxWidth)
  const k=cfg.axis==='x'?0:1
  const edgeGap=Math.min(cfg.center-r.rect[k],r.rect[k]+r.rect[k+2]-cfg.center)
  const outside=finite(maxWidth/2+location,'外缘误差')
  if(!leq(outside,edgeGap,cfg.center,r.rect[k])) fail('WINDOW_EDGE',edgeGap-outside,0)
  const high=finite(cfg.height+s.partGrowth+s.seatRise,'最大叠高')
  const low=finite(cfg.limit-s.ceilingLoss,'最低净高')
  const gap=finite(low-high,'竖向余量')
  if(!leq(high+s.minGap,low)) fail('STACK_GAP',gap,s.minGap)
  const mount=fitPairs(r.input.posts,r.input.holes,cfg.tol,cfg.radiusTol,b,byAxis)
  if(!mount.guaranteed) fail('INSERT_FIT',Math.min(...mount.pairs.map(p=>p.gap)),b.mount.minGap)
  const result={...evidence,status:issues.length?'REVIEW':'PASS',stage:'worst-case',issues,
    window:{shrink,left,right,required:cfg.margin,maxWidth,edgeReserve:edgeGap-outside},
    stack:{high,low,gap,required:s.minGap},mount}
  // Compact displayed values only after classification. Hash and source
  // coordinates remain tied to the inputs, not the formatted display.
  return JSON.parse(JSON.stringify(result,(_k,v)=>typeof v==='number'?Number(v.toPrecision(14)):v))
}
module.exports={assess}
if(require.main===module) {
  try {
    const [configFile,budgetFile,pcb=sample,...extra]=process.argv.slice(2)
    requireValue(configFile && budgetFile && !extra.length,'node tolerance.js 约束.json 公差预算.json [文件.epcb2]')
    const result=assess(pcb,load(configFile),load(budgetFile))
    console.log(JSON.stringify(result,null,2))
    if(result.status!=='PASS') process.exitCode=2
  } catch(e) {
    console.error(e.message)
    process.exitCode=1
  }
}
