'use strict'
// Static offline viewer for the unmodified Twin P1 example. Reads the five
// component STLs, not the assembled preview, and never evaluates SCAD text.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto')
const assert=require('node:assert/strict')
const names=['base','pcb','interfaces','panel','lid']
const bounds=[
 [-2.5,-4.1,-2,53.3,32.98,18.3],[0,0,2.9,50.8,30.48,4.5],[16.32,-3.2,4.5,34.48,24.536,12.5],
 [0,-2.5,0,50.8,-.5,18],[-2.5,-4.1,0,53.3,32.98,15.5]
]
function mesh(dir,name){
 const i=names.indexOf(name)
 assert(i>=0)
 const file=path.join(dir,name+'.stl'),stat=fs.lstatSync(file)
 assert(stat.isFile()&&stat.size<=2*1024*1024,'Expected a small ASCII STL')
 const bytes=fs.readFileSync(file),lines=bytes.toString('utf8').trim().split(/\r?\n/).map(l=>l.trim())
 assert(/^solid\b/.test(lines.shift())&&/^endsolid\b/.test(lines.pop()),name+' must be an ASCII STL')
 assert(lines.length&&lines.length%7===0&&lines.length<=7*6000,name+' incomplete facets')
 const points=[],faces=[],seen=new Map(),box=[Infinity,Infinity,Infinity,-Infinity,-Infinity,-Infinity]
 for(let k=0;k<lines.length;k+=7){
  assert(lines[k].startsWith('facet normal ')&&lines[k+1]==='outer loop'&&lines[k+5]==='endloop'&&lines[k+6]==='endfacet','Unknown STL structure')
  for(let j=2;j<=4;j++){
   const fields=lines[k+j].split(/\s+/)
   assert(fields.shift()==='vertex'&&fields.length===3,'Invalid vertex')
   const xyz=fields.map(Number),key=xyz.join()
   if(!seen.has(key)){
    for(let a=0;a<3;a++){
     assert(Number.isFinite(xyz[a]))
     box[a]=Math.min(box[a],xyz[a]);box[a+3]=Math.max(box[a+3],xyz[a])
    }
    seen.set(key,points.length/3)
    points.push(...xyz)
   }
   faces.push(seen.get(key))
  }
 }
 assert(box.every((x,k)=>Math.abs(x-bounds[i][k])<.00005),name+' is outside the default Twin frame')
 if(name==='panel'||name==='interfaces'){
  const expected=name==='panel'
   ? [[0,15.86,24.94,25.86,34.94,50.8],[-2.5,-.5],[0,4,13,18]]
   : [[16.32,24.30,24.32,26.48,26.50,34.48],[-3.2,8.08,9.754,16.154,18.136,24.536],[4.5,6.5,12.5]]
  for(let a=0;a<3;a++){
   const cuts=[...new Set(points.filter((_,j)=>j%3===a).map(x=>Number(x.toFixed(4))))].sort((x,y)=>x-y)
   assert.deepEqual(cuts,expected[a],'Viewer targets Twin P1 geometry only')
  }
 }
 return {name,points,faces,sha256:crypto.createHash('sha256').update(bytes).digest('hex')}
}
function read(dir,evidenceFile=path.join(__dirname,'native','Twin','evidence.json')){
 const models=names.map(n=>mesh(dir,n))
 const run=JSON.parse(fs.readFileSync(evidenceFile,'utf8')).runs[0]
 assert.deepEqual(run.placements,[['J1',800,-1000,1,0],['J2',1200,-1000,1,0],['R1',1000,-360,1,0],['R2',1000,-690,1,0]])
 assert.equal(run.tracks.length,16);assert.equal(run.pads.length,9)
 const trace=run.tracks.map(([n,x,y,X,Y,w])=>{
  assert(['VIN','TAP','GND'].includes(n)&&[x,y,X,Y].every(v=>Number.isInteger(v)&&Math.abs(v)<=2000)&&w===12)
  return [n,x,y,X,Y,w]
 })
 const pads=run.pads.map(([pin,n,x,y])=>{
  assert(['VIN','TAP','GND'].includes(n)&&[x,y].every(v=>Number.isInteger(v)&&Math.abs(v)<=2000))
  return [n,x,y,x===1000?29:35,x===1000?15:20]
 })
 return {models,trace,pads}
}

