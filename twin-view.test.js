'use strict'
// Offline DOM simulation of this repository's generated page. No navigation,
// graphics engine, downloaded fixtures, local user files or external packages.
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm')
const assert=require('node:assert/strict'),crypto=require('node:crypto')
const {compile}=require('./twin-view')
const {prepare,sample,fixture,specFor}=require('./panel')
const {solve}=require('./panel-core')
const mesh=require('./panel-mesh')
const lf=s=>s.replace(/\r\n?/g,'\n')
const html=lf(fs.readFileSync(path.join(__dirname,'twin.html'),'utf8'))
assert(html===lf(compile()),'Rebuild twin.html with node twin-view.js')
const scripts=[...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)]
assert.equal(scripts.length,1)
assert.equal(scripts[0][1],'')
const script=scripts[0][2]
const hash=crypto.createHash('sha256').update(script).digest('base64')
const csp=html.match(/<meta http-equiv="Content-Security-Policy" content="([^"]+)"/i)[1]
assert(csp.split(';').map(s=>s.trim()).includes("script-src 'sha256-"+hash+"'"))
assert(csp.includes("default-src 'none'"))
const native=prepare(sample,require(fixture),'Twin UI test')
assert(html.includes(native.pcb.slice(0,12)))

const downloads=new Map(),nodes={}
let focused,frames=0
class Element {
 constructor(tag){
  this.tag=tag;this.children=[];this.attributes={};this.dataset={}
  this.value='';this.checked=false;this.disabled=false
 }
 get valueAsNumber(){return Number(this.value)}
 setAttribute(k,v){this.attributes[k]=String(v)}
 focus(){focused=this}
 append(...items){this.children.push(...items)}
 appendChild(el){this.append(el)}
 remove(){}
 click(){
  if(this.tag==='a')downloads.set(this.download,this.href.bytes)
  else if(!this.disabled)this.onclick()
 }
 replaceChildren(){this.children=[]}
 querySelector(q){
  assert.equal(q,'[aria-pressed=true]')
  return this.children.find(el=>el.attributes['aria-pressed']==='true')
 }
}
for(const [,id] of html.matchAll(/\sid="([A-Za-z0-9-]+)"/g)){
 assert(!nodes[id],'duplicate id '+id)
 nodes[id]=new Element(id)
}
const finite=(...xs)=>assert(xs.every(Number.isFinite),'nonfinite canvas coordinate')
const nothing=()=>{}
const drawing={
 clearRect(...xs){finite(...xs);frames++},beginPath:nothing,closePath:nothing,
 moveTo:finite,lineTo:finite,fill:nothing,stroke:nothing,fillRect:finite,setTransform:finite,
 createLinearGradient(...xs){finite(...xs);return {addColorStop:nothing}},
 fillText(s,x,y){finite(x,y);assert(!/NaN|undefined|Infinity/.test(s))}
}
nodes.art.getContext=k=>{assert.equal(k,'2d');return drawing}
function buttons(k){
 const result={}
 for(const [,tag,name] of html.matchAll(new RegExp('(<button[^>]* data-'+k+'="([^"]+)"[^>]*>)','g'))){
  const el=result[name]=new Element('button')
  el.dataset[k]=name
  el.disabled=/\bdisabled\b/.test(tag)
 }
 return result
}
const presets=buttons('preset'),cad=buttons('cad')
assert.deepEqual(Object.keys(cad).sort(),['scad','stl','svg'])
assert(Object.values(cad).every(b=>b.disabled))
const document={
 getElementById:id=>{assert(nodes[id],id);return nodes[id]},
 createElement:t=>new Element(t),body:new Element('body'),
 querySelectorAll:q=>{
  assert(['[data-cad]','[data-preset]'].includes(q))
  return Object.values(q==='[data-cad]'?cad:presets)
 }
}
class Blob {
 constructor(parts){this.bytes=Buffer.concat(parts.map(p=>Buffer.from(p)))}
}
const URL={createObjectURL:b=>b,revokeObjectURL:nothing}
const page=vm.createContext({document,Blob,URL,setTimeout:f=>f()})
// The only cloned value is a JSON record. Recreate it in the page realm.
vm.runInContext('globalThis.structuredClone=p=>JSON.parse(JSON.stringify(p))',page)
vm.runInContext(script,page,{filename:'twin.html',timeout:5000})
let checks=0,allowed=0
const selected=list=>list.filter(x=>x.attributes['aria-pressed']==='true')
function inspect(key,web,status,active){
 checks++
 downloads.clear()
 nodes.export.click()
 const report=JSON.parse(downloads.get('Twin-review.json').toString())
 const {p,result,view,measurement}=report
 assert.equal(report.pcb,native.pcb)
 assert.deepEqual(report.source,native.source)
 assert(!('assets' in report))
 const expect=structuredClone(native.p)
 expect.step=nodes.fine.checked ? 0.01 : 0.02
 expect.drift=+nodes.drift.value
 expect.recut=nodes.recut.checked
 expect.minWeb=+nodes.rib.value
 if(nodes.lock.checked)for(const s of expect.slots)s.allowShift=false
 assert.deepEqual(p,expect)
 assert.deepEqual(result,solve(expect))
 assert.equal(result.status,status)
 const expected=[result.before,result.separate,...result.plans]
 assert.equal(nodes.plans.children.length,expected.length)
 const pressed=selected(nodes.plans.children)
 assert.equal(pressed.length,1)
 assert.equal(nodes.plans.children.indexOf(pressed[0]),key)
 assert.deepEqual(selected(Object.values(presets)).map(b=>b.dataset.preset),active?[active]:[])
 assert.deepEqual(view,expected[key])
 assert.equal(view.web,web)
 assert.equal(+nodes.net.textContent,web)
 assert.equal(parseFloat(nodes.move.textContent),view.shift)
 assert.equal(parseFloat(nodes.widen.textContent),view.growth)
 assert.equal(parseFloat(nodes.minSide.textContent),Math.min(...view.moves.flatMap(m=>[m.left,m.right])))
 assert(nodes.count.textContent.includes(result.counts.accepted+' / '+result.counts.pairs))
 assert(nodes.art.attributes['aria-label'].includes('净肋 '+nodes.net.textContent+' mm'))
 for(const [i,m] of view.moves.entries()){
  const txt=nodes['j'+(i+1)].textContent
  assert(txt.includes(m.ref+' 中心 '))
  assert.deepEqual(txt.match(/\d+\.\d+/g).map(Number),[m.center,m.width])
 }
 assert.equal(nodes.status.className,view.safe?'yes':'no')
 const release=key>=2&&view.safe&&status==='PASS'
 for(const b of Object.values(cad)){
  assert.equal(b.disabled,!release)
  b.onclick() // Also exercise the guard behind the disabled button.
 }
 if(!release){
  assert.equal(measurement,null)
  assert.equal(downloads.size,1,'Stale CAD export')
 }else{
  allowed++
  assert.equal(downloads.size,4)
  const spec=specFor(p,view),assets=mesh.build(spec)
  for(const ext of Object.keys(cad)){
   assert(downloads.get('Twin-panel.'+ext).equals(Buffer.from(assets[ext])),ext)
  }
  const proof=mesh.inspect(downloads.get('Twin-panel.stl'),spec)
  assert(proof.ok)
  assert.deepEqual(proof,measurement)
  assert.equal(Math.round((proof.web-2*p.edgeError)*1000),Math.round(web*1000))
 }
 return report
}
function choose(i){
 nodes.plans.children[i].click()
 assert.equal(focused,nodes.plans.children[i])
}
function input(id,value){
 nodes[id][typeof value==='boolean'?'checked':'value']=value
 nodes[id].oninput()
}
inspect(1,.34,'PASS','new')
choose(0);inspect(0,.86,'PASS','new')
choose(2);inspect(2,.82,'PASS','new')
choose(3);const second=inspect(3,1.14,'PASS','new')
nodes.mode.click()
assert.deepEqual(inspect(3,1.14,'PASS','new'),second)
nodes.mode.click()
choose(1);inspect(1,.34,'PASS','new')
presets.used.click()
assert.equal(inspect(1,.34,'REVIEW','used').result.issues[0].best,.74)
input('rib','.74')
inspect(2,.74,'PASS')
input('rib','.75')
inspect(1,.34,'REVIEW')
presets.loose.click()
assert.equal(inspect(1,-.02,'REVIEW','loose').result.issues[0].best,.78)
presets.fine.click()
inspect(2,.8,'PASS','fine')
input('lock',true);inspect(1,0,'REVIEW')
input('recut',true);inspect(1,0,'REVIEW')
input('lock',false);inspect(1,0,'REVIEW')
input('recut',false);inspect(2,.8,'PASS','fine')
input('fine',false);inspect(1,-.02,'REVIEW','loose')
input('drift','.270');inspect(2,.82,'PASS')
input('drift','.271');inspect(1,-.02,'REVIEW')
input('rib','1.40');inspect(1,-.02,'REVIEW')
presets.new.click();inspect(1,.34,'PASS','new')
const recorded=JSON.parse(fs.readFileSync(path.join(__dirname,'evidence/twin.json'),'utf8'))
const traceKeys=[...html.matchAll(/<option value="(T\d+)"/g)].map(m=>m[1])
assert.deepEqual(traceKeys,recorded.tasks.map(t=>t.key))
for(const [i,key] of traceKeys.entries()){
 nodes.trace.value=key
 nodes.trace.onchange()
 const row=recorded.results[i]
 assert.equal(nodes.brief.textContent,recorded.tasks[i].brief)
 assert(nodes.decision.textContent.includes(row.selected))
 assert(!nodes.export.disabled)
 downloads.clear()
 nodes.export.click()
 const report=JSON.parse(downloads.get('Twin-review.json').toString())
 if(row.choice==='HOLD'){
  assert.equal(report.result.status,'REVIEW')
  assert(Object.values(cad).every(b=>b.disabled))
 }else{
  assert.equal(report.view.web,row.web)
  assert.equal(report.measurement.web,row.stlWeb)
  assert(Object.values(cad).every(b=>!b.disabled))
 }
}
// A missing input event must not download the previous layout.
downloads.clear()
nodes.rib.value='0.90'
cad.stl.onclick()
assert.equal(downloads.size,0)
assert.equal(nodes.trace.value,'')
presets.new.click();choose(2)
const inspectSTL=page.PanelMesh.inspect
page.PanelMesh.inspect=()=>{throw Error('simulated mesh failure')}
input('rib','0.90')
assert.equal(nodes.status.textContent,'复算失败')
assert(nodes.export.disabled&&nodes.art.hidden&&Object.values(cad).every(b=>b.disabled))
nodes.export.onclick()
cad.stl.onclick()
assert.equal(downloads.size,0)
page.PanelMesh.inspect=inspectSTL
presets.new.click();choose(2);inspect(2,.82,'PASS','new')
assert(frames>=checks)
console.log(JSON.stringify({csp:true,states:checks,cadEnabled:allowed,cadBlocked:checks-allowed}))
