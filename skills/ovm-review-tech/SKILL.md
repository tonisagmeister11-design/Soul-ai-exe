---
name: ovm-review-tech
description: 3D 模型定量工程体检与系统性技术审计（四边面拓扑与布线极点、非流形/翻面/自交、后脑轮廓、骨骼枢轴与权重反局部补丁回归、多帧形变与依赖环、法线贴图、硬表面间隙、3D 打印壁厚悬垂与电子打版拉伸）。用于净体/绑骨/导出里程碑技术门禁与故障排查；不替代视觉审美判断（quantitative 3D technical & engineering QA）。
---

# 定量体检与系统性工程审计（`ovm-review-tech` · 「术 × 客观与系统验收」）

本技能负责 3D 资产的**客观工程验收与系统性技术诊断**：用 8 个零依赖只读脚本拦截肉眼极易漏看的确定性硬雷，再配合线框、骨骼轴向、权重热图与多姿态动态回放，守住自动化数字覆盖不到的整套工程质量。

## 一、核心立场与四大工程铁律

1. **技术全绿 = `0%` 审美证明力（永远三栏分报）**
   - 零非流形、全四边面、零依赖环只说明资产工程可跑，**绝不证明模型好看、神似原画或造型和谐**。
   - 任何里程碑交付永远三栏分开汇报：**① 技术审计结论（本技能）** / **② 视觉审美结论（`ovm-review-aesthetic`）** / **③ 用户认可与未测项**。
2. **脚本排硬雷 + 肉眼查系统工程**
   - 脚本擅长抓确定性几何与管线硬伤（非流形、闭合壳法线翻面、同岛自交、依赖环、刚体漂移、法线单位长度界、打印薄壁/悬垂、纸样过拉伸）；
   - **脚本全绿绝不等于布线优雅、骨轴对位或权重顺滑！** 每次工程验收都必须配合肉眼审查**布线环流与极点落位、骨骼力学枢轴与局部轴向、权重热图过渡平滑度、多姿态连续回放**与场景暗坑。
3. **反局部补丁铁律（Anti-Local-Patch Whole-System Integrity）**
   - 严禁为凑过单一测试帧或掩盖单处穿模打“局部硬糊权重 / 巨型矫正键 / 乱切三角 / `Solidify` 糊裂缝 / 偷偷缩减动作幅度”等拆东墙补西墙补丁；
   - 所有工程修复必须沿 **① 拓扑环流 → ② 骨骼枢轴与辅助骨 → ③ 基础蒙皮权重渐变与归一 → ④ 有限范围矫正键** 由深到浅溯源，改完后强制跑**正交动作回归五件套**。
4. **诚实三态（`pass / fail / degraded`）与无头盲区自觉**
   - 未传 `--require-pass` / `--strict-exit` 时，退出码 `0` 只代表脚本跑完测量，绝不等于验收通过；任何隐藏未求值、超 BVH/三角预算、单帧跳过动态漂移或 `--disable-autoexec` 令驱动失效都必须诚实标 `degraded` 或写入 `untested`。
   - 同步人工补齐 4 类脚本盲区：**渲染级细分差异、被排除集合、未实现实例、其他场景**；**开放壳整壳翻面可能零局部绕序报警**，必须手动开视口 `Face Orientation` 检查；求值三角面号绝不可反查当底笼面号。

## 二、Tier 0 / 1 / 2 节奏与四栏结案结构

| 档位 | 适用时机 | 做什么 | 明确不做什么 |
| :--- | :--- | :--- | :--- |
| **Tier 0 · 实时微调** | 拉轮廓、试比例/倒角/表情强弱 | 前台直改（末尾 `ed.undo_push`）与视觉反馈 | 不分叉副本；不跑重型批检脚本 |
| **Tier 1 · 局部快检** | 拓扑拼接、一轮权重、新表情组或切孔 | 前台秒级内存自检（非流形/翻面/孤岛/单帧弯姿），2–3 行汇报 | 不启重型后台批检；无异常不铺陈 |
| **Tier 2 · 里程碑闸门** | 锁净体（C2）、服饰动态（C3）、绑骨收尾、交付导出 | 切回物体模式（`OBJECT`）并原位保存当前主 `.blend` → 后台只读跑对应专项脚本 `--out work/*.json` → 肉眼系统复核 | **Blockout 期豁免四边面红线**；绝不把 `degraded` 或跳过伪装成 `pass`；无需另造平行 `.blend` 副本 |

