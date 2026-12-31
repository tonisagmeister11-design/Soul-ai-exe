# YSM `spec=2` 契约、2.5D 面部发片与 Molang 二阶弹簧动力学

> 目录：1. [YSM `spec=2` 目录、清单与运行环境契约](#1-ysm-spec2-目录清单与运行环境契约) · 2. [18 必需骨、`arm.json` 提根与 29 核心状态](#2-18-必需骨armjson-提根与-29-核心状态) · 3. [2.5D 面部 Z-Theatre 与片状叠层发束](#3-25d-面部-z-theatre-与片状叠层发束) · 4. [YSM Molang 二阶弹簧与程序化惯性](#4-ysm-molang-二阶弹簧与程序化惯性) · 5. [高频动画穿帮与排错速查](#5-高频动画穿帮与排错速查)

## 1. YSM `spec=2` 目录、清单与运行环境契约

YSM（Yes Steve Model）底层基于 **GeckoLib**：几何文件为 Bedrock **`1.12.0+`**，动画文件为 Bedrock **`1.8.0`**（2.3+ 支持动画控制器与音效）。

- **目录与加密红线**：
  - 开发与调试一律放在 `custom/` 或 `auth/` 目录——**`builtin/` 每次游戏启动都会被清空**；
  - 游戏内 `/ysm export <id>` 生成的加密 `.ysm` 为**单向不可逆格式**（改任一字节即拒载，且高版本导出无法在低版本加载），务必在游戏目录外留存可编辑源包与 `.bbmodel`。
- **`ysm.json` 关键字段**：`spec: 2`、`metadata.name`、`metadata.license.type`、`files.player.model.{main, arm}`、`files.player.texture[]`（全部 PNG 须同尺寸且与 `description.texture_width/height` 一致）、`files.player.animation.{main, ...}`；全路径精确大小写无 BOM。
- **OptiFine 冲突陷阱**：**OptiFine 会直接破坏 YSM 模型渲染**（黑模/错位/缺件），必须改用 **Iris / Oculus**，或在配置中启用 `UseCompatibilityRenderer`。

## 2. 18 必需骨、`arm.json` 提根与 29 核心状态

### 18 项必需骨骼与父子嵌套
```text
All
 └─ Waist
     ├─ Body
     │   ├─ AllHead → Head → ViewLocator
     │   ├─ RightArm → RightHand → RightHandLocator
     │   ├─ LeftArm  → LeftHand  → LeftHandLocator
     │   ├─ ElytraLocator / BackpackLocator
     │   └─ LeftShoulderLocator / RightShoulderLocator
     ├─ RightLeg
     └─ LeftLeg
```
- **第一人称 `models/arm.json` 提根规则**：必须将 **`LeftArm` 与 `RightArm` 提为根节点（无 `parent`）且根旋转归零 `[0, 0, 0]`**；切忌只验第三人称——必须在实机第一人称 FOV 下单独核对空手、普通持物、进食、拉弓与举盾姿态。

### 29 个必需核心动画状态（`animations/main.animation.json`）
`empty`、`gui`、`idle`、`walk`、`run`、`sneaking`、`sneak`、`jump`、`swim`、`swim_stand`、`fly`、`elytra_fly`、`sit`、`boat`、`ride`、`ride_pig`、`sleep`、`climb`、`climbing`、`ladder_up`、`ladder_stillness`、`ladder_down`、`swing_hand`、`swing_offhand`、`use_mainhand`、`use_offhand`、`attacked`、`death`、`parallel0`。

> 动画中引用的全部骨骼名必须存在于 `main.json`；若配置了 `properties.preview_animation`，该剪辑名必须存在于所引用的动画文件中。

## 3. 2.5D 面部 Z-Theatre 与片状叠层发束

不要只在全身小图里凭感觉画 2×2 豆豆眼；先把头部裁切放大到 `1.0u` 网格量准眼框、眼距、眉高与主色（避免盲目用纯 `#FFFFFF`/`#000000` 破坏暖皮或淡紫白发色温）：

1. **严格的面部 Z 层序（兼顾零 Z-Fight 与薄侧脸）**：
   - `Head` 脸皮基准面：`z_face`
   - `EyeRight` / `EyeLeft` 子骨与眉毛：`z_face - 0.03u`（微调眼位/眨眼不重绘脸皮，也避免过厚形成斜侧凸出眼台）
   - 前置刘海与鬓角：`z_face - 0.18u` 至 `z_face - 0.55u`（明确留出眉眼视窗，不把眼睛埋在刘海里）
   - 外层兜帽 / 头饰檐：`z_face - 0.60u` 或更前。
2. **片状交错发束**：优先用 **`0.25u–0.65u`** 薄片宽发束做微扇形交错叠层，并确保侧面与背面（`yaw=90°` / `180°`）有真实 Z 向厚度与后颈覆盖——头发抬起后不能露出空洞头壳；跑步/跳跃给 `HairBack` 正 `rx` 后摆防穿腿。

## 4. YSM Molang 二阶弹簧与程序化惯性

YSM 在 `ysm`、`ctrl`、`tlm` 命名空间暴露了 162 项扩展查询，其中最具表现力的是内置实时物理原语：

| 查询原语 | 参数签名 | 核心用途与调参直觉 |
| :--- | :--- | :--- |
| **`ysm.second_order`** | `(name, input, frequency, coefficient, response)` | **t3ssel8r 二阶弹簧阻尼**：`name` 为全模型唯一状态键（字符串，如 `'hair_l_x'`）；`frequency` 控制自然回弹频率（发丝 `1.8–3.2`，兽耳 `3.5–5.5`）；`coefficient` 为阻尼比 ζ（`<1` 弹性回摆、`≈0.4–0.65` 最具二次元呼吸感、`≥1` 无过冲）；`response` 控制启动预冲/滞后（`0` 平滑跟随、`>1` 瞬间过冲、` <0` 反向预备） |
| **`ysm.first_order`** | `(name, input, response)` | 一阶指数平滑，适合眼神跟随、兽耳微动、慢速领带跟随 |
| **`ysm.bone_rot / pos / scale / pivot_abs`** | `(name)` | 跨骨骼读取实时变换，做发束/尾巴级联滞后与双端绳带端点求解 |
| **`ysm.perlin_noise`** | `(seed, x, y, z)` | 有机微风与待机呼吸扰动，**避免静止姿态下 `second_order` 长期零输入“冻结”** |
| **常用运动与环境驱动** | `ysm.time_delta`、`ysm.ground_speed2`、`ysm.xxa`/`yya`/`zza`、`ysm.head_yaw`/`head_pitch`、`ysm.is_close_eyes`、`ysm.weather`、`ysm.eye_in_water` | 把前后/左右/垂直加速度、转头角速度、眨眼与水下浮力直接喂给 `input`（另支持跨模组状态如 `tac_*`、`parcool_state`、`slashblade_animation`） |

### Molang 高频静默坑
- **状态键碰撞**：复制 `HairLeft` 的 `ysm.second_order('hair_x', ...)` 到 `HairRight` 时若忘改 `'hair_x'`，左右发会共用同一弹簧状态并剧烈抽搐——**每个独立骨骼+轴向必须使用唯一 `name`**！
- **多语句终止与返回**：包含局部临时变量（`t.v = ...;`）的多语句 Molang 必须每条语句以 `;` 分隔，且最终返回值带 `return ...;`；单表达式则不加 `return`。
- **角度/弧度直觉**：Molang 内置 `math.sin`/`math.cos` 使用**角度（degrees）**，与常见编程语言不同，切勿误乘 `180/pi`。
- **静态检验边界**：Headless `bbmodel_validate_animations` 与静态脚本均**不执行运行时 Molang**，仅能查语法/参数个数/键冲突；真实阻尼手感与极值穿模必须在目标游戏实例中实机验真。

## 5. 高频动画穿帮与排错速查

| 故障现象 | 根因与对策 |
| :--- | :--- |
| **睡觉时角色倒插进床面** | 游戏已对玩家实体施加整体卧倒旋转；`sleep` 动画**禁止再施加一次 `90°` 躺倒旋转**，须在游戏四个床朝向复验入睡与起床 |
| **跑→跳瞬间双腿猛然并拢** | `jump` 直接覆盖了跑步步态相位；改为承接离地姿态或按前后脚分支，落地接回一致支撑脚 |
| **裙摆 / 披风抬腿时被压扁或拉扯变形** | 非均匀缩放压扁刚性方块；改用**刚性衣片沿缝线/共用铰接点转动** + 内衬搭布遮缝，仅驱动临近抬腿侧分片 |
| **双端连接绳带伸长变扁或脱钩** | 从混合后的真实附着点求方向与长度 `L`；需要弹性保体积近似时按 `r = L / L0`，横截面两轴缩放 `1 / sqrt(r)` 并设上下限 |
| **待机时发丝僵死不动** | 静止态速度输入恒为 0 使弹簧停在末态；给 `second_order` 输入叠加低幅 `ysm.perlin_noise` 或 `math.sin(q.anim_time * ...)` 微风项 |
