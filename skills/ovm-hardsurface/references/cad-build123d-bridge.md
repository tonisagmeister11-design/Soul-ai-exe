# 可选 Python 参数化 CAD（`build123d`）× Blender 跨平台桥接与硬表面工具生态指南

参数化 B-Rep CAD（OpenCASCADE 内核）不是 Blender 的替代品，而是**只在特定精密几何边界上启用、全程独立进程隔离的可选后端**。当用户拒绝安装外部 Python 依赖或处于离线受限环境时，无缝回退到 Blender 原生 `Boolean(MANIFOLD)` / 5.3 OpenVDB SDF / SubD 管线继续交付。

## 目录

1. [冷峻分界：什么时候 CAD 碾压 Blender，什么时候它是错误工具](#1-冷峻分界什么时候-cad-碾压-blender什么时候它是错误工具)
2. [后端选型：为什么首选 `build123d`（含 PyPI 实测体积与共存冲突）](#2-后端选型为什么首选-build123d含-pypi-实测体积与共存冲突)
3. [跨平台隔离环境配置（严禁污染 Blender Python，严禁强制 `uv`）](#3-跨平台隔离环境配置严禁污染-blender-python严禁强制-uv)
4. [格式桥接与 Blender 4.x / 5.x 原生导入](#4-格式桥接与-blender-4x--5x-原生导入)
5. [下游三角网治理、双阶段倒角与 Blender 硬表面插件客观定位](#5-下游三角网治理双阶段倒角与-blender-硬表面插件客观定位)

---

## 1. 冷峻分界：什么时候 CAD 碾压 Blender，什么时候它是错误工具

不要盲目神化 CAD，只在 B-Rep 解析内核带来明显工程红利时才向用户提议启用。

### CAD 真正碾压 Blender 多边形布尔的 4 类场景
1. **`0.1–0.25 mm` 精密公差 3D 打印机械件**：兽装活动下颌铰链、BJD 球关插槽、燕尾滑槽、磁吸定位孔、M3 沉头螺丝埋孔与卡扣。多边形加厚布尔后公差易漂移，而参数化 CAD 改一行 `clearance = 0.25` 即可联动更新全套装配间隙。
2. **解析曲面斜交的大/变半径圆角（B-Rep Fillet & Chamfer）**：两圆柱斜交、复杂凹槽交汇处做大圆角过渡时，多边形 `Bevel` 极易产生尖刺重叠或被 clamp 锁死为 `0`；OpenCASCADE 在解析曲面上精确求交，只要半径不超壁厚几乎零炸面。
3. **高重复度工业精密阵列件**：标准导轨（皮卡汀尼 MIL-STD-1913 齿距与斜角）、枪口制退器斜向泄气孔、径向涡轮耳麦叶片、齿轮/棘轮齿形、蜂窝散热栅格。用循环与 `PolarLocations` 比手写 `bmesh` 简洁可靠一个数量级。
4. **构造即 100% 水密流形（Manifold-by-Construction）**：直接作为高模法线烘焙源或 3D 打印直出件，无需事后修补几十条非流形边。

### CAD 绝对是错误选型的 5 类场景（不要硬套！）
1. **贴身双曲有机外壳/肌甲**：紧贴人体解剖 S 曲线的装甲或流线雕塑壳，在 CAD 里写自由 NURBS/Gordon 曲面既痛苦又僵硬，远不如 Blender 的 `Guide_Body + Shrinkwrap + Solidify + Shell-Masked DataTransfer`。
2. **软萌肉感潮玩/卡通风格化道具**：需要非数学等半径的宽圆角张力、俏皮 `Lattice` 弯曲与手办捏塑感，CAD 会做出过于冷峻刻板的工业倒角。
3. **任何需蒙皮形变的有机/软体部件**：角色肢体、面部、衣物、可弯曲软管。
4. **需直接手绘或对称展开 UV 的实时游戏低模**：OCCT 网格化产出 **100% 三角网且含大量狭长三角形（Sliver Triangles）**，无法直接拆出规整低模 UV，必须另做低模重拓或只拿 CAD 作高模烘焙源。
5. **需要前台交互直觉微调剪影的创作期**：频繁随手推点、调弧度或雕液滴时，离线跑脚本的迭代节奏远慢于 Blender 视口实时修改器。

---

## 2. 后端选型：为什么首选 `build123d`（含 PyPI 实测体积与共存冲突）

| 候选后端 | PyPI 实测依赖、轮子体积与共存冲突 | AI Agent 编程与排错适配度 | 在本技能中的定位 |
| :--- | :--- | :--- | :--- |
| **`build123d`**（`0.14.x`） | 基于 **`cadquery-ocp-novtk >=8.0,<8.1`**（零 VTK 臃肿）：macOS arm64 `60.17 MB` / Linux x86_64 `63.73 MB` / Windows amd64 `45.54 MB`，支持 Python **`3.11–3.14`**，含 `numpy`/`scipy`/`ezdxf`/`lib3mf` 全量仅 **`120–160 MB`** | **最优**：显式 Python 变量、上下文管理器（`with BuildPart():`）与代数运算（`Box(...) - Cylinder(...)`），完整类型注解，报错堆栈精准落行，利于 Agent 读回 traceback 闭环自修 | **默认首选参数化 CAD 后端** |
| **`CadQuery`**（`2.8.x`） | 锁 **`cadquery-ocp <8.0`** 并强制拉取 **`vtk`（`98.23 MB`）+ `casadi`（`52.7 MB`）+ `llvmlite`（`38.7 MB`）+ `numba`**，总计 **`350–500+ MB`**；**因 OCP 版本冲突，严禁与 `build123d` 装在同一虚拟环境！** | 隐式链式工作平面在长链中易发生选择器漂移（Selector Drift），报错定位较难 | 仅当用户已有 CadQuery 代码资产时兼容 |
| **`FreeCAD` Headless** | 无纯 `pip` 轮子，需捆绑整套 Qt/Conda 或桌面安装（`~1–1.5 GB`） | API 冗长且偏全局文档状态，无头剥离脆弱 | 仅用于打开或转换用户已有 `.FCStd` 工程 |
| **纯 NumPy B-Spline 曲面** | 零外部依赖（可做简单 clamped B-Spline `loft` / `sweep` / `patch`） | 实证边界清晰：**缺乏解析曲面拟合、求交偏置与变半径圆角**（均需 OCCT 内核） | 与常规 Blender 网格互补，无法替代精密 B-Rep |

---

## 3. 跨平台隔离环境配置（严禁污染 Blender Python，严禁强制 `uv`）

### 两条绝对底线
1. **绝不把 `build123d` 装进 Blender 内置 Python**：Blender 小版本升级可能清空内置 `site-packages`，且 `build123d` 携带的 `numpy>=2,<3` / `scipy` / OCCT 动态库极易与用户其他 Blender 插件发生 ABI 冲突。**一律走外部隔离 Python 子进程导出文件，再由 Blender 原生导入器读入**。
2. **绝不强制用户安装 `uv`**：先征得用户同意，动态探测用户本机已有的 Python 解释器与隔离工具，顺应用户习惯三选一；若用户不想装任何额外包，立刻优雅回退到 Blender 原生硬表面管线。

### 跨平台 Python 探测与隔离方案

| 平台 | Python `3.11–3.14` 探测顺位 | 编码与 Shell 避坑（对齐跨平台规范） |
| :--- | :--- | :--- |
| **Windows（PowerShell 5.1 / 7 / cmd）** | 优先依次探测 **`py -3`** → **`python`**，**避开**默认拉起微软商店的 `WindowsApps\python3.exe` 占位别名 | 执行前设 **`PYTHONUTF8=1`**（PowerShell：`$env:PYTHONUTF8=1`）；含空格或中文路径必加双引号；**不要**从 PowerShell 嵌套调用 Git Bash |
| **macOS / Linux** | **`python3`**（确认版本在 `3.11–3.14`） | 默认 UTF-8 |

按用户本机已有工具任选其一隔离运行（复杂 CAD 代码一律先写成 **`work/<part>_cad.py`** 再执行，绝不在命令行拼接多行单句）：

- **方案 A · 标准库 `venv`（通用零额外工具，推荐默认）**：
  ```sh
  # macOS / Linux
  python3 -m venv work/.cad-venv
  work/.cad-venv/bin/pip install build123d
  work/.cad-venv/bin/python work/bracket_cad.py
  ```
  ```powershell
  # Windows PowerShell（先探测 py -3 或 python）
  $env:PYTHONUTF8 = "1"
  py -3 -m venv work\.cad-venv
  work\.cad-venv\Scripts\python.exe -m pip install build123d
  work\.cad-venv\Scripts\python.exe work\bracket_cad.py
  ```
- **方案 B · 用户已有 `conda` / `mamba` 环境**：
  ```sh
  conda create -n ovm-cad python=3.12 -y
  conda run -n ovm-cad pip install build123d
  conda run -n ovm-cad python work/bracket_cad.py
  ```
- **方案 C · 仅当用户本机已装 `uv` 且偏好使用时**：
  ```sh
  uv run --with build123d work/bracket_cad.py
  ```

---

## 4. 格式桥接与 Blender 4.x / 5.x 原生导入

经 Blender 5.3.1 实测确认：原生内置 `import_scene.gltf`、`wm.stl_import`、`wm.obj_import`、`wm.usd_import`、`wm.fbx_import`，**原生无 `.step` 与 `.3mf` 导入器**，且旧 `bpy.ops.import_mesh.stl` 已彻底移除。

| 桥接路线 | 需要额外 Blender 插件？ | 保留装配分件层级 | 保留 OCCT 解析平滑法线 | 推荐用途 |
| :--- | :---: | :---: | :---: | :--- |
| **默认首选：`.glb`**（`export_gltf(..., binary=True)` → `bpy.ops.import_scene.gltf`） | **零插件！** | **完整保留**（多部件变独立对象） | **保留！**（由 B-Rep 解析曲面直接算精确顶点法线，彻底消灭 STL 棱面） | 渲染展示、机械装配导入、高模法线烘焙源 |
| **3D 打印直出：`.stl` / `.3mf`**（`export_stl` / `Mesher().write` → 切片软件或 `bpy.ops.wm.stl_import`） | **零插件（STL）** | STL 合并单网；3MF 可保留 | **不保留**（纯三角面，需设小公差） | 实体 3D 打印直出；**Blender 5.x 必须用 `bpy.ops.wm.stl_import`** |
| **外部工程装配：`.step`** | 需按需装免费扩展 `STEPper Reborn` 或用 OpenCASCADE `CAD Assistant` 转 `.glb` | 完整保留 | 保留且可重调细分密度 | 仅用于接手客户发来的 SolidWorks / Fusion `.step` 文件并需在 Blender 内动态重细分 |

### 最小可用桥接示例（写进 `work/mount_cad.py`）

```python
from pathlib import Path
from build123d import Box, Cylinder, Compound, Location, Align, Axis, export_gltf, export_stl

clearance = 0.25  # mm 参数化公差，后续统一调整
base = Box(40.0, 24.0, 8.0, align=(Align.CENTER, Align.CENTER, Align.MIN))
bore = Cylinder(radius=5.0 + clearance, height=12.0, align=(Align.CENTER, Align.CENTER, Align.MIN))
bracket = base - bore
bracket = bracket.fillet(1.2, bracket.edges().filter_by(Axis.Z))
bracket.label = "Pivot_Bracket"

pin = Location((0, 0, 0)) * Cylinder(radius=5.0, height=14.0, align=(Align.CENTER, Align.CENTER, Align.MIN))
pin.label = "Pivot_Pin"

assy = Compound(label="Hinge_Assembly", children=[bracket, pin])
out_dir = Path("work")
out_dir.mkdir(exist_ok=True)
export_gltf(assy, str(out_dir / "hinge_assembly.glb"), binary=True)
export_stl(bracket, str(out_dir / "pivot_bracket.stl"), tolerance=1e-3, angular_tolerance=0.1)
```

在 Blender 中零插件导入（注意 `build123d` 默认单位常为 mm，而 glTF 规范为米——按项目约定缩放 `0.001` 或在 CAD 侧用米制导出，并用 `ovm-review-tech` 的 `check_hardsurface.py` 核验世界尺寸与公差间隙）：

```python
import bpy
bpy.ops.import_scene.gltf(filepath="work/hinge_assembly.glb")
```

---

## 5. 下游三角网治理、双阶段倒角与 Blender 硬表面插件客观定位

### 5.1 下游三角网治理与双阶段倒角策略
OCCT 导出的 `.glb` / `.stl` 必然是全三角网（常含长条三角），下游处理须按交付目标分流：
1. **离线渲染 / 3D 打印 / 高模烘焙源**：
   - **保护 OCCT 解析自定义法线**：从 `.glb` 导入后，**不要**对其盲加 `Weighted Normal` 或清空自定义拆分法线（`custom_splitnormals_clear`），否则长条三角立刻暴露着色条纹；
   - 若用于 3D 打印，直接将 CAD 原生导出的高密 `.stl` / `.3mf` 进切片软件（或经 `ovm-review-tech` 的 `check_hardsurface.py` 核验成对间隙 `min_mm` 后输出），切勿在 Blender 中做有损减面破坏 `0.1 mm` 公差。
2. **实时游戏低模（Low-Poly）**：
   - 严格采用**双版本导出策略**：同一份 CAD 脚本开关布尔参数 `INCLUDE_MICRO_FILLETS`——
     - **`False` 版（仅留改形大圆角）**：导入 Blender 作清晰无碎面的低模参考或快速清理/重拓底模；
     - **`True` 版（完整工业微倒角）**：作为高模烘焙源（High-Poly）向低模烘焙法线与 AO 贴图。
   - 不要试图对打满 `0.3 mm` 微倒角的 30 万面 OCCT 三角网直接 `Decimate` 强做游戏低模。

### 5.2 Blender 4.2+/5.x 硬表面插件客观定位（AI 原生替代优先，不强推付费插件）
- **免费开源扩展（仅当人类前台需要时经用户同意安装）**：`ND`（免费非破坏性布尔/倒角/阵列面板，Hard Ops 的最佳免费替代）、`EdgeFlow`（曲面加卡线一键 `Set Flow` 顺曲率）、`LoopTools`、`Bool Tool`（4.2+ 迁至官方 Extensions 仓库免费装回）；`CAD Sketcher` 适合人类在视口调 2D 约束，AI 纯代码精密件仍优先外部 `build123d`。
- **商业插件（用户已买则尊重，绝不推荐购买，且严禁无头脚本依赖）**：`Hard Ops` / `Boxcutter`、`MESHmachine`、`DECALmachine`、`Machin3tools`（已全面转为付费分级 Prime/DeusEx）、`Fluent`、`Cablerator` 均为人类视口模态工具（实测 `Hard Ops` 在不带 `--factory-startup` 的无头模式下直接抛 `GPU SystemError`）。AI Agent 侧统一使用零依赖原生 `scripts/hardsurface_ops.py` 的对应确定性函数完成等价工作。
