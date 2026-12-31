'use strict'
const fs = require('node:fs')
const assert = require('node:assert/strict')
const {isDeepStrictEqual} = require('node:util')
const {matchAxes} = require('./geometry')
const label = s => typeof s === 'string' && s.trim() !== ''

function checkHoles(actual,expected,tolerance=0.05) {
  if (!Array.isArray(actual) || !Array.isArray(expected) || actual.length !== expected.length) throw Error('孔数不符')
  const {unpaired} = matchAxes(expected,actual,tolerance,tolerance,true)
  if (unpaired.length) throw Error('孔位或半径不符')
  return true
}

// Compare chains of unlocked straight segments only in explicitly permitted
// nets. Retain every junction, end and layer/width transition. A moved
// intermediate point can still interfere electrically, so DRC is separate.
function routes(lines) {
  const groups = new Map(), result = []
  for (const {startX,startY,endX,endY,zIndex,...attrs} of lines) {
    assert([startX,startY,endX,endY,attrs.width].every(Number.isFinite) &&
      attrs.width > 0 && Number.isInteger(attrs.layerId),'放行走线参数非法')
    const key = JSON.stringify(attrs,Object.keys(attrs).sort())
    assert(Object.values(attrs).every(v=>v===null || typeof v!=='object'),'不支持复杂走线属性')
    if (!groups.has(key)) groups.set(key,new Map())
    const graph = groups.get(key)
    const a = [startX,startY].join(), b = [endX,endY].join()
    assert(a!==b && !graph.get(a)?.has(b),'零长或重复走线')
    for (const [x,y] of [[a,b],[b,a]]) {
      if (!graph.has(x)) graph.set(x,new Set())
      graph.get(x).add(y)
    }
  }
  for (const [key,graph] of groups) {
    const junctions = new Set([...graph.keys()].filter(k=>graph.get(k).size!==2))
    let used = 0
    const seen = new Set()
    for (const from of junctions) for (const next of graph.get(from)) {
      if (seen.has(from+'>'+next)) continue
      let last = from, here = next
      for (;;) {
        assert(!seen.has(last+'>'+here),'走线环路')
        seen.add(last+'>'+here)
        seen.add(here+'>'+last)
        used++
        if (junctions.has(here)) break
        const [a,b] = graph.get(here)
        ;[last,here] = [here, a===last ? b : a]
      }
      assert(from!==here,'不支持闭合走线')
      result.push(JSON.stringify([key,[from,here].sort()]))
    }
    const total = [...graph.values()].reduce((n,g)=>n+g.size,0)/2
    assert(used===total,'不支持闭合走线')
  }
  return result.sort()
}

function audit(text,{allowLines=[]}={}) {
  assert(Array.isArray(allowLines) && allowLines.every(label),'走线授权参数无效')
  const allowed = new Set(allowLines), seen = new Set(), footprints = new Set()
  const refs = new Map(), signals = new Map(), ids = new Set(), locked = {}
  const holes = [], lines = []
  let board = false, scope, boards = 0, physical = 0
  for (const line of text.replace(/^\uFEFF/,'').split(/\r?\n/)) {
    if (!line.trim()) continue
    const pos = line.indexOf('||')
    assert(pos>0,'记录格式不支持')
    const {type,id,ticket,...flags} = require('./strict')(line.slice(0,pos))
    const v = require('./strict')(line.slice(pos+2).replace(/\|$/,'') || '{}')
    assert(label(type) && v && typeof v==='object' && !Array.isArray(v),'记录格式无效')
    if (type==='DOCHEAD') {
      board = v.docType==='PCB'
      if (board) {
        assert.equal(++boards,1,'仅支持一个 PCB 文档')
        scope = 'PCB'
      } else if (v.docType==='FOOTPRINT') {
        assert(label(v.uuid) && !footprints.has(v.uuid),'封装 UUID 缺失或重复')
        footprints.add(v.uuid)
        scope = 'FOOTPRINT:'+v.uuid
        locked[scope] = true
      } else scope = null
      continue
    }
    if (!scope) continue
    const key = JSON.stringify([scope,type,id])
    assert(label(id) && !seen.has(key),'记录 ID 缺失或重复 '+key)
    seen.add(key)
    if (board) {
      if (type==='COMPONENT') {
        assert([v.x,v.y,v.angle].every(Number.isFinite) && [1,2].includes(v.layerId),'无效元件位置、角度或层')
        ids.add(id)
      }
      if (type==='ATTR' && v.key==='Designator') {
        assert(label(v.value) && !refs.has(v.parentId),'位号为空或重复记录')
        refs.set(v.parentId,v.value)
      }
      if (type==='PAD_NET') {
        const [kind,parent,num] = require('./strict')(id)
        assert(kind==='PAD_NET' && label(parent) && label(num) && typeof v.padNet==='string','无效网络记录')
        if (!signals.has(parent)) signals.set(parent,new Map())
        const pads = signals.get(parent)
        if (pads.has(num)) assert.equal(pads.get(num),v.padNet,'同编号焊盘网络冲突')
        pads.set(num,v.padNet)
      }
      if (type==='FILL' && v.layerId===12) {
        assert(Array.isArray(v.path),'无效 FILL')
        for (const path of v.path) if (path[0]==='CIRCLE') {
          assert(path.length===4 && path.slice(1).every(Number.isFinite) && path[3]>0,'孔位或半径无效')
          holes.push(path.slice(1))
        }
      }
      if (['COMPONENT','VIA','POLY','LINE','ARC','PAD','FILL'].includes(type)) physical++
      if (type==='LINE' && allowed.has(v.netName) && v.locked===false && !Object.keys(flags).length) {
        lines.push(v)
        continue
      }
    }
    if (['ACTIVE_LAYER','PREFERENCE','ELE_PLACEHOLDER'].includes(type)) continue
    locked[key] = {v,flags}
  }
  assert(boards===1 && physical>0,'未找到有效 PCB 实体')
  for (const id of [...refs.keys(),...signals.keys()]) assert(ids.has(id),'孤立位号或网络')
  assert(refs.size===ids.size && new Set(refs.values()).size===ids.size,'位号缺失或重复')
  const nets = Object.fromEntries([...refs].map(([id,ref])=>[ref,Object.fromEntries(signals.get(id) ?? [])]))
  return {locked,holes,count:lines.length,nets,chains:routes(lines)}
}

function compare(before,after,options) {
  const a = audit(before,options), b = audit(after,options)
  const keys = new Set([...Object.keys(a.locked),...Object.keys(b.locked)])
  for (const key of keys) if (!isDeepStrictEqual(a.locked[key],b.locked[key])) throw Error('保护记录变化 '+key)
  assert(isDeepStrictEqual(a.nets,b.nets),'网络变化')
  assert(isDeepStrictEqual(a.chains,b.chains),'放行走线端点、分叉、层、线宽或属性变化')
  return {protectedRecords:keys.size,segments:[a.count,b.count],holes:b.holes,parts:Object.keys(b.nets).length}
}
module.exports = audit
module.exports.checkHoles = checkHoles
module.exports.compare = compare

if (require.main===module) {
  try {
    const [a,b,...args] = process.argv.slice(2), allowLines = []
    while (args.length) {
      assert(args.shift()==='--allow-line' && label(args[0]),'用法：node delta.js before.epcb2 after.epcb2 [--allow-line NET]')
      allowLines.push(args.shift())
    }
    console.log(JSON.stringify(compare(fs.readFileSync(a,'utf8'),fs.readFileSync(b,'utf8'),{allowLines})))
  } catch (e) { console.error(e.message); process.exitCode=1 }
}
