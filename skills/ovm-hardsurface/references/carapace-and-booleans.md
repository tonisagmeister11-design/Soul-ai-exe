# 曲面装甲、布尔切割、概念理性化、法线物理学与多件装配

本文件覆盖硬表面建模中最核心的两大几何家族——**双曲流线外壳（曲面装甲/头盔/载具壳体）**与**平直及规则曲面机械件（工业设备/建筑结构/武器机匣/支架）**——以及动工前的概念图理性化、真实分件装配、刚体绑定交接与 2D 晶格厚浮雕贴合工艺。

## 目录

1. [动工前：AI / 混乱 2D 概念图三步降噪理性化与 70/20/10 留白律](#1-动工前ai--混乱-2d-概念图三步降噪理性化与-702010-留白律)
2. [曲面着色物理学：为什么 `WeightedNormal` 会毁掉曲面，而 `DataTransfer` 精准救场](#2-曲面着色物理学为什么-weightednormal-会毁掉曲面而-datatransfer-精准救场)
3. [素体与参考壳衍生曲面外壳（Carapace）与尖脊甲片](#3-素体与参考壳衍生曲面外壳carapace与尖脊甲片)
4. [平直与规则曲面硬表面：`Boolean + Bevel + WeightedNormal` 生产栈（Blender 4.x / 5.x）](#4-平直与规则曲面硬表面boolean--bevel--weightednormal-生产栈blender-4x--5x)
5. [真实分件装配、关节原语、刚体机械绑定交接与 2D 晶格厚浮雕贴合](#5-真实分件装配关节原语刚体机械绑定交接与-2d-晶格厚浮雕贴合)
6. [工程三视图标定、装配审计护栏与脚本速查](#6-工程三视图标定装配审计护栏与脚本速查)

---

## 1. 动工前：AI / 混乱 2D 概念图三步降噪理性化与 70/20/10 留白律

面对高密 AI 概念图或结构模糊的 2D 草图，盲目逐像素复刻自相矛盾的碎线会把模型毁成 30 万面拓扑垃圾；过度简化又会丢掉全部工业精气神。动笔前必须完成**三步降噪理性化**：

1. **语义命名自检（叫不出名字不准建）**：开工前把目标拆解为具名功能部件（如 `Receiver_Upper`、`Bolt_Carrier`、`Shoulder_Pauldron_Outer`、`Elbow_Drum_Hinge`、`Cooling_Manifold`）。**凡是叫不出工程或造型功能名字的“一团糊状碎线”，严禁直接拿布尔硬切**，必须先理清它是什么零件。
2. **五层色块分件规划**：在参考图上分清 **外包壳体 / 深哑内构骨架 / 活动机械件 / 柔性管线 / 表面浮雕装饰** 五层，明确**谁包在谁外面、哪两块间有装配间隙、转轴圆心在哪、管线从哪个接口出又插回哪个接口**。
3. **保设计意图而非僵化描像素 + 抗透视缩水**：
   - 2D 概念图常藏着不可能几何；Blockout 阶段务必以**全灰模 + Flat Shading + 无微倒角**，切到目标透视焦距（50–85mm）先解决**可装配性**与**360° 截面起伏**；
   - **透视吞体量警报**：3D 透视会显著吃掉 2D 原画里巨型浮游翼、夸张机械拳套或重装腿的夸张体量——Blockout 期就必须按目标焦距直接把超大外挂件的外轮廓撑足，确认剪影张力后再切分甲片。

### 70 / 20 / 10 视觉密度留白纪律
- **大形留白区（60%–70% 表面积）**：头盔穹顶、胸甲主曲面、枪身大护板保持大片极其干净、曲率连贯的光滑面，给高光和视线留足呼吸空间；
- **中形秩序机械（20%–30%）**：集中在关节鼓轮、导轨、抛壳窗、推进喷口、耳麦涡轮等功能枢纽，善用**径向阵列（Radial Array / Spin）、对齐与平行倒角**建立工业秩序（精密感 80% 来自重复与对齐，而非乱堆碎块）；
- **小形叙事点缀（≤10%）**：小气罐与压力表、不对称工业卡箍、条码警示水贴、线束卡扣——不干扰主剪影却瞬间抬高商业完成度。微螺丝、散热孔、铭文与浅浮雕优先分流给**贴花 / 翻边浮件 / 法线烘焙**（见 `stylized-and-ornate-relief.md`）。

---

## 2. 曲面着色物理学：为什么 `WeightedNormal` 会毁掉曲面，而 `DataTransfer` 精准救场

在弯曲装甲壳、头盔、载具翼子板或圆柱筒体上直接做布尔开孔或斜切时，即便加了 `Bevel` 与 `Weighted Normal`，高光依然常出现大片波浪黑斑（Pinching）。原因并非操作失误，而是两种法线算法的**数学前提截然相反**：

- **`Weighted Normal` 的前提是大面是平的**：它按面积与面角把顶点循环法线（Loop Normals）强行拉向相邻的最大多边形面法线。在平直机械件上，这能把布尔后狭长三角/N-gon 的法线彻底压平；但在**双曲率曲面**上，相邻大面本身就是彼此倾斜的弦平面，强行向单一弦面拉偏反而把平滑球面法线掰折成棱带。
- **`Data Transfer (CUSTOM_NORMAL)` 的前提是存在未切割的完好解析/高细参考曲面**：从切割或抽壳前的完好光滑参考体（`Guide_Body` / `Ref_Shell`）按 `POLYINTERP_NEAREST`（配合 `max_distance` 或顶点组遮罩）将连续曲面法线直接拷贝回外表面循环，彻底屏蔽切口周围三角与极点对法线插值的扰动。

### Blender 5.3.1 实机定量对照（四边球斜向圆柱布尔 + `Bevel`）

对比切割后外球壳全部面角循环法线相对真实解析球面法线 $\hat{n}=\vec{v}/\|\vec{v}\|$ 的角度偏差：

| 曲面着色方案 | 评测 Loop 数 | 最大法线角误差 | 平均法线角误差 | 严重畸变 Loop 数（`>3°`） | 工程结论 |
| :--- | :---: | :---: | :---: | :---: | :--- |
| 原始 `Boolean(MANIFOLD) + Bevel` | 1,694 | `32.97°` | `5.875°` | `632` | 切口周边出现明显亮暗条纹 |
| 误加 `Weighted Normal (FACE_AREA_WITH_ANGLE)` | 1,742 | **`39.65°`（恶化！）** | `5.183°` | `617` | **曲面禁用 `Weighted Normal`** |
| **完好参考体 `Data Transfer`（`CUSTOM_NORMAL`, `POLYINTERP_NEAREST`, `max_distance=0.015`）** | 1,970 | **`0.65°`（直降 50×）** | **`0.276°`** | **`0`** | **曲面布尔与曲面壳体黄金解** |

> **高光红漆验光法（必做复核）**：漫反射灰模会藏掉约 70% 的法线波纹。任何曲面外壳或曲面切孔完成后，切到**高光泽红漆/车漆 Matcap** 或低粗糙度清漆预览旋转 360°，高光带平滑连贯才算真正过关。

---

## 3. 素体与参考壳衍生曲面外壳（Carapace）与尖脊甲片

适用于贴身角色/机甲肌甲、仿生外壳、头盔面罩、流线车体覆板与曲面家具壳体。**不要拿方盒布尔去硬切贴合有机曲线的装甲**——先锁定高细分、曲率丝滑的隐藏参考体 `Guide_Body`，再沿结构线“生长”出外甲壳。

### 3.1 结构分缝与缝隙阴影美学
1. **沿曲率主轴或解剖边界切缝**：角色贴身甲应顺应肌肉与骨骼边界（胸大肌下沿、三角肌帽缘、腹外斜肌侧线、股四头肌外弧、髂骨、胫骨脊）；载具/产品外壳则顺应主特征脊线与冲压分模线。既保留修长流畅的 S 曲线，又天然避开高曲率折痕与大形变区。
2. **浮空外甲 × 深哑内构**：高亮烤漆或陶瓷感外甲悬浮包裹在深灰/哑黑内构骨架之上，片间保留清晰物理间隙。角色肘窝、膝窝、腋下、腹股沟、腰腹等大弯折位绝不能被整块刚体铁板封死，必须留出**深色波纹软节（Accordion Bellows）或外露机械铰链**，同时提供视觉层次（Contact AO）与防穿模运动裕度。
3. **有机面与硬甲分轨**：需要细腻表情的二次元或写实人脸保留独立有机同心环拓扑；头盔/面颊侧甲作为独立硬表面叠压，不强行焊接拓扑。

### 3.2 非破坏性曲面壳体修改器栈（`curved_carapace_transfer`）

沿 `Guide_Body` 表面吸附铺出 20–60 面的极简干净四边片后，按严格顺序挂载以下修改器（Blender 4.2+ 可对末端 `Bevel`/`Subsurf` 启用 **`Pin to Last`** 防后续新增 `Mirror` 破坏栈序）：

```text
1. Subdivision Surface (levels=2)
     └─ 先细分出丝滑轮廓与均匀网格，避免低密折角直接投影起楞
2. Shrinkwrap (target=Guide_Body, method=NEAREST_SURFACEPOINT 或 PROJECT, mode=OUTSIDE_SURFACE, offset=间隙)
     └─ 将细分后的中面死锁在参考壳外侧统一净空，改参考体时甲片自动丝滑跟随
3. Solidify (offset=1.0, use_even_offset=True, use_rim=True, material_offset_rim=1,
             shell_vertex_group="Solidify_Shell", rim_vertex_group="Solidify_Rim")
     └─ 从内侧净空面严格向外长出均匀壁厚（不向内扎进参考体）；
        Rim 切边自动分到深色内构材质槽，并输出 Shell / Rim 两个顶点组
4. Bevel (limit_method='ANGLE', angle_limit=35°, miter_outer='MITER_ARC', loop_slide=False)
     └─ 沿甲片切边拉出统一宽度的受光高光倒角
5. Smooth by Angle (Geometry Nodes 修改器, angle≈38°)
     └─ 界定大面与侧面切边的锐边边界
6. Data Transfer (object=Guide_Body, use_loop_data=True, data_types_loops={'CUSTOM_NORMAL'},
                  loop_mapping='POLYINTERP_NEAREST', vertex_group="Solidify_Shell")
     └─ 关键遮罩！只把参考体的完美曲面法线回传给外甲正面（Solidify_Shell）
```

> **为什么必须加 `vertex_group="Solidify_Shell"` 遮罩？**  
> 若不加遮罩，整个 `Data Transfer` 会把侧面切壁（Rim）与倒角环（Bevel）的法线也一起覆盖成球面切向，导致甲片边缘失去锋利的厚度高光、糊成软橡胶。`Solidify(offset=1.0)` 的 `shell_vertex_group` 精准只标记新挤出的外表面壳体（不含内壁与切边），让**外表面 100% 丝滑如汽车烤漆、切边与倒角 100% 锐利挺拔**。  
> **用 GN 多曲线放样直出 Class-A 无极点 `Guide_Body`**：当流线外壳难以直接从已有素体复制、几何本质是由若干横截面连贯放样成的单张或管状双曲面时，直接调用 `hardsurface_ops.build_nurbs_loft(...)`（Blender 5.x 15 节点 GN 多曲线放样，支持各截面点数不同，原生出 **100% 纯四边面、0 内部极点、直排 `[0,1]×[0,1]` UV** 的 Class-A 光顺底壳），再配合上述 `Shell-Masked DataTransfer` 切分甲片；与 `build123d` B-Rep CAD 分工清晰——**自由光顺雕塑/流线外曲面走 GN NURBS 放样（或可选免费扩展 `SurfacePsycho`），严苛毫米公差与复杂相交变半径倒角装配体走 `build123d`**。
> **曲面加卡线防平棱**：前台在双曲 SubD 面板上加支撑环后，用免费扩展 **`EdgeFlow`（`Set Flow`）** 可一键顺应周围曲率消除局部折楞（仅用于双侧有支撑的中间边环）；曲面切孔需提前匹配基础柱体分段（常见约 48 段为平衡点）。

### 3.3 尖锐脊线异形甲片（护肩、刃翼、护手、科幻折面饰板）
面对带凌厉折脊的二次元/奇幻/硬核折面甲片，**不要从立方体布尔切起**：
1. 在正交视图铺出干净的**单层 2D 四边面剪影带**，内部自带一条贯通中央的脊骨线（Spine Loop）；
2. 沿面法线统一拉高脊骨顶点，形成双坡屋脊截面；
3. 对中央脊线与外轮廓边打 `Crease`（或补近距离支撑环），挂 `Subsurf + Solidify`；
4. 最后用弯曲变形（`SimpleDeform(BEND)`）或 2D 晶格贴合到目标肢体/主壳上。

---

## 4. 平直与规则曲面硬表面：`Boolean + Bevel + WeightedNormal` 生产栈（Blender 4.x / 5.x）

对于机加工外壳、建筑构件、机械骨架、工业枪械机匣、导轨、支架等**以平面和规则柱面为主**的硬表面，非破坏性 `Boolean + Bevel + Weighted Normal` 是迭代速度最快、高低模同源的现代工业主力。

### 4.1 布尔求解器实测对照与三大静默暗坑防线

#### Blender 5.3.1 实测基准（10 切割体战术机匣集合布尔 + 双重叠共面压力测试）

| 布尔求解器（5.3.1 枚举） | 10 切具耗时 | N-gon 数 | **非流形边** | **重叠共面压测非流形边** | 视觉实测结论 |
| :--- | :---: | :---: | :---: | :---: | :--- |
| **`FLOAT`** *(原 `'FAST'` 已彻底删除)* | 46 ms | 21 | **24（严重破损）** | **40（几何崩塌）** | 发黑炸面、底部圆孔消失，**硬表面严禁使用** |
| **`EXACT`** | 221 ms | 16 | **0** | **0** | 极度干净，容忍开放壳/非流形操作数 |
| **`MANIFOLD`（默认首选）** | 529 ms | **4（最整洁）** | **0** | **0** | 拓扑最整洁、N-gon 少 4×，要求操作数闭合流形 |

1. **求解器铁律**：Blender 5.x `BooleanModifier.solver` 枚举为 **`('FLOAT', 'EXACT', 'MANIFOLD')`**，写旧名 `'FAST'` 直接抛 `TypeError`。闭合流形优先 `'MANIFOLD'`，遇开放壳切 `'EXACT'`，避免 `'FLOAT'`。
2. **切割体开孔端强制外探越界（`≥ 1–5 mm`）**：实测证明，若减法切具的外壁与目标表面**数学严格齐平（共面）**，哪怕 `MANIFOLD` / `EXACT` 不报非流形，也会残留一层极薄闭合外壁——想切的凹槽会变成看不见的内部空腔！所有开槽/通孔减法切具外露端必须**向外伸出目标面至少 `1–5 mm`**。
3. **批量切具合一 + 后验世界 AABB 退化守卫**：多个重叠切具若直接用 `bmesh` 简单拼进同一物体（未做内部并集），`EXACT` 在 `use_self=False` 下可能吐出 `0` 面空网——先对批量切具做**真实布尔并集合一**（或走 `operand_type='COLLECTION'` 配 `MANIFOLD`）。当目标含隐蔽自交时，`EXACT` 减法偶尔会静默退化为并集（`DIFFERENCE → UNION`）把切具反粘在身上——每次减法后断言结果世界包围盒 `world_aabb` **绝不超出**目标原包围盒（仅留微小容差）。

### 4.2 `Bevel`、`Smooth by Angle`、`Weighted Normal` 与 5.x 无头 API 避坑

| 环节 | Blender 3.x 过时写法（失效/报错） | Blender 4.1–5.3 实测正确写法 | 关键参数与原因 |
| :--- | :--- | :--- | :--- |
| **倒角权重** | `edge.bevel_weight = 1.0` / `bm.edges.layers.bevel_weight` | 浮点边属性 **`bevel_weight_edge`**：`bw = bm.edges.layers.float.get("bevel_weight_edge") or bm.edges.layers.float.new("bevel_weight_edge")` | `bev.limit_method = 'WEIGHT'` 配 `bev.edge_weight = 'bevel_weight_edge'`；需要配合加权法线时可设 `bev.face_strength_mode = 'AFFECTED'` |
| **倒角拐角与防塌** | 默认 `MITER_SHARP` + `loop_slide=True` + `clamp_overlap=True` | `miter_outer = 'MITER_ARC'`、`loop_slide = False`、设计期可关 `use_clamp_overlap = False` | `MITER_ARC` 消三边尖刺；关 `loop_slide` 防布尔斜边拽歪倒角；关 `clamp_overlap` 防单处微米重叠锁死全模型倒角 |
| **自动平滑（非破坏）** | `mesh.use_auto_smooth = True`（4.1 起删除） | 全选面 `Shade Smooth` → 挂载 **`Smooth by Angle`** GN 修改器（`bpy.ops.object.shade_auto_smooth(...)`） | **5.3 两大变更**：① Essentials 路径改为 `"nodes/geometry_nodes_essentials.blend/NodeTree/Smooth by Angle"`；② `gn_mod["Input_1"]` 已删（抛 `TypeError`），必须改用 **`gn_mod.properties.inputs.Input_1.value = rad`** |
| **自动平滑（零修改器静态）** | `mesh.use_auto_smooth` | `mesh.set_sharp_from_angle(angle=rad)`（5.x 原生）或 BMesh 写 `edge.smooth` | 零拆边标记 `sharp_edge`，适合静态中低模与无头纯数据管线 |
| **加权法线** | 放在 `Smooth by Angle` 之前，或滥用于双曲曲面 | **必须排在 `Smooth by Angle` 之后**，`WeightedNormal(mode='FACE_AREA_WITH_ANGLE', weight=50, keep_sharp=True, use_face_influence=True)` | 勾选 `keep_sharp=True` 尊重锐边；若切口仍有孤立长三角拉扯着色，加一条引导边（Knife 连最近角点）立刻拉平，**无需在纯平面强求全四边面** |
| **无头批跑 & 5.2+ 杂项避坑** | 不带 `--factory-startup` 跑 `blender -b`；用 `MeshEdge.link_faces` 或 `vertices[::n]` | 后台一律 **`blender --factory-startup -b`**；松边改走 `bmesh`；不用 `bpy_prop_collection` 步长切片；镜像用 `mirror_clean` 同步 `reverse_faces()` | **`Hard Ops` / `GroupPro` / `PolyQuilt_Fork`** 在模块 import 阶段调用 `gpu.shader.from_builtin`，不带 `--factory-startup` 跑无头模式直接抛 `SystemError` 崩溃！ |

### 4.3 重叠布尔倒角炸裂备选、铸件平滑融合与 4-in-1 烘焙同步
- **零插件铸件平滑过渡（Gleb Alexandrov 配方）**：两部件 `Boolean(UNION)` → `Bevel` 切出过渡带 → 扩选过渡面 → `Smooth Vertices` → `Alt+S` 微调，无雕刻即可做出铸铁/焊接平滑圆角。
- **多重布尔倒角必炸的高模两解**：
  1. **Blender 5.3 原生 OpenVDB SDF 圆角**：`MeshToSDFGrid → SDFGridBoolean → SDFGridFillet / SDFGridMeanCurvature → GridToMesh(Threshold=0.0)`，零拓扑约束生成水密高模圆角；
  2. **通用 4.x/5.x "Lazy Remesh" 流程**：所有硬折边打 `Crease = 1.0` → `Triangulate(min_vertices=5)` → `Subsurf(use_creases=True)` → `Remesh(mode='SHARP')` → `CorrectiveSmooth(smooth_type='ONLY_SMOOTH')`（仅作渲染/高模烘焙源/打印，不作低模）。
- **双阶段倒角分离与 4-in-1 游戏烘焙铁律**：
  - Blockout 与低模基底只保留**改变轮廓的大圆角**，微倒角留给高模/修改器层，切忌过早烤死进底模造成重拓与 UV 地狱；
  - 游戏低模每条锐利转折边同步赋予 **`Bevel Weight` + `Crease = 1.0` + `Mark Sharp` + `Mark UV Seam`**——硬着色边不切 UV 接缝，烘焙法线必出黑线；导出引擎前挂 `Triangulate` 锁死对角线并保护自定义法线。

---

## 5. 真实分件装配、关节原语、刚体机械绑定交接与 2D 晶格厚浮雕贴合

### 5.1 真实独立分件（Loose Parts）与截面起伏
- **高分件装配感**：成熟工业武器实测常由 **50–55 个独立连通部件**拼装而成，机器人与机械臂严格按运动副拆分（如扳机、枪栓、空/满弹匣独立分件），自然产出锐利拼缝与 Contact AO，绝不强行焊成单一网格。
- **拒绝“侧视图纸片挤出”**：Blockout 期必用 45° 斜视与顶/正视图验**厚薄阶梯**（主承力框最厚、内凹减重板较薄、加强筋凸起、导轨与散热口有真实内深）；冷兵器刃口/锋利翼缘沿刃线保留干净边环，合锋处保留 **`0.3–1.0 mm` 极细实倒角**接冷光，绝不做 0 厚度黑刃。

### 5.2 四种模块化机械关节原语 + 刚体机械绑定交接要点
在肩/肘/腕/髋/膝/指节/连杆处先做一套统一倒角语言的微型原语库实例化复用：
1. **圆鼓铰链（Drum Hinge）**：单轴转鼓 + 侧端盖沉头螺栓（肘、膝、舱门、翻盖）；
2. **双轴 U 形叉（Clevis / Universal Yoke）**：双耳叉架 + 十字销轴（腕、踝、摆臂）；
3. **球窝万向节（Ball Socket）**：高光球头 + 开口抱箍座（肩、髋、云台）；
4. **双截伸缩活塞（Telescoping Piston）**：粗外筒 + 细镀铬内杆 + 两端铰耳。

**分件建模时就须为刚体绑定铺好路（防止铁板变香蕉橡皮泥，详归 `ovm-rig-perform`）**：
- **100% 单骨刚性权重**：硬甲、金属指节、齿轮与机匣按部件 `L` 全选刷 **`weight = 1.0`** 给唯一骨骼（实测 5 套开源机械绑定刚性度均达 **99.56%–100%**；进游戏引擎首选单骨架刚性蒙皮而非对象级 `BONE` 父级）；
- **无环液压活塞（Blender 5.3.1 实测 `0.0000°` 零误差）**：严禁让两截活塞互相 `Damped Track`（必报 `Dependency cycle detected` 与 1 帧滞后！）——改在上下肢设被动目标子骨（`Piston_A → TGT_B`，`Piston_B → TGT_A`），或令外筒骨 `Locked Track` 指向下臂锚点、内杆骨翻转朝向挂 `Copy Location`；
- **浮动避让护甲 / 齿轮 / 线缆 / 换弹**：裙甲/肩甲/大腿侧甲挂独立辅助骨配 `Copy Rotation(0.3–0.5) + Limit Rotation` 自动外翻；齿轮啮合与双向夹爪用零脚本 **`Transformation` 约束**（安全兼容 `--disable-autoexec`）；柔性电线用 `Curve + Hook`；FPS 换弹弹匣用 **`Child Of (Set Inverse)`** 切 `Influence: 1 → 0` 脱钩；**严禁在 Driver 中读取被自身骨架形变的物体 `.dimensions`**（会直接触发多处依赖环，改用静态半径常量或 Rig 自定义属性）。

### 5.3 2D 扁平晶格缩裹（`2D-Lattice Shrinkwrap`）：厚 3D 浮雕贴曲面绝不压扁
> **常见翻车**：对已有 3D 厚度或镂空雕花的徽章、通风窗、散热栅格、装甲窗直接挂 `Shrinkwrap`，会把顶面与底面同时压到曲面上变成 0 厚度二维煎饼！

**零依赖原生正解**（`hardsurface_ops.wrap_relief_via_2d_lattice`）：
1. 在平面正交态建好完整 3D 厚度与倒角的浮雕/扣件；
2. 创建紧包该浮雕的 **`Lattice`**，令垂直贴合面的法向轴分辨率 **`W = 1`（或 `2`）**，平面两轴 **`U = 12–20, V = 12–20`**；
3. **只给 `Lattice` 对象本身**挂载 `Shrinkwrap`（`NEAREST_SURFACEPOINT` / `PROJECT`，可选目标曲面 `Vertex Group` 限区）；
4. 给厚 3D 浮雕挂 `Lattice` 修改器指向该晶格 → 沿任意双曲面自由滑贴且 **100% 保住 3D 厚度与镂空**。

### 5.4 有机向硬表面平滑过渡（人体工学握把、流线手柄）
侧视图按手指凹槽起伏排平行四边网 → 侧挤加厚镜像细分出饱满握感；表面防滑纹凹框（Stipple Panel）沿外缘走一圈闭环护边，将必然产生的 **5 边极点（5-poles）刻意推到平坦过渡面**而非转角；顶部对接机匣处维持严格平直的双支撑环。

---

## 6. 工程三视图标定、装配审计护栏与脚本速查

### 6.1 工程蓝图与三视图物理标定纪律
- **正交 ≠ 三视同尺度**：拼合多视图常来自不同缩放或带透视的实拍，须逐视图核对基准跨度；
- **透视跨深度误差**：用照片标定尺寸时，偏离基准平面深度 $\Delta z$ 的特征相对视距 $D$ 会产生约 **`Δz / (D + Δz)`** 的缩放误差；单应性校正（Homography）仅对共面标记点有效；
- **无标尺不臆造绝对毫米数**：无明确标尺或标准件（如 M3 孔、标准导轨、已知人高）时，草稿阶段只定相对比例与量级档，待用户确认总长/总高后再落定毫米尺寸。

### 6.2 多件装配与硬表面审计护栏（交由 `ovm-review-tech` 的 `check_hardsurface.py`）
- **规则表成对间隙**：显式区分必须留净空的活动铰链/滑轨/打印公差件（`min_mm`，如 `0.15–0.35 mm`）与合法隐藏压入的叠压甲片/螺栓底座（`allow_overlap` / `hidden_ok`）；
- **同岛 vs 跨岛自交归因 + BVH 埋面检测 + 逐壳嵌套法线**：区分 `same_island`（真建模穿帮）与 `cross_island`（合法嵌套压入）；用面心沿外法线 BVH 射线抓内部埋面（比 `delete_loose` 和 `select_interior_faces` 可靠得多）；用 3 轴射线奇偶逐连通壳验世界法线，自动豁免合法中空内腔；全程输出 **`pass / fail / degraded`** 三态 JSON（跳过项或异常绝不伪装 `pass`）。

### 6.3 对应脚本入口
- 布尔 + 倒角 + 平滑 + 加权法线（含批量切具合一、外探检查与 AABB 退化守卫）：`scripts/hardsurface_ops.py` → `boolean_bevel_wn(...)`
- 素体衍生曲面甲片 + Shell-Masked 法线传递：`scripts/hardsurface_ops.py` → `curved_carapace_transfer(...)`
- GN 异构多曲线放样（无极点 Class-A 参考壳/流线壳体）：`scripts/hardsurface_ops.py` → `build_nurbs_loft(...)`
- 厚 3D 浮雕 2D 晶格无损贴面：`scripts/hardsurface_ops.py` → `wrap_relief_via_2d_lattice(...)`
- 平行传输管线扫掠（含外接圆弯折半径预检）与清洁镜像：`scripts/hardsurface_ops.py` → `parallel_transport_sweep(...)`、`mirror_clean(...)`
- 硬表面与多件装配专项体检：`ovm-review-tech` 的 `scripts/check_hardsurface.py`
