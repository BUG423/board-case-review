'use strict'

// Build a standalone workshop from only the bundled Coupon and public cases.
// The workshop has no API for importing project files or editing a source PCB.
const fs=require('node:fs'), path=require('node:path'), crypto=require('node:crypto')
const {load,hash,sample,analyze,actions,round}=require('./bench')
const {parse}=require('./native/read')
const scenarios={
  move:'移动窗口', widen:'仅可扩宽', blocked:'双重锁定', unknown:'高度待测',
  pad:'缺少焊盘', mount:'支柱偏移', tall:'器件过高', control:'合格对照'
}

function coupon() {
  const bytes=fs.readFileSync(sample),board=parse(bytes.toString('utf8'))
  const presets={}
  for(const key of Object.keys(scenarios)){
    const cfg=load(path.join(__dirname,'cases',key+'.json'))
    if(cfg.axis!=='x'||cfg.ref!=='J1')throw Error('体验页只适配 J1 的 X 轴样例')
    analyze(board,cfg)
    presets[key]=cfg
  }
  return {board,presets,pcb:hash(bytes)}
}

// Shared by the generated page and tests. Re-derive candidates on every click.
function compare(analyze,board,cfg,action) {
  const before={...analyze(board,cfg),cfg}
  if(!action)return {before,after:null}
  if(typeof action!=='string'||!Object.hasOwn(before.candidates,action))throw Error('动作已失效，请重新选择。')
  const patch=before.candidates[action]
  if(!Object.keys(patch).length)throw Error('此操作需要人工核查，不自动修改。')
  const next={...cfg,...patch}
  const after={...analyze(board,next),cfg:next}
  if(after.issues.length)throw Error('复算仍有未解决的约束。')
  return {before,after}
}

