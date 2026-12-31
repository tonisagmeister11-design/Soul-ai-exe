---
name: ovm-rig-perform
description: Blender 角色、非人生物与硬表面机械的绑定、关节折叠布线、局部增减线、权重清洁、辅助骨与姿势修正（PSD）、表情表演、交互控制与多平台交付（VRChat/Unity/VRM/UE/Godot/Warudo）。遇到抬肢脱位、折角压扁、滑步穿插、翅膜拉扯、刚体甲片软弯、液压杆依赖环、L/R 表情反标、Live2D 灵魂转译，或需用零依赖脚本安全应用修改器与清理权重时使用。
---

# 绑定、形变、表情演出与多生态交付 (`ovm-rig-perform`)

**运动与表演服务于整体角色生命力，绝不靠“局部补丁”糊弄单一帧。** 让骨架解释运动，让网格承担伸缩，让主权重与跨引擎通用辅助骨消化 80% 形变，最后才用克制的姿势修正（PSD）处理软组织残差；以动作中的轮廓、光影、接触和可控性作为最终判断。

## 1. 绑定与表演之「道」：根因分层、生命力与三角推演

### 1.1 严守逐层排查链与「反局部补丁」纪律
- **从最早出错的层修起**：任何形变崩坏必须严格按 **`基础曲面 → 骨轴/枢轴位置与父链约束 → 关节环流拓扑 → 主权重连续渐变 → 通用辅助骨 → 克制的姿势修正键（PSD）`** 定位首次出现偏差的层，一次只改一个假设；绝不靠往坏骨轴上硬糊形态键、粘死关节或藏匿部件掩盖问题。
- **静态本体、正常绑骨与物理碰撞三层分离**：严禁为了迎合某个姿态不穿模而反过来要求把静态头发、毛发、衣服或配件底模掰歪扭曲，也严禁靠针对单段测试动画在发骨/衣骨上硬 K 假帧遮丑——保持静态自然底模顺滑无扭曲、沿自然形态排骨刷权，再交给**骨骼物理链、Blender 布料模拟引导发/衣骨 + 身体碰撞体，或实时引擎 `PhysBone` / `SpringBone` / `Magica Cloth 2` 碰撞体**自然滑开处理穿模。
- **单帧补丁必回退**：如果改动救活了当前一帧却破坏了中立姿、反向动作或邻区，**立刻回到最近有效层，把只在特定动作需要的变化从常驻层撤出**。每次局部绑定、权重或表情改动后，必须配合 [ovm-review-tech](../ovm-review-tech/SKILL.md)（`pose_audit.py`）与视口反查 **中立态、相邻受力区、对侧以及 2–3 个相反/正交极限动作**。
- **独立判断折缝、对称与风格读取**：**允许折缝里可控的局部重叠**，重点查外露、反转、离体、阴影闪动和回弹——既不教条追求全身零交叉，也不把穿帮强行解释成挤压。对称是有范围的约束，单侧抬肢必查对侧是否被错误牵动，同时保留造型有意设计的不对称。每种风格先读**轮廓主次、转折半径、体块厚度、阴影边界与动作夸张程度**，由参考决定表现多少骨点与肌肉。

### 1.2 三角推演与防「Skill 诱导盲视」
- 始终把 **用户设定、物种力学与画风要求**、**当前 Blender 实机骨架与求值网格** 以及 **本技能 `references/` 的拓扑、约束与表演法则** 放在一起交叉推演：
  - 绝不忽略 `references/` 靠经验盲刷权重、误删零权重结构父骨、用互指 `Damped Track` 造出依赖环或踩进 Blender 5.x 静默断代陷阱；
  - **文档中的绑定原型、表情配方与联动例子永远只是启发举例，绝非边界**：动作与表情的隐含前提是**动起来在人眼里看着舒服自然、解剖/力学走向不诡异**；严防加载 Skill 后只检查文档列过的几项，务必主动调动你的动画表演与生物力学世界知识，在丰富的面部与身体动态姿势中发掘文档未曾提及的僵硬与怪异感；
  - **绝不把脚本 `0` 报错或静止帧好看等同于角色有生命力**——量化报告只用于定位，最终判断必须回到运动中的连贯视口演出：**具备原生视频理解能力时，优先录/渲短动态视频直接审视动作连续性、弹性与瞬时穿帮；无原生视频能力时，将关键过渡帧与多姿对比拼成自适应图矩阵读入分析**（行列按清晰度自定，不写死尺寸）。

