'use strict'
// Geometry is shared verbatim with the interactive explanation. Distances in the
// inner loop are integer half-microns so odd widths never gain half a micron.
function solve(p) {
  const check=(v,why)=>{if(!v)throw Error(why)}
  function keys(o,list) {
    check(o&&Object.getPrototypeOf(o)===Object.prototype&&
      Object.keys(o).every(k=>list.includes(k)), '未声明的字段或无效对象')
  }
  function um(x,lo=0,hi=2000000) {
    const n=Math.round(1000*x)
    check(Number.isFinite(x)&&Number.isSafeInteger(n)&&Math.abs(x*1000-n)<1e-7&&n>=lo&&n<=hi,
      '尺寸须用毫米，精度为 0.001 mm，范围或精度不符')
    return n
  }
  const mm=n=>n/1000
  keys(p,['width','minWeb','step','drift','edgeError','slots','recut'])
  check(p.recut===undefined||typeof p.recut==='boolean','返修开关无效')
  const w=um(p.width,1),rib=um(p.minWeb,1),delta=um(p.drift),e=um(p.edgeError)
  const step=um(p.step,10,1000)
  check(Array.isArray(p.slots)&&p.slots.length===2,'需要两处接口')
  const slots=Array.from(p.slots,s=>{
    keys(s,['ref','x','center','width','body','margin','maxWidth','maxShift','allowShift','allowWiden'])
    check(typeof s.ref==='string'&&/^[a-zA-Z][\w.-]{0,31}$/.test(s.ref),'位号不合法')
    check(typeof s.allowShift==='boolean'&&typeof s.allowWiden==='boolean','必须明确修改权限')
    const x=um(s.x),original=um(s.width,1),max=um(s.maxWidth,original)
    const center=um(s.center),body=um(s.body,1),margin=um(s.margin),shift=um(s.maxShift)
    check(x*2>=body&&2*(w-x)>=body&&center*2>=original&&2*(w-center)>=original,'器件或原槽越过面板')
    check(!s.allowShift||Math.floor(shift/step)<=250,'每个方向至多 250 个步距')
    return {ref:s.ref,x,body,margin,original,center,shift:s.allowShift?shift:0,
      max:s.allowWiden?max-2*e:Math.min(max-2*e,original)}
  })
  const [a,b]=slots
  check(a.ref.toUpperCase()!==b.ref.toUpperCase()&&a.x<b.x&&a.center<b.center,'位号重复或槽位未从左到右排列')
  check((b.x-a.x)*2>=a.body+b.body,'两个器件包络重叠，须先核对装配')
  function option(s,c,size) {
    const budget=delta+e
    const left=(size-s.body)/2+(s.x-c)-budget
    const right=(size-s.body)/2+(c-s.x)-budget
    return {ref:s.ref,c,size,left,right,margin:s.margin,edge:Math.min(c,w-c)-size/2-e,underMax:size<=s.max,
      shift:Math.abs(c-s.center),growth:size-s.original}
  }
  function choices(s) {
    const out=[],n=Math.floor(s.shift/step)
    for(let k=-n;k<=n;k++){
      const c=s.center+k*step
      // Wider cuts never improve the web, the exterior lands or either cost.
      // One minimal admissible width per centre is sufficient.
      const need=s.body+2*(delta+e+s.margin+Math.abs(c-s.x))
      // For recutting an existing, measured opening even the smallest new
      // cut must contain the original opening. A wholly untouched slot is exempt.
      const recut=p.recut&&(k!==0||need>s.original)?s.original+2*(Math.abs(c-s.center)+e):s.original
      const size=s.original+2*step*Math.ceil((Math.max(need,recut)-s.original)/(2*step))
      if(size>s.max)continue
      const v=option(s,c,size)
      if(v.edge>=rib)out.push(v)
    }
    return out
  }
  const web=(l,r)=>r.c-l.c-(r.size+l.size)/2-2*e
  const pair=(l,r)=>({l,r,shift:l.shift+r.shift,growth:l.growth+r.growth,web:web(l,r)})
  const show=o=>({
    shift:mm(o.shift),growth:mm(o.growth),web:mm(o.web),
    safe:o.web>=rib&&[o.l,o.r].every(m=>m.underMax&&m.edge>=rib&&Math.min(m.left,m.right)>=m.margin),
    moves:[o.l,o.r].map(m=>({ref:m.ref,center:mm(m.c),width:mm(m.size),left:mm(m.left),
      right:mm(m.right),edge:mm(m.edge),sufficient:m.underMax&&Math.min(m.left,m.right)>=m.margin&&m.edge>=rib}))
  })
  const before=show(pair(...slots.map(s=>option(s,s.center,s.original))))
  const menu=slots.map(choices)
  function cheapest(arr){return arr.reduce((best,x)=>!best||x.shift<best.shift||
    x.shift===best.shift&&x.growth<best.growth?x:best,null)}
  const separate=menu.every(x=>x.length)?show(pair(...menu.map(cheapest))):null
  const rank=[
    (u,v)=>u.shift-v.shift||u.growth-v.growth||v.web-u.web,
    (u,v)=>u.growth-v.growth||u.shift-v.shift||v.web-u.web,
    (u,v)=>v.web-u.web||u.growth-v.growth||u.shift-v.shift
  ]
  const best=[null,null,null]
  let accepted=0,widest=-Infinity
  for(const l of menu[0])for(const r of menu[1]){
    const gap=web(l,r)
    if(gap>widest)widest=gap
    if(gap<rib)continue
    accepted++
    const candidate=pair(l,r)
    for(let i=0;i<rank.length;i++){
      const other=best[i]
      if(!other||(rank[i](candidate,other)||Math.max(l.shift,r.shift)-Math.max(other.l.shift,other.r.shift))<0)best[i]=candidate
    }
  }
  const plans=Array.from(new Set(best.filter(Boolean)),show)
  const issues=slots.flatMap((s,i)=>menu[i].length?[]:[{code:'NO_SLOT',ref:s.ref}])
  if(!issues.length&&!accepted)issues.push({code:'RIB',best:mm(widest),shortfall:mm(rib-widest)})
  return {before,separate,plans,status:accepted?'PASS':'REVIEW',issues,
    counts:{perSlot:menu.map(x=>x.length),pairs:menu[0].length*menu[1].length,accepted}}
}
module.exports={solve}
