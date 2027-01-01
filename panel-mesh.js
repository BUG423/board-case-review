'use strict'
// Same implementation in Node.js and a static browser page. No network or CAD runtime.
;(function(scope){
const test=(ok,code)=>{if(!ok)throw new Error(code)}
const asc=(a,b)=>a-b
const number=v=>Number.isFinite(v)&&v>0&&v<=10000
const exact=v=>Number(v.toFixed(10))
const display=v=>Number(v.toFixed(5))
const fp=Math.fround
const unique=a=>[...new Set(a)].sort(asc)
const midpoint=(a,b)=>(a+b)/2
const spans=a=>a.slice(1).map((b,i)=>[a[i],b])
const between=(x,a,b)=>x>a&&x<b
const area=r=>(r.right-r.left)*(r.top-r.bottom)
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b)
const overlap=([a,b])=>Math.min(a.top,b.top)-Math.max(a.bottom,b.bottom)

function normalize(spec){
  test(spec&&[spec.width,spec.height,spec.thickness,spec.minWeb].every(number),'PANEL_DIMENSION')
  test(Array.isArray(spec.windows)&&spec.windows.length===2,'TWO_WINDOWS_REQUIRED')
  const {width,height,thickness,minWeb}=spec
  const rects=Array.from(spec.windows,w=>{
    test(w&&typeof w.ref==='string'&&/^[a-zA-Z0-9._-]{1,32}$/.test(w.ref),'WINDOW_REF')
    test([w.width,w.height,w.center,w.bottom].every(number),'WINDOW_DIMENSION')
    const left=exact(w.center-w.width/2),right=exact(w.center+w.width/2)
    const bottom=exact(w.bottom),top=exact(bottom+w.height)
    test(0<left&&left<right&&right<width&&0<bottom&&bottom<top&&top<height,'WINDOW_BOUNDS')
    return {ref:w.ref,left,right,bottom,top}
  }).sort((a,b)=>a.left-b.left)
  test(rects[0].ref!==rects[1].ref,'DUPLICATE_REF')
  const web=exact(rects[1].left-rects[0].right)
  test(web>0,'WINDOW_COLLISION')
  test(overlap(rects)>0,'NO_SHARED_WEB')
  const xs=unique([0,width,...rects.flatMap(r=>[r.left,r.right])])
  const ys=unique([0,height,...rects.flatMap(r=>[r.bottom,r.top])])
  for(const levels of [xs,ys,[0,thickness]]){
    test(spans(levels).every(([a,b])=>fp(b)>fp(a)&&b-a>=1e-6),'STL_PRECISION')
  }
  return {width,height,thickness,minWeb,web,rects,xs,ys}
}

// A common grid splits all six faces of every surviving column. Internal walls
// are skipped on both sides, so even staggered slots leave no T junctions.
function encode({xs,ys,rects,thickness}){
  const triangles=[]
  function quad(n,a,b,c,d){triangles.push([n,a,b,c],[n,a,c,d])}
  const filled=spans(xs).map(([x,X])=>spans(ys).map(([y,Y])=>
    !rects.some(r=>between(midpoint(x,X),r.left,r.right)&&between(midpoint(y,Y),r.bottom,r.top))))
  for(let i=0;i<xs.length-1;i++)for(let j=0;j<ys.length-1;j++){
    if(!filled[i][j])continue
    const x=xs[i],X=xs[i+1],y=ys[j],Y=ys[j+1],z=thickness
    const a=[x,y,0],b=[X,y,0],c=[X,Y,0],d=[x,Y,0]
    const A=[x,y,z],B=[X,y,z],C=[X,Y,z],D=[x,Y,z]
    quad([0,0,-1],a,d,c,b)
    quad([0,0,1],A,B,C,D)
    if(!filled[i-1]?.[j])quad([-1,0,0],d,a,A,D)
    if(!filled[i+1]?.[j])quad([1,0,0],b,c,C,B)
    if(!filled[i][j-1])quad([0,-1,0],a,b,B,A)
    if(!filled[i][j+1])quad([0,1,0],c,d,D,C)
  }
  const size=84+50*triangles.length
  const bytes=typeof Buffer!=='undefined'&&typeof Buffer.alloc==='function'?Buffer.alloc(size):new Uint8Array(size)
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength)
  const label='Twin | front panel gauge | units mm | +Z front | synthetic example'
  for(let i=0;i<label.length;i++)bytes[i]=label.charCodeAt(i)
  view.setUint32(80,triangles.length,true)
  for(const [i,tri] of triangles.entries()){
    let pos=84+i*50
    for(const vector of tri)for(const value of vector){view.setFloat32(pos,value,true);pos+=4}
  }
  return bytes
}

