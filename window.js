'use strict'
// Guard exact decimal boundaries against a few floating-point rounding units.
// Zero tolerance is deliberately not relaxed for dimensional comparisons.
function leq(a,b,...scale) {
  if (![a,b,...scale].every(Number.isFinite)) throw RangeError('不可表示的尺寸')
  return a <= b || (b !== 0 && a-b <= 4 * Number.EPSILON * Math.max(Math.abs(a),Math.abs(b),...scale.map(Math.abs)))
}

// EDA top view: footprint and component in mil, output mm with Y down.
function project(point,origin,placement,deg) {
  if (![point,origin,placement].every(p => Array.isArray(p) && p.length === 2 && [...p].every(Number.isFinite)) ||
      !Number.isFinite(deg)) throw TypeError('invalid coordinate')
  const [px,py] = point, [ox,oy] = origin, [cx,cy] = placement
  const t=deg%360*Math.PI/180, x=px-ox,y=py-oy
  const out = [(cx+x*Math.cos(t)-y*Math.sin(t))*.0254, -(cy+x*Math.sin(t)+y*Math.cos(t))*.0254]
  if (!out.every(Number.isFinite)) throw RangeError('invalid projection')
  return out
}

function clearance(edges,center,width,margin) {
  if (!Array.isArray(edges) || edges.length < 2 || ![...edges,center,width,margin].every(Number.isFinite) ||
      width <= 0 || margin < 0) throw RangeError('invalid span')
  const low=edges.reduce((a,b)=>Math.min(a,b)), high=edges.reduce((a,b)=>Math.max(a,b))
  if (low === high) throw RangeError('invalid span')
  const left=low-(center-width/2), right=center+width/2-high
  if (![left,right].every(Number.isFinite)) throw RangeError('invalid gap')
  return {left,right,pass:leq(margin,Math.min(left,right),low,high,center,width)}
}
module.exports={project,clearance,leq}
