'use strict'
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto')
const {solve}=require('./panel-core')
const {fixture,sample,prepare}=require('./panel')
const {load}=require('./bench')
function start(solve,data,mesh){
  const by=id=>document.getElementById(id)
  const num=n=>n.toFixed(3).replace(/(\.\d\d)0$/,'$1')
  const show=(id,s)=>{by(id).textContent=s}
  let selected='separate',flat=false,state=null,replay=null
  function configure(){
    const p=structuredClone(data.p)
    p.minWeb=Number(by('rib').value)
    p.drift=Number(by('drift').value)
    p.recut=by('recut').checked
    p.step=by('fine').checked ? 0.01 : 0.02
    if(by('lock').checked)for(const slot of p.slots)slot.allowShift=false
    return p
  }
  function preset(name){
    replay=null
    by('rib').value='0.80'
    by('drift').value=['loose','fine'].includes(name)?'0.274':'0.100'
    by('fine').checked=name==='fine'
    by('recut').checked=name==='used'
    by('lock').checked=false
    selected=name==='new'?'separate':'0'
    update()
  }
  function save(file,content,mime){
    const a=document.createElement('a'),url=URL.createObjectURL(new Blob([content],{type:mime}))
    a.href=url;a.download=file;document.body.appendChild(a);a.click();a.remove()
    setTimeout(()=>URL.revokeObjectURL(url),10000)
  }
  function plot(spec,r){
    const canvas=by('art'),c=canvas.getContext('2d')
    const W=900,H=412
    c.setTransform(2,0,0,2,0,0)
    c.clearRect(0,0,W,H)
    // Orthographic view of the exact panel. Front face is Z = thickness.
    const yaw=flat?0:-.34, pitch=flat?0:.41
    const sn=Math.sin(yaw),cs=Math.cos(yaw),sp=Math.sin(pitch),cp=Math.cos(pitch)
    const point=(x,y,z=2)=>{
      const a=x-spec.width/2,b=y-9,d=z-1
      return [450+15*(a*cs+d*sn),207-15*(b*cp-(-a*sn+d*cs)*sp)]
    }
    function polygon(xyz,fill,stroke){
      c.beginPath()
      xyz.forEach(([x,y,z],i)=>c[i?'lineTo':'moveTo'](...point(x,y,z)))
      c.closePath();c.fillStyle=fill;c.fill()
      if(stroke){c.strokeStyle=stroke;c.lineWidth=1;c.stroke()}
    }
    function line(P,Q,color,w=1.5){
      c.beginPath();c.moveTo(...P);c.lineTo(...Q);c.strokeStyle=color;c.lineWidth=w;c.stroke()
    }
    function label(s,x,y,color,size=19,bold=600){
      c.fillStyle=color;c.font=bold+' '+size+'px "Segoe UI", "Microsoft YaHei", sans-serif'
      c.textAlign='center';c.textBaseline='middle';c.fillText(s,x,y)
    }
    const w=spec.width,h=spec.height
    const rect=(l,b,r,t,z)=>[[l,b,z],[r,b,z],[r,t,z],[l,t,z]]
    const slots=spec.windows.map(x=>[x.center-x.width/2,x.center+x.width/2])
    const mint='#6ef1c4',warn='#ffad68',ink='#eef9ff'
    if(!flat){
      polygon([[w,0,0],[w,18,0],[w,18,2],[w,0,2]],'#586f86')
      polygon([[0,h,0],[w,h,0],[w,h,2],[0,h,2]],'#d2e6ec')
      for(const [l,u] of slots){
        polygon([[l,4,2],[u,4,2],[u,4,0],[l,4,0]],'#607f8e')
        polygon([[l,4,2],[l,13,2],[l,13,0],[l,4,0]],'#416477')
      }
    }
    function trace(v){v.forEach(([x,y,z],i)=>c[i?'lineTo':'moveTo'](...point(x,y,z)));c.closePath()}
    c.beginPath();trace(rect(0,0,w,h,2))
    for(const [l,u] of slots)trace(rect(l,4,u,13,2))
    const gradient=c.createLinearGradient(0,0,810,310)
    gradient.addColorStop(0,'#b9dce2');gradient.addColorStop(.55,'#87bac7');gradient.addColorStop(1,'#7096ad')
    c.fillStyle=gradient;c.fill('evenodd')
    c.lineWidth=1.25;c.strokeStyle='#d5ecf1';c.stroke()
    const [x1,x2]=[slots[0][1],slots[1][0]],accent=r.safe?mint:warn
    polygon(rect(x1,4,x2,13,2),accent)
    const [mx,my]=point((x1+x2)/2,13)
    line([mx,my],[mx,60],'#173644',4)
    line([mx,my],[mx,60],accent,2)
    c.fillStyle='#0b202b';c.fillRect(mx-99,18,198,43)
    label('中肋  '+num(r.web)+' mm',mx,39,accent,22)
    r.moves.forEach((s,i)=>{
      const [x,y]=point(s.center,8.5)
      label(s.ref,x+3,y-7,ink,23)
      label(num(s.width),x+3,y+21,ink,17)
      const [tx,ty]=point(s.center,1.85)
      label('↔ '+num(s.center),tx,ty,'#103043',16)
    })
    label('TWIN',...point(6.5,8.4),'#315f6f',23,700)
    label('t  2.00',...point(w-6.5,8.4),'#254659',19,600)
    label('X  0',...point(2.8,1.3),'#254659',15)
    label('50.80',...point(w-3.2,1.3),'#254659',15)
  }
  function invalidate(){
    state=null
    by('export').disabled=true
    for(const el of document.querySelectorAll('[data-cad]'))el.disabled=true
  }
  function update(){
    invalidate()
    try{render()}catch{
      invalidate()
      by('art').hidden=true
      by('status').className='no'
      show('status','复算失败')
      show('reason','当前记录和导出已停用。请重新选择预设并核对尺寸。')
      for(const key of ['net','minSide','move','widen','count','decision','brief','j1','j2','choice'])show(key,'—')
      by('plans').replaceChildren()
    }
  }
  function current(){
    if(!state)return false
    if(JSON.stringify(configure())!==JSON.stringify(state.p)){
      replay=null;selected='0';update()
      show('reason','条件已改变，本次下载已取消。请复核新结果后重新下载。')
      return false
    }
    return true
  }
  function render(){
    const p=configure(),r=solve(p)
    by('art').hidden=false
    by('trace').value=replay?.key||''
    if(replay&&JSON.stringify(p)!==JSON.stringify(replay.p))throw Error('回放条件改变')
    const match=by('drift').valueAsNumber===.274?(p.step===.01?'fine':'loose'):p.recut?'used':'new'
    const isPreset=p.minWeb===.8&&!by('lock').checked&&
     (['loose','fine'].includes(match)?!p.recut:p.drift===.1&&p.step===.02)
    for(const el of document.querySelectorAll('[data-preset]'))el.setAttribute('aria-pressed',isPreset&&el.dataset.preset===match?'true':'false')
    show('min',num(p.minWeb)+' mm');show('offset',p.drift.toFixed(3)+' mm')
    const choices={before:r.before,separate:r.separate,...r.plans}
    if(!choices[selected])selected=r.plans.length?'0':r.separate?'separate':'before'
    const pick=choices[selected]
    const alt=by('plans')
    alt.replaceChildren()
    const names=r.plans.map((v,i)=>!i?'优先少移动':(v.growth===Math.min(...r.plans.map(t=>t.growth))&&
      (v.growth!==r.plans[0].growth||v.shift<=r.plans[0].shift))?'优先少扩宽':'优先厚中肋')
    for(const [key,title] of [['before','原始面板'],['separate','分别扩孔'],...names.map((n,i)=>[String(i),n])]){
      const v=choices[key]
      if(!v)continue
      const el=document.createElement('button')
      el.setAttribute('aria-pressed',key===selected?'true':'false')
      const t=document.createElement('span'),m=document.createElement('b')
      t.textContent=title;m.textContent=num(v.web)+' mm'
      m.className=v.safe?'yes':'no'
      el.append(t,m);el.onclick=()=>{replay=null;selected=key;update();alt.querySelector('[aria-pressed=true]')?.focus({preventScroll:true})}
      alt.appendChild(el)
    }
    const spec={width:p.width,height:18,thickness:2,minWeb:p.minWeb,
      windows:pick.moves.map(({ref,center,width})=>({ref,center,width,bottom:4,height:9}))}
    const canBuild=pick.safe&&r.status==='PASS'&&/^\d+$/.test(selected)
    let assets=null,measurement=null
    if(canBuild){
      assets=mesh.build(spec)
      measurement=mesh.inspect(assets.stl,spec)
    }
    const allowed=!!measurement?.ok
    if(canBuild&&!allowed)throw Error('量规复查失败')
    by('mode').textContent=flat?'斜视图':'正视图'
    plot(spec,pick)
    const healthy=pick.safe&&r.status==='PASS'
    show('net',num(pick.web))
    by('net').className=healthy?'yes':'no'
    const naive=pick.moves.every(x=>x.sufficient)
    const gap=Math.min(...pick.moves.flatMap(s=>[s.left,s.right]))
    const issue=r.issues[0]
    const message=issue?.code==='RIB'?'当前工艺无解。最厚只能留 '+num(issue.best)+' mm，距下限差 '+num(issue.shortfall)+' mm。':
      issue?'至少一个开口在权限和成品上限内无解。':
      !naive?'接口最小单侧余量只有 '+num(gap)+' mm，要求 0.30 mm。':
      !healthy?'两处接口各自合格，中肋却还差 '+num(p.minWeb-pick.web)+' mm。选择下方联合方案比较。':
      allowed?'通过当前水平公差检查。已从 STL 反读名义中肋 '+num(measurement.web)+' mm。':'所示几何满足要求。选择联合方案可导出量规。'
    show('reason',message)
    show('count',r.counts.accepted+' / '+r.counts.pairs+' 组中心位置可行')
    show('minSide',num(gap)+' mm')
    show('move',num(pick.shift)+' mm');show('widen',num(pick.growth)+' mm')
    show('status',healthy?'尺寸满足':issue?'没有可行方案':'需要调整')
    by('status').className=healthy?'yes':'no'
    show('help',p.recut?'旧孔已去料，切削后必须完全包住实测旧孔。':p.drift===.274?'以孔与柱单边 0.274 mm 间隙为平移例，未计旋转。':'默认由外部夹具控制水平偏移。实际装配需验证。')
    show('choice',selected==='before'?'原始面板':selected==='separate'?'分别扩孔':'联合方案 '+(Number(selected)+1))
    show('work',num(p.step)+' mm')
    const dims=pick.moves.map(m=>m.ref+' 中心 '+num(m.center)+' · 宽 '+num(m.width)+' mm')
    show('j1',dims[0]);show('j2',dims[1])
    by('art').setAttribute('aria-label',dims.join('，')+'，净肋 '+num(pick.web)+' mm')
    show('brief',replay?.note||'试试“沿用刻线”和“加厚中肋”。同一块板，目标变了，Agent 会怎么选？')
    if(replay){
      const hold=replay.choice==='HOLD'
      if(hold?r.status!=='REVIEW':!allowed||replay.web!==pick.web)throw Error('复算与记录不符')
      show('decision',hold?'HOLD · 无合格方案，保留诊断，禁止导出量规':
        replay.selected+' → '+replay.choice+' · 最坏中肋 '+num(pick.web)+' mm，量规已复测')
    }else show('decision','')
    state={source:data.source,pcb:data.pcb,p,result:r,view:pick,assets:allowed?assets:null,measurement}
    for(const el of document.querySelectorAll('[data-cad]'))el.disabled=!allowed
    by('export').disabled=false
  }
  by('trace').onchange=()=>{
    replay=data.traces.find(t=>t.key===by('trace').value)||null
    if(!replay){update();return}
    const p=replay.p
    by('rib').value=String(p.minWeb)
    by('drift').value=String(p.drift)
    by('fine').checked=p.step===.01
    by('recut').checked=p.recut
    by('lock').checked=false
    selected=replay.choice==='HOLD'?'separate':String(Number(replay.choice.slice(1))-1)
    update()
  }
  by('mode').onclick=()=>{flat=!flat;update()}
  for(const el of document.querySelectorAll('[data-preset]'))el.onclick=()=>preset(el.dataset.preset)
  for(const id of ['drift','rib','recut','fine','lock'])by(id).oninput=()=>{replay=null;selected='0';update()}
  by('export').onclick=()=>{
    if(!current())return
    const {assets,...report}=state
    save('Twin-review.json',JSON.stringify(report,null,2),'application/json')
  }
  for(const el of document.querySelectorAll('[data-cad]'))el.onclick=()=>{
    if(!current()||!state.assets)return
    const key=el.dataset.cad
    save('Twin-panel.'+key,state.assets[key],key==='svg'?'image/svg+xml':key==='scad'?'text/plain':'model/stl')
  }
  preset('new')
}
function compile(){
 const read=name=>fs.readFileSync(path.join(__dirname,name),'utf8').replace(/\r\n?/g,'\n')
 const {p,pcb,source}=prepare(sample,load(fixture),'交互原生数据')
 const agent=require('./twin-agent'),batch=agent.make()
 const traces=agent.verify(batch,load(agent.archive)).map(({key,choice,selected,web,correct},i)=>{
   if(!correct)throw Error('需要已核对的实跑记录')
   const {note,p}=batch.requests[i]
   return {key,choice,selected,web,note,p}
 })
 const js=[read('panel-mesh.js'),';('+start.toString()+')('+solve.toString()+','+JSON.stringify({p,pcb,source,traces})+',globalThis.PanelMesh);'].join('\n').replace(/\r\n?/g,'\n')
 if(/<\/script/i.test(js))throw Error('拒绝不安全的内联数据')
 const digest=crypto.createHash('sha256').update(js).digest('base64')
 return read('twin-template.html').replace('@@HASH@@',digest).replace('@@PCB@@',pcb.slice(0,12)).replace('@@JS@@',()=>js)
}
module.exports={start,compile}
if(require.main===module)fs.writeFileSync(path.join(__dirname,'twin.html'),compile())
