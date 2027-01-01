'use strict'
// This optional carrier uses only the publicly documented Twin fixture.
const assert=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path')
const {isDeepStrictEqual}=require('node:util')
const {read}=require('./native/read')
const {load,hash}=require('./bench')
const {solve}=require('./panel-core')
const mesh=require('./panel-mesh')
const mm=n=>Number(n.toFixed(8))
const near=(a,b)=>Number.isFinite(a)&&Math.abs(a-b)<1e-7
const fixture=path.join(__dirname,'cases/twin.json')
const twin=path.join(__dirname,'native/Twin/pcb/Twin.epcb2')

function locate(board){
  assert(board&&Array.isArray(board.warnings)&&!board.warnings.length,'原生工程有未决读取警告')
  assert(board.rect?.length===4&&board.rect.every(Number.isFinite),'需要矩形板框')
  const [x0,y0,w,d]=board.rect
  assert(near(w,50.8)&&near(d,30.48)&&board.parts.length===4,'仅支持 Twin 标准板')
  assert(board.holes.length===4&&board.footprintHoles.length===0,'需要原板四个标准圆孔')
  const project=(x,y)=>[mm(x-x0),mm(d-(y-y0))]
  const points={}
  for(const [ref,x,y,pads] of [['J1',20.32,5.08,2],['J2',30.48,5.08,3],['R1',25.4,21.336,2],['R2',25.4,12.954,2]]){
    const part=board.parts.find(p=>p.ref===ref)
    assert(part&&part.layer===1&&part.angle===0&&part.pads.length===pads,'位号、焊盘数量或放置姿态不符 '+ref)
    const at=project(part.x,part.y)
    assert(near(at[0],x)&&near(at[1],y),'超出已知装配位置 '+ref)
    points[ref]=at
  }
  const holes=board.holes.map(([x,y,r])=>[...project(x,y),r]).sort((a,b)=>a[1]-b[1]||a[0]-b[0])
  for(const [i,[x,y,r]] of holes.entries()){
    assert(near(x,i%2?46.99:3.81)&&near(y,i>1?26.67:3.81)&&near(r,1.524),'孔径、孔轴或数量不符合 Twin')
  }
  return {width:w,depth:d,holes,points}
}

