'use strict'
// Independent geometry oracle for the Twin fixture ONLY. Inputs are CLI readings in mil.
// A path consists of collinear or 45° segments on the top layer and circular pads.
// No attempt is made to infer a missing connection from an equal net name.
const assert=require('node:assert/strict')
const expected={
 VIN:[[750,-1000],[1000,-260],[1300,-1000]],
 TAP:[[1000,-460],[1000,-590],[1200,-1000]],
 GND:[[850,-1000],[1000,-790],[1100,-1000]]
}
const key=p=>p.join(',')
const sub=(a,b)=>[a[0]-b[0],a[1]-b[1]]
const cross=([x,y],[u,v])=>x*v-y*u
const dot=([x,y],[u,v])=>x*u+y*v
function dist(p,a,b){
 const v=sub(b,a),q=sub(p,a)
 const t=dot(v,v)?Math.max(0,Math.min(1,dot(q,v)/dot(v,v))):0
 return Math.hypot(q[0]-v[0]*t,q[1]-v[1]*t)
}
function gap(m,n){
 const {a,b}=m,{a:c,b:d}=n
 const u=sub(b,a),v=sub(d,c),r=sub(c,a),w=cross(u,v)
 if(w){
  const s=cross(r,v)/w,t=cross(r,u)/w
  if(s>=0&&s<=1&&t>=0&&t<=1)return -m.r-n.r
 }
 // For parallel or disjoint finite segments, one endpoint attains the minimum.
 return Math.min(dist(a,c,d),dist(b,c,d),dist(c,a,b),dist(d,a,b))-m.r-n.r
}
function checkPaths({pads,tracks,holes}){
 const copper=[]
 for(const [net,points] of Object.entries(expected)){
  const centers=pads.filter(p=>p[1]===net).map(p=>p.slice(2))
  assert.deepEqual(centers.sort(),points.slice().sort(),net+' contact mismatch')
  for(const a of centers)copper.push({a,b:a,r:a[0]===1000?29:35,net})
  const adjacency=new Map()
  function link(a,b){
   const k=key(a)
   if(!adjacency.has(k))adjacency.set(k,[])
   adjacency.get(k).push(b)
  }
  for(const [name,x,y,X,Y,width] of tracks.filter(t=>t[0]===net)){
   assert([x,y,X,Y].every(Number.isInteger)&&width===12,'Unexpected line geometry')
   const a=[x,y],b=[X,Y],dx=Math.abs(X-x),dy=Math.abs(Y-y)
   assert((dx||dy)&&(!dx||!dy||dx===dy),'Non-octilinear route')
   link(a,b);link(b,a)
   copper.push({a,b,r:width/2,net:name})
  }
  let p=points[0],last=null
  const visited=new Set()
  while(p){
   assert(!visited.has(key(p)),net+' cycle')
   visited.add(key(p))
   const edges=adjacency.get(key(p))||[]
   const next=edges.filter(q=>!last||key(q)!==key(last))
   if(!next.length)break
   assert.equal(next.length,1,net+' branched route')
   const q=next[0]
   if(last)assert(dot(sub(p,last),sub(q,p))>0,net+' right angle or reversal')
   last=p;p=q
  }
  assert.deepEqual(p,points[2],net+' open end')
  assert(visited.has(key(points[1]))&&visited.size===adjacency.size,net+' missing terminal or disconnected island')
 }
 assert(tracks.every(t=>Object.hasOwn(expected,t[0])),'Undeclared net')
 let spacing=Infinity,toHole=Infinity,toEdge=Infinity
 copper.forEach((m,i)=>{
  for(const n of copper.slice(i+1))if(m.net!==n.net)spacing=Math.min(spacing,gap(m,n))
  for(const [,x,y,r] of holes)toHole=Math.min(toHole,dist([x,y],m.a,m.b)-r-m.r)
  for(const [x,y] of [m.a,m.b])toEdge=Math.min(toEdge,x-m.r,2000-x-m.r,-y-m.r,1200+y-m.r)
 })
 assert(spacing>=8&&toHole>=20&&toEdge>=20,'Copper clearance below teaching threshold')
 return {spacing,toHole,toEdge}
}
function verify(v){
 assert.deepEqual(v.placements,[['J1',800,-1000,1,0],['J2',1200,-1000,1,0],['R1',1000,-360,1,0],['R2',1000,-690,1,0]])
 assert.deepEqual(v.pads,[
  ['1','GND',1100,-1000],['1','TAP',1000,-590],['1','VIN',1000,-260],['1','VIN',750,-1000],
  ['2','GND',1000,-790],['2','GND',850,-1000],['2','TAP',1000,-460],['2','TAP',1200,-1000],['3','VIN',1300,-1000]
 ])
 assert.equal(v.tracks.length,16)
 assert.deepEqual(v.holes,[['CIRCLE',150,-1050,60],['CIRCLE',150,-150,60],['CIRCLE',1850,-1050,60],['CIRCLE',1850,-150,60]])
 assert.equal(v.outlines,1)
 assert.equal(v.drc.state,'passed')
 assert.equal(v.drc.totalCount,0)
 assert.equal(v.drc.failedItems,0)
 return checkPaths(v)
}
module.exports={verify,checkPaths,gap}
