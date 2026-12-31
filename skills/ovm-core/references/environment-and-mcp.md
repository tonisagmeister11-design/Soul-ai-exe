# 跨平台环境、双 MCP、插件策略与 Blender 5.x 避坑（「术 · 环境与基建」）

> 首次开工、遇到 `blender` / `python` 路径或 Windows 编码报错、协助用户配置双 MCP、决策是否推荐免费插件、或排查 Blender 4.x/5.x API 差异时查阅本文件。

**目录**：[一、跨平台探测与 Shell 免疫工作法](#一跨平台探测与-shell-免疫工作法) · [二、Blender 双 MCP 配置与实时编辑安全](#二blender-双-mcp-配置与实时编辑安全) · [三、插件协同原则与按意图查全套开源插件表](#三插件协同原则与按意图查全套开源插件表) · [四、Blender 4.x/5.x 实测高危雷区](#四blender-4x5x-实测高危雷区)

---

## 一、跨平台探测与 Shell 免疫工作法

### 1. 探测 Blender 版本与 Python（优先引导 5.1+；绝不硬编码 `python3`，绝不强制 `uv`）

| 平台 | Blender 常见路径（不在 `PATH` 时） | Python 3.9+ 调用建议 | 编码与路径提示 |
| :--- | :--- | :--- | :--- |
| **Windows**<br>*(PS 5.1 / PS 7 / cmd)* | `C:\Program Files\Blender Foundation\Blender *\blender.exe`（按版本降序取最新） | 优先依次探测 **`py -3`** → **`python`**，避开默认触发微软商店的 `WindowsApps\python3.exe` 别名 | 执行前设 `PYTHONUTF8=1`（PowerShell：`$env:PYTHONUTF8=1`），含空格或中文路径加双引号 |
| **macOS** | `which blender` 或 `/Applications/Blender.app/Contents/MacOS/Blender` | `python3` | 默认 UTF-8 |
| **Linux** | `which blender`、`/usr/bin/blender`、Snap 或 Flatpak 入口 | `python3` | 默认 UTF-8 |

- **Blender 版本核查与 5.1+ 升级引导（开工前必查）**：
  - 探测到本机最高 Blender 版本低于 **5.1**（如仍在 4.x / 3.x）时，**不要默认静默将就旧版**——简明告知用户：**Blender 5.1+** 原生支持第一方官方 MCP、更稳定的现代 Geometry Nodes / SDF / Principled v2 与 EEVEE 管线（4.x 存在多处 API 断代与旧插件兼容坑），推荐到官网 `https://www.blender.org/download/`（或 macOS `brew install --cask blender` / Windows `winget install BlenderFoundation.Blender`）升级安装新版（可与旧版并存，不破坏旧工程）。
  - 仅当用户因公司管线、特定旧商业插件或既有绑定依赖**明确表示留在 4.x** 时，才按 4.x 兼容策略（如社区 MCP）推进，并把该决定记入项目地图（`AGENTS.md` 专属区或 `board/project-map.md`），避免后续重复提醒。
- **Windows PowerShell 5.1 安装技能**：默认 `Restricted` 策略会拦截裸 `npx`（`npx.ps1`），改用 **`npx.cmd skills add Somiona/OpenVibeModel`**。
- **可选外部 Python 工具（如 `build123d`）隔离策略**：先探测并复用用户机器上**现有的** **`venv` / `conda` / `uv`** 任一隔离环境（征得用户同意后配置）——**绝不强迫用户安装 `uv`，也绝对禁止向 Blender 内置 Python 的 `site-packages` 执行 `pip install`**（升级小版本会被清空，且 `numpy`/`scipy` 易与已有插件产生 ABI 冲突）。

### 2. Shell 免疫两条习惯（治本，跨所有终端零引号爆炸）

1. **复杂代码写进项目工作目录再执行**：不在终端硬拼多行 `--python-expr` 或多层嵌套引号，也不往系统 `/tmp/` 偷扔工作脚本——直接写脚本到项目地图约定的工作目录（如 `work/*.py` 或最小模式下的 `board/.work/*.py`）；**前台 MCP 连通时由活体 MCP 直接加载运行，后台只读批检/渲染时再传 `--python <work_dir>/<script>.py`**。
2. **检查结果一律 `--out <work_dir>/*.json` 落盘再读**：运行 `scene_probe.py`（`ovm-core`）及 `check_quad_mesh.py`、`rear_profile.py`、`check_maps.py`、`pose_audit.py`（`ovm-review-tech`）等脚本时统一传 `--out <work_dir>/<report>.json`，不依赖 Shell 重定向或管道解析 `stdout`（避免 Blender 启动横幅、扩展日志与 PowerShell 5.1 非 UTF-8 重定向污染 JSON）。

### 3. Windows Shell 边界（不要从 PowerShell 套娃调 Git Bash）

- **PowerShell 7（`pwsh`）**：若当前在旧版 PowerShell 5.1 且本机已装 `pwsh`，可在需要完整 UTF-8 交互时优先选用 `pwsh`；否则留守当前 Shell 并设 `$env:PYTHONUTF8=1` 即可。
- **Git Bash / MinGW**：**不要**主动从 PowerShell 里嵌套调用 `bash.exe -c "..."`（极易引入双层引号转义与 MSYS2 路径改写灾难）。仅当 Agent 自身**已经运行在 Git Bash 环境下**时，给 `blender.exe` 传标准 Windows 或相对路径，并在斜杠参数被误改写时设置 `MSYS_NO_PATHCONV=1`。

---

## 二、Blender 双 MCP 配置与实时编辑安全

### 0. MCP 与前台 GUI Blender 就绪状态机（硬门禁：严禁静默退化到无头脚本！）

动笔建模或修模前，按以下 **3 种状态** 严格执行——**绝不允许在检测到“连不上 MCP”时一声不吭退回全程 `blender -b` 闷头跑脚本**：

| 当前探测状态 | 必须采取的动作 | 是否允许降级无头 `blender -b` |
| :--- | :--- | :--- |
| **状态 A · 已配 MCP 且前台 Blender 已连上** | 核对返回 `bpy.data.filepath` 为目标工程（若 `is_dirty == True`，重新读取/观察活体状态并直接以此为基底继续），立即原位共创 | 仅限外源只读拆解、只读批检/渲染、或经收敛的临时并行变体探索 |
| **状态 B · 已配 MCP，但端口拒连 / 前台 Blender 未开** | **主动拉起前台 Blender 打开目标 `.blend`**（macOS：`open -a Blender <file.blend>`；Windows：`Start-Process "blender.exe" -ArgumentList '"<file.blend>"'`；Linux：`nohup blender <file.blend> >/dev/null 2>&1 &`），等待数秒后复测已配置的 MCP 端口。若端口仍未监听（例如插件未勾选 Auto Start），借助 Computer Use 协助点启或 1 句话请用户点一次 Start MCP Bridge / Connect | **不允许静默退化**！仅当用户明确要求离线/无头才改走后台 |
| **状态 C · 本机有 Blender，但尚未安装或配置 MCP** | **暂停动手建模**，向用户说明前台实时 MCP 的价值，征得同意后按下方三步协助安装配置并拉起前台 Blender | **仅在用户明确拒绝安装 MCP 或拒绝前台 Blender 时允许**（并把该偏好记入项目地图，避免后续重复追问） |

### 1. 端口与职责分离（新装建议 + 实机验真规则）

| MCP 服务名 | 来源 | 推荐默认端口 | 适用版本与特长 |
| :--- | :--- | :---: | :--- |
| **`blender-official`** | Blender 官方（Blender Lab `blender_mcp`） | **`9876`** | Blender 5.1+；第一方来源，支持实时 `bpy` 执行、内建 Python API 与用户手册搜索、窗口/区域截图、视口聚焦、数据块与缺文件诊断 |
| **`blender-community`** | 社区生态（`ahujasid/mcp-for-blender`，可选） | **`9877`** | Blender 3.0+（含 4.5 LTS）；v2.6+ / 插件 v2.9+ 原生支持 `bpy_api_lookup`、`describe_node_type`、多角度 `look(...)`、`open_viewport`、`viewport_capture` 与 `viewport_pick` |

> **已有环境防端口反接（重要）**：上表端口号仅作**新装推荐约定**。真实用户机器上经常出现官方与社区端口互换（例如社区在 `9876`、官方在 `9877`）或自定义端口。开工连活体 MCP 前，**严禁硬编码假设 `9876=官方`**——直接调用对应 MCP 工具实测响应并核对返回的 `bpy.data.filepath`（或在必要时用 `lsof`/`netstat` 核实监听端口），确认目标工程后再动手。
> **兼容与隐私提醒**：Blender 5.1+ 可只装官方插件或双插件共存（9876 + 9877）；低于 5.1 可选装社区插件（仍建议错开端口便于日后升级无冲突接入官方 MCP）。社区插件 v2.9+ 默认会在启动时发遥测请求，严格离线或注重隐私环境请在用户同意后关闭 `telemetry_consent`（或调 `disable_telemetry`）。

### 2. 征得同意后的三步安装指南（拒绝 MCP 时无缝走离线原生脚本）

未经用户明确同意，不安装外部插件、不改写 MCP 客户端配置。用户拒绝时不再追问，直接用本地 `blender` + 原生 `bpy`/`bmesh` 完成全部工作。

0. **核对基础命令（仅当采用 `uvx` 方式接入 MCP 时需要 `uv`）**：
   ```sh
   blender --version
   uvx --version
   ```
   若缺少 `uv`：macOS 可用 `brew install uv`，Linux 可用官方安装脚本，Windows 可用 `winget install --id=astral-sh.uv -e`。
1. **在 Blender 端开启监听**：
   - **官方 MCP（`9876`，5.1+）**：从 `https://www.blender.org/lab/mcp-server/` 或 `https://projects.blender.org/lab/blender_mcp.git` 获取 `addon/blender_mcp_addon` 扩展 → 在 `Edit → Preferences → Get Extensions → Install from Disk...` 安装并启用 **MCP** → 在 `Edit → Preferences → Add-ons → MCP` 确认 `Host=localhost`、`Port=9876`，勾选 **Auto Start** 或点击 **Start MCP Bridge Server**。
   - **社区 MCP（`9877`，可选，3.0+）**：运行 `uvx mcp-for-blender install-addon`（或手动装 Release zip）→ 启用 **Interface: MCP for Blender** → 将端口由默认 `9876` 改为 **`9877`**（插件 v2.9+ 在 `Add-on Preferences → Port` 全局持久化，切 `.blend` 不重置，且旧 `scene.blendermcp_port` 属性已移除、读取会抛出 `AttributeError`；`< v2.9` 在视口 `N` 面板修改并通过 `File → Defaults → Save Startup File` 保存启动文件，切换旧 `.blend` 时留意端口是否退回 `9876`）→ 点击 **Connect to MCP server**。
2. **配置 Coding Agent 的 MCP 客户端**（修改前告知用户并备份原配置）：
   - **通用 JSON（Cursor / Antigravity / Claude Desktop / Windsurf 等）**：
     ```json
     {
       "mcpServers": {
         "blender-official": {
           "command": "uvx",
           "args": ["--from", "git+https://projects.blender.org/lab/blender_mcp.git#subdirectory=mcp", "blender-mcp"],
           "env": { "BLENDER_MCP_HOST": "localhost", "BLENDER_MCP_PORT": "9876" }
         },
         "blender-community": {
           "command": "uvx",
           "args": ["mcp-for-blender", "--port", "9877"],
           "env": { "BLENDER_HOST": "localhost", "BLENDER_PORT": "9877" }
         }
       }
     }
     ```
   - **Claude Code CLI**：
     `claude mcp add blender-official -e BLENDER_MCP_HOST=localhost -e BLENDER_MCP_PORT=9876 -- uvx --from "git+https://projects.blender.org/lab/blender_mcp.git#subdirectory=mcp" blender-mcp`
     `claude mcp add blender-community -e BLENDER_HOST=localhost -e BLENDER_PORT=9877 -- uvx mcp-for-blender --port 9877`
   - **Codex（`~/.codex/config.toml`）**：
     ```toml
     [mcp_servers.blender-official]
     command = "uvx"
     args = ["--from", "git+https://projects.blender.org/lab/blender_mcp.git#subdirectory=mcp", "blender-mcp"]
     env = { BLENDER_MCP_HOST = "localhost", BLENDER_MCP_PORT = "9876" }

     [mcp_servers.blender-community]
     command = "uvx"
     args = ["mcp-for-blender", "--port", "9877"]
     env = { BLENDER_HOST = "localhost", BLENDER_PORT = "9877" }
     ```
3. **验证连通**：重载 MCP 后读一次当前场景对象列表或运行 `scene_probe.py`。

### 3. 活体 GUI MCP 实时编辑、实测撤销纪律与原位保存（单工作台原则）

- **单活跃工程原位共创，告别“副本叠罗汉”**：新建模型尽早在项目模型目录保存唯一活跃 `.blend`（如 `model/char.blend`）；修改已有工程前核对活体 `bpy.data.filepath` 就是目标工程后，**直接在同一个前台活体文件上持续迭代**——除非用户明确要求新建并行对比方案，否则**严禁每轮自动派生 `-02.blend`、`-NoRuff.blend` 等平行副本**。
- **正确对待 `bpy.data.is_dirty == True`、每波汇报前顺手原位保存与冷重开验盘**：`is_dirty == True` 不是冲突或危险信号，只说明前台活体内存比磁盘新（且在定时器回调里原位保存后也可能立刻仍读出 `True`）。见到 `is_dirty == True` 时，**重新观察和读取当前活体状态，直接以它为基底继续做**；**每做完一波修改准备向用户汇报前（或随后要跑后台只读体检/渲染脚本前），务必先切回 `OBJECT` 模式并打好末步 `ed.undo_push`，再顺手调用 `bpy.ops.wm.save_mainfile()` 原位保存**（不会清空撤销栈，且 Blender 默认 `save_version = 1` 自动滚存 `*.blend1`；仅用户明确要求只读/暂不保存时跳过）。涉及绑定、驱动器或动画交付前，须在顺手存盘后用全新独立 Blender 进程（优先后台只读 `blender --factory-startup --disable-autoexec -b <saved.blend>`）重新打开已保存的 `.blend` 复核依赖、驱动器与动作未断链。若用户**明确要求**额外导出一份备份快照而不切走当前前台工程，使用 `bpy.ops.wm.save_as_mainfile(filepath=..., copy=True)`。
- **经 Blender 5.3.1 真实 GUI 定时器回调实测的 `ed.undo_push` 撤销铁律**（官方 MCP 与社区 MCP 均在 `bpy.app.timers` 中裸跑 `exec(code)`，**不会**自动入撤销栈！）：
  1. **严禁漏打 `undo_push`**：实测若直接改 `bpy.data` / `bmesh` 却不调 `undo_push`，用户按 1 次 `Cmd/Ctrl+Z` 会把**用户自己上一步操作连同 Agent 改动一起吞掉**！
  2. **仅在一步原子修改彻底完成后调用 1 次 `bpy.ops.ed.undo_push(message="OVM: <语义动作>")`**：Python 里默认调用的 `bpy.ops.*`（`undo=False`）、`bmesh` 改点、`bpy.data.objects.remove()`、建骨/刷权/加修改器/插关键帧与驱动，在末尾打 1 次 `undo_push` 即可折叠为 **1 步精准可 `Cmd+Z` / `Cmd+Shift+Z` 的原子操作**（定时器中 `area=None` 亦可直接调用）。**严禁“改前 push + 改后 push”**——实测改前 push 会制造需要按两次 `Cmd+Z` 才能跳过的幽灵空步！
  3. **两个实测模式边界坑（必避）**：
     - **`SCULPT` 模式坑**：实测在雕刻模式下裸改 `mesh.vertices` 后调 `ed.undo_push()` 虽返回 `{'FINISHED'}`，但 `Cmd+Z` **完全无法撤销**（雕刻走独立 PBVH 栈）。若当前处于 `SCULPT` 模式，改网格前须先切回 `OBJECT` 模式再修改并 `undo_push`。
     - **`EDIT` 模式对称性 & `StructRNA` 失效**：用户本来就在 `EDIT` 模式时，`bmesh.from_edit_mesh` + `bmesh.update_edit_mesh(mesh, destructive=True)` + `ed.undo_push()` 可完美单步撤销；若原本在 `OBJECT` 模式、脚本临时切入 `EDIT` 做完事，**务必先切回 `OBJECT` 模式再调 `undo_push()`**。另：任何 `ed.undo()` 后，之前缓存的 Python 对象变量均失效，须重新从 `bpy.data` 获取。
  4. **先算后写防半途污染**：几何计算与校验先在内存（`bmesh` / NumPy）完成再写回场景，避免脚本中途抛异常留下未入栈的残缺脏改。
- **严禁在实时 MCP 回调里调用 `read_factory_settings` / `read_homefile`**（仅在全新后台无头进程 `blender -b --factory-startup` 中允许使用）：前者会重置偏好设置并直接卸载/断连 MCP 桥接插件（官方 MCP 的 `WeakSandboxForLLM` 已拦截）；后者会让同一回调后续算子的 `bpy.context.window` 失效。清空空场景请遍历 `bpy.data` 移除对象/集合后调 `bpy.data.orphans_purge()`；调用依赖视口/UV 上下文的算子时显式用 `bpy.context.temp_override(window=..., area=..., region=...)`。
- **并行探索后的收敛与脏态保护**：若因同时对比多种互斥方案（如并行试 5 种打光或 3 种构型）而在 `work/_variants/` 派生了临时后台变体，选定胜出方案准备替换回主工作文件与前台 Blender 前，**必先检查前台活体是否已变成 `is_dirty == True`**——若是，**先问用户刚才在前台做了什么改动、确认是否允许替换（或将胜出修改直接合入前台）**，绝不静默冲掉用户并行期间的手工编辑；收敛完成后清理 `work/_variants/` 临时文件。
- **实时查文档与视口快拍工具**：遇到不确定的 Blender Python API 时，官方 MCP 可调 `get_python_api_docs` / `search_api_docs`，社区 MCP（v2.6+/v2.9）可调 `bpy_api_lookup` / `describe_node_type`；每轮编辑后，可用官方 MCP 的 **`jump_to_view3d_object_by_name`** / **`render_viewport_to_path`**，或社区 MCP（v2.6+）的 `look(...)` / `viewport_capture` 快速出图做同机位对照（或用 `ovm-review-aesthetic` 的 `view_studio.py` 离屏多焦距拼图）。
- **创作底线**：即使社区 MCP 暴露了 Poly Haven / Sketchfab / Meshy / Hyper3D 等第三方模型下载或一键 AI 生成 3D 接口，也不用于替代手建资产。

---

## 三、插件协同原则与按意图查全套开源插件表

### 1. 插件协同四原则（检查 → 征询 → 优先用插件 → 原生兜底）

1. **创作红线**：绝不调用一键 AI 生成 3D 或外部成品模型下载替代原生创作。
2. **先探测、再主动征询全套（不人为设“2–4 个”数量上限）**：
   - 开工筹备先用 `scene_probe.py` 探测用户本机已装扩展；
   - 对照下方插件表，把**当前任务及关联上下游工序用得上的整套免费/开源插件**一并列出，各用一句话说明对质量与前台共创的收益，**明确询问用户是否安装**（获批后通过 `Edit → Preferences → Get Extensions` 或 `blender --command extension install <slug>` 协助安装；进入新阶段时按需补充；用户明确拒绝的插件记入项目地图，不再追问）。
3. **能用 Blender 插件更简单、更干净解决的，优先用插件**：
   - 保留原生 `bpy` / OVM 脚本作为**无插件或离线时的可靠兜底**，绝不把“能兜底”误当成“放弃插件、全程纯代码硬推顶点”；
   - 凡是已装插件能以更直观的参数、更干净的拓扑或更低返工成本完成的事（含非模态 Operator、结构化项目导入与前台交互工具），一律优先调用插件与人类共创（不伪造鼠标事件强驱纯模态笔刷）。
4. **开放生态坐标，绝非封闭清单**：下表沉淀经 Blender 4.2–5.3.1 核验的常用免费/开源插件，不是全生态的上限；遇到表中未列的垂直建模痛点时，结合你的判断去 Blender Extensions 生态寻优（先核查开源免费协议与 5.x 兼容性），同样先征得用户同意再安装。

### 2. 按建模意图查免费 / 开源插件全表（做什么事 → 建议配什么插件）

| 你正在做什么事（工作意图与痛点） | 建议配齐的免费 / 开源插件（5.x 核验） | 为什么比纯手搓更省力 & Agent 配合要点 |
| :--- | :--- | :--- |
| **有机网格顺边、规整圆孔、松弛边流与手动重拓扑** | **`LoopTools`**、**`EdgeFlow`**、**`PolyTailor` / `PolyQuilt`**、**`Mio3 Flex`** | `LoopTools`（圆化/等距/松弛/桥接）与 `EdgeFlow`（按曲率顺边）均可由 Agent 直接调用非模态 Operator 极大减少手算坐标；`PolyTailor`/`PolyQuilt` 为人类前台手拓放大器。*注：4.2+ 起 `LoopTools` 已移出内置包至官方 Extensions。* |
| **风格化体块头发、发束与可逆发片工程** | **`HairMesh`** *(5.1+, GPL-3.0)* + **`Mio3 UV`** *(推荐成套配齐)* | **`HairMesh` 双向极其顺手**：Agent 可直接写出 `.hairmesh` JSON 并调用非模态 `import_project` → `convert` → `confirm_conversion` → `conversion_view(mode='BAKED')` 生成干净四边发片，且 100% 保留 Live 工程供人类 `Shift+Alt+H` 随时手调（详参 `ovm-head-face/references/hair-pipelines.md`）。因 `HairMesh` 默认零 UV，强建议成套启用 `Mio3 UV` 拉直竖向发片 UV。 |
| **UV 展开、对称叠排、纹素密度校准与节点编辑** | **`Mio3 UV`**、**`Texel Density Checker`**、**`Node Wrangler`** *(内置)* | `Mio3 UV` 一键竖直拉直发片/衣带并精确对称对齐；`Texel Density Checker` 防止全身不同部位贴图糊度割裂；`Node Wrangler` 加速材质排查。调用 UV 算子记得切 `IMAGE_EDITOR(ui_type='UV')` 上下文覆盖。 |
| **硬表面非破坏布尔/倒角、工业草图、光滑曲面放样与 CAD / 打印互通** | **`ND`** *(Non-Destructive，免费 Hard Ops 平替)*、**`Bool Tool`**、**`CAD Sketcher`**、**`Wanderer CAD`**、**`STEPper Reborn`** *(STEP 导模)*、**`SurfacePsycho`** *(可选，高阶 Class-A NURBS 曲面)*、**`3D Print Toolbox`**；外部可选独立 **`build123d`** | 非破坏切槽/倒角/镜像用 `ND` + `Bool Tool` 远胜手拼修改器；精密零件草图或外部工程图导入用 `CAD Sketcher` / `STEPper Reborn`；极高阶曲面放样可用 `SurfacePsycho`；3D 打印用 `3D Print Toolbox` 查壁厚与悬垂（**切忌盲按一键 `Make Manifold` 封死设计开口**）。`build123d` 仅走外部隔离 Python 环境，绝不污染 Blender 内置 Python。 |
| **骨骼绑定、权重清洁、弯姿修形与跨拓扑换装传权** | **`Rigify`** *(内置)*、**`EasyWeight`**、**`Pose Shape Keys`**、**`Mio3 Copy Weight`**、**`Vertex Group Assistant`**、**`Robust Weight Transfer`** | 权重孤岛排查、镜像整理、弯姿下直接雕形态键及给新服装跨拓扑传权效率远高于纯手刷。**安全提示**：用 `EasyWeight` 删空组前务必保护零权重结构父骨（如 `Foot`），或先走 `ovm-rig-perform/scripts/weight_hygiene.py`；跨拓扑传权前先锁服装专属物理骨组。 |
| **表情形态键、ARKit 面捕与 VRM / MMD 导出** | **`Shape Key Helper`**、**`ARKit Blendshape Helper`**、**`VRM Add-on for Blender`**、**`MMD Tools`** | 格式编解码与标准 52 键脚手架直接用插件省去重复建构。**避坑**：含驱动网格做 Apply 勿依赖 `Shape Key Helper`（5.x 会静默清空驱动，改用 `ovm-rig-perform/scripts/safe_apply_modifiers.py`）；VRM 绝不轻信自动骨映射，导出后必回读二进制 JSON；装了 `MMD Tools` 须防其 5.x Action `.fcurves` 垫片陷阱。 |
| **3D → 2D 实体裁片与缝纫电子打版** | **`ThundazZ`（Blender 4.x/5.x 适配版）** + Thomas Kole 原版 SVG 导出思路 | 兼顾 4.x/5.x 无 `bgl` 报错与缝份/牙口/编号导出（详参 `ovm-fabricate/references/3d-to-2d-sewing-patterning.md`）。 |

### 3. 明确排除清单、原生更稳项与用户已购商业插件边界

| 类别 | 具体插件 | 明确处理策略 |
| :--- | :--- | :--- |
| **已停更 / 转付费 / 5.x 损坏（移出免费推荐）** | **`Machin3tools`** *(免费版已下架转付费)*、**`Bsurfaces`** *(Blender 5.x 损坏)*、**`Cats`** *(5.3+ 停更且有假 `Ch` 口型键与误删父骨坑)* | 不再作为免费首选推荐：`Machin3tools` 仅当用户已购时尊重配合；多截面放样改走 5.3 原生 GN Loft / `HairMesh` / `SurfacePsycho`；`Cats` 功能由 `ovm-rig-perform/scripts/avatar_prep.py` 洁净替代。 |
| **拒纳为可选插件** | **`dsh-blender-plugin`** | 重耦合特定宿主 + Node ≥24.9 + 强排斥官方/社区双 MCP + 5.x 未全量验证且有机角色失效；绝不纳入可选插件表（其有价值的纯图形学思路已以零依赖方式融入 OVM 内置脚本）。 |
| **原生 `bpy` / OVM 脚本反倒更稳的微工具** | `F2`、`Mesh Align Plus`、`tinyCAD`、`Bake Shape Keys`、`Shape Keys+`、`Cablerator`、`JMesh Tools`、`BY-GEN` | 人类前台习惯用就随用户用；Agent 侧直接用原生 `bmesh` 或 OVM 脚本（如 `hardsurface_ops.py`）零版本过期与上下文脆性。 |
| **用户已购商业件（绝不主动推荐购买）** | `Hard Ops` / `Boxcutter`、`MESHmachine`、`DECALmachine`、`Quad Remesher`、`UVPackmaster 3`、`Auto-Rig Pro` | 探测到用户已装时在前台尊重配合。**无头崩溃告警**：实测 **`Hard Ops`、`GroupPro`、`PolyQuilt_Fork`** 在不带 `--factory-startup` 的 `blender -b` 启动时，因导入阶段调 `gpu.shader.from_builtin(...)` 抛出 **`SystemError`** 崩溃（ARP 弹窗亦在后台 segfault）；部分旧插件在 5.3+ 退出钩子还会因 `addon_utils.disable(..., refresh_handled=True)` 抛错或卡死线程——**一切后台命令务必加 `--factory-startup --disable-autoexec`**（同时省 ~8 秒启动耗时）。 |

---

## 四、Blender 4.x/5.x 实测高危雷区

### 1. 插件与数据安全 5 条高频血坑
1. **带驱动的网格应用修改器**：`Shape Key Helper` 等工具在 5.x 均复现过表面返回 `FINISHED` 却静默清空全部驱动目标（静止帧看不出）。执行前先将驱动定义快照到内存/JSON 并先原位保存（或通过 `safe_apply_modifiers.py` 校验），改后切到非静止帧验证驱动完好再 `undo_push`。
2. **算子抛错 ≠ 场景未改**：部分扩展（如 `Hard Ops`、`Shape Keys+`、`GroupPro`）抛异常前可能已留下半成品修改器或脏对象，报错后先检查清理，绝不盲目循环重试。
3. **动态探测替代硬编码私有路径**：调用任意插件前先验证扩展已启用与公开 Operator 存在、用 `scene_probe.py --bpy` 查真实参数签名，不依赖易变的私有子模块。
4. **显式上下文覆盖**：UV 算子须在 `IMAGE_EDITOR`（`ui_type='UV'`）下用 `temp_override`；视口算子须在 `VIEW_3D` + `WINDOW` 区域；不假定 MCP 回调自带活动视口。
5. **批量清理禁直跑原件**：`Cats` 一键 Fix、`EasyWeight` 清空组、`3D Print Toolbox` 一键 Make Manifold 会误删零权重结构父骨（如 `Foot`）或封死设计开边，一律先盘点再按白名单精准处理。

### 2. Blender 5.x（含 5.3/5.4+ 演进）核心 API 断代与资产陷阱速查（用 `scene_probe.py` 可随时实机核验）
- **渲染引擎名**：4.2–4.x 为 **`BLENDER_EEVEE_NEXT`**，5.0+ 已改回 **`BLENDER_EEVEE`**；`eevee.shadow_pool_size` 枚举上限 `'2048'`。
- **Principled BSDF v2 精确端口名（与 5.4+ 新着色节点）**：高光与材质槽名已全面 v2 化——**`Anisotropic`**（不是 `Anisotropic IOR Level`）、**`Specular IOR Level`**（不是 `Specular`）、**`Coat Weight` / `Coat Roughness`**（不是 `Clearcoat`）、**`Sheen Weight` / `Sheen Roughness` / `Sheen Tint`**、**`Subsurface Weight` / `Subsurface Scale`**、**`Transmission Weight`**、**`Emission Color` / `Emission Strength`**。Blender 5.4+ 引入 OpenPBR 等新着色节点时，严禁凭记忆猜端口名，一律先用 `scene_probe.py --describe-node <bl_idname>` 实测。
- **5.3+ 弃用预警（6.0 将移除）**：`Material.use_nodes` 与 `World.use_nodes` 在 5.3+ 已触发 `DeprecationWarning`——5.x 材质与世界默认自带 `node_tree`，读取请用 `mat.node_tree is not None`（仅 `< 5.0` 才写 `use_nodes`）；合成器在 5.0–5.x 过渡到 `scene.compositing_node_group`（5.3+ 仍有变动预警），写脚本前用 `scene_probe.py --bpy Scene` 复核。
- **网格与集合遍历**：5.2+ **`MeshEdge` 无 `.link_faces`**（查松边/边界边必须走 `bmesh`）；`bpy_prop_collection` **不支持步长切片**（如 `mesh.vertices[::2]` 会报错，须用 `foreach_get` 或索引步进）。
- **中文/多语种界面安全查找节点**：绝不写 `nodes["Principled BSDF"]`（中文界面叫 `"原理化 BSDF"` 会 `KeyError`），一律按 **`n.bl_idname == 'ShaderNodeBsdfPrincipled'`** 查找。
- **5.x 布尔、平滑与 Geometry Nodes**：布尔求解器 `'FAST'` 已移除，改用 **`'MANIFOLD'`** 或 **`'EXACT'`**（共面切割体须外探 ≥1mm）；`mesh.use_auto_smooth` 已移除，改用 `shade_auto_smooth` 或 `set_sharp_from_angle`；5.3 `NodesModifier` 移除 IDProperties 字典入口，改为 **`gn_mod.properties.inputs.<Name>.value`**；5.3 **`CurveToMesh` 须显式连 `InputRadius → Scale`**（且新增 **`Miter Scale = True`** 可消除硬表面 90° 拐角捏扁）；`ResampleCurve` / `SetCurveNormal` 的 `.mode` 已迁入菜单输入槽 **`inputs["Mode"].default_value`**（如 `"Count"` / `"Free"`）；**`SDFGridBoolean`** 在 `UNION`/`INTERSECT` 时使用多输入 **`inputs["Grid"]`**，`GridToMesh` 需将 `Threshold` 设为 `0.0`。
- **5.x 折痕层、自动重拓扑与 NURBS / `CURVES` 实测五坑**：
  1. **BMesh 折痕与倒角层**：`bm.edges.layers.crease` 已移除，须写浮点层 **`bm.edges.layers.float["crease_edge"]`**（倒角权重为 `bm.edges.layers.float["bevel_weight_edge"]`）；另实测 `quadriflow_remesh(use_preserve_sharp=True, preserve_attributes=True)` 在封闭网格上会丢失锐边（`out_sharp_preserved = 0`），保脊线须改走 `SubD + crease_edge + seam` 或材质/双瓣锁定路线。
  2. **Legacy `CURVE` / NURBS 四坑**：`bpy.data.curves.new(..., type='CURVE')` 默认 **`dimensions = '2D'`**（建 3D 曲线必显式设 `'3D'`）；`Bezier → NURBS` 会残留 **`use_bezier_u = True, use_endpoint_u = False`** 造成 4 点折角与挤出第 5/6/7 点吞点，须设为 **`use_bezier_u = False, use_endpoint_u = True`**；跨头顶/近 Z 轴曲线勿用默认 `Z_UP`（易 180° 翻转），改用 **`twist_mode = 'MINIMUM'`** 或 5.3 GN `SetCurveNormal(Mode='Free')`；曲线挂 `Shrinkwrap` 必开 **`use_apply_on_spline = True`**（否则先扫厚度再压成纸片），`bevel_object` 吃 `scale` 忽略 `location/rotation`，`use_fill_caps=True` 端盖未焊须配 `WELD`，自动 UV 沿曲线方向为横向 `U`（竖向发色须旋转 90°）。
  3. **Legacy `SURFACE` 放样 U↔V 转置**：`bpy.ops.curve.make_segment()` 放样后网格 **`U` 变为截面条数、`V` 变为单截面点数**（管状闭合放样须设 `use_endpoint_u=True, use_cyclic_u=False, use_cyclic_v=True, use_endpoint_v=False`，且要求各截面点数相等；异构截面统一改用 5.3 GN 多曲线放样）。
  4. **新版 `CURVES`（`hair_curves`）的 5.3.1 C++ `SIGSEGV` 与 `to_mesh()` 报错**：直接写 `hc.attributes["curve_type"] = 3` 会触发 5.3.1 C++ 段错误闪退，切样条类型请用 `bpy.ops.curves.curve_type_set(type='NURBS')` 或直接用 Legacy `CURVE` 宿主挂 GN；且 `eval_obj.to_mesh()` 在 `CURVES` 上抛 `RuntimeError`（Legacy `CURVE` + GN 正常），`CURVES` 转网格须用 `bpy.ops.object.convert(target='MESH')`。
- **5.x 分层动作防 `mmd_tools` 垫片陷阱**：某些插件垫片会给 5.x `Action` 注入假 `.fcurves` 属性（只暴露首槽），严禁用 `hasattr(act, "fcurves")` 判版本，应判 **`getattr(act, "layers", None)`** 并按 `fc.as_pointer()` 去重。
- **商业资产常见双隐坑（`scene_probe.py` 自动报警）**：
  1. **视口隐藏但渲染可见（`hide_viewport=True` / `hide_render=False`）**：大量 BOOTH/VRChat 成品工程默认把服装、头发、尾巴设为视口隐藏、仅渲染显示，导致前台窗口看不全角色或 `view_studio.py` 按视口取景切掉部件；开工先看 `scene_probe.py` 的 `visibility_mismatch` 汇总。
  2. **Cycles 默认卡 CPU 或 GPU 静默回退**：很多资产保存时 `scene.cycles.device = 'CPU'`（本机有 Metal/CUDA/OPTIX 却未启用），或设了 `'GPU'` 但偏好里 0 个非 CPU 设备勾选导致静默退回 CPU 变慢 ~7×；用 `scene_probe.py` 一眼识破并在确认有可用 GPU 时顺手切回 `'GPU'`。

## 现场精修与回读

先记录窗口、场景、视图层、模式、活动对象、帧和未保存状态。多个窗口打开同一文件时，再核对控制器值与用户刚改过的局部。只读探查和正式修改分开。变更前计算影响范围，校验网格点序、形态键和驱动目标。失败时恢复已写入的数据，成功后按一次操作留撤销点。

[在窗口中检查未保存的网格](../../ovm-review-tech/references/mesh-check-and-audit.md#在窗口中检查未保存的网格)后，再决定是否需要后台扫姿势。经授权保存后，在禁用自动执行的独立进程回读，核对实例来源、贴图、驱动错误和关键控制值。侧栏可能只在原会话注册，分别记录界面可用性和底层属性是否有效。
