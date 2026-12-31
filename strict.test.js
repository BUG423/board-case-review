const test=require('node:test'),assert=require('node:assert/strict'),parse=require('./strict')
test('重复字段、转义同名、嵌套冲突与非有限值拒绝',()=>{
 for(const s of ['{"a":1,"a":2}','{"a":1,"\\u0061":2}','[{"a":{"b":0,"b":1}}]','{"a":1e400}'])assert.throws(()=>parse(s))
})
test('字符串内容和不同对象相同字段都不冲突',()=>{
 const x=[{a:'{ "a":0,"a":1 }',b:{a:1}},{a:'a:'}]
 assert.deepEqual(parse(JSON.stringify(x)),x)
})
