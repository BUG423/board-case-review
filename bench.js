'use strict'
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict')
const {evaluate}=require('./geometry'),{project,clearance}=require('./window')
const sample=path.join(__dirname,'native/Coupon/pcb/Coupon.epcb2')
const hash=buf=>crypto.createHash('sha256').update(buf).digest('hex')
const round=n=>Number(n.toFixed(8))
const decode=bytes=>new TextDecoder('utf-8',{fatal:true}).decode(bytes)
const load=file=>require('./strict')(decode(fs.readFileSync(file)))
const actions={
 SHIFT:'保持宽度，移动开窗中心', WIDEN:'保持中心，扩大开窗', MEASURE:'待测数据补齐后再验',
 FOOTPRINT:'回查器件引脚与封装定义', MOUNTS:'复核安装基准与孔位',
 HEADROOM:'核对器件高度与壳内净空', HOLD:'约束冲突，暂停并复核', KEEP:'本次范围内保持不变'
}
function analyze(board,cfg){
 assert(cfg&&typeof cfg==='object'&&!Array.isArray(cfg),'约束必须是对象')
 const allowed=['ref','pins','posts','height','limit','tol','radiusTol','axis','body','center','width','margin','maxWidth','allowShift','allowWiden']
 for(const k of Object.keys(cfg))assert(allowed.includes(k),'不接受未声明的约束字段 '+k)
 for(const k of ['allowShift','allowWiden'])assert(typeof cfg[k]==='boolean','必须明确布尔锁定条件 '+k)
 const parts=board.parts.filter(p=>p.ref===cfg.ref)
 assert(parts.length===1,'需要唯一且存在的位号')
 const p=parts[0]
 assert(p.layer===1,'仅支持顶层器件')
 assert(['x','y'].includes(cfg.axis),'开窗必须选择 x 或 y 轴')
 assert(Array.isArray(cfg.body)&&cfg.body.length===2&&cfg.body.every(n=>Number.isFinite(n)&&n>0),'器件外形须提供正的长宽')
 const [w,h]=cfg.body
 // Local package centre is the placement origin. Project four corners, not the silkscreen.
 const edges=[-w/2,w/2].flatMap(x=>[-h/2,h/2].map(y=>round(project([x/.0254,y/.0254],[0,0],[p.x/.0254,-p.y/.0254],p.angle)[cfg.axis==='x'?0:1])))
 const holes=board.holes
 const input={...cfg,pads:p.pads,holes,edges}
 const issues=evaluate(input)
 const extra=(code,message,actual,expected)=>issues.push({code,message,actual,expected,level:code.endsWith('_UNKNOWN')?'unknown':'fail',ref:p.ref})
 if(board.warnings?.length)extra('SCOPE_UNKNOWN','原生读取有未覆盖项',board.warnings,'核对来源')
 if(!Number.isFinite(cfg.maxWidth)||cfg.maxWidth<=0)extra('WIDTH_LIMIT_UNKNOWN','最大开窗宽度待确认',null,'正数 mm')
 else if(cfg.width>cfg.maxWidth)extra('WIDTH_LIMIT','开窗超过允许宽度',cfg.width,cfg.maxWidth)
 const bounds=board.rect
 if(!Array.isArray(bounds)||bounds.length!==4||!bounds.every(Number.isFinite))extra('OUTLINE_UNKNOWN','无法定位矩形边界',bounds??null,'单个矩形')
 else {
  if(p.x<bounds[0]||p.x>bounds[0]+bounds[2]||p.y<bounds[1]||p.y>bounds[1]+bounds[3])extra('ORIGIN_OUTSIDE','器件原点在板框投影外，需核对悬伸与坐标系',[p.x,p.y],bounds)
  if(holes.some(([x,y,r])=>x-r<bounds[0]||x+r>bounds[0]+bounds[2]||y-r<bounds[1]||y+r>bounds[1]+bounds[3]))extra('HOLE_OUTSIDE','圆孔越出矩形边界',holes,bounds)
 }
 if(Array.isArray(bounds)&&bounds.length===4&&bounds.every(Number.isFinite)&&[cfg.width,cfg.center].every(Number.isFinite)){
  const idx=cfg.axis==='x'?0:1,lo=bounds[idx],hi=lo+bounds[idx+2]
  if(cfg.center-cfg.width/2<lo||cfg.center+cfg.width/2>hi)extra('OUTSIDE','开窗超出板框投影范围',[cfg.center,cfg.width],[lo,hi])
 }
 let gap=null
 try{gap=clearance(edges,cfg.center,cfg.width,cfg.margin)}catch(e){if(!(e instanceof RangeError))throw e}
 const unique=new Set(issues.map(i=>i.code))
 const candidates={}
 if(!issues.length)candidates.KEEP={}
 else if(unique.size===1&&unique.has('WINDOW_CLEARANCE')){
  const lo=Math.min(...edges),hi=Math.max(...edges)
  const idx=cfg.axis==='x'?0:1,start=bounds[idx],end=start+bounds[idx+2]
  const fits=(c,w)=>c-w/2>=start&&c+w/2<=end&&clearance(edges,c,w,cfg.margin).pass
  const center=round(Math.max(start+cfg.width/2,Math.min(end-cfg.width/2,(lo+hi)/2)))
  if(cfg.allowShift===true&&fits(center,cfg.width))candidates.SHIFT={center}
  const width=Math.ceil(2*(Math.max(cfg.center-lo,hi-cfg.center)+cfg.margin)*1000-1e-8)/1000
  if(cfg.allowWiden===true&&width<=cfg.maxWidth&&fits(cfg.center,width))candidates.WIDEN={width}
 }else{
  if(unique.has('PAD_MISSING'))candidates.FOOTPRINT={}
  if(unique.has('POST_MISMATCH')||unique.has('HOLE_EXTRA'))candidates.MOUNTS={}
  if(unique.has('HEIGHT_HIGH'))candidates.HEADROOM={}
  if(issues.some(i=>i.level==='unknown'))candidates.MEASURE={}
 }
 if(!Object.keys(candidates).length)candidates.HOLD={}
 return {p,rect:board.rect,input,issues,gap,candidates}
}
function run(file,cfg){
 const bytes=fs.readFileSync(file),digest=hash(bytes)
 const board=require('./native/read').parse(decode(bytes))
 assert.equal(hash(fs.readFileSync(file)),digest,'读取中 PCB 发生变化')
 const result=analyze(board,cfg)
 return {...result,pcb:digest,request:hash(JSON.stringify([digest,cfg])),cfg}
}
function apply(file,before,action){
 const current=run(file,before.cfg)
 assert.equal(current.request,before.request,'证据或约束已变化')
 assert(typeof action==='string'&&Object.hasOwn(current.candidates,action),'建议未获当前约束允许')
 const patch=current.candidates[action]
 const after=run(file,{...before.cfg,...patch})
 assert.equal(after.pcb,before.pcb,'拒绝跨板应用')
 if(Object.keys(patch).length)assert.equal(after.issues.length,0,'修订未通过重新计算')
 return after
}
const status=r=>r.issues.length?'REVIEW':'PASS'
function summary(r){
 const f=n=>Number.isFinite(n)?n.toFixed(3):'?'
 return [r.p.ref+'   ('+f(r.p.x)+', '+f(r.p.y)+') mm   PAD '+r.p.pads.join(',')+'   PCB '+r.pcb.slice(0,10),
  '窗口 '+r.cfg.axis+'   中心 '+f(r.cfg.center)+'   宽 '+f(r.cfg.width)+'   单侧要求 '+f(r.cfg.margin)+' mm',
  '左右余量 '+f(r.gap?.left)+' / '+f(r.gap?.right)+' mm   '+status(r),
  ...r.issues.map(i=>i.code+'   '+i.message), '可选 '+Object.keys(r.candidates).map(k=>k+' '+actions[k]).join(' / ')].join('\n')
}
module.exports={analyze,run,apply,load,hash,summary,actions,sample,round}
if(require.main===module){
 try{
  const [name,action,output,file=sample,...rest]=process.argv.slice(2)
  assert(name&&!rest.length,'node bench.js 约束.json [SCAN|动作 [新目录 [板.epcb2]]]')
  const before=run(file,load(name))
  console.log(summary(before))
  const after=action&&action!=='SCAN'?apply(file,before,action):null
  if(after)console.log('复算 '+action+'\n'+summary(after))
  if(output){
   const html=require('./render')(before,after,action)
   fs.mkdirSync(output)
   function save(name,s){fs.writeFileSync(path.join(output,name),s,{flag:'wx'})}
   save('report.html',html)
   save('evidence.json',JSON.stringify({before,action,after},null,2))
   if(after&&after.request!==before.request)save('revised.json',JSON.stringify(after.cfg,null,2))
  }
  if((after||before).issues.length)process.exitCode=2
 }catch(e){console.error(e.message);process.exitCode=1}
}
