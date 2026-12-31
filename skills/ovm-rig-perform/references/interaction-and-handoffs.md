# 通用 4 段交互控制原语与多平台导出交接契约

> 用户需求千变万化（“小拇指控耳”“手追 + 开关扇翅膀”“眨眼翘尾巴”“把兽设放进 UE5 游戏里”），不可能穷举写死上百篇孤立教程。本手册先建立通吃任意交互脑洞的 **4 段控制原语**，再给出 **VRChat / VRM & Warudo & VSF / UE5 Mod** 的硬性导出与交接契约。

**目录**
- [1. 通用 4 段交互控制原语与四大实战拆解](#1-通用-4-段交互控制原语与四大实战拆解)
- [2. VRChat (Unity) 导出与装配契约](#2-vrchat-unity-导出与装配契约)
- [3. VRM 1.0 / 0.x 与 Warudo / VSeeFace / VSF 直播契约](#3-vrm-10--0x-与-warudo--vseeface--vsf-直播契约)
- [4. UE5 游戏 Mod 契约（宿主即绑定）](#4-ue5-游戏-mod-契约宿主即绑定)
- [5. 跨引擎《Handoff Spec》交付清单模板与实证诚实守则](#5-跨引擎handoff-spec交付清单模板与实证诚实守则)

---

## 1. 通用 4 段交互控制原语与四大实战拆解

任何“用 A 驱动 B、带总开关与物理回弹”的交互需求，一律拆成 4 个解耦阶段设计：

```text
[1. 输入信号 Source] ──▶ [2. 逻辑门与曲线 Gate & Curve] ──▶ [3. 执行器 Actuator] ──▶ [4. 运行时载体 Runtime]
```

- **原则 A（约束优先于传感器）**：在 VRChat / Unity 中，能用 **`VRC Constraints`（Rotation / Aim / Position / Parent）** 直接读取骨骼变换的，绝不滥用 `VRC Contacts`（Quest Medium 上限仅 8、PC Good 仅 16，且存在 1 帧滞后与轴串扰）。
- **原则 B（父控 + 子物理）**：主动控制旋转挂在根部枢纽骨 `*_ControlPivot`，末端骨链继续保留 `PhysBone / SpringBone`——主动驱动的同时仍带弹性惯性回弹。
- **原则 C（给联动加总开关）**：所有日常动作借用（如用手指/眨眼控耳尾）都应提供菜单 Bool 总开关控制 Constraint `IsActive` 或 `Global Weight`（`0 ↔ 1`），避免打字、比手势或正常眨眼时器官乱抽。
- **原则 D（不向未定目标提前强加平台专属约束）**：PC/Quest 评级面数、256-bit Expression Parameters、MToon 材质、游戏 Mod 不可改宿主矩阵、3D 打印闭合壁厚均属于 Layer 4 平台分支约束，**绝不提前污染通用母版**。

### 四大跨界意图拆解示例

| 创意需求 | 1. 输入信号 (Source) | 2. 逻辑门与曲线 (Gate/Curve) | 3. 执行器 (Actuator) | 4. 运行时载体 (Runtime) |
| :--- | :--- | :--- | :--- | :--- |
| **小拇指控制耳朵** | `LittleProximal.L/.R` 局部屈曲角（支持 Index / 手追 / 手柄半握） | 菜单 Bool 开关 `PinkyEarControl` 控 Constraint `IsActive/Weight`；确认单耳独立 vs 单手控双耳 | `EarControlPivot` 绕自然折耳轴压下；子骨 `Ear_01/02` 保留 PhysBone 回弹 + 可选微耳根防穿键 | **VRChat 首选 `VRC Rotation Constraint`**（0 Contact 预算、0 延迟、PC/Quest 通用）；Blender 预览用 `Copy Rotation(Local)` |
| **VRChat 手追 + 开关扇翅膀** | Bool 开关 `Wing_Enabled` + 手追捏合 / 手腕相对角驱动 `Wing_FlapSpeed` | 关开关时平滑收拢至 `Wing_Folded` 并归零约束权重；区分 `FX Layer`（仅管材质/形态键）与独立 `AvatarMask` Transform 层（管翼骨，防与 Gesture/Action 冲突） | `WingRoot / Mid / Tip` 播展开/扇动切片（Blender 预导出 `Folded / IdleOpen / FlapCycle`）；末梢羽片挂 PhysBone 气动滞后 | **Modular Avatar / VRCFury** 非破坏装配；全 Controller 统一 `Write Defaults` 防状态污染 |
| **眨眼联动兽耳 / 翘尾** | `EyeBlink`（ARKit / 眨眼参数）或 `EyeClosed` 形态键值 | 设定阈值死区与平滑阻尼（防高频微眨抽搐）；Warudo 中右耳 Z 轴强度取负实现对称外扇 | `Ear_Base.L/.R` 或 `Tail_Tip` 局部外扇/轻翘，保留末梢弹性滞后 | Warudo 用内置**刚体摆锤物理**；VRChat 用 FX/Transform 驱动或 `VRC Rotation Constraint` 联动 |
| **武器离手换弹 / 护目镜拉下** | 菜单 Bool / 手势状态 / 动作事件帧 | 离散二态或平滑 BlendTree；父子饰件统一绑定同一总开关防配件悬空 | 弹匣经双 **`Child Of`（Set Inverse）** 在 `weapon` 与 `Hand.L` 间切 `Influence: 1↔0`；护目镜绕额枢轴下旋 | Blender 动画直出 `Child Of`；Unity/VRChat 用 **`VRC Parent Constraint`** 切换父源权重并同步显隐 |

---

## 2. VRChat (Unity) 导出与装配契约

### 2.1 Blender 导出侧硬规范
1. **清理临时数据**：导出分支移除 `NOTE_*`、`PREVIEW_*` 形态键、测试灯相机及非导出控制骨；先跑 `scripts/avatar_prep.py audit-bones` 与 `scripts/weight_hygiene.py --max-weights 4`。
2. **形态键与修改器红线**：**含 Shape Keys 的网格导出 FBX 绝不勾选 `Apply Modifiers`**（会静默丢弃全部形态键！）。导出前可在后台只读或导出流水线中用 `scripts/safe_apply_modifiers.py --verify-frame <极限帧>` 临时应用修改器生成导出件（保留全部形态键与驱动，不把永久副本留在 `model/`），再以 `Apply Modifiers = OFF` 导出。
3. **FBX 标准参数**：
   - `Apply Scalings = FBX All`、`Forward = -Z`、`Up = Y`；
   - `Armature` 下 **取消勾选 `Add Leaf Bones`**，仅在形变骨与控制骨严格分离且确认结构父骨均 `use_deform=True` 时勾选 `Only Deform Bones`；
   - 物体 Scale `(1,1,1)`、Rot `(0,0,0)`。

### 2.2 Unity / VRChat 侧关键陷阱与装配纪律
- **Humanoid 面板必清槽位**：
  - **清空 `Jaw` 槽**（防 VRChat 经典 `:O` 张嘴卡死 Bug，语音口型一律烘焙进 `vrc.v_*` 形态键）；
  - 动漫/面捕角色按需**清空 `LeftEye / RightEye`**（防 Unity 内置眼控与 ARKit/UE 形态键或眼球追踪抢控抽搐）；
  - 导入设置开启 **`Legacy Blend Shape Normals`**（避免 Unity 重算形态键法线导致脸部阴影发脏/炸亮）。
- **Constraints、物理骨链枢纽、比特预算与性能评级**：
  - **多股毛发/饰带次级物理链（`VRCPhysBone`）**：同区域多股子链统一以 `use_connect=False` 挂在专属非形变枢纽骨下（如 `Fur-HeadBase → Head`、`ChestFur-Base → Chest`），在枢纽骨单挂 1 个 `VRCPhysBone`（`Multi-Child Type = Ignore`）；**VRChat 中每条动态子链必须至少包含 2 根相连骨骼（`use_connect=True`）**，单骨叶子链会静默冻结（与 VRM SpringBone 支持虚拟尾端驱动单骨不同；可用 `scripts/rig_helpers.py add-hair-chains --min-bones 2` 确定性生成）；
  - 用 **`VRC Constraints`** 复现 Blender 的扭转骨、二分角肘膝骨与浮动护甲骨，绝不拿 12–16 个 Contacts + 81 点混合树硬模拟几十条 Blender 离线驱动；
  - 规划多开关机关时注意 **Avatar 3.0 Expression Parameters 256-bit 同步预算**；轻量/Quest 独立分支（如 `<10,000`–`20,000` 三角面、1–2 材质）单独分流，将有限面数优先倾给大轮廓毛簇/长尾与可动手指（肉球可转贴图表达），绝不在通用母版上提前降质。
- **表情装配与渲染顺序（FaceEmo / Modular Avatar / VRCFury）**：
  - 优先使用 **VCC + Modular Avatar / VRCFury** 非破坏挂载组件与 **Jerry's Face Tracking Templates（Adjerry91）**，不手改原始 Controller 造成升级噩梦；全 Controller 严格统一 **`Write Defaults`**；
  - 眯眼/笑眼表情务必在 FaceEmo 中关闭自动眨眼（防双重叠加闭眼穿模），所有嘴部情绪键加入 **`口変形キャンセル`**（说话时先归零固定嘴型防崩嘴）；
  - 腮红/泪滴透明贴片 `Render Queue` 低于眼镜镜片，避免透过眼镜看不到脸红。

---

## 3. VRM 1.0 / 0.x 与 Warudo / VSeeFace / VSF 直播契约

### 3.1 Blender → VRM 导出防坑
1. **绝不信任 VRM Add-on 自动骨映射**：实测自动映射会无报错把 `head → Neck`、`hand → LowerArm` 静默导出！必须显式代码/面板逐槽指定 Humanoid 骨骼：
   - **VRM 1.0 必填**：`hips, spine, head` 及四肢 12 骨（`left/rightUpperArm, LowerArm, Hand, UpperLeg, LowerLeg, Foot`）；
   - **VRM 0.x 额外必填**：`chest, neck`；
   - **导出后二次回读 `.vrm`（GLB）二进制 JSON 校验骨映射**。
2. **修改器、法线、第一人称与描边**：导出前除 `Armature` 外应用全部修改器（带形态键网格走 `scripts/safe_apply_modifiers.py`）；显式保留烘焙好的 **`CUSTOM_NORMAL`**；核对 `FirstPerson` 头网格可见性标记与 18 项 VRM Expression 覆盖优先级（Override Blink/LookAt/Mouth）；透明眼覆盖片、高光片、腮红/睫毛浮片在 MToon 中必须将描边模式设为 **`none`**。
3. **VRM 1.0 辅助骨直通**：14 根扭转/瞄准骨（见 [helper-bones-and-creatures.md](helper-bones-and-creatures.md) 中「VRM 1.0 官方 14 根扭转/瞄准辅助骨黄金配方」）直接写入 `VRMC_node_constraint`（`roll` / `aim` / `rotation`），实时零开销兼容；外挂机械臂亦可像官方 `Seed-san` 一样用 **23 条 `rotation(1.0)`** 约束同步人形臂。
4. **SpringBone 实测起步参数参考**（`Seed-san` / `Twist_Sample` 实测）：
   - 长马尾（~7 节）：`stiffness = 4.0, drag = 1.0, hitRadius = 0.02m`；
   - 刘海（2 节）：`stiffness = 1.2, drag = 1.0, hitRadius = 0.01m`；
   - 短衣摆/袖口（2 节）：`stiffness = 0.5–0.75, drag = 0.05, hitRadius = 0.014–0.016m`；
   - **环形链条防爆炸**：双端闭合链条挂物理极易“原地起飞爆炸”，须配置双端锚点约束、角速度阻尼与清晰碰撞层级。

### 3.2 直播交付路线取舍：通用 `.vrm` vs Unity `.warudo` / `.vsfavatar`
| 对比项 | 通用 `.vrm`（VRM 1.0 / 0.x） | Unity 打包 `.warudo` / `.vsfavatar` |
| :--- | :--- | :--- |
| **着色与光影** | `MToon` 标准化、跨软件（VSeeFace / VNyan / Cluster / Web）泛用 | **`LilToon` / `NiloToon` / `Poiyomi`** 支持阴影交界彩边、暗场亮度钳位、Stencil 刘海透眉与高级后处理 |
| **布料与长裙** | `SpringBone` 碰撞体粗糙，坐姿/地板动作易浮空或穿腿 | **`Magica Cloth 2 (MC2)`** 贴腿褶皱折叠几乎零穿模，地板/坐姿动作完胜 |
| **Live3D 预留接口** | 18 项 VRM Expression + ARKit 52 | 追加 **果冻眼高光位移/缩放 Blendshape** + **2D 情绪滤镜开关** + 模块化配饰父子同隐 |
| **实机打包与排坑** | 清 Humanoid `Eye/Jaw`、启 `Legacy Blend Shape Normals` | ① **`.vsfavatar` 破壁路径**：先用 UniVRM 绑好 T-Pose 与 52 `BlendShapeClip`，在 Unity 替换 `Poiyomi` 并经 **VSF SDK** 导出 `.vsfavatar` 送入 VSeeFace + `iFacialMocap`（手机绿灯闪但 PC 无画面优先放行防火墙对 `VSeeFace.exe` 入站）；<br>② **Warudo 必检**：开摆锤联动时**必关「看向目标」**；右耳 Z 取负；夸大表情用多条件 `AND` 门 |

> **动捕追踪滑步提醒**：消费级纯 IMU（SlimeVR / Rebocap）长时存在累计漂移，工业演出靠光学追踪（Vicon）或光学混合（Vive Trackers）与刚性头戴/颈挂支架抑制丢捕；交接前应明确区分“模型绑定滑步”与“追踪源漂移”。

---

## 4. UE5 游戏 Mod 契约（宿主即绑定）

提炼自 11 套商业级 UE5（*Marvel Rivals* 等）跨 IP 兽人/风格化角色 Mod 实证，适用于一切“替换不可改宿主骨架 `USkeleton`”的游戏 Mod 管线：

1. **严格对齐宿主 `USkeleton` 刚性协议**：
   - 完全遵照宿主单位缩放（厘米 `scale = [0.01, 0.01, 0.01]`、`rotation = [0, 0, 0]`）、朝向（`-Y`）、脚底贴 `Z = 0`（`<0.01m`）与深垂臂 A-Pose（实测 **`-46.6°` ~ `-56.1°`**，重装体型可达 **`-75.1°`**），服装袖笼与肩腋拓扑必须按同角度对齐；
   - **保留全量空顶点组索引表**：严禁运行一键删空组！宿主数百个零权重骨组（如 `374` 个空组）用于维持 `.uasset` 注入时的骨骼名称索引表不出错；
   - **承接宿主程序矫正骨权重**：主动刷入宿主自带的 `*_Fix_*_Jnt`（如 `Shoulder_Fix_1..8`、`Hip_Fix_1..6`、`Elbow/Knee/Ankle_Fix`）权重，消除大幅动作拧绞。
2. **宿主皮肤即绑定（Host-Skin-as-Rig）与二级物理链「借骨还魂」**：
   - 制作前反查全英雄皮肤库，挑选原生物理链最贴合目标非人解剖特征的皮肤作为底盘，将新器官权重精准嫁接到宿主物理骨链上：
     - **蓬松猫尾 / 狼尾 / 鸟尾扇** → 嫁接风衣后摆（`Cloth_C1..4`）、女仆后腰大蝴蝶结飘带（`Bowknot_*`）、披风中段链（`Cape03_1..6`）或后腰衣摆（`Skirt_*`）；
     - **长龙尾 / 巨型蓬松尾** → 专选自带多节尾链的皮肤（如 10 节龙尾 `Dragon_304_D02..D11`、13 节松鼠尾 `Tail_Skin_Jnt_0..12`）；
     - **垂耳 / 触须 / 羽冠** → 嫁接大耳环物理骨（`L/R_Earring_*`）、脑后发带骨（`headbands_A/B_*`）、长发链（`Hair_*`）或面部耳骨子链（`FACIAL_Ear1..4`）；
     - **披肩毛领 / 厚围巾** → 嫁接宿主斗篷/披肩/衣领物理骨群（`Shawl_*` / `cloak_*` / `collar_*`）。
3. **双骨架共网（Lobby × In-Match）**：
   - 同一源网格上可共存 **大厅高精面骨（200–359 根，如 MetaHuman `FACIAL_*` 或 `*_A_jnt` 体系）** 与 **战局轻量骨（~46 根）** 的顶点组（因而 Blender 内单顶点总影响骨数看似达 12–19），导出给目标骨架时非目标骨组被自动忽略，终版局内网格严格回落至 **`maxW = 4` 或 `8`**。
4. **半趾行与 Q 版比例的四级视觉转译（不改 Hitbox/腿骨）**：
   - 竞技游戏严禁拉歪宿主腿骨或缩放碰撞箱（防滑步与破坏公平）：
     - **Tier A-1（借高跟踝折角伪装半趾行飞节）**：借女英雄原生抬高后撤的 `foot` 骨 + 后移小腿肌肚 + 护踝与三趾巨爪，侧面酷似真趾行且零滑步；
     - **Tier A-2（直柱腿骨 + 廓形对比 + 兽爪）**：不改平足战靴骨，靠上宽下收裤管剪影与护踝绷带接三趾兽掌；
     - **Tier B/C（保留高跟战靴或萌系鞋履）**：用毛色斑纹、巨尾与头部承担物种辨识；
     - **Tier D（原生四足宿主直通）**：有原生四足变身骨架时零妥协映射肩胛/肘/腕/跖/趾；
     - **Q 版角色适配 1.8–2.1m 身高**：靠外扩头围/双丸子头/宽帽檐/粗厚围巾/喇叭袖切割视觉头身比并柔化肌肉起伏，绝不压缩骨架身高。
5. **面部全骨骼 vs 肢体 PSD 形态键、多层 UV 与 `COL0` 描边通道**：
   - 许多 UE5 管线面部表情 100% 走骨骼（含鸟喙 `FACIAL_C_Jaw`/`Nose`/`LipCorner`、长吻齿颌、乃至圆润卡通脸百余根面骨），网格上的 Shape Keys（如 `Body_Arm_up_l_130`、`body_elbow_ft_90_l_bs`、`body_knee_up_135_l_bs`）专供动画蓝图 RBF / Pose Driver 触发肢体矫正；
   - 建模/刷权期核心头身保持 **85%–97% 四边面**，仅在最终导出进引擎时统一三角化锁死切线与阴影对角线；
   - 保留 `UV0–3`、锁定全量 `Custom Split Normals`，注意 DirectX 法线贴图（`_N`）在 Blender 预览须反转绿通道；面角顶点色 **`COL0`** 控制漫画描边：**`G` 通道控制墨线粗细（柔和卡通脸压低至 `0.00–0.04` 防黑线糊脸，重甲与大轮廓放开至 `0.20–0.30`）**，`R` 控制边缘光/着色权重，`B/A` 常态锚定 `0.50`。

---

## 5. 跨引擎《Handoff Spec》交付清单模板与实证诚实守则

每次将绑定资产交付给用户或下游 Unity / UE / Warudo 流程时，严格区分 **已执行（`ok`）≠ 已通过验收（`pass`）**，如实列出未在目标外部运行时实测的项目与残留极限角风险，随最终导出包附上一份简明交接单：

```markdown
### Handoff Spec — <AssetName> (<Target: VRChat / VRM 1.0 / Warudo / UE5>)
- **导出版本与参数**：`<file.fbx/.vrm>` · 单位 `1m/-Y/+Z`（UE5 `0.01`）· 顶点数/三角面 · 材质槽数 · 最大骨权数 (`≤4` 或 `8`)
- **骨骼映射特例**：如 `Foot/Hock/Toe` 映射、`Jaw / LeftEye / RightEye` 留空说明、保留的零权重结构骨/宿主空组列表
- **需在目标引擎重建的 Constraints**：
  - `<TargetBone>` ← `<ConstraintType>` ← `<SourceBone>` (Axis, Weight, Limit)
- **物理骨链根节点（PhysBone / SpringBone / MC2）**：发 / 耳 / 尾 / 裙 / 翼梢根骨、建议刚度/阻尼档位与交互碰撞体
- **已实测校验的表情与口型映射表**：语义 → 精确键名 → 单通道实测方向(`+X/-X`) → 互斥/覆盖规则（如 `口変形キャンセル`、关自动眨眼、完整嘴型和 `≤1.0`）
- **交互控制图**：参数名、类型(Bool/Float)、默认值、总开关、推荐挂载方式(Modular Avatar / VRCFury)
- **验证覆盖范围与已知边界**：已通过的本地脚本体检（`pose_audit` / `weight_hygiene` / `verify-lr`）、未实测的外部引擎运行时项、已烘焙离线修改器列表及极端复合角残余风险说明
```

## 贴身持物与还原

**保留可返回的起点。** 先记录两腕和肘目标的空间、肩控、手指、道具实例矩阵、服装开关与修形值。单独记录选择和视角。背负和手持使用同一[源件](../../ovm-hardsurface/references/photo-prop.md)。切换时只显示目标实例，处理好与包带的互斥。重复点试摆不能覆盖最初的还原值。

**先解双手约束。** 对刚性道具保存旧世界矩阵 A 和新世界矩阵 B。对随动的世界空间握点用 `B @ A.inverted() @ p`，再转回控制器空间。目标已挂在道具下时跳过重复变换。肘目标随动后让肘在可达平面内微调，检查腕折和指尖。不够长时回退道具的位置或角度，先保留骨长。

**固定腕，单独抬肘。** 低腕时观察正面肩峰和腋窝，再从背面看肩胛有没有跟上。先查上臂与锁骨的相对运动及驱动空间，再查身体、短毛和袖山的权重。手指滑动说明这次调整越过了保护区。先回到原握点再排查。

**最后压布。** 在琴背覆盖的衣片内，沿身体前后轴测到背板平面的有符号距离。用平面上一点 O、法线 N、采样点 P 和单位方向 D 算 `t = dot(O-P,N) / dot(D,N)`。分母接近零、朝向翻转或交点落在板外时停止套用。先用已知在外的点核对符号。只在不足目标余量的区域压入，向边缘淡出。复查前袋、袋口、抽绳、内搭和双层袖口。弧形板或大幅转动时重取真实表面。

**回放两次。** 从背负到手持，再退回背负。对比控制值、实例可见性、衣物偏移和驱动有效性，第二次进入时核对指尖、拨片与肩带。记录有无新增关键帧。静帧压布随试摆退出，连续演奏另测换把、跨弦与遮挡。
