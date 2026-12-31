# 可复核的工程评审记录

下列数字来自固定样例、反例和回归程序。不同矩阵存在重叠，不能相加当作独立硬件数量。每次从干净目录运行 node --test。验收采用原始浮点值，先判定再格式化。视觉报告展示位数有限，请以结构化证据为准。

|质疑|发现及修订|复现|
|---|---|---|
|按输入顺序找最近孔可靠么|一根支柱先占了另一根唯一可用的孔。改为一一匹配，保留未匹配与多余项。另一个整数微米实现枚举可行解，对照 4,400 组孔和窗口输入。|node --test oracle.test.js geometry.test.js|
|网络中有编号就有实体吗|并非如此。按自绘封装归属读实体，删除 PAD、只剩 PAD_NET 时必须提示，未说明的额外焊盘也需核对。|node --test native/read.test.js native/challenge.test.js|
|电气通过能保证装配吗|两次原生重开 DRC 均为 0 条违规，偏移的窗口仍余量不足。原生格式仅有一条跨文档信息。|node native/reopen.js 及 node bench.js cases/move.json|
|模型是否看到充分信息|相同左右余量可能因板边位置而无法平移。增加板边自由行程，对照 1,532 组条件。当前几何矩阵无差异。|node --test trust.test.js|
|伪造权限或回放能否过关|拒绝重复和转义同名 JSON 键，验证输入、批数、动作、补丁和未决项。回放不证明签发者身份。|node --test strict.test.js trust.test.js|
|修改能否破坏板上其他内容|同版比较默认保护铜线、实体封装及孔。跨格式比较限定于声明字段，缺失信息单列。|node --test verify.test.js geometry.test.js|
|名义通过后仍会卡住吗|名义左余量 0.30 mm，单侧最坏误差 0.15 mm。再次扩宽后验算窗口、叠高和插柱配合。|node --test assist.test.js tolerance.test.js|
|平移到器件中心一定可行吗|初版遗漏了靠近板边的可行位置。改为在保留边界余量的区间内选择靠近器件中心的位置。144 组含 120 组可行，初版漏 26，修订后零漏解和误放行。|node --test edge.test.js|
|如何独立核对输出|回放模型结果、打印量规校尺、反读三角网格检查体积和闭合性。页面逻辑测试使用模拟 DOM，另做浏览器手动交互检查。|node --test studio.test.js render.test.js tooling.test.js|

## 刻意保留的失败

将 cases/unknown.json 的 height 保留为 null；即使窗口通过，仍应要求实测。将 cases/widen.json 的 allowWiden 设为 false 再使用原来的 cases/decision.json；旧指纹必须失效。若要求宽度 7.70 mm 且上限仅 7.74 mm，加入总宽正偏差 0.06 mm 后仍应阻断，不能给出通过副本。

## 复验环境

开发复验使用 Windows、Node.js 24.19.0、嘉立创 EDA 专业版 4.1.148。自带 .epcb2 为专用合成试片，具备可运行记录，不代表量产产品或全面格式支持。仪器、实物、光轴、装配行程、EMC 和高速电气特性均不在验收结论中。模型失败过程与适配差异另见 [模型记录](evidence/README.md)。
