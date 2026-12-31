# Blender 绑定操作、数据保护与姿势检查脚本（`pose_audit.py`）

**目录**
- [1. 确认当前场景](#确认当前场景)
- [2. 临时试姿与可撤销改动](#临时试姿与可撤销改动)
- [3. 选择工具（含 Rigify 成品保护红线）](#选择工具)
- [4. 保护数据与对称（含改拓扑全量迁移）](#保护数据与对称)
- [5. 姿势检查脚本 `pose_audit.py`（完整 18 参数与盲区说明）](#姿势检查脚本)

---

## 确认当前场景

- 处理已打开的场景时，可使用 Blender 原生界面、Python 控制台或已配置的 MCP 连接（双 MCP 配置见 `ovm-core` 的 `environment-and-mcp.md`，官方 `blender-official` 9876 / 社区 `blender-community` 9877；调用前先实测响应端口与 `bpy.data.filepath`，防端口反接）。先核对文件、场景、视图层、关键对象和当前帧，确认操作的是目标实例。使用插件时先查询它提供的工具和参数，用只读操作确认上下文。避免多个连接同时写入。大数组和截图留在本地，按需返回摘要。
- **开工前 16 项场景/绑定状态核查**：核对①对象矩阵、②单位与实际尺度、③变换方向、④骨骼局部轴和 roll、⑤绑定修改器栈、⑥可见与渲染开关（注意商业资产常见的“视口隐藏但渲染可见”）、⑦顶点组和锁、⑧驱动变量空间、⑨约束、⑩NLA、⑪动作（Action）与动作槽（Action Slot）、⑫形态键相对关系、⑬数据块共享、⑭库链接、⑮源网格、⑯依赖图求值后的网格。不要对已绑定工程习惯性应用变换、改父级或应用修改器。
- 区分生成脚本、导出文件和内存中的未保存修改，明确要编辑的版本。编辑已打开的场景时，先确认内存中未保存状态和磁盘版本的差异。分析外部参考用隔离的 Blender 后台进程，加 `--factory-startup --disable-autoexec` 禁用自动执行，不运行随包脚本。自定义驱动不可用时说明求值差异。分别说明检测的是磁盘文件还是内存中的场景。

## 临时试姿与可撤销改动

1. **操作前状态快照**：记录播放状态、当前模式、自动关键帧（Auto-Keying）、选择与活动物体、帧与子帧、活动动作与槽、NLA、骨旋转模式和各变换通道、约束影响、相关自定义属性、形态键值与静音、活动键、隐藏状态、视口相机与叠加。只捕获将触及的部分。先处理播放或自动写键风险，避免污染动画。
2. **受保护的试姿与取景**：临时试姿用 `try/finally` 包住，先设置基准帧再施加临时变换，更新视图层后取依赖图（`depsgraph = bpy.context.evaluated_depsgraph_get()`）。骨骼使用求值姿势骨与静止骨的相对变换，比较前统一到网格或世界空间。截图定位真实 `VIEW_3D` 区域，记录旋转、中心、距离、正交方式、灯光、叠加和裁剪，刷新后捕获。没有视口时可在隔离场景用固定相机渲染。
3. **严格复原与跨工具状态签名**：恢复时先恢复驱动、动作及槽、约束与原帧，再还原未打键通道和用户视口。回读值，抽查求值点。**换帧不足以复原所有未打键姿势骨。** 跨工具调用暂存原值和临时状态签名，中断后先比对当前状态与签名，确认一致再撤销临时改动。不要覆盖用户中途的新编辑。
4. **内存试装与安全回滚**：实际编辑用当前环境可靠的撤销节点并保留可回滚数据。多步写入在内存先试装，通过再写原对象。失败时回滚已改部分、复读，不要盲目重复执行。改过曲线时还原范围包括关键点、手柄、插值与动作槽。超时先确认操作是否已生效。
5. **独立测试库纪律**：需要交付测试库且授权允许新增动作时，可用独立有名 Action、姿势标记（Pose Markers）、定格插值（Constant），对照预期网格逐标记回放。事后恢复生产动作和槽。不要把检查帧塞进用户原动画。

## 选择工具

| 需求 | 可用方式及约束 |
|---|---|
| 观察和走线 | X-Ray、In Front、Wireframe、Face Orientation、MatCap、正交视图、剖面、局部隐藏。Loop Cut、Edge Slide、Bridge、Grid Fill、局部顶点放松。切环前看环线走到哪里，遇极点转到局部补片。平滑着色不改变几何 |
| 权重和镜像 | Weight Paint 的 Auto Normalize、锁组、Multi-Paint、Smooth、Clean、Limit Total、Normalize All、Mirror Vertex Group (Topology)。先核对作用组和锁，避免清理蒙版和零权重结构父骨（推荐用 `scripts/weight_hygiene.py`）。按目标引擎限制裁剪后再归一和复测（参考 Blender 顶点组面板设置） |
| 蒙皮与修正 | 对照 Armature 修改器的 Preserve Volume 开关。局部 Corrective Smooth 修改器可放在骨架后看扭曲，限制顶点组，重拓扑后复核绑定参考。用相对形态键（Relative Shape Keys）和驱动处理特定姿势；应用含形态键/驱动的修改器一律用 `scripts/safe_apply_modifiers.py` |
| 建控制链 | FK 查局部轴，IK 加 Pole Target 查末端约束，B-Bones 或分段扭转骨试验长轴扭动。**Rigify 现有工程保护红线**：已有 Rigify 工程先找元骨架（Metarig）和自定义生成设置，区分控制、机制和形变骨；**重新生成有覆盖自定义修改的风险，绝不能为试姿直接重生成品！** |
| 批处理和重拓扑 | `bmesh` 离线试装，`foreach_get/foreach_set` 读写大数组，`mathutils.kdtree` 查镜像候选，`BVHTree` 筛空间重叠。用求值依赖图回读。操作符需要合适的模式、区域与选择状态。可用项目已有扩展辅助，先查安装状态、版本与可逆性，保留原生替代路径 |

**导出与回导复核**：按目标版本核对工具行为（Blender 4.x/5.x 破坏性 API 变化见 [blender5-rig-gotchas.md](blender5-rig-gotchas.md)）。导出前另测骨名、父链、局部轴、权重上限、辅助骨、形态键、三角化、法线及 UV。目标环境对驱动、约束、保体积和程序化变形的支持需单独确认。必要时在授权范围内转换或烘焙后**重导入**，抽同一批动作与接触锚点对比。

## 保护数据与对称

- **可靠镜像配对**：以对象局部平面或明确的镜像对象为准。先查原点、负缩放、中线偏移、左右命名与真实解剖侧。镜像候选需**互为唯一近邻**，再比较邻接与连通片。重合壳、眼睑、翼层和 UV 拆点易错配，用拓扑或标记配对。保留主动不对称。只改一侧时先确认哪侧可信，再决定 X Mirror、Topology Mirror、Symmetrize 或显式映射。避免双写中线。
- **跨层对称验证**：比较几何坐标，交换左右组后比权值，交换左右形态键后反射**相对位移向量**。骨架检查静止头尾、局部基、父链、约束目标和驱动极性。**反射矩阵不能原样作为旋转。** 按各自静止基转换，再比较左右等效试姿的求值点。检查另一侧独立动作，防止对侧跟动。
- **改拓扑全量数据迁移**：改拓扑前记下多用户数据、顶点与面角属性、旧新点和父面对应。新点可沿边或按三角形重心插值，跨部件时限定来源壳。按名称迁移各键及其相对基、分组、遮罩与驱动，保留 Basis 与每个相对位移，避免把当前混合状态烘入基础形。骨权重、非蒙皮组、颜色、锐边、接缝、材质和自定义法线分别处理。UV 逐面角传递，比较**岛内手性**，整岛镜像和局部折回分开查。
- **写入前门禁与写后复核**：写入前验证点序、键列表、源快照与当前数据仍一致。改连通后重新取索引、邻接和镜像映射，旧 BMesh 元素和姿势缓存失效。检查孤边、缝隙、预期开放边、非流形、零面积、绕序、UV、驱动、锁组、**未编辑区位移**和所有键的逐点误差。**不能只凭顶点数相同复用旧权重。**

## 姿势检查脚本

只读多帧动态形变体检脚本 `pose_audit.py` 已统一收归至技术验收技能 **`ovm-review-tech`**（路径为 `ovm-review-tech/scripts/pose_audit.py`）。脚本依赖 Blender 的 Python 环境和 NumPy，可脱离 MCP 单独运行。只读网格和骨组，无自动修复或保存。当前帧模式不切帧。脚本采用 Blender 5.x 原生 `action.layers → strips → channelbags → fcurves` + `fc.as_pointer()` 去重遍历（绝不信任 `hasattr(act, "fcurves")`，免疫 `mmd_tools` 伪造垫片），并输出诚实的四态结论 `verdict`（`fail` / `degraded` / `pass` / `diagnostic`）。

### 前台 Python / MCP 直接调用

在 Blender Python 或已连接的执行工具中，把 `<ovm-review-tech>` 替换为 `ovm-review-tech` 技能所在目录（仓库内为 `skills/ovm-review-tech`，经 `npx skills` 安装后为 `.agents/skills/ovm-review-tech` 或 `~/.agents/skills/ovm-review-tech`），把示例对象名和组名换成场景中的名称：

```python
import runpy
audit = runpy.run_path("<ovm-review-tech>/scripts/pose_audit.py")["audit"]
result = audit("MeshName", mirror="X", pairs=[("Arm.L", "Arm.R")])
```

### 出厂立方体独立自检

要单独验证脚本可用，可运行以下命令。它只读取 Blender 出厂场景中的默认立方体：

```sh
blender --background --factory-startup --disable-autoexec --python-exit-code 1 \
  --python <ovm-review-tech>/scripts/pose_audit.py -- --object Cube --mirror X --out work/pose_cube.json
```

### 多帧动态、滑步、刚性与依赖环完整调用

需按当前动作采多帧时，传入待检查的场景文件。**统一推荐传 `--out work/<report>.json` 落盘再读**（独占新建不覆盖，避免 Blender 启动横幅或插件日志污染 stdout JSON；省略 `--out` 时默认打到 stdout）。检查前确认目标物体（及 `--relative-to` 参考对象）在当前视图层处于可见状态，否则脚本会直接报错以防对未变形静息网格产生假通过。帧列表第一项是比较基线，明确选中立帧，脚本不会自动激活 Action。示例中的文件、对象名、顶点组和帧号均需按实际情况替换。`--contacts` 会多花时间。禁用自动执行可能影响依赖自定义脚本的驱动。

```sh
# 1) 有机角色多帧应变、对称、自交候选、脚掌滑步区间与父相对关节角体检
blender --background --factory-startup --disable-autoexec "scene.blend" \
  --python-exit-code 1 --python <ovm-review-tech>/scripts/pose_audit.py -- \
  --object "MeshName" --frames 1 12 24 36 --region "Arm.L" "Arm.R" \
  --mirror X --pair "Arm.L" "Arm.R" --contacts \
  --contact-bones "Foot.L" "Foot.R" --joint-bones "LowerArm.L" "LowerLeg.L" \
  --ground-z 0.0 --ground-tol 0.02 --check-cycles --action-summary \
  --out work/pose_audit.json

# 2) 硬表面/机甲 100% 单骨刚性、动态边长漂移与 Depsgraph 依赖环体检（须至少 2 帧）
blender --background --factory-startup --disable-autoexec "mecha.blend" \
  --python-exit-code 1 --python <ovm-review-tech>/scripts/pose_audit.py -- \
  --object "ArmorMesh" --frames 1 20 40 --check-rigid --check-cycles \
  --out work/mecha_audit.json
```

### 全部 18 个 CLI 参数一览

| 参数 | 类型 / 默认值 | 说明与行为边界 |
|---|---|---|
| `--object` | 必填字符串 | 待检网格对象名（须在当前视图层可见且处于 Object Mode） |
| `--frames` | `int...`（省略=仅当前帧） | 采样整数帧序列，**第一帧为应变与漂移基线**；要求 Object Mode 且停止播放 |
| `--region` | `str...`（默认全网格） | 指定顶点组列表，取任一组有正权重的顶点并统计触及的边、四边面与面 |
| `--mirror` | `X` / `Y` / `Z` | 按对象局部对称面检查源网格几何与左右顶点组对称性 |
| `--pair` | `G_L G_R`（可重复） | 手动指定镜像校验时需互换比对的左右顶点组对（须配合 `--mirror`） |
| `--tolerance` | `float`（自动按包围盒估算） | 镜像点配对容差（网格局部单位，须配合 `--mirror`） |
| `--contacts` | 开关 | 使用 `BVHTree` 在选区内筛查非共点自交候选面（`overlap_candidates` / `new_candidates`） |
| `--contact-tri-budget` | `int`，默认 `50000` | `--contacts` 的选区三角面预算上限；超限时降级（`verdict: "degraded"`）并提示用 `--region` 缩小范围，**传 `0` 关闭预算上限** |
| `--anchors` | `int...` | 以源网格顶点号（从 `0` 开始）追踪求值坐标与相对首帧的位移 `delta_from_first` |
| `--relative-to` | 对象名（默认世界空间） | 将 `--anchors` 变换到指定可见参考对象的局部空间（如把手、移动平台） |
| `--contact-bones` | `str...` | 指定足/爪骨骼名，在纯 Depsgraph 世界空间统计触地区间 `contact_intervals`（高度穿透与水平滑步） |
| `--joint-bones` | `str...` | 指定关节骨骼名，记录各帧父相对欧拉角/转角 `joint_angles` 与最大帧间角速度 `joint_angular_velocity`（`deg/frame`） |
| `--ground-z` | `float`，默认 `0.0` | `contact_intervals` 判定的世界地面高度 `Z` |
| `--ground-tol` | `float`，默认 `0.02` | `contact_intervals` 判定的触地高度容差 |
| `--check-rigid` | 开关 | 审计各连通岛是否 100% 单骨满权重，并在 `>=2` 帧下测动态边长漂移（`<=1e-3` 过线）；**仅 1 帧时动态漂移未测，输出 `verdict: "degraded"`** |
| `--check-cycles` | 开关 | 导出实时 C++ Depsgraph Graphviz 并扫描 `red4` 依赖环边（`dependency_cycles`） |
| `--action-summary` | 开关 | 使用 Blender 5.x 分层槽 API + `as_pointer()` 安全统计活动 Action 与当前 Slot 的真实 F-Curve 数量 |
| `--out` | 路径（省略=stdout） | 独占新建 JSON 报告路径（模式 `'x'`，绝不覆盖已有文件） |

> **四态 `verdict` 判读**：出现依赖环或刚性检查失败返回 `fail`；触及 `--contact-tri-budget` 降级、单帧运行 `--check-rigid` 或无法导出 graphviz 时返回 `degraded`（附 `degraded_reasons`）；启用了客观门禁（`--check-cycles` / `--check-rigid`）且无失败与降级才返回 `pass`；其余纯诊断统计模式返回 `diagnostic`。

### 脚本盲区与判读约束（必须逐条核实）

- 报告中的编号从 0 开始。`--region` 为任一指定顶点组有正权重的点，统计触及选区的边和面。局部镜像平面通过对象原点，`--tolerance` 用网格局部单位，按模型大小选取。`--pair` 可重复，手动指定交换的组。几何有意不对称、未找到配对或多层重合应人工确认。
- 骨权重统计只处理一个启用顶点组的 Armature 修改器，排除无形变骨和一般蒙版。多骨架、包络、修改器区域遮罩及未绑定区域需人工判断。脚本不检查所有骨轴和形态键对称（形态键左右语义实测请配合 `scripts/expr_tools.py verify-lr`）。
- 取求值网格在对象局部空间比较同边长度。核对连接索引，求值拓扑变动时停止按编号比较。索引相同也需排除重新排序的特殊修改器。四边面可疑角点（`quad_corner_warnings`）、相交面候选只用于定位，不能证明法线正确、接触真实或形体自然。支撑点位移另用锚点或 `--contact-bones` 跟踪。
- `--anchors 12 34 56` 以源网格点号追踪求值后位置和相对首个样本的位移，默认世界空间，`--relative-to "Handle"` 改用目标物体局部空间。点号是示例，先在当前拓扑中核实。承重期与蹬离期要分次采样，按各次首帧判读锚点位移。物体原点无法代表会独立变形的表面或骨骼。局部缩放、场景单位及地面法向要另行换算。
- `samples` 里只有显式传入帧序列才有边长比，第一帧相对自身为 1，原长为零的边另行计数。`overlap_candidates` 是同一网格中至少一个面触及选区的候选对数，`new_candidates` 相对首帧去重，不表示碰撞深度。单次当前帧检查不声称测得动态拉伸。
- 指定帧会实际触发场景求值和帧处理器，脚本最后恢复帧与子帧，无法恢复任意外部处理器的副作用。有未打键的临时姿势时，先记录状态，仅检查当前帧。
