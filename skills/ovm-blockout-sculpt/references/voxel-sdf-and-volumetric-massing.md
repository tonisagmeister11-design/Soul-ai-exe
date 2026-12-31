# 零插件体积起形四引擎：Metaball / Skin、体素重构、OpenVDB SDF 与收尖曲线

> 本参考沉淀 Blender 4.2+ / 5.x **完全零外部插件**的四套体积找形引擎、体素粒度阶梯、Blender 5.3.1 实测 OpenVDB SDF API 避坑与 40M 体素预算守卫，彻底根治“脚本堆球/胶囊穿插像气球木偶”的顽疾。

---

## 1. 四大零依赖原生体积起形引擎

| 引擎 | 核心强项 | 最适用造型 | 关键避坑 |
| :--- | :--- | :--- | :--- |
| **1. `Metaball` / `Skin + SubD` 骨架起体** | 几分钟建出零接缝躯干—颈—四肢—吻部骨架粗胚 | 四足/双足动物与角色大躯干、突出长吻、趾行后腿粗坯 | `Skin` 必标唯一根点（`Mark Root`）且仅作起形骨架，切勿直接烤死当最终动画拓扑 |
| **2. OpenVDB `Voxel Remesh`** | 瞬间将分块原语融为统一可雕黏土，跨 4.x/5.x 全版本通用 | 颅颊吻融合、整体毛簇块、Q 版盲盒手办、快速体块雕塑 | 合并前先 Apply `Mirror`；严守 **40M 体素上限**；高密体素只作模具或 P3 打印终产 |
| **3. GeoNodes `OpenVDB SDF Grid`（5.x）** | **非破坏**平滑布尔融合、精确圆角倒过渡、干净挖眼眶/口凹与液滴覆层 | 颈/肢/尾参数化平滑衔接、粘稠液滴/糖霜、潮玩大圆角拼合、P3 打印外壳 | `GridToMesh` **必设 `Threshold = 0.0`**；`UNION`/`INTERSECT` 必连多输入槽 `inputs["Grid"]` |
| **4. 异形收尖 `Curve-to-Mesh` & 整壳撕裂** | 参数化流畅丝带、毛簇、发束、尾巴、兽耳与藤蔓 | 发束、颊毛、兽尾、飘带、兽角、巴洛克雕花与植物枝干 | 严禁用等径圆管（防通心粉感）；5.3 `CurveToMesh` **必连 `InputRadius → Scale`**；封口加 `WELD` |

---

## 2. 引擎一：`Metaball` 与 `Skin + SubD` 无缝骨架起体（消灭胶囊拼缝）

单纯用独立胶囊和椭球摆出躯干、肩臂和大腿，会在腋下、腹股沟和颈肩留下生硬的“球体相切死槽”，即便后期雕刻也很难推顺肌肉走向。用骨架体积引擎一步打通连通流：

1. **`Skin + Subdivision Surface`（确定性最高，极适合 AI 脚本与兽吻/四足起形）**：
   - 从单个顶点沿中轴挤出骨盆 → 胸廓 → 颈 → 颅 / 吻尖（以及肩 → 肘 → 腕、髋 → 膝 → 踝的火柴人骨架线）；
   - 挂 `Mirror（开 Clipping） → Skin → Subdivision Surface(2)`；
   - 在编辑模式通过 `Ctrl+A`（或脚本写 `bm.verts.layers.skin` 的 `radius = (rx, ry)`）分别控横向与前后厚度，**必须为连通组件指定唯一 `use_root = True` 根节点**；
   - **重要边界**：`Skin` 产出的是**极佳的粗模起形胚**（天生四边面且关节无缝过渡），但绝不要像某些工业假人脚本那样把 `Skin` 烤死后直接冒充成品角色（它缺失三角肌/骨盆/眼口环线与手脚细节）——锁定大比例后，要么转体素精雕，要么作为 `*_Blockout_Ref` 交给 `ovm-poly-topology` 清书。
2. **`Metaball`（元球实时融球，适合肉感 Q 版/萌系/奇幻生物）**：
   - 用 `BALL`、`CAPSULE`、`ELLIPSOID` 组合主躯干与脸颊垫，利用 `Negative` 负元球直接压出眼眶凹窝或锁骨窝；
   - 调节 `resolution`（预览 `0.02–0.03 m`，冻结前按体量收敛到 `0.004–0.008 m`）观察圆润过渡，满意后 `Convert to Mesh` 并立刻按需降噪/重拓。

---

## 3. 引擎二：OpenVDB `Voxel Remesh`（自适应粒度阶梯与 40M 守卫）

将分块原语（优先用 **Subdiv-3 立方体**代替带极点畸变的 UV 球）摆准位置并 **Apply 全部 `Mirror` 修改器**后，通过 `REMESH` 修改器（`mode='VOXEL'`）或 Sculpt 快捷键 `Ctrl+R` 融合为统一雕塑泥坯。

