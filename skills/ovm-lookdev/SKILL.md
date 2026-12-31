---
name: ovm-lookdev
description: 跨品类 Blender 材质、着色、UV 贴图、灯光与渲染（LookDev）工艺。涵盖二次元赛璐璐/NPR/Live3D 2D 感、次世代 NPR×PBR 混合、写实 PBR、毛绒/皮肤/潮玩搪胶/极端纯黑白毛色、自定义法线与面部 SDF、彩色描边、UV 策略、棚拍打光、色彩管理（AgX/Khronos PBR Neutral/Standard）及 Blender 4.2+/5.x EEVEE/Cycles 实机避坑。适用于角色、生物、兽人、道具、机甲装甲与手办潮玩。
---

# 材质、光影、UV 贴图与渲染 LookDev (`ovm-lookdev`)

**材质与打光不是建模结束后的“涂漆收尾”，而是与几何同生共死的光学契约。** 本技能面向全品类 3D 资产（二次元、Kemono/福瑞、写实 PBR、潮玩手办、硬表面机甲、道具与 Live3D 实时形象），帮助你把参考图里的质感、色彩呼吸与空间氛围诚实地翻译进 Blender 视口与目标运行时。

## 1. LookDev 之「道」：四条跨风格底层定律

### 1.1 光学契约必须与几何频率匹配
- **赛璐璐硬阶不能留写实碎皱，PBR 光照不能留无骨蛋壳**：
  - 在硬边二分阴影下，任何多余的写实微凹凸都会被放大成锯齿黑噪；
  - 在写实 PBR 强光下，缺乏骨点转折、倒角宽度节奏与表面微差的平滑蛋壳会立刻沦为廉价塑料。
- **跨风格融合绝不做 50% + 50% 线性平均**：
  - 将清爽 NPR 面部与高精 PBR 服装、皮革、金属装备融于一画时，必须执行**分区规则域**（核心面部死守一套自洽光影；衣甲释放 PBR 厚度与粗糙度对比，但将写实微噪点压低 **30%–40%**、倒角与饰件尺度放大 `1.3×–1.8×` 对齐频率）；
  - 用**头发各向异性 + 柔焦皮肤暖边 + 双侧轮廓光**架设过渡桥；先立 **“头 + 领口/一截袖子”小样** 确认火候再铺开全身。

### 1.2 色彩与打光是放大器，绝不是遮羞布
- **先过灰泥形体关，再早挂目标光影（Viewport-First WYSIWYG）**：
  - 大比例、剪影与体块先通过 `ovm-review-aesthetic` 灰泥审形把关；
  - 一旦大形立住进入细化，**尽早把目标着色器、描边与基础棚灯挂进实时视口边调形边验光**，避免在写实灰模下盲雕数小时，套上赛璐璐材质瞬间全炸脏影。
- **严禁“氛围诈骗”**：绝不用重 Bloom 泛光、极暗逆光、重暗角或后期滤镜遮掩穿模、塌形、法线波纹或脏拓扑；任何炫目打光都必须先在**素灰泥、红漆高光 Matcap 与中性低对比光**下站得住脚。

### 1.3 跨材质粗糙度与明度节奏统一全局世界观
- **守住深色明度锚点**：深色头发、领口与配件是托起全画面的明度框架——提亮画面靠提升固有色清澈度与暗部色相偏移（暖桃/冷紫），**绝不靠猛抬全局补光（Fill Light）把深色锚点洗白成粉灰绿塑料**，也不让白色高光截断吃掉体积。
- **拆开共享高光槽 & 全身一致契约**：
  - 显式拉开 **吸光丝绒毛皮 × 哑光织物 × 半哑皮革 × 拉丝金属 × 湿亮角膜/肉球/漆皮** 五档粗糙度阶梯，彻底告别默认 `0.5` 塑料膜；
  - 2D 感与风格化质感是**全身视觉契约**——颈部、锁骨、胸腹、四肢与裙摆的阴影边界软硬、暗部色纯度、高光克制与描边细度必须与面部同频，杜绝「头 2D / 身 3D」割裂。

