---
name: ovm-blockout-sculpt
description: Rapid 3D form-finding, volumetric blockout, organic sculpting, OpenVDB SDF/voxel remeshing, Metaball/Skin/tapered-curve massing, human-AI foreground Sculpt relay (Grab/Elastic Deform/Dyntopo), and clean retopology handoff in Blender.
---

# 快速找形、雕塑法与体素/SDF 体积建模（`ovm-blockout-sculpt`）

本技能负责**体积流（Volumetric / Sculpt / SDF）**建模：在进入边环算术与精细拓扑之前，先把 360° 剪影、头身比例、体块穿插与角色生命力彻底锁死。体积流与原生点线面拓扑（`ovm-poly-topology`）并非对立流派，而是可在同一角色、同一 Blender 视口内按阶段自由混切的两套大脑——先用「雕塑家大脑」立住活生生的整体体量，再按交付目标交接给精拓扑（P1/P2）或直接保留高密水密实体走向实体 3D 打印（P3）。

---

## 一、造型心法（道）：统一雕塑体量为何碾压“脚本拼球”

1. **彻底拒绝“气球动物”式原语拼凑**：
   - 把 UV 球、椭球和胶囊直接硬叠在一起却不融合过渡，是最典型的廉价拼接病——颈肩、腋下、胯腿与吻颊之间像塞满气球的木偶，一进灰泥或转 3/4 视角立刻穿帮。
   - **体块先行、无缝融合**：用 `Metaball` / `Skin + Subsurf` / `OpenVDB SDF` / `Voxel Remesh` 先把主要体积融为有呼吸、有张力的连续雕塑整体，确保每块次级体块**有起点、有终点、有穿插衔接**，绝不用漂浮在光蛋壳上的薄纸条蒙混过关。
2. **先立 Asaro 块面转折（Planar Block-in），再柔化过渡**：
   - **用 2D 线条思维做 3D 是雕塑的头号死穴**：看到原画眉弓或眼窝的暗线，切忌在圆球上“划一条沟”——必须把每一道明暗翻译为**受光面 + 转折棱 + 背光面**的三维穿插块体。
   - 起形阶段宁可保留果断清晰的平面切角（`Clay Strips` / `Scrape`），绝不在骨相和风格转折站稳前滥用 `Smooth` 把模型磨成软塌橡皮泥。
3. **70 / 20 / 10 松紧节奏与刚柔对比（Sharp vs. Soft）**：
   - 雕塑显得“匠气、僵硬、像塑料假人”的根因往往不是不够细，而是**处处等强度刻画**。守住 **70% 舒展呼吸大面 + 20% 中形衔接过渡 + 10% 高锐度视觉锚点**（利落的眼睑缘、内眼角、鼻软骨转折、主毛簇脊线），主动松掉重复发丝与次要杂褶，并保留极微小的自然不对称打破镜像机械感。
4. **灰泥 + 纯黑剪影闸门优先，极早铺平底色校准**：
   - 任何细节精雕或重拓扑开始前，必须先过 **灰泥体块 + 纯黑剪影 + 邮票/手机缩略图** 审形（协同 `ovm-review-aesthetic`）：正交视图只用于对齐三视图坐标；角色起形必用 **85–150mm 长焦透视（微雕精调可拉至 300mm）**；准备 P3 实体打印终审必切回 **50–85mm 真实人眼透视**。
   - 剪影站住后尽早从原画吸取肤色、发色与主衣色铺平底色——明度反差会直接改写人眼对脸宽和头身比的判断。
5. **常见体积流视觉病症即时自诊**：

