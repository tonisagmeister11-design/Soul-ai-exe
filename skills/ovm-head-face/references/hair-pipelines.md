# 立体头发与兽毛工程产线手册（7 条互补引擎与 Blender 5.x 避坑）

> **核心工程纪律**：凡是成熟插件（如 `HairMesh`、`Mio3 UV`）、NURBS / Geometry Nodes 曲线放样、单穹顶撕裂或雕刻重拓能更自然、更顺滑做出体块发束的场景，**优先选用对应插件与流线引擎，绝不把整头发型退化成纯手写 Python 逐点硬拼圆管/面片！**
> 下述 7 条产线不是“七选一”的封闭单选菜单——**同一颗头上完全可以按区域与意图自由混搭**（例如内底帽 + `HairMesh`/NURBS 主发束 + `SubD+crease` 刃状焦点簇 + 少量贴面飞丝），并可按 [ovm-core 插件表](../../ovm-core/references/environment-and-mcp.md) 主动向用户征询安装配套开源扩展。

---

## 1. `HairMesh` 插件产线（Blender 5.1+ 风格化体块头发首选，双向人机共创）

`HairMesh`（GPL-3.0 开源免费，经 Blender 5.1/5.2/5.3.1 实测稳定）底层是纯 Python 的**双边界曲线 + 拉伸壁 + 三站截面四元数平行传输四边放样引擎**（非几何节点、也非纯模态黑盒）。它同时对人类前台手调与 Agent 程序化构建极其友好：

- **Agent 非模态全自动驱动 + 保留 100% Live 工程给人类**：
  1. 按发流生成 `.hairmesh` JSON（`app: "anime-hair-modeler"`；坐标系转换 `from_blender(x, y, z) = (x, z, -y)`）；
  2. 在前台活体 MCP 依次调用公开非模态算子：
     - `bpy.ops.hairmesh.import_project(filepath=..., scale_mode='MANUAL', scale=1.0, import_head=False)`
     - `bpy.ops.hairmesh.convert()` → `bpy.ops.hairmesh.confirm_conversion()`
     - `bpy.ops.hairmesh.conversion_view(mode='BAKED')`
  3. 生成干净可编辑四边发片的同时，**完整保留 Live 源工程**——人类随时可在前台按 `Shift+Alt+H` 直接拖拽边界曲线微调弧度与厚度，无需推倒重来。
- **源码实测三大避坑（必防）**：
  1. **零自动 UV**：`HairMesh` 导出网格默认不含 UV 层，**强建议与 `Mio3 UV` 成套安装使用**，一键竖直拉直发片 UV；
  2. **重跑 `Confirm` 会重置下游数据**：再次调用 `confirm_conversion()` 会覆盖重建目标网格，清除其上已画的 UV、顶点组与形态键——大形与分组未敲定前先专注造型，定型后再展 UV 刷权（或做好数据转移）；
  3. **对称中线不自动焊点**：启用对称模式时中线两侧发片顶点默认分离，合模定型后须执行 `Snap to Mirror Plane` + `Merge by Distance` 消除中线裂隙。

---

## 2. 原生 NURBS 曲线放样 & Geometry Nodes 无翻面扫掠（零插件流线首选）

当未安装 `HairMesh` 或需要极少控制点快速拉出流畅长发、波浪发、大耳毛与发带时，**优先用 NURBS 曲线（而非 Bézier）**——无冗杂双柄、自带连续光顺弧线，且天然带参数化直 UV。

- **Blender 5.x NURBS 六条实测避坑（漏任何一条都极易翻车）**：
  1. **默认 `2D` 拍扁坑**：`bpy.data.curves.new(..., type='CURVE')` 默认 **`dimensions = '2D'`**（所有控制点 Z 坐标静默归零！），脚本建 3D 发束曲线必显式设 **`dimensions = '3D'`**；
  2. **`Bezier → NURBS` 折角与吞点坑**：由 Bézier 切 NURBS 会遗留 **`use_bezier_u = True, use_endpoint_u = False`**（4 点出现 45° 生硬折角、Edit Mode 挤出第 5/6/7 点时直接吞点），务必设为 **`use_bezier_u = False, use_endpoint_u = True`**（推荐 `order_u = 4`）；
  3. **彻底根治过头顶 180° 翻面（Twist）**：默认 `Z_UP` 只要曲线越过头顶或贴近垂直 Z 轴就会 180° 猛翻拧麻花——改设 **`twist_mode = 'MINIMUM'`**，或在 Blender 5.3 Geometry Nodes 中用 **`SetCurveNormal`（`inputs["Mode"].default_value = "Free"`）** 以头皮向外法向锚定每点朝向（实测穹顶贴合度 `0.9953`）；
  4. **偏心脊截面与 5.3 显式半径链接**：截面禁用等圆管，改用 4–6 点压扁月牙或带尖脊菱形（画在 XY 平面并清 Scale；`bevel_object` 吃物体 `scale` 但忽略 `location/rotation`）；**Blender 5.3 `CurveToMesh` 务必显式连接 `GeometryNodeInputRadius → Scale`**（否则收尖半径全部失效变成等粗香肠）；
  5. **封尖与端盖焊接**：`tip_radius = 0` 会留下未合并重合顶点，`use_fill_caps = True` 会生成未焊接三角端盖——转网后按束谨慎清理或改用下方 §3 的 `4×4` 四边封尖；
  6. **自动 UV 旋转 90°**：曲线自动 UV 沿曲线走向为**横向 `U`**，转网格后先整体旋转 90° 再做竖向渐变染色与各向异性高光。