### 1.4 三角推演、防盲视与反局部补丁纪律
- **必须三角推演（用户设计/风格参考 × 当前实机视口 × `references/`）**：
  - 绝不忽略 `references/` 凭直觉盲写节点、硬猜 Principled v2 端口或踩进 Blender 5.x 静默断代陷阱；
  - **文档里的流派配方、色带手法与避坑条目永远只是举例，绝非全部艺术边界**：画面首先得在人眼里**看着舒服、自然、有呼吸感与美感**，再谈风格特效；严防加载 Skill 后陷入盲视，务必主动调动你自身的绘画、摄影、色彩与影视打光世界知识，去推理眼前作品独特的艺术美学表达，并检查文档根本没提过的光影/材质违和；
  - **绝不把“贴图/脚本 0 报错”或“物理参数正确”等同于画面好看**——视觉吸引力永远以多角度多光影下的实际观感为准。
- **反局部补丁（四层根因排查链）**：遇到画面发灰、脏黑、色偏或塑料感时，**严禁先给单个材质乱拉自发光或胡调饱和度打补丁**，必须按以下顺序定位首次偏差层：
  1. **色彩管理**：核查 `view_transform`（`AgX` 主动去饱和易洗灰二次元色、`Khronos PBR Neutral` 兼顾准色与高光、`Standard` 1:1 忠实原画但强光易截断）；
  2. **灯光对比与补光比例**：检查全局补光是否洗塌深色锚点、或漫射过平吃掉大体积；
  3. **跨材质 Roughness / 法线 / SSAO**：检查平涂面部是否误开默认 SSAO、自定义法线是否污染口腔/鼻腔/硬甲、曲面布尔是否误套 `Weighted Normal`；
  4. **单材质与贴图微调**：全局光学基准稳固后再动单材质色带、SSS、Coat 或贴图；**任何全局改光或换色彩管理后，必回中性光与多角度（0°/45°/90°/背光）复核极深/极浅色区与眼神亮度**。

---

## 2. 风格光谱速判与开工前 5 步校准

| 目标画风坐标 | 几何与 UV 频率要求 | 核心光影与材质杠杆 | 色彩管理首选 | 头号翻车陷阱 |
| :--- | :--- | :--- | :--- | :--- |
| **纯 Unlit / 极简 2D 赛璐璐** | 最低有效光滑弧线 + 拉直矩形条带 UV | 70% 手绘 Albedo + 30% 硬色带/SDF + 彩色细描边 | `Standard`（严格控光防截断） | 硬雕碎皱变锯齿黑噪；误开 SSAO 糊鼻翼 |
| **Live3D / 日系透明感** | 完整球顶发壳 + 悬浮腮红/睫毛微片 | 暖桃交界彩边（Terminator Boost）+ 刘海透眉 + 果冻眼 | `Standard` 或 `Khronos PBR Neutral` | 「头 2D / 身 3D」割裂；暗场眼瞳发黑发死 |
| **次世代 NPR × PBR 混合** | 面部净面 + 衣甲加宽倒角（`1.3×–1.8×`） | 分区规则域 + 噪点衰减 30–40% + 各向异性发桥接 | `Khronos PBR Neutral` | 50/50 线性平均（脸上堆毛孔或死白脸焊写实衣） |
| **写实 PBR / 潮玩 GK / 生物** | 清晰骨点/分件缝 + 4-in-1 烘焙硬边 | 五档 Roughness/Metallic/Coat/Sheen/SSS 反差 | `AgX`（强光电影）或 `Khronos`（准色商品） | 全场统一 0.5 塑料光；纯黑闷死/纯白过曝 |