### 1.3 表情演出、跨原型选型与母版习惯
- **4:6 几何形变 × 着色/面片开关与物种联动**：别把表情做成孤立局部抽搐。按画风自由组合实心网格形变与 2D 贴片/材质槽开关，并建立跨区解剖联动——**真笑带卧蚕与颊提、呲牙带内眉下压与鼻皱、转头带对侧 SCM（胸锁乳突肌）拉伸、兽耳/眼睑/口颌协同响应**，直播角色补果冻眼高光位移键与 2D 情绪漫符层。
- **按资产原型直选绑定范式（绝不拿一套模板套全场）**：

| 资产原型 | 核心力学与蒙皮架构 | 首要雷区 |
| :--- | :--- | :--- |
| **人形 / 二次元 / Live3D** | 关节 A–F–B 折叠 + 扭转/二分角辅助骨 + 单网格眼槽序/ARKit/果冻眼 | 商业键名 L/R 反标；Unity 留 `Jaw/Eye` 抢控；导出前漏应用修改器 |
| **趾行 / 四足 / 多肢 / 有翼** | 趾行双层平行四边形 IK + 肩胛沿胸廓滑移 + 皮膜翼 `Armature→Cloth` 或扇区骨链 | 把 3 段后腿硬塞单条 3 骨 IK 翻折；误删零权重 `Foot` 父骨 |
| **机娘硬甲 / 液压刚体机构** | 100% 单骨刚性权重 + 浮动让位护甲骨 + 被动目标子骨 0 环活塞 | 对硬甲跑自动权重变橡皮泥；互指 `Damped Track` 或 Driver 读 `.dimensions` 爆环 |
| **不可变宿主骨架 Mod（UE5）** | 严守宿主单位/深垂臂 A-Pose + 物理链借骨还魂 + 视觉欺骗半趾行 | 一键删空顶点组毁骨骼索引表；拉歪宿主腿骨致滑步与 Hitbox 违规 |

- **四层解耦资产模型与 5 条母版好习惯**：
  ```text
  L1 形体与模块拓扑  →  L2 力学与通用辅助骨形变  →  L3 表演与表情接口  →  L4 目标生态交接分支
  ```
  1. **尺度与预弯**：`1m` 单位、面向 `-Y`、`+Z` 朝上、Scale `(1,1,1)` / Rot `(0,0,0)`（UE5 按宿主协议）；肘膝留自然微预弯防 180° IK 奇异翻转。
  2. **解剖左右实测**：一律以角色自身左右为准（`+X = Left, -X = Right`），统一 `.L/.R` 或 `Left/Right`，改既有表情前必跑 `expr_tools.py verify-lr`。
  3. **辅助骨优先**：`合理布线 → 分列权重 → 扭转/二分角/瞄准辅助骨 → 最后 10–20% 残差补 PSD`，跨 VRChat / Unity / VRM / UE / Godot / Warudo 零延迟运行。
  4. **双骨架解耦**：纯形变 `Game Rig` 只留引擎父子链与形变辅助骨；复杂控制器留在 `Deform=OFF` 的 `Control Rig`，导出前烘焙并只导 `Game Rig` + 网格。
  5. **实时限权与物理链**：实时资产单顶点尽量 `≤4`（或引擎规定的 `8`）骨归一；发、长耳、尾、裙、飘带与翼梢预留干净串行骨链，不烘死进躯干。

---

## 2. 开工前核查与每轮 6 步决策闭环

