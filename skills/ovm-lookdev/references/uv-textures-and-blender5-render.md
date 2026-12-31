# UV 贴图策略、打光校验与 Blender 4.2+/5.x 渲染着色工程避坑

> **工程底线**：贴图清晰度靠的是**UV 利用率与频段纪律**，而非盲堆 4K/8K 噪点；好灯光放大好形体，炫灯光遮蔽坏拓扑；而 Blender 4.2+/5.x 在引擎名、Principled BSDF v2 插座、Cycles GPU 回退、合成器与色彩管理（`AgX` vs `Khronos PBR Neutral` vs `Standard`）上的静默变化，随时会让一个正确的美术意图在视口里彻底走样。

---

## 1. 按目标选型 UV 与贴图策略

### 1.1 五大 UV 架构决策表

| UV 策略 | 适用资产与目标 | 核心实操纪律 |
| :--- | :--- | :--- |
| **1. 手绘单一图集（Hand-Painted Atlas）** | 二次元/Live3D/风格化独立游戏（如 1 张 4K 主图 + 独立控制图，或 1K 配件 / 2K 头身配比） | 前脸展为**无中缝单一连续对称 UV 岛**（中轴 `U=0.5`，切缝藏发际线/耳后/下颌底）以兼容 SDF 与精绘；面部/眼部可主动分配 `1.5×–2.5×` 纹素密度 |
| **2. 色带 / 拉直矩形条带 UV（Gradient Strips / `UV Squares`）** | 风格化头发、假辫子、飘带、赛璐璐衣物与像素级内描边 | 将发片、辫瓣与衣物 UV **拉直成横平竖直、朝向完全一致的矩形条带**：一张纵向渐变即可染出“深根→柔中→亮尾”与连贯天使环；横平竖直 UV 绘硬边色块与内墨线在 5cm 近景仍无锯齿 |
| **3. UDIM 多象限（Multi-Tile `1001+`）** | 3A PBR 影视/特写资产、高精度写实角色与重装多部件 | 按头、躯干、服装、装备拆分多象限保持统一高纹素密度，避免强行塞进单张 8K 贴图爆显存 |
| **4. 装饰条带与浮件烘焙（Trim Sheets & Floaters）** | 硬表面、机甲、武器、盔甲重复纹样/铆钉/散热格栅/铭文 | 破剪影大件做真实 3D 几何；贴面浅浮雕与工业微件走 **Trim Sheet 或高模浮件（Floaters）烘焙法线/AO/高度**，绝不在光滑大曲面上硬挖几十个孔毁拓扑 |
| **5. 对称重叠 vs 主动破对称（Symmetry Breaking）** | 全品类通用省纹素策略 | 肢体、手足、对称饰件可镜像叠加 UV 翻倍纹素密度（烘焙时将镜像半边整体偏移 `U + 1.0` 防烘焙重叠脏斑）；**伤疤、非对称兽斑/花纹、异色瞳（Heterochromia）、胸徽文字、单边战损**必须单独拆开独立 UV 岛 |

### 1.2 硬边烘焙、纹素密度、Mip/Bleed 与贴图合规校验
1. **4-in-1 硬边同步法则（低高模法线烘焙必守）**：低模上任何需要尖锐转折的硬边，必须**同步赋予** `Bevel Weight` + `Crease = 1.0` + `Mark Sharp` + **`Mark UV Seam`**——硬着色边不切 UV 缝，烘焙法线必现黑边接缝！
2. **纹素密度与 Mipmap Padding（防渗黑）**：常规部件先执行 `Average Island Scale`（人脸/眼神主视觉区按需加权）；UV 岛间距与贴图边缘外扩（Bleed / Margin）至少留 **`4–8px`（1K/2K）** 或 **`8–16px`（4K）**，否则拉远切 Mipmap 时背景黑边会渗进模型接缝。
3. **贴图分辨率克制与通道规范**：
   - 游戏工业实证（如《漫威争锋》460+ 张贴图统计）：约 **65% 为 `1024×1024`**（配件/鞋/遮罩）、**28% 为 `2048×2048`**（头/躯干/核心衣）、仅 **~4% 为 `4096`**；
   - **法线贴图绿通道手性**：DirectX 规范（UE5 / 多数商业游戏 `_N`）为 **`-Y`**，导入 Blender（OpenGL **`+Y`**）预览必须反转绿通道（或在 Image Texture 后分离 RGB 将 G 做 `1 - G`）；
   - **通道打包常见约定**：`_ORM`（`R=AO, G=Roughness, B=Metallic`，图像色彩空间必设 **`Non-Color`**，严禁误用 `sRGB` 导致金属与粗糙度非线性畸变！），风格化资产常额外配 `_S`（高光阶跃/染色图）、`_E`（自发光）与毛发 `AN/AO/ID/M` 套件。
