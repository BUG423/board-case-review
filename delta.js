const fs=require('node:fs'),assert=require('node:assert/strict')
function audit(text){
 let board=false,locked={},holes=[],count=0,refs={},signals={}
 for(let line of text.split(/\r?\n/)){
 let pos=line.indexOf('||');if(pos<0)continue
 let {type,id}=JSON.parse(line.slice(0,pos)),v=JSON.parse(line.slice(pos+2).replace(/\|$/,'')||'{}')
 if(type==='DOCHEAD')board=v.docType==='PCB'
 if(!board)continue
 if(type==='ATTR'&&v.key==='Designator')refs[v.parentId]=v.value
 if(type==='PAD_NET'){let [,parent,num]=JSON.parse(id);(signals[parent]??={})[num]=v.padNet}
 if(type==='FILL'&&v.layerId===12&&v.path[0][0]==='CIRCLE')holes.push(v.path[0].slice(1))
 if(type==='LINE'&&['FAN_FG','NTC_ADC','ISP_RXD'].includes(v.netName)){count++;continue}
 if(['PAD_NET','COMPONENT','LINE','VIA','RULE','ARC','POLY','POUR'].includes(type))locked[type+id]=v
 }
 assert(Object.keys(locked).length,'No board records')
 return {locked,holes,count,nets:Object.fromEntries(Object.entries(refs).map(([id,name])=>[name,signals[id]]))}
}
module.exports=audit
if(require.main===module){
 const [a,b]=process.argv.slice(2).map(p=>audit(fs.readFileSync(p,'utf8')))
 assert.deepEqual(b.locked,a.locked)
 assert.deepEqual(b.nets,a.nets)
 console.log(JSON.stringify({protectedRecords:Object.keys(a.locked).length,segments:[a.count,b.count],holes:b.holes,parts:Object.keys(b.nets).length}))
}
function checkHoles(actual,expected,tolerance=0.05){
 if(actual.length!==expected.length)throw Error('孔数不符')
 const left=actual.slice()
 for(const [x,y,r] of expected){
 const i=left.findIndex(([u,v,s])=>Math.hypot(u-x,v-y)<=tolerance&&Math.abs(s-r)<=tolerance)
 if(i<0)throw Error('孔位或半径不符')
 left.splice(i,1)
 }
 return true
}
module.exports.checkHoles=checkHoles
