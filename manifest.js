'use strict'

// Offline checks for the published pilot runs. This is a consistency check,
// not provider authentication, a model invocation or proof of authorship.
const fs = require('node:fs')
const path = require('node:path')
const assert = require('node:assert/strict')
const parse = require('./strict')
const {hash, load, run, sample} = require('./bench')

const defaults = ['openai.json', 'qwen.json', 'minicpm.json']
const digest = /^[0-9a-f]{64}$/
const version = /^v\d+\.\d+\.\d+(?:-[a-zA-Z0-9.-]+)?$/
const label = x => typeof x === 'string' && x.trim() === x && x.length > 0 &&
  x.length <= 200 && !/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/.test(x)
const record = x => x && typeof x === 'object' && !Array.isArray(x)
const fingerprint = x => hash(JSON.stringify(x))

// These original model names and GGUF digests come from the documented
// development runs. No weights are downloaded or read by this command.
const known = new Map([
  ["Phi3","8a83c7fb9049a9b2e92266fa7ad04933bb53aa1e85136b7b30f1b8000ff2edef"],
  ["Granite 3.3 2b Instruct","ac71e9e32c0bea919b409c5918f69ca74339854b0319c5065e4e9fb6d95c4852"],
  ["internlm2_5-1_8b-chat","ceb5ea45cddf01b024f6d5d082bcac2d3fffbc62e72fcfa543cfc6f84b805873"],
  ["Glm Edge 1.5b Chat","c78e1b978b44cd4d88d4bdc81ada1ca26b0089c502704c4e527ff6dc11e08f75"],
  ["LFM2 1.2B","55175400e3f509a9616227afeffd58d87e80b9f628a5d3d54ada884d85221fed"],
  ['qwen2.5-1.5b-instruct','6a1a2eb6d15622bf3c96857206351ba97e1af16c30d7a74ee38970e434e9407e'],
  ['MiniCPM','11a358c270cb39f9b36ae9a227eee30c11dd9a93fc8161c395800fc4398063d1']
])
const published = new Map([
  ["phi-explicit.json",["local-gguf","Phi3"]],
  ["ibm-explicit.json",["local-gguf","Granite 3.3 2b Instruct"]],
  ["qwen-explicit.json",["local-gguf","qwen2.5-1.5b-instruct"]],
  ["minicpm-explicit.json",["local-gguf","MiniCPM"]],
  ["internlm-explicit.json",["local-gguf","internlm2_5-1_8b-chat"]],
  ["glm-explicit.json",["local-gguf","Glm Edge 1.5b Chat"]],
  ["lfm-explicit.json",["local-gguf","LFM2 1.2B"]],
  ['openai.json', ['openai', 'gpt-6.3-astra']],
  ['qwen.json', ['local-gguf', 'qwen2.5-1.5b-instruct']],
  ['minicpm.json', ['local-gguf', 'MiniCPM']]
])

function validateMetadata(r) {
  assert(record(r), '记录必须是对象')
  assert(['openai','local-gguf'].includes(r.provider), '只接受原始 OpenAI 或本地 GGUF 运行记录')
  assert(label(r.model) && label(r.runtime), '模型或运行器缺失')
  assert(typeof r.node === 'string' && version.test(r.node), 'Node.js 版本无效')
  assert(typeof r.time === 'string' && Number.isFinite(Date.parse(r.time)) &&
    new Date(r.time).toISOString() === r.time, '运行时间须为 UTC ISO 字符串')
  assert(Number.isSafeInteger(r.elapsedMs) && r.elapsedMs >= 0, '耗时须为非负整数毫秒')
  assert(typeof r.request === 'string' && digest.test(r.request), '请求摘要无效')
  assert(Array.isArray(r.rows) && r.rows.length && Array.isArray(r.results) &&
    r.results.length === r.rows.length && record(r.choices), '测量、结果或动作缺失')
  if (r.provider === 'openai') {
    assert(!Object.hasOwn(r,'adapter'),'云端不得声明本地提示器')
    assert(/^OpenAI Codex v\d+\.\d+\.\d+(?:-[\w.-]+)?$/.test(r.runtime), 'Codex 运行器名称或版本无效')
    assert(!Object.hasOwn(r,'weights') && !Object.hasOwn(r,'messages'), '云端记录混入本地模型字段')
    assert(!known.has(r.model), '模型与运行方式不一致')
  } else {
    assert(r.runtime === 'node-llama-cpp CPU', 'GGUF 运行器不匹配')
    assert(typeof r.weights === 'string' && digest.test(r.weights), 'GGUF 权重摘要缺失或格式无效')
    assert(Array.isArray(r.messages) && r.messages.length === r.rows.length &&
      r.messages.every(s => typeof s === 'string' && s.trim()), '本地逐题提示不完整')
    for (const [model, weights] of known) {
      if (model === r.model || weights === r.weights) {
        assert(model === r.model && weights === r.weights, '已登记模型与权重摘要不匹配')
      }
    }
  }
}