### 3.1 三级自适应体素粒度阶梯（按包围盒最大跨度 `L` 比例定尺，跨尺度通用）

| 阶段 | 推荐体素大小（相对对象主跨度 `L`） | 20 cm 头部 / 1.7 m 角色参考值 | 目标与收口动作 |
| :--- | :---: | :---: | :--- |
| **1. 粗粒度主形（Coarse Primary）** | `1.0% – 2.0% × L` | 头部 `2.5–4.0 mm` / 全身 `15–25 mm` | 融合颅颊吻或躯干四肢大体积；大半径 `Grab` / `Clay Strips` 锁 360° 剪影，不沾任何细节 |
| **2. 中粒度次级块面（Medium Secondary）** | `0.4% – 0.8% × L` | 头部 `0.8–1.5 mm` / 全身 `6–10 mm` | 建出 Asaro 平面转折、眉弓、颧骨、鼻翼、锁骨与大毛簇分块；用 `Scrape` 保棱 |
| **3. 细粒度焦点收锐（Crisp Tertiary）** | `0.1% – 0.25% × L` | 头部 `0.25–0.5 mm` / 全身 `2–4 mm` | 仅在定稿模具或 **P3 实体打印终产**时启用，锐化眼睑缘、唇线、发梢脊线与打印凹槽 |

### 3.2 40,000,000 体素细胞预算硬守卫（防爆内存卡死 Blender）
在脚本执行任何 `REMESH(VOXEL)` 或 OpenVDB SDF 之前，**必须先按世界包围盒与目标 `voxel_size` 预估体素总数**，并校验全部坐标有限（`math.isfinite`）：

```python
import math

def guard_voxel_size(bbox_dims, voxel_size, max_cells=40_000_000):
    if not (math.isfinite(voxel_size) and voxel_size > 0):
        raise ValueError(f"Invalid voxel_size: {voxel_size}")
    sx, sy, sz = (max(float(d), voxel_size) for d in bbox_dims)
    est_cells = (sx / voxel_size) * (sy / voxel_size) * (sz / voxel_size)
    if est_cells > max_cells:
        safe_v = (sx * sy * sz / max_cells) ** (1.0 / 3.0)
        raise ValueError(
            f"Voxel budget exceeded: {est_cells:,.0f} > {max_cells:,}. "
            f"Increase voxel_size >= {safe_v:.5f}"
        )
    return est_cells
```

- **何时冻结与平滑过渡**：主体积与次级穿插在 85–150mm 透视及纯黑剪影下锁定后，即可冻结 `*_Blockout_Ref`；消除体素阶梯感时优先用轻度 **`CorrectiveSmooth`（`ONLY_SMOOTH`）** 或低强度 `Mesh Filter(Smooth)`，严禁狂刷 `Smooth` 抹平骨点与转折棱。

---

## 4. 引擎三：Geometry Nodes OpenVDB SDF Grid（非破坏平滑融合与 5.3.1 避坑）

Blender 5.0–5.3 原生 OpenVDB SDF 节点提供了**全程非破坏、免疫共面布尔崩溃、自带自然圆角张力**的程序化泥塑能力，特别擅长：颅/颊/吻无缝融合、干净挖眼眶与口腔凹窝、颈/肢/尾平滑过渡圆角、潮玩注塑一体外壳、以及硬芯表面粘稠滴液/浮雕覆层。

### 4.1 Blender 5.3.1 实测标准节点链与基准数据
```text
Mesh(es) → GeometryNodeMeshToSDFGrid (Voxel Size, Band Width = 4)
         → GeometryNodeSDFGridBoolean (UNION / DIFFERENCE / INTERSECT)
         → GeometryNodeSDFGridMean / SDFGridMeanCurvature / SDFGridFillet (平滑圆角过渡)
         → GeometryNodeGridToMesh (Threshold = 0.0, Adaptivity = 0.02–0.05)
         → GeometryNodeSetShadeSmooth (True)
```
- **5.3.1 实机性能与拓扑基准**：
  - 粘稠滴液 SDF 融合（`SDFGridMean(w=2, iter=3)`）：**`94.3–107.86 ms`**，`6,066v / 6,614f`，**`0` 非流形 / `0` 边界边**，末端饱满圆润；
  - 潮玩硬体块大圆角融合（`SDFGridBoolean(UNION) → SDFGridFillet(4)`）：**`149.58 ms`**，`2,395v / 2,850f`，**`0` 非流形 / `0` 边界边**。

### 4.2 Blender 5.3.1 两大必避 SDF API 核弹坑 + 4.x 回退
1. **`SDFGridBoolean` 动态插槽陷阱**：
   - `operation = 'DIFFERENCE'` 时，连 **`inputs["Grid 1"]`**（主壳）与 **`inputs["Grid 2"]`**（切割体，如眼眶/口腔挖槽）；
   - `operation = 'UNION'` 或 `'INTERSECT'` 时，`"Grid 1"` 会**自动禁用**，必须把所有参与融合的 SDF 网格**全部连入 multi-input 插槽 `inputs["Grid"]`**！
