# Blender 4.x / 5.x（含 5.3/5.4+）绑定与资产实测暗坑总表（29 条）与安全守则

> 本表是全仓经真实运行实测验证的 **29 条 Blender 4.x / 5.3.1+（兼顾 5.4/6.0 演进）破坏性 API 断代、静默数据损坏与商业资产陷阱** 单一真相源，并附前台共创与后台隔离进程的安全恢复守则。

**目录**
- [1. 实测 29 条高危暗坑与唯一正确解](#1-实测-29-条高危暗坑与唯一正确解)
- [2. 前台 GUI 共创 vs 后台无头安全操作守则](#2-前台-gui-共创-vs-后台无头安全操作守则)
- [3. 临时试姿与可逆编辑保护模式](#3-临时试姿与可逆编辑保护模式)

---

## 1. 实测 29 条高危暗坑与唯一正确解

### A. 绑定、形态键、驱动与动作分层（#1–#6, #18–#19, #29）

| # | 触发场景 / 旧写法 | Blender 5.3.1 真实故障或静默破坏 | 唯一正确解 / 对应脚本 |
| :-: | :--- | :--- | :--- |
| **1** | 含驱动的形态键网格执行 Apply Modifier（含 `Shape Key Helper` / `Apply Modifier with Shape Keys`） | 返回 `FINISHED` 且保留曲线数量，但**静默清空或重置全部驱动目标**；静止帧毫无察觉，极限弯姿帧偏差高达 54.59mm | 先完整快照全部驱动（表达式/变量/目标/关键帧/修改器）→ 安全应用 → 全量重建并在**非静止姿势帧**复演校验（使用 `scripts/safe_apply_modifiers.py`） |
| **2** | `PoseBone.hide = True` 时创建或采集 Pose Library | 即使 `Bone.hide=False` 且 `select=True`，Pose Library 仍**静默漏骨**（5 骨变 4 骨） | 采集前显式检查并暂开 `PoseBone.hide`，事后核对 `context.selected_pose_bones` 与生成曲线路径 |
| **3** | 盲目一键清理空顶点组（如 `EasyWeight` 清理） | 误删 `Foot` 等**零直接权重但承担子骨、约束或驱动源的结构父骨**，整条下肢链瞬间报废 | 盘点骨父子层级、约束目标与驱动变量后按白名单清理（使用 `scripts/weight_hygiene.py`） |
| **4** | `VRM Add-on` 自动映射 Humanoid 骨槽 | 无报错导出，但**静默错映 `head→Neck`、`hand→LowerArm`** | 显式指定每个 Humanoid 骨槽，并二次回读导出的二进制 JSON 验收 |
| **5** | 凭键名猜左右 / 用停更 `Cats` 生口型 | `Cats` 5.3+ 停更且下拉给假名 `Ch`（实为 `CH`）致静默空口型；部分插件查重不区分大小写但取值区分抛 `KeyError`；商业日系模型（如 Chefe 实测）口角/眨眼键 `右/左` 常与角色真实左右反标 | 弃用 Cats，改用 `scripts/avatar_prep.py gen-visemes` 校验源键并复合生成；改既有模型表情前必跑 **`scripts/expr_tools.py verify-lr`** 自动按 `+X/-X` 位移质心扫出 `suspected_lr_inversions` |
| **6** | Unity Humanoid 保留默认 `Eye` / `Jaw` 映射 | 与 ARKit/UE 面捕形态键抢控抽搐，或触发 VRChat `:O` 张嘴卡死 Bug | Unity Rig Configure 清空 `Jaw`（及动漫面捕的 `Left/Right Eye`），开启 `Legacy Blend Shape Normals` |
| **18** | 互指活塞 / Driver 读自身形变 `.dimensions` / 贴脸顶点约束 / 4.4–4.5 碰撞骨重载 | 触发 **Depsgraph Dependency Cycle**（活塞 1 帧滞后、车轮 8 处环、面控卡顿）；4.4–4.5 曾出现重开清空碰撞骨配置；另实测对无父级 Object 的 `TRANSFORMS` 驱动设 `LOCAL_SPACE` 恒返 `0.0` | 活塞用被动目标骨或 `Locked Track + Copy Location`（`scripts/rig_helpers.py`）；Driver 用常量或骨架自定义属性，Object 驱动用 `TRANSFORM_SPACE`（PoseBone 用 `LOCAL_SPACE`）；贴脸控件用 `Override Transform`；用 `ovm-review-tech/scripts/pose_audit.py` 扫依赖环；绑定后重开复验 |
| **19** | `hasattr(act, "fcurves")` 判版本或 `(data_path, index)` 去重 | 5.x `Action` 迁入分层槽，**`mmd_tools` 兼容垫片会伪造 `.fcurves` 属性且仅暴露第 1 个 channelbag**，静默漏掉其余槽动画 | 严禁用 `hasattr(act, "fcurves")`！只判 **`getattr(act, "layers", None)`** 遍历 `layers → strips → channelbags → fcurves`，按 **`fc.as_pointer()`** 去重（已内置于 `ovm-review-tech/scripts/pose_audit.py`） |
| **29** | `Shift+D` 复制 `.L` 骨链得 `.L.001` / VRChat 单骨物理链 | Blender Armature X-Mirror 与 `Symmetrize` **纯按末尾 `.L/.R` 名称匹配**，`.L.018` 后缀令对称静默失效；另 `VRCPhysBone` 在单骨叶子链上静默冻死不动 | 序号放左右之前（`Hair_02.L`）并拦截 `\.([LR])\.\d+$`；VRChat 动态链强制 `≥2` 根相连骨并汇入枢纽骨（使用 `scripts/rig_helpers.py add-hair-chains`） |

### B. 进程环境、网格/修改器/几何节点、材质与资产陷阱（#7–#17, #20–#28）

| # | 触发场景 / 旧写法 | Blender 5.3.1+ 真实故障或静默破坏 | 唯一正确解 |
| :-: | :--- | :--- | :--- |
| **7** | 无头 `blender -b` 不带 `--factory-startup` | `Hard Ops` / `GroupPro` / `PolyQuilt` 在 `import` 调 `gpu.shader.from_builtin` 崩 `SystemError`；ARP 弹窗后台 segfault；部分旧扩展在 5.3+ 退出回调还会因 `addon_utils.disable(..., refresh_handled=True)` 抛 `TypeError` 或后台线程挂死 | 后台无头批处理一律强制 **`blender --factory-startup --disable-autoexec -b`**；前台 GUI 会话**绝不调用** `read_factory_settings` |
| **8** | `bool_mod.solver = 'FAST'` 或共面切割体 | `'FAST'` 已删（5.3 枚举为 `'FLOAT','EXACT','MANIFOLD'`）；`'FLOAT'` 共面炸非流形边；齐平切割留薄壁切不穿 | 一律用 `'MANIFOLD'` 或 `'EXACT'`，开孔端强制向外突出 `1–5mm` |
| **9** | `mesh.use_auto_smooth = True` 或旧 4.x 资产路径 | 4.1+ 已删抛 `AttributeError`；5.x Essentials 路径改名为 `"nodes/geometry_nodes_essentials.blend/NodeTree/Smooth by Angle"` | 用 `bpy.ops.object.shade_auto_smooth(...)` 或 `shade_smooth_by_angle` / 5.x 节点组 |
| **10** | `gn_mod["Input_1"] = val` / `gn_mod.keys()` | 5.3 移除 `NodesModifier` IDProperties 字典入口，抛 `TypeError` | 改用 **`gn_mod.properties.inputs.<Name>.value = val`** |
| **11** | `edge.bevel_weight = 1.0` / `miter_outer = 'ARC'` | 抛 `AttributeError` / `TypeError`；默认 `MITER_SHARP` + `loop_slide=True` 拉斜布尔倒角 | 写浮点层 `bm.edges.layers.float["bevel_weight_edge"]`，配 `limit_method='WEIGHT', miter_outer='MITER_ARC', loop_slide=False, use_clamp_overlap=False` |
| **12** | `MeshToVolume.resolution_mode = 'VOXEL_SIZE'` | 5.x 枚举迁入 Menu 输入槽，抛 `AttributeError` | 改用 **`m2v.inputs["Resolution Mode"].default_value = "Size"`** |
| **13** | **5.3 静默核弹**：`CurveToMesh` 未连 `Scale` | 5.3 不再隐式乘 `BezierPoint.radius`，收尖曲线/雕花静默胖成 20 倍圆柱且包围盒掩盖 Bug | 显式连 **`GeometryNodeInputRadius.outputs["Radius"] → CurveToMesh.inputs["Scale"]`** |
| **14** | `SDFGridBoolean` 与 `GridToMesh` 默认值 | `UNION`/`INTERSECT` 时 `Grid 1` 自动禁用；`GridToMesh` 默认 `Threshold=0.1` 严重削薄几何 | `UNION`/`INTERSECT` 两网同连 multi-input **`inputs["Grid"]`**；`GridToMesh` 必设 **`Threshold = 0.0`** |
| **15** | `Curve(use_fill_caps=True)` 直接导出 / 滥用 `EDGE_SPLIT` | 端盖与管身未焊接留非流形边界边；`EDGE_SPLIT` 撕裂数百条边 | 挂 **`WELD(1e-4)` + `NODES Smooth by Angle`**（水密且保尖脊） |
| **16** | `bpy.ops.import_mesh.stl` & 旧 `Bone Groups` & `bgl` | `import_mesh.stl` 已移除；4.0+ `Bone Groups` 改为 `Bone Collections`（旧 3.x 物理骨插件崩溃）；`bgl` 已删 | STL 改 **`bpy.ops.wm.stl_import`**；隔离 3.x/4.x+ 骨插件；打版避开含 `bgl` 旧分支 |
| **17** | 曲面布尔直接加 `Weighted Normal` | 曲面切孔峰值法线误差反从 `32.97°` 恶化至 `39.65°` | `Weighted Normal` 仅限平直面；曲面切孔用完好参考体 Shell-Masked `DataTransfer(CUSTOM_NORMAL)` 压至 `0.65°` |
| **20** | `MeshEdge.link_faces` 或 `bpy_prop_collection` 步长切片 `vertices[::n]` | 5.2+ `MeshEdge` 已无 `link_faces`；集合步长切片直接报错 | 松边统计一律走 **`bmesh`**；集合采样改索引循环或 `foreach_get` 转 NumPy |
| **21** | `scene.cycles.use_persistent_data` / `mat.cycles.displacement_method` | 5.x 属性迁移至父级，访问旧路径报 `AttributeError` | 改用 **`scene.render.use_persistent_data`** 与 **`mat.displacement_method`** |
| **22** | 5.0+ 合成器旧 `scene.node_tree` / `Composite` & EEVEE 阴影池 | 5.0+ 合成器改 **`scene.compositing_node_group` + `NodeGroupOutput`**，Glare 模式迁入 MENU 插座；`eevee.shadow_pool_size` 上限 `'2048'` | 使用 `compositing_node_group` 并动态自省节点插座；大场景关闭辅助灯阴影投射 |
| **23** | 4.2+/5.x EEVEE `Render Method: Blended` 节点不含透明 | EEVEE Next 将纯不透明节点树优化回 Z-Buffer，单网格眼部材质槽绘制序彻底失效 | 输出前插 **`Mix Shader(Transparent BSDF, Shader, Fac=Value(1.000))`** 强制走 Blended 排序且 100% 不发虚 |
| **24** | 5.3 Multires 法线烘焙 / Cycles AO / GLB 导出 | Multires 未置零视口级出空图；Cycles AO 留杂物或 `distance` 过大出全黑；GLB 漏材质 | Multires 设 `levels=0, render_levels=total`；Cycles AO 单留目标件且 `distance ≈ 0.08`；GLB 显式 `export_materials="EXPORT"` |
| **25** | Blender 相对路径 `//textures\x` 喂 `PureWindowsPath` & 中文 UI 查 `"Principled BSDF"` | `PureWindowsPath` 将 `//` 误判为 Windows UNC 路径致 `.stem` 为空；中文界面按显示名查节点抛 `KeyError` | 相对路径一律用 **`bpy.path.basename` / `abspath`**；找节点一律按 **`n.bl_idname == 'ShaderNodeBsdfPrincipled'`** |
| **26** | 盲猜 Principled BSDF v2 或 5.4+ OpenPBR 节点端口名 | 写错 `Anisotropic IOR Level`（实为 `Anisotropic`）、`Specular`（实为 `Specular IOR Level`）、`Clearcoat`（实为 `Coat Weight`）直接报 `KeyError`；5.4+ 新着色节点（如 OpenPBR）端口亦不同 | 精准使用 v2 槽名（`Anisotropic` / `Specular IOR Level` / `Coat Weight` / `Sheen Weight` / `Subsurface Weight` / `Transmission Weight`），拿不准一律先跑 `scene_probe.py --describe-node <bl_idname>` 实测 |
| **27** | 5.3+ 写 `mat.use_nodes = True/False` / `world.use_nodes` | 5.3+ 触发 `DeprecationWarning`（预计 Blender 6.0 移除）；`scene.compositing_node_group` 亦处过渡期 | 5.x 判节点树直接查 **`mat.node_tree is not None`**（仅 `< 5.0` 才写 `use_nodes`）；版本过渡属性用 `hasattr` 或 `scene_probe.py --bpy` 自省 |
| **28** | 商业资产“视口隐藏、渲染可见” & 默认 `CYCLES CPU` | 大量 BOOTH/VRChat 工程将服装/发/尾设为 `hide_viewport=True, hide_render=False`，前台看不见全装且按视口取景会切掉部件；另常默认存为 `CYCLES CPU` 浪费本机 GPU | 开工先跑 `scene_probe.py` 查 `visibility_mismatch` 与 `CPU_WITH_GPU_AVAILABLE!`；后台出图用 `view_studio.py --visibility auto/render`；确认有启用 GPU 时顺手切回 `scene.cycles.device = 'GPU'` |

---

## 2. 前台 GUI 共创 vs 后台无头安全操作守则

1. **前台优先、实测端口、后台兜底**：日常微调优先直接操作用户已打开的前台 Blender 实例（调用官方/社区 MCP 前**先实测响应端口与 `bpy.data.filepath`**，绝不盲信 `9876=官方 / 9877=社区` 预设对应，因为本机常出现端口反接）；仅对外部不受信任资产剖析、破坏性修改器/合模实验或重型批量检查起独立无头进程 `blender --factory-startup --disable-autoexec -b`。
2. **禁止污染用户工程**：在前台 GUI 会话中**绝不调用** `bpy.ops.wm.read_factory_settings()` 或 `read_homefile()`；勿对已绑定工程习惯性执行 `Apply Transform`、改父级或暴力应用修改器。
3. **动态探测与禁私有 API**：调用任何第三方插件前先读 `bpy.context.preferences.addons` 确认已启用，只调公开稳定 Operator 并自省 `bl_rna.properties`，**绝不硬编码插件私有内部模块或伪造模态鼠标事件**；若插件算子报错，先检查场景是否遗留半成品修改器/集合/键并清理，切勿盲目循环重试。
4. **区域上下文覆盖**：UV 算子须在 `IMAGE_EDITOR`（`ui_type='UV'`）下用 `bpy.context.temp_override(...)`，视口算子须定位真实 `VIEW_3D` + `WINDOW`，永不假设 MCP 回调自带活动视口。

---

## 3. 临时试姿与可逆编辑保护模式

- **临时试姿必须 `try / finally` 还原**：
  1. 若需要切帧或施加临时骨旋转，先确认已停止动画播放与 Auto-Keying（防污染生产 Action），记录原帧/子帧、将触及骨骼的 `rotation_mode` 与变换通道、约束 `influence`、形态键值与静音状态。
  2. 在 `try` 中设基准帧、施加临时变换、`view_layer.update()` 后通过 `depsgraph = bpy.context.evaluated_depsgraph_get()` 读取求值网格 `ev = obj.evaluated_get(dg)`（务必检查 `ev.is_evaluated`，隐藏物体会给出未变形静息假通过！）。
  3. 在 `finally` 中按顺序还原驱动/约束/原帧/未打键通道，**注意单靠切帧不会还原未打键的姿势骨变换**。
- **独立测试库纪律**：若需要保存一套长期极限测试姿势集，新建独立命名 Action 存放定格测试帧，恢复生产 Action 与 Action Slot，绝不把测试帧塞进用户原动画。
- **脚本落盘避污染**：无头脚本汇报 JSON 时统一传 `--out work/<report>.json`（独占写入不覆盖），避免 Blender 启动横幅或第三方插件 stdout 日志污染 JSON 解析。
