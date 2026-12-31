# 机械公差、封装与改版对比

## 在一块板上复测

在仓库根目录运行以下命令。第一个应报告改前改后均有 1 个器件，2 个板内圆孔；第二个命令覆盖两组易混淆的故障，所有测试应通过。

```sh
node delta.js native/Coupon/pcb/Coupon.epcb2 native/Coupon/pcb/Coupon.epcb2
node --test geometry.test.js window.test.js delta.test.js
```

1. 两个孔均落入第一个支柱的容差范围，但第二个支柱只能使用其中一个孔。按文件顺序分配会误报。这里用增广路径寻找一一对应的方案。
2. 改版只改了封装钻孔、介质厚度、孔记录或网络中的一个字段，外观很难发现。默认保护记录发生变化即报错，输出首个差异的文档、类型和记录 ID。

## 单个器件的证据

在 Node.js 中调用以下示例。输出应包含 J1 的 HEIGHT_HIGH 和 WINDOW_CLEARANCE。高度为 9 mm，限高 8 mm。窗口左侧仅有 0.1 mm，右侧有 0.9 mm，要求两侧至少各留 0.3 mm。

```js
const {evaluate} = require('./geometry')
const findings = evaluate({
  ref:'J1', pins:['1','2'], pads:['1','2','2'],
  posts:[[5,5,1.6]], holes:[[5.2,5,1.6]], tol:0.2, radiusTol:0.05,
  height:9, limit:8, edges:[4,6], center:5.4, width:3, margin:0.3
})
console.log(findings)
```

输入使用同一坐标基准，长度单位 mm。每个结果均含 code、ref、level、actual、expected 和 message。fail 表示已发现超差或缺失，unknown 表示证据不全或格式无效。空结果只表示下表已提供的检查项未发现异常。

|检查|判据|限制|
|---|---|---|
|位号和封装|每个非空引脚编号都要在焊盘编号中出现，按字符串精确匹配|允许散热焊盘共用编号和多余的机械焊盘。不能据此判断信号定义、焊盘尺寸和可焊性|
|安装轴|posts 为目标，holes 为实际。欧氏距离不大于 tol，默认 0.2。每孔只可匹配一次|两者均为 [x,y] 时只查位置。均为 [x,y,r] 时再查半径差，radiusTol 默认为 0.05。r 是预期或实际孔半径，不能填写直径或螺柱外半径|
|高度|器件焊后最大高度 height 不得超过可用净高 limit|同轴另一面和局部凸台需分别测量|
|开窗|以 edges 的最小、最大值为器件投影，分别计算相对窗口两侧的余量|只判一维投影。行程、光轴、线束、壳壁厚度和完整三维干涉需另验|

净高和孔位公差不允许负数，尺寸不隐式转换字符串。孔列表同时为空、坐标重复、半径未知而另一组含半径、窗口没有两个不同的边缘时，必须复核。临界比较只补偿浮点舍入。支柱错位的 nearest 是距离最近的候选孔，可能已经分配给另一支柱，不能直接据此移动。

## 旧版 EPRO 基线

```sh
node check.js input "完整板名" config.json > baseline.json
node verify.js converted.epcb2 baseline.json
```

input 是已解压的工程副本。配置见 README。仅支持单页 1.esch、顶底面器件和唯一位号。通过 DOCTYPE 分割板内封装，以 HEAD.uuid 绑定封装文件块，禁止混用其他封装的同号焊盘。板框仅记录可识别的单个矩形 POLY。输出 alignment 和每个器件的 issues 需要逐项处理；命令执行成功仅表示基线生成成功。

旧版基线使用 PCB 文档原点，右、下为正，按 0.001 mm 报告，正反面同坐标安装位号合并为一条轴。同面重合拒绝。此入口仅以器件放置点为轴心，配置 holes 使用 [x,y]，不校验偏心孔和半径。verify.js 比较位号、坐标、层、角度、焊盘网络以及已提供的矩形板框，不能单独作为封装实体核验。

## 同版 EPCB2 改版保护

```sh
node delta.js original.epcb2 revision.epcb2
node delta.js original.epcb2 revision.epcb2 --allow-line NET_A --allow-line NET_B
```

默认保护单个 PCB 文档与内嵌 FOOTPRINT 的记录，包括走线、钻孔、叠层、规则、覆铜、封装和焊盘网络。要求稳定的记录 ID 与封装 UUID。对同一编号分配不同网络、重复 ID、缺失位号等情况直接拒绝。文档头、ticket、ACTIVE_LAYER、PREFERENCE、ELE_PLACEHOLDER 及原理图等其他文档不在对比范围。输出 holes 是 PCB 第 12 层 FILL 中的 CIRCLE 候选，保持文件原坐标、半径和 mil 单位，不是 mm，也不包含封装内焊盘钻孔。checkHoles(actual,expected,tolerance) 采用传入的同一单位，中心和半径默认容差均为 0.05。

只有明确列出的网络才可更改未锁定 LINE 的中间折点及分段。依照同层、同宽及其他属性分组，折叠度为 2 的节点后对比每段路径的端点和分叉。闭环、重复边及复杂属性须人工复核。此方法无法识别从中间折点接入的焊盘、过孔、跨层连接或意外短路。改线后仍要核对飞线和原生 DRC。重生成记录 ID 或重算覆铜可能产生额外差异，应人工检查，不能自动放行。
