const fs=require('node:fs'),path=require('node:path')
function inspect({pins,pads,posts,holes,height,limit,tol=0.2}){
 let issues=[]
 for(let pin of new Set(pins))if(!pads.includes(pin))issues.push('无焊盘 '+pin)
 let left=holes.slice()
 for(let [x,y] of posts){
 let i=left.findIndex(([u,v])=>Math.hypot(x-u,y-v)<=tol)
 if(i<0)issues.push('支柱错位 '+[x,y]);else left.splice(i,1)
 }
 if(left.length)issues.push('多余孔 '+left.length)
 if(!Number.isFinite(height)||!Number.isFinite(limit))issues.push('净高待测')
 else if(height>limit)issues.push('超高 '+(height-limit)+' mm')
 return issues
}
module.exports=inspect
if(require.main===module){
 const [root,board,config]=process.argv.slice(2),cfg=JSON.parse(fs.readFileSync(config)),read=f=>fs.readFileSync(path.join(root,f),'utf8').split(/\r?\n/).filter(Boolean).map(JSON.parse)
 const p=JSON.parse(fs.readFileSync(path.join(root,'project.json'))),b=p.boards[board]
 if(!b||!/^\w+$/.test(b.pcb)||!/^\w+$/.test(b.schematic))throw Error('板名或文档标识错误')
 let a=read('PCB/'+b.pcb+'.epcb'),s=read('SHEET/'+b.schematic+'/1.esch'),posts=new Map(),parts=[]
 const mm=x=>+(x*.0254).toFixed(3)
 for(let [,id,,layer,X,Y,angle] of a.filter(x=>x[0]=='COMPONENT')){
 const attr=k=>a.find(x=>x[0]=='ATTR'&&x[3]==id&&x[7]==k)?.[8]
 let ref=attr('Designator'),key=attr('Footprint'),sch=s.find(x=>x[3]=='Designator'&&x[4]==ref)?.[2],sym=s.find(x=>x[2]==sch&&x[3]=='Symbol')?.[4],x=mm(X),y=mm(-Y)
 if(!/^\w+$/.test(sym)||!/^\w+$/.test(key))throw Error('缺少封装或符号 '+ref)
 let symbol=read('SYMBOL/'+sym+'.esym'),pins=symbol.filter(z=>z[3]=='NUMBER').map(z=>z[4])
 let embedded=key===b.pcb+'_'+id
 let pads=(embedded?a:read('FOOTPRINT/'+key+'.efoo')).filter(z=>z[0]=='PAD').map(z=>z[5])
 let nets=Object.fromEntries(a.filter(z=>z[0]=='PAD_NET'&&z[1]==id).map(z=>[z[2],z[3]]))
 let mount=cfg.mounts.includes(ref)
 if(mount)posts.set([x,y].join(),[x,y])
 let issues=inspect({pins,pads,posts:[],holes:[],height:cfg.height[ref],limit:layer===1?cfg.top:cfg.bottom})
 if(embedded)issues.push('板内封装，需复核焊盘归属')
 parts.push({ref,x,y,layer,angle,pins,pads,nets,issues})
 }
 console.log(JSON.stringify({board,posts:[...posts.values()],alignment:inspect({pins:[],pads:[],posts:[...posts.values()],holes:cfg.holes,height:0,limit:0}),parts},null,2))
}
