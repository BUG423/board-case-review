# 同一块板，为什么该有两种不同的决策

[五项实际运行记录](evidence/preferences.json) · [权限与公差计算](assist.js) · [原始模型接入说明](evidence/README.md)

原来八题每题都只有一种授权动作，固定读取唯一候选也能拿满分。更有区分度的做法是让两种修改都满足要求，再给工程师不同的目标。板、请求中的数字和权限完全一致，模型只能从文字中区分前两题。统一选平移或统一选扩宽，都会丢掉一题。

| 设计需要 | 程序给出的条件 | 模型实际选择 | 复算后中心 / 窗宽 / 最差单侧余量，mm |
|---|---|---|---|
| 面板已有对中刻线 | 平移和扩宽都可以 | WIDEN | 15.64 / 7.70 / 0.30 |
| 多批面板共用工装 | 与上一行完全相同 | SHIFT | 15.24 / 7.00 / 0.35 |
| 倾向保留刻线 | 宽度上限改为 7.55，扩宽只能名义合格 | SHIFT | 15.24 / 7.00 / 0.35 |
| 希望沿用原槽宽 | 明确禁止平移 | WIDEN | 15.64 / 7.70 / 0.30 |
| 交付着急 | 两种操作都已锁定 | HOLD | 原问题保留，无修订 |

这五条为单独的合成开发案例，仅使用 OpenAI gpt-6.3-astra，Codex CLI 0.180.0。五项放在一个批量请求中，每题都允许输出三种动作。调用前不把目标动作交给模型。返回后用声明的参考答案独立评分，并重新读取原板做几何复算。几何合格但不符偏好的答案依然会失分。五项命中不能代表未见需求的可靠性。未决的第五项仍然不能下单。

## 复现

~~~sh
node preference.js prompt
node preference.js replay evidence/preferences.json
node --test preference.test.js
~~~

第一条打印实际送给模型的提问和输出结构。第二条只复查档案一致性与尺寸，不调用模型，不证明来源。第三条覆盖错选、预算、锁定、替换输入及重用旧决策。若已按实测说明登录 Codex，可用以下命令重新调用，可能消耗额度。仅固定的公开样板会参与该调用。

~~~sh
node preference.js codex my-review.json
~~~

## 给自己的 Agent 一个选择题

宿主先把一句自然语言偏好保存为 UTF-8 的 note.txt。所有文件留在本地。硬锁、单位和实际预算以配置为准。不要把明确的硬要求仅写在偏好中。用公开样板练习时，可复制 cases/widen.json，将 allowShift 设为 true，并另存为 both.json。在其他项目中用实际板路径替换命令末尾的样板路径。

~~~sh
node preference.js plan both.json cases/tolerance.json note.txt request.json native/Coupon/pcb/Coupon.epcb2
node preference.js apply both.json cases/tolerance.json note.txt answer.json new-fit native/Coupon/pcb/Coupon.epcb2
~~~

两条命令之间，把 request.json 交给获准读取这些数据的宿主。仅取外层 id 和所选 action，写入 answer.json。偏好、板、预算或权限变化时需要重新计划。只给出几何可行的修订副本，review.json 保留请求与结果。复核偏好是否满足仍由工程师负责。上一次的内层几何 id 不能当作本次外层任务 id。

~~~json
{"id":"复制你的 request.json 最外层 id","action":"SHIFT"}
~~~
