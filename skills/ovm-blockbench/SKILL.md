---
name: ovm-blockbench
description: 被动伴生技能（常规 Blender 3D 任务永不唤醒）：Blockbench、YSM（Yes Steve Model）、Minecraft Bedrock .geo.json/.animation.json、.bbmodel、GeckoLib 与 Molang 方块角色建模绑定。仅当用户明确点名 Blockbench、.bbmodel、YSM、Minecraft Bedrock、GeckoLib 或 Molang 方块模型时激活；严禁用于任何 Blender 3D 网格建模、雕刻、CAD 或常规三维角色任务（passive companion, Blockbench / Minecraft Bedrock / YSM / Molang only, never trigger for Blender 3D）。
---

# Blockbench 与 YSM 方块角色伴生指南 (`ovm-blockbench`)

本技能为**被动伴生技能**，严格隔离于 Blender 3D 网格管线，仅服务于 **Blockbench（`.bbmodel`）、Minecraft Bedrock 实体（`.geo.json` / `.animation.json`）、GeckoLib 与 Yes Steve Model（YSM `spec=2` / Molang）** 生态。它聚焦前沿模型最容易静默翻车的工程与造型增量：立方造型的 2.5D 视觉之道、Bedrock/BB 4–5 坐标与 UV 血坑、YSM `spec=2` + 二阶弹簧 Molang 灵魂层、MCP 双模硬限制，以及零依赖确定性校验脚本。

## 1. 立方造型之道与三角互证契约

在极低方块预算下，高级感来自 **「几何克制 × 纹素密度分层 × 物理动势」**，绝不是用高模思维硬堆几百块锯齿像素阶梯。抓准三条核心视觉杠杆：

1. **大面剪影与薄片发束优先**：用旋转长方体角对角衔接撑起干脆外轮廓；二次元发束优先做成 **`0.25u–0.65u` 薄片扇形交错**（对比极点：*舒展片状叠层* ↔ *厚砖楼梯 / 孤立面条*），每个面保持清晰主色与明暗阶梯，并核查 `yaw=90°/180°` 侧背面厚度。
2. **2.5D 面部微舞台（Facial Z-Theatre）**：先放大头面到 `1.0u` 网格量准眼框、眼距与真实色温；把眼白、虹膜、高光、睫毛与眉毛拆到独立 `EyeRight`/`EyeLeft` 子骨（悬在脸皮前方 **`~0.03u`**），赋予高于身体的面部纹素密度，并在 **`0.18u–0.55u`** 前置分层刘海留出明确眉眼视窗。
3. **二阶弹簧动势碾压面数**：刚性裙片沿缝线铰接转动而非非均匀压扁；用 YSM 内置 **`ysm.second_order(name, input, frequency, coefficient, response)`** 驱动发丝、双马尾、兽耳与裙摆的启停超调和滞后回摆——顺滑的物理动势会让人眼自然脑补出柔顺质感。

> **三角互证契约（Triangulated Reasoning）**：本技能与参考文档中的层距区间、弹簧初值与排错矩阵均为**开放的思维透镜（Thinking Lenses）**，绝非封闭配方。所有取舍以 **① 当前参考图气质与游戏内实机第一/第三人称观感（最高） × ② `check_bb_ysm.py` 与多视角渲染的可复现客观证据 × ③ Bedrock/YSM 宿主硬契约** 三点交叉互证。需要补三视图参考或看板审图时，按需配合 `ovm-refsheet` 或 `ovm-board`（单次任务总技能并发 ≤ 3）。

## 2. Bedrock 空间铁律速查（每次改坐标必核）

- **右手系**：`+Y` 向上（`y = 0` 脚底）、**`-Z` 朝前（`north` 面）**、`+Z` 朝后（`south`）、**`-X` 是角色右手侧**（正面视角的画面左侧）、`+X` 是角色左手侧。
- **旋转与递归**：`rx > 0` 使下端向 `+Z`（后方）摆动，`ry > 0` 使正面转向角色右侧 `-X`；父子骨骼必须按 **`Rz · Ry · Rx`** 围绕各级 `pivot` 递归复合矩阵，**严禁标量相加**。
- **`X = 0` 精确镜像**：翻转 X 位置与枢轴的同时，必须**取反 `ry`/`rz` 符号并互换 `east`/`west` 贴图面**。

## 3. 按意图选择编辑路径（与两条致命硬限制）