- **多截面放样与转网塑形**：对于宽大波浪披发，可直接用 Blender 5.3 原生 **GN 多曲线放样**（把数条不同形状截面曲线放样为无极点纯四边网格，见 `ovm-hardsurface/scripts/hardsurface_ops.py` 的 `build_nurbs_loft`），彻底绕开单轨曲线 `Ctrl+T` 调扭转的折磨；传统曲线拉准大势后**尽早转网格并切 Sculpt `Grab` / `Elastic Deform`** 精调 360° 贴合与剪影。

---

## 3. 低模四边控制笼 + `SubD` 折痕脊（`crease_edge`）与四站 `4×4` 封尖

对于需要精确控制每一条边流、利落高光脊或严格适配游戏/动画环线的发簇，这是零插件最稳妥的精细四边产线：

1. **四站构型 + 偏心脊截面 + 平行传输**：沿**根部、最宽处、转向处、梢部**等关键站位布设闭合截面，每圈赋予独立宽/厚/扭转；表面做偏心主脊、背面柔回收；把上一圈宽轴投影到新切线的垂直平面并归一化（近平行时切换辅助轴），逐圈确认脊线连续无翻转后再连四边面；
2. **Blender 5.x `crease_edge` + 预标 `seam` 100% 闭合保脊法**：对每簇发束的主脊边缘写入浮点折痕层 **`bm.edges.layers.float["crease_edge"]`**（值约 `0.45–0.65` 调手办/二游刃脊锐度；**注意旧 `bm.edges.layers.crease` 在 5.x 已移除**），并同时预标 **`edge.seam = True`**，配 `Subsurf(2–4)`——实测折痕与 Seam 在细分后 **100% 闭合保真零锯齿**，一次拿到锐利高光脊与规整 UV 切缝；
3. **`4×4` 四边封尖与细分三病症**：发根略微插入皮肤或承托束；发梢保留偶边收口（如 16 边分四组各 4 边填 `4×4` 四边网，内部格点逐层向尖端提起），避免高价星状极点；开细分逐梢排查 **① 钝头（过平）、② 极点折痕、③ 薄到背面压穿正面翻面**。若依赖曲线采样顺序建控制关系，修改曲线点数/方向后务必重建映射。

---

## 4. 单穹顶壳体 `V` 撕裂 + 表面掀皮飞丝 + 两种低模假辫

极适合**低面数（整角 2 万面级）、360° 绝不散架、零发束黑缝且追求手绘级三渲二/穹顶法线伪透光**的作品：

1. **单穹顶壳体 `V` 撕裂**：从单一方块/平面压出贴合颅骨的光滑 8 边穹顶先锁死 360° 脑型与连续法线场 → 按分区用 **`V`（Rip）撕裂**切开发缝、顺弧下拉捏尖；
2. **暗调极简内衬兜底壳**：外发内侧建一层极简纯色暗调内衬兜底（外简内纯做视觉降噪；波波头底部可在内圈塞极简倒锥发尾防仰拍空洞，内衬勿雕碎抢戏）；
3. **表面掀皮飞丝破头盔感**：不在光滑帽壳上乱贴杂管，而是在发壳/兽耳表面切 **1 个极小 V 字口直接挤出飞丝**（与主发共享连续法线场），仅在剪影外缘点缀 2–3 根轻盈细丝；
4. **两种低模假辫**：
   - **折纸交叉切边法**：之字折叠 → 阵列 → 沿编织纹 `Split Edge` 拉棱，造型利落硬朗；
   - **5 边双柱实例化心形瓣**：实例化对称瓣节（改一瓣动全辫），观感蓬松圆润、改型极快。

---

## 5. 整体雕刻 + AI 零妥协三级保脊重拓扑 & 手办六法（Blender 5.x 转译）

极适合自由度高、强调流畅雕塑大势的兽毛大簇、厚实手办发与 P3 实体打印发块：