// User interaction is constrained to local sliders and a fixed list of cases.
function start({board,presets,pcb},analyze,actions,compare,render,leq) {
  const el=id=>document.getElementById(id)
  const text=(id,t)=>{el(id).textContent=t}
  const fmt=n=>Number.isFinite(n)?n.toFixed(3):'待测'
  const controls=['center','width','height']
  const toggles=['allowShift','allowWiden']
  let snapshot=null
  const scenario=()=>presets[el('scenario').value]
  function reset(){
    const c=scenario()
    for(const k of controls)el(k).value=c[k]??presets.control[k]
    for(const k of toggles)el(k).checked=c[k]
    el('unknown').checked=c.height===null
    refresh()
  }
  function capture(){
    const cfg={...scenario()}
    for(const k of controls)cfg[k]=Number(el(k).value)
    for(const k of toggles)cfg[k]=el(k).checked
    if(el('unknown').checked)cfg.height=null
    el('height').disabled=cfg.height===null
    for(const k of controls)text(k+'Value',fmt(cfg[k]))
    return cfg
  }
  function element(tag,name,content){
    const node=document.createElement(tag)
    node.className=name
    node.textContent=content
    return node
  }
  function status(r) {
    return r.issues.length?'需复核 '+r.issues.length+' 项':'本次范围内通过'
  }
  function plot(r,id) {
    const {gap,cfg,input}=r
    const lo=Math.min(...input.edges), hi=Math.max(...input.edges)
    const low=cfg.center-cfg.width/2, high=cfg.center+cfg.width/2
    const side=n=>leq(cfg.margin,n,lo,hi,cfg.center,cfg.width)
    const display=el(id)
    display.replaceChildren()
    const caption=id==='original'?'输入':'复算'
    display.append(element('strong','state',caption+'　'+status(r)))
    const svg=document.createElementNS('http://www.w3.org/2000/svg','svg')
    svg.setAttribute('viewBox','0 0 560 114')
    svg.setAttribute('role','img')
    svg.setAttribute('aria-label',caption+'，X 轴投影。左余量 '+fmt(gap.left)+'，右余量 '+fmt(gap.right)+' 毫米')
    function shape(type,attrs){
      const node=document.createElementNS('http://www.w3.org/2000/svg',type)
      for(const [k,v] of Object.entries(attrs))node.setAttribute(k,v)
      svg.append(node)
      return node
    }
    const X=n=>280+48*(n-r.p.x)
    const bar=(l,h,y,height,fill)=>shape('rect',{x:X(l),width:X(h)-X(l),y,height,fill})
    const line=(x,top,bottom,fill,dash='')=>shape('line',{x1:X(x),x2:X(x),y1:top,y2:bottom,stroke:fill,'stroke-width':2,'stroke-dasharray':dash||'none'})
    // The aperture and part share the same X scale. Vertical extent is symbolic.
    bar(low,high,28,56,'#d1f2e8')
    bar(lo,hi,40,32,'#21436e')
    for(const pos of [lo-cfg.margin,hi+cfg.margin])line(pos,9,100,'#334966','5 4')
    for(const [edge,bodyEdge,n] of [[low,lo,gap.left],[high,hi,gap.right]]){
      const color=side(n)?'#007665':'#b2331e'
      if(!side(n))bar(Math.min(edge,bodyEdge),Math.max(edge,bodyEdge),40,32,'#d95633')
      line(edge,21,91,color)
      line(bodyEdge,35,77,'#172e4d')
    }
    shape('text',{x:280,y:63,'text-anchor':'middle',fill:'#fff','font-size':20}).textContent=r.p.ref+'  /  '+fmt(hi-lo)+' mm'
    for(let i=-5;i<=5;i++)line(r.p.x+i,103,i%2===0?114:109,'#8d9cb2')
    display.append(svg)
    const gaps=element('div','gaps','')
    for(const [label,n] of [['左',gap.left],['右',gap.right]])
      gaps.append(element('span',side(n)?'pass':'fail',label+'侧 '+fmt(n)+(side(n)?' · 满足':n<0?' · 重叠':' · 不足')))
    display.append(gaps)
  }
  function refresh(action=null){
    snapshot=null
    text('notice','')
    el('changes').replaceChildren()
    el('problems').replaceChildren()
    el('original').replaceChildren()
    el('revised').replaceChildren()
    el('revised').hidden=true
    el('undo').hidden=true
    text('delta','')
    try {
      const cfg=capture()
      const {before,after}=compare(analyze,board,cfg,action)
      const result=after||before
      plot(before,'original')
      if(after){
        el('revised').hidden=false
        el('undo').hidden=false
        plot(after,'revised')
        const key=action==='SHIFT'?'center':'width'
        const diff=after.cfg[key]-cfg[key]
        text('delta',(key==='center'?'中心':'宽度')+' '+fmt(cfg[key])+' → '+fmt(after.cfg[key])+' mm　变化 '+(diff>0?'+':'')+fmt(diff)+' mm')
      }
      text('limit','每侧至少 '+fmt(cfg.margin)+' mm · 窗宽上限 '+fmt(cfg.maxWidth)+' mm')
      text('bodyInfo','PCB 焊盘 '+result.p.pads.join('、')+'　要求引脚 '+cfg.pins.join('、')+'　限高 '+fmt(cfg.limit)+' mm')
      text('verdict',status(result))
      el('verdict').className=result.issues.length?'fail':'pass'
      for(const issue of result.issues)el('problems').append(element('p','issue',issue.message+' · '+issue.code))
      if(!result.issues.length)el('problems').append(element('p','pass','当前输入通过。仍需复核三维装配和实物公差。'))
      if(!after)for(const [key,patch] of Object.entries(before.candidates)){
        if(!Object.keys(patch).length){
          el('changes').append(element('p','next',key+' · '+actions[key]))
          continue
        }
        const button=element('button','primary',actions[key]+' → '+fmt(patch.center??patch.width)+' mm')
        button.type='button'
        button.addEventListener('click',()=>refresh(key))
        el('changes').append(button)
      }
      snapshot={before,after,action:action||'SCAN'}
    }catch(error){
      text('verdict','无法复算')
      el('verdict').className='fail'
      text('notice',error.message)
    }
  }
  async function evidence(data){
    if(!globalThis.crypto?.subtle)throw Error('此浏览器未开放本地摘要计算，请下载约束后使用命令行生成报告。')
    async function sign(row){
      const body=new TextEncoder().encode(JSON.stringify([pcb,row.cfg]))
      const bytes=await crypto.subtle.digest('SHA-256',body)
      const request=Array.from(new Uint8Array(bytes),v=>v.toString(16).padStart(2,'0')).join('')
      return {...row,pcb,request}
    }
    const {before,after,action}=data
    return {before:await sign(before),action,after:after?await sign(after):null}
  }
  function download(name,type,body){
    const url=URL.createObjectURL(new Blob([body],{type:type+';charset=utf-8'}))
    const link=document.createElement('a')
    link.href=url
    link.download=name
    link.click()
    setTimeout(()=>URL.revokeObjectURL(url),10000)
  }
  for(const kind of ['report','evidence','config']){
    el(kind).addEventListener('click',async()=>{
      try{
        const data=snapshot
        if(!data)throw Error('没有可导出的结果。')
        if(kind==='config'){
          download('coupon.json','application/json',JSON.stringify((data.after||data.before).cfg,null,2))
        }else{
          const record=await evidence(data)
          if(data!==snapshot)throw Error('输入发生变化，请重新导出。')
          if(kind==='report')download('report.html','text/html',render(record.before,record.after,record.action))
          else download('evidence.json','application/json',JSON.stringify(record,null,2))
        }
        text('notice','已请求下载。报告和证据按同一组参数分别导出。')
      }catch(error){text('notice',error.message)}
    })
  }
  for(const key of [...controls,...toggles,'unknown'])el(key).addEventListener('input',()=>refresh())
  el('scenario').addEventListener('change',reset)
  el('undo').addEventListener('click',()=>refresh())
  el('reset').addEventListener('click',reset)
  el('scenario').value='move'
  reset()
}

