# 专项领域审计脚本全参路由、定量阈值与缺陷注入标定（「术 · 6 套专项审计 + 10 项自标定」）

> 本参考汇总 `ovm-review-tech/scripts/` 中除 `check_quad_mesh.py` 外的全部 **6 套专项审计脚本**（`pose_audit.py`、`check_hardsurface.py`、`check_maps.py`、`check_print_mesh.py`、`check_pattern_mesh.py`、`rear_profile.py`）与 **`test_quad_mesh.py`** 缺陷注入自标定套件的完整 CLI 参数、定量门槛与盲区边界。主四边网审计详规见 `mesh-check-and-audit.md`。

**目录**：[一、`pose_audit.py`（绑定、权重、多帧形变、滑步、刚体与依赖环）](#一pose_auditpy绑定权重多帧形变滑步刚体与依赖环) · [二、`check_hardsurface.py`（硬表面曲面、布尔与多件间隙规则表）](#二check_hardsurfacepy硬表面曲面布尔与多件间隙规则表) · [三、`check_maps.py`（零依赖 PNG 贴图、切线法线与 Nyquist 抗混叠）](#三check_mapspy零依赖-png-贴图切线法线与-nyquist-抗混叠) · [四、`check_print_mesh.py`（3D 打印水密、壁厚、悬垂与工艺公差）](#四check_print_meshpy3d-打印水密壁厚悬垂与工艺公差) · [五、`check_pattern_mesh.py`（3D→2D 电子打版纸样拉伸与 UV 裁片）](#五check_pattern_meshpy3d2d-电子打版纸样拉伸与-uv-裁片) · [六、`rear_profile.py`（俯视后脑头壳与发束分层包络对照）](#六rear_profilepy俯视后脑头壳与发束分层包络对照) · [七、`test_quad_mesh.py`（离线缺陷注入自标定机制）](#七test_quad_meshpy离线缺陷注入自标定机制)

---

## 一、`pose_audit.py`（绑定、权重、多帧形变、滑步、刚体与依赖环）

只读网格与骨架（依赖 Blender 内置 Python + NumPy），绝不自动修改或保存工程。内置 Blender 5.x 原生分层 Action 遍历（**严禁使用 `hasattr(act, "fcurves")`**——免疫 `mmd_tools` 伪造 `.fcurves` 垫片，只判 `getattr(act, "layers", None)` 遍历 `layers → strips → channelbags → fcurves` 并按 `fc.as_pointer()` 去重），输出四态 `verdict`（`fail` / `degraded` / `pass` / `diagnostic`）。

### 1. 标准调用命令

```sh
# 1) 出厂默认立方体独立自检（验证脚本可用）
blender -b --factory-startup --disable-autoexec --python-exit-code 1 \
  --python <ovm-review-tech>/scripts/pose_audit.py -- --object Cube --mirror X --out work/pose_cube.json

# 2) 有机角色多帧应变、对称、自交候选、脚掌滑步区间与父相对关节角体检
blender -b --factory-startup --disable-autoexec scene.blend \
  --python-exit-code 1 --python <ovm-review-tech>/scripts/pose_audit.py -- \
  --object "MeshName" --frames 1 12 24 36 --region "Arm.L" "Arm.R" \
  --mirror X --pair "Arm.L" "Arm.R" --contacts \
  --contact-bones "Foot.L" "Foot.R" --joint-bones "LowerArm.L" "LowerLeg.L" \
  --ground-z 0.0 --ground-tol 0.02 --check-cycles --action-summary \
  --out work/pose_audit.json

# 3) 硬表面 / 机甲 100% 单骨刚性、动态边长漂移与 Depsgraph 依赖环体检（须 >=2 帧）
blender -b --factory-startup --disable-autoexec mecha.blend \
  --python-exit-code 1 --python <ovm-review-tech>/scripts/pose_audit.py -- \
  --object "ArmorMesh" --frames 1 20 40 --check-rigid --check-cycles \
  --out work/mecha_audit.json
```

前台 Python / MCP 内亦可直接导入调用：
`audit = runpy.run_path("<ovm-review-tech>/scripts/pose_audit.py")["audit"]`

### 2. 全部 18 个 CLI 参数与定量门槛

| 参数 | 类型 / 默认值 | 说明与门槛边界 |
| :--- | :--- | :--- |
| `--object` | 必填字符串 | 待检网格名（须在当前视图层可见且处于 Object Mode） |
| `--frames` | `int...`（省略=仅当前帧） | 采样整数帧序列，**首帧为应变与漂移基线**；须 Object Mode 且停止播放 |
| `--region` | `str...`（默认全网格） | 指定顶点组列表，统计任一组正权重顶点触及的边、四边面与面 |
| `--mirror` | `X` / `Y` / `Z` | 按对象局部对称面检查源网格几何与左右顶点组对称性 |
| `--pair` | `G_L G_R`（可重复） | 镜像校验时互换比对的左右顶点组对（配合 `--mirror`） |
| `--tolerance` | `float`（自动按包围盒估算） | 镜像点配对容差（网格局部单位，配合 `--mirror`） |
| `--contacts` | 开关 | `BVHTree` 筛查选区内非共点自交候选面（`overlap_candidates` / `new_candidates`） |
| `--contact-tri-budget` | `int`，默认 `50000` | `--contacts` 三角面预算上限；超限诚实返回 `degraded`（传 `0` 关上限） |
| `--anchors` | `int...` | 以 0 起始源网格顶点号追踪求值坐标与相对首帧位移 `delta_from_first` |
| `--relative-to` | 对象名（默认世界空间） | 将 `--anchors` 变换到指定可见参考对象局部空间（如把手、移动平台） |
| `--contact-bones` | `str...` | 足/爪骨骼名，在纯 Depsgraph 世界空间统计 `contact_intervals`（高度穿透与水平滑步） |
| `--joint-bones` | `str...` | 关节骨骼名，记录父相对欧拉角/转角 `joint_angles` 与最大帧间角速度 `deg/frame` |
| `--ground-z` | `float`，默认 `0.0` | `contact_intervals` 判定的世界地面高度 `Z` |
| `--ground-tol` | `float`，默认 `0.02` | `contact_intervals` 判定的触地高度容差 |
| `--check-rigid` | 开关 | 审计各连通岛 **100% 单骨满权重** + `>=2` 帧动态边长漂移 **`≤ 1e-3`**；**仅 1 帧时动态未测必返回 `degraded`** |
| `--check-cycles` | 开关 | 导出实时 C++ Depsgraph Graphviz 扫描 `red4` 依赖环边（`count == 0` 过线） |
| `--action-summary` | 开关 | 用 5.x 分层槽 API + `as_pointer()` 统计活动 Action 与当前 Slot 真实 F-Curve 数量 |
| `--out` | 路径（省略=stdout） | 独占新建 JSON（模式 `'x'`，绝不覆盖已有文件） |

### 3. 四态判读与必核盲区
- **四态**：依赖环 `count > 0` 或刚性失败 → `fail`；触及 `--contact-tri-budget`、单帧跑 `--check-rigid` 或无法导 graphviz → `degraded`；启用 `--check-cycles`/`--check-rigid` 且零失败零降级 → `pass`；其余纯统计模式 → `diagnostic`。
- **盲区**：仅处理一个启用顶点组的 Armature 修改器（多骨架/包络/区域遮罩/未绑定需人工核对）；拓扑连接变化（如细分/描边）会停止逐边对应比较（详见 `mesh-check-and-audit.md` 第四节）；`quad_corner_warnings` 与 `overlap_candidates` 仅用于定位，不证明法线正确或给出真实穿透深度；切帧会触发帧处理器，结束时恢复帧号但无法回滚外部处理器副作用；不替代形态键左右语义实测（另用 `ovm-rig-perform` 的 `expr_tools.py verify-lr`）。

---

## 二、`check_hardsurface.py`（硬表面曲面、布尔与多件间隙规则表）

专为硬表面与机械多件装配设计——**不对合法的平直布尔 N-gon 或三角面误报**，聚焦真实装配、曲面法线与布尔退化问题，严格输出三态 `pass / fail / degraded` JSON 与 `≤10` 行终端摘要。

### 1. 标准调用命令与规则表 JSON

```sh
blender -b --factory-startup --disable-autoexec mecha.blend \
  --python-exit-code 1 --python <ovm-review-tech>/scripts/check_hardsurface.py -- \
  --rules work/clearance.json --max-tris 120000 --max-ngon-bend-deg 10.0 \
  --contact-tol-mm 0.05 --out work/hs_audit.json --strict-exit
```

`--rules` JSON 支持列表或 `{"contact_tol_mm": 0.05, "pairs": [...]}`，每条规则显式区分**必须留净空的活动铰链 / 滑轨 / 打印公差件**（如 `min_mm: 0.15`–`0.35`，可选 `max_mm`）与**合法隐藏压入的叠压甲片 / 螺栓底座**（`allow_overlap: true` / `hidden_ok: true`）。

### 2. CLI 参数与定量门槛
- `--object <name>`（可重复）：精确筛选对象（省略则查视图层全部 Mesh）；
- `--max-tris`（默认 `120000`）：单物体或成对间隙检查的三角面预算上限，超限诚实标 `degraded`；
- `--min-island-verts`（默认 `0`）：过滤跨岛小紧固件/铆钉干扰；
- `--max-ngon-bend-deg`（默认 `10.0`）：弯曲非平面 N-gon 预警角度阈值；
- `--contact-tol-mm`（默认 `0.05`）：接触分类容差（毫米）；
- `--require-manifold`：若存在任何开放边界边则判 `fail`；
- `--overwrite`：允许覆盖已有 `--out` 文件；`--strict-exit`：`fail` 返回退出码 `1`，`degraded` 返回退出码 `2`。
- **核心检测维度**：非有限坐标、负缩放与非均匀缩放；逐连通壳水密性与 3 轴奇偶世界法线（自动豁免合法嵌套中空内腔）；同岛 vs 跨岛 BVH 互穿；内部埋面与重合重复面；损坏的自定义/锐边法线（`bad_corner_normals` 含 NaN 或向量长度 `< 1e-4`）及非法修改器顺序/目标。

---

## 三、`check_maps.py`（零依赖 PNG 贴图、切线法线与 Nyquist 抗混叠）

纯 Python 3.9+ 标准库即可脱离 Blender 独立运行（检测到 NumPy 时自动向量化加速），覆盖贴图格式、切线法线图数学合规、通道防篡改与采样抗混叠。

```sh
python3 <ovm-review-tech>/scripts/check_maps.py \
  --map export/albedo.png --expect-bit-depth 8 --expect-size 2048 --require-pot \
  --normal export/char_normal.png --normal-orig export/char_normal_orig.png \
  --compare export/orm_orig.png export/orm_edit.png --allow-channels B \
  --nyquist-res 2048 --tiling 4 --repeats 64 \
  --out work/maps_report.json --require-pass
```

### 全部定量门槛与 CLI 参数
- **PNG IHDR 格式校验（`--map` 可重复）**：校验 PNG 签名与精确第 24 字节位深（`--expect-bit-depth` 默认 `8`，非交错 L/LA/RGB/RGBA；16-bit/交错/索引色在像素检查时诚实标 `degraded`）、`--expect-size WxH` 与 `--require-pot`（2 的幂次）。
- **切线空间法线图校验（`--normal` 可重复，可选 `--normal-orig`）**：
  - **8-bit 量化单位长度界**：每像素解码 `n = rgb / 127.5 - 1.0`，要求 **`|‖n‖ − 1| ≤ √3/255 + 1e-6`**（约 `0.006793`），超界即 `fail`；
  - **负 Z / 反转切线检测**：任意像素 **`B < 127`** 即 `fail`；
  - **双噪点预警**：`mean_b < 190.0` 触发 `warning`（同步记录 `B < 180` 的 `low_b_ratio`，排查高度+法线叠加双噪点）；传 `--normal-orig` 时要求改动像素数 `> 0`。
- **通道防篡改防火墙（`--compare ORIG MOD` 可重复 + `--allow-channels`）**：任何未列入 `--allow-channels`（如 `B` 仅许动 AO）的 RGBA 通道必须保持 **0 像素变化**，否则 `fail`。
- **Nyquist 抗混叠校验（`--nyquist-res` + `--tiling` + `--repeats`）**：要求 **`res / (tiling × repeats) ≥ 4.0 px/cycle`**，低于 `4.0` 报摩尔纹混叠风险 `fail`。
- **输出与门禁**：`--out` 默认防覆盖（覆盖加 `--force`）；`--require-pass` 非 `pass` 返回退出码 **`3`**。

---

## 四、`check_print_mesh.py`（3D 打印水密、壁厚、悬垂与工艺公差）

导出 `.stl` / `.3mf` 切片前，务必先在 **50–85mm 人眼透视**下旋转终审体量，再锁定毫米场景单位（`scale_length = 0.001`）跑只读审计：

```sh
blender -b --factory-startup --disable-autoexec model.blend \
  --python-exit-code 1 --python <ovm-review-tech>/scripts/check_print_mesh.py -- \
  --min-wall-mm 1.5 --overhang-angle 45 --bed-band-mm 0.5 \
  --max-overhang-pct 5.0 --out work/print_audit.json --strict-exit
```

### 1. CLI 参数与核心定量判定
- `--object <name>`（可重复）、`--raw`（查底笼而非求值网）、`--overwrite`、`--strict-exit`（`fail` 返回退出码 `1`）；
- **毫米单位校验**：检测 `scale_length == 0.001`（防 10×/1000× 错尺；非 `0.001` 标 `degraded`，除非显式 `--ignore-unit-scale`）；
- **水密与法线**：绝对水密流形 + 逐壳 3 轴非轴对齐射线奇偶法线判定（**自动豁免 SLA 合法中空内腔**，并正确处理非均匀缩放与负行列式逆转置法线；负缩放行列式标 `degraded`）；
- **最小壁厚（`--min-wall-mm` 脚本默认 `1.2`，树脂与潮玩实战常传 `1.5`）**：沿反向对壁法线射线（`n·hn < -0.5`）在最多 `--max-samples`（默认 `4000`）个三角面上采样；最小实测壁厚低于阈值直接 `fail`，射线命中率 `< 0.5` 标 `degraded`；
- **悬垂角与贴床防线**：`--overhang-angle` 默认 **`45.0°`**，底部 `--bed-band-mm`（默认 **`0.5 mm`**）作为平底贴床聚簇排除（防底面“蘑菇帽”误报）；超限悬垂面积占比高于 `--max-overhang-pct`（默认 `5.0%`）或存在退化极小面（可配 `--epsilon`）标 `degraded`。

### 2. 分工艺物理壁厚与装配公差速查
- **壁厚区间**：P3a 刚性 PLA/PETG 兽头 `2.5–4.0 mm`（高强雕刻 `5.5–10.5 mm`）、开孔 TPU `3–15 mm`；P3b 哑光 PLA 主壳 `1.2–2.0 mm`（受力耳座/卡扣 `2.0–2.4 mm`）；P3c SLA 空心树脂 `1.5–3.6 mm`（承力 `≥1.8 mm`，隐蔽处开 `≥2` 个 `≥2–3 mm` 排液/排气孔）、FDM 潮玩摆件最小特征 `≥1.2–2.0 mm` / 壳厚 `2.5–2.9 mm` / 悬垂 `≤45°`。
- **装配公差（严禁 0 间隙）**：SLA/MSLA 静态防呆插榫 **`0.05–0.10 mm`**；3D 打印 BJD 球关节 **`0.20–0.36 mm`**；FDM 卡扣/插榫 **`0.20–0.30 mm`**；可拆追视眼胚 `~0.5 mm`；活动下颌铰链 `0.5–1.0 mm`。

---

## 五、`check_pattern_mesh.py`（3D→2D 电子打版纸样拉伸与 UV 裁片）

面向 3D→2D 物理缝纫纸样（所有结构缝与花纹分色边界须切为真实网格边并标 `Seam`，优先 `Conformal` / `SLIM` 展开 + `Average Island Scale`）：

```sh
blender -b --factory-startup --disable-autoexec pattern.blend \
  --python-exit-code 1 --python <ovm-review-tech>/scripts/check_pattern_mesh.py -- \
  --stretch-warn-pct 5 --stretch-fail-pct 8 \
  --max-warn-area-pct 5 --max-fail-area-pct 5 --scale-drift-pct 5 \
  --out work/pattern_audit.json --strict-exit
```

### CLI 参数与定量门槛
- `--object <name>`（可重复）、`--raw`、`--uv-layer <name>`（默认当前活动 UV）、`--overwrite`、`--strict-exit`（`fail` 返回退出码 `1`）；
- **解析面积与角度/剪切拉伸（物理毫米空间）**：
  - `--stretch-warn-pct` 默认 **`5.0%`**（超限面积占比超 `--max-warn-area-pct` 默认 `5.0%` 标 `degraded`）；
  - `--stretch-fail-pct` 默认 **`8.0%`**（超限裁片岛或超限面积占比超 `--max-fail-area-pct` 默认 `5.0%` 直接 **`fail`**，点名必须切开 V 形省道 Dart 或拆片）；
- **裁片比例一致性**：`--scale-drift-pct` 默认 **`5.0%`**，单岛缩放漂移超标则标 `degraded`（需执行 `Average Island Scale`）；
- **2D UV 重叠与翻折（精确 2D SAT 检测）**：`--max-overlap-tests` 默认 `250000`（截断标 `degraded`）；跨岛重叠（`inter_island_pairs`）、岛内自重叠（`intra_island_pairs`）与混合绕序自翻折均直接 `fail`；
- **毛流、Seam 与 3D 绕序核查**：镜像翻转岛（`mirrored_uv_islands_check_nap` 提示核对不可随意旋转 90°/180° 的毛流方向）、已标 Seam 未重展切开（`unsplit_marked_seams`）、未标 Seam 的隐形 UV 切缝（`unmarked_uv_splits`）、3D 绕序不一致及负缩放均标 `degraded`。
- **物理出图四要素复核**：实尺比例校准框（如 `3 cm × 3 cm`）、外扩缝份 **`5–10 mm`**（手缝 `~6 mm` / 机缝 `8–10 mm`）、对位牙口与 `×2 MIRRORED` 标注、每片唯一锁死的顺毛方向箭头。

---

## 六、`rear_profile.py`（俯视后脑头壳与发束分层包络对照）

从正上方俯视看，后脑中间显尖、左右两边收得很快，或者把后脑头发调蓬后正面总宽跟着飘移时，用本流程把**净头壳**与**发束外缘**分层拆开量化定位。

### 1. 先关头发查净头，再用三条线与斜后方查发根
1. **先把头发关掉**：若净头本身俯视就尖，先回 `ovm-head-face` 查枕部与颅壳横截面（`cranium-and-proportions.md` / `rear-profile.md`），绝不靠堆头发掩盖尖头壳。
2. **只在开毛后显尖**：留存修前同机位图，在俯视图沿前后方向画**三条平行线**——一条过后脑中线，另两条穿过最想撑起来的左右斜边。
3. **记录交点与归属发束**：记录每条线上头壳和头发各自最后一个（最靠后的 `+Y`）交点，以及究竟是哪一束毛形成了最外侧发缘。
4. **必转斜后方确认发根位置**：**俯视轮廓上的最远点很可能是从更远处伸过来的毛尖**，不查发根猛拉该点极易拉脱发根或破坏侧面流线。

### 2. CLI 调用命令
在切回**物体模式（`OBJECT`）**并原位保存的同姿态当前主工程上只读运行（限定角色朝世界 **`−Y`**、头顶朝 **`+Z`**，俯视取世界 **`+Y`** 最大值；示例假定中线 `X = 0`、单位比例 `1`、旁线距中线 `80 mm`，按实际替换）：

```sh
# 1) 发束按集合组织（--hair 可重复，支持子集合与不含皮肤的根集合）
blender -b --factory-startup --disable-autoexec before.blend \
  --python-exit-code 1 --python <ovm-review-tech>/scripts/rear_profile.py \
  -- --skin "Head" --hair "Crown" --hair "Nape" --x -0.08 0 0.08 --out work/rear_before.json

# 2) 扁平场景（头壳与发束同处根 Scene Collection）：改用可重复的 --hair-object
blender -b --factory-startup --disable-autoexec flat.blend \
  --python-exit-code 1 --python <ovm-review-tech>/scripts/rear_profile.py \
  -- --skin "InnerCap" --hair-object "Hair_UpperHood" --x -0.08 0 0.08 --out work/rear_flat.json
```

### 3. 运行边界、误读陷阱与判读决策
- **对象与排除范围**：`--skin` 为视图层可见头壳网格；`--hair` 与 `--hair-object` 至少传一个，运行前确认全部可见并**剔除衣领、描边与无关表面**。**未转网格的曲线（Curves）、独立实例（Instances）与粒子毛发（Particle Hair）不在此检查范围**。
- **求值与输出**：`--x` 与输出坐标均为 Blender 世界单位（已计物体变换），按当前帧与视口修改器沿三角边插值；`viewport_subsurf_levels` 列视口细分级，但**实际求值仍受场景 `Simplify` 影响**；`--x` 自动排序去重，无交点记 `null`，相同 `Y` 并列取对象名字典序最前者；省略 `--out` 仅打印，指定 `--out` 默认防覆盖（覆盖加 `--force`）。
- **版本对齐与两类误读陷阱**：修前/修后必须保持相同世界坐标、视图层、姿态、发束集合、细分级与单位；`hair_minus_skin_y` 允许为负，且**头壳与发束最远点可能来自不同高度 `Z`，绝不可当作发根离头皮的真实距离**；若 `--skin` 连着肩背，俯视 `+Y` 极值可能落在后背或肩胛骨而非枕部，务必核实高度或在临时副本拆出头部。
- **三条判读决策**：
  1. 中线基本不变、两边发缘向后且净头未动 → 符合「仅撑圆两边」；**务必回正面重测含毛总宽**防横向拉胖；
  2. `hair.object` 变更 → 说明该列改由另一束发决定轮廓，**绝不把前后 `hair.y` 差值当同一点位移**，回查发根遮挡与层间空隙；
  3. 三条线合适但斜后仍有缺口 → 在缺口两侧加 `--x` 采样线并转侧后查内层发束（轮廓脚本只记最远点，不检内部缝隙、附着与穿插）。

---

## 七、`test_quad_mesh.py`（离线缺陷注入自标定机制）

高质量定量审计器必须定期通过**合成基线 + 缺陷注入自标定**，确保“不冤枉好网、不漏报真烂网、不拿 `degraded`/`error` 冒充缺陷捕获”：

```sh
blender -b --factory-startup --disable-autoexec --python-exit-code 1 \
  --python <ovm-review-tech>/scripts/test_quad_mesh.py
```

内含 **11 项核心标定用例**（另覆盖基础信号回归，含非流形顶点、绕序冲突、三面共边、导线/短边、凹四边面、空网格、`Plane + Solidify` 只读不改原网格与隐藏对象 `degraded` 校验；无 `cage.py` 时亦可独立降级自测）：
1. **健康闭合四边盒基线** → 必返回 `pass`（0 假阳性）；
2. **健康开放眼睑四边片** → 默认合法开放边界返回 `pass`；加 `--strict-closed` 必返回 `fail`；
3. **合法嵌套中空空腔**（外盒 `+2` 朝外 + 内部 `-1` 朝内空腔）→ 3 轴射线奇偶豁免为 `nested_cavity`，必返回 `pass`；
4. **独立整壳翻面盒** → 必返回真 `fail`（`inverted_shells == 1`）；
5. **正负有向体积抵消陷阱**（大外向 `+2` 盒 + 外部独立翻面 `-1` 盒，总有向体积 `+7 > 0`）→ 逐壳法线仍必抓出 `fail`（`inverted_shells == 1`）；
6. **同岛自穿丝带** → 必返回 `fail`（`same_island_self_intersections >= 1`）；
7. **跨岛独立盒叠合** → 与同岛清晰分栏（`same_island == 0`, `cross_island > 0`），归为 `warnings` 而非同岛破损；
8. **负缩放变换 `scale=(-1, 1, 1)`** → 必返回 `fail` 且 `negative_scale == True`；
9. **BVH 超预算守卫（`--max-bvh-tris 2`）** → 必返回 `degraded`（绝不静默伪装 `pass`）；
10. **NaN 非有限坐标注入** → 必抛出 `ValueError` 拒绝静默污染；
11. **三渲二反法线描边壳（`SOLIDIFY` + `use_flip_normals=True, use_rim=False`）** → 健康外向底笼必返回 `pass` + 显式 `warnings`（0 假阳性）；若底笼本身已翻面则仍必返回真 `fail`（绝不错误豁免真翻面）。
