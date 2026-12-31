---
name: ovm-live2d
description: 被动伴生技能（常规 Blender 3D 任务永不唤醒）：Live2D、PSD 拆件、SVG 矢量立绘绑定、Cubism 与 VTube Studio 管线。仅当用户明确点名 Live2D、.cmo3/.moc3/.p2lrt/.model3.json/.vtube.json、PSD2Live、Cubism、VTube Studio、svg-live2d 或 2D 立绘拆层 2.5D 绑定时激活；严禁用于任何 Blender 3D 网格建模、3D VRM、三渲二 Live3D 或常规 3D 角色绑骨任务（passive companion, Live2D / PSD2Live / Cubism / VTube Studio only, never trigger for Blender 3D）。
---

# Live2D 与 2D 立绘绑定伴生指南 (`ovm-live2d`)

本技能为**被动伴生技能**，严格隔离于 Blender 3D 主管线，仅服务于 **2D 立绘拆件、2.5D 变形绑定、纯矢量木偶与 VTube Studio / WebGL2 运行时交付**。它聚焦前沿模型最容易静默翻车的工程与造型增量：2026 三条可编程路线与诚实 EULA 边界、隐藏面与反作弊动态纪律、Cubism/PSD2Live 绑定铁律，以及零依赖确定性包体检。

## 2.5D 活体立绘之道与三角互证契约

1. **核心之「道」：静止完美 ≠ 活体成立**：
   - 2D 立绘变活的本质绝不是“切几块纸片平移缩放”，而是靠**隐藏面连续构形（移开前件后面依然画够）× 2.5D 曲面深度透视（消除断颈与平行四边形斜眼）× 二次元穿透层次（眉睫微透刘海 + 动态额影）× 静垂/动滞双轨物理（重力反旋负责静态垂坠，耦合摆锤负责启停呼吸）**共同骗过人眼，让角色在连续转头与回程中既保住原画 2D 笔触灵魂，又不暴露任何纸片裂缝。
2. **三角互证推理（Triangulated Reasoning）**：
   - 本技能与下属参考文档中的路线表、重力系数与排查矩阵都是**开放的思维透镜（Thinking Lenses）**，绝非封闭规则或必须死抄的参数表。
   - 每次判断均以 **① 当前原画美学与用户交付意图（最高） × ② 单轴极值、组合极值、回程轨迹的肉眼实证与脚本体检 × ③ 宿主运行契约与专有软件 EULA 边界** 三点交叉互证。需要做立绘补图/拆件生图或本地看板对比时，按需配合 `ovm-imgen` 或 `ovm-board`（单次任务总技能并发 ≤ 3）。

## 1. 按交付意图定轨（拒绝硬套单一流程）

开工先确认用户的**真实运行宿主与文件契约**，按意图选轨并坦诚说明能力边界：

| 你的交付意图 | 推荐路线与底座 | 真实产物与诚实边界 |
| :--- | :--- | :--- |
| **进 VTube Studio 或 Cubism Editor 精修** | **净室开源编译轨 (`psd2live`)**（CLI 或 Streamable HTTP MCP `127.0.0.1:23871/mcp`，用 `core` 18 族工具 + `state` CAS） | 净室读写 `.cmo3`（3.0–5.3）、编译 `.moc3` / `.vtube.json` / MIT Rust `.p2lrt` / Spine 4.2；零专有二进制，**导出后必须核查 `<name>.<target>.report.json` 三档降级损失** |
| **零 EULA 枷锁、Web / OBS / 桌宠直开** | **零 SDK WebGL2 轨 (`nb3-live2d-studio` 范式)**（TS + WebGL2 4×4 Bézier FFD + Stencil/FBO + 本地 MediaPipe ARKit 52） | 静态 `?pkg=` 零部署交付，支持 `SkullSurface` 曲面 3/4 转头与回环 5 工具表演桥；**不产出 `.cmo3`/`.moc3`**，无法直接导入 VTS |
| **AI 洁净可编辑纯矢量立绘 / Spine 4.2** | **纯矢量开放轨 (`svg-live2d`)**（100% 贝塞尔 `<g id="...">` 分层，禁嵌位图/Base64 + `.svgrig.json` 批量事务） | 导出透明 PNG/GIF/MP4、离线 HTML Studio 与 **Spine 4.2** 骨架/逐帧；**仅互通 `cubism-cdi3` 显示元数据，不产出 `.cmo3`/`.moc3`** |
| **交由画师/绑定师在官方 Cubism 手调** | **手调交接轨**（8-bit RGB 语义分层 `.psd` 或 PSD2Live `Layout` 清单 + 可选 `.cmo3` 初版） | 补齐隐藏面、命名与层级归属；官方 Cubism Editor 与 `CubismSdkForWeb` 属 Live2D Inc. 专有软件，**严禁 Agent 代用户同意 EULA 或捆绑专有二进制** |

## 2. 四条不可妥协的反作弊与造型底线

