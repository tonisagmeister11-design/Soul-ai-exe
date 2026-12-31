---
name: ovm-hardsurface
description: Photo-guided instruments, functional assemblies, hard-surface modeling, curved carapace armor, mechanical props/weapons, stylized chunky gear, ornate/baroque relief, OpenVDB SDF organic overlays, and optional isolated Python CAD (build123d) in Blender. Covers bevel scale semiotics, normal physics, multi-engine routing, and deterministic native scripts.
---

# 硬表面、曲面装甲、装饰浮雕与参数化 CAD（`ovm-hardsurface`）

硬表面不是单一工种，也不是一套死修改器栈就能通吃的领域——从 CNC 工业机械、载具建筑、贴身曲面装甲、潮玩卡通道具，到巴洛克金属浮雕、有机滴液混搭皮肤与 0.1 mm 公差 3D 打印机构，**同一件复杂作品内部往往同时需要两到三种几何引擎协作**。

本技能分离 **「造型心法（道）」** 与 **「多引擎几何与法线工艺（术）」**，按每个子件的几何性质与画面意图自由组合手段；分件建构完成后，刚体机械绑骨交由 `ovm-rig-perform`，高光与剪影复核交由 `ovm-review-aesthetic`，硬表面装配审计交由 `ovm-review-tech`。

---

## 一、先立材质心理与统一设计语言，再动顶点（道）

1. **倒角尺度 = 心理材质与体量标尺（Bevel-Width Semiotics）**：
   - 同一组块体，仅改变**边缘倒角半径占局部厚度的比例**，大脑读出的材质、重量与画风就会彻底翻转；即便在**同一件写实资产内部**，橡胶握把/聚合物护板与切削金属机匣也必须拉开倒角宽度差（灰模阶段仅凭高光带宽度即可区分材质）：

| 画风与材质象限 | 倒角半径占比 | 高光带与心理材质读数 |
| :--- | :---: | :--- |
| **写实军工 / CNC 工业机械** | `1%–3%` | 极细锐利的切削冷光刃线 → 钢/铝/钛合金、沉重冷峻 |
| **动漫烤漆外甲 / 仿生肌甲** | 外壳 `2%–5%` · 内构 `1%–2%` | 外壳连续流线高光 + 接缝锐利 → 烤漆/陶瓷外甲包深哑内构 |
| **英雄风格化 / 厚重卡通道具** | `6%–14%` | 宽阔明亮高光带 + 反平行喇叭口/锥度 → 厚涂合金与重型工程塑料 |
| **潮玩 / 糖果塑料 / 软萌手办** | `15%–30%` | 柔和宽晕高光 + 8–10 边胖柱 → 雾面注塑 ABS、安全可把玩感 |

2. **硬表面装备与有机素体的统一设计语言**：
   - **解剖流向与软节让位**：贴身肌甲/机甲外壳的分缝必须顺应肌肉与骨骼边界（胸大肌下沿、三角肌帽缘、股四头肌外弧、胫骨脊），而非往有机素体上生硬扣方盒；肘窝、膝窝、腋下、腰腹等大弯折位绝不能被整块刚体铁板封死，必须留出**深哑光波纹软节（Accordion Bellows）或外露机械铰链**，以真实物理缝隙与 Contact AO 统合工业层次和运动净空。
   - **骨架诚实律（Hard-Core-First）**：巴洛克雕花、奶油/糖霜滴液或浮夸神话枪皮，必须先锁死 0.1 秒可辨的诚实硬芯骨架与功能运动路径（瞄准基线、握持位、转轴、弹匣路径），再分层叠饰件，绝不把硬壳与软饰揉焊成一张灾难单网。
3. **70 / 20 / 10 视觉密度、语义理性化与高光红漆验光**：
   - 守住 **60–70% 干净留白主壳**（给高光流畅呼吸）、**20–30% 秩序机械枢纽**（靠对齐、径向阵列与平行倒角立工业精密感）、**≤10% 叙事小件**；Blockout 期必用 45° 与顶/正视图验厚薄阶梯，彻底根除“侧视图描线等厚挤出”的纸片病；冷兵器刃口留 `0.3–1 mm` 实倒角接冷光。
   - 面对高密 AI 概念图先做**语义命名自检**（叫不出工程/造型功能名字的糊状碎线严禁硬切布尔）；工程三视图严守**正交 ≠ 三视同尺度**（跨深度透视误差近似 `Δz/(D+Δz)`），无明确标尺不臆造绝对毫米数。
   - **高光红漆验光**：漫反射灰模会藏掉约七成曲面法线波纹——双曲外甲、圆弧切孔或浮雕贴合后，必切高光泽红漆/车漆 Matcap 旋转 360° 查高光连续性。

