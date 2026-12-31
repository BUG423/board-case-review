'use strict'

// No external model calls. Check the permitted actions and replay behaviour
// with an independent geometric oracle and deliberately synthetic answers.
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const {spawnSync} = require('node:child_process')
const {run, load, sample, analyze, hash, apply} = require('./bench')
const {validate, facts, suite, prompt} = require('./pilot')
const {read} = require('./native/read')

const fixture = name => load(path.join(__dirname, 'cases', name + '.json'))
const batch = () => suite.map(name => run(sample, fixture(name)))
const answers = {
  T0:'SHIFT', T1:'WIDEN', T2:'HOLD', T3:'MEASURE',
  T4:'FOOTPRINT', T5:'MOUNTS', T6:'HEADROOM', T7:'KEEP'
}
function workspace(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'board case test-'))
  t.after(() => fs.rmSync(dir, {recursive:true, force:true}))
  return name => path.join(dir, name)
}

// Integer micrometres. A 6 mm body needs 300 µm on each side.
// A shifted window centre must lie in both the interval inside the board
// and the interval covering the body with its required margin.
const boardWidth = 30480
const minHalf = 3300
function oracle(x, center, width, shift, widen) {
  const half = width / 2
  const required = Math.abs(center - x) + minHalf
  if (required <= half) return ['KEEP']
  const options = []
  const low = Math.max(half, x + minHalf - half)
  const high = Math.min(boardWidth - half, x - minHalf + half)
  if (shift && low <= high) options.push('SHIFT')
  if (widen && required <= Math.min(4000, center, boardWidth - center)) options.push('WIDEN')
  return options.length ? options : ['HOLD']
}

test('板边与锁定矩阵：独立校验 1532 种可选动作及模型输入', t => {
  const board = read(sample)
  const cfg = fixture('move')
  assert.deepEqual([board.rect[0], board.rect[2], cfg.body[0], cfg.margin, cfg.maxWidth], [0,30.48,6,0.3,8])
  const seen = new Map()
  let total = 0
  for (const x of [3200,3300,3350,3400,3500,3550,10000,15240,26980,27080,27180,27280]) {
    const b = structuredClone(board)
    b.padCenters.forEach(p => { p.x += x/1000 - b.parts[0].x })
    b.parts[0].x = x/1000
    for (const offset of [-700,-600,-500,-400,-200,0,200,400,500,600,700]) {
      const center = x + offset
      for (const width of [6500,6600,6800,7000,7200]) {
        if (center < width/2 || center + width/2 > boardWidth) continue
        for (const allowShift of [false,true]) for (const allowWiden of [false,true]) {
          const c = {...cfg, center:center/1000, width:width/1000, allowShift, allowWiden}
          const r = analyze(b, c)
          const expected = oracle(x, center, width, allowShift, allowWiden)
          const detail = JSON.stringify({x, center, width, allowShift, allowWiden})
          assert.deepEqual(Object.keys(r.candidates).sort(), expected, detail)
          for (const action of expected) {
            if (action !== 'SHIFT' && action !== 'WIDEN') continue
            const patch = r.candidates[action]
            assert.deepEqual(Object.keys(patch), [action === 'SHIFT' ? 'center' : 'width'], detail)
            const revised = {...c, ...patch}
            const pos = Math.round(revised.center * 1000)
            const half = Math.round(revised.width * 1000) / 2
            assert(half <= Math.min(4000, pos, boardWidth-pos), detail)
            assert(half >= Math.abs(pos-x) + minHalf, detail)
          }
          // Identical observations should admit at least one common answer.
          const key = JSON.stringify(facts({...r, cfg:c}))
          const common = (seen.get(key) || expected).filter(k => expected.includes(k))
          assert(common.length, '相同输入要求互斥动作 ' + key + ' ' + detail)
          seen.set(key, common)
          total++
        }
      }
    }
  }
  assert.equal(total, 1532)
  t.diagnostic('1532 种几何及锁定条件，动作集合与整数微米参考值一致，未调用模型')
})

test('拒绝通过重复字段解锁，且不改动输入文件', t => {
  const file = workspace(t)
  const locked = JSON.stringify(fixture('blocked')).slice(0, -1)
  const input = file('locked.json')
  for (const extra of ['"allowShift":true', '"\\u0061llowShift":true', '"height":1']) {
    const text = locked + ',' + extra + '}'
    fs.writeFileSync(input, text)
    assert.throws(() => load(input))
    assert.equal(fs.readFileSync(input, 'utf8'), text)
  }
  const before = run(sample, fixture('blocked'))
  for (const action of ['SHIFT','WIDEN','KEEP']) assert.throws(() => apply(sample,before,action))
})

test('复算拒绝顺序错乱、空任务、稀疏任务和伪造补丁', () => {
  const rows = batch()
  assert.equal(validate(sample,rows,answers).length, suite.length)
  for (const mutate of [
    a => { a.length = 0 },
    a => { a.pop() },
    a => { delete a[0] },
    a => { a.reverse() },
    a => { a[0].issues = [] },
    a => { a[0].candidates.SHIFT = {center:1000, limit:300} },
    a => { a[0].cfg.allowShift = false }
  ]) {
    const changed = structuredClone(rows)
    mutate(changed)
    assert.throws(() => validate(sample,changed,answers))
  }
})

test('本地回放仅证明一致性，拒绝篡改测量、选择、修订与复核记录', t => {
  const file = workspace(t)
  const records = batch()
  const rows = records.map(facts)
  const base = {
    provider:'synthetic-test', model:'none', rows, request:hash(prompt(rows)),
    choices:answers, results:validate(sample,records,answers)
  }
  function replay(name, mutate, status) {
    const data = structuredClone(base)
    mutate(data)
    const input = file(name+'.json')
    const output = file(name+'.out.json')
    const source = JSON.stringify(data)
    fs.writeFileSync(input, source)
    const p = spawnSync(process.execPath, [path.join(__dirname,'pilot.js'), 'replay', output, input], {
      cwd:path.dirname(input), windowsHide:true, encoding:'utf8', timeout:15000
    })
    assert.ifError(p.error)
    assert.equal(p.status, status, name+' '+p.stderr)
    assert.equal(fs.readFileSync(input,'utf8'), source)
    assert.equal(fs.existsSync(output), status === 0, name)
    if (status === 0) {
      const result = load(output)
      assert.equal(result.provider, 'replay')
      assert.deepEqual(result.results, base.results)
    }
  }
  replay('control', () => {}, 0)
  replay('measurement', v => { v.rows[0].shiftAllowed = false }, 1)
  replay('choice', v => { v.choices.T0 = 'WIDEN' }, 1)
  replay('patch', v => { v.results[0].patch.center = 999 }, 1)
  replay('request', v => { v.results[0].request = 'stale' }, 1)
  replay('remaining', v => { v.results[2].remaining = [] }, 1)
})