function script(data){
  const literal=v=>JSON.stringify(v).replace(/</g,'\\u003c').replace(/\u2028/g,'\\u2028').replace(/\u2029/g,'\\u2029')
  // Fixed, trusted source files only. There is no dynamic module loading in the page.
  const moduleCode=name=>{
    const source=fs.readFileSync(path.join(__dirname,name+'.js'),'utf8')
    return `lib["./${name}"]=(()=>{const module={exports:{}};\n${source}\nreturn module.exports})();`
  }
  if(typeof round!=='function')throw Error('bench.js 必须导出 round')
  const source=`'use strict';
(()=>{
 const lib=Object.create(null),require=name=>lib[name];
 lib['./bench']={actions:${literal(actions)}};
 ${moduleCode('window')}
 ${moduleCode('geometry')}
 ${moduleCode('render')}
 const {project,clearance,leq}=require('./window'),{evaluate}=require('./geometry');
 const assert=(condition,message)=>{if(!condition)throw Error(message)};
 const round=${round.toString()};
 ${analyze.toString()}
 ${compare.toString()}
 ${start.toString()}
 start(${literal(data)},analyze,require('./bench').actions,compare,require('./render'),leq);
})();`.replace(/\r\n?/g,'\n')
  if(/<\/script/i.test(source))throw Error('内联源码含脚本闭合符')
  return source
}

