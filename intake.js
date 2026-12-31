'use strict'

// Static offline intake. Only source modules are embedded. No project files.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto')
const {analyze,round}=require('./bench')

function template(ref) {
  if(typeof ref!=='string'||!ref.trim()||ref!==ref.trim()||ref.length>128||
    /[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/.test(ref))throw Error('位号含控制字符、空白或过长，请人工核对。')
  return {ref,pins:[],posts:[],tol:null,radiusTol:null,height:null,limit:null,
    axis:null,body:null,center:null,width:null,margin:null,maxWidth:null,
    allowShift:false,allowWiden:false}
}

function precheck(board,ref,cfg,analyze,template){
  if(!board||!cfg||typeof cfg!=='object'||Array.isArray(cfg)||ref!==cfg.ref)
    throw Error('约束位号必须与所选器件完全一致。')
  const p=board.parts.find(p=>p.ref===ref)
  if(!p||p.layer!==1)throw Error('本页仅对顶层器件做板壳预检。')
  const blank=template(ref), missing=[]
  for(const k of Object.keys(blank)){
    if(!Object.hasOwn(cfg,k)||cfg[k]===null||
      (['pins','posts'].includes(k)&&(!Array.isArray(cfg[k])||!cfg[k].length)))missing.push(k)
  }
  if(missing.length)throw Error('待补充字段：'+missing.join('、'))
  if(cfg.posts.length>256||cfg.pins.length>4096||board.holes.length>256)
    throw Error('孔轴或引脚数量超出页面预检范围。')
  if(!cfg.posts.every(p=>Array.isArray(p)&&p.length===3&&p.every(Number.isFinite)&&p[2]>0))
    throw Error('支柱轴需填写 [X, Y, 对应孔的目标半径]。')
  const result=analyze(board,cfg)
  return {ref,issues:result.issues.map(i=>({code:i.code,message:i.message})),gap:result.gap}
}

// Check expansion before walking a footprint once per placement. Avoid letting
// a tiny repeated definition create millions of projected pads in the worker.
function limits(docs){
  let count=0,expanded=0
  for(const d of docs.values())for(const {type,v} of d.items){
    if(type==='COMPONENT'&&++count>3000)throw Error('元件超过 3000 个，请改用本地命令行。')
    if(type==='ATTR'&&v.key==='Footprint'&&d.kind==='PCB')expanded+=docs.get(v.value)?.items.length||0
    if(type==='ATTR'&&v.key==='Designator'&&typeof v.value==='string'&&v.value.length>128||
       type==='PAD'&&typeof v.num==='string'&&v.num.length>128)throw Error('位号或焊盘编号过长。')
  }
  if(expanded>80000)throw Error('重复封装展开后的图元过多，请改用本地命令行。')
}

function handleWorker(read,strict,analyze,template,limits,precheck){
  let board
  self.onmessage=({data:{id,kind,bytes,ref}})=>{
    try{
      if(kind==='board')board=null
      const max=kind==='board'?8*1024*1024:128*1024
      if(!(bytes instanceof ArrayBuffer)||!bytes.byteLength||bytes.byteLength>max)throw Error('文件大小无效或超出限制。')
      const s=new TextDecoder('utf-8',{fatal:true}).decode(bytes)
      if(kind==='board'){
        limits(read.records(s))
        const b=read.parse(s)
        if(!b.parts.length)throw Error('没有可选器件。')
        if(b.padCenters.length>25000||b.holes.length>3000)throw Error('图元超出预览范围，请改用本地命令行。')
        board=b
        // Net names and the original file never need to leave the worker.
        const {rect,holes,footprintHoles,padCenters,displayOrigin,warnings}=b
        const parts=b.parts.map(({ref,x,y,layer,angle,pads})=>({ref,x,y,layer,angle,pads}))
        self.postMessage({id,kind,result:{parts,rect,holes,footprintHoles,padCenters,displayOrigin,warnings}})
      }else if(kind==='config'){
        self.postMessage({id,kind,result:precheck(board,ref,strict(s),analyze,template)})
      }else throw Error('未知操作。')
    }catch(e){
      self.postMessage({id,kind,error:String(e.message||'读取失败，请核对格式。').slice(0,500)})
    }
  }
}

// Compile a fixed list of local CommonJS modules into a plain JS file.
function workerSource(){
  const local=name=>fs.readFileSync(path.join(__dirname,name+'.js'),'utf8')
  const raw=local('native/read')
  const begin=raw.indexOf('const strict = '), end=raw.indexOf('function read(file)')
  if(begin<0||end<=begin)throw Error('原生读取器入口变化，需重新审查静态封装。')
  const native=raw.slice(begin,end)+'\nmodule.exports={records,parse}'
  const wrap=(key,body)=>`lib['${key}']=(()=>{const module={exports:{}};\n${body}\nreturn module.exports})();`
  return `'use strict';
const lib=Object.create(null),require=name=>lib[name];
${wrap('../strict',local('strict'))}
${wrap('./native',native)}
${wrap('./window',local('window'))}
${wrap('./geometry',local('geometry'))}
const {project,clearance}=require('./window'),{evaluate}=require('./geometry');
const assert=(ok,msg)=>{if(!ok)throw Error(msg)},round=${round.toString()};
${analyze.toString()}
${template.toString()}
${limits.toString()}
${precheck.toString()}
${handleWorker.toString()}
handleWorker(require('./native'),require('../strict'),analyze,template,limits,precheck);
`.replace(/\r\n?/g,'\n')
}

function start(source,template){
  const el=id=>document.getElementById(id)
  const text=(id,v)=>{el(id).textContent=v}
  const plain=x=>String(x).replace(/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/g,'�')
  const num=x=>Number.isFinite(x)?String(+x.toFixed(8)):'—'
  const xy=p=>'('+num(p.x)+', '+num(p.y)+')'
  let board=null,worker=null,active=null,serial=0,timer
  function reset(){
    clearTimeout(timer)
    serial++
    worker?.terminate()
    board=active=worker=null
    for(const k of ['board','config','search'])el(k).value=''
    for(const k of ['parts','chart','notes','result','location','pins','holes','total','help','caption','padList','origin'])el(k).replaceChildren()
    el('loaded').hidden=true
    el('template').disabled=true
    el('config').disabled=true
    text('status','等待本地 PCB 文件。')
  }
  function message(v,bad=false){
    text('status',plain(v))
    el('status').className=bad?'error':''
  }
  function result(v='',state=''){
    text('result',v.split('\n').map(plain).join('\n').trimEnd())
    el('result').className=state
  }
  function ready(){
    const ref=active?.ref
    if(ref===undefined)throw Error('请先选择位号。')
    return template(ref)
  }
  function preview(){
    const target=el('chart')
    target.replaceChildren()
    const pads=board.padCenters.filter(p=>p.ref===active.ref)
    const frame=board.rect
    let x0=active.x,x1=active.x,y0=active.y,y1=active.y
    function add(x,y,r=0){
      x0=Math.min(x0,x-r);x1=Math.max(x1,x+r)
      y0=Math.min(y0,y-r);y1=Math.max(y1,y+r)
    }
    if(frame){add(frame[0],frame[1]);add(frame[0]+frame[2],frame[1]+frame[3])}
    for(const p of [...board.parts,...pads])add(p.x,p.y)
    for(const h of board.holes)add(...h)
    for(const item of board.footprintHoles)add(...item.hole)
    const scale=Math.min(516/Math.max(1,x1-x0),298/Math.max(1,y1-y0))
    const X=x=>280+(x-(x0+x1)/2)*scale,Y=y=>172+(y-(y0+y1)/2)*scale
    function shape(tag,attrs){
      const node=document.createElementNS('http://www.w3.org/2000/svg',tag)
      for(const [k,v] of Object.entries(attrs))node.setAttribute(k,v)
      target.append(node)
    }
    if(frame)shape('rect',{x:X(frame[0]),y:Y(frame[1]),width:frame[2]*scale,height:frame[3]*scale,
      fill:'#e4f5ed',stroke:'#247861','stroke-width':1.6})
    for(const p of board.parts)shape('circle',{cx:X(p.x),cy:Y(p.y),r:2.3,fill:'#729d98'})
    function bore([x,y,r],color){
      shape('circle',{cx:X(x),cy:Y(y),r:r*scale,fill:'none',stroke:color,'stroke-width':1.7})
    }
    for(const h of board.holes)bore(h,'#17644c')
    for(const h of board.footprintHoles.slice(0,2000))bore(h.hole,'#7d49b7')
    for(const p of pads.slice(0,1500))shape('circle',{cx:X(p.x),cy:Y(p.y),r:3.5,fill:'#134f99'})
    shape('path',{d:'M-10 0H10M0 -10V10',transform:'translate('+X(active.x)+' '+Y(active.y)+')',stroke:'#b93611','stroke-width':3})
    text('caption',(frame?'板框包络 '+num(frame[2])+' × '+num(frame[3])+' mm':'板框未识别，仅按坐标定位')+
      '。当前位号可投影焊盘中心 '+pads.length+' 个。'+
      (pads.length>1500||board.footprintHoles.length>2000?'图中仅展示前 1500 个所选焊盘和前 2000 个封装孔。':''))
    text('padList',pads.slice(0,100).map(p=>plain(p.num)+'  '+xy(p)).join('\n')||'没有可用焊盘坐标。')
  }
  function select(){
    serial++
    clearTimeout(timer)
    result()
    active=el('parts').value===''?null:board.parts[Number(el('parts').value)]
    el('template').disabled=el('config').disabled=true
    for(const k of ['location','pins','padList','chart','caption','help'])el(k).replaceChildren()
    if(!active){text('help','没有匹配位号，请调整搜索条件。');return}
    const p=active
    text('location',plain(p.ref)+'　'+(p.layer===1?'顶层':'底层')+'　'+num(p.angle)+'°　'+xy(p)+' mm')
    text('pins','实体焊盘编号　'+(p.pads.map(plain).join('、')||'未找到'))
    preview()
    try{
      ready()
      el('template').disabled=false
      el('config').disabled=p.layer!==1
      text('help',p.layer===1?'模板仅预填位号，两个修改开关默认锁定。补完必填项后可加载 JSON。':'底层器件可查看与导出空模板。本页不执行底层板壳预检。')
    }catch(e){text('help',plain(e.message))}
  }
  function search(){
    if(!board)return
    const typed=el('search').value.trim(),term=typed.toLowerCase()
    const box=el('parts')
    box.replaceChildren()
    let first='',exact=''
    board.parts.forEach((p,i)=>{
      if(!p.ref.toLowerCase().includes(term))return
      const option=document.createElement('option')
      option.value=String(i)
      option.textContent=plain(p.ref)+' · '+(p.layer===1?'顶层':'底层')
      if(first==='')first=option.value
      if(p.ref===typed||!exact&&p.ref.toLowerCase()===term)exact=option.value
      box.append(option)
    })
    box.value=exact||first
    select()
  }
  function display(b){
    board=b
    el('loaded').hidden=false
    text('total',b.parts.length+' 个器件　'+b.holes.length+' 个板级圆孔　'+b.footprintHoles.length+' 个封装孔')
    text('origin',b.displayOrigin?'标尺原点位于绝对坐标 ('+b.displayOrigin.map(num).join(', ')+') mm。':'标尺原点未知。')
    text('holes',b.holes.slice(0,100).map(([x,y,r])=>'('+[x,y,r].map(num).join(', ')+')').join('\n')||'未识别板级圆孔。')
    text('notes',b.warnings.length?'全板 '+b.warnings.length+' 条提醒。\n'+b.warnings.slice(0,100).map(plain).join('\n'):'读取器未给出提醒。尚未验证装配。')
    el('notes').className=b.warnings.length?'error':''
    message('本地解析完成。可搜索位号并下载约束模板。')
    search()
  }
  function answer({data:{id,kind,error,result:data}}){
    if(id!==serial)return
    clearTimeout(timer)
    if(error){
      if(kind==='board'){reset();message(error,true)}
      else result(error,'error')
    }else if(kind==='board')display(data)
    else if(active&&active.ref===data.ref){
      const g=data.gap,warning=data.issues.length
      const gap=g?'轴向两侧余量 '+num(g.left)+' / '+num(g.right)+' mm。':'开窗余量未知。'
      result((warning?'待复核 '+warning+' 项。':'当前名义约束通过，仍需核对公差及试装。')+gap+'\n'+
        data.issues.slice(0,100).map(i=>i.code+'　'+i.message).join('\n'),warning?'error':'good')
    }
  }
  async function receive(files,kind){
    if(kind==='board')reset()
    else result('正在读取约束。')
    const id=++serial
    clearTimeout(timer)
    try{
      if(!files||files.length!==1)throw Error('请一次选择一个文件。')
      const file=files[0],isBoard=kind==='board'
      if(!file.name.toLowerCase().endsWith(isBoard?'.epcb2':'.json'))throw Error(isBoard?'请选择单板 .epcb2。':'请选择独立的 .json 约束。')
      if(!file.size||file.size>(isBoard?8388608:131072))throw Error('文件为空或超限。PCB 上限 8 MiB，约束上限 128 KiB。')
      if(!isBoard&&(!worker||active?.layer!==1))throw Error('请先选择顶层器件。')
      if(isBoard){
        message('正在本地解析…')
        const url=URL.createObjectURL(new Blob([source],{type:'text/javascript'}))
        try{worker=new Worker(url)}finally{URL.revokeObjectURL(url)}
        worker.onmessage=answer
        const local=worker
        worker.onerror=()=>{if(local===worker){reset();message('本地解析器不可用，请检查浏览器的 Worker 支持。',true)}}
      }
      const bytes=await file.arrayBuffer()
      if(id!==serial)return
      timer=setTimeout(()=>{if(id===serial){reset();message('解析超时，已释放本次输入。',true)}},15000)
      worker.postMessage({id,kind,bytes,ref:active?.ref},[bytes])
    }catch(e){
      if(id!==serial)return
      if(kind==='board'){reset();message(e.message,true)}
      else result(e.message,'error')
    }
  }
  el('template').addEventListener('click',()=>{
    try{
      const url=URL.createObjectURL(new Blob([JSON.stringify(ready(),null,2)+'\n'],{type:'application/json'}))
      const a=document.createElement('a')
      a.href=url
      a.download='constraints.json'
      a.click()
      setTimeout(()=>URL.revokeObjectURL(url),10000)
    }catch(e){text('help',plain(e.message))}
  })
  for(const key of ['board','config'])el(key).addEventListener('change',()=>{
    const files=Array.from(el(key).files)
    el(key).value=''
    receive(files,key)
  })
  document.addEventListener('dragover',e=>e.preventDefault())
  document.addEventListener('drop',e=>{
    e.preventDefault()
    const files=Array.from(e.dataTransfer.files)
    const isConfig=files.length===1&&/\.json$/i.test(files[0].name)
    if(isConfig&&!board){message('请先拖入 .epcb2 文件。',true);return}
    receive(files,isConfig?'config':'board')
  })
  el('clear').addEventListener('click',()=>{reset();message('已清除本页输入。')})
  el('search').addEventListener('input',search)
  el('parts').addEventListener('change',select)
  reset()
}

function generate(){
  const source=JSON.stringify(workerSource()).replace(/</g,'\\u003c')
  const script=`'use strict';\n(${start.toString()})(${source},${template.toString()});`.replace(/\r\n?/g,'\n')
  const digest=crypto.createHash('sha256').update(script).digest('base64')
  return `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'sha256-${digest}'; worker-src blob:; style-src 'unsafe-inline'; connect-src 'none'; base-uri 'none'; form-action 'none'">
<title>读取自己的 PCB · 板壳协同检查</title>
<style>
*{box-sizing:border-box}
body{background:#edf2f5;color:#18334a;margin:0;font:15px/1.6 system-ui,"Microsoft YaHei",sans-serif;overflow-wrap:anywhere;font-variant-numeric:tabular-nums}
main{max-width:1100px;margin:auto;padding:24px}
header,section{padding:22px;border-radius:16px;margin-bottom:16px;background:white;border:1px solid #d6e0e4}
header{background:#102e4a;color:white}
header b{color:#79e2bc;letter-spacing:.13em;font-size:13px}
h1,h2,p{margin:0}h1{font-size:clamp(24px,4vw,32px);margin:6px 0}h2{font-size:18px}p{margin-top:6px}
small,.muted{font-size:13px;color:#486077}
label,summary{display:block;font-weight:600;margin:10px 0 4px}summary{cursor:pointer;display:list-item}
button,select,input{font:inherit;color:inherit;min-height:44px;border:1px solid #bcced6;padding:8px 10px;border-radius:9px;background:white;max-width:100%}
input,select{width:100%}
input[type=file]{border:2px dashed #89acb4;padding:12px;background:#f1faf9}
input::file-selector-button{font:inherit;color:white;background:#006757;border:none;padding:9px 13px;border-radius:7px;cursor:pointer;margin-right:10px}
button{cursor:pointer}button.primary{background:#006757;color:white;width:100%;margin-top:12px}
button:disabled,input:disabled{opacity:.5;cursor:not-allowed}
input:focus-visible,button:focus-visible,select:focus-visible{outline:3px solid #137668;outline-offset:3px}
.row{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap}
.split{display:grid;gap:16px;grid-template-columns:minmax(0,4fr) minmax(0,6fr)}
#chart{display:block;width:100%;background:radial-gradient(#d2e1e7 1px,transparent 1px) 0 0/16px 16px;border:1px solid #dce6ea;border-radius:8px;margin:12px 0}
.legend{display:flex;flex-wrap:wrap;gap:10px;font-size:14px;font-weight:600}.legend span:first-child{color:#a82f0d}.legend span:nth-child(2){color:#134f99}.legend span:nth-child(3){color:#17644c}.legend span:last-child{color:#7d49b7}
#location{font-size:17px;font-weight:700}#total{margin:0 0 10px;font-weight:bold}
#notes,#result,#padList,#holes{white-space:pre-wrap;max-height:240px;overflow:auto;unicode-bidi:plaintext}
#notes,#result:not(:empty){padding:12px;border:1px solid #d5e0e7;border-radius:8px;margin-top:10px;background:#f8fafb}
.error{color:#9f3619}.good{color:#006455}
@media(max-width:720px){main{padding:12px}header,section{padding:15px;margin-bottom:10px}.split{display:block}}
</style></head>
<body><main>
<header><b>BOARD / CASE　·　离线读取</b><h1>从自己的 PCB 开始</h1>
<p>选择一个器件，核对板上位置，导出待补齐的结构约束。文件只在这张页面中处理，原板保持只读。</p></header>
<noscript>请先启用 JavaScript，或改用本地命令行工具。</noscript>
<section>
<div class="row"><h2>01　读取专业版单板</h2><button id="clear">清除本页输入</button></div>
<label for="board">将 .epcb2 拖入页面，或选择本地文件</label>
<input type="file" accept=".epcb2" id="board" autocomplete="off">
<p class="muted">使用专业版工程目录 pcb 下的单个 .epcb2 文件，最大 8 MiB。工程入口 .eprj3 和压缩包不能直接读取。</p>
<p role="status" id="status"></p></section>
<div id="loaded" hidden>
<p id="total"></p>
<div class="split">
<section><h2>02　选择位号</h2>
<label for="search">查找器件</label>
<input id="search" placeholder="输入位号，支持部分匹配" autocomplete="off">
<label for="parts">当前器件</label><select id="parts"></select>
<p id="location"></p><p id="pins"></p>
<details><summary>焊盘中心　X、Y</summary><p id="padList"></p></details>
<details><summary>板级圆孔　X、Y、半径</summary><p id="holes"></p></details>
<p class="muted">每张明细表最多展示 100 条。编号来自封装，需独立核对符号引脚。</p>
<button class="primary" id="template">下载空白约束模板</button><p id="help"></p></section>
<section><h2>03　顶视定位图</h2>
<svg viewBox="0 0 560 344" role="img" aria-label="位号原点、焊盘中心、圆孔与板框包络" id="chart"></svg>
<div class="legend"><span>＋ 所选原点</span><span>● 焊盘中心</span><span>○ 板孔</span><span>○ 封装孔</span></div>
<p id="caption"></p><p id="origin"></p>
<p class="muted">PCB 绝对坐标，单位 mm，X 向右、Y 向下。灰绿点为各器件原点。矩形包络不显示圆角，点的大小不表示焊盘或器件尺寸。</p>
</section></div>
<section><h2>04　全板提醒</h2>
<p id="notes"></p><p class="muted">最多显示前 100 条。读取器的几何初筛不能取代原生 DRC。</p></section>
<section><h2>05　加载独立约束，复核所选顶层器件</h2>
<p>按器件图纸和实测填写 constraints.json，单位 mm。不要用 PCB 焊盘编号代填符号引脚，或用板孔位置代填支柱。</p>
<details><summary>应填写哪些字段？</summary>
<p>pins 为符号引脚字符串数组。posts 为壳体支柱目标轴列表，每项是 [X, Y, 对应孔的设计半径]。tol 与 radiusTol 分别是轴位、半径容差。</p>
<p>height 与 limit 是器件高度和壳内限高。body 是以器件原点为中心的局部矩形长宽数组。axis 填 x 或 y，center、width、margin、maxWidth 分别是窗口中心、宽度、最小单侧余量、最大宽度。</p>
<p>allowShift 与 allowWiden 为布尔值，默认 false，表示锁定中心和宽度。本页只做名义预检，不执行修订。</p></details>
<label for="config">拖入或选择 .json 文件，最大 128 KiB</label>
<input id="config" type="file" accept=".json" autocomplete="off">
<p role="status" id="result"></p></section>
</div>
<p class="muted">预览不上传文件、不调用模型、不写浏览器持久存储。约束和实测值由你独立提供。导出模板包含所选位号，分享前请核对。</p>
</main><script>${script}</script></body></html>`
}
module.exports={generate,workerSource,template,precheck,limits}
if(require.main===module){
  try{
    const [name,...extra]=process.argv.slice(2)
    if(!name||extra.length||!name.toLowerCase().endsWith('.html'))throw Error('用法 node intake.js 新文件.html')
    fs.writeFileSync(name,generate(),{flag:'wx'})
    console.log('已生成离线读取页 '+name)
  }catch(e){console.error(e.message);process.exitCode=1}
}
