'use strict'
// Reads Twin through a new local offline editor instance. It never opens the original project.
// Usage: node native/Twin/reopen.js [lceda-pro] [scratch-parent]
const fs=require('node:fs'),os=require('node:os'),path=require('node:path')
const {execFileSync}=require('node:child_process')
const assert=require('node:assert/strict'),crypto=require('node:crypto')
const cli=process.argv[2]||'lceda-pro'
const hash=bytes=>crypto.createHash('sha256').update(bytes).digest('hex')
function command(...args){
 const result=JSON.parse(execFileSync(cli,args,{windowsHide:true,timeout:120000,maxBuffer:8e6,encoding:'utf8'}))
 if(!result.ok)throw Error(result.error?.message||'CLI call failed')
 return result.value
}
function run(root){
 const session=command('open','--mode','offline','--path',path.join(root,'Twin.eprj3'))
 assert(session.sessionId)
 const key=String(session.sessionId)
 try{
  assert.equal(session.mode,'OFFLINE')
  const until=Date.now()+90000
  let reply
  do{
   reply=command('invoke','--session',key,'--code-file',path.join(__dirname,'probe.body'))
  }while(reply.pending&&Date.now()<until)
  if(reply.pending)throw Error('Timeout waiting for '+reply.pending)
  return reply
 }finally{
  assert.equal(command('session','close','--session',key,'--destroy').status,'closed')
 }
}
function main(){
 const root=fs.mkdtempSync(path.join(path.resolve(process.argv[3]||os.tmpdir()),'twin-'))
 const dir=path.join(root,'Twin')
 const files=['Twin.eprj3','pcb/Twin.epcb2']
 const fingerprints=()=>files.map(k=>hash(fs.readFileSync(path.join(dir,k))))
 fs.mkdirSync(path.join(dir,'pcb'),{recursive:true})
 for(const k of files)fs.copyFileSync(path.join(__dirname,k),path.join(dir,k))
 const before=fingerprints()
 const validation=command('format','validate','--file',path.join(dir,files[1]))
 assert.equal(validation.ok,true)
 assert.equal(validation.summary.error,0)
 assert.equal(validation.summary.warning,0)
 const runs=[]
 for(let i=0;i<2;i++){
  const v=run(dir)
  assert.equal(fingerprints()[1],before[1],'PCB bytes changed during offline reopen')
  // The editor may normalise whitespace in the project index on first load.
  const readIndex=folder=>JSON.parse(fs.readFileSync(path.join(folder,files[0]),'utf8'))
  assert.deepEqual(readIndex(dir),readIndex(__dirname),'Project fields changed during offline reopen')
  if(v.drc.state!=='passed'||v.drc.totalCount!==0||v.drc.failedItems!==0)
   throw Error('DRC failure: '+JSON.stringify(v.drc).slice(0,2400))
  require('./verify').verify(v)
  runs.push(v)
 }
 console.log(JSON.stringify({projectSha256:before[0],pcbSha256:before[1],validation:validation.summary,runs},null,2))
}
if(require.main===module)main()
