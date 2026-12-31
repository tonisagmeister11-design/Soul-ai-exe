# 2026 三条可编程路线、VTube Studio 接线与 Cubism 交接

> 目录：1. [路线 1 · PSD2Live 净室编译与 HTTP MCP](#1-路线-1--psd2live-净室编译与-http-mcp) · 2. [路线 2 · 零 SDK WebGL2 引擎范式](#2-路线-2--零-sdk-webgl2-引擎范式) · 3. [路线 3 · 纯矢量 SVG 与 Spine 4.2 互操作](#3-路线-3--纯矢量-svg-与-spine-42-互操作) · 4. [VTube Studio 导出族与参数接线](#4-vtube-studio-导出族与参数接线) · 5. [人工 Cubism Editor 交接清单](#5-人工-cubism-editor-交接清单)

## 1. 路线 1 · PSD2Live 净室编译与 HTTP MCP

适用于需要真实 **`.cmo3`（Cubism 3.0–5.3）**、**`.moc3` + `.vtube.json`**、开源 MIT Rust 运行时 **`.p2lrt`** 或实验性 Spine 4.2/glTF 的任务。始终保留 `.psd2live` 作为唯一可继续编辑的源工程（伴生的 `.psd2live.json` 只是诊断报告）。

### 三档能力降级契约（导出必查损失报告）
导出 `.cmo3` / `.moc3` 时，PSD2Live 按目标 Cubism 版本（默认 5.0）自动降级并强制写出 **`<name>.<target>.report.json`**，交付前必须读取并向用户披露：

| 档位 | Cubism 兼容性 | 典型能力 |
| :---: | :--- | :--- |
| **无损** | 原生 1:1 保留 | 网格、Warp/Rotation 变形器、参数、摆锤物理、动作 |
| **烘焙** | 烘焙成关键形/参数/摆锤 | XPBD 布料与头发模拟、摇摆生成器、几何修改器、自动阴影 |
| **仅运行时** | 无法进 Cubism，只在 `.p2lrt`/网页/Godot/视频生效 | 动态光照与风格化运行时渲染 |

### Streamable HTTP MCP 工程纪律（`127.0.0.1:23871/mcp`）
- **优先 `core` 精简模式**：用 18 个 `<族>(op, request)` + 意图编译工具（`author_axis` / `author_physics` / `author_compile`）+ `workspace_call` 兜底，避免把上百个扁平工具定义塞满上下文；精确 Schema 靠 `workspace_get_operation` 惰性查询。
- **CAS 乐观锁与试运行**：先 `workspace_inspect` 取不透明令牌 `state`（不可用 `history_node_id` 代替）；多步几何改写先过 **`workspace_preview_edits`**（只读试运行）或打包进 **`workspace_apply_edits`**（1–128 步原子提交为单一历史节点）。
- **几何安全门禁**：非有限坐标、非法拓扑或新增零面积退化（`|area| < 1e-12` 或面积比 `≤ 1e-6`）会以 `geometry_unsafe` 阻断提交；局部翻面和 `<1%` 塌缩进 `diagnostics.warnings`。
- **任务与状态区分**：后台耗时操作返回 `job-*` 句柄，`job_get` 返回 `ok: true` 不代表任务成功，必须核对 `data.status == "completed"`。作者姿态预览与编辑历史解耦，拖动预览不会污染撤销树。

## 2. 路线 2 · 零 SDK WebGL2 引擎范式（`nb3-live2d-studio`）

适用于**拒绝专有 EULA 枷锁、追求纯静态零部署（`?pkg=owner/repo`）、桌面/移动/OBS/桌宠直开**的场景。不生成 `.cmo3`/`.moc3`。

- **核心变形与渲染栈**：纯 TypeScript + WebGL2（`{ alpha: true, stencil: true, premultipliedAlpha: true }`），用 **4×4 Cubic Bézier Surface FFD** 驱动脸颊/下颌/后发 S 波、**1D Cubic Bézier Path** 驱动眉/上睫/唇弧、**Hardware Stencil / 软边 FBO** 做三层裁剪（`sclera → iris/highlights`、`mouth_cavity → tongue/teeth`、`body_inner → neck_shadow`）。
- **物理与面捕**：11 条 `MultiPendulumChain` 耦合摆锤 + 2D 胸晃弹簧（`dt` 钳位 `0.001–0.05`）；本地打包 MediaPipe WASM + `face_landmarker.task`（零外部 CDN），每通道过 **One-Euro Filter**（静止零抖、快动零延迟）实现 ARKit 52 跟踪与隐私点云模式。
- **回环表演代理桥**：仅监听 `127.0.0.1` 且校验 `Origin/Host` 的 5 工具精简 MCP（`get_capabilities / perform / set_state / toggle_props / interrupt`），靠动态能力发现避免硬编码角色表情 ID，支持 **0.35s 平滑打断复位**。
- **Playwright 视觉验收坑**：无头校验 WebGL2 须启用 ANGLE/GPU 参数，并预置首次引导 `localStorage` 键防弹窗遮挡；同时测桌面 `1440×900` 与移动 `390×844`，逐一隔离检查单轴与双臂组合，杜绝控制台报错与资源 404。

## 3. 路线 3 · 纯矢量 SVG 与 Spine 4.2 互操作（`svg-live2d`）

适用于**AI 直接编写/精修无损矢量立绘**、追求任意缩放锐利与开源游戏引擎导出（Spine 4.2）的场景。

- **纯矢量红线**：全稿由可编辑贝塞尔路径与密集拟合渐变构成，**禁止在 `<svg>` 内嵌 `<image>`、Base64 位图或逐像素色块**；按部件结构组织语义 `<g id="...">` 且全树 `id` 唯一。
- **批量命令与溯源**：用 `.svgrig.json` 批量事务提交，并行编辑必带 `expectRevision` 与 `expectSourceFingerprint`；智能体创建或确认的结构条目（`structure.part / confirm / reject / connection`）一律标 `"reviewer": "agent"` 与具体依据 `note`，绝不冒充人工确认。
- **诚实互操作边界**：
  - **Cubism `cdi3.json`**：仅双向交换 Version 3 的显示元数据（`Parameters / ParameterGroups / Parts` 显示名与分组）；**未集成 Cubism Core、`.moc3`、`.cmo3` 或 `.motion3`**，缺少参数范围时须由用户或源工程补齐 `min/max/default`。
  - **Spine 4.2**：支持 `spine-frames`（逐帧保真）与 `spine-rig`（可编辑单根骨骼/region/换装槽位/三次曲线/事件键，自动翻转 Y 轴与角符号；官方 `spine-core 4.2.22` 读回校验世界矩阵最大误差 `0.000031`）。位图、蒙皮网格、动态绘序等不覆盖项必须在转换报告中逐条列明。

## 4. VTube Studio 导出族与参数接线

标准 Cubism / VTS 运行包以 `<stem>.model3.json` 为根清单，交付时核对以下契约：

1. **`<stem>.model3.json` 与 `.moc3`**：
   - `FileReferences.Moc` 指向有效二进制且前 4 字节为 **`MOC3`**；`Textures`、`Physics`、`DisplayInfo`、`Pose`、`Expressions`、`Motions` 全部存在且非空；
   - `Groups` 必须包含 **`EyeBlink`**（如 `ParamEyeLOpen`/`ParamEyeROpen`）与 **`LipSync`**（如 `ParamMouthOpenY`），否则宿主自动眨眼与口型失效。
2. **`<stem>.physics3.json`**：
   - `Meta.Fps` 须与 VTube Studio 物理帧率一致（推荐 **`60`**），且 `Meta` 中的 `PhysicsSettingCount` / `TotalInputCount` / `TotalOutputCount` / `VertexCount` 与实际数组匹配；
   - `Input` / `Output` 禁止形成**参数依赖环**（A 输出驱动 B、B 又喂回 A 会导致摆锤发散炸飞）；`Output.VertexIndex` 须落在 `Vertices` 索引范围内（且不指向固定根节点 `0`）；`Normalization` 满足 `Minimum < Maximum`。
3. **`<stem>.exp3.json`（表情增量陷阱）**：
   - 多数程序化导出使用 `Blend: "Add"`，其 `Value` 是**相对中性值的增量**而非目标绝对值——由于 `ParamEyeLOpen`/`ParamEyeROpen` 中性通常为 `1.0`，完全闭眼应写 **`-1.0`**、半眯写 **`-0.22`**（得到 `0.78`），而非误写 `0.0`；
   - 仅引用模型真实存在的参数 ID，并核对 `FadeInTime`/`FadeOutTime` 非负。
4. **`<stem>.vtube.json`（跟踪映射与热键）**：
   - `FileReferences.Model` 必须精确指向 `<stem>.model3.json`；`PhysicsSettings.Live2DPhysicsFPS` 与 `.physics3.json` 对齐（`60`）；
   - 典型平滑度参考：头/眼/口核心轴 `Smoothing 6–12`（跟手）、身体跟随 `ParamBodyAngleX/Z` `Smoothing 20–24`（滞后自然）；若未制作独立 `±60°` 侧转模块，勿把 `FaceAngleX` 映射给空转的 `ParamAngleX2`；
   - 每个热键 `Hotkeys[].File` 指向存在的 `.exp3.json` 或 `.motion3.json`，且 `InputRangeLower <= InputRangeUpper`、`OutputRangeLower <= OutputRangeUpper`。

## 5. 人工 Cubism Editor 交接清单

当任务目标是交给绑定师在官方 Cubism Editor 中继续精修时，按以下包结构交接可把返工降到最低：

- **可编辑主源**：语义命名清晰、8-bit RGB 透明分层的 `.psd`（或 PSD2Live 导出的 `.cmo3` + 原始 `.psd2live` 工程）；
- **完整映射与损失透明**：附 `<name>.cmo3.report.json`（逐条标明烘焙/降级项）、`edit-map.json`（图层 → ArtMesh → 参数 → 物理映射）与 `work/live2d_audit.json`；
- **隐藏面与动效备忘**：显式列出已补画的遮挡区、拟定表情开关、物理分组预期与未实测的宿主跟踪项；需要原生 Cubism Web SDK 预览时，请用户自行从官网按 EULA 获取并指定本地路径。
