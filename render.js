'use strict'

// All dimensions come from bench.js. No external assets, scripts or project text
// interpreted as markup. In SVG only finite numbers and fixed labels are used.
const {leq} = require('./window')
const {actions} = require('./bench')
const ok = Number.isFinite
const esc = v => String(v && typeof v==='object' ? JSON.stringify(v) : v ?? '待核对')
  .replace(/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/g,' ')
  .replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
const fmt = x => !ok(x) ? '待测' : x===0 ? '0.000' :
  Math.abs(x)<0.0005 || Math.abs(x)>=1e5 ? x.toExponential(3) : x.toFixed(3)
const signed = n => (n>0?'+':'') + fmt(n)
const ids = xs => Array.isArray(xs) && xs.length ? xs.map(esc).join(' · ') : '待核对'
const dimension = a => Array.isArray(a) && a.length===2 && a.every(x=>ok(x)&&x>0)
const point = p => Array.isArray(p) && (p.length===2 || p.length===3 && p[2]>0) && p.every(ok)
const points = a => Array.isArray(a) && a.every(point)
const validGap = r => [r.gap?.left,r.gap?.right,r.cfg.margin].every(ok) && r.cfg.margin>=0
const axis = r => r.cfg.axis==='x' ? ['左','右','X'] : ['上','下','Y']
const actionName = key => Object.hasOwn(actions,key) ? actions[key] : '核对约束'
const issueTitle = i => i.level==='unknown' ? '待核对' : '未通过'
const value = x => esc(x==null?'待核对':typeof x==='string'?x:JSON.stringify(x))

function drawing(r) {
  const {rect:b,p,cfg:c,input:i} = r
  if(!Array.isArray(b)||b.length!==4||!b.every(ok)||b[2]<=0||b[3]<=0||
     !dimension(c.body)||![p.x,p.y,p.angle].every(ok)||!points(i.holes)||!points(i.posts))
    return '<p class="warning">板框、外形或孔轴数据不全，暂不绘图。</p>'
  const [bx,by,w,h] = b
  const [bw,bh] = c.body
  // Include off-board axes, so even misplaced posts stay visible.
  const radius=Math.hypot(bw,bh)/2
  let l=Math.min(bx,p.x-radius), t=Math.min(by,p.y-radius)
  let a=Math.max(bx+w,p.x+radius), d=Math.max(by+h,p.y+radius)
  for(const [x,y,rad=0] of [...i.holes,...i.posts]){
    l=Math.min(l,x-rad); t=Math.min(t,y-rad)
    a=Math.max(a,x+rad); d=Math.max(d,y+rad)
  }
  const zoom=Math.min(368/(a-l),224/(d-t))
  if(!ok(zoom)||zoom<=0||!ok(a-l)||!ok(d-t))
    return '<p>尺寸超出图示范围，需查阅原始记录。</p>'
  const X=x=>200+((x-l)-(a-l)/2)*zoom
  const Y=y=>128+((y-t)-(d-t)/2)*zoom
  const holes=i.holes.map(([x,y,rad]) =>
    `<circle cx="${X(x)}" cy="${Y(y)}" r="${rad?zoom*rad:3}" fill="#fff" stroke="#167663" stroke-width="2"/>`).join('')
  const posts=i.posts.map(([x,y]) =>
    `<path d="M-8 0H8 M0 -8V8" transform="translate(${X(x)} ${Y(y)})" stroke="#b04c08" stroke-width="2.4"/>`).join('')
  return `<div class="drawing">
    <svg role="img" aria-label="顶视等比例定位图，圆环为板孔，十字为支柱轴线" viewBox="0 0 400 256">
      <rect x="${X(bx)}" y="${Y(by)}" width="${w*zoom}" height="${h*zoom}" fill="#e0f4eb" stroke="#167663" stroke-width="1.7"/>
      ${holes}
      <g transform="translate(${X(p.x)} ${Y(p.y)}) rotate(${-(p.angle%360)})">
        <rect x="${-bw*zoom/2}" y="${-bh*zoom/2}" width="${bw*zoom}" height="${bh*zoom}" fill="#274780" stroke="#132e58"/>
        <circle r="2.4" fill="#fff"/>
      </g>${posts}
    </svg></div>
    <div class="legend"><span>○ 板孔</span><span>＋ 支柱轴线</span><span>■ 器件外形</span></div>
    <p>板框包络 ${fmt(w)} × ${fmt(h)} mm · 顶视</p>
    <p>器件中心 (${fmt(p.x)}, ${fmt(p.y)}) · ${fmt(p.angle)}°</p>
    <p class="muted">X 向右，Y 向下。按 PCB 绝对坐标等比例绘制，不含圆角。十字仅标中心，无半径的孔以定尺寸圆标记。</p>`
}