- **开工前纪律**：区分研究、只检查、试摆、原位改模、改生产动作、保存或导出，**绝不把一次授权带到别的项目**；记录全部依赖该绑定的对象（**含暂时隐藏的外层网格与附件**）；若前台存在 `is_dirty == True` 的未保存活体改动，重新读取当前活体并直接以此为基底继续，不要另存平行副本；把模糊标注转成**可观察动作要求**（视向、左右、光线、角度相对谁与足底/手掌接触谁；缺非关键资料先写假设再小幅试姿验证）。从零建活动区先用**简化体块、关节截面与临时骨链**验证中立姿与两个相反极限姿，**定好活动区、支点与接缝再铺连续表面，先给粗权重试动再补细节与附件**；日常调权/雕表情直接在前台 Blender 原位共创（末尾 `ed.undo_push`），里程碑先切回物体模式并原位保存当前工程后跑只读体检脚本。
- **每轮按此 6 步推进**：
  1. **画出运动链**：从支撑/发力端追到身体中心，标明转轴、刚性段、滑移体块与接触面，分别写清**表演输入、控制骨、形变骨与实际皮肤轨迹**；
  2. **同机位复现双姿**：锁定 Basis、中立姿、出错姿、**易受影响的对照姿**及其中间帧，先隔离单个自由度再联动邻关节与支撑，轮换 **骨架叠图 / 素灰无网格 / 线框 / 最终材质**，先看全身剪影，再看**局部斜光**和折缝底面；
  3. **逐层隔离首次偏差**：中立也错先查基础曲面和**静止偏置**；对照纯控制轨迹、无修正蒙皮与完整求值定位根因层，**骨点轨迹稳定仍须核对它在体内的深度与皮肤相对漂移**；
  4. **小步验证再扩范围**：指明具体失效边与动作区间，先试排距与分列跟随，再决定局部增减线、辅助骨或 PSD；**拓扑或骨轴改变后，联锁刷新对应表、蒙皮、修正与动画基线**；
  5. **用反例挑战结果**：重测中立、反向、混合轴、中间帧、支撑交换与对侧，新增一次失败即留存一个复现用例；
  6. **复原、顺手存盘、冷重开复验与交接**：复原全部临时试姿、确认无误写动作，**拓扑变化后立即重选追踪点号**（禁沿用旧编号）；**每波修改准备向用户汇报前，先切 `OBJECT` 模式打好末步 `ed.undo_push` 并顺手原位保存前台 `.blend`（`wm.save_mainfile()`），再在关键绑定/动画交付前用全新独立 Blender 进程重新打开刚存好的 `.blend` 校验依赖环、驱动器、约束与动作未断链**；收尾列清**已改对象、检查范围、保留的接触、保存状态、单位/参照与残留风险角**，交付附《Handoff Spec》。

---

## 3. 意图驱动路由（按需查阅）

