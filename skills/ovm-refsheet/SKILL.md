---
name: ovm-refsheet
description: 面向 3D 建模前置的冷启动探索、规格单（design/spec.md）与正交三视图/多视图参考包编排技能：当用户只有模糊想法、零散参考图，或只有单张角色/机娘/服饰/武器/道具立绘缺少三视图，或需要保风重设、跨风格/跨比例与双足↔四足转译时，联动视觉调研锚定风格标杆，协助收敛目标渲染风格、头身比与规格单，支持 L1 白模够用即放行、L2 完整定稿及混合白模先行（多参考解耦、SVG 轮廓与硬边花纹蓝图、3D 白模渲染反哺 Paint-Over）路线，并将参考包与风格标杆交接给下游建模与审美验收（3D modeling turnaround, cold-start concept discovery, orthographic reference sheet, blockout-first paint-over, SVG blueprint, style-preserving redesign, biped-quadruped conversion）。
---

# 建模前置参考包、三视图与白模先行编排（`ovm-refsheet`）

本技能负责把用户的**模糊创意、零散参考图，或单张角色/机娘/服饰/武器/道具立绘**收敛成足以支撑三维开工与全程对照的规格单（`design/spec.md`）、风格标杆与参考包。本技能是开放式编排层：**不写死单一流水线，也不把强模型的观察与搜索/绘图能力锁死在固定表单里**；需要编译具体生图/改图提示词时，按需委托给底层通用 prompting skill [ovm-imgen](../ovm-imgen/SKILL.md) 或环境中的其他生图/矢量工具（含本地生图管线）。

## 参考前置之道（为什么三视图常常把 3D 带偏）

1. **先立真实标杆，再造参考图纸（显式联动 [ovm-visual-research](../ovm-visual-research/SKILL.md)）**：
   - 2D 生图模型与自然语言标签都自带强烈的“平均审美漂移”——只靠“高级二游”“萌系兽人”“赛博写实”这类抽象词直接起三视图，极易漂出千篇一律的泛化塑料感。
   - 凡遇**用户风格描述模糊**、**保风重设（Style-Preserving Redesign）**、**跨画风/跨比例转译**，或**双足↔四足形态转换（Biped ↔ Quadruped Conversion）**时，**先调用 [ovm-visual-research](../ovm-visual-research/SKILL.md) 搜集并策展真实标杆图**（锁定目标流派的真实头面块面、材质反差、解剖转译先例与剪影语言），再据此定规格、编 Prompt 或起白模。
2. **三角互证推理与防盲视（Triangulated Reasoning）**：
   - 本技能与下属词表、蓝图都是**开放的非封闭思维透镜与举例（Thinking Lenses）**，绝非封闭规则或必须打钩的流水线表单——务必调动你自身的视觉与艺术世界知识，先确保产出的设计稿与三视图本身在人眼里**看着舒服、自然、有魅力**，并主动补查文档未提及的风格与结构问题。
   - 每一次盲区补全与转译判断，都用 **① 用户实时审美与原画神韵（最高） × ② 三维空间与解剖/结构自洽 × ③ 词表盲区透镜** 三点交叉互证：原画已表达的身份魅力压过模板惯例，三维空间能立住压过 2D 纸面透视作弊。
3. **把「外置双文档 + 参考包 + 风格标杆」一贯交付到建模与审美验收**：
   - 工程参考包不是在 C0 画完就扔掉的一次性草纸；沉淀在 `design/spec.md` 里的角色直观视觉美感描述、参考图职责台账（每张图**借什么 / 不抄什么**）、已锁保护区、三视图/白模底图与来自 `ovm-visual-research` 的风格标杆，配合 `design/checklist.md` 与 `ovm-board` 绑定卡片连线，将直接作为**防长上下文失忆的共享真相源（Source of Truth）**，同时交接给下游建模管线（[ovm-core](../ovm-core/SKILL.md) / [ovm-blockout-sculpt](../ovm-blockout-sculpt/SKILL.md) / [ovm-poly-topology](../ovm-poly-topology/SKILL.md) / [ovm-hardsurface](../ovm-hardsurface/SKILL.md)）与独立审美审查子 Agent（[ovm-review-aesthetic](../ovm-review-aesthetic/SKILL.md)），让全周期始终锚定同一视觉靶心。

## 核心不变量（硬底线）