- **破除人类疲劳妥协**：人类教程常因手工修边耗时而妥协“只修前额 2 撮主毛、其余次要小毛直接沿用自动重拓结果”；对 Agent 而言批量理顺刃脊边只是时间成本——**交付给动画/引擎的次要毛簇同样应保脊去锯齿，不留粗糙烂边**。
- **Blender 5.3.1 `Quadriflow` 实测警告**：实测 `quadriflow_remesh(use_preserve_sharp=True, preserve_attributes=True)` 在封闭网格上会**完全丢失锐边（`out_sharp_preserved = 0`）**，切勿指望它直接保住发束棱脊！
- **三级保脊重拓扑策略**：
  - **Tier 0（原生直出）**：造型明确时直接走 §3 低模控制笼 + `crease_edge` + 预标 `seam` + `SubD`，一步到位无返工；
  - **Tier 1（用户已购 `QuadRemesher`）**：先沿主脊把雕塑发块分为正/背双材质（`MAT_Front` / `MAT_Back` 或 `Face Sets → Materials`），勾选 **`Use Materials = ON`** 锁死外轮廓脊线；
  - **Tier 2（零插件高雕转四边）**：**保脊双瓣贴合（Crest-Locked Clamshell）**——沿主脊提取闭合轮廓环，将正背两瓣规整四边片分别 `Shrinkwrap` 贴附高雕后沿脊线焊接并标 `Seam`。
- **手办 / 精雕发艺在 Blender 5.x 的落地手段**：
  - 大势雕刻遵循 `Clay Strips` 铺体块 → 轻 `Smooth` 保脊 → `Pinch` 锐化主脊 → 极轻 `Mesh Filter`；
  - 梭形丝沟（两头收尖的优雅凹槽）可用沿纵向 `sin(π·t)^p` 三线压槽稳定生成；
  - 薄发片单面精雕时，脚本操作以法向半空间门控 `dot(v.normal, side_dir) > 0.25` 实现等价于 `BackfaceMask` 的防背面穿透保护；
  - **破除橡皮泥/亮面塑料感**：在拉直竖向 UV 上叠加程序化纵向拉伸微模糊 Detail Normal Map（如 `Cells` 纵向强拉伸 + 轻模糊）或 Geometry Nodes 基于直 UV 的多频 `Wave/Gabor` 细丝置换，配各向异性高光（可选灰度噪波连 `Anisotropic Rotation`）；
  - **P3 实体 3D 打印豁免**：面向 GK/手办打印的发件可直接保留高密水密雕塑壳与合理分件榫卯，无需强转动画四边网。

---

## 6. EEVEE 风格化 `Hair Curves`（仅限 P2 离线渲染，注意实时引擎边界）

适合在 Blender EEVEE 内直接渲染毛绒茸、云雾感或笔触感风格化动物毛皮与动漫柔发（**严守交付边界**：P1 实时互动平台 VRChat / Unity / VRM / UE 无法直接运行 Blender `Hair Curves`，实时项目请改用壳层毛 Shell-Fur、多边形毛簇或 Alpha 发片）：

- **关键实测配置**：`Curves` 设 `Shape = Strip`，关闭曲线自身投影 **`visible_shadow = False`**（免生乱影）；
- **防转身光照翻转铁律**：材质读 `Attribute("surface_normal")` 后，**必须经过 `Vector Transform (Object → World)` 转换**再接入 `Principled BSDF (Roughness = 1.0) → Normal`；
- **防 EEVEE 光追黑麻点**：将材质 **`Render Method` 设为 `Blended`**（取代默认的 `Dithered`）；
- **自动吃底色与柔风**：使用共享底色节点组让底层网格 Color Attribute 自动继承到 `Curves` 的 `Spline` 域；底部叠 `Displace Hair Curves` 做轻风飘动（更多着色调校见 `ovm-lookdev/references/fur-skin-and-color-extremes.md`）。

---

## 7. 洋葱式六层交叉 Alpha 发片 & 实体+发片混合路线

适合写实/半写实或高预算次世代混搭角色，追求极致近景空气感与发丝层次：

1. **6 槽位递增稀疏 4K 图集**：由密到疏依次覆盖——不透明封头皮底层 → 中密主力 → 中疏补漏 → 破型分组 → 极疏飞丝 + 额前胎毛；
2. **由内向外 6 层铺片**：头皮底漆 → **`1 密父片 + 2 半疏子片十字交叉`**（彻底消灭侧视纸片感！）→ 主体积破型 → 逆向扰动 → 轮廓飞丝 → 额前胎毛；
3. **实体 + 稀疏发片混合路线**：内层用实体厚发核（§1–§5）稳锁 360° 体积与剪影，仅在发缘/发梢叠加极稀疏 Alpha 飞丝破轮廓——**成败关键在于严控底核与外片的颜色、明度、粗糙度与高光频段完全统一**；
4. **发际线硬边排坑**：实时引擎侧可为发根配 **Pixel Depth Offset（PDO）**、降低发根 AO 并柔化 Edge Mask，同时在实时光照下 360° 专查透底黑缝。
