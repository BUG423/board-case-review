'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const {evaluate} = require('./geometry')

// Use integer micrometres for the independent reference calculation.
// Test every possible assignment until a valid bijection is found, with <=5 holes.
// Compare the public API against this reference in both input orders.
test('孔轴与窗口独立复核，固定种子 777，共 4400 组', t => {
  let seed=777
  const random=(max)=>{seed=(Math.imul(1664525,seed)+1013904223)>>>0;return seed%max}
  const base={ref:'J1',pins:['1','2'],pads:['1','2'],posts:[[5,5]],holes:[[5,5]],height:7,limit:8,edges:[4,6],center:5,width:3,margin:0.3}
  const exact=(posts,holes,tol,rt)=>{
   if(!posts.length)return !holes.length
   if(posts.length!==holes.length)return false
   const [x,y,r]=posts[0]
   for(let i=0;i<holes.length;i++){
     const [a,b,s]=holes[i]
     if((x-a)**2+(y-b)**2<=tol*tol&&(s===undefined||Math.abs(r-s)<=rt)&&exact(posts.slice(1),holes.filter((_,j)=>i!==j),tol,rt))return true
   }
   return false
  }
  const mm=p=>p.map(row=>row.map(v=>v/1000))
  let bad=[],count=0,unexpected=0,allowed=0
  function check(x,pass,kind){
   const result=evaluate(x)
   if(pass)allowed++
   count++
   if((result.length===0)!==pass){
     unexpected++
     if(bad.length<5)bad.push({kind,x,pass,result})
   }
  }
  for(let i=0;i<1600;i++){
   const n=1+random(5),t=random(5)*100,r=random(6)*10
   const make=()=>{
    const pts=[]
    while(pts.length<n){
     const x=(random(6)-3)*100+202000,y=(random(6)-3)*100-67500
     if(pts.every(p=>p[0]!==x||p[1]!==y))pts.push(i%2?[x,y]:[x,y,1500+random(4)*10])
    }
    return pts
   }
   const p=make(),h=make(),expected=exact(p,h,t,r)
   check({...base,posts:mm(p),holes:mm(h),tol:t/1000,radiusTol:r/1000},expected,'direct')
   check({...base,posts:mm([...p].reverse()),holes:mm([...h].reverse()),tol:t/1000,radiusTol:r/1000},expected,'reorder')
  }
  for(let i=0;i<1200;i++){
   const x=random(10000)-5000,l=random(1000)+100,y=x+l,blank=random(30)*10,delta=random(3)-1,offset=(random(2)?1:-1)*random(10),w=l+2*(blank+Math.abs(offset)+delta)
   const c=(x+y)/2+offset
   const expected=2*x-2*c+w>=2*blank&&2*c+w-2*y>=2*blank
   check({...base,center:c/1000,width:w/1000,edges:[x/1000,y/1000],margin:blank/1000},expected,'slot')
  }
  t.diagnostic('共 '+count+' 例，预期通过 '+allowed+'，预期拦截 '+(count-allowed)+'，分歧 '+unexpected)
  assert.equal(count,4400)
  assert.equal(allowed,1815)
  assert.equal(unexpected,0,JSON.stringify(bad))
})
