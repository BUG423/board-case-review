'use strict'
// Fixed source pair only. Test fixture is embedded to avoid resolving any other user-supplied file.
// These hashes identify the reviewed source version. They cannot authenticate an untrusted project.
const fs=require('node:fs')
const os=require('node:os')
const path=require('node:path')
const assert=require('node:assert/strict')
const {createHash}=require('node:crypto')
const {spawnSync}=require('node:child_process')
const fixed={
 'panel-core.js':'35e3350261be8bba4c672ba8213ed7e32fe746f90b0190d1fc7e52f3919afff1',
 'panel-oracle.test.js':'2372e53a3ba23dd099e27b67e887f2ac1faca9dfc1a30c9336d3c3e753c226bc'
}
const twin={
 width:50.8,minWeb:.8,edgeError:.05,drift:.10,step:.02,recut:false,
 slots:[{ref:'J1',x:20.32,body:8,margin:.30,center:20.52,width:8.8,maxWidth:10,maxShift:.6,allowShift:true,allowWiden:true},
        {ref:'J2',x:30.48,body:8,margin:.30,center:30.28,width:8.8,maxWidth:10,maxShift:.6,allowShift:true,allowWiden:true}]
}
function verified(name){
 assert(Object.hasOwn(fixed,name))
 const file=path.join(__dirname,name)
 const stat=fs.lstatSync(file)
 assert(stat.isFile()&&stat.size<256*1024,'测试源文件缺失或不是普通文件')
 const s=fs.readFileSync(file,'utf8').replace(/\r\n?/g,'\n')
 assert.equal(createHash('sha256').update(s).digest('hex'),fixed[name],name+' 已变化，需复审故障与断言再做试验')
 return s
}
// Each row describes one conceptual error. Two upper bound checks share the same expression.
const changes=[
 ['中肋只扣单侧误差','/2-2*e','/2-e'],
 ['保留中心取代保留宽度','(u,v)=>u.growth-v.growth||u.shift-v.shift','(u,v)=>u.shift-v.shift||u.growth-v.growth'],
 ['只查名义宽度上限','max-2*e','max',2],
 ['返修不留加工偏差','Math.abs(c-s.center)+e','Math.abs(c-s.center)'],
 ['强制重切未改的窗口','p.recut&&(k!==0||need>s.original)','p.recut'],
 ['抹掉半微米尾差','(r.size+l.size)/2','Math.floor((r.size+l.size)/2)'],
 ['错拒恰好合格的中肋','if(gap<rib)','if(gap<=rib)'],
 ['外侧余料漏计误差','Math.min(c,w-c)-size/2-e','Math.min(c,w-c)-size/2'],
 ['忽略禁止平移','shift:s.allowShift?shift:0','shift:shift'],
 ['就近舍入代替向上进位','Math.ceil((Math.max','Math.round((Math.max'],
 ['漏计装配漂移','const budget=delta+e','const budget=e'],
 ['漏掉保留最厚中肋的解','const plans=Array.from(new Set(best.filter(Boolean)),show)','const plans=Array.from(new Set(best.slice(0,2).filter(Boolean)),show)']
]
function main(){
 assert.equal(process.argv.length,2,'无参数运行，不能传入其他脚本或工程')
 const original=verified('panel-core.js'),test=verified('panel-oracle.test.js')
 const variants=changes.map(([label,from,to,count=1])=>{
  assert.equal(original.split(from).length-1,count,'故障替换位置有误 '+label)
  return [label,original.replaceAll(from,to)]
 })
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'panel-challenge-'))
 const core=path.join(dir,'panel-core.js'),probe=path.join(dir,'run.cjs')
 const cases=path.join(dir,'cases'),sample=path.join(cases,'twin.json')
 const env={}
 for(const key of ['SystemRoot','TEMP','TMP','TMPDIR','HOME'])if(process.env[key])env[key]=process.env[key]
 function trial(label,src,baseline){
  fs.writeFileSync(core,src,{flag:'wx'})
  const run=spawnSync(process.execPath,['--test','--test-reporter=tap','run.cjs'],{
   cwd:dir,encoding:'utf8',env,timeout:45000,windowsHide:true
  })
  fs.unlinkSync(core)
  if(run.error)throw run.error
  const stat=key=>Number(run.stdout.match(new RegExp('^# '+key+' ([0-9]+)$','m'))?.[1])
  const fails=stat('fail')
  assert(stat('tests')===2&&stat('pass')+fails===2,'子测试未完整执行')
  if(baseline){
   assert.equal(run.status,0,'原版未通过，终止对照')
   assert.equal(fails,0)
   console.log('原始版本通过全部对照')
   return
  }
  // Infrastructure failures, syntax errors and timeouts do not count as successful detection.
  assert(run.status===1&&fails>0&&run.stdout.match(/ERR_ASSERTION/g)?.length===fails,'未由断言识别故障或运行异常，需复查 '+label)
  console.log('已检出  '+label)
 }
 try{
  fs.mkdirSync(cases)
  fs.writeFileSync(sample,JSON.stringify(twin),{flag:'wx'})
  fs.writeFileSync(probe,test,{flag:'wx'})
  trial('原版',original,true)
  for(const [label,src] of variants)trial(label,src,false)
  console.log('断言检出 '+variants.length+'/'+variants.length+' 个预设错误实现。仅反映本次软件试验，不证明实物适配或真实缺陷检出率。')
 }finally{
  for(const f of [core,probe,sample])if(fs.existsSync(f))fs.unlinkSync(f)
  if(fs.existsSync(cases))fs.rmdirSync(cases)
  fs.rmdirSync(dir)
 }
}
if(require.main===module)try{main()}catch(err){console.error(err.message);process.exitCode=1}