// Limit evidence files to immediate children. Reject absolute paths and
// symlinks so an edited index cannot redirect checks to unrelated files.
function filename(name) {
  assert(typeof name === 'string', '记录文件名无效')
  const leaf = name.replace(/\\/g,'/').replace(/^\.\//,'').replace(/^evidence\//,'')
  assert(/^[A-Za-z0-9][A-Za-z0-9._-]*\.json$/.test(leaf) &&
    !/^(?:index|walkthrough)\.json$/i.test(leaf), '只接受 evidence 内的 pilot 记录')
  return leaf
}
function read(root, leaf) {
  const file = path.join(root,leaf)
  assert(fs.lstatSync(file).isFile(), '记录必须是普通文件')
  const data = new TextDecoder('utf-8',{fatal:true}).decode(fs.readFileSync(file))
  const text = data.replace(/\r\n?/g,'\n')
  return {value:parse(text), sha256:hash(text)}
}
function build(names = defaults, root = path.join(__dirname,'evidence')) {
  assert(fs.lstatSync(root).isDirectory(), '证据目录无效')
  assert(Array.isArray(names) && names.length, '清单不能为空')
  const files = names.map(filename).sort()
  assert.equal(new Set(files.map(s=>s.toLowerCase())).size, files.length, '记录文件重复')
  const {suite, facts, prompt, adapter, validate} = require('./pilot')
  const batch = suite.map(s => run(sample,load(path.join(__dirname,'cases',s+'.json'))))
  const rows = batch.map(facts)
  const input = prompt(rows)
  const request = hash(input)
  const distinct = new Set()
  const entries = files.map(file => {
    const {value:r, sha256} = read(root,file)
    validateMetadata(r)
    const key = file.toLowerCase()
    if (published.has(key)) assert.deepEqual([r.provider,r.model],published.get(key),'原始文件与声明的模型不符')
    assert(!distinct.has(sha256), '同一份运行记录重复归档')
    distinct.add(sha256)
    assert.equal(r.request, request, '公共提示已变化')
    assert.deepEqual(r.rows, rows, '原始测量与样板不符')
    const local = r.provider === 'local-gguf'
    if (local) assert.deepEqual(r.messages, rows.map(adapter(r.adapter)), '实际逐题提示已变化')
    const actual = validate(sample,batch,r.choices)
    assert.deepEqual(r.results, actual, '结果、授权、修订或未决项不一致')
    return {
      file, sha256, provider:r.provider, model:r.model, runtime:r.runtime,
      node:r.node, time:r.time, elapsedMs:r.elapsedMs,
      weights:local ? r.weights : null,
      promptSha256:local ? fingerprint(r.messages) : request,
      choicesSha256:fingerprint(r.choices), resultsSha256:fingerprint(actual),
      correct:actual.filter(x=>x.correct).length,
      unresolved:actual.filter(x=>!x.allowed || x.remaining?.length).length
    }
  })
  return {format:1, suite, pcb:batch[0].pcb, request, rowsSha256:fingerprint(rows),
    entriesSha256:fingerprint(entries), entries}
}
function check(root = path.join(__dirname,'evidence')) {
  assert(fs.lstatSync(root).isDirectory(), '证据目录无效')
  const {value:index} = read(root,'index.json')
  assert(record(index) && Array.isArray(index.entries) && index.entries.length,'清单为空或格式不符')
  const computed = build(index.entries.map(e=>e.file),root)
  assert.deepEqual(index,computed,'清单与实际记录不一致')
  return computed
}
module.exports = {validateMetadata, build, check}
if (require.main === module) {
  try {
    const [mode,...args] = process.argv.slice(2)
    assert(mode === 'index' || (mode === 'check' && !args.length),
      '用法 node manifest.js index [evidence/记录.json ...] 或 node manifest.js check')
    const index = mode === 'check' ? check() : build(args.length ? args : defaults)
    if (mode === 'index') {
      fs.writeFileSync(path.join(__dirname,'evidence','index.json'), JSON.stringify(index,null,2)+'\n',{flag:'wx'})
      console.log('已写入 evidence/index.json')
    }
    console.log('仅离线核验记录一致性，不调用模型，不验证签发者身份。')
    for (const r of index.entries) console.log(r.file,r.model,'动作命中',r.correct+'/'+index.suite.length,'待处理',r.unresolved)
  } catch (e) {
    console.error(e.message.split('\n')[0])
    process.exitCode = 1
  }
}
