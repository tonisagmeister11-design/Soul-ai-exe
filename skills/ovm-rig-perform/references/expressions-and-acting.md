# 表情表演、Live2D 灵魂转译、Warudo 物理与面捕工艺

> 表情制作最大的痛点不是“背不出 52 个键名”，而是闭门手雕 52 键太慢、做完才发现角色气质不对或像僵硬木偶。本手册打通**敏捷快出流水线 + 欧美动画吸引力心法 + Live2D 灵魂转译与单网格眼部渲染序 + Warudo 刚体摆锤物理 + ARKit/VRCFT/Viseme 面捕工艺**。

**目录**
- [1. 敏捷四步流水线：核心键 → 快出初稿 → 前台试演 → 定向精修](#1-敏捷四步流水线核心键--快出初稿--前台试演--定向精修)
- [2. 表演吸引力心法（道）：告别木偶脸与恐怖谷](#2-表演吸引力心法道告别木偶脸与恐怖谷)
- [3. 「Live2D 灵魂包」、口腔微距与单网格分层渲染](#3-live2d-灵魂包口腔微距与单网格分层渲染)
- [4. Warudo Live3D 刚体摆锤动力学与实机避坑](#4-warudo-live3d-刚体摆锤动力学与实机避坑)
- [5. ARKit 52 / VRCFT Unified Expressions / 15 口型工艺](#5-arkit-52--vrcft-unified-expressions--15-口型工艺)

---

## 1. 敏捷四步流水线：核心键 → 快出初稿 → 前台试演 → 定向精修

### 阶段 0：按解剖、预算原型与用途选起点 + 前置对称体检
- **明确通道预算与实测商业原型**（本地商业模型实证对照，勿盲目照搬单一模式）：
  - **日系原子控件型**（如 `Foolgold` 181 键，0 组合键、0 `Jaw` 骨）：眼部占 **43.6%**（含独立高光 19 键占 10.5%）、口部/齿舌占 38.1%，靠独立高光片 + 2D 贴片 + FaceEmo 自由组合撑起动漫表现力；
  - **欧美干净低耦合底模**（如 `Jinxed Fox` 44 纯头面键，0 `Jaw` 骨）：极简核心键 + 4 节高柔顺长耳骨 + 2 节舌骨，为外部 VRCFT DLC 留白；
  - **欧美双模混合成品**（如 `Kyoko` 60 纯头面键 + 显式 `Jaw`/`Tongue`/`Nose1` 骨）：`vrc.v_*` 同时烘焙下颌位移兜底（双模容错），把眉毛（18.3%，含 PC 实体眉块/Quest 扁平眉卡双轨）、独立獠牙 `Fangs`、抽鼻 `Sniff Sniff` 与整脸手势套餐作为主力情绪通道；
  - **全骨骼影视/游戏管线**（如 *Marvel Rivals* / *Storm*）：见 [helper-bones-and-creatures.md](helper-bones-and-creatures.md)（影视与风格化混合面绑及晶格眼导出）与 [interaction-and-handoffs.md](interaction-and-handoffs.md)（UE5 游戏 Mod 契约）。
- **按面部解剖分流**：
  - *人型 / 二次元脸*：标准唇齿、鼻唇沟、流畅眼睑弧线；
  - *短吻 Kemono / 软混血兽面*：吻垫、口角拉扯、露虎牙、纯形态键或轻下颌；
  - *长吻 / 鸟喙 / 机械脸*：主开合优先由下颌骨或刚性翻片承担，不强套人类卷唇（如 `mouthPucker`/`mouthFunnel` 改由颌开合 + 嘴角 + 鼻吻联动表达）；
  - *单网格与整头时机*：先于整个头部做完核心形态键再按需拆材质；若主体仍挂带 `Bisect/Clipping` 的镜像修改器，**严禁横向拉过 `X=0` 中线**，且带不对称高光的缩瞳键、单侧怒筋/泪滴道具须等镜像应用后再处理。
- **前置体检（防返工、视口焦距与 L/R 反标）**：
  - 审表情与五官比例时视口焦距建议切至 **`100–150mm`**（Blender 默认 `50mm` 近拍畸变易误判脸宽），并注意校准 Filmic/AgX 色偏以对照 2D 原画；
  - 先隐藏骨架防误选，在 `Basis` 开启 `X-Mirror` 轻晃验伤并执行 `Mesh → Snap to Symmetry` 清零对称误差，随后关 `X-Mirror`；确认口腔内壁已上色/不漏透；
  - **若接手既有/商业模型改表情**，动笔前必先跑 **`scripts/expr_tools.py verify-lr`** 按顶点真实 `+X/-X` 位移质心扫出 `suspected_lr_inversions`（日系商业模型常把左右口角/眨眼键名标反，例如 `にやり右/左` 甚至被误归类在眉区）。

### 阶段 1：只雕 4–8 个种子核心形（先对齐神韵）
先花极少时间在前台做出决定角色灵魂的种子键，让用户先拍板“笑起来像不像、半闭眼穿不穿眼球”：
1. `eyeBlink`：模拟真实解剖——**上眼睑大幅下压为主、下眼睑极小幅上提**，重点查 **50% 半闭眼**是否穿出眼球，日系睫毛闭眼时做“睫毛横向保长”修正，衰减编辑后必手修眼角；
2. `jawOpen` / `aa`：上颚固定、下颌绕耳下铰链转动——侧面看下巴向下且**向后微缩**（只垂直下拉会像下巴前伸脱臼），同步带出太阳穴与脸颊微拉；
3. `mouthSmile`：遵循体积守恒——口角外拉变薄，颊脂向上顶起下眼睑；
4. `mouthOh` / `mouthPucker`：圆唇收口，脸颊微向中聚拢；
5. `mouthCh` / `mouthEe`：横展露齿；
6. `browDown` / `browUp`：皱眉须向**内中线挤压**而不只垂直下压，挑眉呈自然微斜提。

### 阶段 2：10 秒快出全套初稿（脚本替代 Cats）
- **15 语音口型**：运行 `scripts/avatar_prep.py gen-visemes` 直接由 `aa / oh / ch`（或日系 5 元音 `A / I / U / E / O` 或 ARKit 核心键）按实证配方复合生成 15 个 `vrc.v_*`（彻底告别停更且含假 `Ch` 空口型 Bug 的 Cats）。
- **左右拆键与快速衍生**：运行 `scripts/expr_tools.py split-lr` 用平滑中线遮罩一键把对称键拆为 `Left/Right`（按角色自身解剖 `+X = Left, -X = Right`，**绝不覆写已精修键**）；用 `scripts/expr_tools.py draft-expand` 生成反向衍生、单侧微表情与防穿模组合 Delta 键。
- **临时轻面骨烘焙（可选）**：对需要极速出全套 52 键原型的角色，可先用临时轻量面骨摆姿批量烘焙为相对形态键，随后移除临时面骨。

### 阶段 3：前台 `PREVIEW_*` 试演与定向精修
- 用 `scripts/expr_tools.py preview-create` 建临时 `PREVIEW_*` 滑块给用户直观对比幅度（满意后 `preview-bake` 落定，不满意 `preview-discard` 无痕撤回）；配合**帧 0（归零）与帧 1（目标表情）翻页对照 + 旁侧纯黑剪影视口**检验表情是否悄悄破坏原头身比例。
- **两项必做收口体检**：
  1. **误牵连毛发排查**：高亮形态键非零位移顶点，把被衰减编辑误拽动的刘海/颊毛顶点复原回 `Basis`（防眨眼时整撮脸毛跟着抽搐）；
  2. **叠加压力测试与完整嘴型互斥约束**：拉满 `微笑 + 张嘴`、`歪嘴 + 抿唇`、`闭眼 + 皱眉`、`大张口打哈欠`（检牙舌与腔壁），仅针对暴露的 5–8 个弱键定向精修。**注意**：若建了多个完整嘴型键（如歪嘴 + 露单虎牙 + 吐舌），切忌同时拉满叠加（极易令开口过大、下牙穿出下巴、直线伸舌擦穿下唇），应改为权重和 `≤ 1.0` 的交叉过渡，并让舌尖先微抬再前探。
- **交付实测映射表**：用 `scripts/expr_tools.py verify-lr` 对出口键做单通道 `+X / -X` 位移实测并输出《表情通道映射表》，绝不凭日文/旧键名猜左右。

---

## 2. 表演吸引力心法（道）：告别木偶脸与恐怖谷

提炼自好莱坞/Blender Studio（Rik Schutte *Storm* / Jason Osipa）与头部面捕模型师（Hash `Lapwing`/`Biboo`、Shylily、`Mausleeps`）一线实证：

1. **对称 vs 非对称心理学铁律**：
   - **本能爆发情绪**（惊恐、骤然暴怒）→ 生理上趋近**对称**；
   - **社交沟通情绪**（坏笑 Smirk、怀疑、嫌弃、挑逗、打量）→ **必须引入可控非对称**（一高一低挑眉、单侧倾斜嘴角、微差眼睑高度）。严格镜像的社交表情违背神经控制直觉，会瞬间触发机器人/恐怖谷感。
2. **肌肉群联动而非孤立滑块**：
   - **真笑耦合（Duchenne Smile）**：笑意必须遵循体积守恒——双唇横向变薄、颊脂向上顶起下眼睑，嘴笑眼不动立刻假笑；
   - **吻部呲牙联动（Muzzle Curl / Snarl）**：皱眉肌与提上唇鼻翼肌直接相连——鼻翼上翻、吻背起皱时，**内眉必同步下压聚拢**；只抬上唇不动鼻眉会瞬间显假；
   - **角膜凸起与肉感眼睑（Corneal Bulge）**：眼球转向时眼睑边缘随之微微鼓起跟随（Fleshy Eye），而非僵硬开洞；
   - **风格化变形牙齿**：夸大口型时允许牙弓随晶格/骨骼微弯配合剪影，杜绝“一排僵硬白琴键”。
3. **线条极性、动态线与上眼睑黄金比例**：
   - 向下弯曲 `U` 形闭眼 = 松弛平和；**反向拱起/折角闭眼** = 高压挤眼或恐惧；
   - 直线表达张力、曲线表达松弛——在强烈情绪中给嘴角拉出斜向直线折角，并让眉眼、嘴角与头倾角顺应同一条**面部动态线（Facial Line of Action）**；
   - **上眼睑遮瞳比例**：静息常态上眼睑应轻搭虹膜上缘（虹膜上方露出明显白眼仁会像“疯狂死盯”）；冷酷/不耐烦遮约 `1/3` 虹膜，超过 `1/2` 则读成犯困（软萌治愈风如 `Mausleeps` 可刻意放慢半倦眼睑缓动曲线）；
   - **安静低噪点的面部画布（Hash × Kuji `Lapwing` 铁律）**：过多油亮高光、刺眼泛光与繁复眼饰会吞噬微表情信号；降低面部视觉噪点后，5% 的单眉微挑、唇缘内卷（`MouthRoll*`）、嘴角偏移（`MouthLeft/Right`）与鼓腮（`CheekPuff`）都极具电影级呼吸感。
4. **微节奏参考（动画/过渡曲线）**：眼球跳视（Eye Dart）`1–2 帧` 完成（太慢像丧尸）；眉毛动作 `3–10 帧` 且内眉位移大于外眉；大脑感知到反应的生理延迟约 `6 帧`；双唇爆破音 `M/B/P` 至少保持 `2 帧` 并提前闭唇预备。
5. **跨硬件校准与「表演占八成」现实（Shylily & Hash 实证）**：
   - 真人 1:1 裸映射无法服务风格化虚拟形象；不同红外传感器（Quest Pro / Pico 4 Pro / Galaxy XR / Varjo VR3 / Vive Pro Eye / Bigscreen Beyond 2e + Babble / iPhone）的权重衰减曲线迥异，交付面捕资产时应附带**每通道增益曲线与死区（Deadzone）标定建议**；
   - **触感自交互（Tactile Self-Interaction）**：在耳鳍、发尾、裙摆与配饰上配 VR 双手碰撞器（PhysBone Colliders）允许主播亲手拨弄与托举，比堆多边形更能建立“实体生命感”。
6. **相机视角驱动修形（View-Angle Morph）**：二次元脸在极端仰视/纯侧颜天生易显下颌肿大或鼻梁崩坏，可借相机向量与头部前向量夹角驱动轻量局部矫正形态键（或仅在离线/定制 Shader 场景使用）。

---

## 3. 「Live2D 灵魂包」、口腔微距与单网格分层渲染

商业二次元表情往往是 **40% 几何形变 × 60% 着色/面片开关**。顶级 Live2D 的生动感可在 3D 中 100% 复现并叠加上真立体转头优势（作为按需工具箱，不强制套用）：

### 3.1 漫画图形眼、悬浮 2D 符号片与单网格材质槽绘制序
- **漫画图形眼覆盖层 & 颅内预埋 2D 符号片**：
  - 在眼眶表面预设默认隐藏的贴合微弧面片（或 Shader 虹膜槽），支持一键切 `> <` 弯眼、星眼、爱心眼、蚊香眼、死鱼眼、青光云朵惊吓眼与熄高光黑化；
  - 颅内预埋或默认隐藏轻量 2D 情绪件（触发形态键前推至眼/脸前 `1–2mm` 贴合，类似 `Foolgold` / `Jinxed Fox`）：**额头暗紫黑脸阴影渐变（`青ざめ`）**、**悬浮动漫腮红斜线片（`////`）**、立体泪滴/汗滴、以及头顶 **`💢 / ?? / !!`** 符号片；
  - **高表现双层叠艺（Hash `Biboo` 模式）**：底层由连续面捕驱动鼓腮/歪嘴/微眨，顶层叠加离散 2D 漫符开关，实现喜剧与表现力倍增。
- **Blender 4.2+ / 5.x EEVEE 单网格眼部零穿模 7 槽绘制序（`腱鞘炎` 实证）**：
  - 为用一套 Shape Keys 统一控制全脸，把脸皮、凹碗眼白、眼影、瞳孔、高光、睫毛、眉毛、描边合并为单网格 `face_mesh`；其中眼影网格物理上必须放在眼眶前缘（**位于瞳孔之前**以防闭眼露缝），靠 EEVEE `Blended` 材质槽**自上而下（从远到近）**顺序重写遮挡：

| 材质槽顺序（上=远 / 下=近） | 部件 | Blender 4.2+ / 5.x EEVEE 设置 | 节点强制排序触发器（关键！） |
| :--- | :--- | :--- | :--- |
| **Slot 1（最远）** | `Face_mt`（脸皮） | `Render Method: Dithered` / `Backface Culling: Off` | 常规着色器 |
| **Slot 2** | `EyeWhite_mt`（凹碗眼白） | `Render Method: Blended` / **`Transparency Overlap: ON`** | 接入透明触发器 |
| **Slot 3（关键）** | `EyeShadow_mt`（物理前置眼影） | `Render Method: Blended` / `Transparency Overlap: OFF` | **接入透明触发器** → 物理在瞳孔前，绘制在瞳孔后！ |
| **Slot 4–5** | `Iris_Color_mt`（瞳孔/虹膜） | `Render Method: Blended` / `Transparency Overlap: OFF` | 接入透明触发器 |
| **Slot 6** | `EyeParts_mt`（睫毛/眉毛/高光） | `Render Method: Blended` / `Transparency Overlap: OFF` | 接入透明触发器 |
| **Slot 7（最近）** | `Outline_mt`（反法线描边） | 置底，`Backface Culling: Camera ON` | 永置最底槽 |

  - **4.2+/5.x 透明触发器防坑**：EEVEE Next 会把纯不透明节点树静默优化回 Z-Buffer 导致上述绘制序彻底失效；必须在输出前插 **`Mix Shader(Transparent BSDF, 主着色器, Fac=Value(1.000))`**（由 `Value` 节点接入 `Fac`），强制走 `Blended` 队列且保持 100% 不发虚。
  - **动态法线代理活体原则**：若头发使用零厚度穹顶代理网做 `Data Transfer (Custom Normals)` 伪透光，**严禁在 T-Pose 下 Apply 该修改器**——必须把穹顶代理绑至 `Head` 骨（`Weight=1.0`）并保持 `Data Transfer` 实时求值，防止转头低头时透光法线碎裂。

### 3.2 非对称微表情、口腔微距张力与全身惯性联动
- **非对称微表情与互动拉扯**：预留 **单侧勾嘴角、单侧露小虎牙、偏侧吐小舌头（Asymmetric Blep）、半睁戏谑眼、双向瞳孔缩放（`Pupil_Scale`）**，以及需要手爪互动时的**接触式拉扯形变键**（如双爪扯开嘴角 + 上下唇绷紧 + 脸颊凹陷）。
- **口腔微距两极选型**：
  - *二渲三干净色块派*：深雕椭圆口腔袋 + 光滑 U 形薄片齿带 + 卵形舌，着色关闭腔内立体自影保干净色块；
  - *微距写实 / 高精 Furry 派*：加一圈**深黑唇缘框线边环**锁口型剪影 + 独立尖犬齿/臼齿嵌入**波浪牙龈线** + 湿润高光（`Roughness 0.1–0.2` + 柔和 SSS）3–4 节可卷舌/分叉舌 + 可选**双端 `Hook`/`Stretch-To` 动态拉丝唾液**（闭嘴缩回腔内隐藏，大张嘴/咆哮拉出）。
- **全身惯性联动与「头 2D / 身 3D」警戒**：
  - 绝不让脖子像铁棍顶球——头歪时带动胸腰轻度反向倾倒、双耳与大尾巴相位延迟回弹，给刘海/垂耳留可交互抓取的物理骨链；参考 2.5D 重力反向补偿经验比例（长外发 `0.96–1.05` / 后发丝带 `0.65–0.85` / 鬓角 `0.46` / 刘海 `0.22` / 刚性发夹 `0`）分层设定阻尼，避免全身同频呆摆；
  - **警惕「头 2D / 身 3D」割裂症**：脖子、锁骨、四肢与衣褶的阴影硬软度、暗部色相纯净度与描边细度须与脸部同频；
  - **强人设道具、日夜灯效与父子同隐**：深色/黑毛角色可预设 **日/夜自发光开关**（内耳、角、舌、肉球、翼脉霓虹点亮）并配暖色边缘光防暗部闷黑；规划 1–2 个高频情境互动件（可拉下护目镜、麦克风、手柄），**务必校验模块化开关件的父子同隐一致性**（杜绝隐藏帽子后帽带悬空）；
  - 全表情套件必过 **Y-Pose 举顶肩腋 + 大张口打哈欠齿舌腔 + 360° 慢转轮廓** 极限帧验收。

---

## 4. Warudo Live3D 刚体摆锤动力学与实机避坑

单颗普通摄像头（MediaPipe）或 iPhone ARKit 之所以能在 Warudo 里跑出媲美九轴 Live2D 的“Q 弹全身律动”，核心在于**刚体摆锤物理（Rigid-Body Pendulum）**与模型师提前预留的专用接口：

### 4.1 摆锤 6 参数与 4 套高杠杆玩法
- **6 物理参数分级**：
  - 核心主导：**`Length`（长度）+ `Air Drag`（空气阻力）**（决定摆动周期与收刹阻尼）；
  - 次级调节：**`Mass`（质量）+ `Gravity`（重力）**；
  - 细微手感：**`Elasticity`（弹性）+ `Friction`（阻力）**。
- **四大招牌效果**：
  1. **眨眼联动兽耳 / 小翼**：将眨眼信号绑定至 `ear.L` / `ear.R` 的 `XZ` 轴，并**务必将右耳 Z 轴强度取负**实现对称外扇，配合角度偏转设定常态竖耳或垂耳；
  2. **Live2D 招牌「反绑（Counter-Sway）」**：在面部追踪的身体旋转幅度中填入**适当负值**（头右歪 → 肩腰左微顶），瞬间消除僵直木偶感；叠加双腿自适应摆锤 + 坐/卧待机动作，单摄像头即可实现伪全身动捕；
  3. **果冻眼（Jelly Eyes）**：模型师在 Blender 预制**专用眼高光位移/旋转/缩放 Blendshape**（以及可选呆毛/腮帮弹性键），在 Warudo 蓝图用 **`Float 摆锤物理`** 节点把头部加速度转为弹性滞后 Float 值喂给高光键（同时在 Shader 端为眼部留暗场亮度下限保护，防夜景眼神发黑）；
  4. **ARKit 52 多条件防误触表情**：夸张情绪（震惊/黑脸/眯眼笑）不靠单一阈值，改用 **多条件 `AND` 逻辑门**（如 `眼睁大 > T1 AND 吐舌 > T2`）+ 淡入/淡出平滑延迟，彻底杜绝正常说话误爆。

### 4.2 两大实机必避坑与裙摆物理选型
- **必关「看向目标（Look At Target）」**：开启头身摆锤联动时，必须在 `角色 → 动作捕捉 → 看向目标设置` 中**手动关闭 Look At Target**，否则脖子与头身摆锤互相打架导致生硬回弹！
- **裙摆物理三角权衡**：
  - *跟腿刷权重*：最省算力且不穿模，但跨步/坐姿必然惨烈拉丝；
  - *`.vrm` 独立骨 + SpringBone 碰撞体*：跨软件泛用，但 VRM 球/胶囊碰撞粗糙（做大浮空、做小坐姿穿模）；
  - *Unity `.warudo` + `Magica Cloth 2`*：无拉丝且坐姿/地板动作贴腿折叠零穿模（**直播高表现完胜**），代价是更高算力且放弃 `.vrm` 泛用性。

---

## 5. ARKit 52 / VRCFT Unified Expressions / 15 口型工艺

### 5.1 两大实时面捕标准与东西方混合策略
| 维度 | 欧美追踪主导（ARKit 52 / VRCFT UE） | 日系预设主导（VRM 18 / 漫画热键） |
| :--- | :--- | :--- |
| **核心接口** | **ARKit 52**（Warudo/VNyan/VSeeFace 通用）；**VRCFT Unified Expressions**（60–100+ 解剖参数，统一 Quest Pro / Vive / ARKit / 摄像头，欧美 Furry 黄金标准） | 手雕漫画预设（`>v<` 弯月眼、星心眼、黑脸/汗滴贴片）+ 基础口型/眨眼追踪托底 |
| **破平淡手法** | 适度**超调雕刻（Over-sculpt）**终点 + Additive 叠加层联动耳/颊毛/獠牙 + 按硬件单独标定增益曲线与死区 | 非线性曲线 + 死区制造干脆“二次元快切感” + 大情绪走 **Override 层**局部接管眼/口防与面捕打架 |
| **共同铁律** | **通道隔离（Channel Masking）**：情绪预设**严禁写入眼球视线与颈部旋转**，上脸（眉眼）与下脸（口吻/口型）解耦并行。 |

### 5.2 Furry 适配与 Han 高效提速秘技（封装于 `scripts/expr_tools.py`）
1. **`-1.0` 反向瞬间衍生**：用 Proportional Editing（`Connected Only`）精雕 `EyeLookOutRight`（**眼球旋转交给引擎骨骼，`EyeLook*` 形态键只雕眼周肉感肌肉**——内角收拢、外角推开，绝不硬挪眼球顶点）→ 镜像后把滑块下限设为 **`Range Min = -1.0`** → `New Shape From Mix` 秒出精确反向 `EyeLookInRight`。
2. **`MouthClosed` 减法秘技**：轻度复制 `JawOpen` 得合唇基型 `MouthApeShape`，再将 **`MouthApeShape = +1.0` 与 `JawOpen = -1.0`** 叠加执行 `New Shape From Mix`，瞬间产出紧闭双唇但下颌下沉拉伸的纯差量 `MouthClosed`（实机与 `JawOpen` 叠加时双唇严丝合缝）。
3. **三大必做防穿模组合 Delta 矫正键**：实时面捕极易同时满值触发邻近通道导致睫毛/眼皮互相戳穿，必须制作 **`EyeClosed + EyeSquint`**、**`EyeClosed + BrowDown`**、**`EyeClosed + BrowInnerUp`**：
   - 将两个父键同时推到 `+1.0`，新建结果形并雕平穿模 → 再将两个父键同时推到 **`-1.0`**（视口鬼畜属正常）并保持结果形 `+1.0` → 执行 `New Shape From Mix` 抽出纯增量 Delta（或直接调用 `scripts/expr_tools.py draft-expand --combo-delta`）。
4. **Furry 非人解剖口型微调**：`NoseSneer` 抬吻背并收鼻翼且防撕 UV；`MouthUpperUp` 垂直上提露犬齿而非向后陷进头骨；`CheekSquint` 联动颊毛向眼眶上推；无显式眉毛的兽人用额皮褶皱或悬浮眉块承接 `Brow*`。
5. **15 个 VRChat Visemes 命名纪律**：标准顺序为 `0:sil, 1:pp, 2:ff, 3:th, 4:dd, 5:kk, 6:ch, 7:ss, 8:nn, 9:rr, 10:aa, 11:e, 12:ih(i), 13:oh(o), 14:ou(u)`（前缀 `vrc.v_`）；注意 `vrc.v_sil` 若全零可能被部分 FBX 导入器优化剥离，必要时加微不可见扰动（`--sil-epsilon`）或显式保留，并确保所有源键做精确存在性校验，彻底杜绝 Cats 假 `Ch` 空口型陷阱。
6. **FaceEmo 三大日系必做排雷（Unity 侧）**：① 眯眼/笑眼必须关自动眨眼（防睫毛双折塌陷）；② 全部嘴部情绪键加入 **`口変形キャンセル`**（说话触发 LipSync 时先归零固定嘴型）；③ 透明腮红/泪滴贴片 `Render Queue` 须低于眼镜镜片，避免透过眼镜看不到脸红。

```sh
# 常用 expr_tools.py 零手写快出命令（加 --force 允许覆盖既有 --out）
# 1) 实测全脸形态键 +X/-X 位移质心，自动抓日/英/中 L/R 反标
blender --factory-startup --disable-autoexec -b avatar.blend --python-exit-code 1 \
  --python <ovm-rig-perform>/scripts/expr_tools.py -- verify-lr --object Face --out work/lr.json

# 2) 平滑中线遮罩一键拆分对称键为 Left/Right（默认不覆盖已精修键）
blender --factory-startup --disable-autoexec -b avatar.blend --python-exit-code 1 \
  --python <ovm-rig-perform>/scripts/expr_tools.py -- split-lr \
  --object Face --key mouthSmile --falloff 0.015 --save out.blend --out work/split.json

# 3) 提取双父键防穿模组合 Delta 矫正键 / 生成非对称微表情初稿包
blender --factory-startup --disable-autoexec -b avatar.blend --python-exit-code 1 \
  --python <ovm-rig-perform>/scripts/expr_tools.py -- draft-expand \
  --object Face --combo-delta EyeClosed EyeSquint EyeClosed_Squint_Fix \
  --out-key EyeClosed_Squint_Delta --save out.blend --out work/delta.json
```