---

## 二、三角推理契约与反局部打补丁纪律

- **三角推理契约与防「Skill 诱导盲视」**：
  - 每次建模必须让 **用户设计参考与材质心理意图 ⇄ 本技能 `references/` 的法线物理学与 Blender 5.x 实测规范 ⇄ 活体 360° 红漆高光与剪影眼力** 三方交叉核验：
  - **严禁跳过 `references/` 盲套旧流程**（例如在双曲外甲上乱挂 `WeightedNormal` 将峰值法线误差恶化到 `39.65°`、在 Blender 5.3 写已删枚举 `'FAST'` 或 `gn_mod["Input_1"]`、布尔切具与表面齐平共面造成内部封腔、或无头跑 `blender -b` 漏加 `--factory-startup` 触发商业插件 GPU 崩溃）；
  - **文档中的倒角象限、引擎路线与翻车举例永远只是起点而非边界**：工业与装甲造型同样首先建立在**“体块比例、轮廓与转折在视觉上先看着舒服、有说服力和美感”**这一隐含前提上——务必主动调动你自身的工业设计、机械结构与艺术世界知识，检查所有 Skill 未曾点名的比例别扭、高光断层与装配违和；
  - **严禁把“0 非流形 / 0 布尔报错”等同于“高级工业感”**——拓扑完美的铁砖依然呆板廉价，视觉美感必须交由 `ovm-review-aesthetic` 综合判断。
- **反局部打补丁纪律（Anti-Local-Patch，对症切引擎而非打补丁）**：

| 常见硬表面翻车症状 | 禁止的无效局部补丁 | 正确的架构级切换 |
| :--- | :--- | :--- |
| 双曲外甲布尔开孔后出现大片波浪黑斑 | 乱加切刀线或叠加 `WeightedNormal` | 切**完好参考壳 `Guide_Body` + `Shell-Masked DataTransfer(CUSTOM_NORMAL)`**（误差 `39.65° → 0.65°`） |
| 有厚度的浮雕/通风窗贴到曲面上被压扁成纸片 | 手工逐点往外硬拽厚度 | 切 **`2D-Lattice(W=1)` 挂 `Shrinkwrap`**，浮雕挂 `Lattice` 100% 保厚度与镂空 |
| 多重斜交布尔导致 `Bevel` 尖刺爆炸或锁死为 0 | 删面重连或强塞几十根碎卡线 | 高模切 **Blender 5.3 OpenVDB SDF `SDFGridFillet`** / Lazy Remesh；精密公差件经用户同意切隔离 **`build123d` CAD** |
| 整把枪/机甲像侧视图挤出的厚木板 | 在大平面上乱切无意义碎线装细节 | 退回 Blockout，用 45°/顶视图重拉**厚薄阶梯 + 独立分件 Contact AO** |

---

## 三、按意图与几何性质自由选路（术）

