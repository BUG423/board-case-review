const verify=require('./verify'),test=require('node:test'),assert=require('node:assert/strict')
const rec=(type,id,data)=>JSON.stringify({type,id})+'||'+JSON.stringify(data)+'|'
const outlineMil=['R',0,0,1000,2000,0,0]
const baseline={outlineMil,parts:[{ref:'J1',layer:1,x:2.54,y:5.08,angle:270,nets:{1:'GND'}}]}
const header=rec('DOCHEAD','doc',{docType:'PCB'})
const comp=rec('COMPONENT','j',{x:100,y:-200,angle:-90,layerId:1})
const attr=rec('ATTR','a',{parentId:'j',key:'Designator',value:'J1'})
const pad=(parent,net)=>rec('PAD_NET',JSON.stringify(['PAD_NET',parent,'1','p']),{padNet:net})
const base=[header,comp,attr,pad('j','GND'),rec('POLY','b',{polyType:'BOARD_OUTLINE',path:outlineMil})].join('\n')
test('相同朝向、有效板框',()=>assert.deepEqual(verify(base,baseline).size_mm,[25.4,50.8]))
test('无板框基线不声明已比对',()=>assert.equal(verify(base,{parts:baseline.parts}).outlineCompared,false))
for(const [name,input] of [
 ['追加第二块板',base+'\n'+header],['重复元件',base+'\n'+comp],['孤立网络',base+'\n'+pad('z','GND')],
 ['空坐标',base.replace(':100,',':null,')],['坏板框',base.replace('1000','-1')],['位号重复',base+'\n'+attr.replace('"a"','"a2"')],
 ['网络篡改',base.replace('GND','VCC')],['板框变化',base.replace('2000','2100')]
])test(name,()=>assert.throws(()=>verify(input,baseline)))