4. **贴图自动化技术体检**：贴图与法线交付前，统一运行 `ovm-review-tech` 下的 `check_maps.py`，自动核验 PNG IHDR/位深、8-bit 单位切线法线界限（`|‖n‖ - 1| ≤ √3/255`）、负 Z 反法线（`B < 127`）、改图通道隔离防火墙，以及 **Nyquist 纹素频宽校验（每周期像素 `≥ 4.0px`）** 防止中远景细织纹起摩尔纹。

---

## 2. 毛发各向异性、切线流与跨材质反差纪律

### 2.1 实体风格化头发去塑料感（各向异性 + Detail Normal）
仅仅在平滑发束上开启 `Anisotropic`，高光会像涂清漆的塑料管一样直挺呆板。一线稳定配方（Pavel Drabkin / Riot 风格实证）：
1. **统一发丝切线方向（二选一）**：
   - *无 Flow Map 轻量法*：将所有发束 UV 彻底拉直为同向矩形条带（全朝下/全朝上）；
   - *UV 无关自由法*：绘制 **Flow Map（Anisotropic Direction Map）** 引导高光绕过 UV 接缝；
2. **叠加纵向竖纹 Detail Normal Map（灵魂步骤）**：沿发丝方向叠加一张宽窄错落、轻微模糊的平行竖条 Detail Normal（程序化可用 `Cells` / 噪点解锁比例强行纵向拉长如 `Scale X ≈ 4.2, Y ≈ 0.04` 再微模糊；复杂卷发沿路径手绘），瞬间将呆板高光带打散成丝滑手绘波纹。

### 2.2 杜绝全场统一塑料反光 & 曲面布尔法线物理
- **打破默认塑料膜**：严禁全角色保留 Principled BSDF 默认 `Roughness 0.5 / Specular 0.5`；明确区分吸光丝绒毛皮（`0.78–0.95` + `Sheen`）、哑光布料（`0.80–0.92`）、半哑皮革（`0.38–0.55`）、拉丝金属（`Metallic 0.85–1.0, Roughness 0.20–0.38`）与湿亮角膜/肉球/漆皮（`0.02–0.18` + `Coat`），具体参数见 `fur-skin-and-color-extremes.md`。
- **Metallic 二值铁律**：除氧化过渡/镀膜等极少数特例外，金属度非 `0` 即 `0.85–1.0`；金属的层次靠 **Roughness 变化（凹缝藏灰高粗、棱角磨损低粗）+ 清晰倒角宽边**，不靠半吊子 `0.4` 灰金属。
- **曲面切孔法线物理（证伪万能 `Weighted Normal`）**：
  - 平直硬表面走 `Shade Smooth → Smooth by Angle (GN) → Weighted Normal`；
  - **曲面装甲/头盔/圆筒切孔严禁直接套 `Weighted Normal`**（Blender 5.3.1 实测峰值法线角误差反而从 `32.97°` 恶化至 `39.65°`！），必须复制保留未切割前的完好光滑曲面壳，挂载 **`Data Transfer (CUSTOM_NORMAL, POLYINTERP_NEAREST, max_distance)`** 将误差压至 `0.65°`（仅作用外曲壳，自动屏蔽切口内壁与倒角）。

---

## 3. 棚拍打光与 LookDev 校验体系

> **双向警句：烂光能毁掉顶级模型，炫光能藏住低级错误。** 严禁用过曝 Bloom、极暗逆光或厚重滤镜遮盖穿模、塌形或法线破洞；也绝不在单一默认灰光下误判深色与风格化材质。

### 3.1 四套校验灯光与各自职责（防单一视角盲视）