2. **`GridToMesh` 默认 `Threshold = 0.1` 吞几何陷阱**：
   - 默认正偏置 `0.1` 会把薄壁、尖耳与滴液直接削薄甚至吞成空网——**必须显式设置 `g2m.inputs["Threshold"].default_value = 0.0`！**
3. **Blender 4.x 无 SDF Grid 节点时的回退路径**：
   - 使用 `GeometryNodeMeshToVolume` → `Join Geometry` → `GeometryNodeVolumeToMesh`（注意 Blender 5.x 中 `Resolution Mode` 已迁为 Menu 槽：`inputs["Resolution Mode"].default_value = "Size"`）；或对象级 `REMESH(VOXEL) + CORRECTIVE_SMOOTH`。
   - **已知差异**：旧版 `MeshToVolume → VolumeToMesh`（约 `50 ms`）在自由管端容易残留生硬的平切端感，需要后置微调或轻度平滑。

---

## 5. 引擎四：异形收尖 `Curve-to-Mesh` 与「整壳撕裂」毛发/尾翼体积

发束、兽耳、尾巴、犄角、飘带与有机枝干若直接用默认圆形曲线扫掠，会立刻变成廉价的**“意大利通心粉管（Macaroni Tubes）”**。

### 5.1 消灭通心粉感的三条铁律
1. **非对称/带脊/内凹截面替代纯圆截面**：
   - 风格化头发/兽毛簇：使用**菱形、厚月牙、水滴或内凹多瓣截面**（每条发束天生自带立体阴影沟槽与转折高光，彻底告别圆滚滚面条感）；
   - 金属藤蔓/巴洛克雕花/硬朗角脊：使用**5 点平底屋脊截面**（实测比 4 分段圆管**省 57% 面数**，二面角达 `125.8°` 自带锋利高光脊）。
2. **三段式非对称半径收尖（绝不等粗）**：
   - 用 `taper_object` 或 GeoNodes `Spline Parameter → Float Curve` 调出清晰节奏——如发束/尾巴的 **“贴根埋入 → 中段最饱满 → 梢端利落收尖（含微翘动势）”**，或粘液滴落的 **“宽厚根部 → 细长脖颈 → 饱满肥滴珠”**；
   - **Blender 5.3 `CurveToMesh` 静默核弹坑**：5.3 起 `CurveToMesh` 不再隐式乘以样条点 `Radius`（默认 `Scale = 1.0`），不显式连线会把所有收尖曲线静默撑胖成等粗水管！**必须显式建 `GeometryNodeInputRadius` 并连线 `Radius → CurveToMesh.Scale`**（急弯处可开 `Miter Scale` 防截面塌扁）。
   - **封口未焊陷阱**：`Curve(use_fill_caps=True)` 的端盖默认未焊接（单条即残留 `16` 条非流形边），转为实壳或交付前务必加 **`WELD(merge_threshold=1e-4)`** + `Smooth by Angle`。
3. **两招防“40 根曲线散架/秃头皮”的进阶替代**：
   - **多截面放样（`Loft Splines`）**：在发束沿线排布可独立缩放/压扁/旋转的多圈截面直接放样，比单条路径 `Ctrl+T` 拧麻花可控一个数量级；
   - **整体穹顶撕裂法（Shell-First, Split-Second）**：对日系/强整体剪影头发，与其摆 40 根独立曲线，不如先建一个完美贴合颅骨的整体穹顶壳体，用 `V`（Rip）撕开发束并在表面切小口“掀皮”抽翘丝，再衬深色内壳兜底——360° 脑型绝不散架。

---

## 6. 体积流 vs 多边形拓扑：清晰的场景边界与交接裁决

| 场景特征 | 留给体积流（`ovm-blockout-sculpt`） | 必须交接边流（`ovm-poly-topology`） |
| :--- | :--- | :--- |
| **造型探索、跨物种混血体块、3/4 软糯颊弧** | **主场**（无拓扑包袱，分钟级试错剪影） | 定稿后按交付目标决定是否清书 |
| **P3 实体 3D 打印（手办、潮玩、兽装头骨、BJD）** | **直接终产**（水密、厚块、抽壳、布尔插榫） | 通常无需绕道动画四边面（仅花纹电子打版 P4 需要花纹实边低模） |
| **眼睑眨眼、口部张合/ARKit 52、肩髋肘膝大弯折** | 仅作 C1 模具 | **必须交接**：体素/三角乱网一绑骨立刻爆褶、穿球与权重撕裂 |
| **强赛璐璐 / NPR 动漫脸与极简干净二分影** | 仅作 C1 体积参考 | **必须交接**：体素微凹凸会被硬边着色放大成脏乱黑斑，须低密极净曲线笼 |
| **竖排渐变发片 UV、模块化换装、已有绑骨资产改模** | 仅允许在干净四边网上无损用 `Grab`/`Elastic Deform` | **必须交接**：严格守住顶点序、边环对齐与 UV 排向 |