1. **按需对话，视觉上板**：纯文字意图澄清、冷启动摸方向、确认用途与目标渲染风格时，**直接在对话里快速过 1–2 轮**，不必事事开看板；一旦涉及原图核色、多图并排对比、头身比标尺对齐或需要用户在图上打红标/涂鸦，再启用 [ovm-board](../ovm-board/SKILL.md)。
2. **默认工程视图口径与「最优先之正（Source of Truth）」**：生成工程视图时默认正交无透视、中性站姿（如 A-Pose、四足自然站姿或武器/道具水平展开姿态）、平光无强影、清晰轮廓与固有色边界；开工前必须写明冲突主次——常见约定为「五官神态、魅力、花纹与细部以原立绘/核心标杆为正，比例、厚度与背面挂接以正交图/白模素体为辅」。
3. **把打磨深度与路线交回用户判断（不强迫死磕精绘三视图）**：完整精绘三视图并非进 Blender 的唯一前提，按素材清晰度与用户偏好在三条开放路线间自由选择：
   - **路线 1 · L1 白模够用即放行（建模推荐默认）**：三视图只要**头身比、正/侧/背大剪影、背面盲区结构与解剖左右**成立即刻进 Blender 起白模；像侧视多一根手指、腰包少一条带子等原立绘已画清的局部小错，直接写进 `design/spec.md` 以原立绘为正，拒绝反复抽卡死磕。
   - **路线 2 · L2 完整工程三视图定稿**：适合需要完整 2D 设定存档、商业分层（外衣态 + 脱外套内层 + 掀后发后领）、多套换装/武器截面图纸，或立绘清晰易一次直出的场景（单出失败可降级两步法或分视角单出）。
   - **路线 3 · 混合白模先行（Blockout-First）**：当原立绘为强透视/兽人/异形/双足↔四足转换/机娘/武器/跨画风转译或 2D 生图连续漂移时，由 Agent 自主组合手段——按职责解耦多张参考图（体形/脸型/服饰/花纹各司其职）、**直接用 SVG 画出精准正/侧轮廓与硬边花纹色块蓝图**（尤其适合二次元/兽人硬边花纹、衣片版型与装备剪影，快速找形找花纹），先在 Blender 搭白模锁形，再拿白模正交渲染图反哺生图做 Paint-Over 细化。
4. **补盲区并做结构理性化，不擅自重设计**：立绘已清晰表达的身份 DNA 保持锁定，显式区分「必须保留的神韵锚点」与「需降噪理性化的 2D 透视作弊/AI 糊状碎线」；看不清或未画出的结构（背面、遮挡层、截面厚度、接缝、对称性、挂载接口）必须显式化并交用户拍板或标为可改推断；跨比例/跨风格/双足↔四足转译时显式写明「保留哪些身份锚点、重构哪些结构部件」。
5. **单一增量看板、通道隔离与双确认门禁**：全程仅维护唯一的 `board/workspace.json`（后续轮次用 `board.py patch` 沿主轴横向往右追加）；**`checks` 仅用于 Agent → User（聚焦 3–6 条，局部项必附 `anchor`），`annotations` / `sketches` 仅留给 User → Agent（严禁 Agent 预填红标）**；首次调用付费生图前与每轮修改重绘前均须获用户确认。

## 按需查阅（严格 1 跳直达，非封闭思维透镜）

| 需求 / 情境 | 对应入口 |
| :--- | :--- |
| 风格模糊、保风重设、跨画风或双足↔四足转译前，先搜集真实流派标杆与生态视觉对标 | [ovm-visual-research](../ovm-visual-research/SKILL.md) |
| 13 类具体 3D 流派（二游 NPR / 兽人细分 / PBR / Q 版）到三视图对照护栏、定量头身比梯度与跨比例转译基准 | [style-and-proportion-lexicon.md](references/style-and-proportion-lexicon.md) |
| 非封闭连续视觉转译语汇、跨媒介「头面保真×颈下升维」、商业 4 页分层设定与机娘/武器/打印专项图幅 | [prompt-vocabulary-and-translation.md](references/prompt-vocabulary-and-translation.md) |
| 轻量规格单 `design/spec.md`、冷启动收敛与三条路线对照、五类工程视图提示词蓝图与 L1/L2 验收清单 | [turnaround-prompts.md](references/turnaround-prompts.md) |
| 混合白模先行路线：多参考解耦、SVG 轮廓与硬边花纹蓝图、Blender 白模渲染反哺 Paint-Over | [blockout-hybrid.md](references/blockout-hybrid.md) |
| 服饰分层、护甲、冷热兵器、机甲与嵌合装备的 3D 盲区透镜与通用五问扫描 | [garment-gear-lexicon.md](references/garment-gear-lexicon.md) |
| 底层生图/改图提示词编译与模型参数（GPT-Image-2.6 / Nano Banana 3） | [ovm-imgen](../ovm-imgen/SKILL.md) |
| 本地零依赖视觉协同看板（项目目录、核色、头身标尺、多图对比与 Draw-Over） | [ovm-board](../ovm-board/SKILL.md) |
| 参考包交接后的建模总控与审美对比验收（多焦距 / 剪影 / 标杆对照） | [ovm-core](../ovm-core/SKILL.md) · [ovm-review-aesthetic](../ovm-review-aesthetic/SKILL.md) |

