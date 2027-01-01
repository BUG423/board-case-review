# 从 STL 反读双接口面板

这是一块独立前面板量规。它会复核交付的网格是否与选定的开窗尺寸相符，并检查两窗之间是否保留了指定的名义中肋。示例面板无固定孔、倒角和卡扣。实际装配仍需核对 PCB 基准、器件实测高度、插头外壳、加工误差和插拔行程。

## 先运行反例

在仓库根目录执行以下命令。Node.js 22 及以上可用，无需安装依赖。

~~~sh
node --test panel-mesh.test.js
~~~

参考例的两窗等宽 9.20 mm，中心距 10.16 mm。正确中肋为 0.96 mm。如果第一窗向右移 0.20 mm，面板体积基本不变，实际中肋却只剩 0.76 mm。复验会同时报 EDGE_POSITION 和 WEB_THIN。测试还用另一套 [STL 截线工具](slice.md) 核对错层开口和共同中肋，另有 240 组固定种子的尺寸变化。

## 创建独立测试件

在仓库根目录运行 node，粘贴以下 JavaScript。此示例是固定教学尺寸，未调用模型。请使用不存在的输出目录。要验证正式求解结果，将 spec 换为已审核的面板尺寸，并在导出前复算全部公差和锁定条件。

~~~js
const panel = require('./panel-mesh')
const fs = require('node:fs')
const spec = {
  width: 50.8, height: 18, thickness: 2, minWeb: 0.8,
  windows: [
    {ref:'J1', center:20.32, width:9.2, bottom:4, height:9},
    {ref:'J2', center:30.48, width:9.2, bottom:4, height:9}
  ]
}
const files = panel.build(spec)
const verdict = panel.inspect(files.stl, spec)
if (!verdict.ok) throw Error(JSON.stringify(verdict.issues))
fs.mkdirSync('out-panel')
for (const [ext, data] of Object.entries(files)) {
  fs.writeFileSync('out-panel/gauge.' + ext, data, {flag:'wx'})
}
console.log(panel.inspect(fs.readFileSync('out-panel/gauge.stl'), spec))
~~~

预期 ok 为 true，openings 为 [[15.72, 24.92], [25.88, 35.08]]，web 为 0.96，euler 为 −2。请保留批准的原始 spec，验收时重新读取随件 STL，避免将待查版本的尺寸误作目标。

|输出|使用方法|
|---|---|
|gauge.stl|二进制 STL，单位按毫米解释。加载后核对外宽 50.8 mm、厚 2 mm。|
|gauge.scad|在 OpenSCAD 编辑 panel、slots 和 min_web。每个窗口由左边界、底边界、宽度及高度定义。修改后需重新计算约束。|
|gauge.svg|正面 1:1 纸样。用 100% 实际大小打印，先测 100 mm 水平校尺和 20 mm 竖直校尺，再沿细线中心裁剪。|

正面从 +Z 看向原点。面板左下角为 (0,0)，X 向右，Y 向上，挤出从 Z=0 到 thickness。center 表示窗口中心的 X 坐标，bottom 表示下边缘的 Y 坐标。两个矩形窗必须完全位于面板内部，水平方向互不接触，垂直方向至少有一段共同高度。可使用不同宽度与高度。minWeb 只约束共享高度内的中肋，外侧边距另列在 marginToFrame。不会自动将 PCB 顶视坐标套用到面板。

## 如何复验

生成器将窗口所有边界作为公共切分线，只输出保留实体的外表面。读回器不调用生成器，也不依赖 STL 标题、说明文件或生成时缓存。

1. 从二进制文件读取顶点与三角面，检查长度、有限数值、正交面、法向、反向共享边、连通性、两个贯通孔的欧拉数以及有向体积。
2. 取文件内各相邻 Y 坐标的中点，在厚度的 37.5% 处沿 X 求交。按进出方向恢复开口，再合并连续截面得到两个矩形的实际边界。不同高度的窗口可以产生不同截线。
3. 逐个 X 带沿 Y 交叉检查。每个 XY 网格单元都沿 Z 验证有无贯通，再比较解析体积。最后才把反读尺寸与给定 spec 比较。
4. 两窗内侧 X 边界之差为实读中肋。webRaw 保留二进制浮点读数，web 显示到小数点后五位。判定以目标边界各自转换为 STL 单精度后的值逐一比对，同时检查未转换的名义肋厚。恰好达到下限时，只容许目标边界转换本身造成的舍入误差。

## 失败与边界

- 无效 spec、窗口相交、无共享高度或无法由 STL 单精度区分的网格层会抛错。合法形状的薄肋教学反例可以生成，但 inspect 返回 ok=false。正式使用须检查返回值。
- 结构损坏时 ok=false，web=null。完整但错版的文件保留实际尺寸与 issues。几何完全相同的两份 STL 无法用于核对器件身份或工程版本。
- 仅支持此处定义的双矩形正交挤出件，限 1024 个面、X/Y 每轴最多 6 个边界坐标、Z 两层。清晰的输入限制有助于发现换错文件。经其他 CAD 软件重新细分、旋转、缩放或另存为 ASCII 的文件可能被拒绝。
- 网格合格只证明本次标称几何检查通过。加工偏差可能同时侵蚀中肋两侧。应把最坏余量、最小外框厚度及强度验算放在独立工艺检查中，不能凭纸样决定生产。

浏览器可直接加载 panel-mesh.js，使用 globalThis.PanelMesh.build 和 inspect，返回的 stl 为 Uint8Array。Node.js 环境下通过 require 导入，stl 为 Buffer。两端使用相同计算，不主动联网或写文件。
