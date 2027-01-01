# 嘉立创EDA 自绘封装与板壳协同检查 Agent

#嘉立创EDA AI生态热身赛

[▶ 看 2 分 08 秒演示](https://bug423.github.io/board-case-review/) · [直接试双窗](https://bug423.github.io/board-case-review/twin.html) · [拆看 3D 装配](https://bug423.github.io/board-case-review/explosion.html) · [初次提交版本](https://github.com/BUG423/board-case-review/tree/80707045e04389d092f72733fc2b4284c2ec4bfe)

## 1 月 2 日补充 · 两个窗口各自合格，合起来却不合格

两个相邻接口分别扩孔，单侧余量都过线，中间却只剩 **0.34 mm**。让 Agent 保留刻线，可得到 **0.82 mm**。换成优先加厚中间的材料，可得到 **1.14 mm**。如果已经开过孔且只能去料，最多只剩 **0.74 mm**，低于 0.80 mm 的要求。工具在这一步停止导出。

<a href="https://bug423.github.io/board-case-review/explosion.html"><img src="evidence/Twin-P1/explode.png" width="440" alt="P1 底座、前面板、教学板、接口和上盖分解图"></a>

**用 Node.js 22 或更新版本运行 `node twin-accept.js`**。无需密钥，重新读板、复算选择并反查 7 份已渲染的 STL。要看模型在哪些地方会误解需求，请看[另拟十二题与固定策略对照](twin.md)、[本机两款小模型的首次结果](twin-local.md)和[意见不一致时怎么办](twin-consensus.md)。夹具对中是前提，松放和实物试装仍待验证。

[补充目标验收表与命令](twin.md#目标与验收) · [Twin 原生板和 CLI 复核](twin-board.md) · [试装件与截线](twin-carrier.md) · [故障注入](panel-challenge.md)

如需在拿到 P1 样件后逐次记录左右侧隙、中肋和测量不确定度，用 `node twin-measure.js blank ../sample.json` 生成[空白测量表](twin-measure.md)。本次没有实物数据。模拟读数始终单独标记。

## 首版案例 · 单接口偏心

**窗口比器件宽 1 mm，为什么装配余量仍然不够？**

硬件工程师拿到 PCB，结构工程师给出壳体约束。这个 Agent 从专业版工程中读取真实焊盘和安装孔，找出不匹配的地方，再按允许修改的尺寸选择工具。每次修改只写新的约束副本，重新读取原板，用最坏公差再次验收。

[▶ 观看演示和体验工具](https://bug423.github.io/board-case-review/) · [下载离线实验页](https://raw.githubusercontent.com/BUG423/board-case-review/main/workshop.html) · [下载 MP4 · 2:08](https://raw.githubusercontent.com/BUG423/board-case-review/main/walkthrough.mp4) · [分章与字幕](VIDEO.md) · [多厂商实测](evidence/README.md) · [嘉立创原生样板](native/Coupon) · [评审记录](REVIEW.md)

![三次开窗与单侧余量](overview.svg)

样板是原创教学试片 Coupon。原生 PCB 只有自绘 J1、两个探针焊盘、两个圆孔和矩形板框。6 mm 器件包络来自外部约束，不取丝印宽度。程序不写 PCB、不会替你投板，也不保证实物适配。

## 一条命令复验

在仓库根目录运行 **`node acceptance.js`**（Node.js 22 或更新版本）。无需联网、登录或安装模型。程序在临时目录执行 18 次命令，重新读板，检查越权拒绝、公差修订、STL 截线和模型记录。七组核对均应符合预期，退出 0。任何差异中止并返回 1。该命令不调用嘉立创或模型，现场实跑见下文。

## 同一块板，换一个目标会怎样？

保留面板刻线，模型扩大窗口到 **7.70 mm**。换成沿用工装的偏好，模型平移窗口并保持 **7.00 mm** 原宽。这两次的几何、权限和候选都相同。限宽、禁移和双锁再各测一次。五项均由 OpenAI 实跑，最后一项仍待解决。[查看输入、对照和复现方法](preference.md)

无需密钥即可复算两组证据。在仓库根目录用 Node.js 22 或更新版本运行。第一条核验共同八题的[原始记录清单](manifest.md)，第二条复算单独的偏好任务。两者都不调用模型。

~~~sh
node manifest.js check
node preference.js replay evidence/preferences.json
~~~

## 先玩一分钟

下载仓库 ZIP 并解压，双击 workshop.html 即可离线体验。先选“仅可扩宽”，点击“保持中心，扩大开窗”。窗口由 7.00 变为 7.40 mm，左侧刚好达到 0.30 mm。往下用命令复算加工误差，看看为什么还得再加 0.30 mm。也可以切到“移动窗口”，平移后左右余量均为 0.50 mm。试试锁定宽度和中心，或勾选高度未测。可回退、导出报告和证据。页面只演示**名义尺寸**，不调用模型。要检查加工偏差，继续下面的命令。

## 用自己的工程试一下

双击 [open-board.html](open-board.html)，拖入专业版工程副本中的单个 .epcb2。页面在本地解析，选择位号后可查看几何、警告和待填约束。先用 native/Coupon/pcb/Coupon.epcb2 与 cases/widen.json 试一遍，预期左右余量 0.10 / 0.90 mm。实测高度填零会标为未知。页面不代填实物尺寸，也不上传文件。[输入规格、浏览器要求和限制](intake.md)

有同版原理图时，用 `node symbols.js 单页.esch2 板.epcb2` 从页面实例追溯器件引脚，与封装实体焊盘逐号比对。可先执行 `node --test symbols.test.js` 复现 15 种合成情形，包括网络表仍有脚号、实体盘已丢失。仅支持单页，不能据此自动补焊盘。[身份、引脚来源和边界](symbols.md)

单独核对自绘钢网可运行 `node paste.js 板.epcb2`。仅检查独立绘制的锡膏层与同面实体焊盘。孤立开口、偏心重叠、形状不支持分别记录。需要继续查看 Gerber 和器件图纸，工具不自动补盘。[钢网检查边界](paste.md)

## 从原生工程复现两轮修订

安装 Node.js 22 或更新版本，在仓库根目录打开终端。纯几何计算和记录复查无需安装依赖。输出路径必须尚不存在。首次运行推荐下面四条命令。

~~~sh
node --test
node assist.js cases/widen.json cases/tolerance.json
node assist.js cases/widen.json cases/tolerance.json cases/decision.json out-fit
node tolerance.js out-fit/revised.json cases/tolerance.json
~~~

1. 测试全部通过。第二条生成宿主可以读取的请求，包括输入指纹、可选工具及其预计结果。
2. 第三条使用公开的示例决策 WIDEN，不会请求模型。保持窗中心 15.64 mm，先试 7.40 mm，扣去单侧预算 0.15 mm 后仅余 0.15 mm，仍不满足 0.30 mm。再扩到 7.70 mm，最坏左余量为 0.30 mm。trace.json 记录过程，只有发现有效改动才写 revised.json。
3. 最后一条重新读板验证。样例中竖向间隙 0.70 mm，最坏径向间隙 0.084 mm。等于要求表示刚好达标，未计额外储备。若输入改变，原决策必须失效。
4. 在桌面端安装并启动嘉立创 EDA 专业版，确认命令行可用后运行 node native/reopen.js。也可传入可执行文件完整路径。该可选步骤在独立副本用 CLI 开两次原生样板，读取实体并运行 DRC。[验证记录与版本](native/README.md)包含 1 条格式引用提示。

## 让模型实际参与

宿主可以加载 [SKILL.md](SKILL.md)。请它“在锁定窗口中心的条件下复核 cases/widen.json 和 cases/tolerance.json，从原板重算。复验不通过就保留问题，不改板”。宿主读取 --plan 返回的证据，选择 action，将它与 id 写入新的决策文件。程序重新检查文件、预算、动作权限和改后结果。未知高度、引脚错位等不会靠修改阈值消除。

另有独立运行器。已登录的 Codex CLI 可用第一条进行真实调用；本地 GGUF 可用第二条直接检查并修订；第三条仅复核留档。模型安装、版本、权重来源、完整命令、运行记录和早期失败见[实测说明](evidence/README.md)。

~~~sh
node pilot.js codex my-openai.json
node assist.js cases/widen.json cases/tolerance.json --local=qwen2.5-1.5b-instruct-q4_k_m.gguf fit-local
node pilot.js replay check-openai.json evidence/openai.json
~~~

模型选择工具，不负责确定毫米数。已有 8 个模型开发方在同一套 8 个公开开发案例上各命中 8 个工具动作。批量数值提示与逐条短句适配器不同，结果不代表模型能力排名，也不代表处理了 8 个故障。仅两个案例实际产生名义修订，一个对照无需改动，五个需人工核对。支持本地推理；私有板切勿放进公开仓库。

## 目标验收表

双接口的独立验收表见 [Twin](twin.md#目标与验收)。以下是原有单接口的验收清单。

每条可独立执行。bench 退出 0 表示本次名义检查通过，2 表示尚有未解决项，1 表示输入或动作被拒。assist 使用公差预算，可能拒绝 bench 通过的结果。

|目标|命令|预期|
|---|---|---|
|原生板来源|node native/read.js native/Coupon/pcb/Coupon.epcb2|J1 有 1、2 号实体焊盘、2 个安装孔|
|锁宽平移|node bench.js cases/move.json SHIFT out-move|中心 15.24，宽 7.00，退出 0，生成 report.html|
|锁中心扩宽|node bench.js cases/widen.json WIDEN|宽 7.40，名义通过，退出 0|
|禁止越权|node bench.js cases/widen.json SHIFT|拒绝平移，退出 1|
|双锁定|node bench.js cases/blocked.json|HOLD，退出 2|
|未知数据|node bench.js cases/unknown.json|HEIGHT_UNKNOWN，退出 2|
|缺少焊盘|node bench.js cases/pad.json|外部要求第 3 脚，PAD_MISSING，退出 2|
|错位安装孔|node bench.js cases/mount.json|POST_MISMATCH 与 HOLE_EXTRA，退出 2|
|超高|node bench.js cases/tall.json|高出 1 mm，退出 2|
|正常对照|node bench.js cases/control.json|KEEP，退出 0|
|公差复核|node tolerance.js cases/control.json cases/tolerance.json|两侧最坏值均为 0.35 mm|
|试装量规几何|node tooling.js out-gauge|生成 A/B 量规、STL、纸样和尺寸记录，无实物试验|

## 从 STL 反查开窗尺寸

运行 node slice.js out-gauge/A-before.stl --coupon A 和 node slice.js out-gauge/B-shift.stl --coupon B。独立读取导出后的三角网格，A 应报左侧间隙不足，B 应报告 0.50 / 0.50 mm。也可给外来 STL 指定截线。只检查指定的截面，不保证所有壁厚或可打印性。见 [量规生成](tooling.md) 和 [截线检测](slice.md)。

## 换成自己的板

建议先看 [原生读取范围](native/README.md)、[公差预算说明](tolerance.md)和[改版保护](geometry.md)。从已保存的专业版工程副本找出单块板的 pcb/*.epcb2。复制 cases/control.json 并填写真实数据，另复制 cases/tolerance.json 填入真实工艺规格。不要直接套用示例公差。重复 JSON 键、非法数值和不支持的字段会被拒绝。

~~~sh
node bench.js input/part.json SCAN out-review input/board.epcb2
node assist.js input/part.json input/budget.json --plan out-request.json input/board.epcb2
node assist.js input/part.json input/budget.json input/decision.json out-result input/board.epcb2
node delta.js input/old.epcb2 input/new.epcb2
~~~

- ref 选择一个顶层位号。pins 是外部引脚要求。实体焊盘来自内嵌封装。body 为以封装放置原点为中心的矩形长宽，旋转后取 axis 的一维投影。偏心包络需另建基准。
- 全部结构尺寸以 mm 表示，PCB 绝对坐标向右向下。posts 每项为 X、Y、目标板孔半径，第三项并非插入件半径。tol 和 radiusTol 是名义匹配公差；真实插柱另填预算。height 与 limit 是实测叠高和可用净高。
- center、width、margin、maxWidth 分别为窗中心、窗宽、要求的最小单侧余量和最大窗宽。allowShift、allowWiden 为布尔许可。每次只改一个量。未求解复合移动、多个器件的共同装配姿态、斜壁、完整三维干涉或真实加工误差。
- 旧版单页可先运行 node check.js input "完整板名" config.json 生成 UTF-8 JSON 基线，再以 node verify.js converted.epcb2 baseline.json 按位号对照坐标、层、角度与网络表。位置比较精度为 0.001 mm。缺少板框基线时 outlineCompared 为 false。同版改动用 delta.js 默认锁定所有走线。网络表一致无法证明铜线导通或阻抗合格。
- 早期命令 node review.js pad 等只用于基础单元演示。早期七次本地提交随首次网页发布保存在 board-case-review.bundle，可用 git clone board-case-review.bundle history 查看。后续迭代见公开主分支，未倒填记录。

## 视频简介

#嘉立创EDA AI生态热身赛

[2 分 08 秒的演示](walkthrough.mp4)以真实命令记录和板图投影剪辑，展示嘉立创原生重开、错误动作拦截、本地 Qwen 选择工具、最坏公差复算及未决项。等待时间已缩短，画面为命令输出排版与几何重绘，无实物试装。[完整简介及章节](VIDEO.md) · [中文字幕](walkthrough.zh-CN.vtt) · [五项偏好实测](evidence/preferences.json)。[九次命令的输出和耗时](evidence/walkthrough.json)可核对。视频中父目录的 qwen-checked.gguf 是同一权重的本地文件名。旧版 demo.mp4 为初期回放。

欢迎提交脱敏的最小反例，写明工具版本、输入、命令、预期和实际输出。请勿附带商业工程、账号资料或密钥。

