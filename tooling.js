'use strict'
// A controlled A/B sample, not a general-purpose enclosure exporter.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const {sample,load,run,apply,hash}=require('./bench')
const pinnedPCB='b5cddf022418b4ea81bdf9e0b3e17debbcf1e72145df502c4c1b7d40a1d64011'
const pinnedMove='66be42ed0d9801145ffe92da3411c1aa8daaf3b3c63cfec6dd37cbfc0a93fa0f'
const thickness=1.6, slotY=4, clip=1.2, sides=96
const round=x=>+x.toFixed(9)
const mm=x=>x.toFixed(3)
const cross=(u,v)=>[u[1]*v[2]-u[2]*v[1],u[2]*v[0]-u[0]*v[2],u[0]*v[1]-u[1]*v[0]]
const diff=(a,b)=>a.map((x,i)=>x-b[i])
const key=(a,b)=>a.join(',')+'|'+b.join(',')

function source() {
  const a=run(sample,load(path.join(__dirname,'cases/move.json')))
  assert.equal(a.pcb,pinnedPCB,'Coupon 内容变化，拒绝生成')
  assert.equal(a.request,pinnedMove,'move 约束变化，拒绝生成')
  assert.deepEqual(a.issues.map(i=>i.code),['WINDOW_CLEARANCE'])
  assert.deepEqual(Object.keys(a.candidates),['SHIFT'])
  const b=apply(sample,a,'SHIFT')
  assert.deepEqual(b.issues,[])
  assert.equal(b.pcb,a.pcb)
  assert.equal(b.cfg.center,a.p.x)
  assert.deepEqual(b.cfg,{...a.cfg,center:a.p.x})
  assert.deepEqual([a.p.layer,a.p.angle,a.cfg.axis],[1,0,'x'])
  assert.deepEqual(a.input.holes,a.cfg.posts)
  return [a,b]
}

function planar(r) {
  const [x0,y0,w,h]=r.rect, {center,width,body,margin}=r.cfg
  assert.deepEqual([x0,y0],[0,0])
  assert(slotY>=body[1]+2*margin)
  const slot=[center-width/2,r.p.y-slotY/2,center+width/2,r.p.y+slotY/2].map(round)
  const holes=r.input.holes
  // Convert the top view (positive Y down) to a right-handed XY drawing.
  const bores=holes.map(([x,y,radius])=>[x,round(h-y),radius])
  const low=round(h-slot[3]), high=round(h-slot[1])
  const area=w*h-clip*clip/2-width*slotY-
    bores.reduce((sum,[,,radius])=>sum+sides/2*radius*radius*Math.sin(2*Math.PI/sides),0)
  return {w,h,slot,low,high,holes,bores,area,center,width}
}

// The rectangular grid includes a dedicated square cell around each bore.
// Each quarter of the bore connects to one side of that cell, without T joints.
function mesh(g) {
  const {w,h,slot:[xl,,xr],low,high,bores:[a,b]}=g
  const box=2
  const xs=[0,clip,a[0]-box,a[0]+box,xl,xr,b[0]-box,b[0]+box,w].map(round)
  const ys=[0,b[1]-box,b[1]+box,low,high,a[1]-box,a[1]+box,h-clip,h].map(round)
  for(const list of [xs,ys])assert(list.every((n,i)=>!i||n>list[i-1]),'样板网格重叠')
  const top=[],boundary=new Map()
  function face(u,v,w){
    const tri=[u,v,w].map(([x,y])=>[x,y,thickness])
    const z=cross(diff(tri[1],tri[0]),diff(tri[2],tri[0]))[2]
    assert(z>1e-10,'顶面方向或面积无效')
    top.push(tri)
    tri.forEach((p,i)=>{
      const q=tri[(i+1)%3]
      if(!boundary.delete(key(q,p))){
        assert(!boundary.has(key(p,q)),'重复有向边')
        boundary.set(key(p,q),[p,q])
      }
    })
  }
  function annulus(corners,[cx,cy,radius]){
    assert(radius>0&&radius<box)
    const arc=i=>{
      const theta=-3*Math.PI/4+2*Math.PI*(i%sides)/sides
      return [round(cx+radius*Math.cos(theta)),round(cy+radius*Math.sin(theta))]
    }
    for(let k=0;k<4;k++){
      const start=k*sides/4,end=(k+1)*sides/4,mid=(start+end)/2
      const u=corners[k],v=corners[(k+1)%4]
      face(u,v,arc(mid))
      for(let i=start;i<end;i++)face(i<mid?u:v,arc(i+1),arc(i))
    }
  }
  for(let i=0;i<xs.length-1;i++)for(let j=0;j<ys.length-1;j++){
    const cell=[[xs[i],ys[j]],[xs[i+1],ys[j]],[xs[i+1],ys[j+1]],[xs[i],ys[j+1]]]
    const [u,v,p,q]=cell
    if(i===4&&j===3)continue
    if(i===2&&j===5)annulus(cell,a)
    else if(i===6&&j===1)annulus(cell,b)
    else{
      face(u,v,p)
      if(!(i===0&&j===7))face(u,p,q)
    }
  }
  const floor=([x,y])=>[x,y,0]
  const facets=[...top,...top.map(t=>t.map(floor).reverse())]
  for(const [p,q] of boundary.values())facets.push([p,floor(p),floor(q)],[p,floor(q),q])
  return facets
}

