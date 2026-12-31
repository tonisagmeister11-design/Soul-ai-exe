# 规格单模板、多题材工程视图提示词蓝图与分级验收

**目录**：[一、轻量规格单模板（`design/spec.md`）](#一轻量规格单模板designspecmd) · [二、冷启动收敛、核色准备与三条开放推进路线](#二冷启动收敛核色准备与三条开放推进路线) · [三、五类 3D 工程视图提示词蓝图](#三五类-3d-工程视图提示词蓝图) · [四、L1 / L2 分级验收与早止损纪律](#四l1--l2-分级验收与早止损纪律)

---

## 一、轻量规格单模板（`design/spec.md`）

写入 `design/spec.md`（可作为 `filePath` 便签卡片挂在 `board/workspace.json` 自由区）。只填当前资产需要的项，全部用**可肉眼核验的视觉事实**表述，避免空泛形容词：

```markdown
# Reference & Modeling Spec · <角色 / 机娘 / 武器或资产名>

## 1. Locked Identity（核心身份与造型锁定）
- 资产类别与主体特征：...（角色物种/构造原型，或机娘/武器/道具功能骨架）
- 配色层级（60-30-10 主/辅/点缀，附看板核定 HEX）：...
- 关键花纹/分色边界（精确到解剖或结构分区与左右）：...
- 关键结构计数与朝向（发髻/角耳位置、手指/脚趾数、掌垫/鞋底，或武器对称/非对称操作件）：...
- 特殊肢体与嵌合接口（义肢起止边界、翅根/尾根穿出孔、发光核心壳壁、装配件挂点）：...
- 核心神态/质感锚点（眼型倾角、上睑截断、瞳色、倒角宽窄与哑亮材质反差）：...
- 核心服饰分层或装备重点（仅记易丢重点与需理性化降噪处，细部以原图为准）：...

## 2. Target 3D Feel, Style, Paradigm & Proportion（目标风格、质感、交付范式与比例）
- 最终用途、交付范式与目标渲染风格：...（如 VRChat 实时直播三渲二 NPR / 二游赛璐璐 / 半写实 PBR / 离线渲染 / 3D 打印 / 电子打版，对应 P1–P4 交付范式；直接决定脸部块面、发片分层、倒角与材质反差、面数及接口策略）
- 头身比/尺幅与体态：...（如 5.0H 柔化兽足；或武器全长/握柄尺幅；打印目标高度 mm）
- 跨比例/跨风格转译与降噪约定（与原图一致则写「按原图保持」）：
  - 不可动身份锚点：...
  - 有意识调整/简化/理性化降噪项：...

## 3. Resolved Gaps, Source of Truth & Reference Roles（盲区、主次与参考分工）
- **最优先之正（Source of Truth）**：如「神态、花纹与细部以原立绘为正；比例、厚度与背面结构以正交参考/白模为辅」
- [已确认] 背面、后领/脱外套内层与穿出接口（后脑/耳背/角耳错位/尾孔/翅根/武器另一侧）：...
- [已确认] 遮挡层之下与截面厚度（刀刃/机匣/外甲内构/衣摆内层）：...
- [已确认] 侧面深度、外轮廓与站姿/支撑重心：...
- [已确认] 对称与非对称部位（按资产自身解剖左右标注）：...
- [可改推断] 暂按合理结构补全、可在白模期随时调整的项：...
- [参考分工]（多参考或混合路线时填写）：谁控体形/比例、谁控脸型/表面质感、谁控花纹/装备

## 4. Route & Sheet Contract（推进路线与工程口径）
- 选定路线：L1 白模够用即放行 / L2 完整设定定稿（含分层内页） / 混合白模先行（Blockout-First）
- 视图与姿态：正交无透视、A-Pose（双臂外展 30–45°，双脚平落同一水平地线；武器/道具水平对齐）
- 光照与去噪：平光/软漫反射、无强投影与炫光遮挡结构线、纯中性灰/浅灰底、无多余文字水印
- 左右约定：所有“左/右”均指角色或装备自身解剖左右，非画面左右
```

---

## 二、冷启动收敛、核色准备与三条开放推进路线

### 1. 冷启动收敛、核色与锚图准备
1. **冷启动收敛（模糊想法 / 零散参考）**：
   - 先在对话里 1–2 轮摸清用途、目标渲染风格与大致气质；若描述模糊，主动结合搜索、识图或风格词表把模糊词落成 **2–3 个具象可对比方向**（必要时附极简 SVG 剪影/花纹草图或生图概念锚图），绝不连续多轮发开放式问卷。
   - 收敛出文字共识或 1–2 张锚图/草图后，写入 `design/spec.md` 并按需上看板进入下一步。
2. **需要核色或多图可视对照时，启用唯一增量看板（`ovm-board`）**：
   - 写入 `board/workspace.json`（原图路径 + `(x, y)` 取色针 + `"hex":"auto"` + 3–6 条聚焦 `checks`，**`annotations` 留空**），默认启动 `board.py serve`；**不要手改模板 HTML，不要花钱让生图模型画色卡，也不要把带文字表格的色卡截图塞回生图模型防版面污染**。
3. **干净锚图裁切与喂图克制**：若原图带有多格拼板、文字注解或色卡条，先裁出**单主体、无文字、长边 ≥1024px**的干净锚图存进 `design/`；单次生图优先 1 张主锚图 + 文字主控（多图仅在职责明确分离时附编号角色）。
4. **编译委托与开放工具兼容**：将下方蓝图中的具体视觉事实填入，再按 `ovm-imgen` 对应后端（GPT-Image-2.6 / Nano Banana 3）的原生参数与保存约束（如 `size`、aspect ratio、keep clause、reference role exclusions）完成编译与交付；若环境使用其他生图/矢量工具或本地生图管线，保持同样的工程视图口径与正交约束转译即可。

### 2. 三条开放推进路线对照（按需组合，不写死单一流水线）

| 路线 | 适用场景 | 放行门槛与核心策略 |
| :--- | :--- | :--- |
| **路线 1 · L1 白模够用即放行（建模推荐默认）** | 已有单张立绘、目标是尽快做出高质量 3D 模型 | **只要头身比、正/侧/背大剪影、背面盲区逻辑与左右非对称归属成立即放行进 Blender**。原立绘已画清的局部小错（如侧视多画 1 指、腰包少一条带子、小扣件走形、花纹略简）直接记录在 `design/spec.md`「以原立绘为准」，不反复抽卡浪费轮次 |
| **路线 2 · L2 完整工程三视图定稿** | 用户明确希望先打磨出完整 2D 工程设定存档、商业分层内页或立绘清晰易直出 | 默认一步直出正/侧/背；若透视残留、头身比严重漂移或反复翻反，降级两步法（先正交正面锚图再出三视图）或**分视角单出**；要求五官/花纹/指趾/服饰装备跨视图完整一致 |
| **路线 3 · 混合白模先行（Blockout-First）** | 兽人/异形/机娘/精密武器/跨画风转译生图反复漂移、仅有强透视单图、或已有外部体形/脸型参考图 | 自由组合 **多参考职责解耦 + 可选 SVG 蓝图 + 3D 白模先行 → 渲染反哺 Paint-Over**（详见 `blockout-hybrid.md`）：先在 Blender 搭低面 `*_Blockout_Ref` 在看板确认大形与 3/4 魅力，再把锁定比例的正/侧/背白模正交渲染图喂给生图模型做高一致性 Paint-Over 细化 |

---

## 三、五类 3D 工程视图提示词蓝图

以下蓝图均为可自由裁改的模块化英文骨架（具体细节用 `design/spec.md` 与原图实证填充，严禁照抄括号占位符）：

### 1. 角色标准正交三视图（Character Turnaround · L1 / L2）

```text
3D modeling orthographic character turnaround sheet with three aligned full-body views side by side:
(left) exact 0-degree front view, (center) exact 90-degree left-profile side view facing left,
(right) exact 180-degree back view.
Reference role: Image 1 provides character identity, facial expression feel, 60-30-10 color palette,
markings, hairstyle, and costume details; ignore Image 1's perspective angle, dynamic pose, and background.
Proportion & pose: [X.X]-head-tall proportion (crown excluding ears/horns to chin = 1H), neutral symmetric A-pose
(arms relaxed downward at ~35-40 degrees away from torso with clear underarm gap, palms facing inward,
fingers naturally separated and clearly countable, legs straight shoulder-width apart, feet flat on the same horizontal ground line).
Strict orthographic alignment: zero perspective distortion, zero foreshortening; crown, eye line, chin,
shoulders, waist, crotch, knees, and soles align across identical horizontal levels in all three views.
Identity & anatomy lock: [species/face planes/muzzle depth], [ear/horn placement], [marking map by anatomical left/right],
[exact finger/toe count], [asymmetric details locked to anatomical Left vs Right across front/side/back].
Back & blind-spot resolution: [back hair structure, collar wrap, tail/wing exit port, rear straps].
Rendering: [target surface feel — e.g., crisp flat anime colors with clean linework / soft stylized matte shading with subtle material contrast],
flat even shadowless studio diffuse lighting, solid neutral light-gray background (#E6E6E6).
No dramatic cast shadows, no perspective camera, no text labels, no color swatches, no watermarks.
```

### 2. 脱外套内层态 + 掀后发后领 & 多套换装图（Inner Layer / Back-Collar / Multi-Outfit）

```text
Orthographic reference continuation sheet strictly matching the locked master body in Image 1.
Preserve Image 1's exact head-to-body ratio, facial features, body silhouette, A-pose geometry,
horizontal landmark alignment, and flat ground line.
Mode A (Stripped inner layer & hair-lifted back view):
Show aligned front, 90-degree side, and 180-degree back views with ONLY the outer [coat/cape/jacket] removed
to reveal the fitted inner [shirt/bodysuit/harness/straps], seam lines, and waist/tail-port attachment clearly.
Include one clean upper-back inset view on the far right with the long back hair lifted/removed to expose
the rear collar construction, shoulder strap closure, and [wing/horn/ear root] attachment.
Mode B (Multi-outfit variant, use instead of Mode A when swapping outfits):
Replace ONLY the outfit with [Outfit B description from Image 2 / spec], keeping head, face, hair, body build,
pose, heel-to-ground alignment, and neutral lighting identical to Image 1.
Flat shadowless diffuse lighting on solid neutral light-gray background. No extra text or watermarks.
```

### 3. 机娘 / 赛博硬表面分缝工程图（Mecha-Girl / Cybernetic Orthographic Sheet）

```text
Orthographic 3D production turnaround sheet of the mecha-girl / cybernetic character from Image 1:
aligned exact front, 90-degree side, and 180-degree back views in neutral A-pose on a flat horizontal ground line.
Zone separation: preserve the clean, low-noise stylized face and hair feel of Image 1;
render armor and cybernetic limbs with crisp structural clarity—distinct curved outer armor plates
separated by clean anatomical panel seams (following clavicle, deltoid, waist, thigh, and knee lines)
over recessed dark matte mechanical inner-frame joints (drum hinges, ball joints, pistons, clearance notches).
Surface & rationalization: rationalize any vague or tangled concept lines into clean, believable functional parts
with clear physical thickness, explicit bio-mech transition rings, and clean matte-vs-gloss contrast without
harsh specular glare hiding seam geometry.
Flat even studio diffuse lighting, zero perspective distortion, solid neutral mid-light gray background (#DEDEDE).
No extra text, no HUD clutter, no watermarks.
```

### 4. 武器与硬表面道具多视图（Weapon / Prop Orthographic Multi-View）

```text
Orthographic 3D modeling engineering turnaround sheet of the [weapon / prop] from Image 1,
arranged cleanly on a solid neutral light-gray background (#E4E4E4) with strict orthographic alignment and zero perspective:
- Top row: exact Left-side profile and exact Right-side profile (explicitly showing asymmetric controls:
  [ejection port, charging handle, safety switch, straps/charms on their exact sides]).
- Bottom row: exact Top view (showing true receiver/blade width), exact Front muzzle/tip view,
  exact Rear stock/pommel view, and one clean cross-section thickness inset of the [blade/barrel/grip].
Design discipline: keep the functional silhouette immediately recognizable; rationalize any noisy lines into
named mechanical or decorative components; preserve the intended bevel-width material feel
([razor-tight machined steel bevels / clean molded toy wide rounded bevels / ornate sculpted crest filigree mounted as distinct pieces]).
Keep grip thickness realistic for [human hand / furry paw] clearance.
Flat even shadowless diffuse lighting, crisp edges, no dramatic reflections, no text callouts or watermarks.
```

### 5. 3D 打印 / 手办 / 潮玩与兽装参考图（3D Print / Figurine / Fursuit Sheet）

```text
3D-printable production reference sheet based on Image 1, arranged on a solid neutral gray background (#E2E2E2):
- Left 3 panels: strictly aligned orthographic front, 90-degree side, and 180-degree back views on a flat ground line.
- Far-right panel: one natural 3/4 view rendered as if seen through a 50-85mm camera lens to verify real-world
  physical volume and silhouette appeal (catching proportion defects hidden by flat orthographic projection).
Printability & physical craft: translate all hair clumps, ribbons, ears, claws, and garment hems into solid,
physically thick, printable volumes with zero paper-thin sheets or floating detached wisps;
show clear physical standing balance (grounded feet / solid tail or base contact) and clean color-block
parting boundaries suitable for multi-part assembly or multi-color printing.
Preserve the intended tactile bevel and matte/gloss finish cues without harsh cast shadows. No text or watermarks.
```

---

## 四、L1 / L2 分级验收与早止损纪律

自检时必须同时核对 **「原图（逐区对照）+ 对话上下文 + `design/spec.md`」**：

### 1. L1 必过底线（满足即可放行进 Blender 起白模）
- **跨视图水平齐平**：头顶（不含竖耳/高帽）/ 眼线 / 下巴 / 肩 / 腰 / 胯 / 膝 / 脚底（或武器枪管轴线/握柄底端）基本齐平，无严重透视歪斜。
- **解剖左右闭环**：单侧肩甲、斜挎带、交领、抛壳窗、义肢、耳饰在正/侧/背中的**资产自身左右**完全自洽，无镜像翻反。
- **背面与盲区可建模**：后脑、后领、尾孔/翅根、被遮内层与关键截面有明确三维体积方案，无死黑强影糊住关键接缝。

### 2. L2 追查项（仅完整定稿三视图或 Paint-Over 细化时严卡；L1 允许记入 `spec.md` 跳过重绘）
- **身份与花纹**：神态气场、60-30-10 配色层级、斑纹/渐变边界忠于原图。
- **服饰与装配细节**：领口、袖型、腰包扣具、裙纱分层、鞋靴、织带绕背、外甲分缝与武器挂载完整自洽。
- **高频硬伤**：逐视图核对手指与脚趾数量、正/背视掌心与手背朝向、特殊肢体/嵌合装备交界环，以及硬表面是否存在 AI 糊状无效碎线。

### 3. 停顿确认、增量看板与 2 轮止损
- **每版必停 + 增量补丁**：用 `board.py patch board/workspace.json work/patch.json --project-dir .` 把新图追加到 `Z=0` 主轴右侧，把 3–6 条关键发现写入带 `anchor` 的 `checks`（**绝不预填 `annotations`**），确认 `serve` 运行并在对话中给出本地链接（不加 `--open`）等待反馈。
- **先复述再重绘**：收到看板反馈（`board/feedback.md` / `feedback.json` / `sketch_*.png`）或对话意见后，先简短复述改动清单获确认再动笔。
- **局部定向修，大错早止损**：L1 下原图已清晰的小细节直接记入 `design/spec.md` 放行；L2 下大形正确则基于 Master 局部单点修补；**若 2D 生图连续 2 轮仍结构漂移或越修越糊，立刻建议切换白模先行路线（先 3D 锁形再反哺 Paint-Over）**。