**里程碑结案四栏极简结构**：
- **`verdict`**：脚本三态结论与视觉审美、用户主观认可严格分栏；
- **`evidence`**：被检对象、相机焦距/细分级、采样帧或测试姿势、以及落盘的 `work/*.json` 报告路径；
- **`failures / fixes`**：实测问题清单、根因层级与修后前后对比；
- **`untested`**：未测动作、因 `--disable-autoexec` 失效的自定义驱动、外部引擎未回读项及 4 类无头盲区核验状态。

## 三、非自动化系统工程审查视野（以下为常见举例，绝非上限！）

> **防审计盲视**：脚本和下方列出的维度都只是常见高发雷区举例，绝不是工程隐患的全部范围——请主动调动你对三维管线、解剖力学、实时引擎与渲染器的全部工程世界知识，去检查文档和脚本都没点名、但在当前 `.blend` 与动态实测里真实存在的技术问题。

- **布线与极点**：开线框 + 一级细分，核查眼眶/口周/关节压缩展开主环是否顺应形变轴；极点须藏于低形变缓面，绝不丢在眼睑、唇缘、鼻尖或镜面高光主曲面上；拒绝局部死加密与大片拉长畸变四边面。
- **骨骼枢轴与轴向**：开骨架 `In Front` + `Axes`，按当前物种（人型/趾行/四足/羽翼/机甲）核对肩/肘/腕/胯/膝/踝/颌/耳根/尾根真实力学中心与链上 Roll 轴统一性，杜绝硬甲软弯与 Driver 读自身形变 `.dimensions` 依赖环。
- **权重与「正交动作回归五件套」**：开权重热图排查孤立硬斑点、对侧泄露与巨型矫正键掩盖烂底权；改任一动作后必测：
  1. **回中立态**（零残留偏移与基形完好）；
  2. **目标动作半程 + 极限**（半程异常用二分法夹定位）；
  3. **相反方向动作**（抬臂↔垂臂/后伸、屈肘↔伸直、握拳↔摊掌、微笑↔闭嘴/张口）；
  4. **至少 1 个正交轴/复合动作**（前举→测侧举+内外旋+斜举过头；低头→测转头+耸肩）；
  5. **相邻未改部位与跨层附件**（关 `Mask` 遮罩，底笼与最终细分各查一次）。
- **场景与管线隐患**：核对商业资产 `hide_viewport` vs `hide_render` 分歧集合、Cycles GPU 退化 CPU、负缩放（应用缩放后立刻重算外法线）、描边/缩裹/法线传递修改器未排除口鼻内腔，以及外源/日文形态键左右命名反写实测。

## 四、快速无头体检命令（只读检查，绝不写回或分叉主工程）

把 `<ovm-review-tech>` 替换为本技能目录（仓库内 `skills/ovm-review-tech`，安装后 `.agents/skills/ovm-review-tech` 或 `~/.agents/skills/ovm-review-tech`），`model.blend` 替换为**切回物体模式（`OBJECT`）并原位保存**后的当前工作主工程（脚本均为只读，绝不改动或另存 `.blend`）。体检前确认待检对象在当前视图层可见；统一推荐 `--out work/<report>.json` 落盘再读以防 Blender 启动横幅污染 stdout。若已连双 MCP，可同步用 MCP 聚焦对象、切线框与 `Face Orientation` 辅助肉眼排查：

```sh
# 1. 有机四边网格 / 控制笼三态体检（门禁追加 --require-pass；严格闭合/全四边追加 --strict-closed --strict-quads）
blender -b --factory-startup --disable-autoexec model.blend \
  --python-exit-code 1 --python <ovm-review-tech>/scripts/check_quad_mesh.py \
  -- --out work/quad_mesh.json

# 2. 多帧形变、滑步、刚体漂移与 C++ Depsgraph 依赖环体检（须传 >=2 帧，首帧为中立基线）
blender -b --factory-startup --disable-autoexec model.blend \
  --python-exit-code 1 --python <ovm-review-tech>/scripts/pose_audit.py \
  -- --object "Body" --frames 1 12 24 --mirror X --contacts --check-cycles --out work/pose_audit.json

# 3. 切线法线图、通道防篡改与 Nyquist 抗混叠校验（纯 Python 3.9+，无需 Blender）
python3 <ovm-review-tech>/scripts/check_maps.py \
  --normal export/char_normal.png --nyquist-res 2048 --tiling 4 --repeats 64 \
  --out work/maps_report.json --require-pass

# 4. 专项场景直达（硬表面间隙 / 3D 打印 / 电子打版 / 后脑轮廓 / 离线 11 项自标定）
#    --python <ovm-review-tech>/scripts/check_hardsurface.py -- --rules work/clearance.json --out work/hs.json
#    --python <ovm-review-tech>/scripts/check_print_mesh.py  -- --min-wall-mm 1.5 --overhang-angle 45 --out work/print.json
#    --python <ovm-review-tech>/scripts/check_pattern_mesh.py -- --stretch-warn-pct 5 --stretch-fail-pct 8 --out work/pat.json
#    --python <ovm-review-tech>/scripts/rear_profile.py -- --skin "Head" --hair "Crown" --x -0.08 0 0.08 --out work/rear.json
#    --python <ovm-review-tech>/scripts/test_quad_mesh.py
```