// The socket envelopes and error allowances are declared assumptions, NOT 
// extracted from the copper or silkscreen. Dimensions are in millimetres.
const stack={
  floor:2,stand:2.9,board:1.6,pinRadius:1.25,pinHeight:1.42,postRadius:2.45,
  sidePlay:.5,frontSetback:.5,bodyWidth:8,bodyHeight:8,nose:3.2,rearReach:3,
  resistorHeight:2,solder:1.5,roof:18.3,lid:2,stop:4.8,
  errors:{postZ:.04,boardZ:.08,slotZ:.05,seatZ:.05,bodyGrowth:.15,lidZ:.08,
    holeShrink:.03,pinGrowth:.025,holeXY:.04,pinXY:.03,solderGrowth:.2},
  minGapZ:.10
}
function resolve(problem,drift){
  const p={...problem,drift},trial=solve(p)
  const [a,b]=p.slots
  const clearance=(a.body+b.body)/2+a.margin+b.margin+2*drift+4*p.edgeError
  return {drift,status:trial.status,counts:trial.counts,issues:trial.issues,
    continuousWebUpperBound:mm(b.x-a.x-clearance)}
}
function check(board,spec,p){
  const a=stack,e=a.errors
  const sample=locate(board)
  const {holes,points}=sample
  assert([spec.width,spec.height,spec.thickness].every((v,i)=>near(v,[50.8,18,2][i])),'面板须为 50.8 × 18 × 2 mm')
  const proof=mesh.inspect(mesh.build(spec).stl,spec)
  const w=spec.windows.slice().sort((x,y)=>x.center-y.center)
  assert(p.width===spec.width&&p.minWeb===spec.minWeb&&p.slots.length===2,'板壳参数不一致')
  for(const [i,id] of ['J1','J2'].entries()){
    const s=p.slots[i]
    assert(w[i].ref===id&&s.ref===id&&s.body===a.bodyWidth&&s.x===points[id][0],'外部包络或位号不匹配')
  }
  const revised={...p,slots:p.slots.map((s,i)=>({...s,center:w[i].center,width:w[i].width}))}
  const asCut=solve(revised).before
  const aligned=resolve(p,p.drift)
  const pcbTop=mm(a.stand+a.board),bodyTop=mm(pcbTop+a.bodyHeight)
  const zAllowance=e.postZ+e.boardZ+e.slotZ+e.seatZ
  const gaps=w.map(s=>{
    const lower=mm(pcbTop-s.bottom-zAllowance)
    const upper=mm(s.bottom+s.height-bodyTop-zAllowance-e.bodyGrowth)
    return {ref:s.ref,lower,upper,acceptable:Math.min(lower,upper)>=a.minGapZ}
  })
  const clearance={
    overSocket:mm(a.roof-e.lidZ-bodyTop-e.postZ-e.boardZ-e.bodyGrowth),
    overResistor:mm(a.roof-e.lidZ-pcbTop-e.postZ-e.boardZ-a.resistorHeight-e.bodyGrowth),
    overPanel:mm(a.roof-e.lidZ-spec.height-e.seatZ),
    overSupport:mm(a.stop-e.lidZ-pcbTop-e.postZ-e.boardZ),
    underSolder:mm(a.stand-e.postZ-a.solder-e.solderGrowth),
    heightRequired:a.minGapZ
  }
  const pinPlay=mm(Math.min(...holes.map(h=>h[2]))-a.pinRadius)
  const residual=mm(pinPlay-e.holeShrink-e.pinGrowth-e.holeXY-e.pinXY)
  const issues=proof.issues.slice()
  if(!asCut.safe)issues.push({code:'SLOT_X_OR_WEB'})
  if(gaps.some(z=>!z.acceptable))issues.push({code:'SLOT_Z'})
  if(Object.values(clearance).some(n=>n<a.minGapZ))issues.push({code:'HEADROOM'})
  if(residual<=0)issues.push({code:'PIN_INTERFERENCE'})
  // Common translation of the PCB by the nominal radial play is compatible
  // with all four ideal holes. This single witness needs no rotational model.
  const fixedPanel=resolve(p,pinPlay)
  const opposite=resolve(p,mm(pinPlay+a.sidePlay))
  // Rigid in-plane rotation of the PCB alone: two opposite pin centres at
  // distance D move by <=g each. Thus 2D*sin(|theta|/2) <= 2g. The front
  // edge of the plug lies outside the support rectangle, so add the lever.
  const diagonal=Math.hypot(holes[3][0]-holes[0][0],holes[3][1]-holes[0][1])
  const lever=holes[0][1]+a.nose
  const rotation={diagonal:mm(diagonal),lever:mm(lever),
    pcbAngleUpperDeg:Math.ceil(2*Math.asin(pinPlay/diagonal)*180/Math.PI*1e6)/1e6,
    pcbNoseDisplacementUpper:Math.ceil((pinPlay+2*lever*pinPlay/diagonal)*1e6)/1e6,
    domain:'仅刚性平面内的板与标称圆孔柱，未计面板倾转、零件变形及工艺误差。'}
  const freeFit={status:'REVIEW',fixedPanel,opposite,rotation,
    selectedFixed:solve({...revised,drift:pinPlay}).before,
    selectedOpposite:solve({...revised,drift:opposite.drift}).before,
    note:'两种共同平移是独立导向件允许的极限姿态，窗口可能先行干涉。未证明完整装配最坏上界。'}
  return {ok:issues.length===0,scope:'仅评价夹具已对中且保持的几何条件，松放装配另见 freeFit',unit:'mm',
    board:sample,assumptions:structuredClone(a),aligned:{...aligned,selected:asCut},
    z:{pcbTop,bodyTop,gaps,clearance},mount:{pinPlay,residual},freeFit,issues}
}