**开工前 5 步实机校准**：
1. **定画风坐标与承载运行时**：对齐上表坐标与目标端（Blender EEVEE/Cycles、VRM `MToon`、Unity/VRChat/Warudo `lilToon`/`NiloToon`/`Poiyomi`、UE5/Godot 或实体涂装）。
2. **先查色彩管理、引擎名与真实 GPU**：对照原画前核对 `view_transform`；脚本适配 EEVEE（4.x `'BLENDER_EEVEE_NEXT'` / 5.x `'BLENDER_EEVEE'`）；先跑 `ovm-core` 的 `scene_probe.py` 抓 Cycles 静默 CPU 回退与 `hide_viewport != hide_render` 隐藏漏件。
3. **锁定审图长焦焦距**：角色/生物/潮玩 LookDev 一律用 **`85–150mm`**（手办可用 `150–300mm`）窄 FOV 长焦，摒弃默认 `50mm` 鱼眼鼓脸；配合 `view_studio.py` 固定机位做前后对照。
4. **前置规划材质槽、透明队列与 UV 架构**：先定主吸光/主反光/发光锚点与单网格眼部槽序或 Stencil 层级，再定 UV 策略（单图集 / 拉直条带 / UDIM / Trim Sheet / 破对称岛）。
5. **动态自省 Blender 5.x 节点与 API**：一律按 `n.bl_idname` 查着色节点（防中文 UI `KeyError`），遇到 Principled BSDF v2 / OpenPBR 或 5.x 合成器端口，先跑 `scene_probe.py --describe-node <bl_idname>` 实测绝不盲猜。

---

## 3. 意图驱动路由（4 份专项参考，按需 1 跳直达）

| 当前意图 / 遇到的问题 | 专项参考文档（1 跳直达） |
| :--- | :--- |
| 终末地式 NPR×PBR 非线性融合、深色明度锚点避坑、Blender 4.2+/5.x 面部 SDF 360° 公式、单网格眼槽序修复、穹顶法线头发透光、RGB 三灯/5.3 逐灯画笔与微观画风配方 | [references/lookdev-npr-pbr-hybrid.md](references/lookdev-npr-pbr-hybrid.md) |
| 纯黑/纯白极端毛色破平、六向毛发与皮肤落地路线、毛绒/潮玩搪胶/二次元肌/湿润黏膜/国风玉金/拉丝金属的 Roughness/Coat/Sheen/SSS 实操阶梯与哑光×亮光反差 | [references/fur-skin-and-color-extremes.md](references/fur-skin-and-color-extremes.md) |
| Live3D 与手绘级 2D 感全栈：6 条感知极轴、自定义法线传递与强制豁免区、面部 SDF、反面壳/GP 描边与零宽豁免、抗脏灰色带与禁 SSAO、2D 眼发着色、Z 轴晶格压平及 MToon/lilToon/NiloToon/Poiyomi 契约 | [references/npr-live3d-and-2d-feel.md](references/npr-live3d-and-2d-feel.md) |
| UV 架构选型（图集/拉直条带/UDIM/Trim/破对称）、4-in-1 硬边烘焙与 Nyquist/Mip 卫生、头发各向异性 Detail Normal、曲面布尔法线、四套棚拍校验灯、AgX/Khronos/Standard 色彩管理与 Blender 4.2+/5.x 渲染暗坑 | [references/uv-textures-and-blender5-render.md](references/uv-textures-and-blender5-render.md) |

---

## 4. 高频 LookDev 故障速判与跨运行时诚实边界