// Identical scale for both sides and both states. A negative gap extends left
// of the zero tick to distinguish physical overlap from insufficient clearance.
function gauges(r,title,min,max) {
  if(!validGap(r)||!ok(max-min)||max<=min)
    return `<h3>${title}</h3><p class="warning">缺少有效尺寸，无法计算余量。</p>`
  const [left,right] = axis(r)
  const x=n=>14+292*((n-min)/(max-min))
  const tick=x(r.cfg.margin),zero=x(0)
  function side(name,n) {
    const pass=leq(r.cfg.margin,n,r.cfg.center,r.cfg.width,...r.input.edges)
    const end=x(n), tone=pass?'good':'bad'
    return `<div class="gauge ${tone}">
      <div>${name}侧 <strong>${fmt(n)}</strong></div>
      <svg viewBox="0 0 320 48" role="img" aria-label="${name}侧余量 ${fmt(n)} 毫米">
        <rect x="14" y="14" width="292" height="20" rx="2" fill="#e7ebf0"/>
        <rect x="${Math.min(zero,end)}" y="14" width="${Math.abs(zero-end)}" height="20" fill="currentColor"/>
        <path d="M${zero} 8v32" stroke="#344258" stroke-width="2"/>
        <path d="M${tick} 2v44" stroke="white" stroke-width="5"/>
        <path d="M${tick} 2v44" stroke="#0e2342" stroke-width="3" stroke-dasharray="5 3"/>
      </svg><div class="sub">${pass?'满足要求':n<0?'与窗口边缘重叠':'余量不足'}</div>
    </div>`
  }
  return `<h3>${title}</h3><div class="pair">${side(left,r.gap.left)}${side(right,r.gap.right)}</div>`
}

function comparison(b,a) {
  const rows = [['中心',r=>r.cfg.center],['窗口宽度',r=>r.cfg.width],['最小单侧余量',r=>validGap(r)?Math.min(r.gap.left,r.gap.right):null]]
  return `<table><thead><tr><th>单位 mm</th><th>原始</th>${a?'<th>复算</th><th>变化</th>':''}</tr></thead>
  <tbody>${rows.map(([label,get])=>{
    const x=get(b),y=a&&get(a)
    return `<tr><th>${label}</th><td>${fmt(x)}</td>${a?`<td>${fmt(y)}</td><td>${ok(x)&&ok(y)?signed(y-x):'—'}</td>`:''}</tr>`
  }).join('')}</tbody></table>`
}

function explain(i) {
  const a=i.actual,b=i.expected
  if(i.code==='WINDOW_CLEARANCE'&&a) return `最小余量 ${fmt(Math.min(a.left,a.right))} mm，要求至少 ${fmt(b)} mm。`
  if(i.code==='POST_MISMATCH'&&a&&b) return `最近孔轴距离 ${fmt(a.distance)} mm，允许 ${fmt(b.tol)} mm。${ok(a.radiusDelta)?'孔减支柱的半径差 '+signed(a.radiusDelta)+' mm，允许 ±'+fmt(b.radiusTol)+' mm。':''}最近孔仅供定位。`
  if(i.code==='HEIGHT_HIGH')return `器件高 ${fmt(a)} mm，壳内限高 ${fmt(b)} mm。`
  if(i.code==='PAD_MISSING')return `要求引脚 ${esc(b)}，已有焊盘 ${ids(a)}。需核对器件资料。`
  return `当前 ${value(a)}　要求 ${value(b)}`
}
function findings(r,label) {
  if(!r.issues.length) return ''
  return `<section><h2>${label} · ${r.issues.length} 项</h2>${r.issues.map(i=>
    `<article><strong class="${i.level==='unknown'?'warning':'bad'}">${issueTitle(i)}</strong>
     ${esc(i.message)} <code>${esc(i.code)}</code>
     <p>${explain(i)}</p></article>`).join('')}</section>`
}