## 五、单跳参考指南（3 份）

| 当前审计任务 | 单跳直达参考文档 |
| :--- | :--- |
| Tier 0–2 节奏、预期设定、4 类回读盲区、`check_quad_mesh.py` 全信号定位、开放壳手查、`Solidify` 掩缝警告、底笼/细分配合与 4 项回归姿势 | [references/mesh-check-and-audit.md](references/mesh-check-and-audit.md) |
| **非自动化系统工程审查**：布线环流与极点肉眼审计、骨骼枢轴与局部轴向、权重质量与反局部补丁五件套正交回归、场景管线隐患排查 | [references/systemic-rig-and-wireframe-audit.md](references/systemic-rig-and-wireframe-audit.md) |
| 6 套专项审计脚本的完整 CLI 参数、定量阈值与边界（`pose_audit`、`check_hardsurface`、`check_maps`、`check_print_mesh`、`check_pattern_mesh`、`rear_profile`）及缺陷注入自标定 | [references/domain-audits-routing.md](references/domain-audits-routing.md) |

## 六、全套 8 个零依赖只读审计脚本总表

| 交付范式 / 校验对象 | 单跳脚本路径 | 核心检测边界与门禁 |
| :--- | :--- | :--- |
| **有机四边控制笼与求值网格** | [scripts/check_quad_mesh.py](scripts/check_quad_mesh.py) | `cage` + `evaluated` 双层拓扑、逐闭合壳法线（含 3 轴嵌套空腔豁免）、同岛/跨岛 BVH 自交分栏、负缩放、三态结论 |
| **四边网审计器缺陷注入自标定** | [scripts/test_quad_mesh.py](scripts/test_quad_mesh.py) | 离线 11 项合成标定：健康基线/反法线描边壳 0 假阳性 + 逐类注入缺陷必真 `fail`（拒认 `degraded`/`error` 冒充） |
| **俯视后脑头壳与发束轮廓** | [scripts/rear_profile.py](scripts/rear_profile.py) | 世界 XY 平面 `+Y` 极值包络对比（区分净头壳 vs 形成后脑轮廓的实际发束对象） |
| **贴图格式、切线法线与抗混叠** | [scripts/check_maps.py](scripts/check_maps.py) | 纯 Python PNG 8-bit 校验、法线单位长度界 `\|‖n‖−1\| ≤ √3/255+1e-6` 与 `B<127` 负 Z、通道防火墙、Nyquist `≥4 px/周期` |
| **绑骨、权重、多帧形变与依赖环** | [scripts/pose_audit.py](scripts/pose_audit.py) | 权重归一/孤岛/对称泄露、多帧边长应变、脚掌滑步区间、单骨刚体漂移 `≤1e-3`、C++ Depsgraph 依赖环、5.x 分层 Action |
| **硬表面曲面、布尔与多件间隙** | [scripts/check_hardsurface.py](scripts/check_hardsurface.py) | 豁免合法平直 N-gon；查成对间隙 `min_mm` vs `allow_overlap`、内部埋面、曲 N-gon、自定义/锐边法线与同/跨岛互穿 |
| **3D 打印水密实体与工艺公差** | [scripts/check_print_mesh.py](scripts/check_print_mesh.py) | 毫米单位 `scale_length=0.001`、绝对水密、3 轴嵌套空腔豁免、反向对壁法线壁厚（`1.2/1.5 mm`）、`45°` 悬垂与贴床排外 |
| **3D→2D 物理缝纫打版纸样** | [scripts/check_pattern_mesh.py](scripts/check_pattern_mesh.py) | 物理毫米解析面积/角度拉伸（`>5%` 预警、`>8%` 强制省道）、岛比例漂移、Seam 一致性、2D SAT 裁片重叠与镜像毛向 |
| **需要视觉审美、风格还原、灰泥魅力或冷眼美学复核时** | — | 切换或并行加载 `ovm-review-aesthetic` |