function stl(id,triangles){
  const lines=['solid '+id]
  for(const [a,b,c] of triangles){
    const n=cross(diff(b,a),diff(c,a)),length=Math.hypot(...n)
    assert(length>0)
    lines.push('facet normal '+n.map(v=>round(v/length)).join(' '),'outer loop')
    for(const vertex of [a,b,c])lines.push('vertex '+vertex.join(' '))
    lines.push('endloop','endfacet')
  }
  return [...lines,'endsolid '+id,''].join('\n')
}

// Re-parse the serialized ASCII file before writing it. Check oriented edge
// pairs, a single connected shell, Euler characteristic, extents and volume.
function inspect(text,g){
  const rows=text.trim().split('\n')
  const title=rows.shift()
  assert(title.startsWith('solid ')&&rows.pop()==='end'+title&&rows.length%7===0)
  const edges=new Map(),vertices=new Map(),adj=new Map()
  let volume=0
  const vector=(str,prefix)=>{
    assert(str.startsWith(prefix))
    const xyz=str.slice(prefix.length).split(' ').map(Number)
    assert(xyz.length===3&&xyz.every(Number.isFinite))
    return xyz
  }
  for(let i=0;i<rows.length;i+=7){
    const normal=vector(rows[i],'facet normal ')
    assert(rows[i+1]==='outer loop'&&rows[i+5]==='endloop'&&rows[i+6]==='endfacet')
    const tri=rows.slice(i+2,i+5).map(s=>vector(s,'vertex '))
    const [a,b,c]=tri
    const n=cross(diff(b,a),diff(c,a)),len=Math.hypot(...n)
    assert(len>0&&n.every((x,j)=>Math.abs(x/len-normal[j])<1e-7),'法向异常')
    volume+=a.reduce((sum,x,j)=>sum+x*n[j],0)/6
    tri.forEach((p,k)=>{
      const q=tri[(k+1)%3],id=p.join(',')
      vertices.set(id,p)
      if(!adj.has(id))adj.set(id,[])
      adj.get(id).push(q.join(','))
      assert(!edges.has(key(p,q)),'有向边重复')
      edges.set(key(p,q),key(q,p))
    })
  }
  assert(edges.size&&[...edges.values()].every(reverse=>edges.has(reverse)),'存在未闭合边')
  const first=vertices.keys().next().value, seen=new Set([first])
  for(const p of seen)for(const q of adj.get(p))seen.add(q)
  assert.equal(seen.size,vertices.size,'存在分离实体')
  const faces=rows.length/7,euler=vertices.size-edges.size/2+faces
  assert.equal(euler,-4,'需要两个圆孔和一处贯通开窗')
  for(const [axis,extent] of [g.w,g.h,thickness].entries()){
    const coords=[...vertices.values()].map(v=>v[axis])
    assert.deepEqual([Math.min(...coords),Math.max(...coords)],[0,extent])
  }
  for(const z of [0,thickness]){
    for(const x of [g.slot[0],g.slot[2]])for(const y of [g.low,g.high])
      assert(vertices.has([x,y,z].join(',')),'开窗角点异常')
    for(const [x,y,r] of g.bores){
      const ring=[...vertices.values()].filter(p=>p[2]===z&&Math.abs(Math.hypot(p[0]-x,p[1]-y)-r)<1e-7)
      assert.equal(ring.length,sides,'圆孔半径或分段异常')
    }
  }
  assert(Math.abs(volume-g.area*thickness)<1e-6,'网格体积与解析值不一致')
  return {closed:true,faces,vertices:vertices.size,euler,volumeMM3:round(volume)}
}