| 当前意图 / 遇到的问题 | 专项参考文档（1 跳直达） |
| :--- | :--- |
| 关节折叠（A–F–B）、排距、5 行缺线诊断、3-to-1 局部增减线、身衣对齐与 4 张教学图解 | [references/joint-topology.md](references/joint-topology.md) |
| 逐层形变排错、边界与曲面质量、器官权重分层、刷权避坑与完整 PSD 逆解公式 | [references/deformation-and-psd.md](references/deformation-and-psd.md) |
| VRM 14 骨扭转/P2Design 矫正骨、双骨架解耦、趾行双层 IK、皮膜翼与 *Storm*/Nukorio 混合面绑 | [references/helper-bones-and-creatures.md](references/helper-bones-and-creatures.md) |
| 从设定与物种推导运动链（支承/四足/翼/串联）、画风几何约束、多语种取证与参考模型对照 | [references/motion-design-and-evidence.md](references/motion-design-and-evidence.md) |
| 三层动作测试、11 大部位验收矩阵（含颈头/四足/翼）、多系统隔离与 6 大经典对照病例 | [references/pose-tests-and-cases.md](references/pose-tests-and-cases.md) |
| Blender 16 项场景核查、试姿复原、Rigify 保护、改拓扑迁数据与 `pose_audit.py` 18 参数手册 | [references/blender-rig-ops-and-pose-audit.md](references/blender-rig-ops-and-pose-audit.md) |
| 机娘硬甲、100% 单骨刚性权重、浮动让位护甲骨、零依赖环液压活塞、齿轮夹爪与 FPS 武器 | [references/mechanical-rigid-rigs.md](references/mechanical-rigid-rigs.md) |
| 表情敏捷快出、L/R 防反标、欧美吸引力心法、Live2D 灵魂包、单网格眼部排序与 Warudo/ARKit/VRCFT | [references/expressions-and-acting.md](references/expressions-and-acting.md) |
| 通用 4 段交互控制原语（小拇指控耳/手追扇翅等）与 VRChat / VRM / Warudo / UE5 / Godot 交接契约 | [references/interaction-and-handoffs.md](references/interaction-and-handoffs.md) |
| Blender 4.x / 5.x（含 5.3/5.4+）29 条实测绑定/驱动/形态键/分层动作/镜像与插件高危暗坑与安全恢复 | [references/blender5-rig-gotchas.md](references/blender5-rig-gotchas.md) |

---

## 4. 零依赖构建/预处理脚本库与动态体检分工

下列 **5 个构建与预处理脚本**仅依赖 Blender 4.x/5.x 内置 Python 与 NumPy；后台批处理统一加 `blender --factory-startup --disable-autoexec -b` 并传 `--out work/<report>.json` 落盘，前台 MCP 可用 `runpy.run_path` 直调模块函数。**只读多帧动态体检脚本 `pose_audit.py` 现已统一收归 [ovm-review-tech](../ovm-review-tech/SKILL.md)（`ovm-review-tech/scripts/pose_audit.py`）**。

| 脚本 | 核心能力与替代痛点 |
| :--- | :--- |
| [scripts/avatar_prep.py](scripts/avatar_prep.py) | **Cats 洁净替代**：`audit-bones`（Humanoid/VRM、日文左右、非形变泄漏）、`clean-bones`（严格保护 `Foot` 等零权重结构父骨）、`merge-meshes`（保留形态键并快照还原驱动）、`gen-visemes`（实证复合 15 口型，杜绝假 `Ch`）、`prep-report`。 |
| [scripts/safe_apply_modifiers.py](scripts/safe_apply_modifiers.py) | **含形态键/驱动网格安全应用修改器**：全量快照驱动（表达式/变量/目标/关键帧）→ 无损重建求值形态键 → 恢复全部驱动并在 `--verify-frame` 非静止极限帧复演校验零丢失。 |
| [scripts/weight_hygiene.py](scripts/weight_hygiene.py) | **安全权重体检与清洁**：保护零权重结构父骨/约束/驱动源，清真废组、检孤岛、按 `--max-weights 4`（或 `8`）限权归一、抓 `Deform=OFF` 与镜像泄漏，支持 `--check-rigid` 验硬甲单骨刚性。 |
| [scripts/expr_tools.py](scripts/expr_tools.py) | **表情快出、L/R 防反标与晶格眼烘焙**（改既有角色表情前优先直用）：`verify-lr`（按实测 `+X/-X` 位移质心扫 `suspected_lr_inversions`）、`preview-create/bake/discard`、`split-lr` / `mirror-lr`、`draft-expand`、`bake-lattice-eye`（4 阶串联形态键无损导出晶格眼）。 |
| [scripts/rig_helpers.py](scripts/rig_helpers.py) | **确定性辅助骨生成器**：`add-piston`（被动目标子骨 `0.0000°` 同轴 / 锁定追踪，0 依赖环）、`add-floating-armor`（`Copy Rotation + Limit Rotation`）、`add-twist-bones`（肢体扭转 + P2Design 二分角矫正链）、`add-hair-chains`（多股次级物理枢纽骨、`≥2` 节 VRChat 链强制与 `.L.001` 坏名拦截）。 |