function axes(label,rows) {
  if(!points(rows)) return `<p>${label}数据待核对</p>`
  return `<table><thead><tr><th>${label}</th><th>X</th><th>Y</th><th>半径</th></tr></thead>
    <tbody>${rows.map(([x,y,rad],j)=>`<tr><th>${j+1}</th><td>${fmt(x)}</td><td>${fmt(y)}</td><td>${fmt(rad)}</td></tr>`).join('')}</tbody></table>`
}

const styles=`
*{box-sizing:border-box}
body{margin:0;color:#142844;background:#edf1f4;font:15px/1.55 system-ui,"Microsoft YaHei",sans-serif;font-variant-numeric:tabular-nums;overflow-wrap:anywhere}
main{max-width:1100px;margin:auto;padding:24px}
header,section,details{border:1px solid #d5dfe6;border-radius:14px;background:#fff;padding:22px;margin:0 0 14px}
header{background:#122947;color:#fff;border:0;border-top:5px solid #61e6c2}
h1,h2,h3,p{margin:0}h1{font-size:clamp(24px,4vw,35px);letter-spacing:.02em;line-height:1.35;margin:8px 0}
h2{font-size:19px;margin-bottom:10px}h3{font-size:15px;margin-top:14px}
.eyebrow{color:#7be3ca;font-weight:700;letter-spacing:.13em;font-size:13px}
header .muted{color:#d2deeb}.muted,.sub,code{color:#50647b;font-size:13px}
.layout,.pair{display:grid;gap:14px;grid-template-columns:minmax(0,5fr) minmax(0,6fr)}
.pair{grid-template-columns:repeat(2,minmax(0,1fr));gap:9px}
svg{display:block;width:100%;height:auto}
.drawing{background:radial-gradient(#d3dee7 1px,transparent 1px) 0 0/15px 15px;border:1px solid #e2e9f0;border-radius:8px}
.legend{display:flex;gap:14px;flex-wrap:wrap;font-size:14px;font-weight:bold;margin:9px 0}
.good,.legend span:first-child{color:#006e59}.legend span:nth-child(2),.warning{color:#964709}.legend span:last-child{color:#274780}.bad{color:#b3351e}
.gauge{padding:10px;background:#f6f8fb;border-radius:8px;margin-top:6px}.gauge strong{font-size:20px}
table{width:100%;border-collapse:collapse;font-size:14px;margin-top:12px;table-layout:fixed}
th,td{text-align:right;padding:7px 2px;border-bottom:1px solid #e1e6eb}th:first-child{text-align:left;width:30%}
thead{color:#53667d}tbody th{font-weight:500}
article{padding:10px 0;border-top:1px solid #e1e6eb}article p{font-size:14px;color:#4e6279;margin-top:3px}
article code{display:inline-block;padding:0 4px;background:#f1f5fa}
summary{cursor:pointer;font-weight:bold}details p{margin-top:7px}code{font-family:ui-monospace,Consolas,monospace}
.stack{display:grid;gap:5px}
@media(max-width:760px){main{padding:10px}header,section,details{padding:15px}.layout{display:block}table{font-size:13px}}
@media(max-width:360px){.pair{grid-template-columns:minmax(0,1fr)}}
@media print{
  @page{margin:12mm}body{background:white;font-size:10pt;print-color-adjust:exact;-webkit-print-color-adjust:exact}
  main{padding:0}header,section,details{padding:12px;margin-bottom:10px}header{background:white;color:#142844;border:1px solid #9eafc2}
  header .muted,.eyebrow{color:#355071}.layout{display:grid;gap:9px}.pair{grid-template-columns:repeat(2,minmax(0,1fr))}
  h1{font-size:21px}h2{font-size:16px}h3{margin-top:7px}.gauge{padding:5px}.gauge strong{font-size:16px}table{font-size:10pt}
  th,td{padding:3px}.legend{gap:7px}.muted,.sub,code{font-size:9pt}
  .layout,header,article,tr,.pair,svg{break-inside:avoid}h2,h3,summary{break-after:avoid}
}`

