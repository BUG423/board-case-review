'use strict'
// Independent end-point oracle. Run from the repository root with Node >= 22.
// No calls to the production rounding, ranking or validation functions.
const assert = require('node:assert/strict')
const test = require('node:test')
const {solve}=require('./panel-core')
const sample=require('./cases/twin.json')
const U=x=>Math.round(x*1000)
const mm=x=>x/2000
function measures(p,s,center2,width2) {
 const leftCut=center2-width2/2, rightCut=center2+width2/2
 const leftBody=2*U(s.x)-U(s.body), rightBody=2*U(s.x)+U(s.body)
 // Over all four signed side tolerance extremes, drift and cut move in opposing directions.
 const e=2*U(p.edgeError), d=2*U(p.drift),g=2*U(s.margin)
 let left=Infinity,right=Infinity,edge=Infinity
 for(const offset of [-d,d]) for(const cutLeft of [leftCut-e,leftCut+e]) for(const cutRight of [rightCut-e,rightCut+e]){
   left=Math.min(left,leftBody+offset-cutLeft)
   right=Math.min(right,cutRight-rightBody-offset)
   edge=Math.min(edge,cutLeft,2*U(p.width)-cutRight)
 }
 const shift=Math.abs(center2-2*U(s.center)), growth=width2-2*U(s.width)
 const enough=left>=g&&right>=g&&edge>=2*U(p.minWeb)&&width2+2*e<=2*U(s.maxWidth)
 return {ref:s.ref,center2,width2,leftCut,rightCut,shift,growth,left,right,edge,enough}
}
function allSlot(p,s){
 const out=[]
 const max=s.allowShift?U(s.maxShift):0
 const minw=U(s.width),maxw=s.allowWiden?U(s.maxWidth):minw
 // Enumerate all allowed grid widths, including widths dominated at the same centre.
 for(let offset=-Math.floor(max/U(p.step))*U(p.step);offset<=max;offset+=U(p.step)){
  for(let w=minw;w<=maxw;w+=2*U(p.step)){
    const width2=2*w,center2=2*(U(s.center)+offset)
    if(p.recut&&(offset!==0||w!==minw)){
      const worstLeft=center2-w+2*U(p.edgeError),worstRight=center2+w-2*U(p.edgeError)
      if(worstLeft>2*U(s.center)-minw||worstRight<2*U(s.center)+minw)continue
    }
    const m=measures(p,s,center2,width2)
    if(m.enough)out.push(m)
  }
 }
 return out
}
const web=(p,c,d)=>d.leftCut-c.rightCut-4*U(p.edgeError)
const id=(l,r)=>[l.center2,l.width2,r.center2,r.width2].join('/')
function score(l,r,p){
 const mid=web(p,l,r)
 return [l.shift+r.shift,l.growth+r.growth,-mid,Math.max(l.shift,r.shift)]
}
function tupleLess(a,b,order){
 for(const i of order){if(a[i]!==b[i])return a[i]<b[i]}
 return false
}
const ranks=[[0,1,2,3],[1,0,2,3],[2,1,0,3]]
function exhaust(p){
 const [left,right]=p.slots.map(s=>allSlot(p,s))
 const each=[left,right].map(o=>new Map(o.map(x=>[x.center2,1])).size)
 const obj=[null,null,null],centres=new Set()
 let maximum=-Infinity,legal=0
 for(const a of left)for(const b of right){
  const mid=web(p,a,b)
  maximum=Math.max(maximum,mid)
  if(mid<2*U(p.minWeb))continue
  legal++
  centres.add(a.center2+'/'+b.center2)
  const sc=score(a,b,p)
  for(let i=0;i<3;i++)if(!obj[i]||tupleLess(sc,obj[i],ranks[i]))obj[i]=sc
 }
 return {legal,obj,each,centres:centres.size,space:left.length*right.length,maximum,options:[left,right]}
}
function auditMove(o,plan,p){
 const [l,r]=plan.moves.map((m,i)=>{
   const match=o.options[i].find(q=>mm(q.center2)===m.center&&mm(q.width2)===m.width)
   assert(match,'an action violates a local bound, lattice or permission')
   assert.equal(match.ref,m.ref)
   assert.deepEqual([m.left,m.right,m.edge],[mm(match.left),mm(match.right),mm(match.edge)])
   assert.equal(m.sufficient,true)
   return match
 })
 assert.equal(plan.safe,true)
 assert.equal(plan.web,mm(web(p,l,r)))
 assert(plan.web>=p.minWeb)
 const measured=score(l,r,p)
 assert.deepEqual([plan.shift,plan.growth,-plan.web],measured.slice(0,3).map(mm))
 return {measured,geometry:id(l,r)}
}
function audit(p){
 const source=JSON.stringify(p),o=exhaust(p),v=solve(p)
 assert.equal(JSON.stringify(p),source,'input changed')
 assert.equal(v.status,o.legal?'PASS':'REVIEW')
 const original=p.slots.map(s=>measures(p,s,2*U(s.center),2*U(s.width)))
 assert.equal(v.before.web,mm(web(p,...original)))
 for(const [i,m] of v.before.moves.entries()) {
   const x=original[i]
   assert.deepEqual([m.left,m.right,m.edge,m.sufficient],[mm(x.left),mm(x.right),mm(x.edge),x.enough])
 }
 const sMin=o.options.map(slots=>slots.sort((a,b)=>a.shift-b.shift||a.growth-b.growth||a.center2-b.center2)[0])
 if(sMin.every(Boolean)){
   const mid=mm(web(p,...sMin))
   assert.deepEqual(v.separate.moves.map(x=>[x.center,x.width]),sMin.map(x=>[mm(x.center2),mm(x.width2)]))
   assert.equal(v.separate.web,mid)
   assert.equal(v.separate.safe,mid>=p.minWeb)
 } else assert.equal(v.separate,null)
 assert.equal(v.before.safe,original.every(m=>m.enough)&&v.before.web>=p.minWeb)
 assert.equal(v.counts.pairs,o.each[0]*o.each[1])
 assert.equal(v.counts.accepted,o.centres)
 assert.deepEqual(v.counts.perSlot,o.each)
 if(!o.legal){
   assert.equal(v.plans.length,0)
   if(o.maximum!==-Infinity){
     assert.equal(v.issues[0].code,'RIB')
     assert.equal(v.issues[0].best,mm(o.maximum))
     assert.equal(v.issues[0].shortfall,mm(2*U(p.minWeb)-o.maximum))
   }else assert.deepEqual(v.issues,p.slots.flatMap((s,i)=>o.each[i]?[]:[{ref:s.ref,code:'NO_SLOT'}]))
 }else{
   assert(v.plans.length>=1&&v.plans.length<=3)
   const rows=v.plans.map(plan=>auditMove(o,plan,p))
   assert.equal(new Set(rows.map(x=>x.geometry)).size,rows.length)
   for(const key of o.obj)assert(rows.some(x=>x.measured.every((z,i)=>key[i]===z)),'missing ranked optimum '+key)
   assert.equal(v.issues.length,0)
 }
 return {available:o.legal>0,pairs:o.space,valid:o.legal,centres:o.centres,alternatives:v.plans.length,
         extrema:o.obj.map(row=>row&&[mm(row[0]),mm(row[1]),-mm(row[2])])}
}
function change(mut){const p=structuredClone(sample);mut(p);return p}
function exact(){
 return {width:10,minWeb:1,edgeError:.05,drift:.1,step:.01,recut:false,
  slots:[3,7].map((x,i)=>({ref:'J'+(i+1),x,center:x,body:2,width:2.9,margin:.3,maxWidth:3.4,maxShift:.02,allowShift:false,allowWiden:false}))}
}
function explicit(){
 const fixed={
  base:sample,recut:change(p=>p.recut=true),onlyWiden:change(p=>p.slots.forEach(s=>s.allowShift=false)),
  onlyShift:change(p=>p.slots.forEach(s=>s.allowWiden=false)),
  blocked:change(p=>p.slots.forEach(s=>s.allowShift=s.allowWiden=false)),
  clamp:change(p=>{p.slots[0].allowShift=false;p.slots[1].maxShift=.22}),
  narrow:change(p=>p.slots.forEach(s=>s.maxWidth=8.92)),
  exact:exact(),lockedWidth:change(p=>p.slots[0].maxWidth=8.8),
  oldGap:change(p=>{p.minWeb=.861;p.recut=true}),
  redesign:change(p=>{p.minWeb=.861;p.recut=false}),
  halfGap:change(p=>{p.slots[1].width=8.801;p.recut=true;p.minWeb=.86}),
  asym:change(p=>{p.slots[0].width=8.901;p.slots[0].body=8.001;p.slots[0].allowWiden=false})
 }
 fixed.odd=exact()
 fixed.odd.slots[0].body=2.001
 fixed.ribMicron=exact()
 fixed.ribMicron.minWeb=1.001
 fixed.outside=exact()
 fixed.outside.slots[0].x=fixed.outside.slots[0].center=2.499
 fixed.minimal=exact()
 fixed.minimal.slots[0].x=fixed.minimal.slots[0].center=2.5
 fixed.recutAlreadySafe=exact()
 fixed.recutAlreadySafe.recut=true
 fixed.recutOne=exact()
 fixed.recutOne.recut=true
 Object.assign(fixed.recutOne.slots[0],{body:2.011,allowWiden:true})
 fixed.recutOne.slots[0].x=fixed.recutOne.slots[0].center=2.8
 fixed.recutOne.slots[1].x=fixed.recutOne.slots[1].center=7.3
 fixed.recutOne.width=10.4
 fixed.recutMoved=change(p=>{p.recut=true;p.minWeb=.70})
 fixed.limit=exact()
 fixed.limit.slots.forEach(s=>{s.maxShift=2.5;s.allowShift=true;s.body=.01;s.width=3;s.margin=0})
 return fixed
}
function rand(seed){
 let state=seed>>>0
 const next=()=>{state=(Math.imul(state,1664525)+1013904223)>>>0;return state}
 const uniform=(l,h)=>l+(next()>>>4)%(h-l+1)
 return function(){
  const step=[10,11,20,32,50,100,101][uniform(0,6)],delta=uniform(0,200),e=uniform(0,85),rib=uniform(1,2000)
  const s=[0,1].map(i=>{
   const body=uniform(250,9000),m=uniform(1,400)
   const width=Math.max(1,body+2*(m+delta+e)+uniform(-2*step,10*step))
   return {ref:'P'+i,body:body/1000,margin:m/1000,width:width/1000,maxWidth:(width+uniform(0,16*step)+2*e)/1000,
           allowShift:uniform(0,3)!==0,allowWiden:uniform(0,3)!==0,maxShift:uniform(0,6*step)/1000}
  })
  const offset=()=>uniform(-2*step,4*step)
  const c0=Math.ceil(U(s[0].width)/2)+e+rib+offset()
  const c1=c0+Math.ceil((U(s[0].width)+U(s[1].width))/2)+rib+2*e+offset()
  const w=c1+Math.ceil(U(s[1].width)/2)+rib+e+offset()
  const x=[c0+uniform(-3*step,3*step),c1+uniform(-3*step,3*step)]
  s.forEach((a,i)=>{a.x=x[i]/1000;a.center=[c0,c1][i]/1000})
  if(s.some(a=>a.x<a.body/2||a.center<a.width/2||a.x+a.body/2>w/1000||a.center+a.width/2>w/1000)||
     2*(x[1]-x[0])<U(s[0].body)+U(s[1].body)||c0>=c1||w<=0)return null
  return {width:w/1000,drift:delta/1000,minWeb:rib/1000,step:step/1000,edgeError:e/1000,recut:uniform(0,1)===1,slots:s}
 }
}