| 校验环境 | 专查什么 | 盲区与避坑提醒 |
| :--- | :--- | :--- |
| **1. 素灰泥 / 中性棚灯（Clay + Neutral）** | 大体积、剪影比例、块面转折（先过 `ovm-review-aesthetic` 形体关） | **哑光灰模会掩盖 70% 的曲面法线波纹**；不能替代高光与材质验收 |
| **2. 红漆高光质检（Glossy Red / Car-Paint Matcap）** | 硬表面曲面切孔 pinching、有机脸颊/额头微凹坑与接缝折痕 | 只看曲面平滑度，不反映色彩与风格化阴影节奏 |
| **3. 标准 3 点光 + 双侧轮廓光（Key + Restrained Fill + Rim/Kicker）** | 角色立体层次、剪影与背景分离、深浅毛色锚点是否稳住 | **头号踩坑**：为了画面亮而猛抬全局 Fill Light 会把深色头发洗成粉灰绿塑料，同时把白色衣领高光冲平——提亮靠调固有色清澈度与暗部色偏，补光务必克制 |
| **4. 中性低对比 HDRI vs 戏剧/夜景光** | 中性 HDRI 校准真实 PBR Albedo/Roughness 关系；戏剧/暗场光验暗部不脏灰、纯黑/纯白毛色不糊、眼瞳亮度不死 | 切忌一上来就靠高对比暖冷强戏剧光“氛围诈骗”，必须切回中性 HDRI 与多角度旋转复查 |

### 3.2 镜头焦距与同机位取证
- 角色/生物审形与 LookDev 定妆统一采用 **`85–150mm`** 窄 FOV 长焦（避开 Blender 默认 `50mm` 近拍鱼眼鼓脸）；实体手办/潮玩对比可拉至 **`150–300mm`**；
- 多轮 LookDev 对比固定同一机位、焦距与曝光（配合 `ovm-core` 的 `view_studio.py`），确保看到的变化来自真实材质/灯光改进而非换角度错觉。

---

## 4. Blender 4.2+/5.x 渲染、着色器与色彩管理工程暗坑

### 4.1 色彩管理三选一（AgX vs Khronos PBR Neutral vs Standard）——最高频色偏元凶！

> 调材质与对照原画前，**第一步先查 `scene.view_settings.view_transform` 与 `look`**！在不知道当前 View Transform 的情况下瞎拉贴图饱和度或改灯光强度，只会越调越脏。

| View Transform | 光学行为与真实影响 | 最佳适用场景 | 致命踩坑与防线 |
| :--- | :--- | :--- | :--- |
| **`AgX`** *(Blender 4.0+ 默认)* | 高亮与高饱和色自动向暖/白平滑卷曲并**主动去饱和**，模拟真实电影胶片高光过曝过渡 | 写实 PBR、Cycles 电影级强光/高动态范围（HDR）场景、金属/玻璃焦散 | **二次元/手绘贴图头号坑**：把 CSP/PS 里画好的明快糖果色、荧光粉/青、清透粉肤**直接洗灰发橘**！若强行在 AgX 下拉爆贴图饱和度来对抗，一导进 Unity/Warudo 全炸成荧光毒色 |
| **`Khronos PBR Neutral`** *(Blender 4.2+)* | 面向电商、产品与游戏 PBR 资产校色：中低亮区几乎 **1:1 零色偏、零去饱和**，仅在极高光段柔和压缩防截断 | **PBR 贴图核色、潮玩/手办/商品展示、NPR × PBR 混合资产**（兼顾高饱和固有色准度与高光不爆） | 极端电影强爆光镜头不如 AgX 有胶片卷曲感，但作为通用 LookDev 校色基准最诚实 |
| **`Standard`** | 零色调映射、**1:1 绝对忠实还原 sRGB 原画与手绘 Albedo 色值** | **纯 Unlit 手绘、高纯度赛璐璐/Live3D 2D 感、对齐原画色卡** | 场景里灯光或 Emission 稍强就会在亮部发生**生硬 RGB 通道截断（死白/脏黄块）**！用 `Standard` 时必须严格克制灯光与发光强度，把高光留给受控色带或克制合成器 Glare |

### 4.2 Blender 4.2+/5.x（含 5.3/5.4+ 及 6.0 过渡）实测 API 与渲染陷阱总表

