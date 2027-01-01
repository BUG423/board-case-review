# 模型接入和复现实验

## 双接口补充实验

除下文的单接口共同试题外，Twin 增加了[八道开发题](twin.json)、[十二道另拟题](twin-holdout.json)、[本机 Qwen](twin-local-qwen.json) 和 [本机 GLM](twin-local-glm.json)。输入和分工见[双窗验收表](../twin.md)与[本机试验](../twin-local.md)。不同任务不能合并成一个准确率。执行 `node twin-accept.js` 还会从 [P1 实体](Twin-P1/) 复算[截线与体积](carrier-sections.json)。命令均从仓库根目录运行。

## 单接口共同试题

同一套 Coupon 文件、8 份约束、同一套判定内核。运行时间来自一次本地执行，不用于比较模型快慢。输入、建议和剩余问题可在各 JSON 文件核对。每个输出文件名应为新文件。测试前运行 node --test。

|开发方及模型|本次实测环境|分类命中|原始结构化记录|
|---|---|---|---|
|OpenAI gpt-6.3-astra|Codex CLI 0.180.0，Windows，约 120 秒|8/8|[openai.json](openai.json)|
|阿里 Qwen2.5-1.5B-Instruct Q4_K_M|node-llama-cpp 3.22.5，CPU，约 14 秒|8/8|[qwen.json](qwen.json)|
|OpenBMB MiniCPM-2B-dpo Q4_0|node-llama-cpp 3.22.5，CPU，约 25 秒|8/8|[minicpm.json](minicpm.json)|

Node.js v24.19.0。官方是否计入不同厂商由主办方认定。每次只有 2 项产生名义尺寸修订、1 项无需改动、5 项保留未决。8/8 是在公开开发样例上的动作匹配数，不能外推为未见工程的准确率。这 8 个动作不负责判断真实板卡是否可以生产。

## 扩展实测 · 一套输入，7 个本地模型

以下7 家都按同一套八题、同一版逐题中文菜单实跑。OpenAI 用上表批量数值路线处理同一任务。Qwen、MiniCPM 两种提示都跑过，按开发方各算一次。初始记录仍然保留，便于复查视频中的旧提示。各版本原始输出并非全部成功。实际权重 SHA-256、实际提示 messages 和运行时间都留在对应 JSON。

