# 通用辅助骨、双骨架解耦、非人生物与风格化混合面绑

> 本手册沉淀跨引擎通用辅助骨配方（VRM 1.0 14 骨扭转/瞄准链、P2Design 零脚本矫正骨）、CGDive 双骨架解耦架构、趾行/四足/皮膜翼等非人生物绑定机制、Blender Studio *Storm* 与 Nukorio 风格化混合面绑，以及随技能附带的零依赖确定性脚本用法。

**目录**
- [1. 通用辅助骨配方与双骨架解耦](#1-通用辅助骨配方与双骨架解耦)
- [2. 趾行后腿、四足肩胛滑移与多肢步态](#2-趾行后腿四足肩胛滑移与多肢步态)
- [3. 皮膜翼、羽翼、蝶翼与次级物理链](#3-皮膜翼羽翼蝶翼与次级物理链)
- [4. 影视与风格化混合面绑及晶格眼导出](#4-影视与风格化混合面绑及晶格眼导出)
- [5. 零依赖辅助骨与资产整理脚本速查](#5-零依赖辅助骨与资产整理脚本速查)

---

## 1. 通用辅助骨配方与双骨架解耦

### 1.1 为什么通用辅助骨优先于纯离线驱动与保体积开关？
- **离线 vs 实时引擎分水岭**：Blender 的 `Armature → Preserve Volume`（双四元数蒙皮）、双 Armature 叠加（第 2 个开 `Multi Modifier + Preserve Volume` 配合局部顶点组遮罩）以及 `CorrectiveSmooth`（如 *Snow* 实测 `factor=0.667, iter=2, LENGTH_WEIGHTED, rest_source='BIND'`）在 **Blender 离线渲染** 中极高效（可把所需姿势修正键砍半）；但导出到 Unity / VRChat / VRM / UE5 等默认线性矩阵蒙皮的实时引擎时**会全部失效**。
- **跨平台通用正道**：坚持 **`合理布线 → 分列权重 → 通用扭转/二分角/瞄准辅助骨（消化 80–90% 关节塌陷与拧糖纸）→ 仅最后 10–20% 软组织残差补稀疏 PSD 修正键`**。通用辅助骨仅依赖原生旋转/瞄准约束，**零 Blendshape 显存税、零 Python 驱动依赖、在 Blender / VRM 1.0 `VRMC_node_constraint` / Unity `VRC Constraints` / UE5 中零延迟 100% 复现**。

### 1.2 VRM 1.0 官方 14 根扭转/瞄准辅助骨黄金配方
提取自 pixiv 官方标杆 `VRM1_Constraint_Twist_Sample.vrm`（左右对称 7×2 = **14 根**，直接对应 `VRMC_node_constraint`，亦可作为任何实时人形母版的标准辅助骨基线；可用 `scripts/rig_helpers.py add-twist-bones` 快速生成）：

| 辅助骨名称（L 侧示例） | 约束类型 | 源骨骼 (`source`) | 权重 (`weight`) | 作用轴 (`Axis`) | 工程作用 |
| :--- | :--- | :--- | :---: | :--- | :--- |
| `J_Roll_L_UpperArm` / `Roll_UpperArm.L` | `roll` / `Copy Rotation(Local)` | `UpperArm.L` | `0.5` | `X`（长轴） | 分担 50% 大臂自转，防三角肌拧麻花 |
| `J_Roll_L_LowerArm` / `Roll_LowerArm.L` | `roll` / `Copy Rotation(Local)` | `Hand.L` | `0.5` | `X`（长轴） | 分担 50% 前臂旋前/旋后扭转，消灭腕部拧糖纸 |
| `J_Roll_L_Hand` / `Roll_Hand.L` | `roll` / `Copy Rotation(Local)` | `Hand.L` | `1.0` | `X` | 100% 传递手腕滚转至袖口/护腕/腕表 |
| `J_Roll_L_Elbow` / `Roll_Elbow.L` | `roll` / `Copy Rotation(Local)` | `LowerArm.L` | `0.5` | `Y`（弯轴） | 50% 肘部弯折角平分骨，零形态键保肘体积 |
| `J_Aim_L_Shoulder` / `Aim_Shoulder.L` | `aim` / `Damped Track` | `LowerArm.L` | `1.0` | `+X` | 三角肌瞄准肘部，防抬臂肩窝塌陷 |
| `J_Aim_L_TopsUpperArm` / `Aim_TopsUpperArm.L` | `aim` / `Damped Track` | `LowerArm.L` | `1.0` | `+X` | 外套袖山随大臂平滑瞄准不穿模 |
| `J_Aim_L_UpperLeg` / `Aim_UpperLeg.L` | `aim` / `Damped Track` | `LowerLeg.L` | `1.0` | `-Y` | 大腿软组织瞄准膝向，防坐姿胯部塌陷 |

- **实证拓展基准**：
  - 官方 `Seed-san.vrm` 用 **23 条 `rotation (weight=1.0)` 约束**将外挂机械臂（`robo_shoulder.L` → `robo_f_pinky.03.L`）与人形左臂完全同步，是 VRM 1.0 外骨骼/义体联动的标准范式；
  - 现代高精度二次元手游骨架规模参考（`StellarToon.blend` 附带 `Art_Yukong` / `Avatar_Bronya` 实测 **271–281 根形变骨**）：发 53–55、眼 30、裙摆 22–26、眉 13、唇 12、耳/尾 6–8、肩/肘各 4、肩胛 2、胸 4。

### 1.3 P2Design 弯折保体积矫正骨（零 Python 驱动，支持动画师二次塑形）
适用于肘、膝、肩胛、手腕与手指第二指节等 90°–135° 易呈“吸管折塌”的铰链（兼容 Unity / UE / Godot 原生蒙皮且安全通过 `--disable-autoexec`）：
1. **双侧配骨**：在铰链处建背侧骨节矫正骨 `*_Cor`（如 `f_index.02_Cor.L`）与内侧软组织/脂肪垫挤压骨 `*_Cor_fat`（如 `f_index.02_Cor_fat.L`），父级指向近端形变主骨（如 `DEF-f_index.01.L`）。
2. **两条零脚本约束**：
   - **约束 1 — 二分角跟随**：`Copy Transforms` 指向远端形变骨（如 `DEF-f_index.02.L`），`Mix = Replace`，**`Influence = 0.500`** → 远端弯曲 90° 时稳定停在 45° 角平分线上；
   - **约束 2 — 弯折保体积膨胀**：`Transformation` 指向远端形变骨：
     - `Map From`：`Rotation (Auto Euler)`，`X Min = 0°` → `X Max = 90°`；
     - `Map To`：`Scale`，`Z Source Axis = X`，`Z Min = 1.000` → **`Z Max = 1.200`（背侧骨节） / `1.300`（内侧脂肪垫）**，`Mix = Multiply`。
3. **Rigify Metarig 无损集成**：Metarig 上将矫正骨 Rigify Type 设为 **`basic.super_copy`**，勾选 **`Control`（`Widget = diamond`）**、**`Deform`** 与 **`Relink Constraints`**；利用 Rigify 约束名前缀路由规则——`CTRL-...` 开头自动挂到控制骨，`DEF-...` 开头自动挂到形变骨，既自动驱动又暴露菱形控件供动画师在复杂双轴姿势下手调微修。
4. **刷权要点**：只给关节背侧棱线与内侧软肉赋予平滑梯度权重，保持与近/远主骨归一化总和为 `1.0`。

### 1.4 「Game Rig ← Control Rig」双骨架解耦架构（CGDive 跨引擎标准）
当既要在 Blender 内享受 Rigify / IK-FK 切换 / B-Bone / 反向脚的极致控制，又要向 Unity / UE / Godot 导出 100% 干净骨架（避免控制骨与非等比缩放爆炸）时：
1. **`Game Rig`（纯形变导出骨架）**：仅包含目标引擎所需的纯 `DEF` 形变骨与通用辅助骨，严格遵守引擎逻辑父子链（如 `lower_arm → upper_arm → clavicle → chest`），零控制骨、零多余缩放约束。
2. **`Control Rig`（动画师表演骨架）**：任意复杂控制器（Rigify、IK/FK、B-Bone、反向脚），**全员 `use_deform = False`**。
3. **唯一桥接（严禁跨骨架父子化！）**：给 `Game Rig` 的每根形变骨添加一条 **`Copy Transforms`** 约束指向 `Control Rig` 同名骨骼（可用极简 Python 循环按骨名批量绑定）。
4. **烘焙交付流**：动画师全程在 `Control Rig` 上 K 帧 → 导出前选中 `Game Rig` 执行 **`Bake Action`**（勾选 `Visual Keying` + `Clear Constraints`）→ 最终只导出 `Game Rig` + 网格。

---

## 2. 趾行后腿、四足肩胛滑移与多肢步态

### 2.1 趾行后腿（Digitigrade Hind Leg）双层平行四边形 IK（P2Design 实证）
- **生物力学纠偏**：狼、犬、大猫与趾行福瑞后腿上那个“向后弯的关节”**不是反膝，而是抬离地面的脚踝（飞节 / 跗关节 / Hock）**；真正的膝盖（Stifle）藏在更靠上的股骨底端。因此从髋到爪掌有 **3 段活跃承重骨**（`Thigh → Calf → Metatarsus/Foot`）。严禁把 3 段强塞进单条 `Chain Length = 3` 的 Blender IK 链（会立即失控翻折，无法稳定定姿）。
- **双层并行 IK 架构**：
  1. **外层 2 骨虚拟平行四边形**（`MCH-SECONDARY-THIGH` + `MCH-SECONDARY-FOOT`）：在真实 3 段链旁并行架设 2 骨 IK（`Chain Length = 2`，目标指向 `CTRL-IK-FOOT`，启用 **`Use Tail`** 与 **`Stretch`**），先将髋到掌的宏观弹性压缩收束进稳定无奇点的 2 骨解算器；
  2. **内层真实 3 段链（`MCH-THIGH → MCH-CALF → MCH-FOOT`）+ 独立飞节微调（`CTRL-FOOT-ROT` & `CTRL-IK-CALF`）**：由外层平行四边形联动驱动三关节同步折叠伸展，同时保留独立 **`CTRL-FOOT-ROT`**，允许动画师在爪掌 IK 钉死地面不动的前提下，自由前后微调飞节倾角与蹬地蓄力；
  3. **防 180° 翻转铁律**：Edit Mode 下全腿所有机制骨与控制骨统一执行 **`Recalculate Roll → Global +Z Axis`**，根治奔跑高抬腿时的 180° 万向节翻转。
- **人形动捕/控制器输入映射到长跖段（关键防坑）**：
  - 将人形输入的中立零位校准到角色的自然站姿，用相对转动驱动跗轴；趾根负责前掌翻滚，跖段保持整体刚度；
  - 验证是否需要随屈膝深度平滑改变跗轴增益，并单独测试足部内外倾、反向伸展与长轴旋转；
  - **严防角度双倍叠加**：绝不可把同一个旋转角同时加在父骨和辅助骨上！
- **实时 Humanoid 兼容与 UE5 Mod 分流**：
  - **自主绑定导出 Unity / VRChat / VRM**：保持标准可识别主链 `Hips → UpperLeg → LowerLeg(Shin) → Foot(Hock) → Toes`，用 `Patella`（髌骨半跟随）与 `Hock` / `Achilles` 辅助骨承接形变，**严防清理工具误删零直接权重但承担结构父级的 `Foot` 骨**（见 `scripts/weight_hygiene.py`）；
  - **不可变宿主骨架游戏 Mod（如 UE5）**：严禁拉歪宿主腿骨（必致滑步与 Hitbox 违规），改用四级视觉欺骗谱系（借高跟踝折角伪装半趾行 / 直柱腿骨+上宽下收裤管+巨爪），详见 [interaction-and-handoffs.md](interaction-and-handoffs.md)（UE5 游戏 Mod 契约）。

### 2.2 四足肩胛滑移与多肢步态协调
- **先画支撑时序与躯干滑动**：动骨前先画胸廓、骨盆、肩带与四足触地时序图（详参 [motion-design-and-evidence.md](motion-design-and-evidence.md)）。四足前肢根（肩胛）可相对胸廓表面沿弧线滑移，先确定肩胛走向与旋转/滑移自由度，再定肱骨头轨迹。
- **前后肢分工与共脊柱节奏**：逐一辨认前肢的肩胛/肘/腕与后肢的髋/膝/跗/趾，避免把前腕与后跗混用同一折叠方向；让前后肢共享脊柱起伏与侧弯节奏，同时保留每条肢体独立换脚与偏载承重能力。
- **圆短体型与埋入关节**：体型圆短或皮毛厚重的生物，关节往往埋在可见轮廓体内——务必同时跟踪真实骨点轨迹与表面可见体块，切忌把最宽截面误当旋转轴心。
- **多足相位表**：6 足/8 足或节肢角色直接沿用接触时序表逐足排相位，硬壳各段独立转动时将接缝与遮盖余量作为设计一部分。

---

## 3. 皮膜翼、羽翼、蝶翼与次级物理链

### 3.1 皮膜龙翼 / 蝙蝠翼：纯四边拓扑 vs GoodGood 布料混合法
- **切忌拿刚性鸟羽预设硬改皮膜**：Rigify / Auto-Rig Pro 的 `bird_wing` 面向刚性层叠鸟羽，强套在蝙蝠/恶魔/西方龙的弹性连片皮膜（Patagium）上不仅指间刷权如地狱，收翼时还会硬折穿插。
- **拓扑基础**：以腕关节为枢轴，沿主梁、前缘与 4 根翼指骨（Wing Phalanges）铺放射扇形纯四边面皮膜，兼顾根到尖、前缘到后缘的采样与对角线剪切（避免所有扇区挤死在翼根单点），留自然凹弧后缘。
- **GoodGood 布料混合绑定（离线高表现推荐）**：
  1. **修改器栈顺序铁律**：**`Armature` 修改器务必置于 `Cloth` 修改器上方**（骨骼先完成大开合与扇动，再由 Cloth 接管两指间皮膜受力）；
  2. **`Pin` 顶点组锁定骨架脊线**：仅沿翼臂与 4 根翼指脊线刷入 `Pin` 顶点组（指间膜区用粗放权重即可）；
  3. **`Shrinking Factor`（收缩系数）**：在 `Cloth → Shape` 调节 `Shrinking Factor` 配合高张力刚度，使张翼时皮膜自然绷直、收翼时柔和起风压鼓包与自然折叠褶皱。
- **实时引擎膜翼策略**：实时导出前移除实时 Cloth 修改器，用指骨扇区骨链 + 清晰主梁/后缘权重（必要时辅以展/收双形态键）控制张紧度，掠视核对背面、三角化方向与层叠穿模。

### 3.2 鸟翼（羽翼）、蝶翼与耳尾/衣摆次级物理链
- **鸟翼 / 羽翼**：按初级/次级/覆羽列铺错层刚性或半刚性羽片骨链，明确各扇区收拢先后顺序与层叠间隙，停栖收纳时从掠视角逐帧检翼缘不穿背。
- **蝶翼与薄翼**：以翼根摆动 + 沿展向扭转 + 弦向弯度为主要控制量，重点测试升降拍、换向、单翼差动与收拢；前后翼覆盖须在掠视角看清前后关系。
- **裙摆 / 披风 / 头发物理链双轨策略（静态自然本体优先于硬掰避让）**：
  - *前置纪律*：先在无骨骼弯折与无碰撞干扰下（必要时隐藏身体）把头发、毛簇、衣摆或披风的静态底模捋顺，再顺自然垂落形态对齐骨骼与刷权，**绝不靠掰歪底模或给单段演示动画硬 K 假帧去躲避身体**；
  - *离线可控动画（P2Design / 布料引导骨方案）*：用**Blender 布料模拟驱动引导网格/骨骼 + 身体碰撞体**（或骨骼链 + `Limit Distance` / 腿骨外推假碰撞约束 + 惯性弹簧阻尼），让头发与衣摆在恢复身体后沿肩背肢体自然滑开；
  - *实时引擎*：预留干净串行骨链与清晰枢纽根父级，交由目标运行时 `VRC PhysBone`、`VRM SpringBone` 或 Unity `Magica Cloth 2` 配合身体碰撞体解算（参数参考见 [interaction-and-handoffs.md](interaction-and-handoffs.md)）。
- **多股悬挂/毛发/飘带次级物理链的枢纽骨架构与镜像防坑**（适用于任何同一运动域下的多股次级物理束——发束、颊毛/胸毛、发带、流苏、长羽等，不止于毛发）：
  1. **非形变枢纽骨收口（Hub Architecture）**：不要把几十根次级物理链散乱直挂在 `Head` 或 `Chest` 上——按所属运动父骨设立非形变枢纽骨（例如头部毛发组用 `Fur-HeadBase → Head`，胸毛/颈饰组独立用 `ChestFur-Base → Chest`），组内全部链根以 **`use_connect = False`（Keep Offset）** 挂入各自枢纽骨；到 Unity/VRChat 中仅需在枢纽骨挂 **1 个 `VRCPhysBone`（`Multi-Child Type = Ignore`）** 即可统一驱动全组子链；
  2. **VRChat `≥2` 节骨链硬约束 vs VRM 差异**：在 VRChat 中，每条期望摆动的 `VRCPhysBone` 子链必须包含 **至少 2 根相连骨骼（`use_connect = True`）**，单骨叶子链会静默冻结不动（而 VRM `SpringBone` 可靠虚拟尾端驱动单骨叶子）；
  3. **Armature X-Mirror 纯按名驱动与 `.L.001` 静默失效坑**：Blender 骨架 X-Mirror 与 `Symmetrize` 严格按末尾 `.L/.R` 名称匹配而非空间坐标——在 Edit Mode 中直接 `Shift+D` 复制 `.L` 链会生成 **`Hair.L.018`**，令 X-Mirror 彻底静默失效！编号必须放在左右后缀之前（如 `Hair_02.L` ↔ `Hair_02.R`），并拦截任何匹配 `\.([LR])\.\d+$` 的坏名（可直接使用 `scripts/rig_helpers.py add-hair-chains` 自动构建并审计）。
- **耳 / 尾 / 触角与分体无缝黑魔法**：
  - 串联附肢先固定根部附着区，以**近端发力、末端追随、反向制动**三帧检验弯曲传递，查对侧权重串扰与逆光下接口露边；
  - *无拓扑焊接的卡通滑动肩/分件法（Blender Studio `Sprite` 实测）*：分体手臂不与躯干焊接，改用 **`Shrinkwrap`（贴附躯干）→ `Vertex Weight Mix`（肩部渐变）→ `Data Transfer (CUSTOM_NORMAL, POLYINTERP_NEAREST)` → `Data Transfer (VColors)`** 实现无缝过渡着色，同样适用于二次元分体颈肩与模块化换装。

---

## 4. 影视与风格化混合面绑及晶格眼导出

### 4.1 雕塑后、精拓前的「缩裹快速表情验型」（Julien Kaspar 高杠杆习惯）
在进入漫长重拓扑与 UV 前，先用简化低模头挂 **`Shrinkwrap`（用顶点组将口腔内部与眼眶内部排除在外）**，快速捏出 5–8 个大笑/怒吼/哭泣测试键并配帧 0/1 翻页 + 旁侧纯黑剪影视口验型——把昂贵的比例与鼻唇距返工前移到零成本粗模阶段。

### 4.2 Blender Studio *Storm* 四层混合面绑架构（KISS 原则）
顶尖影视风格化面绑从不死守纯形态键（缺自由滑移）或纯 B-Bone（易拉出缺乏艺术定型的“香肠嘴”），而是采用四层混合架构：
1. **基底 — 下颌骨 + `SurfaceDeform` 牙齿代理**：`Jaw` 骨承接大开合骨架运动；高模硬牙齿不直接刷骨架权重，而是像 *Snow* 一样通过 **`SurfaceDeform`** 绑在极简平滑代理带上，确保大笑/咆哮时单颗牙齿不扭曲。
2. **唇与眼睑 — 单边循环提取丝带（Ribbon Guide）+ 三曲线「橄榄球」权重**：
   - 直接从最终嘴唇/眼睑网格复制分离一条原始边环做代理丝带（替代脆弱 NURBS 曲线），把唇/睑微骨吸附其上；
   - **三曲线橄榄球权重原则（Three-Curve / Football Principle）**：左、中、右三段钟形权重平滑叠加，但在**两侧嘴角/眼角处形成陡峭尖锐衰减（整体包络如美式橄榄球尖端）**，只需极少宏观控件即可在任何大笑/怒吼下守住利落嘴角；
   - **Lip Zipper**：上下唇丝带顶点间直接做权重插值实现平滑拉链闭唇；
   - **贴球眼睑**：眼睑不用 `Stretch-To` 骨，而用**定长 `Damped Track` 骨**紧贴眼球球面滑动，配独立 Blink Height 引导线实现眼球转动牵引眼睑（Fleshy Eye）。
3. **眉与颊 — 贴颅滑动 6 轴形态键 + 深度轴锁定**：
   - 将眉与颊拆分为 `+X/-X/+Y/-Y/+Z/-Z` 独立方向形态键并在制作时 **`Shrinkwrap` 贴附基础颅骨曲面**，确保皱眉/挑眉紧贴头骨滑动不穿壳离骨；
   - 借鉴 Sony Imageworks 经验，将主眉/嘴角控制器的**前后深度轴（Y/Z）剥离到次级辅助骨**，防止动画师快摆时把脸拽崩；组合姿态用 `Pose Shape Keys` 补体积。
4. **顶层挤压拉伸 + `Override Transform` 破解贴脸控件依赖环**：
   - 全局或分区 `Lattice`（如 *Snow* 拆左颊/右颊/面罩 3 组、*Sprite* 拆 8 组）提供顶层卡通张力；
   - **严禁**给驱动形态键的控制骨直接挂回指脸皮的 `Vertex/Surface` 约束（必触发 `Shape Key → 网格形变 → 控制骨约束 → 驱动 Shape Key` 致命 **Depsgraph Dependency Cycle**！）；
   - **无损正解**：控制骨本体不挂回指约束，利用骨骼自定义形状的 **`Override Transform`** 机制由轻量代理层驱动视觉 Gizmo 贴脸位置，永远丝滑贴脸且 **`0` 依赖环**。

### 4.3 卡通兽吻「放射状太阳光 B-Bone 嘴绑」与「晶格异形眼无损跨引擎导出」（Nukorio 双绝技）
1. **放射状太阳光 8 段 B-Bone 嘴绑（宽兽吻咆哮/歪嘴神器）**：
   - 摒弃“沿唇线串联短骨链”（大幅歪嘴时必折出多边形锯齿），改为沿口周放射线布设多根 **`Segments = 8` 的 Bendy Bones**（根贴唇缘、尾向外垂直辐射至吻部与脸颊绒毛区）；
   - 外圈由 **4 个主柄（上中、下中、左角、右角）** 构成的闭合 B-Bone 轮廓控大弧 + 视觉分色分层控制器（绿=下颌大开合 → 黄=宏观唇弧 → 红=脸颊拉扯 → 蓝=局部微调 `TWK` 骨），大幅甩歪嘴角时周边毛发与面片呈样条顺滑过渡（跨引擎导出时烘焙为动画或转存形态键）。
2. **晶格异形眼跨引擎导出（4 阶串联 `Relative To` 形态键）**：
   - **死穴**：大眼福瑞/二次元角色常靠 `Lattice` 把眼球压扁贴合大眼眶，但 Unity / VRChat / Unreal **不支持 Lattice 修改器**；若只烘单张 `Eye_LookLeft`，线性插值会在 50% 处沿弦线内塌穿模。
   - **无损正解**（已封装进 `scripts/expr_tools.py bake-lattice-eye`）：
     1. 沿眼控转动位移按 **`0 → 0.05 → 0.10 → 0.15 → 0.20`** 等距采样 4 级静态快照，应用为 4 个形态键（`Eye_LookLeft1..4`）；
     2. 在 Shape Keys 面板让后一级 `Relative To` 逐级指向前一级（如 `Eye_LookLeft3` 相对 `Eye_LookLeft2`），消除叠加漂移；
     3. 用分段斜坡 Driver F-Curve 错开各键激活区间（如 `[0,0.05]`、`[0.05,0.10]`、`[0.10,0.15]`、`[0.15,0.20]` 线性爬升至 `1.0` 并保持）；
     4. 删除 `Lattice` 后导出，引擎端零晶格开销且眼球沿 4 段折线完美贴合曲面滑动零塌陷。

---

## 5. 零依赖辅助骨与资产整理脚本速查

以下脚本均位于 `<ovm-rig-perform>/scripts/`（仓库内为 `skills/ovm-rig-perform/scripts/`），仅依赖 Blender 内置 Python 与 NumPy，后台一律加 `blender --factory-startup --disable-autoexec -b` 并传 `--out work/<report>.json` 落盘：

```sh
# 1) 生成肢体扭转骨 + P2Design 二分角矫正骨（零 Python Driver，自动校验 0 依赖环）
blender --factory-startup --disable-autoexec -b rig.blend --python-exit-code 1 \
  --python <ovm-rig-perform>/scripts/rig_helpers.py -- add-twist-bones \
  --armature Rig --upper-bone UpperArm.L --lower-bone LowerArm.L --end-bone Hand.L \
  --side .L --twist-segments 1 --corrective-scale-z 1.20 \
  --save rig_with_helpers.blend --out work/twist.json

# 2) 生成浮动护甲骨（Copy Rotation + Limit Rotation）或无环液压活塞（详参 mechanical-rigid-rigs.md）
blender --factory-startup --disable-autoexec -b rig.blend --python-exit-code 1 \
  --python <ovm-rig-perform>/scripts/rig_helpers.py -- add-floating-armor \
  --armature Rig --parent-bone Clavicle.L --driver-bone UpperArm.L \
  --head 0.15 0.0 1.42 --tail 0.24 0.0 1.38 --name Armor_Shoulder.L --influence 0.35 \
  --min-deg 0 -15 -15 --max-deg 75 15 15 --save out.blend --out work/armor.json

# 3) 安全权重体检与清洁（严格保护零权重结构父骨 Foot/约束/驱动源，限 4 骨归一、抓孤岛与镜像泄漏）
blender --factory-startup --disable-autoexec -b rig.blend --python-exit-code 1 \
  --python <ovm-rig-perform>/scripts/weight_hygiene.py -- \
  --object Body --max-weights 4 --mirror X --detect-islands \
  --clean-empty --strip-non-deform --apply-limit \
  --save rig_clean.blend --out work/weights.json

# 4) 零依赖 Cats 替代（骨骼审计 / 保护结构父骨清理废叶骨 / 合并网格保留驱动 / 15 口型复合生成）
blender --factory-startup --disable-autoexec -b avatar.blend --python-exit-code 1 \
  --python <ovm-rig-perform>/scripts/avatar_prep.py -- audit-bones \
  --armature Armature --out work/bone_audit.json

# 5) 晶格异形眼 4 阶串联形态键无损烘焙（跨 Unity/VRChat/UE 导出）
blender --factory-startup --disable-autoexec -b avatar.blend --python-exit-code 1 \
  --python <ovm-rig-perform>/scripts/expr_tools.py -- bake-lattice-eye \
  --object Eye.L --control-object Rig --control-bone EyeCtrl.L \
  --axis ROT_Z --steps 4 --max-value 0.20 --prefix Eye_LookLeft --remove-lattice \
  --save avatar_export.blend --out work/lattice_eye.json
# 6) 生成多股毛发/飘带次级物理枢纽骨与 >=2 节骨链（自动拦截 .L.001 镜像坏名并校验 0 依赖环）
blender --factory-startup --disable-autoexec -b rig.blend --python-exit-code 1 \
  --python <ovm-rig-perform>/scripts/rig_helpers.py -- add-hair-chains \
  --armature Rig --parent-bone Head --hub-name Fur-HeadBase \
  --chains-json work/hair_chains.json --min-bones 2 \
  --save rig_with_hair.blend --out work/hair_chains_report.json
```
