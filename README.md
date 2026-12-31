# 嘉立创EDA 自绘封装与板壳协同检查 Agent
#嘉立创EDA AI生态热身赛

目标为离线检查焊盘编号、安装孔与壳体支柱匹配、器件净高。公开案例只用合成数据。
## 运行与验收
安装 Node.js 22 或更高版本，无需第三方依赖。执行 node --test check.test.js。

|案例|预期|
|---|---|
|正常|无异常|
|孔偏移 1 mm|错位并发现多余孔|
|少 2 号焊盘|提示无焊盘 2|
|9 mm 器件放入 8 mm 空间|超高 1 mm|
|高度缺失|净高待测|

将专业版 V2 epro 副本解压至 input，执行 node check.js input "完整板名" config.json 。配置示例为
```json
{"mounts":["MH1"],"holes":[[5,5]],"height":{"MH1":7},"top":8,"bottom":4}
```
仅处理单页板，单位 mm，坐标为 PCB 原点向右向下。按位号指定支柱，合并同坐标，孔偏差阈值 0.2 mm。板内封装须人工确认。当前仅检查编号存在性及给定高度，不验证信号语义、焊盘尺寸和完整三维干涉。eprj3 导入后的文件可用 verify.js 比对。CLI 由操作者另行调用。

## 复核专业版转换结果
在 Codex 中加载 SKILL.md，指定单板副本、结构参数及只读检查范围。将 check.js 的标准输出保存为 baseline.json。桌面端离线导入后运行 node verify.js 目标.epcb2 baseline.json。单矩形板框、单页、位号唯一时，输出器件数与框尺寸。发现位号、位置、层、角度或焊盘网络不一致时退出报错。仅比较已导入文件，不自动转换。模型调用和实物测量需另行记录。

## 双项目测试
运行 node --test 验证封装、限高、窗口和孔轴。window.js 的 project 先扣除封装原点再旋转，适用于顶面。clearance 比较投影区间与窗口两边余量。delta.js 的 checkHoles 接受同单位的 [x,y,半径] 列表，默认容差 0.05，必须一一匹配。

针对第二个风扇转接板案例，运行 node delta.js 原版.epcb2 修订版.epcb2 。比较元件、焊盘网络、过孔、规则、轮廓、覆铜边界和非目标走线，允许 FAN_FG、NTC_ADC、ISP_RXD 重新走线。输出孔位以 mil 计，另需与安装基准比较。原生 DRC 无违规仍可能少孔，因此必须在落盘重开后独立检查。此工具不验证阻抗、电源载流和实物尺寸。公开测试均为合成数据。


## 一分钟复现

[演示视频](demo.mp4) · #嘉立创EDA AI生态热身赛

视频说明为合成 J1 的六次独立命令输出回放，逐项展示问题、修订建议与修订后基线。视频无声，未录制真实工程。将本仓库目录作为 Codex Skill 加载，或在 Codex 中明确要求按 SKILL.md 执行。示例请求为“按 SKILL.md 检查以下合成案例，列出失败依据、修改量和复测结果，不改工程”。在仓库根目录分别运行下表命令。

|命令|验收依据|退出码|
|---|---|---|
|node review.js pad|缺 2 号焊盘|2|
|node review.js mount|支柱错位，多余孔 1|2|
|node review.js height|超高 1 mm|2|
|node review.js slot|仅余 0.10 mm，要求 0.30 mm|2|
|node review.js unknown|净高待测|2|
|node review.js fixed|修订基线四项通过|0|

自定义数据可用 node -p "JSON.stringify(require('./review').base)" 取得 JSON 模板，按 UTF-8 保存后执行 node review.js example.json。edges 是开窗轴向器件边缘坐标，center 是窗口中心，width 是宽度，margin 是单侧最小余量。输入须为同一坐标系，单位 mm。该入口按单个器件检查，孔位使用顺序匹配，密集重叠容差区需人工复核。fixed 是预制对照组，程序不会自动改板。

## 模型使用记录

本轮由 OpenAI Codex（GPT-6）根据板壳复核目标编写命令入口、构造独立故障和复测用例，执行 node --test 得到 18 项通过，并逐条执行上述命令制作回放。模型负责选择工具、解释结果及提出修订，几何和退出码由本地 Node.js 确定，无需模型密钥即可复跑。验收时应将实测数据与模型建议分列，禁止将输入缺失或未覆盖项报告为通过。
