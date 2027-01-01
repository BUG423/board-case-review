'use strict'
// Teaching view for this fixture. Colours separate nets, not PCB layers.
const assert=require('node:assert/strict')
const data=require('./evidence.json')
const {verify}=require('./verify')
const colors={VIN:'#ffb967',TAP:'#89e0ff',GND:'#59e0bf'}
function plot(run=data.runs[0]){
 verify(run)
 const label=(x,y,s,n=20,fill='#17374b',weight=500,anchor='start')=>
  `<text x="${x}" y="${y}" font-size="${n}" fill="${fill}" font-weight="${weight}" text-anchor="${anchor}">${s}</text>`
 const badge=(x,net)=>`<path d="M${x} 94 h25" stroke="${colors[net]}" stroke-width="8" stroke-linecap="round"/>`+label(x+34,101,net,18,'#e6f6ff',600)
 const sil=(x,y,s,n=44)=>label(x,y+n*.35,s,n,'#d4edee',600,'middle').replace('<text ','<text paint-order="stroke fill" stroke="#103c41" stroke-width="7" stroke-linejoin="round" ')
 const txt=(x,y,text,size,shade,weight)=>label(x,y,text,size,shade,weight,'middle')
 const legs=run.tracks.map(([name,x,y,u,v,w])=>{
  assert(Object.hasOwn(colors,name))
  return `<path d="M${x} ${-y} L${u} ${-v}" stroke="${colors[name]}" stroke-width="${w}"/>`
 }).join('\n')
 const pins=run.pads.map(([num,net,x,y])=>{
  assert(Object.hasOwn(colors,net))
  const r=x===1000?29:35, drill=x===1000?15:20
  return `<g transform="translate(${x} ${-y})"><circle r="${r}" stroke="#ffdb91" stroke-width="4" fill="${colors[net]}"/><circle r="${drill}" fill="#081924"/></g>`
 }).join('\n')
 const holes=run.holes.map(([,x,y,r])=>`<g transform="translate(${x} ${-y})"><circle r="90" fill="none" stroke="#d4edee" stroke-width="6"/><circle r="${r}" fill="#f1f6fa" stroke="#091f2b" stroke-width="4"/></g>`).join('\n')
 const connectors=run.placements.filter(([ref])=>ref.startsWith('J')).map(([ref,x,y])=>{
  const left=ref==='J1'?145:155
  return `<g transform="translate(${x} ${-y})"><rect x="${-left}" y="-90" width="${2*left}" height="180" rx="12" fill="none" stroke="#d4edee" stroke-width="6"/><path d="M${ref==='J1'?-74:-124} -76h48" stroke="#d4edee" stroke-width="7"/>${sil(0,-157,ref,49)}${sil(0,140,ref==='J1'?'VIN   GND':'GND   TAP   VIN',33)}</g>`
 }).join('\n')
 const resistors=run.placements.filter(([ref])=>ref.startsWith('R')).map(([ref,x,y])=>`<g transform="translate(${x} ${-y})"><rect x="-38" y="-45" width="76" height="90" rx="12" fill="none" stroke="#d4edee" stroke-width="6"/><path d="M0 -70v25 M0 70v-25" stroke="#d4edee" stroke-width="5"/>${sil(-115,0,ref)}${sil(125,0,'10K',40)}</g>`).join('\n')
 const spot=(index,x,y,title,datum,detail)=>`<g transform="translate(${x} ${y})"><rect x="0" y="0" width="56" height="33" rx="7" fill="#146050"/>${txt(28,24,index,21,'#edfffa',650)}${label(70,24,title,21,'#12374b',650)}${label(0,69,datum,24,'#14384f',650)}${label(0,102,detail,18,'#446275',500)}</g>`
 return `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="790" viewBox="0 0 1200 790" role="img" aria-labelledby="title detail">
<title id="title">Twin 双接口原生教学板</title>
<desc id="detail">顶视图。两只分压电阻，四个安装孔，九个焊盘，十六根顶层直线。两接口相距 10.16 mm。铜线按网络区分颜色。原生数据经嘉立创专业版重新读取。</desc>
<rect width="1200" height="790" rx="20" fill="#f1f6fa"/>
<path d="M0 20Q0 0 20 0H1180Q1200 0 1200 20V128H0Z" fill="#0d273b"/>
<g font-family="Microsoft YaHei, PingFang SC, Noto Sans CJK SC, Arial, sans-serif">
${label(46,59,'TWIN   /   双接口教学板',36,'#f5fcff',700)}
${label(48,100,'原生坐标重绘  ·  顶层铜线按网络着色  ·  单位 mm',19,'#bad7e9')}
${badge(817,'VIN')}${badge(929,'TAP')}${badge(1040,'GND')}
${txt(442,166,'50.80',22,'#28495e',650)}
<path d="M72 175V153M72 158H389M495 158H812M812 153V175M60 185H39M44 185V363M44 451V629M39 629H60" fill="none" stroke="#648194" stroke-width="1.5"/>
<g transform="rotate(-90,49,407)">${txt(49,415,'30.48',22,'#28495e',650)}</g>
<g transform="translate(72 185) scale(.37)">
<rect width="2000" height="1200" fill="#103c41" stroke="#0a2833" stroke-width="4"/>
${holes}
<g fill="none" stroke-linecap="round" stroke-linejoin="round">${legs}</g>
<path d="M310 125H640M1360 125H1690" stroke="#d4edee" stroke-width="7"/>
${sil(1000,125,'TWIN   /   02',62)}
${connectors}
${resistors}
${pins}
</g>
<path d="M368 634V705 M516 634V705 M368 697H516" stroke="#2f6573" stroke-width="1.8" fill="none"/>
<path d="M368 697l10 -5v10Z M516 697l-10 -5v10Z" fill="#2f6573"/>
${txt(442,681,'10.16',24,'#116051',700)}
${txt(442,727,'两接口中心的基准间距',18,'#35576b',500)}
<path d="M843 176V723" stroke="#b8ccd8" stroke-width="1.5"/>
${spot('J1',874,183,'输入接口','X 20.32  /  Y 25.40','1 VIN   ·   2 GND')}
${spot('J2',874,325,'三针接口','X 30.48  /  Y 25.40','1 GND   ·   2 TAP   ·   3 VIN')}
<path d="M874 464H1155" stroke="#b8ccd8" stroke-width="1.5"/>
${label(874,506,'安装孔与铜线',22,'#14384f',650)}
${label(874,549,'4 × Ø 3.048 通孔',20)}
${label(874,588,'9 个镀通焊盘',20)}
${label(874,627,'16 段顶层走线',20)}
${label(874,666,'最小异网铜距 0.762',20)}
${label(874,705,'变向角均为 45°',20)}
${label(46,769,'左上为原点，X 向右、Y 向下。丝印示意仅供定位，开窗包络由外部装配约束单独给出。',17,'#526f82')}
</g></svg>\n`
}
module.exports=plot
if(require.main===module)process.stdout.write(plot())
