'use strict'
// Fixed synthetic briefs, defined separately from the solver and choice prompt.
// The fixture supplies the PCB datum. Only the external panel constraints vary.
// Fields: key, note, scoring goal, centres, widths, grid, drift, edge error,
// minimum web, optional recutting and right-window permissions.
const tasks=[
 ['H51','激光刻字已校准到旧槽线，移位的工时按两个中心改动距离累计。总工时最低的合格方案优先。','shift',20.49,30.24,8.72,8.74,.03,.08,.06,.97],
 ['H63','两个插口之间要印一条白色分界线。通过检验后，希望可供印刷的净宽尽可能大，孔位可以重排。','web',20.46,30.24,8.74,8.74,.02,.12,.05,.82],
 ['H25','报价单按两个开口比以前多切掉的面积计费。两扇窗同高，高度保持不变。希望选最便宜的合格方案。','growth',20.64,30.36,8.72,8.8,.04,.09,.05,.83],
 ['H97','备料架上只有这片已加工的挡板，禁止补料，也不准减少检验余量。若有多种合格做法，选中间实料最多的一种。','stop',20.57,30.33,8.78,8.96,.02,.123,.045,.87,true],
 ['H11','试装件的中心线可重排，图纸只要求所有尺寸落在允差内。','single',20.56,30.23,8.84,8.76,.025,.157,.05,1.02],
 ['H14','两扇窗高度相同且不变，面板表面印有导光涂层。合格后尽量少损失涂层面积。','growth',20.47,30.205,8.72,8.77,.025,.12,.04,.92],
 ['H99','右边是定位基准，生产线无法重新设定它的中心。左边可以重设，合格前提下改动距离越短越好。','shift',20.52,30.38,8.76,8.92,.02,.12,.05,.73,false,{allowShift:false}],
 ['H36','两窗之间准备用来做一道遮光筋，左右边角的富余帮不上忙。只按两孔之间最窄的实料宽度择优。','web',20.53,30.35,8.96,8.78,.02,.087,.065,.42],
 ['H81','输出前必须满足质检的尺寸红线，不能先加工再申请特采。能做的话希望少增加开口总宽。','stop',20.63,30.42,8.82,8.72,.025,.21,.08,.91],
 ['H43','两个标尺的零点都要重新对准，我关心两条中心线合计挪动几毫米，越少越省工。','shift',20.64,30.41,8.77,8.99,.05,.102,.05,.31],
 ['H62','备用挡板已经开孔，无法换料。合格后再比较加工量，两个窗口增加的宽度之和能少一点就少一点。','growth',20.48,30.22,8.76,8.78,.02,.115,.05,.52,true],
 ['H58','这批材料切边散差偏大，板上两件还要共用同一个装配公差预算。需要全部达标，若可选则保留更厚的分隔条。','stop',20.47,30.29,8.76,8.91,.03,.136,.085,1.01],
]

module.exports=function holdout({load,fixture}){
 return tasks.map(([key,note,goal,L,R,A,B,step,drift,edgeError,minWeb,recut=false,extra={}])=>{
  const p=load(fixture)
  Object.assign(p,{step,drift,edgeError,minWeb,recut})
  Object.assign(p.slots[0],{center:L,width:A})
  Object.assign(p.slots[1],{center:R,width:B},extra)
  return {key,note,p,goal}
 })
}
