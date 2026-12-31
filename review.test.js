const {review,base,cases}=require('./review'),test=require('node:test'),assert=require('node:assert/strict')
for(const [key,patch] of Object.entries(cases)) test('review '+key,()=>{
 assert.equal(review({...base,...patch}).length,key==='fixed'?0:key==='mount'?2:1)
})
