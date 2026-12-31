'use strict'
const {evaluate}=require('./geometry')
const base={ref:'J1',pins:['1','2'],pads:['1','2'],posts:[[5,5]],holes:[[5,5]],height:7,limit:8,edges:[4,6],center:5,width:3,margin:0.3}
const cases={pad:{pads:['1']},mount:{holes:[[6,5]]},height:{height:9},slot:{center:5.4},unknown:{height:null},fixed:{}}
function review(x){return evaluate({ref:'未命名',...x}).map(i=>i.message)}
module.exports={review,base,cases}
if(require.main===module){
 try{
  const key=process.argv[2]
  if(!key)throw Error('用法 node review.js pad|mount|height|slot|unknown|fixed|输入.json')
  const x=Object.hasOwn(cases,key)?{...base,...cases[key]}:require('./strict')(require('fs').readFileSync(key,'utf8').replace(/^\uFEFF/,''))
  const err=review(x)
  for(const line of [
   [x.ref??'未命名','引脚',x.pins,'焊盘',x.pads,'高度',x.height??'?', '/',x.limit,'mm'],
   ['支柱',x.posts,'孔',x.holes,'窗中心',x.center,'宽',x.width,'mm']
  ])console.log(line.join(' ').replace(/[\x00-\x1f\x7f]/g,'?'))
  console.log(err.length?'REVIEW   '+err.join(' | ').replace(/[\x00-\x1f\x7f]/g,'?'):'PASS   四项输入检查通过')
  if(err.length)process.exitCode=2
 }catch(e){console.error(e.message);process.exitCode=1}
}