| 常见体积流翻车症状 | 真正病因 | 正确纠偏动作 |
| :--- | :--- | :--- |
| 躯干四肢像直棍木偶 | 缺侧面 S 曲线韵律与正面高低错落斜率 | 粗粒度下调出骨盆前倾/膝稳后/小腿后鼓与内外侧高低错位 |
| 整张脸像软糯无骨的面团 | 过早狂刷 `Smooth`、缺少 Asaro 平面转折 | 切 `Clay Strips` + `Scrape` 重立颧面/颞侧/下颌底棱 |
| 越改越怪、局部抠不动 | 高分辨率下的“隧道视觉”与 2D 透视谎言 | 切纯黑剪影 + 缩小到邮票大小审视（单图/自由转译时敢做反比例体量修正；严格复刻三视图时优先守正交外轮廓、改横截面饱满度） |
| 头发/尾巴像散架通心粉 | 用数十根等径圆管曲线胡乱拼插 | 改用**整体穹顶壳体撕裂**或**带脊/内凹非对称收尖曲线** |

---

## 二、三角推理契约与反局部打补丁纪律

- **三角推理契约与防「Skill 诱导盲视」**：
  - 每次起形与塑形都必须让 **用户设计参考与审美直觉 ⇄ 本技能 `references/` 的参数护栏与工艺经验 ⇄ 实时 360° 视觉眼力** 三方交叉印证：
  - **严禁跳过 `references/` 凭旧记忆蛮干**（例如漏设 Blender 5.3 `GridToMesh Threshold=0.0` 削薄网格、漏连 `CurveToMesh InputRadius → Scale` 撑胖毛簇、合并体素前忘记 Apply `Mirror` 撕裂中缝、或突破 40M 体素预算卡死进程）；
  - **文档里的笔刷组合、视觉病症表与节奏比例永远只是举例而非边界**：严防加载 Skill 后只盯着文档点名的几项而盲视整体体块的“视觉舒适感”、本该平滑处的过渡断层与未提及的造型诡异之处——务必调动你自身的雕塑与艺术世界知识主动推理与挑错；
  - **严禁把“0 报错 / 100% 水密”等同于“有魅力”**——先让大形体块本身看着舒服成立、有生命张力，再谈细化与交付。
- **反局部打补丁纪律（Anti-Local-Patch）**：
  - 当大轮廓发胖、肩颈脱节、脸宽不对或整体呆板时，**严禁靠微型笔刷在局部反复磨皮或硬抠填坑**——立刻拉远镜头退回粗形层，用大半径 `Grab` / `Elastic Deform` / `Lattice` 或粗粒度体素重塑主块面；跨风格改造时果断把冲突的旧衣发移入隐藏归档集合，先救活净体剪影再叠次级形。

---

## 三、四大原生引擎速选、三层解禁边界与人机接力

### 1. 零插件四大体积起形引擎速选
- **`Metaball` / `Skin + SubD`**：几分钟拉出无缝衔接的躯干—四肢—突出长吻骨架胚，彻底消灭胶囊接缝；
- **OpenVDB `Voxel Remesh`**：把分块原语（优先 Subdiv-3 立方体）融成统一可雕黏土，按 `1–2% → 0.4–0.8% → 0.1–0.25%` 跨度阶梯逐级提密；
- **GeoNodes `OpenVDB SDF Grid`（Blender 5.x）**：全程非破坏平滑并集圆角（`SDFGridFillet`/`Mean`）、干净挖眼眶口凹与滴液覆层，4.x 自动回退 `MeshToVolume`/`Voxel Remesh`；
- **异形收尖 `Curve-to-Mesh` & 整体壳体撕裂**：用菱形/月牙/内凹截面 + 非对称收尖建发束、颊毛、兽尾与飘带，杜绝等粗通心粉管。

### 2. 三层解禁边界与同视口人机接力三拍

