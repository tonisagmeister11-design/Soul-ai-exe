# 视觉对照、多焦距审形、`--ref` 同框对比与 Draw-Over 回落（「术 · 让每次对照只回答一个问题」）

> **基本立场**：**客观几何检查通过**（`ovm-review-tech`）、**参考图视觉还原合格**（本技能）、**用户审美认可**是三件独立的事，必须分开报告，绝不能互相替代。

**目录**：[一、先固定基准与命名隔离](#一先固定基准与命名隔离) · [二、分阶段审形与 Blockout 四边面豁免](#二分阶段审形与-blockout-四边面豁免) · [三、多焦距审形与 `view_studio.py` 出图指南（含 `--ref` 同框对比）](#三多焦距审形与-view_studiopy-出图指南含---ref-同框对比) · [四、最小对照诊断表](#四最小对照诊断表) · [五、Draw-Over 批注与 `ovm-board` 落回控制笼](#五draw-over-批注与-ovm-board-落回控制笼) · [六、复查并做决定](#六复查并做决定)

---

## 一、先固定基准与命名隔离

每次做视觉对照前，先锁死以下对照基线，避免把“相机动了 / 光照变了 / 细分开了”误当成造型改好了：

- 记录当前**工程版本、场景名、相机类型与焦距（或正交尺度）、姿态/帧号、表情、曝光、层开关与细分级别**（跨轮改前/改后对照优先用 `view_studio.py --lock <上轮meta.json>` 锁死绝对同机位同尺度，避免自动取景把比例变化缩放抹平）；
- **全身看总基准，局部主动换锚点**：全身三视图等比对齐脚底、眼线与肩胯；进入局部精修时切换局部锚点（如改手先对齐腕口与掌心再看指尖与拇指比例），避免远端比例差异干扰局部判断；
- **固定已对视角轮廓，只改单一正交缺失维度**：若正面已像原设、但打光后侧面鼓包（如额发像两个包），锁住正面外轮廓不动，只收薄正交维度前后截面，再同机位拍原角度 + 暴露角度双验；
- **三渲二必测主灯响应**：NPR/赛璐璐角色须在锁姿势、机位、曝光下转动主灯——确认花纹保留且明暗交界随主灯真实移动，杜绝贴图画死阴影的假三渲二；
- 主图有歪头时，保留一张**同姿态视图**核对神韵，另用**中性正交视图**看对称结构；
- **大改前在单活体工作台留可逆基线**（常规迭代用原位 `ed.undo_push` + `PREVIEW_*` 形态键或隐藏备份对象，无需另存平行 `.blend` 副本；仅用户明确要求留分支快照时用 `save_as_mainfile(..., copy=True)`）；
- **原画、辅助图、真实模型视图分开命名**，避免新旧图混淆或把参考图误判成渲染图。

---

## 二、分阶段审形与 Blockout 四边面豁免

不同阶段的视觉验收重点截然不同，切忌拿成片拓扑标准卡死早期找形：

| 所处节点 | 视觉验收重点 | 客观拓扑脚本要求（`ovm-review-tech`） |
| :--- | :--- | :--- |
| **C1 · 形体与比例锁定**（低模 Blockout 或初版控制笼） | 只审**头身比、纯黑剪影可读性、灰泥面部转折与眼窝深度、正/侧/背体量、对齐原画的 3/4 主视角魅力**；确认头发占位与净头是否物理分离、有无透视木偶感 | **Blockout 阶段明确豁免四边面拓扑红线**——不对临时 Blockout 白模强卡 `check_quad_mesh.py`；若直接走渐进低密控制笼路线，可顺手做轻量自检 |
| **C2 · 净体拓扑定型**（清书全四边面） | 净头/净身正、斜、侧、顶、斜后多机位灰泥 + 线框对照原画与锁定白模模具，核对眼口、耳根、后脑发缘与关节走向 | 原位保存当前主工程后只读运行 **`ovm-review-tech` 的 `check_quad_mesh.py`** 清零非流形、翻面、退化与非法接缝 |
| **C3 · 服饰分层与动态** | 关闭遮罩与描边检查跨层穿插、接触区（领口/插袋/尾孔/鞋脚）以及静止、半程与极限动作剪影 | **必跑 `check_quad_mesh.py`**；涉及绑骨/权重/动态形变时配合 `ovm-review-tech` 跑 **`pose_audit.py`** |

---

## 三、多焦距审形与 `view_studio.py` 出图指南（含 `--ref` 同框对比）

### 1. 按用途选审形焦距（消除“正交萌、打印丑”与默认 50mm 肿鼻）

| 焦距 / 镜头 | 适用用途 | 为什么这样选 |
| :--- | :--- | :--- |
| **`ortho` 正交** | 仅用于对齐正/侧/背工程三视图线稿与 `ovm-board` 底对齐叠图 | 消除透视遮挡便于量坐标；**绝不可作 3D 打印 / 手办 / 角色魅力终审**（正交看着萌、实物常显怪） |
| **`50–85mm` 透视** | **人眼实看 & 3D 打印 / 手办 / 潮玩 / 武器终审** | 接近人类自然视距下的真实体量感与立体深度 |
| **`85–150mm` 长焦** | **二次元 / 风格化角色人像展示与灰泥特写** | 消除 50mm 广角造成的脸中心发肿、大鼻子与耳朵后缩 |
| **`200–300mm` 超长焦** | **雕塑与精修期比例核对** | 保留轻微自然立体纵深的同时把透视畸变降到极低 |

### 2. 用 `scripts/view_studio.py` 一键多焦距 / 多模式与 `--ref` 同框出图

本技能内置的 `scripts/view_studio.py` 零外部依赖（自动兼容 EEVEE 4.x `BLENDER_EEVEE_NEXT` / 5.x `BLENDER_EEVEE` 与 Workbench），内置迭代 NDC `fit_view` 精确取景防 3/4 切边、瞄空自诊断、前台非侵入 `GPUOffScreen` 离屏抓取（含 8×8 RGB 读回健康探针防坏帧）、链接副本安全 `parts_color` 分色 pass，以及无 `PIL`/`ffmpeg` 依赖的拼图与 **`--ref` 并排合成**。

常用 CLI 参数：
- `--ortho-align center|bottom`（默认 `center`）：正交模式（`--lens ortho`）下设为 `bottom` 时，将模型最低点（如脚底 `Z_min`）统一落于画面下沿固定极小留白（约 2% 画面高），并**自动开启跨水平正交视角（`front / back / side / left / right`）统一 `ortho_scale` 与竖直范围**，杜绝 A-Pose 正面宽于侧面导致正/侧图身高不一致，直接对齐 `ovm-board`「底对齐叠图 / 卷帘对比」；如需居中但仍锁跨视角同尺度，可单传 `--uniform-ortho-scale`；
- `--overlay-ref <view>=<path>`（可重复，如 `--overlay-ref front=design/front.png --overlay-ref side=design/side.png`；不带 `=` 时默认叠到首个视角）与 `--overlay-alpha <0..1>`（默认 `0.45`）：将渲染出的正交图（如 `wireframe` / `flat` / `clay`）与对应三视图单格按匹配对齐方式（`--ortho-align`）合成为 1:1 半透明叠图 `overlay_<view>.png`，供 Agent 与独立审图子 Agent 直接做像素级轮廓误差自检；
- `--ref <path>`（可重复，原生支持 PNG / JPG / WEBP，依赖 Blender 内置 `bpy.data.images.load`）：与 `--contact-sheet` 联用时，将一张或多张参考图 / 风格标杆图按**原始纵横比居中缩放 + 中性深灰留边**自动排布在拼图左列（与右侧渲染视角网格以细分隔线清晰隔开），直接服务同屏出戏测试（见 `aesthetic-critique-and-taste.md`）；
- `--lens` / `--focal`：焦距或正交（如 `50mm`、`85mm`、`120mm`、`300mm`、`ortho`，默认 `120mm`）；
- `--mode`：
  - `clay`：带清晰方向光与真实投影的中性灰泥（**上色前面部与大形必审模式**，专查表面光影结构表达出的物理起伏）；
  - `silhouette`：纯黑剪影（0.1 秒验外轮廓与负形）；
  - `flat`：无光照平色（光头验骨与基础色块轮廓）；
  - `red_gloss`：红漆高光（审曲面反光连续性与硬表面法线折痕）；
  - `parts_color`：确定性逐件分色（多件装配 / 分层服饰 / 链接副本隔离检视）；
  - `wireframe`：线框叠加（审布线密度、环流与极点分布）；
  - `material`：当前工程材质效果。
- `--visibility auto|render|viewport|all`：网格取景可见性策略（`auto` 后台默认按 `render`、前台按 `viewport`，专治商业资产 `hide_viewport=True / hide_render=False` 导致漏框配件的问题）；
- `--views`：逗号分隔机位（如 `front,three_quarter,side,back,left,top,back_three_quarter`）；
- `--frames <list>`：可选逗号分隔动画帧号（如 `--frames 1,61,150`），在同一套取景尺度下连拍多个关键帧；脚本会自动清理并复原时间轴 `timeline_markers` 相机绑定、`use_sequencer`、`use_border` 与 `use_compositing` 防劫持渲染；
- `--lock <prev_meta.json>`：复用上一轮 `view_studio.py --out` 生成的 JSON 里的精确相机位置、焦点与尺度，确保跨轮改前/改后对比像素级同机位无漂移；
- `--object <name>`（可重复）：仅决定取景框计算范围（如单查头部或手腕特写），**渲染时保留其余物体的真实遮挡**防隐藏穿模；
- `--res`、`--margin`、`--out-dir`、`--contact-sheet`、`--backend auto|offscreen|opengl|render`、`--out`、`--force`。

```sh
# 1. 同屏出戏对照（单参考或双锚【设定图 + 风格标杆图】并排左列 + 右侧 120mm 灰泥 4 视角）
blender -b --factory-startup --disable-autoexec model.blend \
  --python-exit-code 1 --python <ovm-review-aesthetic>/scripts/view_studio.py \
  -- --lens 120mm --mode clay --visibility auto \
     --views front,three_quarter,side,back \
     --ref design/ref.webp --ref design/style_benchmark.webp \
     --out-dir work/views --contact-sheet work/views/sheet_clay_vs_ref.png \
     --out work/views/meta_clay.json

# 2. 单查头部灰泥特写同框对照（剥色查五官立体度、防光滑蛋壳+悬浮贴片）
blender -b --factory-startup --disable-autoexec model.blend \
  --python-exit-code 1 --python <ovm-review-aesthetic>/scripts/view_studio.py \
  -- --object Head --lens 120mm --mode clay \
     --views front,three_quarter,side,top \
     --ref design/ref_face.png \
     --out-dir work/views_head --contact-sheet work/views_head/head_clay_vs_ref.png

# 3. 严格复刻三视图：跨视角统一尺度的底对齐正交图 + 线框/模型 1:1 半透明叠图自检（直供 ovm-board 底对齐叠图与审图子 Agent）
blender -b --factory-startup --disable-autoexec model.blend \
  --python-exit-code 1 --python <ovm-review-aesthetic>/scripts/view_studio.py \
  -- --lens ortho --ortho-align bottom --mode wireframe \
     --views front,side,back \
     --overlay-ref front=design/front.png --overlay-ref side=design/side.png \
     --overlay-alpha 0.45 \
     --out-dir work/views_ortho --contact-sheet work/views_ortho/sheet_ortho.png \
     --out work/views_ortho/meta_ortho.json

# 4. 无 --ref 纯多视角拼图 / 轮廓剪影 / 红漆法线验光 / 多件分色 / 线框 / 材质核查
#    --mode silhouette   |   --mode red_gloss   |   --mode parts_color   |   --mode wireframe   |   --mode material
```

---

## 四、最小对照诊断表

| 怀疑的部位 | 最小对照 | 看到偏差后先查 |
| --- | --- | --- |
| 像另一个角色 | 同姿态缩略图、净头正面、斜侧 | 睑峰、虹膜截断与鼻口层次。锁眼球后试睑缘 |
| 头型扁或耳根拧 | 去毛去镜的侧、顶、斜后白模和底笼 | 中线与旁侧截面、耳根两边的面宽和转折分布 |
| 俯视后脑显尖，正面已经够宽 | [中线与左右斜边](../../ovm-head-face/references/rear-profile.md)的净头和开毛投影（需量化时调用 `ovm-review-tech` 的 `rear_profile.py`） | 三处发缘分别落在哪束毛上，斜后看内层是否跟得上 |
| 发束或镜腿挡眼 | 同镜头净头 → 只加眼镜 → 依次加额发和颊毛 | 第一处遮住眼角、眉斑或条纹的部件 |
| 衣服运动时破面 | 去遮罩的静止、半程、目标和返回姿势 | 身体、内层、外层分对检查，找第一次接触 |
| 局部改动带坏整脸 | 前后版同角度叠看，再比较保护区 | 相机漂移、镜像、衰减范围、形态键和附件根部 |

---

## 五、Draw-Over 批注与 `ovm-board` 落回控制笼

### 1. 向 `ovm-board` 推图与读取用户批注路径

- **推图口径（`board.py patch`）**：用 `view_studio.py --lens ortho --ortho-align bottom --mode flat`（未上色或需无影纯灰时亦可配 `clay` / `wireframe`）挂接正/侧/背**同尺度底对齐纯正交对照图**（脚底统一落于画面下沿固定极小留白、跨视角等高），让用户在浏览器里一键与原画「底对齐叠图 / 卷帘对比」；同时附 **1 张对齐原画视角的 3/4 透视主图**（按需补纯黑剪影图）防止正交失神韵。
- **承接用户反馈文件**：用户在 `ovm-board` 上画笔涂鸦轮廓（**`board/sketch_*.png`**，Draw-Over / 赤入れ）或打红标批注（**`board/feedback.md`** / **`board/feedback.json`**）后，将 2D 涂改落回对应底笼顶点与截面，改后用**同一机位**重新出图复验。

### 2. 批注落回控制笼的四步纪律

1. **先复现批注所在的视图和版本**：把笔迹分成 **「指出位置」「画目标剪影」「提示方向」** 三种。圈住的区域通常只用于定位，**不能按圈本身切孔**；目标线在模型外时，沿同一视角找原剪影的对应高度或弧长。
2. **射线命中回溯（严禁求值面号冒充底笼面号）**：有射线命中就记对象、世界位置、法线和相邻标志。世界点乘对象世界矩阵的逆（`matrix_world.inverted()`）得到局部点。求值网格可能经过细分、姿势或几何节点，局部坐标仍属于变形后的表面。**禁止直接把求值三角形编号当底笼面号。** 必须用同姿态的低模、稳定顶点映射或对应截面找回原始区域，并排除反面和邻近附件。
3. **屏幕线只约束投影，深度须换角度验证**：先在视平面移动轮廓，深度由另一个角度验证。侧面向里收可能要改 `Y`，顶视收窄多影响 `X`；斜视无法独立确定两者。没有可靠投影矩阵时用轮廓标志手动定位。
4. **锁保护区、可归零试改与正式验证**：锁住不应变化的点。先做局部小幅试改，保留能归零的形态键（如 `PREVIEW_*`）或坐标差。若用户要求非对称，别镜像另一侧。确认提交到基础网格后，**撤掉重复的预览偏移，再测真正的保存版本**。

---

## 六、复查并做决定

修改落回控制笼后，完整走一遍复查闭环再下结论：

1. **多视角验证深度**：先在批注原角度看一遍，再转到能暴露深度的相邻角度复看。
2. **三层同时检查**：同时检查**底笼**、**一级细分**与**最终可见层**，防止把折痕或塌陷藏在细分或外层饰品后面。
3. **表情渐进复测**：表情试**半闭再全闭**、**微张再单侧笑**（避免只测中立或只测极端端点）。
4. **动作全行程 + 动态介质自适应**：动作试**端点、半程和复位**；审视连续动作过渡时，具备**原生视频理解能力**则优先渲染短动态视频直接分析（一眼看出跳变、弹性与瞬时穿帮），不具备原生视频能力则将连续过渡帧与改前/改后对比拼成**自适应图矩阵**整批读入（按清晰度自由决定行列，不固化矩阵尺寸）；**异常只在半程出现时，用二分法定位首次失败区间**。
5. **装配回环测试**：涉及可拆装部件或换装接口时，多做一次**卸下和装回**（验证接缝、对齐与约束不丢）。
6. **写一行可复验记录**：把观察、保护区、操作、结果与未测项写清，例如：
   > 「右耳后缘在侧后白模有连续三格扭斜。保留眼眶和耳轮，沿切向重排耳背两排。斜后折线减弱，正面眼角未移动。尚未测大幅转耳。」
7. **三项结论分开汇报**：客观结构检查（见 `ovm-review-tech`）、参考图视觉还原度与用户主观认可必须分开说明。