const styles=`
*{box-sizing:border-box}body{margin:0;background:#eef2f3;color:#162d48;font:15px/1.55 system-ui,"Microsoft YaHei",sans-serif;font-variant-numeric:tabular-nums;overflow-wrap:anywhere}
main{max-width:1140px;margin:auto;padding:24px}header{background:#112f49;color:white;padding:24px 28px;border-radius:19px}
h1,h2,p{margin:0}h1{font-size:clamp(24px,4vw,32px);line-height:1.3;margin:7px 0}h2{font-size:18px}
.top,.row,.gaps,.lead{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap}
.top{color:#94ebd4;font-size:13px;letter-spacing:.1em}header p{color:#d4e5ee}
.choice{display:flex;gap:12px;align-items:center;flex-wrap:wrap;margin:16px 0}
select,button{font:inherit;color:inherit;border:1px solid #c7d4de;background:white;padding:9px 14px;border-radius:9px;cursor:pointer;min-height:44px}
button:hover,select:hover{border-color:#007160}button:focus-visible,input:focus-visible,select:focus-visible{outline:3px solid #167672;outline-offset:3px}
button.primary{background:#006e5e;color:white;border:0;font-weight:650;flex-grow:1}button.primary:hover{background:#005344}
.columns{display:grid;gap:16px;grid-template-columns:minmax(0,0.88fr) minmax(0,1.45fr);align-items:start}
section,details{padding:21px;border:1px solid #d5e0e6;border-radius:14px;background:white}
input{accent-color:#007260;cursor:pointer}input[type=range]{width:100%;margin:0;height:34px}input:disabled{cursor:not-allowed}
input[type=checkbox]{height:19px;width:19px;margin:0}.toggle{display:flex;align-items:center;gap:9px;padding:7px 0;cursor:pointer}
output{font-size:18px;font-weight:650}.param{margin-top:12px}.mild,footer,small{font-size:13px;color:#485f78}
.limit{border-top:1px solid #e1e8eb;padding-top:14px;margin:11px 0 3px;font-weight:bold}
.pass{color:#006657}.fail,.issue{color:#aa321b}.state{font-size:14px}
#verdict{font-size:16px;font-weight:700}#bodyInfo,#limit{font-size:13px;color:#485f78;margin-top:4px}
.plot{margin:12px 0 7px;background:#f3f7fa;padding:13px;border:1px solid #dce6ed;border-radius:9px}
svg{display:block;width:100%;height:auto;max-height:150px}.gaps{font-weight:650;font-size:14px}
#problems,#delta{margin-top:9px}#delta{color:#006657;font-weight:600}
#changes{display:flex;gap:8px;flex-wrap:wrap}#changes:not(:empty),#undo:not([hidden]){margin-top:12px}.next{font-weight:650}
.exports{margin:16px 0 6px;display:flex;gap:9px;flex-wrap:wrap}.exports button{flex-grow:1}
details{margin-top:14px}summary{cursor:pointer;font-weight:bold}details p{margin:10px 0}
code{font-family:Consolas,monospace;font-size:13px;background:#edf4f6;border-radius:5px;padding:5px;display:block}
footer{margin-top:18px}noscript{display:block;padding:14px;color:#902e20;font-weight:700}
@media(max-width:770px){
main{padding:12px}header,section,details{padding:14px}.columns{grid-template-columns:1fr;gap:10px}
.choice{gap:7px;margin:10px 0}.choice select{flex-grow:1}.choice span{display:none}
.param{margin-top:5px}input[type=range]{height:26px}.toggle{padding:5px 0}.limit{margin-top:5px;padding-top:8px}
.toggles{display:flex;flex-wrap:wrap;gap:12px}.gaps{font-size:13px;gap:6px}.plot{padding:9px}
}
@media print{body{background:white}button,.exports,.choice{display:none}section,.plot{break-inside:avoid}}
`