function scad([a,b]){
  return `// Coupon A/B witness gauge · millimetres · viewed from +Z
// Change "B" to "A" for the intentionally offset opening.
variant="B";
assert(variant=="A" || variant=="B");
thickness=${thickness};
center=variant=="A" ? ${a.center} : ${b.center};
windowWidth=${a.width};
windowDepth=${slotY};
assert(thickness>0 && windowWidth>0 && windowDepth>0);
linear_extrude(height=thickness)
  difference() {
    polygon([[0,0],[${a.w},0],[${a.w},${a.h}],[${clip},${a.h}],[0,${round(a.h-clip)}]]);
    for (hole=${JSON.stringify(a.bores)})
      translate([hole[0],hole[1]]) circle(r=hole[2],$fn=${sides});
    translate([center-windowWidth/2,${mm((a.high+a.low)/2)}-windowDepth/2])
      square([windowWidth,windowDepth]);
  }
`
}

function paper(rows,plates){
  const plate=(g,x,reference=false)=>{
    const ref=rows[0], [bw,bh]=ref.cfg.body
    return `<g transform="translate(${x} 56)" fill="none" stroke="#142c44" stroke-width=".12">
      <path d="M${clip} 0H${g.w}V${g.h}H0V${clip}Z"/>
      ${g.holes.map(([cx,cy,r])=>`<circle cx="${cx}" cy="${cy}" r="${r}"/>`).join('')}
      ${reference?`<rect x="${round(ref.p.x-bw/2)}" y="${round(ref.p.y-bh/2)}" width="${bw}" height="${bh}" fill="#c7dde8"/>`:
        `<rect x="${g.slot[0]}" y="${g.slot[1]}" width="${g.width}" height="${slotY}"/>`}
    </g>`
  }
  function detail(r,g,index){
    const [bw,bh]=r.cfg.body,m=r.cfg.margin
    const left=round(g.slot[0]-r.p.x), shift=round(g.center-r.p.x)
    return `<g transform="translate(${index?150:60} 132)">
    <text y="-24" text-anchor="middle" class="sub">${index?'B　平移后':'A　原始偏移'}　X = ${mm(g.center)}</text>
    <g transform="scale(8)">
      <rect x="${left}" y="${-slotY/2}" width="${g.width}" height="${slotY}" fill="#e1f4ec" stroke="#166355" stroke-width=".05"/>
      <rect x="${-bw/2}" y="${-bh/2}" width="${bw}" height="${bh}" fill="#294c74"/>
      <path d="M${-bw/2-m} -2.45v4.9M${bw/2+m} -2.45v4.9" stroke="#9f381a" stroke-width=".05" stroke-dasharray=".22 .12"/>
    </g>
    <text text-anchor="middle" y="1.2" style="fill:#fff">J1　${mm(bw)} × ${mm(bh)}</text>
    <text text-anchor="middle" y="26" class="sub">左 ${mm(r.gap.left)}　右 ${mm(r.gap.right)}</text>
    <text text-anchor="middle" y="33">相对器件中心 ${mm(shift)} mm　${r.gap.pass?'余量满足':'余量不足'}</text>
    </g>`
  }
  const [a,b]=rows
  return `<svg xmlns="http://www.w3.org/2000/svg" width="210mm" height="297mm" viewBox="0 0 210 297">
  <title>Coupon · J1 窗口量规对照纸</title>
  <style>text{font:3.4px "Microsoft YaHei",sans-serif;fill:#152d49}.sub{font-size:4px;font-weight:bold}.small{font-size:3px}.mono{font:2.8px monospace}.rule{stroke:#95a5b8;stroke-width:.25}</style>
  <text x="15" y="16" class="small">BOARD / CASE　 +　 COUPON　　01 / 01　　　　　　　　　A4　·　mm　·　顶视　X 向右，Y 向下</text>
  <text x="15" y="28" style="font-size:7px;font-weight:bold">J1 开窗量规　/　中心左移 ${mm(a.cfg.center-b.cfg.center)} mm</text>
  <text x="15" y="36">按实际大小 100% 打印，禁用适应页面。先测底部校尺，再裁剪。左上切角为方向标记。</text>
  <path class="rule" d="M15 40H195"/>
  <text x="15" y="48" class="sub">01　裁剪区　1:1</text>
  ${plate(plates[0],22)}${plate(plates[1],89)}${plate(plates[0],156,true)}
  <g text-anchor="middle">
    <text x="37.24" y="83">A　原始</text><text x="104.24" y="83">B　修订</text>
    <text x="171.24" y="83">C　器件投影底图</text>
  </g>
  <text x="15" y="90" class="small">A / B 沿轮廓、圆孔和矩形窗线中心裁剪。C 保留蓝色矩形。将左上切角与双孔对齐 C，比对可见间隙。</text>
  <path class="rule" d="M15 94H195"/>
  <text x="15" y="101" class="sub">02　窗口局部　8:1　仅作说明，不裁剪</text>
  ${detail(a,plates[0],0)}${detail(b,plates[1],1)}
  <text x="15" y="172">虚线标记 X 轴单侧至少 ${mm(a.cfg.margin)} mm 的边界。Y 轴方向的窗长和量规厚度为演示设定。</text>
  <path class="rule" d="M15 176H195"/>
  <text x="15" y="184" class="sub">03　双轴校尺　1:1</text>
  <g transform="translate(20 193)" fill="none" stroke="#152d49" stroke-width=".15">
    <rect width="50" height="50"/>
    ${Array.from({length:49},(_,j)=>`<path d="M${j+1} 0v${(j+1)%5?1.5:3} M0 ${j+1}h${(j+1)%5?1.5:3}"/>`).join('')}
  </g>
  <text x="45" y="218" text-anchor="middle">50 × 50 mm</text>
  <text x="45" y="225" text-anchor="middle">按线中心测量</text>
  <text x="82" y="194" class="sub">量规尺寸与适用范围</text>
  <text x="82" y="204">外形 ${mm(plates[0].w)} × ${mm(plates[0].h)}　厚 ${mm(thickness)}　切角 ${mm(clip)}</text>
  <text x="82" y="212">开窗 ${mm(a.cfg.width)} × ${mm(slotY)}　中心 Y = ${mm(a.p.y)}</text>
  <text x="82" y="220">两孔 Ø${mm(a.input.holes[0][2]*2)}　坐标从左上包络角计算</text>
  <text x="82" y="228">${a.input.holes.map(([x,y])=>'('+mm(x)+', '+mm(y)+')').join('　')}</text>
  <text x="82" y="236">此纸用于观察趋势，无法确认 0.1 mm 的实体余量。</text>
  <text x="82" y="244">裁剪、打印和材料误差须独立实测。未进行试装。</text>
  <path class="rule" d="M15 253H195"/>
  <text x="15" y="263">合成 Coupon · cases/move.json → SHIFT　　只修改量规窗口，PCB 保持原状。</text>
  <text x="15" y="272" class="mono">PCB SHA-256　${a.pcb}</text>
  <text x="15" y="280" class="small">本页仅供合成样板对照，不作为生产图纸。</text></svg>\n`
}