1. **EEVEE 跨版本引擎名**：Blender `4.2–4.x` 为 **`'BLENDER_EEVEE_NEXT'`**，Blender **`5.0+`** 回调为 **`'BLENDER_EEVEE'`**；写脚本必须按 `bpy.app.version` 或枚举自省动态切换，绝不写死旧名。
2. **Cycles 静默回退 CPU 陷阱（7× 性能黑洞）**：
   - 大量外部/商业 `.blend` 存盘为 `scene.cycles.device = 'CPU'`，或者虽写了 `'GPU'` 却在 `preferences.addons['cycles'].preferences` 下勾选了 **0 块** `CUDA / OPTIX / METAL / HIP / ONEAPI` 设备，导致 Cycles 无报错静默回退 CPU 慢 7 倍；
   - 切勿盲改用户偏好！先用 `ovm-core` 的 `scene_probe.py` 无副作用快照探测真实可用 GPU 设备，确认已启用后再设 `scene.cycles.device = 'GPU'`。
3. **Principled BSDF v2 / 5.4+ OpenPBR 端口动态自省（禁盲猜槽名 & 防中文 UI 报错）**：
   - 绝不按显示名 `"Principled BSDF"` 查找节点（中文界面直接抛 `KeyError`），一律按 **`n.bl_idname == 'ShaderNodeBsdfPrincipled'`** 查找；
   - Principled BSDF v2 精确端口名：**`Specular IOR Level`**（非 `Specular`）、**`Coat Weight`**（非 `Clearcoat`）、**`Sheen Weight`**（非 `Sheen`）、**`Subsurface Weight`**（非 `Subsurface`）、**`Transmission Weight`**（非 `Transmission`）、**`Anisotropic`**（绝非 `Anisotropic IOR Level`）；
   - 面对 Blender 5.4+ 新着色节点（如 **OpenPBR Surface**）或任何不确定端口的节点，一律先跑 `scene_probe.py --describe-node <bl_idname>` 在临时 scratch node tree 中零副作用读出全部真实 input/output socket 名与类型。
4. **Blender 5.x → 6.0 过渡期破坏性 API 迁移**：
   - **`Material.use_nodes` / `World.use_nodes`**：5.3+ 写入触发 `DeprecationWarning`（预计 6.0 移除）；5.x 判节点树直接查 **`mat.node_tree is not None`**，仅在 `bpy.app.version < (5, 0, 0)` 时写 `use_nodes = True`；
   - **5.0+ 合成器架构迁徙**：旧 `scene.node_tree` 与 `CompositorNodeComposite` 已由 **`scene.compositing_node_group` + `NodeGroupOutput`** 取代，且 `Glare` 模式等属性迁入 **MENU 输入插座**——写合成器脚本前必做 `hasattr` 与 `--describe-node` 自省；
   - **Cycles / 材质属性上移**：`scene.cycles.use_persistent_data` → **`scene.render.use_persistent_data`**；`mat.cycles.displacement_method` → **`mat.displacement_method`**；
   - **EEVEE 阴影池上限**：`eevee.shadow_pool_size` 枚举上限为 `'2048'`，多灯大场景须关闭辅助补光/氛围灯的 `use_shadow` 防阴影池溢出黑闪；
   - **EEVEE `Render Method: Blended` 静默回退 Z-Buffer**：4.2+/5.x 节点树若无透明节点参与会自动忽略材质槽顺序，须插入 `Mix Shader(Transparent BSDF, Main, Fac=Value(1.000))` 锁死队列（见 `lookdev-npr-pbr-hybrid.md`）。
5. **烘焙、路径与可见性陷阱**：
   - **Multires 法线烘焙**：视口级未置零必出空图，须设 `levels = 0, render_levels = total`；
   - **Cycles AO 烘焙**：须隔离目标件（清理周边遮挡杂物）且设合理 `distance`（如角色件 `≈ 0.08`），否则出全黑；
   - **相对路径与导出**：Blender `//textures\foo.png` 绝不能喂给 `PureWindowsPath`（会误认 UNC 路径），一律用 `bpy.path.abspath` / `bpy.path.basename`；GLB 导出显式加 `export_materials="EXPORT"`；
   - **视口隐藏 / 渲染可见不匹配**：商业资产常对衣服/头发设 `hide_viewport=True, hide_render=False`，LookDev 审图与出图前先用 `scene_probe.py` 查 `visibility_mismatch`，避免拍出秃头或裸体漏件。