function scad(g){
  const windows=g.rects.map(r=>[r.left,r.bottom,exact(r.right-r.left),exact(r.top-r.bottom)])
  return `// Front panel gauge in mm, origin at bottom left viewed from +Z.
// These are nominal dimensions. Run the tolerance check before fabrication.
panel=[${g.width},${g.height},${g.thickness}];
slots=${JSON.stringify(windows)};
min_web=${g.minWeb};
web=slots[1][0]-slots[0][0]-slots[0][2];
assert(min(panel)>0 && min_web>0);
for (s=slots) assert(min(s)>0 && s[0]+s[2]<panel[0] && s[1]+s[3]<panel[1]);
assert(web>0 && max([for(s=slots) s[1]])<min([for(s=slots) s[1]+s[3]]));
if (web+1e-9<min_web) echo("REVIEW: nominal web below target",web);
linear_extrude(height=panel[2]) difference(){
  square([panel[0],panel[1]]);
  for(s=slots) translate([s[0],s[1]]) square([s[2],s[3]]);
}
`
}

function paper(g){
  const w=Math.max(210,Math.ceil(g.width+36)),h=Math.max(297,Math.ceil(g.height+184))
  const x=exact((w-g.width)/2),y=65,below=y+g.height+14
  const status=g.web>=g.minWeb?'名义中肋达到要求':'中肋不足，勿据此加工'
  const details=g.rects.map((r,i)=>`<text x="18" y="${exact(below+18+10*i)}" class="mono">${r.ref}  X ${r.left} – ${r.right}     Y ${r.bottom} – ${r.top}</text>`).join('\n')
  const holes=g.rects.map(r=>`<rect x="${r.left}" y="${exact(g.height-r.top)}" width="${exact(r.right-r.left)}" height="${exact(r.top-r.bottom)}" fill="#fff"/>`).join('\n')
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}mm" height="${h}mm" viewBox="0 0 ${w} ${h}">
<title>双接口前面板试装纸样（1:1）</title>
<style>text{font:3.7px "Microsoft YaHei",sans-serif;fill:#112e41}.title{font-size:7px;font-weight:700}.mono{font:3.5px monospace}.line{stroke:#91a8af;stroke-width:.25}</style>
<text x="18" y="18" class="mono">BOARD / CASE      TWIN      +Z      mm</text>
<text x="18" y="31" class="title">双接口前面板　/　1:1 试装纸样</text>
<text x="18" y="41">正视方向，原点在面板左下角。X 向右，Y 向上。按 100% 打印，关闭适应页面。</text>
<text x="18" y="49">先量校尺，再按细线中心裁切外框和白色开口。两窗间的实体保留。</text>
<path d="M18 55H${w-18}" class="line"/>
<g transform="translate(${x} ${y})" stroke="#122f41" stroke-width=".10">
<rect width="${g.width}" height="${g.height}" fill="#d9edec"/>${holes}
</g>
<text x="18" y="${exact(below)}">外形 ${g.width} × ${g.height} mm，厚 ${g.thickness} mm。以下为左、右开口的名义边界。</text>
${details}
<text x="18" y="${exact(below+45)}">中肋 ${g.web} mm，要求 ≥ ${g.minWeb} mm。<tspan font-weight="700" fill="${g.web>=g.minWeb?'#006856':'#a32e06'}">${status}</tspan></text>
<text x="18" y="${exact(below+57)}">纸样仅核对平面位置。另行复算装配偏差、加工余量、插拔路径及实际净空。</text>
<g transform="translate(18 ${h-40})">
<path d="M0 0H100M0 -3V3M100 -3V3M50 -2V2M0 0V20M-3 20H3" fill="none" stroke="#112e41" stroke-width=".18"/>
<text x="5" y="9">水平 100 mm　｜　垂直 20 mm</text>
<text x="5" y="17">任一长度不符请重新设置打印比例。</text>
</g></svg>\n`
}

// Read the delivered bytes from scratch, without trusting the header or
// regenerating a canonical STL. This check only accepts an orthogonal extrusion.
function decode(input){
  const bytes=input instanceof ArrayBuffer?new Uint8Array(input):input
  test(ArrayBuffer.isView(bytes)&&bytes.byteLength>=84,'STL_BYTES')
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength)
  const count=view.getUint32(80,true)
  test(count>0&&count<=1024&&bytes.byteLength===84+count*50,'STL_LENGTH')
  const vertices=new Map(),edges=new Map(),faces=[],adj=[]
  const id=p=>{
    const key=p.join(',')
    if(!vertices.has(key)){vertices.set(key,vertices.size);adj.push(new Set())}
    return vertices.get(key)
  }
  let volume=0
  const levels=[new Set(),new Set(),new Set()]
  for(let i=0;i<count;i++){
    let cursor=84+i*50
    const point=()=>[0,1,2].map(()=>{
      const f=view.getFloat32(cursor,true)
      cursor+=4
      test(Number.isFinite(f)&&Math.abs(f)<=10000,'STL_NUMBER')
      return f
    })
    const declared=point(),p=[point(),point(),point()],indexes=p.map(id)
    const a=p[1].map((v,k)=>v-p[0][k]),b=p[2].map((v,k)=>v-p[0][k])
    const n=[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]]
    const axis=n.findIndex(v=>v!==0)
    test(axis!==-1&&n.filter(v=>v!==0).length===1,'AXIS_FACE')
    test(declared.every((v,k)=>v===Math.sign(n[k])),'NORMAL_MISMATCH')
    volume+=p[0][axis]*n[axis]/6
    faces.push({axis,sign:Math.sign(n[axis]),p})
    for(const [k,x] of indexes.entries()){
      p[k].forEach((v,j)=>levels[j].add(v))
      const y=indexes[(k+1)%3],key=x+'/'+y
      test(!edges.has(key),'DUPLICATE_EDGE')
      edges.set(key,y+'/'+x)
      adj[x].add(y);adj[y].add(x)
    }
  }
  test([...edges.values()].every(k=>edges.has(k)),'OPEN_MESH')
  const reachable=new Set([0])
  for(const i of reachable)for(const j of adj[i])reachable.add(j)
  test(reachable.size===vertices.size,'DISCONNECTED')
  const euler=vertices.size-edges.size/2+count
  test(euler===-2,'THROUGH_HOLE_COUNT')
  test(volume>0,'VOLUME_SIGN')
  const [xs,ys,zs]=levels.map(l=>[...l].sort(asc))
  test(xs.length<=6&&ys.length<=6&&zs.length===2,'UNEXPECTED_LEVELS')
  test(xs[0]===0&&ys[0]===0&&zs[0]===0,'ORIGIN')
  return {faces,volume,euler,xs,ys,zs}
}

// Intersect a line with triangles in the perpendicular plane. Adjacent
// triangles may share a diagonal, but may never disagree about its normal.
function cut(faces,axis,s,t){
  const [u,v]=[0,1,2].filter(i=>i!==axis)
  const at=new Map()
  for(const face of faces){
    if(face.axis!==axis)continue
    const p=face.p
    const sides=p.map((a,i)=>{
      const b=p[(i+1)%3]
      return (b[u]-a[u])*(t-a[v])-(b[v]-a[v])*(s-a[u])
    })
    if(sides.some(n=>n<0)&&sides.some(n=>n>0))continue
    const pos=p[0][axis]
    test(!at.has(pos)||at.get(pos)===face.sign,'AMBIGUOUS_CUT')
    at.set(pos,face.sign)
  }
  const values=[...at.keys()].sort(asc)
  test(values.length%2===0&&values.every((n,i)=>at.get(n)===(i%2?1:-1)),'WINDING')
  return values
}
function reconstruct(stl){
  const {faces,volume,euler,xs,ys,zs}=decode(stl)
  const width=xs.at(-1),height=ys.at(-1),thickness=zs[1]
  const z=thickness*0.375
  const rectangles=[],sections=[]
  for(const [y,Y] of spans(ys)){
    const at=midpoint(y,Y),positions=cut(faces,0,at,z)
    test(positions[0]===0&&positions.at(-1)===width,'OUTER_X')
    const gaps=[]
    for(let i=1;i<positions.length-1;i+=2){
      const left=positions[i],right=positions[i+1]
      gaps.push([left,right])
      const previous=rectangles.find(r=>r.left===left&&r.right===right&&r.top===y)
      if(previous)previous.top=Y
      else rectangles.push({left,right,bottom:y,top:Y})
    }
    sections.push({y:display(at),openings:gaps.map(a=>a.map(display))})
  }
  rectangles.sort((a,b)=>a.left-b.left)
  test(rectangles.length===2&&overlap(rectangles)>0&&rectangles[0].right<rectangles[1].left,'OPENING_GEOMETRY')
  for(const [x,X] of spans(xs)){
    const at=midpoint(x,X)
    const slot=rectangles.find(r=>between(at,r.left,r.right))
    test(same(cut(faces,1,at,z),slot?[0,slot.bottom,slot.top,height]:[0,height]),'OUTER_Y')
    for(const [y,Y] of spans(ys)){
      const mid=midpoint(y,Y)
      const through=slot&&between(mid,slot.bottom,slot.top)
      test(same(cut(faces,2,at,mid),through?[]:[0,thickness]),'THICKNESS')
    }
  }
  const analytic=(width*height-rectangles.reduce((s,r)=>s+area(r),0))*thickness
  test(Math.abs(analytic-volume)<=Math.max(1,analytic)*1e-9,'VOLUME')
  return {rectangles,width,height,thickness,sections,volume,euler,facets:faces.length}
}
function inspect(stl,spec){
  const g=normalize(spec),issues=[]
  let measured
  try{measured=reconstruct(stl)}
  catch(error){return {ok:false,unit:'mm',web:null,openings:[],issues:[{code:error.message}]}}
  const {rectangles:r,width,height,thickness,volume,euler,facets,sections}=measured
  const raw=r[1].left-r[0].right
  if(width!==fp(g.width)||height!==fp(g.height)||thickness!==fp(g.thickness))issues.push({code:'PANEL_SIZE'})
  for(let i=0;i<2;i++)for(const edge of ['left','right','bottom','top']){
    if(r[i][edge]!==fp(g.rects[i][edge]))issues.push({code:'EDGE_POSITION',ref:g.rects[i].ref,edge,
      actual:r[i][edge],expected:g.rects[i][edge]})
  }
  // At the exact limit a binary float may round either edge by a few ulps.
  // Permit only the quantization of these two specific, matching STL edges.
  const quantized=fp(g.rects[1].left)-fp(g.rects[0].right)
  if(g.web<g.minWeb||raw<g.minWeb&&raw!==quantized)issues.push({code:'WEB_THIN',actual:raw,required:g.minWeb})
  const marginToFrame=r.map(o=>({left:display(o.left),right:display(width-o.right),bottom:display(o.bottom),top:display(height-o.top)}))
  return {ok:!issues.length,unit:'mm',web:display(raw),webRaw:raw,minWeb:g.minWeb,
    openings:r.map(o=>[display(o.left),display(o.right)]),rectangles:r,marginToFrame,sections,
    width:display(width),height:display(height),thickness:display(thickness),volume:exact(volume),euler,facets,issues}
}
function build(spec){
  const g=normalize(spec)
  const stl=encode(g)
  const review=inspect(stl,spec)
  test(review.issues.every(issue=>issue.code==='WEB_THIN'),'MESH_EXPORT')
  return {stl,svg:paper(g),scad:scad(g)}
}
const api={build,inspect}
if(typeof module!=='undefined'&&module.exports)module.exports=api
else scope.PanelMesh=api
})(globalThis)
