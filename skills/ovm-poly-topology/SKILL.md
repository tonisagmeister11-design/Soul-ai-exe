---
name: ovm-poly-topology
description: Precision polygon/edge-flow modeling, native quad control cages (cage.py, Edit Mode, BMesh), SubD/Crease workflow, edge-loop routing, pole placement, even-parity arithmetic, bridge stitching, clean retopology, and vertex-order-safe editing on existing Blender models.
---

# 点线面原生精细建模、四边拓扑算术与 `cage.py`（`ovm-poly-topology`）

本技能负责**边流与控制笼（Polygon / SubD / Edge-Flow）**建模：涵盖从空白网格第一颗顶点、`cage.py` 确定性四边笼与 BMesh 局部续接，到奇偶配边算术、极点细分力学、干净重拓扑，以及**严格守住顶点序与形态键/驱动兼容性的已有 `.blend` 模型精修**。

---

## 一、拓扑心法（道）：边流不是网格装饰画

1. **每条循环边只为两件事存在——轮廓/体面转折，或动态形变折痕**：
   - 好的拓扑绝不是把模型画成密密麻麻的均匀方格纸。每一圈循环边都必须明确说明它服务于哪条**外轮廓/平面转折棱**，还是哪条**挤压/拉伸/旋转的形变线**（眼裂、口缝、法令纹、肩腋、肘膝、腰腹）。
   - 不清楚终点在哪就随手加一圈 `Ctrl+R`，会把高密线一路贯通到平缓区，立刻制造出调不平的高光波纹、面数失控与权重灾难——局部高密必须在平缓非核心区通过 `3-to-1` / `4-to-2` / `5-to-3` 优雅收束。
2. **「细分并征服（Subdivide & Conquer）」：低密用折痕锁大形，禁过早卡死线**：
   - 底笼起形阶段，用 **`Edge Crease = 1.0`** 配 1 级预览细分控住所有硬朗体面转折，**严禁在主轮廓未锁定前过早倒角或密铺保护环**（否则后续应用一级细分会令早期卡线爆炸成一堆管不动的死密线）；
   - 在弧面或柱体上挖洞、做内凹前，**先匹配足够的基础曲面分段**再切口，而不是事后靠乱连三角去救塌陷的曲面高光。
3. **意图导向优先于“教条纯四边”**：
   - 眼周、口周、法令纹与大弯曲关节必须坚守纯粹连贯的四边面环流；
   - 而在耳前后颊、后脑遮挡区、极微小的二次元鼻尖两侧，或需要锁死赛璐璐硬阴影切边/防引擎自动三角化折坑的眼角嘴角，按意图使用规范的 `3-to-1` 改向或手动锁定对角线完全合理——拓扑的终极考卷是**极值变形零折痕 + 360° 轮廓如一笔拉出的顺滑曲线**。
4. **动笔前五问（拓扑决策透镜）**：
   - ① 这条边环承载的是**静态体面转折**还是**动态压缩/拉伸**？
   - ② 局部加密的边流将在哪片平缓骨性区通过 `3-to-1` / `4-to-2` / `5-to-3` 终止收束？
   - ③ 所有待封洞口与双环桥接的边界边数是否满足**偶数守恒**（`4F = 2E内 + E边界`）？
   - ④ 新生的 5 价点（E-pole）与 3 价点（N-pole）是否停在平缓骨性安全区，远离折痕线与高光脊？
   - ⑤ 当前是**新建空白笼**，还是**已有绑骨/形态键资产的手术改模**？

---

## 二、三角推理契约与反局部打补丁纪律

- **三角推理契约与防「Skill 诱导盲视」**：
  - 每次构网、重拓与改线必须让 **用户设计参考与风格意图 ⇄ 本技能 `references/` 的拓扑算术与 API 纪律 ⇄ 实时 1 级细分斜光检视** 三方互相校准：
  - **严禁跳过 `references/` 凭直觉硬凑点面**（例如没算奇偶往奇数洞硬塞退化四边面、BMesh 增删后忘了 `ensure_lookup_table()`、活体 MCP 会话误调 `read_factory_settings` 断连、或镜像未显式中线导致上下唇粘死）；
  - **文档中的算例与决策问题永远只是启发举例，绝非边界**：拓扑终究服务于**让人眼看着舒服顺滑、无意外平滑过渡断层、动起来自然的真实造型**——严防加载 Skill 后只查文档提到的几条指标而盲视未提及的曲面别扭处，务必调动你的三维造型与工程世界知识全面排查；
  - **严禁把“0 非流形 / 100% 四边面”等同于“好看”**——最工整的拓扑笼也能包出一张扁平呆板的木偶脸，审美与造型说服力必须交由 `ovm-review-aesthetic` 综合把关。
- **反局部打补丁纪律（Anti-Local-Patch）**：
  - 遇到奇数边封闭洞、细分星状捏痕或斜光波纹时，**严禁硬塞尖角钻石面、在已有面上误按 `F` 拉虚空浮线，或揪住一两颗孤点原地反复微挪**——立即沿边流往上游追查漏段/多环，调整分段奇偶、迁移极点至平缓区，并按整条循环曲线顺滑曲率。

---

## 三、新建控制笼 vs 已有 `.blend` 无损手术（双轨守则）