```sh
# 1) 改既有模型表情前必扫 L/R 反标
blender --factory-startup --disable-autoexec -b avatar.blend --python-exit-code 1 \
  --python <ovm-rig-perform>/scripts/expr_tools.py -- verify-lr --object Face --out work/lr_audit.json

# 2) 含驱动/形态键安全应用修改器并在非静止极限帧复验
blender --factory-startup --disable-autoexec -b scene.blend --python-exit-code 1 \
  --python <ovm-rig-perform>/scripts/safe_apply_modifiers.py -- \
  --object Body --modifiers Mirror Subsurf --verify-frame 24 --save out.blend --out work/apply.json

# 3) 多帧动态形变、滑步、刚性与依赖环只读体检（统一调用 ovm-review-tech）
blender --factory-startup --disable-autoexec -b scene.blend --python-exit-code 1 \
  --python <ovm-review-tech>/scripts/pose_audit.py -- \
  --object Body --frames 1 12 24 --contact-bones Foot.L --check-cycles --out work/pose.json
```

---

## 5. 证据链底线与配套技能的清晰分工

- **反作弊与多轮留痕底线**：
  - 绝不把静止中立帧的残差当作动态合格分，也不得用粘死关节、偷偷缩减动作幅度、换光或藏匿部件掩盖穿帮；
  - 应用修改器、迁权或搭连杆后必须在**非静止极限姿势帧**复演并验 `0` 依赖环；**先检查当前窗口的未保存状态，经授权保存后再用独立进程回读，验证驱动、依赖与动作**；
  - 多轮修改用极简日志留存「版本与授权 → **重现失败姿的控制值/动作帧与视角** → 假设与对照 → 改动与回退 → 下次必测」（**跨会话续作前先确认当前模型仍对应这条记录**），并诚实写明未实测的外部运行时与残留风险角。
- **底座与建构**：环境/双 MCP、`scene_probe.py` 与 `view_studio.py` 见 [ovm-core](../ovm-core/SKILL.md)；原生四边面拓扑与 `cage.py` 见 [ovm-poly-topology](../ovm-poly-topology/SKILL.md)；有机头面与躯干服装分别见 [ovm-head-face](../ovm-head-face/SKILL.md) 与 [ovm-body-wardrobe](../ovm-body-wardrobe/SKILL.md)；硬表面装甲/武器见 [ovm-hardsurface](../ovm-hardsurface/SKILL.md)。
- **LookDev 与双验收**：材质、着色、单网格眼槽序与穹顶法线见 [ovm-lookdev](../ovm-lookdev/SKILL.md)；灰泥形体与审美视觉复核见 [ovm-review-aesthetic](../ovm-review-aesthetic/SKILL.md)；单帧拓扑、贴图与多帧动态技术门禁（含 `pose_audit.py`）见 [ovm-review-tech](../ovm-review-tech/SKILL.md)。

## 按症状选试姿

| 用户看到的现象 | 先试什么 | 具体做法 |
| --- | --- | --- |
| 趾行腿一弯就像软管，或下蹲时小腿多一截 | 固定大腿弯膝，再保持膝角改变飞节角度，最后双脚着地下蹲 | [膝前、膝窝和飞节分开查](references/digitigrade-knee.md) |
| 握爪僵硬，指垫压下去没反应或松开还留坑 | 手离开身体做同一手势，再逐指接触、滚腕、松开 | [掌弧与接触挤压](references/deformation-and-psd.md#手势和接触挤压) |
| 兽人笑起来只有嘴在动 | 固定头部，分开试张口、提颊、笑眼，再看半程 | [短吻的笑容](../ovm-head-face/references/muzzle-short.md#笑起来只有嘴在动) |
| 低腕抬肘时肩线塌陷，或道具离身 | 保持腕部接触，单独移动肘部目标，再套回衣物 | [持物和还原](references/interaction-and-handoffs.md#贴身持物与还原) |