1. **静止拼图残差 ≠ 动态正确**：中性帧 MAE 极低绝不证明遮挡区完好。必须单独核验被遮挡底层——尤其是 `rear_hair` 背后有无脸型挖空或重脸、脖子延入下颌阴影、眼睑下完整整圆虹膜、厚涂上/下唇自带肤色外缘——并在明/暗双底查边缘白边（`edge-matte`）与 `<25px` 孤立碎点。
2. **只补真缺口，严禁伪装过关**：按约定行程试摆**单项极值、组合极值、最坏中间帧与回程**，把显露缺口映射回后件局部坐标求并集后再续画；**严禁通过粘死部件、藏件、扩大蒙版、模糊涂抹或缩减动作幅度来掩盖裂缝**。
3. **2.5D 透视与二次元视觉律**：拒绝纯平面图层滑动或刚体球斜眼——用统一 `Body → Neck → Head` FK 消除断颈，移除 `tiltShearY` 消除平行四边形斜眼，按深度曲面让远侧眼在 30° 转头时自然缩窄；保留二次元眉（`~0.68` alpha）/ 上睫毛（`~0.28` alpha）微透刘海与动态刘海额影，**但绝不直接编辑动态生成的 `*_SeeThrough` 复制件**。
4. **静垂与动滞分工、表演克制灵动**：静态歪头由 `Grav_*` 重力反旋补偿负责（长外发 `0.96–1.05` ↔ 刚性发夹 `0`），动态启停超调由耦合摆锤（快频睫毛/高光、中频呆毛/兽耳、慢频两段发尾 S 波）负责；微表演善用眼内图标叠层、漫画贴纸与侧吐舌而非重画整脸。

## 3. 高频症状直达排查

| 观察到的异常现象 | 首查根因与立即纠偏 |
| :--- | :--- |
| **子 Warp 导出后平移放大跳变 / 关键形消失** | 嵌套 Warp 未隔离或建链倒序 → 中间插入 `canvas_rotation`（`Grav_*` / `Anchor_*`），并严格按 `Grav_* → Warp9Ax_* → Joint* → WarpTail_*` 顺序创建 |
| **3/4 转头下颌露空洞或后发露出亮斑/重脸** | `rear_hair` 隐藏面未连续补齐或 `collar_back` 错放在裸颈前 → 移开 `face_base` 单独验后发并做 `±13%` 横移试摆，后领内衬拆到 `body_inner` 之后 |
| **斜向抬头+转头时双眼拉成平行四边形** | 叠了与 `AngleX * AngleY` 成正比的 `tiltShearY` → 移除线性竖向剪切，眼面旋转仅跟 `AngleZ` |
| **PSD2Live 报 `generated_copy` 拒绝编辑** | 点名修改了动态生成的 `*_SeeThrough` 复制件 → 改编辑原件或 `seeThrough*` 配置，勿把开窗反蒙版写回刘海 `masked_by` |
| **VTS 闭眼表情毫无反应或动作失常** | `Add` 表情误把闭眼写成 `0.0`（`ParamEyeLOpen` 中性为 `1.0`，闭眼增量应为 `-1.0`），或 `.model3.json` 缺少 `EyeBlink`/`LipSync` 分组 |
| **物理发丝抽搐爆炸或切后台飞出** | `.physics3.json` 出现 `Output → Input` 参数依赖环、`VertexIndex` 越界/指到固定根 `0`，或 VTS 帧率与 `Meta.Fps` 不一致 |

## 4. 按需单跳参考与脚本

只加载当前分支需要的文档，避免无关路线污染上下文：

- 拆层隐藏面补画、`cubism-rig-laws`、重力反旋公式、`SkullSurface` 曲面转头、微表演与物理分频调感 → [references/part-splitting-and-rig-craft.md](references/part-splitting-and-rig-craft.md)
- `psd2live` 三档降级/HTTP MCP、`nb3-live2d-studio` WebGL2 FFD、`svg-live2d` / Spine 4.2 互操作与 VTS 参数接线 → [references/programmatic-routes-and-vts.md](references/programmatic-routes-and-vts.md)
- 零依赖确定性导出包 / `.svg` / `.psd` 只读体检脚本 → [scripts/check_live2d_pack.py](scripts/check_live2d_pack.py)

## 5. 交付前确定性自检与诚实汇报

在里程碑或交付前运行只读校验器（纯 Python 3.9+ 标准库即可校验 JSON 引用、`b"MOC3"`、物理依赖环、SVG ID/隐形残留/嵌图与 PSD 头和图层记录；本机有 `Pillow` 时自动加测 `<25px` 碎点与边缘白边，缺库时诚实返回 `degraded`）：

```sh
python3 <ovm-live2d>/scripts/check_live2d_pack.py path/to/runtime_or_rig.svg --out work/live2d_audit.json
```

交付时务必向用户如实写清四项：**所选路线与产物边界**、**`check_live2d_pack.py` 实测状态（`pass`/`degraded`/`fail` 及跳过项）**、**转换损失报告（`*.report.json`）摘要**，以及**尚未在目标宿主（VTube Studio / Cubism / 浏览器）实机目测的连续动作与转头范围**。