| 部件几何性质与画面意图 | 优先零依赖原生路线（Blender 4.x / 5.x） | 核心原因与关键护栏 | 单跳参考 / 脚本 |
| :--- | :--- | :--- | :--- |
| **贴合有机曲面 / 双曲流线外壳**<br>（贴身肌甲、头盔、车壳、流线护罩） | **参考壳衍生法**（高阶光滑底壳可用 **GN 多曲线 NURBS 放样 `build_nurbs_loft`** 零极点生成 `Guide_Body`）：沿结构线铺简四边片 → `SubD → Shrinkwrap → Solidify(Shell/Rim) → Bevel → Shell-Masked DataTransfer` | 实测曲面布尔加 `WeightedNormal` 会把峰值法线误差恶化到 `39.65°`；用完好参考体 `DataTransfer(CUSTOM_NORMAL)` 仅 `0.65°`；需要极高阶工业 Class-A 曲面时可征询加装 `SurfacePsycho` | [曲面装甲与布尔栈](references/carapace-and-booleans.md)<br>`scripts/hardsurface_ops.py` |
| **平直与规则曲面的精密开孔 / 切槽**<br>（机械外壳、导轨、支架、建筑与武器硬芯） | **`Boolean(MANIFOLD/EXACT)` + `Bevel(MITER_ARC)` + `Smooth by Angle` + `WeightedNormal`** | 切割体开孔端须外探 `≥1–5 mm` 防共面封腔；批量切具合一并做后验世界 AABB 退化守卫；`WeightedNormal` 仅限平直/规则面 | [曲面装甲与布尔栈](references/carapace-and-booleans.md)<br>`scripts/hardsurface_ops.py` |
| **有厚度的 3D 浮雕 / 徽章 / 通风窗贴曲面** | **2D 扁平 `Lattice(W=1)` 挂 `Shrinkwrap`**，厚浮雕挂 `Lattice` | 直接给厚 3D 件挂 `Shrinkwrap` 会压成 2D 煎饼；晶格贴合 100% 保住 3D 厚度与镂空 | [曲面装甲与布尔栈](references/carapace-and-booleans.md)<br>`scripts/hardsurface_ops.py` |
| **肉感潮玩、卡通风格化硬表面、人体工学握把** | **宽卡线大圆角 `SubD` + 非破坏性 `Lattice`/`SimpleDeform` 俏皮形变**（或 5.3 SDF 融角原型） | 先在正交轴做工整对称结构，再整体套晶格打破僵硬平行线；握把极点推向平坦过渡面 | [风格化与繁复浮雕](references/stylized-and-ornate-relief.md) |
| **沿单路径延展或贴面走行的浮雕、饰带、滚边与管线** | **贴面 `NURBS / Bézier` 曲线**（配 `Shrinkwrap(use_apply_on_spline=True)` 贴曲不压扁、5 点平底屋脊截面 + `Weld` + `Smooth by Angle`）或**平行传输扫掠** | 5 点尖脊截面比默认圆管省 57% 面数并生出锐利高光脊；5.3 `CurveToMesh` 必连 `InputRadius → Scale` 并可开 `Miter Scale=True` 防急弯捏扁；扫掠前验外接圆弯折半径防自交 | [风格化与繁复浮雕](references/stylized-and-ornate-relief.md)<br>`scripts/hardsurface_ops.py` |
| **滴落奶油 / 糖霜 / 冰霜 / 熔岩等粘稠有机覆盖** | **硬芯先行** + Blender 5.3 原生 **OpenVDB SDF Grid**（`MeshToSDFGrid → SDFGridBoolean → SDFGridMean/Fillet → GridToMesh(0.0)`），4.x 自动降级 `Voxel Remesh` | 5.3 SDF 94 ms 出 100% 水密零穿帮贴合壳；`GridToMesh` 必设 `Threshold=0.0`；内置 40M 体素预算守卫防卡死 | [风格化与繁复浮雕](references/stylized-and-ornate-relief.md)<br>`scripts/hardsurface_ops.py` |
| **编号水贴、微螺栓、浅浮雕、透明面罩与液体罐** | **零插件贴花**（`Subsurf(SIMPLE)+Shrinkwrap+关阴影`）、**翻边裙摆烘焙浮件**、**双层套壳发光罐 / 薄壳 Fresnel 罩** | 破剪影大件留真 3D，紧贴表面的微件走贴花或烘焙法线，不毁主壳拓扑 | [风格化与繁复浮雕](references/stylized-and-ornate-relief.md)<br>`scripts/hardsurface_ops.py` |
| **0.1–0.25 mm 精密公差、相交变半径圆角、工业阵列 / 打印机构** | **可选隔离 Python CAD（`build123d` → `.glb` / `.stl` / `.3mf`）** | 仅在 B-Rep 明显碾压网格时经用户同意启用；**绝不污染 Blender 内置 Python、绝不强制 `uv`**，受限时无缝回退 Blender 原生 | [参数化 CAD 桥接](references/cad-build123d-bridge.md) |

- **Blender 5.x 高频防爆雷达**：布尔用 `'MANIFOLD'`/`'EXACT'`（`'FAST'` 已删）；GN 参数写 `gn_mod.properties.inputs.Input_1.value`（IDProp 已删）；`CurveToMesh` 必显式连 `InputRadius → Scale`（硬表面急弯可开 `Miter Scale=True`）；曲线贴面挂 `Shrinkwrap` 必设 `use_apply_on_spline=True`；NURBS 曲线必设 `dimensions='3D', use_bezier_u=False, use_endpoint_u=True`；`GridToMesh` 必设 `Threshold=0.0`；无头批跑一律带 `--factory-startup`。

---

## 四、零依赖原生建模积木与双轨验收路由

