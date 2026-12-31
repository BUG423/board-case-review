'use strict'

// Geometry is measured in mm. Never infer a dimension from missing data.
const {clearance, leq} = require('./window')
const finite = Number.isFinite
const validSize = x => finite(x) && x >= 0
const label = x => typeof x === 'string' && x.length > 0 && x.trim() === x
const numbers = a => Array.isArray(a) && a.length > 0 && [...a].every(label)
const dim = x => Number(x.toPrecision(12))
const dist = (a,b) => Math.hypot(a[0] - b[0], a[1] - b[1])

// Each hole has unit capacity. Reassign an earlier candidate if a later
// post can only fit there. An input-order greedy assignment is insufficient.
function matchAxes(posts, holes, tol = 0.2, radiusTol = 0.05, requireRadius = false) {
  if (!Array.isArray(posts) || !Array.isArray(holes) || !(posts.length || holes.length) ||
      !validSize(tol) || !validSize(radiusTol)) throw RangeError('孔轴或公差无效')
  const n = requireRadius ? 3 : (posts[0] ?? holes[0])?.length
  for (const set of [posts, holes]) {
    const seen = new Set()
    for (const p of set) {
      if (!Array.isArray(p) || p.length !== n || ![2,3].includes(n) ||
          ![...p].every(finite) || (n === 3 && p[2] <= 0)) throw RangeError('孔位或半径无效')
      const key = p[0] + ',' + p[1]
      if (seen.has(key)) throw RangeError('孔位重复，需核对机械轴')
      seen.add(key)
    }
  }
  const candidates = posts.map(p => {
    const indices = []
    holes.forEach((h,j) => {
      if (leq(dist(p,h), tol, ...p.slice(0,2), ...h.slice(0,2)) &&
          (n === 2 || leq(Math.abs(p[2]-h[2]), radiusTol, p[2], h[2]))) indices.push(j)
    })
    return indices.sort((a,b) => dist(p,holes[a])-dist(p,holes[b]))
  })
  const owner = holes.map(() => -1)
  const unpaired = []
  function augment(i, visited) {
    for (const j of candidates[i]) {
      if (visited.has(j)) continue
      visited.add(j)
      if (owner[j] < 0 || augment(owner[j], visited)) {
        owner[j] = i
        return true
      }
    }
    return false
  }
  for (let i=0; i<posts.length; i++) if (!augment(i,new Set())) unpaired.push(posts[i])
  return {unpaired, extra:holes.filter((_,j) => owner[j] < 0)}
}

function findings(input, sections) {
  const {ref,pins,pads,posts,holes,tol=0.2,radiusTol=0.05,height,limit,edges,center,width,margin} = input ?? {}
  const result = []
  const add = (code,actual,expected,message) => result.push({
    code, ref:label(ref) ? ref : null,
    level:code.endsWith('_UNKNOWN') ? 'unknown' : 'fail',
    actual:actual ?? null, expected:expected ?? null, message
  })
  if (sections.includes('ref') && !label(ref)) add('REF_UNKNOWN',null,'非空位号','位号待核对')
  if (sections.includes('pins')) {
    if (!numbers(pins)) add('PINS_UNKNOWN',null,'符号引脚编号','引脚编号待核对')
    if (!numbers(pads)) add('PADS_UNKNOWN',null,'封装焊盘编号','焊盘编号待核对')
    if (numbers(pins) && numbers(pads)) {
      const present = new Set(pads)
      for (const pin of new Set(pins)) if (!present.has(pin)) add('PAD_MISSING',pads,pin,'无焊盘 '+pin)
      const extra = [...present].filter(n => !pins.includes(n))
      if (extra.length) add('PAD_ROLE_UNKNOWN',extra,pins,'核对无符号引脚的焊盘 '+extra.join(',')+' 是否为机械焊盘')
    }
  }
  if (sections.includes('mounts')) {
    try {
      const {unpaired,extra} = matchAxes(posts,holes,tol,radiusTol)
      for (const p of unpaired) {
        // The nearest candidate is a diagnostic, never a suggested automatic edit.
        const h = holes.reduce((q,h) => !q || dist(p,h) < dist(p,q) ? h : q, null)
        const actual = h && {nearest:h, distance:dim(dist(p,h)), ...(p.length===3 ? {radiusDelta:dim(h[2]-p[2])} : {})}
        add('POST_MISMATCH',actual,{post:p,tol,...(p.length===3 ? {radiusTol} : {})},'支柱错位 '+p)
      }
      if (extra.length) add('HOLE_EXTRA',extra,[],'多余孔 '+extra.length)
    } catch (e) {
      if (!(e instanceof RangeError)) throw e
      add('MOUNT_UNKNOWN',null,'有效孔轴坐标与非负公差',e.message)
    }
  }
  if (sections.includes('height')) {
    if (!validSize(height) || height===0 || !validSize(limit)) add('HEIGHT_UNKNOWN',validSize(height) ? height : null,validSize(limit) ? limit : null,'净高待测')
    else if (!leq(height,limit)) add('HEIGHT_HIGH',height,limit,'超高 '+dim(height-limit)+' mm')
  }
  if (sections.includes('window')) {
    try {
      const {left,right,pass} = clearance(edges,center,width,margin)
      if (!pass) add('WINDOW_CLEARANCE',{left:dim(left),right:dim(right)},margin,'窗口余量不足 '+dim(Math.min(left,right)).toFixed(2)+' mm')
    } catch (e) {
      if (!(e instanceof RangeError)) throw e
      add('WINDOW_UNKNOWN',null,'两侧边缘、中心、宽度和单侧余量','窗口尺寸待核对')
    }
  }
  return result
}

const evaluate = input => findings(input, ['ref','pins','mounts','height','window'])
module.exports = {evaluate, matchAxes, findings}
