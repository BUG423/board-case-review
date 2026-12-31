'use strict'

// Synthetic Coupon only. No model execution or network access.
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const {sample, load} = require('./bench')
const {plan, finish, request} = require('./assist')
const fixture = name => load(path.join(__dirname, 'cases', name + '.json'))

test('相同几何和权限，公差来源改变时可行工具相反', () => {
  const cfg = {...fixture('widen'), allowShift:true, maxWidth:7.9}
  const observations = []
  for (const [edgeError, bodyEdgeGrowth, expected, reason] of [
    [0.15, 0, 'SHIFT', 'WINDOW_WIDTH'],
    [0, 0.21, 'WIDEN', 'WINDOW_GAP']
  ]) {
    const budget = {
      ...fixture('tolerance'), assemblyShift:0,
      window:{centerError:0, bodyCenterError:0, edgeError, bodyEdgeGrowth}
    }
    const p = plan(sample, cfg, budget)
    const {id, ...visible} = request(p)
    observations.push(visible)
    for (const action of ['SHIFT', 'WIDEN']) {
      const result = finish(sample, cfg, budget, {id, action})
      assert.equal(result.valid, action === expected)
      assert.equal(visible.forecast[action].valid, result.valid)
      if (action === expected) {
        const patch = action === 'SHIFT' ? {center:15.24} : {width:7.82}
        assert.deepEqual(result.revised, {...cfg, ...patch})
      } else {
        assert.equal(result.revised, null)
        assert(result.proof.issues.some(i => i.code === reason))
      }
    }
  }
  // The request fingerprint alone cannot tell a reviewer which move works.
  assert.notDeepEqual(observations[0], observations[1])
})

test('两侧板边的 144 组公差与平移约束', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'coupon edge-'))
  t.after(() => fs.rmSync(dir, {recursive:true, force:true}))
  const source = fs.readFileSync(sample, 'utf8')
  const budget = fixture('tolerance')
  const cfg = fixture('move')
  assert.deepEqual([cfg.width, cfg.body[0], cfg.margin, cfg.allowShift, cfg.allowWiden],
    [7, 6, 0.3, true, false])
  // Independent integer µm oracle. A 7 mm slot needs at least 3590 µm
  // from the edge to its centre (3500 + 30 + 40 + 20). The body extends
  // 3000 µm on each side, with 300 µm margin and 150 µm worst-case loss.
  // This leaves at most 50 µm between the slot centre and the part centre.
  const boardWidth = 30480, edge = 3590, allowance = 50
  let total = 0, feasible = 0
  for (const flip of [false,true]) for (const mil of [135,140,145,150,155,160]) {
    const board = path.join(dir, (flip ? 'R' : 'L') + mil + '.epcb2')
    const position = flip ? 1200 - mil : mil
    const copy = source.replace('"x":600,"y":-400', '"x":' + position + ',"y":-400')
    assert.notEqual(copy, source, 'Coupon 器件坐标格式变化，需复核样板')
    fs.writeFileSync(board, copy, {flag:'wx'})
    const x = position * 254 / 10
    const low = Math.max(edge, x - allowance)
    const high = Math.min(boardWidth - edge, x + allowance)
    for (const offset of [3500,3510,3550,3590,3600,3650,3700,3800,3900,4000,4100,4200]) {
      const center = (flip ? boardWidth - offset : offset) / 1000
      const c = {...cfg, center}
      const p = plan(board, c, budget)
      const detail = JSON.stringify({position, center, low, high, options:p.options})
      assert.equal(p.before.p.x, x / 1000, detail)
      let found = false
      for (const action of p.options) {
        const r = finish(board, c, budget, {id:p.id, action})
        if (!r.valid) {
          assert.equal(r.revised, null, detail)
          continue
        }
        const chosen = r.revised || c
        assert.deepEqual(chosen, {...c, center:chosen.center}, detail)
        assert(chosen.center >= low/1000 && chosen.center <= high/1000, detail)
        found = true
      }
      assert.equal(found, low <= high, detail)
      if (found) feasible++
      total++
    }
  }
  assert.equal(total, 144)
  assert.equal(feasible, 120)
  t.diagnostic('144 组镜像板边案例，120 组有解，24 组应拦截，公差计算与参考区间一致')
})