| 情境 / 交付范式 | 体积流的定位与选型 | 工程边界与下游交接 |
| :--- | :--- | :--- |
| **C1 · 快速找形与风格试错** | **完全解禁**，产出一次性空间模具 `*_Blockout_Ref` + `nono` 表面 2D 引导线 | **严禁直接绑骨蒙皮或冒充动画拓扑**；经 `ovm-review-aesthetic` 锁定后分流 |
| **P1 实时互动 & P2 绑骨动画** | 上游模具；精拓后仍可在干净四边网上用 Sculpt **`Grab` / `Elastic Deform`** 无损推形或带 UV 微调五官 | 变形网格必须经缩裹与主环清书交接给 **`ovm-poly-topology`**（已有精准三视图且强调硬棱/六区隔离时也可直接走 `ovm-poly-topology`） |
| **P3 实体 3D 打印（头骨 / 手办 / 潮玩）** | **一等公民终产工艺**（切片器只读高密水密流形，无需绕道动画四边面） | 保留高密外壳做防断厚块化、抽壳、布尔开孔与插榫公差，交付 **`ovm-review-tech`** 审计 |

- **人机接力三拍**：① AI 用参数化四件套 + 表面五官线在 1–2 分钟内搭出 85% 准确度的 `*_Blockout_Ref` 并切 **85–150mm** 透视；② 人类在前台 Sculpt 用 `Grab`/`Elastic Deform`/`Clay Strips`/`Scrape` 花 2–3 分钟定神韵；③ AI 锁定模具接管重拓清书或 3D 打印抽壳/打榫。
- **AI 侧三条铁律**：① **禁调 `bpy.ops.sculpt.brush_stroke`**（强依赖视口投影，无头必崩）；② **禁做无拓扑隔离的纯欧氏球 NumPy 盲推**（会拽穿眼睑/上下唇/耳背）；③ 体素/SDF 前按 `bbox_volume / voxel_size³` **硬守 `40,000,000` 体素上限**、合并前**必先 Apply `Mirror`**、全参数校验 `math.isfinite`。

---

## 四、单跳参考路由与多技能组合

| 当前任务 / 工程问题 | 单跳参考文档 | 核心覆盖内容 |
| :--- | :--- | :--- |
| 路线选型、三阶段块面与笔刷节奏、人机前台接力、防雕塑盲视与纯黑剪影验形 | [references/sculpt-blockout-workflow.md](references/sculpt-blockout-workflow.md) | AI 参数化泥塑四件套、3 阶段找形与 Asaro 块面、7 支核心笔刷节奏、人类前台 Sculpt 接力、焦距与五把反盲视尺子、四边网无损 `Grab`/`Elastic Deform` |
| 用零插件 Blender 原生构建统一有机体积（摆脱拼球感）、体素粒度阶梯、5.3 OpenVDB SDF 与收尖曲线 | [references/voxel-sdf-and-volumetric-massing.md](references/voxel-sdf-and-volumetric-massing.md) | 4 大原生引擎（`Metaball`/`Skin+SubD` · Voxel Remesh 3 级粒度阶梯 · 5.3 OpenVDB SDF 与 4.x 回退 · 异形收尖 Curve 与壳体撕裂）、40M 预算守卫与体积/边流边界表 |
| 把锁定泥坯/SDF 模具干净交接给动画四边面，防重拓缩水 2–5% 与锐棱塌糊 | [references/retopo-handoff-and-cage-bridge.md](references/retopo-handoff-and-cage-bridge.md) | 缩裹快速表情测试、`Shrinkwrap`（`Project` vs `Nearest` + 口腔/眼眶薄腔排除）、手拓 vs 半自动分工、2–5% 体积缩水补偿与交接终检清单 |

**自动组合的配套技能**：
- **美学审形闸门** → `ovm-review-aesthetic`（灰泥特写、纯黑剪影、多焦距对比与手机缩略图验型）
- **四边清书与控制笼** → `ovm-poly-topology`（`cage.py`、主环与奇偶配边、极点落位、既有资产无损修形）
- **角色解剖与打印规范** → `ovm-head-face` · `ovm-body-wardrobe` · `ovm-fabricate`（比例结构、抽壳壁厚与插榫公差）
- **硬表面硬芯 + 粘稠 SDF 混搭** → `ovm-hardsurface`（先锁诚实硬芯再叠 SDF 滴液或曲面肌甲）
- **技术体检与水密验收** → `ovm-review-tech`（`check_quad_mesh.py` / `check_print_mesh.py`）
