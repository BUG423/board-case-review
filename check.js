'use strict'
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict')
const {findings} = require('./geometry')

function inspect(input) {
  return findings(input, ['pins','mounts','height']).map(i => i.message)
}
module.exports = inspect

function single(rows, predicate, what) {
  const matches = rows.filter(predicate)
  assert(matches.length === 1, what+' 缺失或重复')
  return matches[0]
}

// Legacy EPRO can store multiple FOOTPRINT blocks ahead of the PCB block.
// UUID, not record position or pad number, establishes footprint ownership.
function splitBoard(rows) {
  const docs = []
  for (const row of rows) {
    if (row[0] === 'DOCTYPE') docs.push({type:row[1],rows:[]})
    assert(docs.length, '缺少 DOCTYPE')
    docs.at(-1).rows.push(row)
  }
  const board = single(docs, d => d.type === 'PCB', 'PCB').rows
  const embedded = new Map()
  for (const doc of docs.filter(d => d.type === 'FOOTPRINT')) {
    const uuid = single(doc.rows, z => z[0] === 'HEAD', '封装头')[1]?.uuid
    assert(validId(uuid) && !embedded.has(uuid), '板内封装 ID 非法或重复')
    embedded.set(uuid, doc.rows)
  }
  return {board,embedded}
}
const validId = x => typeof x === 'string' && /^\w+$/.test(x)
const named = x => typeof x === 'string' && x.trim() === x && !!x
const mm = n => +(n*.0254).toFixed(3)
function baseline(root,board,cfg) {
  const readText = f => fs.readFileSync(path.join(root,f),'utf8').replace(/^\uFEFF/,'')
  const read = f => readText(f).split(/\r?\n/).filter(l=>l.trim()).map(JSON.parse)
  const p = require('./strict')(readText('project.json'))
  const b = p.boards?.[board]
  assert(b && validId(b.pcb) && validId(b.schematic), '板名或文档标识错误')
  const sheetDir = 'SHEET/'+b.schematic
  const pages = fs.readdirSync(path.join(root,sheetDir)).filter(f => /\.esch$/i.test(f))
  assert(pages.length === 1 && pages[0] === '1.esch','仅支持单页 1.esch')
  assert(Array.isArray(cfg?.mounts) && cfg.mounts.every(named) && new Set(cfg.mounts).size === cfg.mounts.length,'安装位号格式错误或重复')
  const {board:a,embedded} = splitBoard(read('PCB/'+b.pcb+'.epcb'))
  const s = read(sheetDir+'/1.esch'), posts = new Map(), parts = [], refs = new Set(), ids = new Set()
  const outlines = a.filter(z=>z[0]==='POLY' && z[4]===11)
  const outline = outlines.length === 1 ? outlines[0][6] : null
  const outlineMil = Array.isArray(outline) && outline[0] === 'R' && outline.length >= 5 &&
    outline.slice(1).every(Number.isFinite) && outline[3] > 0 && outline[4] > 0 ? outline : undefined
  for (const [,id,,layer,X,Y,angle] of a.filter(x=>x[0]==='COMPONENT')) {
    assert(validId(id) && !ids.has(id),'元件 ID 非法或重复')
    ids.add(id)
    assert([X,Y,angle].every(Number.isFinite) && [1,2].includes(layer),'元件位置、角度或层非法')
    const attr = k => single(a,z=>z[0]==='ATTR' && z[3]===id && z[7]===k, id+' '+k)[8]
    const ref = attr('Designator'), key = attr('Footprint')
    assert(named(ref) && !refs.has(ref),'位号非法或重复')
    refs.add(ref)
    const sch = single(s,z=>z[0]==='ATTR' && z[3]==='Designator' && z[4]===ref,ref+' 原理图位号')[2]
    const sym = single(s,z=>z[0]==='ATTR' && z[2]===sch && z[3]==='Symbol',ref+' 原理图符号')[4]
    assert(validId(sym) && validId(key),'缺少封装或符号 '+ref)
    const symbol = read('SYMBOL/'+sym+'.esym')
    const pins = symbol.filter(z=>z[0]==='ATTR' && z[3]==='NUMBER').map(z=>z[4])
    const fp = embedded.get(key) ?? read('FOOTPRINT/'+key+'.efoo')
    assert(single(fp,z=>z[0]==='DOCTYPE',ref+' 封装文档')[1]==='FOOTPRINT','封装类型错误 '+ref)
    const header = single(fp,z=>z[0]==='HEAD',ref+' 封装头')[1]
    if (header.uuid!==undefined) assert.equal(header.uuid,key,ref+' 封装 UUID 不符')
    const pads = fp.filter(z=>z[0]==='PAD').map(z=>z[5])
    const assignments = new Map()
    for (const [,,num,net] of a.filter(z=>z[0]==='PAD_NET' && z[1]===id)) {
      assert(named(num) && typeof net==='string',ref+' 焊盘网络非法')
      if (assignments.has(num)) assert.equal(assignments.get(num),net,ref+' 同编号焊盘网络冲突')
      assignments.set(num,net)
    }
    const nets = Object.fromEntries(assignments)
    const x = mm(X), y = mm(-Y)
    if (cfg.mounts.includes(ref)) {
      // Merge opposite faces on the 1 µm reporting grid only.
      const key = [x,y].join()
      if (!posts.has(key)) posts.set(key, {xy:[x,y],faces:new Set()})
      const axis = posts.get(key)
      assert(!axis.faces.has(layer),'同面安装位号重叠 '+ref)
      axis.faces.add(layer)
    }
    const issues = findings({pins,pads,height:cfg.height?.[ref],limit:layer===1?cfg.top:cfg.bottom},['pins','height']).map(i=>i.message)
    for (const n of assignments.keys()) if (!pads.includes(n)) issues.push('网络引用不存在的焊盘 '+n)
    parts.push({ref,x,y,layer,angle,pins,pads,nets,issues})
  }
  assert(parts.length>0,'PCB 无元件')
  for (const z of a.filter(z=>z[0]==='PAD_NET')) assert(ids.has(z[1]),'孤立焊盘网络')
  for (const ref of cfg.mounts) assert(refs.has(ref),'指定安装位号不存在 '+ref)
  const axes = [...posts.values()].map(a=>a.xy)
  const alignment = findings({posts:axes,holes:cfg.holes,tol:cfg.tol},['mounts']).map(i=>i.message)
  return {board,outlineMil,posts:axes,alignment,parts}
}
module.exports.baseline = baseline
module.exports.splitBoard = splitBoard

if (require.main === module) {
  try {
    const [root,board,config] = process.argv.slice(2)
    const cfg = require('./strict')(fs.readFileSync(config,'utf8').replace(/^\uFEFF/,''))
    console.log(JSON.stringify(baseline(root,board,cfg),null,2))
  } catch (e) { console.error(e.message); process.exitCode = 1 }
}