function build(...args){
  assert(!args.length,'不接受外部工程或尺寸')
  const rows=source(),plates=rows.map(planar)
  const files={'gauge.svg':paper(rows,plates),'coupon.scad':scad(plates),
    'B-shift.json':JSON.stringify(rows[1].cfg,null,2)+'\n'}
  const parts=plates.map((g,index)=>{
    const row=rows[index],id=index?'B-shift':'A-before'
    const file=id+'.stl'
    files[file]=stl(id,mesh(g))
    return {id,request:row.request,plateMM:[g.w,g.h,thickness],slotXYXY:g.slot,boresXYR:g.holes,
      center:[g.center,row.p.y],window:[g.width,slotY],body:row.cfg.body,
      gapX:[round(row.gap.left),round(row.gap.right)],gapY:(slotY-row.cfg.body[1])/2,
      issues:row.issues.map(i=>i.code),mesh:inspect(files[file],g)}
  })
  const hashes=Object.fromEntries(Object.entries(files).map(([k,v])=>[k,hash(v)]))
  files['dimensions.json']=JSON.stringify({
    pcb:rows[0].pcb,units:'mm',origin:'top-left bounding box, x right, y down',
    modelY:'plate height minus drawing Y',action:'SHIFT',assumed:{slotY,thickness,clip,sides},parts,hashes
  },null,2)+'\n'
  return files
}
module.exports={build,inspect,planar}
if(require.main===module){
  try {
    const [output,...rest]=process.argv.slice(2)
    assert(output&&!rest.length,'用法 node tooling.js 新目录')
    const files=build()
    fs.mkdirSync(output)
    for(const [name,text] of Object.entries(files))fs.writeFileSync(path.join(output,name),text,{flag:'wx'})
    console.log('已生成 A/B 量规。A 故意保留余量不足，B 已按 SHIFT 复算。未实测或试装。')
  }catch(e){console.error(e.message);process.exitCode=1}
}