// Orthographic projection with per-pixel z-buffer. Model coordinates are mm.
// The extra surface graphics are not additional solid geometry.
function projector(data){
 const colors=[[57,103,143],[25,158,128],[242,166,76],[76,196,216],[157,193,217]]
 const copper={VIN:[255,186,91],TAP:[149,227,255],GND:[138,252,204]}
 const models=data.models.map((m,i)=>({...m,owner:i,color:colors[i]}))
 const artwork={}
 function art(n,color){
  if(!artwork[n]){
   const m={name:n,points:[],faces:[],owner:1,color,ink:true}
   artwork[n]=m;models.push(m)
  }
  return artwork[n]
 }
 function vertex(m,x,y,h){
  // Native coordinates start at the rear left. The carrier's front is Y=0.
  m.points.push(x*.0254,30.48+y*.0254,4.5+h)
  return m.points.length/3-1
 }
 function disc(m,x,y,r,h){
  const k=vertex(m,x,y,h),count=24
  for(let j=0;j<count;j++){
   const a=j*Math.PI*2/count
   vertex(m,x+r*Math.cos(a),y+r*Math.sin(a),h)
   m.faces.push(k,k+j+1,k+(j+1)%count+1)
  }
 }
 for(const [n,x,y,X,Y,w] of data.trace){
  const m=art(n,copper[n]),a=Math.atan2(Y-y,X-x),u=w/2*Math.sin(a),v=w/2*Math.cos(a)
  const k=vertex(m,x+u,y-v,.001)
  vertex(m,X+u,Y-v,.001);vertex(m,X-u,Y+v,.001);vertex(m,x-u,y+v,.001)
  m.faces.push(k,k+1,k+2,k,k+2,k+3)
  disc(m,x,y,w/2,.001);disc(m,X,Y,w/2,.001)
 }
 for(const [,x,y,r,bore] of data.pads){
  disc(art('pads',[255,213,130]),x,y,r,.002)
  disc(art('drills',[8,26,35]),x,y,bore,.003)
 }
 // A thought experiment, not a proposed assembly. Project the overlap of
 // the translated boxes and window edges onto the front faces in red.
 for(const [edge,right] of [[24.94,24.32],[34.94,34.48]]){
  const left=edge-.50-.274
  const points=[left,-3.201,4.5,right,-3.201,4.5,right,-3.201,12.5,left,-3.201,12.5]
  models.push({owner:2,points,faces:[0,1,2,0,2,3],color:[255,75,93],alert:true})
 }
 // Calculate normals from the real winding. Do not depend on rounded STL normals.
 for(const m of models){
  const p=m.points,f=m.faces,n=[]
  for(let t=0;t<f.length;t+=3){
   const a=3*f[t],b=3*f[t+1],c=3*f[t+2]
   const ux=p[b]-p[a],uy=p[b+1]-p[a+1],uz=p[b+2]-p[a+2]
   const vx=p[c]-p[a],vy=p[c+1]-p[a+1],vz=p[c+2]-p[a+2]
   const x=uy*vz-uz*vy,y=uz*vx-ux*vz,z=ux*vy-uy*vx,r=Math.hypot(x,y,z)||1
   n.push(x/r,y/r,z/r)
  }
  m.normals=n
  m.projected=new Float64Array(p.length)
 }
 let depth,owner,pixelCount=0
 function frame(image,state){
  const {width:w,height:h,data:rgba}=image
  const {yaw,pitch,lift,show,ink,zoom}=state
  const count=w*h
  if(count!==pixelCount){
   pixelCount=count
   depth=new Float64Array(count)
   owner=new Int8Array(count)
  }
  depth.fill(-Infinity);owner.fill(-1);rgba.fill(0)
  const a=yaw*Math.PI/180,b=pitch*Math.PI/180,C=Math.cos(a),S=Math.sin(a),T=Math.sin(b),F=Math.cos(b)
  const loose=state.loose&&lift===0
  const active=models.filter(m=>show[m.owner]&&(!m.ink||ink)&&(!m.alert||(loose&&show[3])))
  let xMin=Infinity,xMax=-Infinity,yMin=Infinity,yMax=-Infinity
  const off=loose ? .274 : 0
  const shifts=[[0,0,0],[off,0,lift],[off,0,lift],[loose?-.5:0,-lift,lift],[0,0,4.8+2*lift]]
  for(const m of active){
   const pts=m.points,p=m.projected,[dx,dy,dz]=shifts[m.owner]
   for(let i=0;i<pts.length;i+=3){
    const x=pts[i]+dx,y=pts[i+1]+dy,z=pts[i+2]+dz
    const u=C*x+S*y,v=S*x-C*y
    const row=T*v-F*z
    p[i]=u;p[i+1]=row;p[i+2]=F*v+T*z
    if(u<xMin)xMin=u;if(u>xMax)xMax=u
    if(row<yMin)yMin=row;if(row>yMax)yMax=row
   }
  }
  if(!active.length)return {scale:0}
  const scale=Math.min(w*.90/(xMax-xMin),h*.88/(yMax-yMin))*zoom
  const tx=(w-(xMax+xMin)*scale)/2,ty=(h-(yMax+yMin)*scale)/2
  for(const m of active){
   const p=m.projected,f=m.faces,n=m.normals,col=m.color
   for(let i=0;i<p.length;i+=3){p[i]=tx+p[i]*scale;p[i+1]=ty+p[i+1]*scale}
   for(let i=0;i<f.length;i+=3){
    const k=3*f[i],q=3*f[i+1],r=3*f[i+2]
    const x=p[k],y=p[k+1],z=p[k+2],u=p[q]-x,v=p[q+1]-y,s=p[r]-x,t=p[r+1]-y
    const det=u*t-v*s
    if(det>=-1e-10)continue
    const x0=Math.max(0,Math.ceil(Math.min(x,p[q],p[r])-.5)),x1=Math.min(w-1,Math.floor(Math.max(x,p[q],p[r])-.5))
    const y0=Math.max(0,Math.ceil(Math.min(y,p[q+1],p[r+1])-.5)),y1=Math.min(h-1,Math.floor(Math.max(y,p[q+1],p[r+1])-.5))
    if(x0>x1||y0>y1)continue
    const nx=C*n[i]+S*n[i+1],vv=S*n[i]-C*n[i+1],ny=T*vv-F*n[i+2],nz=F*vv+T*n[i+2]
    const shine=(m.ink||m.alert)?1:.54+.50*Math.max(0,-.38*nx-.74*ny+.55*nz)+.09*n[i+2]
    const red=col[0]*shine,green=col[1]*shine,blue=col[2]*shine
    const da=t/det,db=-v/det,dz1=p[q+2]-z,dz2=p[r+2]-z
    for(let iy=y0;iy<=y1;iy++){
     let A=((x0+.5-x)*t-(iy+.5-y)*s)/det,B=(u*(iy+.5-y)-v*(x0+.5-x))/det
     for(let ix=x0,j=iy*w+x0;ix<=x1;ix++,j++,A+=da,B+=db){
      if(A< -1e-8||B< -1e-8||A+B>1.00000001)continue
      const d=z+A*dz1+B*dz2
      if(d<=depth[j])continue
      depth[j]=d;owner[j]=m.owner
      const o=j*4
      rgba[o]=red;rgba[o+1]=green;rgba[o+2]=blue;rgba[o+3]=255
     }
    }
   }
  }
  // Screen-space silhouette and contact edges only. The geometry stays unchanged.
  const limit=Math.max(.38,3/scale)
  for(let j=w;j<count-w;j++){
   if(owner[j]<0)continue
   const d=depth[j]
   if(d-depth[j-1]>limit||d-depth[j-w]>limit||d-depth[j+1]>limit||d-depth[j+w]>limit){
    const o=j*4;rgba[o]=rgba[o]*.55+89;rgba[o+1]=rgba[o+1]*.55+104;rgba[o+2]=rgba[o+2]*.55+114
   }
  }
  return {scale,tx,ty}
 }
 return {frame}
}
function mount(data){
 const by=id=>document.getElementById(id)
 const view=by('view'),ctx=view.getContext('2d'),engine=projector(data)
 const presets=[
  [-28,22,21,[1,1,1,1,1],'面板沿负 Y 方向移出。观察两只接口与窗口的相对位置。'],
  [32,26,0,[1,1,1,1,1],'从前方观察合装状态。可隐藏上盖，查看接口与板的位置。'],
  [0,0,0,[1,1,1,1,1],'左为 J1，右为 J2。橙色区域是器件包络，中间蓝绿色的窄条是面板中肋。'],
  [-22,54,0,[1,1,1,1,0],'去掉上盖，检查板角的四个安装孔如何对准底座定位柱。'],
  [0,90,0,[0,1,0,0,0],'顶视图下方为前侧。J1、J2 中心距 10.16 mm，16 段铜线按网络着色。'],
  [0,0,0,[1,1,1,1,1],'松放反例']
 ]
 const parts=data.models.map(m=>by(m.name))
 const buttons=presets.map((_,i)=>by('pose'+i))
 const slider=by('lift'),ink=by('ink'),zoom=by('zoom')
 const state={yaw:0,pitch:0,lift:0,show:[],ink:true,zoom:1}
 let buffer,pending=false,timer,fast=false,drag=null
 function draw(){
  pending=false
  const w=view.clientWidth,h=view.clientHeight
  if(w*h===0)return
  const ratio=Math.min(fast?1:Math.max(1.8,window.devicePixelRatio||1),Math.sqrt((fast?600000:2100000)/(w*h)))
  const ww=Math.max(1,Math.round(w*ratio)),hh=Math.max(1,Math.round(h*ratio))
  if(!buffer||ww!==buffer.width||hh!==buffer.height){
   view.width=ww;view.height=hh
   buffer=ctx.createImageData(ww,hh)
  }
  const {scale}=engine.frame(buffer,state)
  ctx.putImageData(buffer,0,0)
  by('empty').hidden=scale>0
  by('bar').hidden=!scale
  const length=scale*w/ww
  const size=length>16?5:10
  by('bar').style.width=length*size+'px'
  by('barLabel').textContent=size+' mm'
 }
 function render(quick=false){
  clearTimeout(timer)
  fast=quick
  if(!pending){pending=true;requestAnimationFrame(draw)}
  if(quick)timer=setTimeout(()=>render(),140)
 }
 function sync(quick=false){
  const s=state
  s.lift=Number(slider.value);s.show=parts.map(el=>el.checked);s.ink=ink.checked;s.zoom=Number(zoom.value)/100
  s.yaw=((s.yaw+180)%360+360)%360-180
  s.pitch=Math.max(-90,Math.min(90,s.pitch))
  ink.disabled=!s.show[1]
  by('distance').textContent=s.lift.toFixed(1)+' mm'
  by('magnification').textContent=zoom.value+'%'
  by('angles').textContent='方位 '+Math.round(s.yaw)+'°　仰角 '+Math.round(s.pitch)+'°'
  const pose=presets.findIndex(([a,b,l,list],i)=>(i===5)===s.loose&&s.yaw===a&&s.pitch===b&&s.lift===l&&list.every((v,j)=>Boolean(v)===s.show[j]))
  buttons.forEach((btn,i)=>btn.setAttribute('aria-pressed',String(pose===i)))
  by('hint').textContent=s.loose?'反例假设板向右移 0.274 mm，面板向左移 0.500 mm。红色投影标出窗口右侧的干涉，J1 为 0.154 mm，J2 为 0.314 mm。选择正视恢复对中。':pose===4&&!s.ink?'仅显示板坯与四个安装孔。勾选顶层走线可读出各网络。':pose>=0?presets[pose][4]:'自定义视图。选择预设视角可重置显隐、角度、分解距离和缩放。'
  by('hint').setAttribute('data-loose',String(s.loose))
  by('numbers').hidden=s.loose
  by('counter').hidden=!s.loose
  render(quick)
 }
 function preset(i){
  const [yaw,pitch,lift,show]=presets[i]
  Object.assign(state,{yaw,pitch,loose:i===5})
  slider.disabled=state.loose
  slider.value=String(lift);zoom.value=state.loose?'195':'100';ink.checked=true
  parts.forEach((el,k)=>{el.checked=Boolean(show[k])})
  sync()
 }
 buttons.forEach((btn,i)=>{btn.onclick=()=>preset(i)})
 for(const el of parts.concat(ink))el.onchange=()=>sync()
 for(const el of [slider,zoom])el.oninput=()=>sync(true)
 view.onpointerdown=e=>{
  if(drag||e.button!==0)return
  view.focus({preventScroll:true})
  view.setPointerCapture(e.pointerId)
  drag={id:e.pointerId,x:e.clientX,y:e.clientY,a:state.yaw,b:state.pitch}
 }
 view.onpointermove=e=>{
  if(!drag||drag.id!==e.pointerId)return
  state.yaw=drag.a-(e.clientX-drag.x)*.45
  state.pitch=drag.b+(e.clientY-drag.y)*.45
  sync(true)
 }
 view.onpointerup=view.onpointercancel=view.onlostpointercapture=e=>{
  if(drag&&drag.id===e.pointerId){drag=null;render()}
 }
 view.onkeydown=e=>{
  const step=e.shiftKey?15:5
  if(e.key==='ArrowRight')state.yaw-=step
  else if(e.key==='ArrowLeft')state.yaw+=step
  else if(e.key==='ArrowUp')state.pitch+=step
  else if(e.key==='ArrowDown')state.pitch-=step
  else if(e.key==='Home'){e.preventDefault();preset(0);return}
  else return
  e.preventDefault();sync(true)
 }
 by('stats').textContent=data.models.length+' 份 STL　/　'+data.models.reduce((a,m)=>a+m.faces.length/3,0)+' 个三角面'
 by('files').textContent=data.models.map(m=>m.name+'.stl  ·  '+m.faces.length/3+' 面\n'+m.sha256).join('\n\n')
 if(typeof ResizeObserver!=='undefined')new ResizeObserver(()=>render()).observe(view)
 else window.addEventListener('resize',()=>render())
 preset(0)
}

