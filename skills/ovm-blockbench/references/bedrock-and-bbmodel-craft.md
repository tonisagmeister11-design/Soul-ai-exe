# Bedrock 坐标系、`.bbmodel` 4/5 暗坑与 MCP 双模指南

> 目录：1. [Bedrock 坐标系与 `Rz·Ry·Rx` 递归枢轴](#1-bedrock-坐标系与-rzryrx-递归枢轴) · 2. [`X=0` 镜像法则与零厚度 `inflate` 陷阱](#2-x0-镜像法则与零厚度-inflate-陷阱) · 3. [`.bbmodel` 4.x/5.x 结构、隐藏导出与手调合并](#3-bbmodel-4x5x-结构隐藏导出与手调合并) · 4. [UV 密度、法线绿通道与共面 Z-Fighting](#4-uv-密度法线绿通道与共面-z-fighting) · 5. [`blockbench-mcp-plugin` 双模与路径卫生](#5-blockbench-mcp-plugin-双模与路径卫生)

## 1. Bedrock 坐标系与 `Rz·Ry·Rx` 递归枢轴

切勿凭直觉猜符号，Bedrock `1.12.0+` 实体空间遵循固定右手系（1 方块格 = `16` 模型单位）：

| 轴向 | 语义（角色自身视角） | 旋转正值 `[rx, ry, rz]`（度，绕 `pivot`） |
| :---: | :--- | :--- |
| **`+Y`** | 向上（`y = 0` 脚底地面） | `ry > 0`：正面 `-Z` 转向角色**右侧 `-X`** |
| **`-Z`** | **朝前（`north` 面）**；`+Z` 朝后（`south`） | `rz > 0`：底端向外摆向角色**右侧 `-X`**（`rz < 0` 摆向左侧 `+X`） |
| **`-X`** | **角色右手侧**（正面视角的画面左侧）；`+X` 左手侧 | `rx > 0`：顶端前倾 `-Z` / **底端向后摆 `+Z`**（长后发/后摆腿用正 `rx` 避穿腿） |

- **枢轴矩阵递归**：父子骨骼变换必须按 **`Rz · Ry · Rx`** 围绕各级 `pivot` 逐层复合矩阵，**严禁把父组与子组欧拉角直接标量相加**。修改任意组的 `pivot` 后，必须复核所有旋转该组的动画轨道。

## 2. `X=0` 镜像法则与零厚度 `inflate` 陷阱

- **跨越 `X = 0` 精确镜像一个立方体 / 骨骼**：
  1. 位置：`from_x' = -to_x`，`to_x' = -from_x`（或在 Bedrock `origin/size` 表达下 `origin_x' = -(origin_x + size_x)`），`pivot_x' = -pivot_x`；
  2. 旋转：**保持 `rx` 不变，同时取反 `ry` 与 `rz`（`[rx, -ry, -rz]`）**；
  3. 贴图：**互换 `east` 与 `west` 两个面的 UV**（并按需镜像对应面水平 UV 跨度）。
- **零厚度面片禁加 `inflate`**：`inflate` 是在基础包围盒六面向外等距扩张（负值向内缩，过小会翻转切出切片）。**对任一轴尺寸为 `0` 的扁平发片/睫毛/贴纸加非零 `inflate`，会凭空重新撑出 4 个极薄脏侧面**，引发边缘黑线与共面闪烁；调层距请改坐标而非给零厚度面片加 `inflate`。

## 3. `.bbmodel` 4.x/5.x 结构、隐藏导出与手调合并

- **BB 4.x vs 5.x 的 `groups[]` / `outliner[]` 拆分**：新版本 `.bbmodel` 将组定义（`name`、`origin`、`rotation`、`visibility`、`export`）抽到顶层 **`groups[]`**，而 **`outliner[]`** 仅保存 `{uuid, children}` 树引用与元素 UUID 字符串；只按旧式嵌套字典读 `outliner[]` 会漏掉全部组属性。解析与合并时必须联合读取两张表，需要回退给 Blockbench 4.x 打开时用 `bbmodel_convert_legacy`。
- **`visibility: false ≠ export: false` 静默导出坑**：在编辑器隐藏参考块、辅助定位块或废弃草稿（`visibility: false`）**默认仍保持 `export: true`**，导出 `.geo.json` 时会被静默打进游戏造成幽灵穿模！收口前必须审计 `visibility: false` 且 `export: true` 的元素与组。
- **合入手调稿**：按 UUID 对齐元素与组，只合入有语义差异的字段（几何/UV/像素与 alpha），忽略 JSON 键序、小数尾零与 PNG 重新压缩噪声；若外部工具重建了 UUID，按“层级 + 名称 + 几何包围盒”建立映射并标出不确定项，不要整块覆盖用户手调稿。

## 4. UV 密度、法线绿通道与共面 Z-Fighting

- **通用 `.bbmodel` 逻辑 UV vs YSM 2.6 物理整像素 UV**：
  - 通用 `.bbmodel` 中，纹理 `uv_width`/`uv_height` 与 PNG 物理像素解耦，且**零跨度 UV（`u0 == u1`）合法地采样单个纹素平铺整面——绝不能按 UV 面积为零去删几何面**；
  - 相反，**YSM 2.6 严格要求每面字典 UV（per-face UV）**、`description.texture_width == png_width`（1 UV 单位 = 1 像素），且每面 `uv` 与 `uv_size` 均为 `≥1` 非重叠整数、不越界。
  - **Box-UV vs Per-Face UV**：面部、眼珠、徽章需要局部高纹素密度（如正面脸 `24×24`–`48×48 px`），应使用 per-face UV 按区分配像素；纯色机械块或简单四肢用低密度省空间即可。
- **法线贴图绿通道翻向**：Generic（`free`）格式使用 **OpenGL 约定（G 向上）**；**Blockbench 仅对 Bedrock 格式翻转法线绿通道（DirectX 约定）**。跨格式复用 PBR 法线图时务必检查 G 通道方向。
- **共面闪烁（Z-Fighting）修正纪律**：
  - 仅当两个可见面**法向同向**（`n1 · n2 > 0.99995`）、**共面**（平面距 `≤ 0.012`）、存在有效二维重叠面积（`> 0.03`）且纹理色彩明显不同时，才判为真闪烁（区分合法的背靠背双面贴合）；
  - 修复时**保留原有设计前后层序**（已有 `> 5e-5` 偏移的维持前者在前），沿法向做最小对称镜像微移（`step ≈ 0.02`，左右镜像块保持等量 `inflate`/对称偏移），**严禁用“小块永远抬到上面”粗暴覆盖既有层序**。

## 5. `blockbench-mcp-plugin` 双模与路径卫生

- **UTF-8 无 BOM 与精确大小写路径**：Bedrock 与 YSM 全量 `.json` 必须为 **UTF-8 无 BOM**；清单中所有路径统一用正斜杠相对路径（禁 `\`、禁绝对路径、禁 `..` 逃逸），且在 macOS/Windows 下也要保证大小写与磁盘文件名**逐字一致**（ZIP 与 Linux 服务器严格区分大小写）。
- **Headless Stdio MCP（自动化与并行首选）**：
  - 启动：`bunx github:jasonjgardner/blockbench-mcp-plugin --root <dir>`（或 `npx -y ...`），严格沙箱化在 `--root` 内；
  - 并发安全：每次读取返回 `revision`，写盘传 `expected_revision` 做 CAS 乐观锁 + 原子重命名；
  - 亮点工具：`bbmodel_edit`（按目标格式实时校验限制）、`bbmodel_validate`（自带 **`self_test`** 变异自证 + GeckoLib 规则）、`bbmodel_export_bedrock_geometry/animation`、`bbmodel_contact_sheet`（WebGPU 多视角拼图，需 Node 23.6+ & GPU）、`bbmodel_web_url`（`#loaddata` 零服务器网页直开）、`blockbench_launch`（一键交接给桌面端）；写入默认附 `ai_used` 字段（可用 `--no-ai-disclosure` 关闭）。
- **Desktop HTTP MCP（`127.0.0.1:3000/bb-mcp`）**：适合与用户同屏调模型、看粒子效果与生态插件联动（官方插件商店禁 AI 插件，需由用户按 URL 手动安装）。
- **再次提醒两大硬限制**：① **GUI 不重载磁盘文件**，Headless 写盘后必须在桌面端重新打开；② **`bbmodel_validate_animations` 只测数值关键帧**，贝塞尔曲线被拉直、Molang 通道被直接跳过。