> 以上词表均为 **non-closure（开放非封闭）思考透镜**。不要机械背诵套用——遇到混合风格或未收录题材时，先用真实标杆与可肉眼核验的视觉语言自由组合描述。

---

## 工作流（上下文自主判断 + 可验证收敛）

### 1. 静默观察素材，按「冷启动 / 单立绘 / 转译重设」自然对齐（C0）

不要抛机械问卷。先推断对话和目录里已有哪些素材，只针对当前缺口一次性推进：

- **分支 A · 冷启动或风格模糊（含保风重设 / 跨风格 / 双足↔四足转换）**：
  1. 先在对话里快速确认大方向：**最终用途与目标渲染风格**（三渲二 NPR / 半写实 PBR / 实时互动 / 游戏 / 离线渲染 / 3D 打印 / 电子打版）、大致物种/体态架构（双足/四足/非人）与手头有无任何喜欢的参考图。
  2. 若用户形容模糊，或要做**保风重设 / 跨画风 / 双足↔四足形态转换**，先联动 [ovm-visual-research](../ovm-visual-research/SKILL.md) 搜集 2–3 组真实的流派标杆与解剖转译先例，凝练成 **2–3 个具象可对比的方向**（含目标标杆体感、头身比/体态、核心识别点，必要时附极简 SVG 剪影/花纹草图或生图概念锚图）让用户圈选或魔改——**不要连续多轮抛空白开放问题让用户写作文**。
  3. 方向收敛、出现可视化标杆或概念图后，再按需启动 `ovm-board` 核色并固化 `design/spec.md`。
- **分支 B · 已有单张立绘或多参考（角色 / 机娘 / 武器道具，需补正交视图与盲区）**：
  1. 静默勘察环境里可用的生图/矢量能力（[ovm-imgen](../ovm-imgen/SKILL.md) 涵盖的 GPT-Image / Nano Banana、本地生图、SVG 绘图或其他工具）与原图 3–5 个最要紧的建模盲区（**背面与穿出接口、遮挡内层、侧面深度与截面厚度、解剖左右、末端计数、嵌合或独立装备**以及 AI 糊状碎线降噪）。
  2. 先在对话或直接通过 `ovm-board`（立绘 `(x, y)` 核色 + 3–6 条带 `anchor` 的 `checks`，**`annotations` 留空**）一次确认四件事：**① 读图理解与固有色**、**② 目标渲染风格/用途与头身比（含是否需联动 `ovm-visual-research` 补风格标杆）**、**③ 手头是否还有额外体形/脸型/装备参考图及职责分工**、**④ 想走哪档路线**（L1 白模够用即放行 / L2 完整三视图定稿 / 混合白模先行 + 可选 SVG 蓝图与 Paint-Over）以及生图执行方式。

**Done when（C0 前置对齐）**：已摸清环境能力，用户已认可核心设定（及必要风格标杆）、目标渲染风格/头身比、冲突优先级与推进路线。**未获确认前，严禁擅自调用付费生图工具。**

---

### 2. 冻结轻量规格单（`design/spec.md`）

按 [turnaround-prompts.md](references/turnaround-prompts.md) 在 `design/spec.md` 写入高信噪比、可肉眼核验的轻量规格单：
- **Locked Identity**：主体类别/物种与神态、配色层级（附看板核定 HEX）、关键花纹分区、关键计数（发髻/角耳/指/趾或武器操作件）、特殊肢体与嵌合接口、核心服饰/武器重点。
- **Target 3D Feel, Style Benchmarks, Paradigm & Proportion**：最终用途/交付范式、目标渲染风格与精选标杆参照（如有 `ovm-visual-research` 产出，一并挂入自由区）、头身比/尺幅与体态；跨风格/跨比例/双足↔四足转译的保留锚点与结构重构/降噪项。
- **Resolved Gaps, Source of Truth & Reference Roles**：盲区决定（背面/内层/侧面深度/截面/左右）、冲突时「以谁为正」，以及多参考图各自的职责分工（谁控比例/脸型、谁控风格质感、谁控花纹/服饰装备）。
- **Route & Sheet Contract**：用户选定的路线（L1 白模够用 / L2 完整三视图 / 混合白模先行）与正交/姿态/去噪口径。