function generate(){
  const data=coupon(),js=script(data)
  const csp=crypto.createHash('sha256').update(js).digest('base64')
  const options=Object.entries(scenarios).map(([k,label])=>`<option value="${k}">${label} · ${k}</option>`).join('')
  function slider(id,title,min,max,step){
    return `<div class="param"><div class="row"><label for="${id}">${title}</label><output for="${id}" id="${id}Value"></output></div>
    <input type="range" id="${id}" min="${min}" max="${max}" step="${step}"></div>`
  }
  return `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'sha256-${csp}'; base-uri 'none'; form-action 'none'">
<title>J1 开窗实验 · 板壳协同检查</title><style>${styles}</style></head>
<body><main>
<header><div class="top"><strong>BOARD / CASE　·　板壳实验</strong><span>COUPON　/　J1</span></div>
<h1>窗口比器件宽，为什么还会装不下？</h1>
<p>拖动中心或宽度，观察两侧的余量。再锁定某个参数，看看还有哪些调整可行。</p></header>
<noscript>需启用 JavaScript 才能在本地复算。也可在源码目录运行 node bench.js cases/move.json SHIFT。</noscript>
<div class="choice"><label for="scenario">选择样例</label><select id="scenario">${options}</select>
<button id="reset">重置</button><span class="mild">本地计算 · 不调用云端模型 · 全部尺寸单位 mm</span></div>
<div class="columns">
<section><h2>01　调整输入 <small>mm</small></h2>
${slider('center','窗口中心 X',14.04,16.44,0.01)}
${slider('width','窗口宽度',5.4,8.4,0.01)}
${slider('height','器件高度',4,10,0.1)}
<label class="toggle"><input id="unknown" type="checkbox">高度尚未测量</label>
<p class="limit">允许怎样修订？</p>
<div class="toggles">
<label class="toggle"><input id="allowShift" type="checkbox">允许平移中心</label>
<label class="toggle"><input id="allowWiden" type="checkbox">允许扩宽</label></div>
<p class="mild">勾选项只约束修订动作。移动滑块会开始一次新检查，原 PCB 始终保持不变。</p></section>
<section><div class="lead"><h2>02　检查投影</h2><span id="verdict" role="status"></span></div>
<p id="limit"></p><p id="bodyInfo"></p>
<div class="plot" id="original"></div><div class="plot" id="revised" hidden></div>
<p class="mild">深蓝是器件，浅绿是开窗。虚线标记最小余量，红色标记不足。仅 X 轴按比例绘制，每格 1 mm。</p>
<p id="delta"></p><div id="problems"></div>
<div id="changes"></div><button id="undo" hidden>返回输入，重新选择</button></section></div>
<div class="exports"><button id="report">下载完整报告</button><button id="evidence">下载计算证据</button><button id="config">下载当前约束</button></div>
<p id="notice" role="status" class="mild"></p>
<details><summary>独立复核与证据来源</summary>
<p>复算使用生成页面时从 Coupon.epcb2 读取的板框、位号、实体焊盘和板级圆孔。器件外形与高度来自合成约束。已修订时下载复算后的约束，未修订时下载当前输入。</p>
<p>将 coupon.json 放在仓库根目录，使用同一版样板重新执行。若 ref、余量、状态或 PCB 摘要不同，请比对 evidence.json 和代码版本。</p>
<code>node bench.js coupon.json SCAN</code>
<p>从初始样例重现中心平移，并在新目录中留存副本。</p>
<code>node bench.js cases/move.json SHIFT coupon-review</code>
<p>PCB SHA-256</p><code>${data.pcb}</code>
<p>页面不调用模型。独立的模型测试及其命令见仓库 README。此处未核对电气语义、三维干涉、印刷偏差或真实试装。</p></details>
<footer>嘉立创EDA 自绘封装与板壳协同检查 Agent　·　合成样板　·　离线复算</footer></main>
<script>${js}</script></body></html>`
}
module.exports={generate,coupon,compare}
if(require.main===module){
  try{
    const [file,...rest]=process.argv.slice(2)
    if(!file||rest.length||!file.toLowerCase().endsWith('.html'))throw Error('用法 node studio.js 新文件.html')
    fs.writeFileSync(file,generate(),{flag:'wx'})
    console.log('已生成离线体验页 '+file)
  }catch(error){console.error(error.message);process.exitCode=1}
}