| 当前意图 | 推荐路径 | 必须守住的边界 |
| :--- | :--- | :--- |
| **自动化批量建块 / CI / 并行迭代** | **`blockbench-mcp-plugin` Headless Stdio**（`--root <dir>`，`expected_revision` CAS、`bbmodel_edit`、`bbmodel_validate`、`bbmodel_export_bedrock_*`、`bbmodel_contact_sheet`、`bbmodel_web_url`） | 无 GUI 依赖且支持多 Agent 并行；首次 WebGPU 离线渲染需 Node 23.6+ 与 GPU |
| **与用户同屏实时交互 / 粒子预览** | **`blockbench-mcp-plugin` Desktop HTTP**（`127.0.0.1:3000/bb-mcp`） | 单线程操作活动工程，仅监听回环地址 |
| **无 MCP / 精准代码生成 YSM 包与贴图** | **直接读写结构化 JSON/PNG + `check_bb_ysm.py`** | 用纯 Python 精确控坐标、每面整像素 UV 与 `ysm.json`，先跑静态校验再进游戏 |

> **两条不可违背的工程硬限制**：
> 1. **Blockbench GUI 不会自动重载磁盘文件**：严禁在 Blockbench 桌面端打开同一 `.bbmodel` 的同时用 Headless MCP 或脚本写盘（写后须在 GUI 重新打开）。
> 2. **`bbmodel_validate_animations` 会静默跳过所有 Molang 通道，并把贝塞尔曲线线性化采样**：对依赖 `ysm.second_order` 等表达式的 YSM 动画，**绝不能把它的通过当成动态终审**。

## 4. 高频翻车症状直达排查

| 观察到的异常现象 | 首查根因与立即纠偏 |
| :--- | :--- |
| **扁平发片/睫毛四周长出脏黑侧面** | 给零厚度立方体加了非零 `inflate` → 撤回 `inflate`，改沿法向微移坐标控制层距 |
| **编辑器里隐藏的参考块在游戏里浮现** | `visibility: false ≠ export: false` → 显式设 `export: false` 或从导出清单移除 |
| **双侧发束/双马尾共用弹簧剧烈抽搐** | 复制 Molang 时未改 `ysm.second_order('hair', ...)` 的状态键名 → 每个骨骼+轴向分配唯一字符串 `name` |
| **睡觉时角色倒插床面 / 第一人称手腕歪斜** | `sleep` 重复施加了游戏自带的卧倒旋转；`arm.json` 未将 `LeftArm`/`RightArm` 提为根节点并归零 `[0,0,0]` |
| **游戏内黑模/错位或直接拒载包** | 装了冲突的 **OptiFine**（换 Iris/Oculus 或开 `UseCompatibilityRenderer`）；或 JSON 含 UTF-8 BOM、路径大小写不符、放进了会被清空的 `builtin/` |
| **共面闪烁（Z-Fighting）修完前后颠倒** | 误用“小块在上”覆写了设计层序 → 仅对同向共面异色重叠对沿法向做最小镜像微移（`step 0.02`），维持原有先后次序 |

## 5. 按需单跳参考与脚本

- Bedrock 坐标、`Rz·Ry·Rx`、`X=0` 镜像、零厚度 `inflate`、BB4/5 `groups[]`/`outliner[]`、UV/法线绿通道、Z-Fight 与 MCP 细节 → [references/bedrock-and-bbmodel-craft.md](references/bedrock-and-bbmodel-craft.md)
- YSM `spec=2`（18 骨 / 29 状态 / `arm.json` / 加密与兼容）、2.5D 面部发片、Molang 二阶弹簧与动画排错 → [references/ysm-and-molang-craft.md](references/ysm-and-molang-craft.md)
- 零依赖 `.bbmodel` / `.geo.json` / `.animation.json` / YSM 包与 Molang 静态校验器 → [scripts/check_bb_ysm.py](scripts/check_bb_ysm.py)

## 6. 交付前确定性自检与诚实汇报

在合并手调稿、导出 `.geo.json` 或打包 YSM 前运行只读脚本（纯 Python 3.9+ 标准库，直接读取 PNG IHDR 验尺寸、执行三维共面扫查与 Molang 语法/参数个数/弹簧键碰撞校验）：

```sh
python3 <ovm-blockbench>/scripts/check_bb_ysm.py path/to/model_or_ysm_pack --out work/bb_ysm_audit.json
```

交付时必须向用户如实写清：**`check_bb_ysm.py` 实测状态（`pass`/`degraded`/`fail`）**、是否存在 **`unverified_molang_channels`**（静态检查通过绝不等于游戏内二阶阻尼与穿模已验），以及第一人称 `arm.json`、睡眠/骑乘等动态表现是否已在目标游戏实例中实机复核。
