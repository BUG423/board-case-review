'use strict'
// Exercise the published page offline with a small DOM stub, actual STL
// triangles and a real colour/depth buffer. No package install or browser.
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm')
const crypto=require('node:crypto'),assert=require('node:assert/strict')
const {test}=require('node:test')
const {html,read,projector}=require('./explosion')
const data=read(path.join(__dirname,'evidence','Twin-P1'))
const actual=fs.readFileSync(path.join(__dirname,'explosion.html'),'utf8').replace(/\r\n?/g,'\n')
const script=html(data).match(/<script>([\s\S]*?)<\/script>/)[1]

test('The offline page is reproducible from the five published Twin P1 STLs',()=>{
 const verified=require('./evidence/carrier-sections.json')
 assert.equal(verified.ok,true)
 for(const m of data.models){
  assert.equal(verified.views[m.name].stl,m.sha256)
  assert.equal(verified.views[m.name].facets,m.faces.length/3)
 }
 assert.equal(data.models.reduce((n,m)=>n+m.faces.length/3,0),6120)
 assert(actual===html(data),'Rebuild the HTML from the checked-in STL directory')
 assert.equal((actual.match(/<script\b/gi)||[]).length,1)
 const hash=crypto.createHash('sha256').update(script).digest('base64')
 assert(actual.includes("default-src 'none'; script-src 'sha256-"+hash+"'"))
 assert.doesNotMatch(actual,/\s(?:src|href)=|https?:\/\//i)
})

function image(width,height){
 return {width,height,data:new Uint8ClampedArray(width*height*4)}
}
function rgb(img,x,y){
 const p=(Math.floor(y)*img.width+Math.floor(x))*4
 return Array.from(img.data.subarray(p,p+4))
}

test('Front projection restores lid elevation and the loose pose marks both overlaps',()=>{
 const canvas=image(1200,600),renderer=projector(data)
 const pose={yaw:0,pitch:0,lift:0,show:[1,1,1,1,1],ink:true,zoom:1}
 const point=(p,x,z)=>rgb(canvas,p.tx+p.scale*x,p.ty-p.scale*z)
 const a=renderer.frame(canvas,pose)
 assert.equal(point(a,25.4,19.4)[3],255)
 assert.equal(point(a,25.4,20.5)[3],0)
 assert.equal(point(a,25.4,-1.5)[3],255)
 const warm=point(a,20.32,8),cool=point(a,25.4,8)
 assert(warm[0]>warm[2]&&cool[2]>cool[0])
 const b=renderer.frame(canvas,{...pose,loose:true,zoom:1.95})
 const warning=[255,75,93,255]
 for(const [right,wall,gap] of [[24.32,24.94,.154],[34.48,34.94,.314]]){
  const x=right+.274
  assert(Math.abs(x-(wall-.50)-gap)<1e-10)
  assert.deepEqual(point(b,x-gap/2,8),warning)
  assert.notDeepEqual(point(b,x+.10,8),warning)
  assert.notDeepEqual(point(b,x-gap-.10,8),warning)
 }
 const c=renderer.frame(canvas,{...pose,lift:21})
 assert.equal(point(c,25.4,61.3)[3],255)
 assert.equal(point(c,25.4,56)[3],0)
 assert.equal(point(c,25.4,30)[3],255)
})

test('Bare board shows mounting bores, contact markers and native tracks',()=>{
 const canvas=image(1000,620),renderer=projector(data)
 const pose={yaw:0,pitch:90,lift:0,show:[0,1,0,0,0],ink:true,zoom:1}
 const p=renderer.frame(canvas,pose)
 const mm=(x,y)=>rgb(canvas,p.tx+p.scale*x,p.ty-p.scale*y)
 for(const x of [3.81,46.99])for(const y of [3.81,26.67])assert.equal(mm(x,y)[3],0)
 for(const [,x,y] of data.pads)assert.deepEqual(mm(x*.0254,30.48+y*.0254),[8,26,35,255])
 const colors={VIN:[255,186,91,255],TAP:[149,227,255,255],GND:[138,252,204,255]}
 for(const [n,x,y,X,Y] of data.trace){
  if(Math.hypot(x-X,y-Y)>100)assert.deepEqual(mm((x+X)*.0127,30.48+(y+Y)*.0127),colors[n])
 }
 const blank=renderer.frame(canvas,{...pose,show:[0,0,0,0,0]})
 assert.equal(blank.scale,0)
 assert(canvas.data.every(v=>v===0))
})

test('Six presets, pointer orbit, keyboard, zoom, layer switches and empty state',()=>{
 const elements={}
 for(const [,id] of actual.matchAll(/\sid="([\w-]+)"/g)){
  assert(!elements[id])
  elements[id]={style:{},setAttribute(k,v){this[k]=v}}
 }
 const e=elements,v=e.view
 let frames=0
 v.clientWidth=385;v.clientHeight=305;v.focus=()=>{};v.setPointerCapture=()=>{}
 v.getContext=k=>{
  assert.equal(k,'2d')
  return {createImageData:image,putImageData(img){assert.equal(img.data.length,v.width*v.height*4);frames++}}
 }
 const ctx={window:{devicePixelRatio:1,addEventListener(){}},setTimeout(){},clearTimeout(){},
  document:{getElementById:id=>e[id]},requestAnimationFrame:fn=>fn()}
 vm.runInNewContext(script,ctx,{timeout:5000})
 for(let i=0;i<6;i++){
  e['pose'+i].onclick()
  assert.equal(e['pose'+i]['aria-pressed'],'true')
  assert.equal(e.lift.disabled,i===5)
  assert.equal(e.numbers.hidden,i===5)
 }
 e.pose2.onclick()
 assert.equal(e.distance.textContent,'0.0 mm')
 e.lift.value='8.5';e.lift.oninput()
 assert.equal(e.distance.textContent,'8.5 mm')
 e.zoom.value='125';e.zoom.oninput()
 assert.equal(e.magnification.textContent,'125%')
 v.onpointerdown({pointerId:7,button:0,clientX:14,clientY:18})
 v.onpointermove({pointerId:7,clientX:34,clientY:38})
 v.onpointerup({pointerId:7})
 assert.match(e.angles.textContent,/-9°.*9°/)
 v.onkeydown({key:'Home',preventDefault(){}})
 assert.equal(e.pose0['aria-pressed'],'true')
 for(const part of data.models){e[part.name].checked=false;e[part.name].onchange()}
 assert.equal(e.empty.hidden,false)
 assert.equal(e.ink.disabled,true)
 assert(frames>=16)
})
