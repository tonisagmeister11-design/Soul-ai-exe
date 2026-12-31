# 刚体机械绑定：机娘硬甲、零依赖环液压活塞与武器装配

> 本手册针对机娘外骨骼、机甲关节、战术装备与 FPS 武器，彻底根治“金属板弯成橡皮泥”、护甲穿模与双向液压杆 1 帧滞后/依赖环，全部基于 Blender 4.x/5.3.1 原生约束与实测开源机械 Rig 规律。

**目录**
- [1. 刚性绑定第一铁律：消灭橡皮泥金属](#1-刚性绑定第一铁律消灭橡皮泥金属)
- [2. 跨关节浮动让位护甲骨（Floating Armor）](#2-跨关节浮动让位护甲骨floating-armor)
- [3. 零依赖环液压活塞双正解（0.0000° 共轴追踪）](#3-零依赖环液压活塞双正解00000-共轴追踪)
- [4. 齿轮啮合、夹爪联动与柔性管线/弹簧](#4-齿轮啮合夹爪联动与柔性管线弹簧)
- [5. FPS 可动武器与换弹脱钩（Child Of）](#5-fps-可动武器与换弹脱钩child-of)
- [6. 半刚性战术装备：「背带随衣、包体刚性」法则](#6-半刚性战术装备背带随衣包体刚性法则)

---

## 1. 刚性绑定第一铁律：消灭橡皮泥金属

硬表面零件在真实世界不会像皮肤那样跨关节拉伸。Blender 5.3.1 实测 5 套工业级开源机械 Rig 的顶点刚性度均在 **99.56%–100.00%**：
- **单骨刚性蒙皮**：`vintage_hand_drill.blend`（4,363/4,363 顶 = **100.00%**）、`cannon_01.blend`（22,001/22,001 顶 = **100.00%**）、`desk_lamp_arm_01.blend`（11,528/11,579 顶 = **99.56%**，其余为柔性段）；
- **直接骨父级（CAD/URDF 离线预览）**：`g1_humanoid.blend`（36/36 件全 `BONE` 父级 + 29 自由度全设 `LIMIT_ROTATION`）、`wxai_follower.blend`（13/13 件 `BONE` 父级 + 6 `LIMIT_ROTATION` + 2 `LIMIT_LOCATION` 平行滑轨夹爪）。

### 1.1 两种刚性绑定方式与选型边界
| 方式 | 实现做法 | 适用场景 | 注意事项 |
| :--- | :--- | :--- | :--- |
| **单骨架 100% 单骨蒙皮（首选）** | 所有零件共享同一 `Armature` 修改器；在 Edit Mode 按 `L`（Select Linked）全选单个硬甲片/关节鼓/铆钉组，将其从所有其他顶点组移除，**仅对唯一目标骨指定 `Weight = 1.0`** | **游戏引擎（Unity / UE5 / VRChat / VRM）及通用生产母版** | 跨引擎 100% 通用；合并零件成单网格合批渲染时依然保刚性 |
| **物体级直接骨父级（`parent_type='BONE'`）** | 选中零件 → `Shift` 选骨架切 Pose Mode 选目标骨 → `Ctrl+P → Bone` | 仅限 Blender 内部离线动画、CAD/URDF 机器人装配预览 | **UE / Unity 等多数游戏导出链不认物体级 `BONE` 父级**，且大量独立物体增高 Draw Call |

### 1.2 模块化关节库、硬软分轨与自动刚性审计
- **严禁对硬甲使用 `With Automatic Weights`**：热力扩散必然在关节附近生成渐变权重，导致小臂甲、胫甲或枪身弯曲成香蕉。
- **4 种可复用机械关节原语**：在制作肩/肘/腕/髋/膝/踝前先建比例统一的微型库件——**圆鼓铰链（Drum Hinge）**、**双轴 U 形叉（Clevis）**、**球窝万向节（Ball Socket）**、**双截液压活塞（Telescoping Piston）**，配肘膝处深色**波纹橡胶软节（Accordion Sleeve）**，通过实例复用一键统一机械语言。
- **脸与头盔硬软分轨**：机娘头部保持有机人脸同心环蒙皮/形态键，面部护板与头盔机械件作为独立连通岛以 `1.0` 权重绑在 `Head` 或独立开合面罩骨上，绝不强行拓扑缝合。
- **零件级与动态级双脚本刚性自检**：
  1. 静态权重自检：`scripts/weight_hygiene.py --object <ArmorMesh> --check-rigid` 核查每个连通网格岛是否 100% 归属单一形变骨（`weight == 1.0` 且无第二骨泄漏）；
  2. 动态边长漂移与依赖环自检：必须传入至少 2 帧（基线帧 + 极限弯曲帧），运行 **`ovm-review-tech/scripts/pose_audit.py --object <ArmorMesh> --frames 1 24 --check-rigid --check-cycles --out work/mecha_audit.json`** 校验同岛内边长应变漂移 `<= 0.001`（刚体应为 `0.0000`）且 `0` 依赖环（注意：若仅检单帧，脚本会如实返回 `verdict: "degraded"` 提示动态漂移未测）。

---

## 2. 跨关节浮动让位护甲骨（Floating Armor）

肩甲（Pauldrons）、裙甲、大腿侧盾甲、重装膝盖甲与护肘若死绑在躯干上，抬肢必穿模；若死绑在四肢上，抬臂必把肩甲直插进锁骨或把裙甲掀起穿腹。

### 2.1 标准浮动护甲约束配方
可使用 `scripts/rig_helpers.py add-floating-armor` 一键生成：
1. **层级**：建立独立形变辅助骨 `Armor_Shoulder.L`（位于甲片铰链/悬挂载荷点），父级挂在近端稳定骨（如 `Clavicle.L` / `Chest` / `Pelvis`），保持 `Keep Offset`。
2. **阻尼半跟随**：给护甲骨添加 **`Copy Rotation`** 约束：
   - `Target` = 当前骨架，`Subtarget` = 驱动肢体骨（如 `UpperArm.L` / `UpperLeg.L`）；
   - `Target Space = LOCAL`，`Owner Space = LOCAL`；
   - `Mix = ADD`（或 `REPLACE` 配合静止对齐），**`Influence = 0.30 – 0.50`**（肩甲常用 `0.35–0.45`，前裙甲常用 `0.40–0.55`）。
3. **单向防穿限位**：紧接其后叠加 **`Limit Rotation`**（`Owner Space = LOCAL`，勾选 `Affect Transform` 视动画师手调需求而定）：
   - 封死向内穿入躯干的负角度（例如设 `Min X = 0°`、`Max X = +75°`），确保肢体回收或反伸时护甲稳停在自然贴身位，抬肢时顺滑外翻让位。
4. **进阶非线性映射**：若需要“前抬腿时前裙甲大翻、后伸腿时不动、侧抬腿时同步微外摆”，改用 **`Transformation`** 约束（`Map From: Rotation` → `Map To: Rotation`，关闭 `Extrapolate`），零 Python Driver，跨平台极稳。
5. **权重**：整片硬甲（含其上螺栓/装饰）**100% 单骨绑定**到 `Armor_*` 骨，保持刚性不软弯。

```sh
# 一键生成肩甲/裙甲防穿模浮动护甲骨（自动校验 0 依赖环）
blender --factory-startup --disable-autoexec -b mecha.blend --python-exit-code 1 \
  --python <ovm-rig-perform>/scripts/rig_helpers.py -- add-floating-armor \
  --armature Rig --parent-bone Clavicle.L --driver-bone UpperArm.L \
  --head 0.16 0.0 1.44 --tail 0.26 0.0 1.38 --name Armor_Shoulder.L \
  --influence 0.40 --min-deg 0 -15 -15 --max-deg 75 15 15 \
  --save mecha_armor.blend --out work/floating_armor.json
```

---

## 3. 零依赖环液压活塞双正解（0.0000° 共轴追踪）

### 3.1 为什么短视频常见的“互指 `Damped Track`”是错的？
许多初级教程会教：`Piston_A` 挂 `Damped Track → Piston_B`，同时 `Piston_B` 挂 `Damped Track → Piston_A`。
- **实测故障**：在 Blender 4.x/5.3.1 中立即触发 **`WARNING Dependency cycle detected`**！动画播放与渲染时出现 **1 帧滞后（轴线错位、活塞杆穿出缸筒、渲染抖动）**。

### 3.2 正解方案 A：被动目标子骨法（推荐，5.3.1 实测 0.0000° / 0 依赖环）
已封装为 `scripts/rig_helpers.py add-piston --mode passive-targets`：
1. 在上肢骨（`UpperBone`）的活塞底座铰链心位置新建两根同点骨骼：
   - **`TGT_Piston_A`**（被动目标骨，`use_deform = False`，父级 = `UpperBone`，**无任何约束**）；
   - **`DEF_Piston_A`**（缸筒形变骨，`use_deform = True`，父级 = `UpperBone`，骨头方向指向对端铰链心）。
2. 在下肢骨（`LowerBone`）的活塞杆端铰链心位置新建对应两根骨骼：
   - **`TGT_Piston_B`**（被动目标骨，`use_deform = False`，父级 = `LowerBone`，**无任何约束**）；
   - **`DEF_Piston_B`**（活塞杆形变骨，`use_deform = True`，父级 = `LowerBone`，骨头方向指向 A 端铰链心）。
3. **无环瞄准约束**：
   - `DEF_Piston_A` 添加 `Damped Track`（`Track Axis = TRACK_Y`）指向 **`TGT_Piston_B`**；
   - `DEF_Piston_B` 添加 `Damped Track`（`Track Axis = TRACK_Y`）指向 **`TGT_Piston_A`**。
4. **拓扑原理**：约束只读取无约束的被动子骨 `TGT_*`，`DEF_Piston_A` 与 `DEF_Piston_B` 彼此不互为依赖——Depsgraph 为严格 DAG（有向无环图），关节任意弯曲后两截活塞轴线夹角恒为 **`0.0000°`**，且完全兼容导出或转译为 Unity/UE Aim Constraint！

### 3.3 正解方案 B：单向 `Locked Track` + 翻转杆 `Copy Location`
适用于平面铰链机械臂（单平面弯曲且需要严格防绕杆自转 / 180° 万向节翻转），已封装为 `scripts/rig_helpers.py add-piston --mode locked-track`：
1. 下肢端建被动锚点骨 `TGT_Piston_B`（父级 = `LowerBone`）。
2. 外缸筒骨 `DEF_Piston_A`（父级 = `UpperBone`）挂 **`Locked Track`** 指向 `TGT_Piston_B`（`Track Axis = TRACK_Y`，`Lock Axis` 设为垂直于运动平面的铰链轴，如 `LOCK_X`），彻底锁定滚转自由度。
3. 内活塞杆骨 `DEF_Piston_B` **翻转朝向**（头部在下端锚点、尾部指向上端缸筒），将其父级设为 **`DEF_Piston_A`**（自动继承完全一致的缸筒方向，零额外瞄准！），再挂一条 **`Copy Location`** 指向 `TGT_Piston_B`（锚死下端位置）。
4. 依赖路径单向流过 `UpperBone/LowerBone → TGT_Piston_B → DEF_Piston_A → DEF_Piston_B`，同样严格 **`0` 依赖环**。

```sh
# 一键生成 0 依赖环液压活塞并在指定弯曲角下自动实测共轴误差（0.0000°）
blender --factory-startup --disable-autoexec -b mecha.blend --python-exit-code 1 \
  --python <ovm-rig-perform>/scripts/rig_helpers.py -- add-piston \
  --armature Rig --upper-bone UpperArm.L --lower-bone LowerArm.L \
  --head-a 0.20 0.08 1.38 --head-b 0.20 0.08 1.12 --name ArmPiston.L \
  --mode passive-targets --test-bend-deg 40 --test-bend-axis X \
  --save mecha_piston.blend --out work/piston.json
```

> **行程安全检**：在关节最伸展极限姿势下，确认内杆留缸长度 ≥ 缸筒总长的 15%–20%（防脱缸）；在最压缩极限姿势下，确认内杆尾部不捅穿外缸底盖。

---

## 4. 齿轮啮合、夹爪联动与柔性管线/弹簧

### 4.1 零脚本齿轮与对称机械夹爪
- **齿轮按齿比啮合**：参考 `vintage_hand_drill.blend` 实证（`tgt_cog1/tgt_cog2` 经 `TRANSFORM` 约束由 `tgt_crank` 驱动），主动轮 `Gear_Drive` 带动从动轮 `Gear_Driven` 时，给从动轮加 **`Transformation`** 约束（`Map From: Rotation Local` → `Map To: Rotation Local`，勾选 `Extrapolate` 支持多圈连续旋转），按齿数比 `-Z1 / Z2` 设置角度映射（如 1:2 反向啮合：`0°..360° → 0°..-180°`）。全程零 Python Driver，在 `--disable-autoexec` 下照常运转。
- **同步机械夹爪**：设单根控制滑块/旋钮骨 `CTRL_Grip`，左爪用 `Transformation` 或正向 `Copy Rotation`，右爪用 `Invert` 反向 `Copy Rotation` + `Limit Rotation`（平行滑轨夹爪则如 `wxai_follower.blend` 用 `Limit Location` 锁直线行程），一键开合无偏移。
- **反面警示（Driver 读自身形变尺寸必爆依赖环）**：切忌让车轮滚动或机构连杆 Driver 去读**被本骨架形变的物体 `.dimensions`**（在 `cannon_01.blend` 实测直接引发 **8 处 Depsgraph 依赖环**）！轮半径等几何常量必须写为常量数值或挂在骨架自定义属性上，并用 `ovm-review-tech/scripts/pose_audit.py --check-cycles` 验证 `count == 0`。

### 4.2 柔性电线、波纹管与螺旋弹簧
| 柔性机构件 | Blender 离线最简方案 | 实时引擎兼容方案 |
| :--- | :--- | :--- |
| **跨关节电缆 / 液压软管** | 如 `desk_lamp_arm_01.blend` 实证：保持原生 `CURVE` 对象，沿线端点与中段控制点挂 **`HOOK`** 修改器锚定到上下臂骨骼（随臂运动自然弯折且管径不扁） | 烘焙为 4–8 节短骨链，在 Blender 用 `Spline IK` 驱动，导出后交由烘焙动画或 PhysBone / SpringBone |
| **螺旋弹簧** | 沿直线曲线挂 `ARRAY + CURVE` 或给中间弹簧骨挂 **`STRETCH_TO`** 指向对端锚点骨（注意勾 `Volume Preservation = NONE` 若只希望螺距拉长而非金属丝变细） | 用 2–3 节串联缩放骨或形态键表达压缩/伸展极限态 |
| **波纹橡胶关节套（Accordion Sleeve）** | 仅允许这一小段软套使用平滑多环有机权重（夹在两块 100% 刚性护甲之间） | 同左，严格限制平滑过渡只发生在黑色软节内，绝不漫溢到相邻白甲 |

---

## 5. FPS 可动武器与换弹脱钩（Child Of）

标准可动枪械/冷兵器骨架组织规范（印证自 `service_pistol.blend` 55 岛、`bolt_action_rifle_7_62.blend` 54 岛与商业 FPS 换弹管线）：
1. **建模期即按活动件分岛 + 导出前锁三角对角线**：枪栓、弹匣、击锤、扳机、满/空弹药等在建模阶段即保持独立连通岛；烘焙或进引擎前硬边同步 `Mark UV Seam` 并挂 `Triangulate` 锁死切线对角线。
2. **根骨与功能子骨**：在枪身自然握持重心建根骨 `weapon`（面向 `-Y` 或遵循宿主游戏枪轴约定）。下挂 `Keep Offset` 子骨：
   - `bolt` / `slide`（枪栓/套筒，加 `Limit Location` 锁死直线导轨行程）；
   - `trigger`（扳机，**骨头根部精准放在顶部真实转轴销钉处**，加 `Limit Rotation` 仅开放扣动单轴）；
   - `hammer` / `safety`（击锤/保险销，按各自销轴设单轴限位）；
   - `mag`（弹匣）与可选 `bullet_top`；
   - `grip_l` / `grip_r`（供角色双手 IK 抓取对齐的定位空骨）。
3. **刚性权值分配**：所有活动零件在 Edit Mode 按 `L`（Select Linked）全选并 100% 赋给唯一对应骨；枪身主体与固定护木/导轨/瞄具底座 100% 赋给 `weapon`。
4. **换弹离手脱钩（`Child Of`）**：需要从枪身拔出、随左手移动并重新插回的弹匣，**不要直接死设为 `weapon` 的常规父子级**，而是让 `mag` 根部无父级（或挂全局根），分别加两条 **`Child Of`** 约束（务必点击 **`Set Inverse`** 归零偏移）：
   - 约束 1：`Target = Armature, Subtarget = weapon`（插在枪上时 `Influence = 1`）；
   - 约束 2：`Target = CharacterRig, Subtarget = Hand.L`（左手拔出时同步切换 `weapon: 1→0`、`Hand.L: 0→1`）。
5. **硬芯 + 有机浮雕梦幻枪皮绑定护栏**：面对巴洛克金属卷草雕花、滴落奶油、羽毛水晶护板与爱心宝石吊坠类皮肤，**先锁死标准可动硬芯再绑定装饰**——贴附枪身或枪栓的固定雕花/浮雕（含经 2D-Lattice `W=1` 贴合曲面保留厚度的雕花片与 `Subsurf+Shrinkwrap` 无影水贴）100% 刚性绑在所依附的枪身或枪栓骨上（确保拉栓时浮雕跟着枪栓走而不悬浮撕裂），悬垂宝石吊坠与飘带另挂独立物理骨链；务必提前在第一人称视口验收瞄准视窗与换弹轨道无遮挡穿模。

---

## 6. 半刚性战术装备：「背带随衣、包体刚性」法则

面对战术背心、腰带枪套、腿挂弹匣包、对讲机、剑鞘与背包等“软带挂硬盒”装备，严守 **Strap-Soft / Pouch-Rigid** 分流：
1. **贴身背带/腰带/绑腿带（Strap-Soft）**：
   - 优先保持与底层躯干/裤管方向一致的环形布线，外扩 `1–3mm` 安全余量；
   - 使用 **`Data Transfer`（Vertex Data → Vertex Groups, `Nearest Face Interpolated`）** 从底层身体/衣服拷贝平滑权重，再做 4 骨限权与归一，保证弯腰、扭腰、抬腿时带子紧贴衣面不脱层。
2. **硬质挂包/枪套/金属扣/剑鞘（Pouch-Rigid）**：
   - **绝不把底层躯干的渐变权重刷进硬包！** 否则一扭腰弹匣包或枪套立刻变成软糖拉扯扭曲；
   - 为每件硬质挂件建立独立辅助骨（父级挂最近稳定主骨如 `Pelvis` / `Spine_01` / `UpperLeg`，或挂在贴附点用 `Copy Location` 锚定到腰带定位顶点组 + `Copy Rotation` 跟随稳定骨），整件硬包 **100% 单骨满权重**。
3. **重装叠层务实边界**：深蹲、高举、极限扭腰时，先测核心轮廓与常态站走跑；在多层重甲极端复合动作下允许极微小的隐蔽瞬时接触，切忌为了“极限角零接触”而把常态腰带和肩甲调得臃肿浮空。