function model(spec,checks){
  const {holes,points,width,depth}=checks.board,a=checks.assumptions
  const sockets=[points.J1,points.J2],other=[points.R1,points.R2]
  const slots=spec.windows.map(s=>[mm(s.center-s.width/2),s.bottom,s.width,s.height])
  return `// Twin fixture, millimetres. +Y towards rear, +Z up. Front at Y<0.
// This is a fit study, not a production enclosure. The loose fit is unverified.
// "assembly", "exploded", "base", "lid", "panel", "pcb", "interfaces".
view_mode="assembly";
$fn=72;
W=${width}; D=${depth}; T=${a.board};
wall=2; play=${a.sidePlay}; floor_t=${a.floor}; post=${a.stand}; seat=post+T;
pin_r=${a.pinRadius}; pin_h=${a.pinHeight}; post_r=${a.postRadius};
roof=${a.roof}; cover=${a.lid}; stop=${a.stop};
face_h=${spec.height}; face_t=${spec.thickness}; front=-${a.frontSetback};
slots=${JSON.stringify(slots)};
holes=${JSON.stringify(holes)};
sockets=${JSON.stringify(sockets)};
others=${JSON.stringify(other)};
body_w=${a.bodyWidth}; body_h=${a.bodyHeight}; nose=${a.nose}; reach=${a.rearReach};
left=-play-wall; rear=D+play+wall; breadth=W-2*left;
front_edge=front-face_t-1.6;
eps=.01;
module base() {
  union(){
    translate([left,front_edge,-floor_t]) cube([breadth,rear-front_edge,floor_t]);
    for(x=[left,W+play]) translate([x,front_edge,-eps]) cube([wall,rear-front_edge,roof+eps]);
    translate([left,D+play,-eps]) cube([breadth,wall,roof+eps]);
    for(h=holes) translate([h[0],h[1],0]) {
      translate([0,0,-eps]) cylinder(r=post_r,h=post+eps);
      translate([0,0,post-eps]) cylinder(r=pin_r,h=pin_h+eps);
    }
    // The front plate slides down together with the PCB and both plugs.
    for(x=[1.0,W-5.0]) {
      translate([x,front_edge,-eps]) cube([4,1.4,2.35+eps]);
      translate([x,front+.2,-eps]) cube([4,1.4,2.35+eps]);
    }
  }
}
module lid() {
  union(){
    translate([left,front_edge,roof]) cube([breadth,rear-front_edge,cover]);
    for(h=holes) translate([h[0],h[1],stop]) difference(){
      cylinder(r=post_r,h=roof-stop+eps);
      translate([0,0,-eps]) cylinder(r=1.78,h=roof-stop+3*eps);
    }
    for(x=[1.0,W-5.0]) {
      translate([x,front_edge,roof-2]) cube([4,1.4,2+eps]);
      translate([x,front+.2,roof-2]) cube([4,1.4,2+eps]);
    }
    for(x=[-.25,W-1.25]) translate([x,D/2-2,roof-2]) cube([1.5,4,2+eps]);
    for(x=[10,W-14]) translate([x,D-1.25,roof-2]) cube([4,1.5,2+eps]);
  }
}
module pcb(){
  // Keep the top face at the exact socket datum in the CSG kernel.
  difference(){
    cube([W,D,seat]);
    translate([-eps,-eps,-1]) cube([W+2*eps,D+2*eps,post+1]);
    for(h=holes) translate([h[0],h[1],-eps]) cylinder(r=h[2],h=seat+2*eps);
  }
}
module panel(){
  translate([0,front,0]) rotate([90,0,0]) linear_extrude(height=face_t)
  difference(){
    square([W,face_h]);
    for(s=slots) translate([s[0],s[1]]) square([s[2],s[3]]);
  }
}
module interfaces(){
  for(p=sockets) translate([p[0]-body_w/2,-nose,seat]) cube([body_w,p[1]+reach+nose,body_h]);
  for(p=others) translate([p[0]-1.1,p[1]-3.2,seat]) cube([2.2,6.4,${a.resistorHeight}]);
}
module assembly(lift){
  color("#203c53") base();
  translate([0,0,lift]) {
    color("#17836b") pcb();
    color("#e0a754") interfaces();
    color("#5bcfdd",.76) translate([0,-lift,0]) panel();
  }
  color("#97b7c9",.37) translate([0,0,2*lift]) lid();
}
if (view_mode=="assembly") assembly(0);
else if (view_mode=="exploded") assembly(21);
else if (view_mode=="base") base();
else if (view_mode=="lid") translate([0,0,-stop]) lid();
else if (view_mode=="panel") panel();
else if (view_mode=="pcb") pcb();
else if (view_mode=="interfaces") interfaces();
else assert(false,"Unknown view");
`
}
function carrier(board,spec,problem=load(fixture)){
  const checks=check(board,spec,problem)
  return {scad:model(spec,checks),checks}
}
function exportsCheck(dir,checks,spec){
  const {inspect}=require('./slice')
  const line=(id,axis,at,range,open=[])=>({id,axis,at,range,open,tol:.00001,minWeb:.001,envelope:true})
  const {holes,points}=checks.board
  const pins=holes.map(([x,y],i)=>line('pin'+i,'z',[x,y],[-2,4.32]))
  const collars=holes.map(([x,y],i)=>line('stop'+i,'z',[x+2.1,y],[0,15.5]))
  const pcb=[holes.slice(0,2),holes.slice(2)].map((row,i)=>
    line('holes'+i,'x',[row[0][1],3.6],[0,50.8],row.map(([x,,r])=>[mm(x-r),mm(x+r)])))
  const windows=spec.windows.slice().sort((a,b)=>a.center-b.center)
  const panel=[line('both','x',[-1.5,7.6],[0,50.8],windows.map(s=>[mm(s.center-s.width/2),mm(s.center+s.width/2)]))]
  for(const s of windows){
    panel.push(line(s.ref,'z',[s.center,-1.5],[0,18],[[s.bottom,mm(s.bottom+s.height)]]))
  }
  const [a,b]=[points.J1[0],points.J2[0]]
  const layers=lift=>[a,b].map((x,i)=>line('stack'+i,'z',[x,4.88],[-2,20.3+2*lift],
    [[0,2.9+lift],[12.5+lift,18.3+2*lift]]))
  const plans={
    base:[...pins,line('floor','z',[21,11],[-2,0])],
    lid:[...collars,line('inside','z',[21,11],[13.5,15.5])],
    pcb,panel,interfaces:[line('both','x',[-1.5,7.6],[a-4,b+4],[[a+4,b-4]])],
    assembly:layers(0),exploded:layers(21)
  }
  const views={}
  for(const [view,lines] of Object.entries(plans)){
    const file=path.join(dir,view+'.stl')
    assert(fs.statSync(file).size<=16*1024*1024,'STL 超出 16 MiB')
    views[view]=inspect(fs.readFileSync(file),{unit:'mm',lines})
  }
  const sum=['base','lid','pcb','panel','interfaces'].reduce((s,v)=>s+views[v].signedVolume,0)
  const delta=['assembly','exploded'].map(v=>mm(views[v].signedVolume-sum))
  const ok=Object.values(views).every(v=>v.status==='PASS')&&delta.every(n=>Math.abs(n)<.01)
  return {ok,scope:'仅验导出件截线与体积，不证明松放装配',delta,views}
}