|开发方|模型与权重来源|准确文件名|本次耗时|动作命中与记录|
|---|---|---|---:|---|
|Qwen · 阿里云|[Qwen2.5-1.5B-Instruct](https://modelscope.cn/models/Qwen/Qwen2.5-1.5B-Instruct-GGUF)|qwen2.5-1.5b-instruct-q4_k_m.gguf|19.03 s|[8/8](qwen-explicit.json)|
|OpenBMB|[MiniCPM-2B-dpo](https://modelscope.cn/models/OpenBMB/MiniCPM-2B-dpo-q4_0-gguf)|MiniCPM-2B-dpo-Q4_0.gguf|40.21 s|[8/8](minicpm-explicit.json)|
|智谱 AI|[GLM-Edge-1.5B-Chat](https://modelscope.cn/models/ZhipuAI/glm-edge-1.5b-chat-gguf)|ggml-model-Q4_K_M.gguf|19.17 s|[8/8](glm-explicit.json)|
|上海人工智能实验室|[InternLM2.5-1.8B-Chat](https://modelscope.cn/models/Shanghai_AI_Laboratory/internlm2_5-1_8b-chat-gguf)|internlm2_5-1_8b-chat-q4_k_m.gguf|19.79 s|[8/8](internlm-explicit.json)|
|Liquid AI|[LFM2-1.2B](https://modelscope.cn/models/LiquidAI/LFM2-1.2B-GGUF)|LFM2-1.2B-Q4_K_M.gguf|15.09 s|[8/8](lfm-explicit.json)|
|Microsoft|[Phi-3 Mini 4K Instruct](https://modelscope.cn/models/microsoft/Phi-3-mini-4k-instruct-gguf)|Phi-3-mini-4k-instruct-q4.gguf|35.93 s|[8/8](phi-explicit.json)|
|IBM|[Granite 3.3 2B Instruct](https://modelscope.cn/models/ibm-granite/granite-3.3-2b-instruct-GGUF)|granite-3.3-2b-instruct-Q4_K_M.gguf|42.05 s|[8/8](ibm-explicit.json)|

先按下文准备 Node.js 和 node-llama-cpp 3.22.5。复现指定厂商只需对应一个权重文件。命令从仓库根目录执行。每次都重新计算样板，载入一份模型，独立调用八次。验收均为 SHIFT、WIDEN、HOLD、MEASURE、FOOTPRINT、MOUNTS、HEADROOM、KEEP，前两项的输出分别为中心 15.24 mm 和宽 7.40 mm。公差优化是另一步。

~~~sh
node pilot.js gguf-explicit my-qwen.json qwen2.5-1.5b-instruct-q4_k_m.gguf
node pilot.js gguf-explicit my-minicpm.json MiniCPM-2B-dpo-Q4_0.gguf
node pilot.js gguf-explicit my-glm.json ggml-model-Q4_K_M.gguf
node pilot.js gguf-explicit my-internlm.json internlm2_5-1_8b-chat-q4_k_m.gguf
node pilot.js gguf-explicit my-lfm.json LFM2-1.2B-Q4_K_M.gguf
node pilot.js gguf-explicit my-phi.json Phi-3-mini-4k-instruct-q4.gguf
node pilot.js gguf-explicit my-ibm.json granite-3.3-2b-instruct-Q4_K_M.gguf
~~~

无需模型即可复核。第一条逐项检查全部公开的共同任务记录。其余每条只需一个输入档案。

~~~sh
node manifest.js check
node pilot.js replay check-qwen-v2.json evidence/qwen-explicit.json
node pilot.js replay check-minicpm-v2.json evidence/minicpm-explicit.json
node pilot.js replay check-glm-v2.json evidence/glm-explicit.json
node pilot.js replay check-internlm-v2.json evidence/internlm-explicit.json
node pilot.js replay check-lfm-v2.json evidence/lfm-explicit.json
node pilot.js replay check-phi-v2.json evidence/phi-explicit.json
node pilot.js replay check-ibm-v2.json evidence/ibm-explicit.json
~~~

旧短句版 GLM 首轮 6/8、InternLM 7/8。LFM2 在未等待上下文释放时中断，修正资源回收后旧提示命中 5/8。只重问失败项、英文短句等探索也有误选。后来把窗口的改动权限写成完整短句，区分超高与缺测，给所有本地模型同一套映射表。每个请求的结构化返回仍可选全部八种动作，错误选项由程序拦截。SmolLM2-1.7B-Instruct 在新提示下为 6/8，未列入通过厂商。这些提示经过开发样例调试，不能用来评估泛化性能。本地模型测试定位为工具路由。另有使用 OpenAI 的[双可行解对照](../preference.md)，不能把它计算成所有厂商都通过了的任务。

## 复现实跑

先到仓库根目录。OpenAI 路线需要已登录且拥有可用模型的 Codex CLI。建议使用独立测试环境。Windows 版调用 npm 全局默认路径，其他平台使用 PATH 中的 codex。选择的账号默认模型若不同，以实跑日志记录为准。调用可能消耗模型额度。命令只构造合成样例，并通过 stdin 发送数值与问题类型。临时目录中运行，只读、临时会话，不要求模型访问文件。

~~~sh
npm install -g @openai/codex@0.180.0
codex login
node pilot.js prompt prompt.json
node pilot.js codex my-openai.json
~~~

本地路线需要先自行准备权重，遵守相应许可并核对 SHA-256。仓库不包含模型文件。使用 [Qwen 官方仓库](https://modelscope.cn/models/Qwen/Qwen2.5-1.5B-Instruct-GGUF) 的 qwen2.5-1.5b-instruct-q4_k_m.gguf 和 [OpenBMB 官方仓库](https://modelscope.cn/models/OpenBMB/MiniCPM-2B-dpo-q4_0-gguf) 的 MiniCPM-2B-dpo-Q4_0.gguf。权重摘要见各记录的 weights。两者分别约 1.12 和 1.61 GB；首次安装依赖需要网络和平台预编译包，推理使用本机 CPU。部分运行库会提示特殊 token 类型自动校正，保留实际运行结果。无需提供云端密钥。

~~~sh
npm install --no-save --no-package-lock node-llama-cpp@3.22.5
node pilot.js gguf my-qwen.json qwen2.5-1.5b-instruct-q4_k_m.gguf
node pilot.js gguf my-minicpm.json MiniCPM-2B-dpo-Q4_0.gguf
node assist.js cases/widen.json cases/tolerance.json --local=qwen2.5-1.5b-instruct-q4_k_m.gguf fit-local
~~~

最后一条可直接查看本地模型建议和二次修订记录 fit-local/trace.json。使用新的目录名再次运行。若模型选错动作，程序拦截，不会用内置答案补全。

## 比较方法与已知局限

每份 rows 都取自真实样板文件。模型不读预期数组、候选补丁或参考答案。Codex 一次处理八行数值报告。为适配小模型，本地适配器逐题将异常码和权限翻译成短中文工具菜单，由模型选择动作，权重保持加载，每题使用独立上下文，限制为结构化输出。两条路线共享测量输入、操作定义及验收条件，提示词和调用形式不同。request 为公共批量提示指纹，本地实际送入的逐题文字另存于 messages。模型负责匹配工具，计算内核负责读板、精确尺寸、否决和复算。模型不直接写入工程。

开发期间尝试过批量小模型提示，出现全部返回 KEEP 的失败。较早的逐条提示下，Qwen 对仅允许移动的样例误选 HOLD，MiniCPM 将三个窗口样例都判为 HOLD。将否定式双重锁定改成可用权限短句后，才得到本页记录。此处公开的是后续相同版本的实跑。样例已用于调试，尚缺独立大规模盲测。

## 无需模型的记录校验

~~~sh
node pilot.js replay check-a.json evidence/openai.json
node pilot.js replay check-b.json evidence/qwen.json
node pilot.js replay check-c.json evidence/minicpm.json
~~~

顺序期望为 SHIFT、WIDEN、HOLD、MEASURE、FOOTPRINT、MOUNTS、HEADROOM、KEEP。正常退出 0，合法但不符合期望或被拦截的模型动作返回 2，输入错误或调用失败返回 1。replay 重新读取工程、逐条比较输入、决策对应的授权、修订量与未决项；不会调用模型或验证日志签发者身份。运行记录没有第三方签名。若要复核模型来源，应重新实跑。
