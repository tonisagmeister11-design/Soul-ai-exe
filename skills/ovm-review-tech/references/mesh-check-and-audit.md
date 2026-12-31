# 网格自动体检、回读边界、异常信号定位与修后回归（「术 · 从异常回到要改的边」）

> **诚实三态立场**：客观体检脚本统一输出 **`pass / fail / degraded`** 三态。退出码 0（未传 `--require-pass`）只表示脚本跑完测量，绝不等于验收通过；任何跳过、隐藏未求值或超三角预算必须诚实标为 `degraded`。**技术检查、参考图视觉还原（`ovm-review-aesthetic`）与用户认可必须分开报告。**

**目录**：[一、三级节奏（Tier 0 / 1 / 2）与解耦脚本路由](#一三级节奏tier-0--1--2与解耦脚本路由) · [二、先定预期与本地回读边界](#二先定预期与本地回读边界) · [三、`check_quad_mesh.py` 逐信号定位、开放壳手查与非累加警告](#三check_quad_meshpy-逐信号定位开放壳手查与非累加警告) · [四、底笼与求值点数不同时的配合](#四底笼与求值点数不同时的配合) · [五、修后回看、防邻区漂移与四项回归姿势](#五修后回看防邻区漂移与四项回归姿势) · [六、离线缺陷注入自标定（`test_quad_mesh.py`）](#六离线缺陷注入自标定test_quad_meshpy)

---

## 一、三级节奏（Tier 0 / 1 / 2）与解耦脚本路由

### 1. 按轻重分档执行（不拿里程碑重锤打断微调心流）

| 档位 | 适用时机 | 做什么 | 不做什么 |
| :--- | :--- | :--- | :--- |
| **Tier 0 · 实时微调** | 拉轮廓、试比例/耳位/倒角/表情强弱 | 前台直改（末尾 `ed.undo_push` 或 `PREVIEW_*` 滑块）→ 必要时 1 张当前视角快拍 → 让用户看窗口反馈 | 不分叉 `.blend` 副本；不跑质检脚本；不出 4 视图长报告 |
| **Tier 1 · 局部快检** | 完成拓扑拼接、一轮权重、新表情组或曲面切孔 | 前台几秒内存自检（非流形/翻面/权重孤岛/高光验光/单帧弯姿），2–3 行回报 | 不启重型后台批检；无异常不铺陈 |
| **Tier 2 · 里程碑闸门** | 锁大形（C1→C2）、净体/服饰定型、绑骨收尾、交付导出前 | 切回物体模式（`OBJECT`）并原位保存当前主 `.blend` → 多焦距视觉对照 → 只读跑对应专项脚本 `--out work/*.json` → 导出回读 | 绝不把 `degraded` / 跳过当 `pass`；Blockout 期豁免四边面红线；无需另造平行 `.blend` 副本；分开写客观指标、视觉对照与未测项 |

### 2. 解耦体检脚本总路由（全部位于 `ovm-review-tech/scripts/`）

| 校验对象 / 交付需求 | 对应专项脚本 | 核心检测边界（完整 CLI 与阈值见 `domain-audits-routing.md`） |
| :--- | :--- | :--- |
| **有机可形变网格 / 四边控制笼** | `ovm-review-tech/scripts/check_quad_mesh.py` | 原始底笼 `cage` + 求值网 `evaluated` 拓扑、逐闭合壳法线（含 3 轴嵌套空腔豁免）、同岛/跨岛 BVH 自交分栏、Blender 5.2+ 松边、三态结论 |
| **俯视后脑头壳与发束轮廓** | `ovm-review-tech/scripts/rear_profile.py` | 世界 XY 平面 `+Y` 极值包络对比（净头 vs 发束集合/对象） |
| **烘焙/导出贴图与切线法线图** | `ovm-review-tech/scripts/check_maps.py` | 零依赖 PNG 8-bit 校验、法线单位长度界 `\|‖n‖−1\| ≤ √3/255+1e-6` 与 `B<127` 负 Z、通道防篡改对比、Nyquist 采样 `≥4 px/周期` |
| **骨骼绑定、权重、动作与机械无环** | `ovm-review-tech/scripts/pose_audit.py` | 权重上限/归一/孤岛/镜像泄露、多帧边长应变、脚底滑步、单骨刚体漂移、Depsgraph 依赖环与动态互穿 |
| **硬表面多件装配、间隙与布尔法线** | `ovm-review-tech/scripts/check_hardsurface.py` | 规则表成对间隙 vs 允许隐藏互插、布尔退化守卫、曲面法线传递与硬边连续性 |
| **3D 打印水密实体与工艺公差** | `ovm-review-tech/scripts/check_print_mesh.py` | 绝对水密单岛、对壁法线壁厚采样、逆转置法线悬垂、贴床面聚簇与毫米打印尺寸包络 |
| **3D→2D 物理电子打版纸样** | `ovm-review-tech/scripts/check_pattern_mesh.py` | 毫米真实尺度、UV 面积/角度拉伸热力、花纹闭合实边、2D SAT 重叠与尖角/省道预警 |

---

## 二、先定预期与本地回读边界

### 1. 先定预期（动手跑脚本前）

逐对象写明**用途、应连成几片、哪里允许开边、依靠哪项修改器闭合**。半脸、衣片、睫毛片、口腔内壁和可拆耳根可以有不同约定——例如半脸中线在控制笼上有一列开边，镜像焊接后这列应消失。**只看开边总数会把领口和意外裂缝混为一谈。**

### 2. 本地无头回读命令与完整盲区告警

先确保当前前台工作文件里的网格已**切回物体模式（`OBJECT`）再原位保存**（编辑模式保存会触发脚本报错以防读到未刷新底笼；脚本只读取场景，绝不修改或覆写工程）；把 `<ovm-review-tech>` 替换为本技能目录（例如仓库内、`.agents/skills/ovm-review-tech` 或 `~/.agents/skills/ovm-review-tech`），把 `model.blend` 换成当前主工程路径（Blender 不在 PATH 时使用可执行文件全路径）：

```sh
blender -b --factory-startup --disable-autoexec model.blend \
  --python-exit-code 1 --python <ovm-review-tech>/scripts/check_quad_mesh.py \
  -- --out work/quad_mesh.json

# 仅测指定物体（可重复）；全封闭预期加 --strict-closed；严格全四边加 --strict-quads；
# 门禁非 pass 直接返回退出码 3 加 --require-pass；跳重型 BVH 加 --skip-bvh（将诚实标为 degraded）
blender -b --factory-startup --disable-autoexec model.blend \
  --python-exit-code 1 --python <ovm-review-tech>/scripts/check_quad_mesh.py \
  -- --object "Head" --out work/head_quad.json
```

**回读数据结构与必须另查的盲区**：
- **命令行约定**：`--object` 按物体全名精确筛选（可重复）；传 `--out` 时 stdout 打印按问题优先排序的精炼摘要（最多 12 行），省略 `--out` 则全量打印每个对象（凡非 `pass`、含 `warnings` 或 `cage` 计数异于 `evaluated` 时均同步打印 `cage:` 行防 `Solidify` 掩盖开边）；输出文件默认须用新名字防覆盖（覆盖需显式 `--force`）；未传 `--require-pass` 时，退出码 `0` 只说明完成测量。
- **采样范围与隐藏对象**：`scripts/check_quad_mesh.py` 只查所存**当前场景、当前视图层内的 Mesh**。每个物体分别列出原始数据 `cage` 和当前帧形态、姿势、视口修改器作用后的 `evaluated`。隐藏的网格仍查底模，跳过求值时写入 `skipped` 并标记 `degraded`。
- **必须额外手动/单独复核的 4 类盲区**：
  1. **渲染级细分（Render Subsurf Levels）**与视口级不同的差异；
  2. **被排除的集合（Excluded Collections）**；
  3. **未实现的实例（Uninstanced / Geometry Instances）**；
  4. **其他场景（Other Scenes）**。
- **禁用脚本驱动时的姿势失真告警**：`--disable-autoexec` 会禁用自定义 Python 驱动。**若目标姿势依赖自定义驱动且因禁用脚本而失效，必须明确说明该姿势未能复现**，不可把失效姿势的体检结果当成目标动作已通过。
- **字段语义**：记录 `V/E/F`、三角面／四边面／多边面数（`tri/quad/ngon`）以及按共享边相连的面片数 `face_islands`（孤立点和导线不连接面片）。JSON 的 `counts` 省略零项，`sample_indices` 每项最多列 6 个零起始样例，按字段后缀区分点、边、面。
- **求值索引不可反查底笼**：**求值后的索引只在当次求值中有意义**；批注射线命中的三角面号也不能直接索引基础多边形。必须在同一状态下结合解剖标志、空间位置与邻接关系回查控制笼；重排拓扑后重新测量。

---

## 三、`check_quad_mesh.py` 逐信号定位、开放壳手查与非累加警告

| 信号 | 复核与修复 |
| --- | --- |
| `boundary_edges`，`face_islands` 多于预期 | 沿单面边追一圈，和预期口沿、镜像面或接口对照。相邻排只在坐标上相等时，按配对点共用索引。**避免全局按距离合并贴近的唇缘、眼睑和衣层。** |
| `wire_edges`、`isolated_vertices` | 分辨零邻面的辅助线、定位点和取消挤出留下的碎片。将有意保留的引导结构与皮肤分开。 |
| `multi_face_edges`、`nonmanifold_surface_vertices`、`reused_vertex_set_faces` | 一条边接三面以上时查内部封盖。两片表面只共用一个点时沿点周检查面扇。相同点集重复用作面时核对是否双铺。拆开错误连接再桥接。 |
| `inconsistent_winding_edges` | 两个邻面沿共享边同向。先纠正接错的点序，再调整绕序。 |
| `inverted_shells` *(闭合壳逐壳法线)* | 单个闭合连通壳有向体积为负且未通过 3 轴射线奇偶嵌套空腔豁免（合法中空内腔归为 `nested_cavity` 不误报）；排查镜像未翻面或整壳法线反向。**三渲二反法线描边壳**：若对象挂有视口启用的反法线 `SOLIDIFY`（`use_flip_normals=True`）且底笼 `cage.inverted_shells=0`，脚本会自动将 `evaluated.inverted_shells` 降为 `warnings` 而非误报 `fail`（验纯底模仍应临时关描边）；独立反法线描边物体则按 `--object` 排除或单列说明。 |
| `same_island_self_intersections` vs `cross_island_intersections` | **同岛自交**是同一连续表面自身折穿（真破损，重点修）；**跨岛相交**常见于铆钉/扣件/发束/眼睫独立件压入（可配 `--min-island-verts` 区分细小插片与大件穿模）。 |
| `short_edges`、`tiny_faces` | 查重合挤出、压扁的过渡排和镜像阈值。长度和面积阈值分别为 `ε` 与 `ε²`，默认 `ε` 为各自物体局部包围盒对角线乘 `10⁻⁷`。可追加 `--epsilon 0.000001` 指定局部单位固定阈值。 |
| `nonconvex_or_flat_quads` | 有角点对平均法线的有向投影面积非正。查看两种对角线、桥接起点和相邻排相位，先调整深度和间距，再决定是否改线。个别凹角也可能有意保留。 |
| `negative_scale` | 对象世界变换行列式为负，易导致外部引擎/渲染法线翻转；应用缩放后立即重算并核验面绕向。 |
| `degraded` 结论 | 含隐藏对象未求值、BVH 超 `--max-bvh-tris`（默认 `150000`）预算、壳体射线歧义或手动 `--skip-bvh`；按 `degraded_reasons` 补测后方可宣称通过。 |

> **必读警示 1 · 开放壳必须手动开 `Face Orientation` 检查**：`check_quad_mesh.py` 只能对**闭合连通壳**自动判定整壳反向（`inverted_shells`）。**开放壳整壳反向可能没有任何局部 `inconsistent_winding_edges` 异常！** 因此对开放外皮、口腔内壁、衣片内外和单面发片，**务必手动开启视口 Face Orientation 检查正反朝向**。
>
> **必读警示 2 · 信号不可累加 & `Solidify` 会掩盖漏接**：同一处问题可能同时触发多项信号，**把各项计数相加不能代表真实错误数量**。例如一张平面有 4 条开边，加实体化（`Solidify`）修改器后求值可得 6 个四边面、一个闭合体：原始开边若是设计边界则属预期；但**若该平面本应与周边皮肤连续，Solidify 只会掩盖漏接的裂缝**，必须在 `cage` 层逐条对照边界！

---

## 四、底笼与求值点数不同时的配合

保留一份完整修改器栈的检查。例如一次实测中，底笼为 **6,347 个四边面**，一级细分后变为 **25,388 个四边面**，两者均为单一连通面片：

1. 姿势与权重逐边对应审计（`ovm-review-tech/scripts/pose_audit.py`）遇到细分或描边造成的拓扑连接变化会停止；
2. 此时**临时关闭改变连接关系的视口细分和描边修改器**（在内存脚本中用 `try/finally` 恢复，或在后台无头读取时仅临时切换且不保存），保留骨架与形态键，确认连接一一对应后再测权重和形变；
3. 测完后**恢复完整修改器栈，另查最终细分的折痕和跨层接触**——底笼的测试结果不能代替最终细分层的检查。

---

## 五、修后回看、防邻区漂移与四项回归姿势

1. **防邻区与跨部位漂移**：锁定前后版本的镜头、姿态、表情和显示层。先比正、斜、侧、后方白模和底笼，再逐层开毛、眼镜、衣服。**接缝两侧各多看几排，防止把折痕推到旁边**；例如**局部修耳根时，还要连带复查眼角、后脑和颈部是否发生漂移**。
2. **四项具体回归动作（含半程、端点、返回中立）**：
   - 眼口试 **半闭眼**、**微笑带张口**；
   - 耳根试 **单侧转动**；
   - 肩颈试 **低头并抬臂**；
   - **关闭遮罩（Mask）看真实皮肤和接触区**，底笼与细分各看一次。纯静态模型可用可归零临时形态键（`PREVIEW_*`）或内存对象副本推点试变形（不另存平行 `.blend`），并如实说明尚未验证正式动作（完整反局部补丁五件套正交回归矩阵见 [systemic-rig-and-wireframe-audit.md](systemic-rig-and-wireframe-audit.md)）。
3. **如实交代未测边界与四项结案汇报**：
   - 分开记录测过的对象、姿势、层级、预期开口、异常、修复前后和未测项。
   - **`check_quad_mesh.py` 不检测跨物体穿插、参考图相似度或连续运动质量**；要声称某对表面无相交，必须另对指定状态的真实几何做相交测试，肉眼抽检只报告所见。
   - 里程碑交付用四项极简结构收口：**`verdict`**（脚本三态与视觉/用户结论分开）、**`evidence`**（对象、焦距、细分级、姿势与 JSON 报告路径）、**`failures / fixes`**、**`untested`**。派独立复核代理时坚持换通路复核（例如构建看 `Object.dimensions`，复核用 `matrix_world @ v.co` 独立实测）。

---

## 六、离线缺陷注入自标定（`test_quad_mesh.py`）

维护或验证网格体检脚本本身时，无需任何角色文件，在出厂无头 Blender 中运行合成自标定套件（验证健康基线与反法线描边壳 0 假阳性 + 逐类注入缺陷必触发真 `fail`，拒认 `degraded`/`error` 冒充捕获；全部 11 项标定详情及贴图/绑定/硬表面/打印/打版/后脑脚本路由见 [domain-audits-routing.md](domain-audits-routing.md)）：

```sh
blender -b --factory-startup --disable-autoexec --python-exit-code 1 \
  --python <ovm-review-tech>/scripts/test_quad_mesh.py
```

## 在窗口中检查未保存的网格

确认目标窗口后，在 Blender Python 控制台或现有 MCP 连接里运行以下片段。把技能目录和网格全名换成实际值。目标网格应已退出编辑模式。若用户还在编辑，保留现场，等网格同步后再测。

```python
import bpy, runpy
check = runpy.run_path("<ovm-review-tech>/scripts/check_quad_mesh.py")
inspect_object = check["inspect_object"]
describe = check["describe"]
ctx = bpy.context
obj = ctx.view_layer.objects["Body"]
if obj.type != "MESH" or obj.data.is_editmode:
    raise RuntimeError("Choose a mesh outside Edit Mode")
row = inspect_object(obj, ctx.evaluated_depsgraph_get(), None)
print(ctx.scene.name, ctx.view_layer.name, ctx.scene.frame_current_final, obj.name)
print("cage", describe(row["cage"]))
print("evaluated", describe(row["evaluated"]) if row["evaluated"] else row["skipped"])
```

此调用不切帧、不保存。隐藏物体可能只返回底笼数据，跳过求值时保留原因。有未打键的姿势时避免切帧。记录场景、帧、细分级别与对象名。只拿同一状态的截图和报告配对。后台读取的是磁盘快照，除非核对过版本，否则不能据此签收窗口中刚改的网格。