test('独立枚举 21 个定向场景及 Twin 全部允许的中心和宽度',()=>{
 const cases=explicit(),out={}
 for(const [key,p] of Object.entries(cases))out[key]=audit(p)
 assert.equal(Object.keys(out).length,21)
 assert.deepEqual([out.base.pairs,out.base.valid,out.base.centres],[378225,74873,805])
 assert.equal(solve(cases.recutOne).plans[0].moves[0].width,3)
 assert.equal(solve(cases.recutOne).plans[0].moves[1].width,2.9)
 assert.equal(solve(cases.ribMicron).issues[0].shortfall,.001)
 assert.equal(solve(cases.halfGap).issues[0].best,.7395)
 assert.equal(out.minimal.available,true)
 assert.equal(out.outside.available,false)
 assert.equal(out.narrow.available,false)
 assert.equal(out.recut.available,false)
})
test('独立端点法验证 8192 组固定种子输入，保留每个可行宽度',t=>{
 const gen=rand(842267)
 let accepted=0,review=0,diverse=0,recut=0,slotFailures=0,webFailures=0,pairs=0,legal=0
 for(let i=0;i<8192;i++) {
   const p=gen()
   if(!p){i--;continue}
   let row
   try{row=audit(p)}catch (err){t.diagnostic('case '+i+' '+JSON.stringify(p));throw err}
   if(row.available)accepted++;else review++
   if(p.recut)recut++
   if(row.alternatives>1)diverse++
   if(!row.available&&row.pairs)webFailures++
   if(!row.pairs)slotFailures++
   pairs+=row.pairs
   legal+=row.valid
 }
 t.diagnostic(JSON.stringify({accepted,review,diverse,recut,slotFailures,webFailures,pairs,legal}))
 assert.equal(accepted+review,8192)
 assert.deepEqual([accepted,review,webFailures,slotFailures],[1604,6588,948,5640])
 assert.deepEqual([pairs,legal],[78336,11205])
})