| 作业入口 | 首选建模与编辑手段 | 绝对工程红线 |
| :--- | :--- | :--- |
| **入口 A · 新建空白控制笼 / 泥坯重拓** | 编辑模式五步法（单次换算 `(横向, -向前, 垂直)/1000`）、`scripts/cage.py`、`BMesh` 逐段铺带、`Edge Crease = 1.0` + 1 级 SubD、重拓五步序；**凡几何本质是沿单一路径平滑扫掠或跨截面无极点放样（单一 `U×V` 流形）的部件，优先由 NURBS 曲线 / 5.3 GN 多曲线放样生成纯四边网再转回精修** | 严禁“光滑 UV 球 + 高斯鼓包 + 浮片条”拼凑有机角色；严禁大形未定前过早卡死倒角；所有闭环索引不重复首点；存盘前切回 `OBJECT` 模式 |
| **入口 B · 已有 `.blend` 模型精修 / 换装（一等入口）** | **锁死顶点序**：原地挪点、Sculpt `Grab`/`Elastic Deform`、`Lattice`、**`PREVIEW_*` 非破坏形态键**供用户拉滑块审形、局部隔离切面重做并严格对齐接口环 | **存在 Shape Keys / 驱动 / 骨骼权重时，严禁 `Remesh`、`Decimate`、整网 `from_pydata` 重建或 `new_from_object` 覆盖原网格**；严禁无隔离全局 `Merge by Distance`（防上下唇/上下睑/衣层粘死）；调完形态键必查误牵连顶点；存盘前切回 `OBJECT` 模式 |

### 重拓扑五步骨架序 & 四大隐形拓扑毒瘤警报
- **重拓扑五步序**：`① 锚点主环（偶数闭环）` → `② 骨架桥带（对齐解剖标志）` → `③ 奇偶配边（平缓区落 3-to-1 / 4-to-2）` → `④ 填格与曲率松弛（Grid Fill / Coons / Relax）` → `⑤ 缩裹保真与棱面重锐化（排薄腔、补 2–5% 体积缩水、1 级 SubD 斜光复查）`。
- **四大隐形拓扑毒瘤（收口必清零）**：
  1. **尖角/凹角钻石面**（引擎三角化后必出法线黑斑 → 细分邻边 + `J` 重连为规整凸四边）；
  2. **在已有面上误按 `F` 造出虚空浮线**（铁律：有面切分必用 `J`/`K`，无面填洞才用 `F`）；
  3. **`E` 挤出取消未撤回的重影零距点**（悄悄把四边面变 N-gon → 分组谨慎合并，避开贴近唇/睑）；
  4. **单条长环盲目贯通全身**（禁止随手 `Ctrl+R` 穿头穿身 → 用 `3-to-1` / `4-to-2` / `5-to-3` 局部收束）。

---

## 四、脚手架脚本、单跳参考与离线基准自检

| 当前任务 / 工程问题 | 单跳直达入口 | 核心覆盖内容 |
| :--- | :--- | :--- |
| 局部坐标单次换算、有机结构红线、边/面带/4 对 5/开窗/Coons/镜像、编辑五步表、活体 MCP 安全护栏、`cage.py`/BMesh API、离线 4 环练习与 6 引擎路由 | [references/native-mesh-and-cage.md](references/native-mesh-and-cage.md) | 原生点边面建网 100% 完整底功、`Cage.row`/`bridge`/`mirror_x`/`to_object`、BMesh 生命周期与 `from_pydata` 纪律、`EyePatch` 离线验证（`128V/224E/96F/2 islands/64 boundary`） |
| 通用四边拓扑算术（奇偶守恒、`3-to-1`/`4-to-2`/`5-to-3` ASCII 构型、错位增线伪代码）、Catmull-Clark 极点物理、重拓扑五步序与**既有资产手术/可拆换件验缝协议** | [references/topology-arithmetic-and-retopo.md](references/topology-arithmetic-and-retopo.md) | `4F = 2E内 + E边界` 证明与步进桥接代码、E-pole/N-pole 细分力学与四大拓扑毒瘤清零、重拓五步法、既有资产锁点序五戒与 `d_pair_max < threshold < d_unpair_min` 焊接验证 |
| 零依赖纯 Python 四边控制笼脚手架（纯标准库构笼 + 延迟导入 `bpy` 校验落盘） | [scripts/cage.py](scripts/cage.py) | 自动拦截重面、重复有向边、零长边、共享角退化与错位镜像；内置 `EyePatch` 4 环练习 CLI |

### 离线 4 环练习基准自检
```sh
blender -b --factory-startup --disable-autoexec --python-exit-code 1 \
  --python <ovm-poly-topology>/scripts/cage.py -- --out work/eye.blend
blender -b --factory-startup --disable-autoexec work/eye.blend --python-exit-code 1 \
  --python <ovm-review-tech>/scripts/check_quad_mesh.py -- --object EyePatch
```
预期结果：**128 点、224 边、96 个四边面、2 片（`face_islands=2`）、64 条边界边**（将 `<ovm-poly-topology>` / `<ovm-review-tech>` 替换为实际技能目录，如 `skills/...`、`.agents/skills/...` 或 `~/.agents/skills/...`）。

---

## 五、自动组合的配套技能

- **上游体积找形 & 同网无损推形** → `ovm-blockout-sculpt`（先用泥塑/SDF 锁 360° 剪影再缩裹交接；精拓后随时切 Sculpt `Grab`/`Elastic Deform` 调比例不破拓扑）
- **角色解剖环流与衣发接缝** → `ovm-head-face`（眼口六区、短/长吻、耳座）、`ovm-body-wardrobe`（肩口 `6×6=24`、骨盆 `64→40`、掌指肉垫与身衣 1:1 环对齐）
- **硬表面布尔、双曲肌甲与参数化 CAD** → `ovm-hardsurface`（平面布尔不强求全四边、双曲外壳走 `Guide_Body + Shell-Masked DataTransfer`）
- **骨骼权重与极值动态压测** → `ovm-rig-perform`（关节变形验证、单网格表情与矫正骨）
- **双轨验收** → `ovm-review-aesthetic`（灰泥斜光、纯黑剪影、多焦距对比） + `ovm-review-tech`（`check_quad_mesh.py` / `pose_audit.py`）
