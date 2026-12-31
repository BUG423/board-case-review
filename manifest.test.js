'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const {build,check,validateMetadata} = require('./manifest')
const {load} = require('./bench')
const source = name => path.join(__dirname,'evidence',name+'.json')
const fixture = name => load(source(name))
function workspace(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(),'pilot checks-'))
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
  return dir
}
function write(dir,name,data) {
  fs.writeFileSync(path.join(dir,name+'.json'),JSON.stringify(data,null,2)+'\n')
}

test('三组原始记录使用同一批输入，支持相对文件名与 Windows 路径', () => {
  const initial = build()
  assert.deepEqual(build(['./evidence/openai.json','evidence\\qwen.json','minicpm.json']),initial)
  assert.equal(initial.entries.length,3)
  for (const row of initial.entries) {
    assert.equal(row.correct,8)
    assert.equal(row.unresolved,5)
  }
  assert.equal(new Set(initial.entries.map(e=>e.promptSha256)).size,2)
  assert.notEqual(initial.entries[0].weights,initial.entries[2].weights)
})

test('拒绝残缺来源、模型错配、错误时间与假冒实测的回放', () => {
  const other = fixture('minicpm')
  for (const patch of [
    {provider:'replay'}, {provider:'local gguf'}, {provider:null},
    {model:other.model}, {model:''}, {runtime:'unknown'}, {node:'24'},
    {time:'unrecorded'}, {time:'2026-02-31T00:00:00.000Z'}, {elapsedMs:-1},
    {weights:null}, {weights:'invalid'}, {weights:other.weights}, {messages:[]}
  ]) assert.throws(()=>validateMetadata({...fixture('qwen'), ...patch}))
  const cloud = fixture('openai')
  for (const field of ['model','runtime','node','time','provider','elapsedMs']) {
    const copy = {...cloud}
    delete copy[field]
    assert.throws(()=>validateMetadata(copy))
  }
  assert.throws(()=>validateMetadata({...cloud,messages:other.messages}))
  assert.throws(()=>validateMetadata({...cloud,weights:other.weights}))
})

test('重新验算逐题消息、测量数据、模型选择和未解决问题', t => {
  const dir = workspace(t)
  for (const edit of [
    r=>r.messages.reverse(),
    r=>{r.rows[0].width=1},
    r=>{r.choices.T0='WIDEN'},
    r=>{r.results[0].patch.center=10},
    r=>{r.results[2].remaining=[]}
  ]) {
    const r = fixture('qwen')
    edit(r)
    write(dir,'qwen',r)
    assert.throws(()=>build(['qwen.json'],dir))
  }
  write(dir,'qwen',fixture('minicpm'))
  assert.throws(()=>build(['qwen.json'],dir))
})

test('只容忍换行转换，其他字段变化、记录删减和重复记录均被发现', t => {
  const dir = workspace(t)
  for (const name of ['openai','qwen','minicpm']) {
    const data = fs.readFileSync(source(name),'utf8').replace(/\r?\n/g,'\r\n')
    fs.writeFileSync(path.join(dir,name+'.json'),data)
  }
  const original = build()
  write(dir,'index',original)
  assert.deepEqual(check(dir),original)
  const partial = structuredClone(original)
  partial.entries.pop()
  write(dir,'index',partial)
  assert.throws(()=>check(dir))
  write(dir,'index',original)
  const modified = {...fixture('qwen'),elapsedMs:123}
  write(dir,'qwen',modified)
  assert.throws(()=>check(dir))
  write(dir,'copy',modified)
  assert.throws(()=>build(['copy.json','qwen.json'],dir))
  assert.throws(()=>build(['qwen.json','evidence/qwen.json'],dir))
  assert.throws(()=>build(['../qwen.json'],dir))
  assert.throws(()=>build([],dir))
})
