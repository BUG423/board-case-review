'use strict'
// Deterministic synthetic PCB for JLCEDA Pro 4.1.148. All source coordinates in mil.
// Produces new files only. No project, account identifiers or cloud APIs are read.
const fs=require('node:fs'),path=require('node:path')
const pcb='71ee0000000000000000000000000001'
const board='71ee0000000000000000000000000002'
const client='71ee000000000000'
function design(){
 let ticket=0,counter=0,z=0
 const next=()=>'71ee'+(++counter).toString(16).padStart(12,'0')
 const lines=[]
 function emit(type,id,value){
  const h=id===null?{type,ticket:++ticket}:{type,id,ticket:++ticket}
  lines.push(JSON.stringify(h)+'||'+JSON.stringify(value)+'|')
  return id
 }
 function document(docType,uuid,meta){
  z=0
  emit('DOCHEAD',null,{docType,uuid,client,editVersion:'4.1.148'})
  emit('META','META',meta)
  if(docType!=='BOARD')emit('CANVAS','CANVAS',{originX:0,originY:0,unit:'mm',gridXSize:10,gridYSize:10,snapXSize:5,snapYSize:5,gridType:'OUTLETS',multiGridType:'NONE',highlightValue:0.6,layerBrightness:'NORMAL'})
 }
 const base=layerId=>({groupId:'',layerId,zIndex:++z,locked:false})
 function graphic(path,width=6,outline=false){
  emit('POLY',next(),{...base(outline?11:3),path,netName:'',width,polyType:outline?'BOARD_OUTLINE':'NORMAL'})
 }
 function stroke(netName,startX,startY,endX,endY,width=12){
  emit('LINE',next(),{...base(netName?1:3),netName,startX,startY,endX,endY,width})
 }
 function track(net,...points){
  for(let k=1;k<points.length;k++)stroke(net,...points[k-1],...points[k])
 }
 const style=(fontSize=44)=>({fontFamily:'default',fontSize,strokeWidth:6,bold:false,italic:false,origin:'CENTER_MIDDLE',angle:0,reverse:false,expansion:0,mirror:false})
 function ink(text,x,y,size){
  emit('STRING',next(),{...base(3),x,y,text,...style(size)})
 }
 function footprint(title,description,points,body,diameter,drill){
  const id=next()
  document('FOOTPRINT',id,{title,description,tags:[],source:''})
  const pins=points.map(([centerX,centerY],i)=>emit('PAD',next(),{
   ...base(12),netName:'',num:String(i+1),centerX,centerY,padAngle:0,
   hole:{holeType:'ROUND',width:drill,height:drill},
   defaultPad:{padType:'ELLIPSE',width:diameter,height:diameter},specialPad:[],
   padOffsetX:0,padOffsetY:0,relativeAngle:0,plated:true,padType:'NORMAL',
   topSolderExpansion:null,bottomSolderExpansion:null,topPasteExpansion:null,bottomPasteExpansion:null,
   connectMode:null,spokeSpace:null,spokeWidth:null,spokeAngle:null,padLen:0
  }))
  graphic(['R',...body,0,12])
  if(points[0][0]<0) {
   const x=points[0][0]-24
   stroke('',x,body[1]-14,x+48,body[1]-14,7)
  }else{
   stroke('',0,70,0,45,5)
   stroke('',0,-70,0,-45,5)
  }
  return {id,pins}
 }
 function place(ref,fp,x,y,nets,labelX,labelY){
  if(fp.pins.length!==nets.length)throw Error('Unmapped pin')
  const parentId=emit('COMPONENT',next(),{...base(1),x,y,angle:0,attrs:{DeviceName:'{}',Devices:'{}',Footprints:'{}'},footprintPrimitives:true})
  function attr(key,value,visible){
   emit('ATTR',next(),{...base(3),parentId,x:visible?labelX:null,y:visible?labelY:null,key,value,keyVisible:false,valueVisible:visible,...style()})
  }
  attr('Footprint',fp.id,false)
  attr('Designator',ref,true)
  nets.forEach((padNet,i)=>emit('PAD_NET',JSON.stringify(['PAD_NET',parentId,String(i+1),fp.pins[i]]),{padNet,padLen:0}))
 }
 document('BOARD',board,{title:'Twin',zIndex:1})
 const project={name:'Twin',content:'Shared-wall aperture demonstrator',archive:false,ticket,g_ticket:ticket,boards:[],block_symbol_attrs_groups:{},default_sheet:'',branch_uuid:'',pcb_count:1,format:'folder',config:lines.splice(0).join('\n')}
 const input=footprint('Twin-J2P','Twin two-pin right-angle teaching header',[[-50,0],[50,0]],[-145,90,290,180],70,40)
 const output=footprint('Twin-J3P','Twin three-pin right-angle teaching header',[[-100,0],[0,0],[100,0]],[-155,90,310,180],70,40)
 const resistor=footprint('Twin-Axial-200','Axial resistor, 5.08 mm lead pitch',[[0,100],[0,-100]],[-38,45,76,90],58,30)
 document('PCB',pcb,{title:'Twin',parent:'',board,zIndex:1,source:''})
 graphic(['R',0,0,2000,1200,0,0],6,true)
 for(const [x,y] of [[150,-150],[1850,-150],[150,-1050],[1850,-1050]]){
  emit('FILL',next(),{...base(12),netName:'',width:0.1,fillStyle:'SOLID',path:[['CIRCLE',x,y,60]]})
  graphic(['CIRCLE',x,y,90],6)
 }
 for(const name of ['VIN','TAP','GND'])
  emit('NET',name,{netType:null,specialColor:null,retLine:true,differentialName:null,isPositiveNet:false,equalLengthGroupName:null})
 place('J1',input,800,-1000,['VIN','GND'],800,-843)
 place('J2',output,1200,-1000,['GND','TAP','VIN'],1200,-843)
 place('R1',resistor,1000,-360,['VIN','TAP'],885,-360)
 place('R2',resistor,1000,-690,['TAP','GND'],885,-690)
 // Net branches meet at a pad. Every bend along a trace is a 45 degree deflection.
 track('VIN',[750,-1000],[600,-850],[600,-440],[780,-260],[1000,-260],
    [1270,-260],[1450,-440],[1450,-850],[1300,-1000])
 track('GND',[850,-1000],[850,-940],[1000,-790],[1050,-790],[1100,-840],[1100,-1000])
 track('TAP',[1000,-460],[1000,-590],[1200,-790],[1200,-1000])
 ink('TWIN   /   02',1000,-125,62)
 stroke('',310,-125,640,-125,7)
 stroke('',1360,-125,1690,-125,7)
 ink('VIN   GND',800,-1140,33)
 ink('GND   TAP   VIN',1200,-1140,33)
 ink('10K',1125,-360,40)
 ink('10K',1125,-690,40)
 return {project:JSON.stringify(project,null,2)+'\n',source:lines.join('\n')+'\n'}
}
if(require.main===module){
 const dest=process.argv[2]
 if(!dest||process.argv.length!==3)throw Error('node build.js <new empty destination>')
 const {project,source}=design()
 fs.mkdirSync(dest)
 fs.mkdirSync(path.join(dest,'pcb'))
 fs.writeFileSync(path.join(dest,'Twin.eprj3'),project,{flag:'wx'})
 fs.writeFileSync(path.join(dest,'pcb/Twin.epcb2'),source,{flag:'wx'})
}
module.exports=design