module.exports=function render(before,after,action) {
  if(after && (after.pcb!==before.pcb||after.p.ref!==before.p.ref||after.cfg.axis!==before.cfg.axis))
    throw Error('板、位号或投影轴不一致，不能对比')
  const r=after||before,c=r.cfg
  const changed=after&&after.request!==before.request
  const stages=changed?[before,after]:[r]
  const scale=stages.filter(validGap).flatMap(v=>[v.cfg.margin,v.gap.left,v.gap.right])
  const min=Math.min(0,...scale),max=Math.max(0,...scale)
  const current=r.issues.length ? '待复核 '+r.issues.length+' 项' : '本次检查范围内通过'
  const change=after?actionName(action)+(changed?'，已复算约束副本。':'，约束未变化。'):'扫描模式，未修改约束。'
  const todo=Object.keys(r.candidates).map(k=>esc(k)+' · '+esc(actionName(k))).join(' / ')
  const [sideA,sideB,direction]=axis(r)
  return `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<title>${esc(r.p.ref)} 板壳复核 · ${current}</title><style>${styles}</style></head>
<body><main>
<header><div class="eyebrow">BOARD / CASE　·　板壳复核</div>
<h1>${esc(r.p.ref)}　${current}</h1>
<p>${esc(change)} PCB 文件未改写。</p>
<p class="muted">下一步　${todo}</p></header>
${findings(r,'仍需处理')}
<div class="layout">
<section><h2>01　板上定位</h2>${drawing(r)}</section>
<section><h2>02　${direction} 轴开窗</h2>
<p>单侧余量要求 ≥ ${fmt(c.margin)} mm　最大窗宽 ${fmt(c.maxWidth)} mm</p>
<p class="muted">实线为零点，虚线为要求。两侧使用同一刻度，负值代表重叠。</p>
${stages.map((v,j)=>gauges(v,j?'复算余量 · mm':'原始余量 · mm',min,max||1)).join('')}
${comparison(before,after)}</section></div>
${changed?findings(before,'调整前记录'):''}
<section class="stack"><h2>03　核对依据</h2>
<p>约束引脚　${ids(c.pins)}　　 PCB 焊盘　${ids(r.p.pads)}</p>
<p>器件高度　${fmt(c.height)} mm　　 净高上限　${fmt(c.limit)} mm</p>
<p>外形输入　${fmt(c.body?.[0])} × ${fmt(c.body?.[1])} mm　　 ${sideA} / ${sideB}边缘　${fmt(Math.min(...r.input.edges))} / ${fmt(Math.max(...r.input.edges))} mm</p>
<p>轴距容差　${fmt(c.tol===undefined?0.2:c.tol)} mm　　 半径容差　${fmt(c.radiusTol===undefined?0.05:c.radiusTol)} mm</p>
<p class="muted">按各自输入顺序列出，不按行配对。坐标和半径单位为 mm。</p>
<div class="layout">${axes('板孔',r.input.holes)}${axes('支柱',r.input.posts)}</div></section>
<section class="stack"><h2>04　证据与边界</h2>
<p>板框、板级圆孔与位号位置来自 PCB。引脚、器件包络、净高和壳体约束来自输入文件。外形以器件原点为中心，仅检验指定轴的开窗投影。支柱匹配不使用封装自带的孔。</p>
<p>未验证引脚电气语义、线束、完整三维干涉或实际装配。结论仅适用于以上输入，投产前需复核图纸、原生 DRC 并试装。</p>
<p class="muted">尺寸默认显示三位小数，比对使用计算值。原始数值和问题明细见同目录 evidence.json。</p>
<p>PCB SHA-256　<code>${esc(r.pcb)}</code></p>
<p>原始请求　<code>${esc(before.request)}</code></p>
${after?`<p>复算请求　<code>${esc(after.request)}</code></p>`:''}
</section></main></body></html>`
}
