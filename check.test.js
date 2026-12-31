const test=require('node:test'),assert=require('node:assert/strict'),inspect=require('./check')
const base={pins:['1','2'],pads:['1','2'],holes:[[5,5]],posts:[[5,5]],height:7,limit:8}
for(let [name,delta,expected] of [
 ['正常',{},[]],['错孔',{holes:[[6,5]]},['支柱错位 5,5','多余孔 1']],['漏焊盘',{pads:['1']},['无焊盘 2']],['超高',{height:9},['超高 1 mm']],['高度未知',{height:null},['净高待测']]])
 test(name,()=>assert.deepEqual(inspect({...base,...delta}),expected))
