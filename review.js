const inspect=require('./check'), {clearance}=require('./window')
const base={pins:['1','2'],pads:['1','2'],posts:[[5,5]],holes:[[5,5]],height:7,limit:8,edges:[4,6],center:5,width:3,margin:0.3}
const cases={pad:{pads:['1']},mount:{holes:[[6,5]]},height:{height:9},slot:{center:5.4},unknown:{height:null},fixed:{}}
function review(x){
 const errors=inspect(x), gap=clearance(x.edges,x.center,x.width,x.margin)
 if(!gap.pass)errors.push('窗口余量不足 '+Math.min(gap.left,gap.right).toFixed(2)+' mm')
 return errors
}
module.exports={review,base,cases}
if(require.main===module){
 const key=process.argv[2]
 const x=Object.hasOwn(cases,key)?{...base,...cases[key]}:JSON.parse(require('fs').readFileSync(key))
 const err=review(x)
 console.log('J1   引脚 '+x.pins+'   焊盘 '+x.pads+'   高度 '+(x.height??'?')+' / '+x.limit+' mm')
 console.log('支柱 '+x.posts+'   孔 '+x.holes+'   窗中心 '+x.center+'   宽 '+x.width+' mm')
 console.log(err.length?'REVIEW   '+err.join(' | '):'PASS   四项输入检查通过')
 if(err.length)process.exitCode=2
}