| 高频画面症状 | 首次排查根因（反局部补丁） | 精准动作与跳转 |
| :--- | :--- | :--- |
| **CSP/PS 手绘贴图在视口发灰、发橘或变暗** | 默认 `AgX` 主动对高饱和色去饱和卷曲，或 `_ORM`/法线误设 `sRGB` | 核色先切 `Standard`（纯 2D）或 `Khronos PBR Neutral`（混合/PBR）；数据图强制 `Non-Color` |
| **深色头发/外套被提亮后变成粉灰绿塑料** | 全局猛抬 Fill Light 补光 + 过宽各向异性泛白高光洗塌深色锚点 | 收敛补光比例、提固有色清澈度与暗部色偏，拆分 5 档粗糙度并加竖纹 Detail Normal |
| **单网格眼影糊死瞳孔，或脸颊鼻翼冒脏灰** | 4.2+ EEVEE 将无透明节点的 `Blended` 优化回 Z-Buffer；或误开默认面部 SSAO | 插 `Mix Shader(Transparent, Main, Fac=Value(1.000))` 锁槽序；平涂二次元面禁默认 SSAO |
| **曲面装甲切孔加 `Weighted Normal` 黑斑更重** | `Weighted Normal` 仅适用于平直硬面，在曲面上强行拉平法线反恶化误差 | 复制切前完好光滑壳挂 `Data Transfer (CUSTOM_NORMAL, max_distance)` 压回 `<1°` |
| **纯黑毛色闷死一团 / 纯白毛色过曝变纸片** | 缺色相过渡与缝隙体积，或强主光把白色高光直接截断 | 纯黑加暖桃腮红/暖金 Rim 或自发光锚点；纯白压冷蓝灰 Crevice AO 并收窄主光 |

- **Blender → 实时引擎诚实边界**：
  - Blender 独享的 `Shader to RGB`、RGB 三灯信号总线、合成器滤镜、未应用的活体 `Data Transfer` 与复杂程序节点**无法随 FBX/GLB 原样搬入 Unity/UE/Warudo**；
  - Blender 侧聚焦交付**干净 UV、烘焙贴图、DirectX/OpenGL 法线绿通道手性核对、平滑描边法线、`COL0` 顶点色与材质槽分区**；目标端需用 `MToon` / `lilToon` / `NiloToon` / `Poiyomi` 或 UE 材质实例重建的部分须在交付单中明示。

```sh
# 1) LookDev 前置探测（GPU/可见性/Principled v2 或 OpenPBR 动态端口自省）
blender --factory-startup --disable-autoexec -b asset.blend --python-exit-code 1 \
  --python <ovm-core>/scripts/scene_probe.py -- --describe-node ShaderNodeBsdfPrincipled --out work/probe.json

# 2) 贴图法线单位化、通道隔离与 Nyquist 频宽门禁（联动 ovm-review-tech）
python3 <ovm-review-tech>/scripts/check_maps.py \
  --normal textures/char_N.png --nyquist-res 2048 --tiling 4 --repeats 32 --out work/maps.json
```

---

## 5. 四环境验光闭环与多技能协作边界

1. **四环境交叉验光**：里程碑交付前依次经过 **① 素灰泥/中性棚灯**（大体积无遮羞）→ **② 红漆高光 Matcap**（专抓曲面法线波纹与布尔 pinching）→ **③ 标准三点光 + 轮廓光**（深浅锚点与粗糙度反差）→ **④ 中性 HDRI 与目标暗场/氛围光**（跨光照不脏、眼瞳不死）。
2. **与配套技能分工**：
   - **环境与只读自省**：双 MCP 连接、`scene_probe.py`（节点/GPU/可见性）与 `view_studio.py` 同机位定妆照见 [ovm-core](../ovm-core/SKILL.md)。
   - **上游几何与形体**：有机头面与口鼻腔见 [ovm-head-face](../ovm-head-face/SKILL.md)；躯干、手足肉球与服装见 [ovm-body-wardrobe](../ovm-body-wardrobe/SKILL.md)；原生四边面拓扑见 [ovm-poly-topology](../ovm-poly-topology/SKILL.md)；硬表面装甲与武器倒角见 [ovm-hardsurface](../ovm-hardsurface/SKILL.md)。
   - **双验收与下游绑定**：灰泥形体与审美把关见 [ovm-review-aesthetic](../ovm-review-aesthetic/SKILL.md)；贴图 PNG/单位切线法线/通道隔离/Nyquist 防摩尔纹校验（`check_maps.py`）与技术门禁见 [ovm-review-tech](../ovm-review-tech/SKILL.md)；活体穹顶法线绑头骨、单网格眼部表情与 VRChat/VRM/Warudo/UE5 交接见 [ovm-rig-perform](../ovm-rig-perform/SKILL.md)。