> **域隔离提醒**：以下脚本专服务于硬表面、刚体分件与装饰件；**严禁**对含形态键或驱动的有机角色网格调用破坏性修改器应用。所有检查均通过 `--out work/<report>.json` 落盘读取，避免 Shell 重定向污染 JSON。

1. **硬表面原子操作库与 CLI（保留在本技能）**：[scripts/hardsurface_ops.py](scripts/hardsurface_ops.py)
   - 可在 Blender Python 脚本中直接 `import`，也可命令行调用封装好的确定性原生操作：`boolean_bevel_wn`（批量切具合一 + 外探检查 + 世界 AABB 退化守卫 + `MANIFOLD`/`EXACT` + `bevel_weight_edge` + `Smooth by Angle` + `WeightedNormal`）、`curved_carapace_transfer`、`build_nurbs_loft`（5.x GN 15 节点异构多曲线放样，出 0 极点纯四边 Class-A `Guide_Body` 与直 UV）、`wrap_relief_via_2d_lattice`、`crested_filigree_curve`（支持 `BEZIER`/`NURBS`、`Miter Scale` 与 `Shrinkwrap(use_apply_on_spline)`）、`sdf_drip_overlay`（5.3 原生 OpenVDB SDF 与 4.x 自动降级 + 40M 体素守卫）、`parallel_transport_sweep`（含外接圆弯折半径预检）、`mirror_clean`（镜像同步翻转绕向）、`place_surface_decal`。
   - 命令行自检示例：
     ```sh
     blender -b --factory-startup --python <ovm-hardsurface>/scripts/hardsurface_ops.py -- --self-test --out work/hs_ops_check.json
     ```
2. **硬表面与多件装配专项技术审计（归口 `ovm-review-tech`）**：
   - `check_hardsurface.py` 由 **`ovm-review-tech`** 统一承接——**不对合法的平直布尔 N-gon / 三角面误报**，聚焦同岛 vs 跨岛 BVH 自交归因、规则表成对间隙（`min_mm` 活动/打印净空 vs `allow_overlap` 合法隐藏互插）、BVH 内部埋面、逐连通壳世界法线（自动豁免合法中空内腔）、自定义/锐边法线与修改器序、负缩放/非均匀缩放检查，输出 `pass / fail / degraded` 三态 JSON 与 ≤10 行摘要：
     ```sh
     blender -b --factory-startup --disable-autoexec path/to/asset.blend \
       --python <ovm-review-tech>/scripts/check_hardsurface.py -- --rules work/clearance.json --out work/hs_audit.json
     ```
3. **跨技能协同**：
   - 红漆高光验光、70/20/10 密度与纯黑剪影复核 → **`ovm-review-aesthetic`**；
   - 有机素体底座与高精度四边控制笼 → **`ovm-poly-topology`** / **`ovm-blockout-sculpt`**；
   - 100% 单骨刚权、无环液压活塞（`0.0000°` 零误差）、浮动让位护甲与 FPS 武器换弹绑定 → **`ovm-rig-perform`**。

---

## 五、按需单跳查阅清单

- [references/carapace-and-booleans.md](references/carapace-and-booleans.md) — 概念三步理性化、曲面法线物理学（`39.65° → 0.65°`）、素体衍生肌甲栈、Blender 4.x/5.x 布尔+倒角+加权法线全避坑、真实分件装配、关节原语与 2D 晶格厚浮雕贴合。
- [references/stylized-and-ornate-relief.md](references/stylized-and-ornate-relief.md) — 倒角尺度心理学、工业 vs 潮玩六维对照、宽卡线 SubD 与晶格卡通塑形、硬芯先行四轨混搭、5 点尖脊巴洛克雕花、Blender 5.3 原生 OpenVDB SDF 滴液、贴花/浮件与透明特效件。
- [references/cad-build123d-bridge.md](references/cad-build123d-bridge.md) — `build123d` 胜负硬边界、跨平台非强制 `uv` 隔离 Python 环境配置、`.glb`/`.stl`/`.step` 桥接、双阶段倒角与下游三角网治理。
- [scripts/hardsurface_ops.py](scripts/hardsurface_ops.py) — 零依赖原生建模积木（硬表面与多件装配审计脚本 `check_hardsurface.py` 路由至 `ovm-review-tech`）。

- [实拍道具与功能装配](references/photo-prop.md) — 多视图校准、连续曲壳、成排零件与弦路、源件和角色实例的分工。