> 若选定 **路线 3（混合白模先行）**，冻结 `design/spec.md`（并可选先出 SVG 剪影/硬边花纹蓝图）后即可直接转入建模起形（[ovm-blockout-sculpt](../ovm-blockout-sculpt/SKILL.md) / [ovm-poly-topology](../ovm-poly-topology/SKILL.md) / [ovm-hardsurface](../ovm-hardsurface/SKILL.md)）；待 3D 白模锁形后再按需回到第 3 步用白模正交渲染图反哺 Paint-Over。

---

### 3. 按选定战术产出参考包（生图 / SVG 蓝图 / 白模反哺）

1. **走生图路线时**：先裁出单主体、无文字色卡污染、长边 `≥1024px` 的干净锚图存进 `design/`；读取对应底层 prompting skill（如 [ovm-imgen](../ovm-imgen/SKILL.md) 或按环境中的其他生图工具约束），严格遵守其原生语法、参数矩阵、身份锚点与风格锚点分离纪律及 Checklist，结合「原立绘视觉细节 + 精选风格标杆 + 聊天结论 + `design/spec.md`」与 [turnaround-prompts.md](references/turnaround-prompts.md) 蓝图编译 Prompt；默认 1 张主锚图 + 文字主控（跨风格/保风重设时严格编号分离身份锚图与风格标杆图职责），一步直出正/侧/背优先，结构崩坏再切两步法或分视角单出（若为白模反哺阶段，以 `Image 1` Blender 正/侧/背白模图锁死比例、`Image 2` 供身份配色做 Paint-Over）。仅输出 Prompt 模式直接交付后结束；自动生图模式保存到 `design/` 进入第 4 步。
2. **走 SVG 混合路线时**（Agent 自主按需采用）：对需要精准比例包络、硬边毛色/花纹分区、硬表面装备/武器截面、鞋底或**衣片版型**剪影的对象，直接生成干净透明底正交 SVG 蓝图存入 `design/`（必要时叠在原立绘/参考图上自检校准），既可直接挂 `ovm-board` 确认，也可直接辅助白模起形与花纹对齐。

---

### 4. 按选定档位自检、增量看板验收与下游交接（自动生图/出图模式）

结合「原立绘（逐区对照）+ 精选风格标杆 + 聊天上下文 + `design/spec.md`」综合核查身份/花纹/服饰装备、正交水平对齐、解剖左右与指趾/接口硬伤（细则见 [turnaround-prompts.md](references/turnaround-prompts.md)），然后按用户选定的档位严格把关：

- **增量更新同一看板并停下确认**：用 `board.py patch board/workspace.json work/patch.json --project-dir .` 将本版视图追加到 `Z=0` 主轴右侧，把最关键的 3–6 条自检发现写入带 `anchor` 的 `checks`（**严禁预填 `annotations`**），确认 `serve` 运行并将本地链接输出到对话（不加 `--open` 自动弹浏览器）等待用户确认。
- **L1（白模够用）快速放行**：只要大形、头身比、背面盲区与解剖左右成立，主动建议把原图已清晰的局部细节小错记入 `design/spec.md` 直接进 Blender 搭白模，避免陷入无意义的 2D 重抽内耗。
- **修改前必复述 + 2 轮止损**：收到看板或对话修改意见后先复述改动清单再重绘；若 2D 生图连续 2 轮仍结构漂移或越修越糊，果断建议切 **路线 3（混合白模先行：先 3D 锁形再反哺 Paint-Over）**。
- **无缝交接下游**：通过后，把冻结的 `design/spec.md`、已验收参考图包与 `ovm-visual-research` 风格标杆完整交接给下游建模技能（[ovm-core](../ovm-core/SKILL.md) / [ovm-blockout-sculpt](../ovm-blockout-sculpt/SKILL.md) / [ovm-poly-topology](../ovm-poly-topology/SKILL.md) / [ovm-hardsurface](../ovm-hardsurface/SKILL.md)），并同步作为 [ovm-review-aesthetic](../ovm-review-aesthetic/SKILL.md) 后续各阶段审形的视觉对照基线。

**Done when**：当前参考包与风格标杆已满足选定路线的开工门槛、获用户认可并明确了交接基线，或用户决定中止并已记录剩余假设。