function html(data){
 const script=[projector.toString(),mount.toString(),'mount('+JSON.stringify(data)+')'].join('\n').replace(/\r\n?/g,'\n')
 assert(!/<\/script/i.test(script))
 const hash=crypto.createHash('sha256').update(script).digest('base64')
 const page=`<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'sha256-@@HASH@@'; style-src 'unsafe-inline'; img-src data:; object-src 'none'; base-uri 'none'; form-action 'none'">
<title>Twin 双接口试装 · 默认 P1 三维分解图</title>
<style>
*{box-sizing:border-box}
:root{color-scheme:dark;--bg:#081522;--line:#274151;--pale:#abc2ce;--panel:#102331;--sea:#73f1c7}
body{margin:0;background:var(--bg);color:#f0f6f7;font:15px/1.55 "Segoe UI","Microsoft YaHei",sans-serif;font-variant-numeric:tabular-nums}
nav,main,footer{width:min(94%,1360px);margin:auto}
nav,footer,.row,.toolbar,.legend{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap}
nav{padding:14px 0;border-bottom:1px solid var(--line);color:var(--pale);font-size:13px}
.logo{display:inline-flex;gap:11px;align-items:center;color:var(--sea);letter-spacing:.1em;font-weight:750}
.logo svg{width:34px;height:27px}
h1,h2,p{margin:0}h1{font-size:clamp(23px,2.35vw,36px);letter-spacing:.015em;line-height:1.4}h2{font-size:17px}
header{margin:20px auto 17px}header p{color:var(--pale);margin-top:5px;font-size:14px}
.layout{display:grid;grid-template-columns:minmax(0,1fr) 305px;gap:16px;align-items:stretch}
.visual,aside{border:1px solid var(--line);border-radius:12px;background:var(--panel);overflow:hidden}
.visual{display:flex;flex-direction:column;background-color:#0a202d;background-image:linear-gradient(#1c394649 1px,transparent 1px),linear-gradient(90deg,#1c394649 1px,transparent 1px);background-size:22px 22px}
.toolbar{padding:14px 16px 0;gap:7px;justify-content:flex-start}
button{font:inherit;font-size:14px;color:inherit;border:1px solid #385263;background:#102331;border-radius:7px;padding:7px 15px;cursor:pointer}
button:hover{border-color:var(--sea)}
button[aria-pressed=true]{color:#071d22;background:var(--sea);border-color:var(--sea);font-weight:650}
:focus-visible{outline:2px solid var(--sea);outline-offset:3px}
#view{position:absolute;inset:0;display:block;touch-action:none;cursor:grab;width:100%;height:100%;outline-offset:-4px}
#view:active{cursor:grabbing}
#screen{flex:1;position:relative;min-height:clamp(416px,56vh,682px)}
#empty{position:absolute;top:45%;width:100%;text-align:center;color:var(--pale);pointer-events:none}
#bar{position:absolute;bottom:16px;left:18px;border:solid var(--sea);border-width:0 1px 2px;height:7px;font-size:11px;line-height:0;white-space:nowrap;text-align:center;color:var(--sea);pointer-events:none;text-shadow:0 1px 3px #000}
#bar span{position:relative;top:-9px}
#angles{margin-left:auto;color:var(--pale);font-size:13px}
#hint{background:#152f3c;padding:11px 17px;font-size:14px}
#hint[data-loose=true],#pose5[aria-pressed=true]{background:#482332;color:#ffccca;border-color:#ff7682}
#pose5[aria-pressed=false],#counter b{color:#ff9395}
[hidden]{display:none!important}
aside{padding:16px 18px}
hr{margin:14px 0;border:none;border-top:1px solid var(--line)}
small,details,footer{color:var(--pale);font-size:13px}
label{display:flex;align-items:center;gap:9px;font-size:14px;cursor:pointer}
output{color:var(--sea);font-weight:600}
input{accent-color:var(--sea);cursor:pointer}
input[type=range]{width:100%;margin:5px 0 7px;height:18px}
input[type=checkbox]{width:17px;height:17px;margin:0}
.parts{display:grid;gap:8px;margin-top:10px}
.parts b{margin-left:auto;min-width:14px;height:11px;border-radius:3px;background:var(--c)}
.legend{justify-content:flex-start;gap:13px;font-size:12px;margin:2px 0 0 26px;font-weight:600;letter-spacing:.05em}
aside p{font-size:13px;color:var(--pale)}
.values{display:grid;grid-template-columns:repeat(4,1fr);margin:16px 0;background:var(--panel);border-radius:12px;border:1px solid var(--line)}
.values div{padding:12px 18px;border-right:1px solid var(--line)}
.values div:last-child{border-right:0}
.values span{color:var(--pale);display:block;font-size:13px}
.values b{font-size:clamp(17px,1.7vw,24px);white-space:nowrap}
.highlight{color:var(--sea)}
details{padding:0 0 14px}
summary{cursor:pointer;color:#f0f6f7;font-size:15px}
details p{margin:9px 0;max-width:105ch}
pre{white-space:pre-wrap;overflow-wrap:anywhere;font:12px/1.6 Consolas,monospace}
footer{padding:14px 0 24px;border-top:1px solid var(--line)}
@media(max-width:980px){.layout{grid-template-columns:minmax(0,1fr) 265px;gap:10px}.toolbar{padding:12px 10px 0}.toolbar button{padding:7px 10px}.values div{padding:10px}}
@media(max-width:800px){.layout{display:block}.tagline{display:none}header{margin:15px 0}.visual{margin-bottom:12px}#screen{min-height:clamp(295px,91vw,458px)}.toolbar{gap:5px}.toolbar button{flex:1;padding:7px 4px;font-size:13px;white-space:nowrap}#angles{width:100%;margin:2px 0 0 6px;font-size:12px}.parts{grid-template-columns:repeat(2,minmax(0,1fr));gap:12px 18px}.parts label{font-size:13px}.values{grid-template-columns:repeat(2,1fr)}.values div:nth-child(2){border-right:none}.values div:nth-child(n+3){border-top:1px solid var(--line)}.legend{margin-top:10px}.values span{font-size:12px}#hint{font-size:13px;min-height:63px}}
</style>
</head>
<body>
<nav><span class="logo"><svg aria-hidden="true" viewBox="0 0 36 28" fill="none" stroke="currentColor" stroke-width="2"><rect x="1" y="1" width="34" height="26" rx="4"/><path d="M7 8H15V20H7ZM21 8H29V20H21Z"/></svg>BOARD / CASE</span><span class="tagline">嘉立创EDA 自绘封装与板壳协同检查 Agent</span><span>TWIN　/　默认 P1</span></nav>
<main>
<header><h1>双接口如何穿过同一块面板？</h1><p>拖动模型旋转，拉动滑块合拢各部件。切到正视图，看清 J1 和 J2 之间保留的中肋。</p></header>
<div class="layout">
<section class="visual" aria-label="三维试装视图">
<div class="toolbar" role="group" aria-label="视图预设">
<button id="pose0">分解</button><button id="pose1">合装</button><button id="pose2">正视</button><button id="pose3">开盖</button><button id="pose4">裸板</button><button id="pose5">松放反例</button><span id="angles"></span>
</div>
<div id="screen">
<canvas id="view" tabindex="0" aria-label="Twin 三维模型，拖动或方向键旋转，Home 键复位" aria-describedby="hint"></canvas>
<div id="bar" hidden><span id="barLabel"></span></div><span id="empty" hidden>所有部件已隐藏，选择一个预设视图恢复显示。</span>
<noscript>浏览本地三维模型需要启用 JavaScript。</noscript>
</div>
<div id="hint" role="status"></div>
</section>
<aside>
<h2>调整视图</h2>
<div style="margin-top:10px"><label class="row" for="lift">分解距离<output id="distance"></output></label>
<input id="lift" type="range" min="0" max="21" step="0.1" value="21">
<label class="row" for="zoom">缩放<output id="magnification"></output></label>
<input id="zoom" type="range" min="60" max="230" step="5" value="100"></div>
<p>方向键旋转，按住 Shift 加快。Home 键恢复分解视图。</p>
<hr>
<h2>显示部件</h2>
<div class="parts">
<label><input id="lid" type="checkbox" checked>上盖<b style="--c:#9dc1d9"></b></label>
<label><input id="interfaces" type="checkbox" checked>器件包络<b style="--c:#f2a64c"></b></label>
<label><input id="pcb" type="checkbox" checked>电路板<b style="--c:#199e80"></b></label>
<label><input id="panel" type="checkbox" checked>前面板<b style="--c:#4cc4d8"></b></label>
<label><input id="base" type="checkbox" checked>底座<b style="--c:#39678f"></b></label>
<label><input id="ink" type="checkbox" checked>顶层走线与焊盘</label>
</div>
<div class="legend"><span style="color:#ffba5b">VIN</span><span style="color:#95e3ff">TAP</span><span style="color:#8afccc">GND</span></div>
<hr>
<p><strong class="highlight">仅供教学试装</strong>　默认 P1 要求外部夹具定位。选择松放反例，观察失去夹具后的干涉风险。此页不随二维实验台的设置变化。</p>
</aside>
</div>
<section class="values" id="numbers" aria-label="默认 P1 夹具定位教学尺寸">
<div><span>单窗宽 × 高</span><b>9.08 × 9.00</b> <small>mm</small></div>
<div><span>名义中肋</span><b>0.92</b> <small>mm</small></div>
<div><span>最坏中肋</span><b class="highlight">0.82</b> <small>mm</small></div>
<div><span>夹具定位最小侧隙</span><b class="highlight">0.31</b> <small>mm</small></div>
</section>
<section class="values" id="counter" hidden aria-label="松放假设的干涉量">
<div><span>板向右</span><b>0.274</b> <small>mm</small></div>
<div><span>面板向左</span><b>0.500</b> <small>mm</small></div>
<div><span>J1 右侧干涉</span><b>0.154</b> <small>mm</small></div>
<div><span>J2 右侧干涉</span><b>0.314</b> <small>mm</small></div>
</section>
<details>
<summary>尺寸、坐标与试装边界</summary>
<p>尺寸取自默认 P1 夹具定位方案。板宽 50.80 mm，深 30.48 mm，厚 1.60 mm。模型原点在板前侧左下角的底座内底平面，X 向右，Y 向后，Z 向上。J1 与 J2 的横坐标为 20.32、30.48 mm，窗口中心为 20.40、30.40 mm。</p>
<p>两个接口包络各宽 8.00 mm。名义中肋是 10.00 − 9.08 = 0.92 mm。按默认预算，两侧加工各侵占 0.05 mm，最坏中肋为 0.82 mm，下限为 0.80 mm。夹具将横向漂移约束到 0.10 mm 时，最小侧隙为 0.46 − 0.10 − 0.05 = 0.31 mm。三维视图显示名义几何。</p>
<p>松放反例用板孔与定位柱的半径差 0.274 mm，加上面板单侧间隙 0.500 mm，构造相对位移 0.774 mm。J1、J2 右侧名义间隙分别是 0.62 和 0.46 mm，相减得到 0.154 和 0.314 mm 的重叠量。红色标记把重叠区投影到器件正面。实际运动可能提前被阻挡，这个假设位置仅用于揭示风险。未另加夹具漂移或加工偏差。</p>
<p>走线与 9 个焊盘孔标记按原生 PCB 读回坐标叠加，仅用于定位。板坯 STL 只开了四个安装孔。橙色器件采用教学包络，实际突出量和插拔空间仍需实测。</p>
<p>底座固定。电路板、器件和面板同步抬高，面板再等距向前移出，上盖抬高双倍距离。上盖单件的 Z 坐标已按源模型恢复 4.80 mm。视图自动适配当前可见部件，比例尺随之调整。未模拟真实装配路径、结构强度或动态干涉。</p>
</details>
<details><summary>五个原始 ASCII STL 的 SHA-256 摘要</summary><pre id="files"></pre></details>
</main>
<footer><span id="stats"></span><span>正交投影　/　离线单文件　/　教学样件</span></footer>
<script>@@CODE@@</script>
</body>
</html>`
 return page.replace('@@HASH@@',hash).replace('@@CODE@@',()=>script).replace(/\r\n?/g,'\n')+'\n'
}
module.exports={read,mesh,projector,html}
if(require.main===module){
 const [dir,out,evidence]=process.argv.slice(2)
 assert(dir&&out,'Usage: node explosion.js <Twin P1 ASCII STL directory> <new.html> [native/Twin/evidence.json]')
 fs.writeFileSync(out,html(read(dir,evidence)),{flag:'wx'})
}

