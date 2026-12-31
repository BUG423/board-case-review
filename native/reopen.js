'use strict'
// Native runtime integration is opt-in. No shell; never open the submitted tree
// in place. Make a separate disposable local copy and use offline mode.
const fs = require('node:fs')
const path = require('node:path')
const assert = require('node:assert/strict')
const {execFileSync} = require('node:child_process')
const cli = process.argv[2] || 'lceda-pro'
function run(...args) {
  const raw = execFileSync(cli,args,{windowsHide:true,encoding:'utf8',timeout:100000,maxBuffer:4e6})
  const reply = JSON.parse(raw)
  if(!reply.ok) throw Error(reply.error?.message || 'CLI error')
  return reply.value
}
function probe(root) {
  const file = path.join(root,'Coupon.eprj3')
  const session = run('open','--mode','offline','--path',file)
  assert.ok(session.sessionId)
  const key = String(session.sessionId)
  try {
    assert.equal(session.mode, 'OFFLINE')
    let result
    const deadline = Date.now()+60000
    do {
      result = run('invoke','--session',key,'--code-file',path.join(__dirname,'probe.body'))
    } while(result.pending && Date.now()<deadline)
    assert.ok(!result.pending,'Readiness timeout: '+ result.pending)
    assert.equal(result.components,1)
    assert.deepEqual(result.placements,[['J1',600,-400,1,0]])
    assert.deepEqual(result.holes,[['CIRCLE',150,-150,60],['CIRCLE',1050,-650,60]])
    assert.equal(result.multilayerFills,2)
    assert.equal(result.outlinePolylines,1)
    assert.deepEqual(result.pads,[['1','PROBE_A',550,-400],['2','PROBE_B',650,-400]])
    assert.equal(result.drc.state,'passed')
    assert.equal(result.drc.totalCount,0)
    assert.equal(result.drc.failedItems,0)
    return result
  } finally {
    assert.equal(run('session','close','--session',key,'--destroy').status,'closed')
  }
}
const root = fs.mkdtempSync(path.resolve(process.argv[3] || require('node:os').tmpdir(),'coupon-'))
const dir = path.join(root,'Coupon')
fs.mkdirSync(path.join(dir,'pcb'),{recursive:true})
for(const file of ['Coupon.eprj3','pcb/Coupon.epcb2']) {
  fs.copyFileSync(path.join(__dirname,'Coupon',file),path.join(dir,file))
}
const pcb = path.join(dir,'pcb/Coupon.epcb2')
const validation = run('format','validate','--file',pcb)
assert.equal(validation.ok,true)
assert.equal(validation.summary.error,0)
assert.equal(validation.summary.warning,0)
const before = fs.readFileSync(pcb,'utf8')
const runs = []
for(let i=0;i<2;i++){
  runs.push(probe(dir))
  assert.equal(fs.readFileSync(pcb,'utf8'),before,'Editor rewrote the PCB source')
}
console.log(JSON.stringify({validation:validation.summary,runs},null,2))