// The browser never writes a signed decision. Reconstruct only the controls
// exposed by the page, match an actual joint plan and re-read its new mesh.
function fromBrowser(data,file){
  const panel=require('./panel')
  assert.deepEqual(Object.keys(data).sort(),['measurement','p','pcb','result','source','view'],'网页报告字段不完整或存在额外字段')
  const {minWeb,drift,step,recut,slots}=data.p
  assert(minWeb>=.5&&minWeb<=1.4&&near(minWeb*100,Math.round(minWeb*100)),'中肋超出网页范围')
  assert(drift>=0&&drift<=.30&&[.01,.02].includes(step)&&typeof recut==='boolean','网页步距或漂移无效')
  const p=load(fixture)
  Object.assign(p,{minWeb,drift,step,recut})
  if(slots?.[0]?.allowShift===false)for(const s of p.slots)s.allowShift=false
  assert.deepEqual(data.p,p,'网页固定参数已变')
  const req=panel.prepare(file,p,'重新核对网页导出')
  assert.equal(data.pcb,req.pcb,'网页报告与板版本不一致')
  assert.deepEqual(data.source,req.source,'网页位号或孔轴与原生板不一致')
  assert.deepEqual(data.result,req.result,'网页求解结果与当前复算不符')
  const index=req.result.plans.findIndex(candidate=>isDeepStrictEqual(candidate,data.view))
  assert(req.result.status==='PASS'&&index>=0&&data.view.safe,'需要已选且通过的联合方案')
  const actual=panel.apply(req,{id:req.id,choice:'P'+(index+1)})
  assert(actual.measurement.ok&&data.measurement?.ok,'网页必须具备通过的 STL 复测记录')
  assert.deepEqual(data.measurement,actual.measurement,'网页网格复核记录与新生成的 STL 不符')
  return {spec:actual.spec,problem:p}
}
function main(){
  const args=process.argv.slice(2),verify=args[0]==="--verify"
  const [name,dir,file=twin,...rest]=verify?args.slice(1):args
  assert(name&&dir&&!rest.length&&verify===fs.existsSync(dir),'node twin-carrier.js [--verify] review.json 输出目录 [板.epcb2]')
  const digest=p=>hash(fs.readFileSync(p))
  const pcb=digest(file),request=digest(name)
  const data=load(name)
  let spec=data,problem=load(fixture),mode='SPEC'
  if(Object.hasOwn(data,'req')){
    const panel=require('./panel')
    const req=panel.prepare(file,data.req.p,data.req.note)
    assert.deepEqual(data.req,req,'请求与当前板不一致')
    const actual=panel.apply(req,{id:req.id,choice:data.result.choice})
    assert(actual.spec&&actual.revised,'暂停的请求不能生成试装件')
    const {assets,...result}=actual
    assert.deepEqual(data.result,result,'面板结果与复算不一致')
    spec=result.spec
    problem=req.p
    mode='REVIEW'
  }else if(Object.hasOwn(data,'windows')){
    assert.deepEqual(Object.keys(data).sort(),['height','minWeb','thickness','width','windows'],'不接受混合输入')
  }else{
    const browser=fromBrowser(data,file)
    spec=browser.spec
    problem=browser.problem
    mode='BROWSER'
  }
  const {scad,checks}=carrier(read(file),spec,problem)
  assert.equal(digest(file),pcb)
  assert.equal(digest(name),request)
  if(verify){
    assert(checks.ok,'夹具条件未通过，不能验收导出件')
    assert.equal(fs.readFileSync(path.join(dir,'carrier.scad'),'utf8').replace(/\r\n/g,'\n'),scad.replace(/\r\n/g,'\n'),'草模与输入不符')
    const verified=exportsCheck(dir,checks,spec)
    console.log(JSON.stringify(verified,null,2))
    if(!verified.ok)process.exitCode=2
    return
  }
  fs.mkdirSync(dir)
  const save=(f,text)=>fs.writeFileSync(path.join(dir,f),text,{flag:'wx'})
  if(checks.ok)save('carrier.scad',scad)
  save('checks.json',JSON.stringify({mode,pcb,request,...checks},null,2)+'\n')
  console.log('夹具对中',checks.ok?'条件通过':'复核','松放',checks.freeFit.status,'仅孔柱行程',checks.freeFit.fixedPanel.drift)
  if(!checks.ok)process.exitCode=2
}
module.exports={carrier}
if(require.main===module)try{main()}catch(e){console.error(e.message);process.exitCode=1}
