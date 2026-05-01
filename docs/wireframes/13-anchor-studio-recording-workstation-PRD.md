# 13 - Anchor Studio 录制工作台 PRD

> **版本**：v1.1 / 2026-04-30
> **作者**：产品 + 技术联合规划
> **状态**：草案，待评审
>
> **范围声明**：
> 本文仅描述 **扳手页面（Anchor Studio）内部的录制 / 编辑 / 测试 / 包管理功能**。
> 以下能力 **已由其他文档定义，本文不重复**：
> - 窗口锁定、注入尺寸、跟随、Hide、hwnd 管理 → 见 [11-locking-tech-spec.md](./11-locking-tech-spec.md)
> - 锁定窗口截图、坐标系定义、DPI 处理 → 同上
> - 外壳布局、控制面板、TAB 机制 → 见 [01-architecture.md](./01-architecture.md) / [04-main-active.md](./04-main-active.md)
>
> 本文涉及"在锁定窗口内做真实操作"时，统一假定锁定层已提供以下接口（具体定义见 11）：
> - `LockService.getActiveSession()` → 返回当前激活会话（含 hwnd、客户区几何、target_app 标识）
> - `LockService.captureWindow()` → 锁定窗口截图（已处理 DPI / 遮挡）
> - `LockService.windowToScreen(rel_x, rel_y)` / `screenToWindow(sx, sy)` → 坐标换算
> - `LockService.click(rel_x, rel_y)` / `scroll(...)` / `input(text)` → 在锁定窗口内执行动作
>
> **关联文档**：
> - [07-anchor-studio.md](./07-anchor-studio.md)（现有 Anchor Studio 设计，本文为其演进）
> - [11-locking-tech-spec.md](./11-locking-tech-spec.md)（锁定层能力，本文依赖）

---

## 一、背景与定位

### 1.1 现状的局限

现有 Anchor Studio（07）采用**人工标注模式**：在截图上画矩形标坐标 → 写 OCR 提示词 → 在 Pack 编辑器里按顺序拼步骤。该模式存在三个问题：

1. **配置门槛高**：用户必须理解 Anchor / State / Pack 三层抽象，且需要知道每个按钮的精确坐标。
2. **维护成本高**：微信/小红书等目标 app 版本更新时，所有 Anchor 坐标可能失效，需要逐一重新标注。
3. **无法处理状态分支**：例如"从 5 种不同起始状态回到通讯录"——手动标注无法表达"状态变体 → 不同路径"的逻辑，每种变体都需要单独写一个 Pack。

### 1.2 演进目标

把 Anchor Studio 升级为**录制工作台**，引入三种创作模式：

| 模式 | 解决的问题 | 预计覆盖比例 |
|---|---|---|
| **线性录制** | 起点固定的简单任务 | ~20% 任务 |
| **多场景录制** | 起点有多种变体的状态分支任务 | ~60% 任务 |
| **程序化编辑** | 动态内容查找（如按姓名查联系人）等需要循环/条件的任务 | ~20% 任务 |

三种模式融合在同一个工作台里，按场景需要切换。

### 1.3 当前阶段定位

- **开发期**（现在）：所有功能向产品团队开放，无权限门，团队用工作台自己造包并预置进客户端。
- **商用期**（未来）：加账号系统，按 `customer / agent / admin` 角色渲染不同 UI；普通客户只看包列表，代理和 admin 才能进工作台。

本 PRD 范围聚焦**开发期**的工作台实现，权限层作为预留接口，不在本期实施。

---

## 二、目标

### 2.1 功能目标

1. **录制能力**：用户在锁定的目标窗口内进行真实操作（点击/滚动/右击/输入），系统自动捕获鼠标事件并生成步骤序列。
2. **三种创作模式**：单一工作台支持线性、多场景、程序化三种编辑形态，按下拉切换。
3. **多平台中立**：通过 `target_app` 字段标记包的归属平台（wechat / xhs / douyin / ...），但执行器为单一通用引擎，不做平台适配器。
4. **测试运行**：支持包的本地端到端测试，验证起点状态指纹 → 顺序执行 → 终点状态验证。
5. **数据格式可读**：所有包以 JSON 文件存储在客户端，跟随客户端版本发布，无独立包服务器。
6. **频控强制**：高风险原子（如发送消息、添加好友）在原子层强制执行频率限制，业务包无法绕过。

### 2.2 非功能目标

1. **录制不影响目标 app**：录制仅捕获用户的鼠标 / 键盘事件，不向目标进程注入代码，不读写其内存。
2. **坐标稳定性**：所有点击坐标存储为 **锚定窗口客户区相对值**（通过 `LockService.screenToWindow()` 换算），不存绝对坐标。
3. **失效降级**：每次点击同时存储三层数据（相对坐标 + 60×60px 图像模板 + 附近 OCR 锚点），运行时按"图像模板 → OCR 锚点 → 直接坐标"的优先级 fallback。
4. **目标 app 版本兼容性**：包声明 `target_app_version_range`，加载前检查兼容性，不兼容则保留旧版本提示用户。

---

## 三、与现有 07-anchor-studio 的关系

### 3.1 兼容关系

| 现有概念 | 新方案中的处理 |
|---|---|
| Anchor（坐标锚点） | **保留**，作为底层数据；录制时自动生成，用户也可手动新增 |
| State（状态识别规则） | **保留**，扩展为"状态指纹"概念，包括 OCR 关键词 + 区域哈希 + 文字结构 |
| Pack（自动化任务包） | **保留**，但内部结构变化：步骤可包含原子调用、条件分支、循环、变量 |
| 手动矩形标注 | **保留作为高级编辑入口**，从录制结果点进单步可微调 |
| `coord-map.yml / states.yml / packs/<id>.yml` | **过渡保留**；新版工作台产出 JSON 格式的 atom 和 pack，与 YAML 格式可互相转换 |
| 推送审核 | **暂缓**（开发期用不到）；商用期再纳入 |

### 3.2 新增概念

| 新概念 | 含义 |
|---|---|
| **Atom（原子）** | 单一职责、可复用的能力块（如"关闭覆盖层"、"按姓名查找联系人"），由产品团队创作和维护 |
| **Scenario（场景）** | 多场景原子内的一种状态变体路径，包含起点指纹 + 步骤序列 |
| **State Fingerprint（状态指纹）** | 起点状态的多维识别签名（OCR 关键词 + 区域签名）|
| **Three-Layer Click Data（三层点击数据）** | 录制时为每次点击同时捕获的三种锚定信息（相对坐标 / 图像模板 / OCR 锚点）|

### 3.3 迁移策略

1. **不删除现有 07 描述的功能**：手动 Anchor 标注、State 编辑、推送审核四个 TAB 暂不动，作为现有能力保留。
2. **在 Anchor Studio 顶部新增"录制工作台"TAB**，作为新功能入口。
3. **新功能稳定后**，逐步把现有 4 个 TAB 的能力收敛进新工作台（手动标注退化为录制后的微调能力）。
4. **配置文件格式过渡**：先支持 JSON 新格式，提供 YAML→JSON 转换工具；客户端运行时同时支持两种格式。

---

## 四、核心概念

### 4.1 Pack（逻辑包）

**业务任务级脚本**。用户/代理/产品团队对外可见的工作单元，对应一个具体业务目标（如"拷贝通讯录联系人"）。

**特点**：
- 步骤序列**永远是线性的**——只调用 atom + 直接动作 + 区域标注，不嵌套条件/循环
- 由代理或产品团队创作，门槛低
- 可声明入参和出参（`params` / `returns`）
- 可被流程引擎按名称调用

### 4.2 Atom（原子）

**复用能力块**。Pack 调用的基础单元。三种实现形态：

| 子类型 | 复杂度 | 实现方式 | 例子 |
|---|---|---|---|
| `linear` | 低 | 单段线性步骤序列 | `send_message(text)`、`open_contact_detail` |
| `multi_scenario` | 中 | N 个场景路径 + 状态指纹匹配 | `ensure_contacts_base`、`return_to_home` |
| `programmatic` | 高 | 积木式循环 / 条件 / 变量 | `find_contact_by_name(name)`、`scroll_until_text(text)` |

由产品团队创作和维护。复杂度集中在原子层，保护 Pack 的简洁性。

### 4.3 Scenario（场景）

`multi_scenario` 类型 Atom 内部的一个状态变体。包含：

- `name`：场景标识符（如 `from_chat` / `from_moments`）
- `fingerprint`：起点状态指纹
- `steps`：达成目标的步骤序列

运行时根据当前屏幕指纹匹配最接近的场景，执行其 `steps`。

### 4.4 State Fingerprint（状态指纹）

多维识别签名，用于运行时判定"我现在处于哪个起点状态"。

```json
{
  "ocr_keywords": ["聊天", "消息列表", "通讯录"],
  "region_signatures": [
    { "region": [0, 0, 100, 60], "hash": "phash_8x8_..." },
    { "region": [0, 80, 80, 600], "hash": "phash_8x8_..." }
  ],
  "text_layout": {
    "top_strip_text_count": 4,
    "sidebar_text_density": 0.6
  }
}
```

匹配算法：
1. OCR 当前截图，得到 keywords + regions
2. 与候选 fingerprint 计算相似度（OCR 文本交集 + 区域 phash 距离）
3. 取最高分场景，超过阈值（默认 0.75）则命中，否则报错

### 4.5 Three-Layer Click Data（三层点击数据）

录制时每次鼠标点击都捕获三层信息：

```json
{
  "type": "click",
  "rel_x": 200,
  "rel_y": 150,
  "image_template": "data:image/png;base64,...(60×60px crop)",
  "ocr_anchor": {
    "text": "通讯录",
    "ocr_box": [195, 145, 240, 165],
    "offset": [+5, +5]
  },
  "label": "点击通讯录"
}
```

**回放时三层 fallback**：

```
1. 在锁定窗口内做图像模板匹配（OpenCV cv2.matchTemplate）
   → 命中且置信度 > 0.85 → 点击模板中心，结束
2. 在锁定窗口内做 OCR，找到 ocr_anchor.text 的位置
   → 命中 → 点击 ocr_box 中心 + offset，结束
3. 直接使用 rel_x / rel_y + 当前窗口左上角 → 点击
   → 一定命中（兜底）
```

三层都失败的情况只发生在窗口被严重遮挡或目标 app 版本大改时——此时报错给用户人工介入。

---

## 五、三种创作模式

### 5.1 线性模式（Pack 默认 / Atom 子类型 `linear`）

**适用场景**：起点固定、动作序列固定的任务。例如：在已经打开的对话框里发送一条消息。

**步骤构成**：

| 步骤类型 | 说明 |
|---|---|
| `click` / `right_click` / `long_press` | 录制自动生成（带三层数据）|
| `scroll` | 录制自动生成 |
| `input` | 用户在录制中按键，系统记录 |
| `wait` | 录制时按时间戳自动生成步骤间延时 |
| `call_atom` | 手动插入：调用某个原子 |
| `ocr_region` | 手动插入：在指定区域跑 OCR，结果存到变量 |
| `assert_state` | 手动插入：验证当前状态符合某指纹（不符则中断）|

**创作流程**：

```
1. 选择"线性模式"
2. 截当前屏幕作为起点（系统自动生成 fingerprint，可不用，仅用于测试时验证）
3. 点"开始录制"
4. 在锁定的目标窗口内操作
5. 系统实时把鼠标事件转成步骤显示在左侧列表
6. 录完点"停止录制"
7. 必要时插入 call_atom / ocr_region / assert_state 步骤
8. 测试运行
9. 保存为 Pack 或线性 Atom
```

### 5.2 多场景模式（Atom 子类型 `multi_scenario`）

**适用场景**：起点有 N 种状态变体，每种走不同路径，但目标相同。例如：从任意微信界面回到通讯录基础态。

**核心设计**：一个 Atom 内含多个 Scenario，每个 Scenario 是一段线性步骤 + 起点指纹。

**创作流程**：

```
1. 选择"多场景模式"
2. 命名原子（如 ensure_contacts_base）
3. 把目标 app 切到状态变体 1（例：在聊天对话框里）
4. 点"+ 添加场景"，命名（from_chat）
5. 系统自动截图生成 fingerprint
6. 录制达成目标的步骤序列
7. 把目标 app 切到状态变体 2（例：在朋友圈里）
8. 重复步骤 4-6
9. 至少录 3 个常见场景，最多支持 10 个
10. 测试：把 app 切到任一状态点"测试运行"，验证能正确识别并执行
11. 保存为 multi_scenario Atom
```

**运行时**：

```
执行 ensure_contacts_base:
  1. 截当前屏幕，OCR
  2. 与 atom.scenarios[*].fingerprint 计算相似度
  3. 找到最高分（且 > 0.75 阈值）的 scenario
  4. 执行 scenario.steps
  5. 验证终点（执行最后的 assert_state）
  6. 失败 → 走 atom.fallback（默认报错）
```

### 5.3 程序化模式（Atom 子类型 `programmatic`）

**适用场景**：动态内容查找、循环操作、需要变量传递的任务。例如：在通讯录列表里按姓名查找联系人——需要循环滚动 + OCR 搜索。

**核心设计**：积木式步骤树，支持嵌套结构。

**支持的积木**：

| 积木 | 功能 | 参数 |
|---|---|---|
| `loop` | 循环 | `max_iter`, `body` |
| `if` | 条件分支 | `condition`, `then`, `else` |
| `break` | 跳出循环 | — |
| `ocr_search` | 在区域内搜索文字，返回位置 | `region`, `text` (支持变量), `out` |
| `ocr_extract` | 在区域内 OCR 并提取文本 | `region`, `out` |
| `click` | 点击坐标或 OCR 结果位置 | `rel_x/rel_y` 或 `use: ${var.location}` |
| `scroll` | 滚动 | `region`, `dy` |
| `input` | 输入文字（支持变量） | `text` |
| `wait` | 等待 | `ms` |
| `error` | 抛错中断 | `message` |
| `return` | 返回值 | `values` |
| `call_atom` | 调用其他原子 | `atom`, `args` |

**创作流程**：

```
1. 选择"程序化模式"
2. 命名原子，声明入参（如 name: 字符串）和出参
3. 从右侧"积木库"拖拽积木到左侧步骤树
4. 嵌套构建逻辑（loop 包 if，if 包 ocr_search 等）
5. 每个积木双击编辑参数（支持引用入参 ${name}）
6. 测试：填入测试参数，点"测试运行"
7. 保存为 programmatic Atom
```

**示例**：`find_contact_by_name(name)` 的步骤树：

```
[loop max_iter=20]
  ├ [ocr_search region=[60,200,400,800] text=${name} out=found]
  ├ [if condition=${found.exists}]
  │   ├ then:
  │   │   ├ [click use=${found.location}]
  │   │   └ [break]
  │   └ else:
  │       ├ [scroll region=[60,400] dy=-300]
  │       └ [wait ms=200]
[error message="未找到联系人 ${name}"]
```

---

## 六、UI 设计

### 6.1 总体 Tab 结构

Anchor Studio 顶部 Tab Bar：

```
┌────────────────────────────────────────────────────────────────┐
│ [📦 已安装包] [🎬 录制工作台] [🧱 原子库] [📐 手动标注(legacy)] │
└────────────────────────────────────────────────────────────────┘
```

| Tab | 内容 | 状态 |
|---|---|---|
| 📦 已安装包 | 包列表 + 元数据 + 启用/禁用 | 新增 |
| 🎬 录制工作台 | 三种模式的统一编辑入口 | 新增（本 PRD 主要内容） |
| 🧱 原子库 | 所有 atom 的浏览/编辑/测试 | 新增 |
| 📐 手动标注 (legacy) | 现有 07 描述的 Anchor / State / Pack / 推送审核 | 保留为兼容 |

### 6.2 录制工作台

#### 6.2.1 顶部条

```
┌─ 录制工作台 ─────────────────────────────────────────────────┐
│                                                                │
│  创作类型: ◉ Pack（逻辑包）  ○ Atom（原子）                    │
│                                                                │
│  ┌─ Pack 模式时显示 ────────────────────────────────────────┐ │
│  │ 名称: [copy_contact_info_______]                          │ │
│  │ target_app: [微信 ▾]                                      │ │
│  │ 入参: [+ 添加入参] (name: 字符串)                          │ │
│  │ 出参: [+ 添加出参] (nick, phone)                          │ │
│  └──────────────────────────────────────────────────────────┘ │
│                                                                │
│  ┌─ Atom 模式时显示 ────────────────────────────────────────┐ │
│  │ 名称: [find_contact_by_name____]                          │ │
│  │ 子类型: ○ 线性  ○ 多场景  ◉ 程序化                       │ │
│  │ target_app: [微信 ▾]                                      │ │
│  │ 入参: [+ 添加入参] (name: 字符串)                          │ │
│  │ 出参: [+ 添加出参]                                        │ │
│  └──────────────────────────────────────────────────────────┘ │
│                                                                │
└────────────────────────────────────────────────────────────────┘
```

#### 6.2.2 主区（左右分栏）

**左侧：步骤/场景/积木树（约 480px）**

不同模式下渲染不同形态：

```
[Pack / 线性 Atom 模式]
┌─ 步骤列表 ────────────────────────┐
│ 1. [call_atom] ensure_contacts_base│
│ 2. [click] 通讯录          [▶️]    │
│ 3. [wait] 320ms                    │
│ 4. [click] 联系人列表区域   [▶️]   │
│ 5. [ocr_region] ████ → contact_name│
│ 6. [call_atom] verify_xxx          │
│                                     │
│ [+ 调用原子] [+ 区域标注] [+ 等待] │
└────────────────────────────────────┘

[多场景 Atom 模式]
┌─ 场景列表 ────────────────────────┐
│ ▸ from_chat (起点指纹: ...)        │
│   └ 5 步                           │
│ ▸ from_moments (起点指纹: ...)     │
│   └ 4 步                           │
│ ▸ from_search (起点指纹: ...)      │
│   └ 3 步                           │
│                                     │
│ [+ 添加场景]                        │
│                                     │
│ Fallback: ◉ 报错  ○ 调用其他原子   │
└────────────────────────────────────┘

[程序化 Atom 模式]
┌─ 步骤树 ──────────────────────────┐
│ ▼ [loop] max=20                    │
│   ▼ [ocr_search] text=${name}      │
│   ▼ [if] ${found.exists}           │
│     ▼ then:                        │
│       ├ [click] use=${found.loc}   │
│       └ [break]                    │
│     ▼ else:                        │
│       ├ [scroll] dy=-300           │
│       └ [wait] 200ms               │
│ [error] "未找到 ${name}"            │
└────────────────────────────────────┘
```

**右侧：操作区（约 800px）**

```
[非程序化模式]
┌─ 起点截图 ────────────────────────┐
│  [██████████████████████]          │
│  [██████████████████████]          │
│  [██████████████████████]          │
│                                     │
│  [📷 重新截图]  [🔍 查看 OCR 指纹] │
└────────────────────────────────────┘

┌─ 录制控制 ────────────────────────┐
│  [● 开始录制]                       │
│  [+ 调用原子]                       │
│  [+ 区域标注]                       │
│  [+ 插入等待]                       │
│  [+ 插入 OCR 验证]                  │
└────────────────────────────────────┘

┌─ 执行日志 ────────────────────────┐
│  [测试运行结果会显示在这]           │
└────────────────────────────────────┘

[程序化模式]
┌─ 积木库 ──────────────────────────┐
│  分类: [流控] [OCR] [交互] [变量]  │
│                                     │
│  [循环] [条件] [跳出]              │
│  [OCR 搜索] [OCR 提取]             │
│  [点击] [滚动] [输入] [等待]       │
│  [报错] [返回] [调用原子]          │
│                                     │
│  ↓ 拖拽到左侧步骤树                │
└────────────────────────────────────┘

┌─ 入参测试值 ──────────────────────┐
│  name: [张三____]                   │
│  [▶️ 测试运行]                      │
└────────────────────────────────────┘
```

#### 6.2.3 底部工具栏

```
┌────────────────────────────────────────────────────────────────┐
│  [▶️ 测试运行]  [💾 保存]  [📋 复制为模板]  [🗑️ 删除]            │
└────────────────────────────────────────────────────────────────┘
```

### 6.3 录制交互流程

#### 6.3.1 开始录制

```
[用户点击 ● 开始录制]
        ↓
[弹出提示]
"开始录制：3 秒后开始捕获你在锁定窗口内的鼠标和键盘操作。
 录制期间不要切换到其他窗口。"
[3 / 2 / 1 倒计时]
        ↓
[焦点切换到锁定的目标窗口]
[录制器全局 hook 鼠标 / 键盘事件]
        ↓
[用户在目标窗口内操作]
   每个鼠标点击：
     1. 记录屏幕坐标 (sx, sy)
     2. 转换为相对坐标 (rel_x, rel_y) = (sx - win.left, sy - win.top)
     3. 截取点击位置周围 60×60 像素图像 → image_template (base64)
     4. 在点击位置周围 100px 范围内做 OCR → 找到最近文字 → ocr_anchor
     5. 把这一步追加到左侧步骤列表
     6. 实时显示步骤
        ↓
[用户在工作台上点 ⏹️ 停止录制]
   或按 ESC
        ↓
[结束录制，焦点回到工作台]
[左侧步骤列表显示所有捕获的步骤]
```

#### 6.3.2 测试运行

```
[用户点击 ▶️ 测试运行]
        ↓
[执行器读取当前 Pack/Atom 的步骤定义]
        ↓
[起点验证] (Pack/线性 Atom 模式有起点截图时执行)
   截当前屏幕 → OCR → 比对起点 fingerprint
   不符 → 弹窗提示"当前状态不匹配起点，请切换后重试"
        ↓
[顺序执行步骤]
   每步执行时：
     - 在工作台日志区显示当前执行第几步
     - click 步骤：先尝试 image_template 匹配 → OCR 锚点 → 直接坐标
     - 错误（图像/OCR/坐标全失败）→ 高亮该步骤 + 报错
        ↓
[终点验证]
   最后一步若是 assert_state，验证终点 fingerprint
        ↓
[显示总结]
   "✅ 测试通过，耗时 2.4 秒"
   或
   "❌ 第 3 步失败：图像模板匹配失败 + OCR 锚点 '通讯录' 未找到 + 直接坐标点击位置非预期内容
        建议：重新录制此步骤 / 调整 image_template"
```

### 6.4 原子库 Tab

```
┌─ 左侧：分类树 ──┬─ 右侧：原子详情 ───────────────────────────┐
│                  │                                              │
│ 导航归位 (6)     │  名称: ensure_contacts_base                  │
│   ├ 去通讯录基础态│  类型: 多场景原子                            │
│   ├ 去聊天列表    │  target_app: wechat                          │
│   ├ 关闭覆盖层    │  适配版本: 4.0+                              │
│   └ ...           │  入参: 无                                    │
│                  │  出参: 无                                    │
│ 查找定位 (4)     │                                              │
│   ├ 搜索联系人    │  场景列表:                                    │
│   └ ...           │  ▸ from_chat        最近测试 ✅ 2026-04-29  │
│                  │  ▸ from_moments     最近测试 ✅ 2026-04-29  │
│ 内容读取 (4)     │  ▸ from_search      最近测试 ⚠️ 阈值偏低     │
│ 交互操作 (8)     │  ▸ from_official_acc 最近测试 ✅ 2026-04-29  │
│ 朋友圈 (3)       │                                              │
│ 验证等待 (3)     │  被引用次数: 12 个 Pack                       │
│ 流程控制 (3)     │  最近修改: 2026-04-15                         │
│                  │                                              │
│ [+ 新增原子]     │  [✏️ 编辑] [▶️ 测试] [📋 复制] [🗑️ 删除]      │
│                  │                                              │
└──────────────────┴──────────────────────────────────────────────┘
```

点击 ✏️ 编辑跳到 Tab 录制工作台，载入该 Atom 的现有数据。

---

## 七、数据格式

所有 Pack 和 Atom 以 JSON 文件存储：
- Pack：`<client>/packs/<target_app>/<pack_id>.json`
- Atom：`<client>/atoms/<target_app>/<atom_id>.json`

执行器启动时读取所有 JSON 到内存。运行时只读，不动态写入。

### 7.1 Pack JSON Schema

```json
{
  "schema_version": "1.0",
  "type": "pack",
  "id": "copy_contact_info",
  "name": "拷贝通讯录联系人",
  "description": "从任意微信状态进入通讯录，按姓名查找联系人，提取昵称/手机/备注",
  "version": "1.0.0",
  "target_app": "wechat",
  "target_app_version_range": ["3.9.10", null],
  "params": [
    { "name": "name", "type": "string", "description": "目标联系人姓名" }
  ],
  "returns": [
    { "name": "nick", "type": "string" },
    { "name": "phone", "type": "string" },
    { "name": "note",  "type": "string" }
  ],
  "start_fingerprint": null,
  "steps": [
    { "type": "call_atom", "atom": "ensure_contacts_base" },
    { "type": "call_atom", "atom": "find_contact_by_name", "args": { "name": "${params.name}" } },
    { "type": "call_atom", "atom": "open_contact_detail" },
    { "type": "call_atom", "atom": "extract_contact_fields", "out": ["nick", "phone", "note"] },
    { "type": "return", "values": { "nick": "${nick}", "phone": "${phone}", "note": "${note}" } }
  ]
}
```

### 7.2 Atom Schema - linear

```json
{
  "schema_version": "1.0",
  "type": "atom",
  "subtype": "linear",
  "id": "send_message",
  "name": "发送消息",
  "version": "1.0.0",
  "target_app": "wechat",
  "params": [{ "name": "text", "type": "string" }],
  "returns": [],
  "rate_limit": {
    "min_interval_ms": 5000,
    "max_jitter_ms": 2500,
    "daily_cap": 50
  },
  "start_fingerprint": {
    "ocr_keywords": ["发送", "输入"]
  },
  "steps": [
    {
      "type": "click",
      "rel_x": 700, "rel_y": 600,
      "image_template": "data:image/png;base64,...",
      "ocr_anchor": { "text": "输入", "offset": [0, 0] },
      "label": "点击输入框"
    },
    { "type": "input", "text": "${params.text}", "label": "输入消息" },
    { "type": "wait", "ms": 200 },
    {
      "type": "click",
      "rel_x": 1100, "rel_y": 720,
      "image_template": "data:image/png;base64,...",
      "ocr_anchor": { "text": "发送", "offset": [0, 0] },
      "label": "点击发送"
    },
    {
      "type": "assert_state",
      "fingerprint": { "ocr_keywords": ["已发送", "✓"] },
      "timeout_ms": 3000
    }
  ]
}
```

### 7.3 Atom Schema - multi_scenario

```json
{
  "schema_version": "1.0",
  "type": "atom",
  "subtype": "multi_scenario",
  "id": "ensure_contacts_base",
  "name": "回到通讯录基础态",
  "version": "1.0.0",
  "target_app": "wechat",
  "params": [],
  "returns": [],
  "match_threshold": 0.75,
  "scenarios": [
    {
      "name": "from_chat",
      "fingerprint": {
        "ocr_keywords": ["聊天", "消息列表"],
        "region_signatures": [
          { "region": [0, 0, 100, 60], "phash": "..." }
        ]
      },
      "steps": [
        { "type": "click", "rel_x": 50, "rel_y": 100, "image_template": "...", "ocr_anchor": { "text": "通讯录" } },
        { "type": "wait", "ms": 300 },
        { "type": "assert_state", "fingerprint": { "ocr_keywords": ["通讯录"] } }
      ]
    },
    {
      "name": "from_moments",
      "fingerprint": { "ocr_keywords": ["朋友圈"] },
      "steps": [
        { "type": "click", "rel_x": 50, "rel_y": 100, "image_template": "..." },
        { "type": "wait", "ms": 300 },
        { "type": "assert_state", "fingerprint": { "ocr_keywords": ["通讯录"] } }
      ]
    }
  ],
  "fallback": {
    "type": "error",
    "message": "未识别当前状态，无法回到通讯录基础态"
  }
}
```

### 7.4 Atom Schema - programmatic

```json
{
  "schema_version": "1.0",
  "type": "atom",
  "subtype": "programmatic",
  "id": "find_contact_by_name",
  "name": "按姓名查找联系人",
  "version": "1.0.0",
  "target_app": "wechat",
  "params": [{ "name": "name", "type": "string" }],
  "returns": [
    { "name": "found", "type": "boolean" },
    { "name": "location", "type": "point" }
  ],
  "blocks": [
    {
      "type": "loop",
      "max_iter": 20,
      "body": [
        {
          "type": "ocr_search",
          "region": [60, 200, 400, 800],
          "text": "${params.name}",
          "out": "search_result"
        },
        {
          "type": "if",
          "condition": "${search_result.exists}",
          "then": [
            { "type": "click", "use": "${search_result.location}" },
            { "type": "set_var", "name": "found", "value": true },
            { "type": "set_var", "name": "location", "value": "${search_result.location}" },
            { "type": "break" }
          ],
          "else": [
            { "type": "scroll", "region": [60, 400, 400, 800], "dy": -300 },
            { "type": "wait", "ms": 200 }
          ]
        }
      ]
    },
    {
      "type": "if",
      "condition": "!${found}",
      "then": [
        { "type": "error", "message": "未找到联系人 ${params.name}" }
      ]
    },
    {
      "type": "return",
      "values": { "found": "${found}", "location": "${location}" }
    }
  ]
}
```

---

## 八、运行时执行

### 8.1 执行器架构

```
┌─ Pack Runner ──────────────────────────────────┐
│  入口: run_pack(pack_id, params)              │
│                                                 │
│  1. 加载 Pack JSON                             │
│  2. 验证 target_app_version_range              │
│  3. 检查 start_fingerprint（如有）              │
│  4. 顺序执行 steps                              │
│     - call_atom → 委派给 Atom Runner            │
│     - return → 返回值给调用方                   │
│  5. 错误处理: 捕获异常 → 写日志 → 报告调用方     │
└─────────────────────────────────────────────────┘

┌─ Atom Runner ──────────────────────────────────┐
│  按 subtype 路由:                              │
│    linear       → Linear Executor              │
│    multi_scenario → Scenario Matcher + Linear   │
│    programmatic → Block VM                     │
└─────────────────────────────────────────────────┘

┌─ Linear Executor ──────────────────────────────┐
│  顺序执行 steps[]                              │
│  click → 三层 fallback 匹配 → SetCursor + Click │
│  scroll/input/wait → 直接执行                   │
│  ocr_region → 截图 + OCR → 存变量              │
│  assert_state → 截图 + OCR → 比对 fingerprint  │
└─────────────────────────────────────────────────┘

┌─ Scenario Matcher ─────────────────────────────┐
│  截当前屏幕 + OCR                               │
│  对每个 scenario.fingerprint 计算相似度         │
│    score = 0.4 * ocr_keyword_overlap +          │
│            0.4 * region_phash_similarity +      │
│            0.2 * text_layout_similarity         │
│  返回最高分 scenario（> match_threshold）       │
│  否则走 fallback                                │
└─────────────────────────────────────────────────┘

┌─ Block VM ─────────────────────────────────────┐
│  虚拟机模型，递归解释执行 blocks[]              │
│  支持: loop / if / break / return / set_var    │
│  变量作用域: pack_params / atom_params / locals│
│  ${expr} 表达式求值                             │
└─────────────────────────────────────────────────┘
```

### 8.2 三层 Fallback Click 实现

执行器全程通过 `LockService` 与锁定窗口交互，不直接调用 Win32 API。

```python
def execute_click(step):
    session = LockService.getActiveSession()

    # 第一层：图像模板匹配
    if step.image_template:
        screen = LockService.captureWindow()
        match = cv2_match_template(screen, decode_b64(step.image_template))
        if match.confidence > 0.85:
            LockService.click(match.center.x, match.center.y)
            return

    # 第二层：OCR 锚点
    if step.ocr_anchor:
        ocr_result = ocr(LockService.captureWindow())
        anchor_box = find_text_in_ocr(ocr_result, step.ocr_anchor.text)
        if anchor_box:
            cx = anchor_box.center.x + step.ocr_anchor.offset[0]
            cy = anchor_box.center.y + step.ocr_anchor.offset[1]
            LockService.click(cx, cy)
            return

    # 第三层：直接坐标（兜底，必中）
    LockService.click(step.rel_x, step.rel_y)
```

### 8.3 频控

每个 Atom 可声明 `rate_limit`。执行器在每次调用 Atom 前检查：

```python
class RateLimiter:
    def __init__(self):
        self.last_call_at = {}     # atom_id -> timestamp
        self.daily_count = {}      # atom_id -> count
        self.daily_reset_at = {}   # atom_id -> next reset timestamp

    def before_atom(self, atom):
        if not atom.rate_limit:
            return
        rl = atom.rate_limit
        # 重置日计数
        if time.now() > self.daily_reset_at.get(atom.id, 0):
            self.daily_count[atom.id] = 0
            self.daily_reset_at[atom.id] = next_midnight()
        # 日上限
        if self.daily_count[atom.id] >= rl.daily_cap:
            raise RateLimitError(f"{atom.id} 已达日上限 {rl.daily_cap}")
        # 间隔
        elapsed = time.now() - self.last_call_at.get(atom.id, 0)
        required = rl.min_interval_ms / 1000
        jitter = random.uniform(0, rl.max_jitter_ms / 1000)
        if elapsed < required + jitter:
            time.sleep(required + jitter - elapsed)
        # 更新
        self.last_call_at[atom.id] = time.now()
        self.daily_count[atom.id] += 1
```

---

## 九、技术细节

### 9.1 鼠标 / 键盘录制

使用 `pynput` 或 `pyHook`。关键点：

- **全局 hook**：录制时捕获所有屏幕鼠标事件，但只保留发生在锁定窗口客户区内的事件
- **过滤工作台自身的鼠标**：录制时 Anchor Studio 窗口隐藏或最小化，避免误捕
- **键盘输入合并**：连续的字符输入合并为一个 `input` 步骤，遇到回车 / Tab / 鼠标点击时切分
- **时间戳**：每个事件记录相对录制起点的毫秒数，相邻事件之间间隔 > 200ms 时插入 `wait` 步骤

### 9.2 三层数据捕获

每次鼠标点击事件都通过锁定层把屏幕坐标换算成相对坐标，再补齐图像模板和 OCR 锚点：

```python
def capture_click_data(screen_x, screen_y):
    rel_x, rel_y = LockService.screenToWindow(screen_x, screen_y)
    full_screenshot = LockService.captureWindow()

    # 1) 图像模板：60×60 px crop
    template = full_screenshot.crop((rel_x - 30, rel_y - 30, rel_x + 30, rel_y + 30))
    image_template = base64_encode_png(template)

    # 2) OCR 锚点：在点击位置周围 100×100 范围内 OCR，找最近文字
    region = (max(0, rel_x - 50), max(0, rel_y - 50), rel_x + 50, rel_y + 50)
    ocr_results = ocr(full_screenshot.crop(region))
    nearest = find_nearest_text(ocr_results, center=(50, 50))
    ocr_anchor = None
    if nearest and nearest.distance < 30:
        ocr_anchor = {
            "text": nearest.text,
            "offset": [rel_x - nearest.center.x, rel_y - nearest.center.y]
        }

    return {
        "rel_x": rel_x,
        "rel_y": rel_y,
        "image_template": image_template,
        "ocr_anchor": ocr_anchor
    }
```

> 屏幕坐标到窗口相对坐标的换算、窗口截图的实际实现都由锁定层负责，本文不展开。

### 9.3 OCR 状态指纹生成

```python
def generate_state_fingerprint():
    screenshot = LockService.captureWindow()
    ocr_result = ocr(screenshot)

    # 选取置信度 > 0.7 且文字长度 ≥ 2 的关键词
    keywords = [r.text for r in ocr_result if r.confidence > 0.7 and len(r.text) >= 2]
    keywords = list(set(keywords))[:20]  # 去重，最多 20 个

    # 取屏幕几个关键区域的 phash
    regions = [
        (0, 0, screenshot.width, 60),                        # 顶部条
        (0, 0, 100, screenshot.height),                      # 左侧栏
        (screenshot.width - 100, 0, screenshot.width, screenshot.height)  # 右侧栏
    ]
    region_signatures = []
    for r in regions:
        crop = screenshot.crop(r)
        region_signatures.append({
            "region": list(r),
            "phash": phash(crop)
        })

    return {
        "ocr_keywords": keywords,
        "region_signatures": region_signatures
    }
```

### 9.4 状态指纹相似度计算

```python
def fingerprint_similarity(fp1, fp2):
    # OCR 关键词交并比（Jaccard）
    set1, set2 = set(fp1.ocr_keywords), set(fp2.ocr_keywords)
    ocr_score = len(set1 & set2) / max(1, len(set1 | set2))

    # 区域 phash 平均相似度
    region_scores = []
    for r1, r2 in zip(fp1.region_signatures, fp2.region_signatures):
        if r1.region == r2.region:
            distance = hamming_distance(r1.phash, r2.phash)
            region_scores.append(1.0 - distance / 64.0)  # phash 是 64 bit
    region_score = sum(region_scores) / max(1, len(region_scores))

    return 0.6 * ocr_score + 0.4 * region_score
```

> 截图技术（mss / Windows.Graphics.Capture）、DPI 处理、坐标系定义统一由 [11-locking-tech-spec.md](./11-locking-tech-spec.md) 负责，本文不重复。

---

## 十、迁移路径

### 10.1 数据迁移

1. **保留现有 YAML 配置**：客户端运行时同时支持 YAML 和 JSON 加载
2. **提供转换工具**：`scripts/migrate-yaml-to-json.py`，把现有 `coord-map.yml + states.yml + packs/` 转成新版 JSON
3. **新创作走 JSON**：录制工作台直接产出 JSON，不再生成 YAML
4. **兼容期 6 个月**：之后下线 YAML 支持

### 10.2 UI 迁移

1. **第一阶段**：录制工作台作为新 Tab 与现有 Anchor / State / Pack / 推送审核 4 个 Tab 并存
2. **第二阶段**：录制工作台稳定后，把 Anchor / State / Pack 标记为 "legacy"，新建议默认隐藏
3. **第三阶段**：推送审核 Tab 在商用期重新启用，对接代理审核流程

---

## 十一、实施分期

### Phase 0：技术验证（1 周）

**目标**：用 pywechat 跑通端到端，确认技术路径无未知风险。

| 任务 | 产出 |
|---|---|
| 阅读 pywechat 源码，理解微信 4.0 上 pywinauto 的具体用法 | 内部技术摘要文档 |
| 用 Python 脚本（不依赖工作台）实现"打开微信 → 通讯录 → 搜某联系人 → 拷贝资料"端到端 | 可运行的脚本 |
| 验证 mss 截图 + paddleocr OCR + opencv 模板匹配的端到端时延 | 性能基线（目标 < 500ms / 步） |

**完成判定**：脚本能稳定跑通 10 次以上。

### Phase 1：录制工作台 MVP（3 周）

**目标**：能录制并执行简单线性 Pack。

| 任务 | 产出 |
|---|---|
| Anchor Studio 顶部加 Tab Bar：📦 包列表 / 🎬 录制工作台 / 🧱 原子库（空壳）/ 📐 手动标注 (legacy) | UI 骨架 |
| 录制工作台仅实现"线性模式"：起点截图 + 鼠标 hook 录制 + 三层数据捕获 + 步骤列表渲染 | 可录制 |
| Pack Runner（Linear Executor + 三层 fallback click）| 可回放 |
| 测试运行按钮：起点 fingerprint 校验 + 顺序执行 + 终点验证 | 可测试 |
| Pack JSON 序列化 / 反序列化 / 文件持久化 | 可保存 |
| `target_app` 字段（仅元数据，不影响逻辑）| 多平台预留 |

**完成判定**：能从工作台录制一个简单线性 Pack（如"在已经打开的对话框里发送消息"），保存到本地，然后在新会话上回放成功。

### Phase 2：多场景 + 原子能力（3 周）

**目标**：能创作多场景 Atom，Pack 可调用 Atom。

| 任务 | 产出 |
|---|---|
| 录制工作台增加"创作类型"切换（Pack / Atom）和子类型切换（线性 / 多场景） | UI 增强 |
| 多场景模式：N 个场景管理 + 自动 fingerprint 生成 + 场景切换录制 | 可录制 multi_scenario |
| Atom 库 Tab：列表 / 编辑入口 / 测试 / 删除 | 原子库 UI |
| Scenario Matcher 实现 | 运行时状态匹配 |
| Pack 步骤支持 `call_atom` 类型 | Pack 可复用 Atom |
| 频控装饰器（rate_limit 字段 + RateLimiter 实现） | 防封号能力 |

**完成判定**：能创作 `ensure_contacts_base` 多场景原子（包含 5 个场景），Pack 调用它能从任意状态正确回到通讯录。

### Phase 3：程序化能力（4 周）

**目标**：能创作含循环 / 条件 / 变量的 Atom。

| 任务 | 产出 |
|---|---|
| 录制工作台增加"程序化"子类型 | UI 增强 |
| 积木库 + 嵌套步骤树编辑器 | 程序化创作 UI |
| 入参 / 出参声明 UI | 变量绑定 |
| Block VM 实现：loop / if / break / return / set_var / 表达式求值 | 程序化执行 |
| ocr_search 实现（在区域内查找文字并返回坐标） | 动态查找能力 |

**完成判定**：能创作 `find_contact_by_name(name)` 程序化原子，跑通"循环滚动 + OCR 搜索 + 命中点击"。

### Phase 4：造包阶段（持续）

工作台稳定后，团队批量录制原子和包：

| 任务 | 产出 |
|---|---|
| 微信完整原子库（A-G 七类共 ~30 个） | 微信原子库 |
| 微信常见业务 Pack（拷贝通讯录、群发消息、朋友圈互动等 5-10 个） | 业务包集合 |
| 小红书原子库（按需）+ 业务包 | 小红书包集合 |
| 包预置进客户端 build 流程 | 自动化打包 |

### Phase 5：商用化（2-3 周）

| 任务 | 产出 |
|---|---|
| 账号系统 + 角色字段（customer / agent / admin） | 权限基础 |
| Anchor Studio 按角色渲染 Tab | 客户/代理/管理员视图 |
| 推送审核 Tab 重新启用，对接代理审核流程 | 代理工作流 |
| 包版本管理 + 客户端"检查更新"入口 | 包分发能力 |

---

## 十二、技术风险与依赖

### 12.1 技术风险

| 风险 | 严重度 | 缓解 |
|---|---|---|
| OCR 识别精度不足导致状态指纹误判 | 高 | 多维 fingerprint（OCR + phash + layout）；测试时显示相似度分数让人工判断 |
| 微信 4.0 大版本升级导致大量原子失效 | 高 | `target_app_version_range` 检查 + 版本检测通知 + 重录入口 |
| 三层 fallback 全部失败的边界情况 | 中 | 详细错误日志（哪一层失败、为何失败）+ 人工介入提示 |
| 鼠标 hook 与工作台自身 UI 冲突 | 中 | 录制时工作台最小化或全屏遮罩 |
| Block VM 表达式求值的安全性（避免代码注入） | 中 | 受限表达式语法，仅支持变量引用和基础运算，禁止函数调用 |
| 多账号并发执行（同一台机器多个目标 app）| 低 | 当前架构本就 1 机 1 鼠标（07 限制），并发问题不存在 |

### 12.2 依赖

本工作台自身需要引入 / 已有的依赖：

| 依赖 | 用途 | 现状 |
|---|---|---|
| pynput | 全局鼠标 / 键盘 hook（录制用）| 待引入 |
| opencv-python | 图像模板匹配 + phash | 待引入 |
| paddleocr / rapidocr | OCR | 已有 |
| Electron + React + Ant Design | 工作台 UI | 已有 |
| pywechat | 微信操作参考实现（仅 Phase 0 调研用，不入生产）| 待引入 |

下列底层能力由锁定层（[11-locking-tech-spec.md](./11-locking-tech-spec.md)）提供，本工作台直接调用其接口：

| 能力 | 提供方 |
|---|---|
| 锁定窗口截图、DPI 处理、坐标换算、动作执行 | LockService |
| Python 运行时、mss、Windows.Graphics.Capture | LockService |

---

## 十三、决策清单（已锁定）

| 决策点 | 锁定方案 | 决策依据 |
|---|---|---|
| 录制工作台是否能解决全部场景 | 不能独自解决，需配合多场景 + 程序化 | 状态分支和动态查找无法纯线性表达 |
| 平台适配层 | 不要，仅用 `target_app` 元数据字段 | 窗口锁定能力已通用，分多个适配器是过度设计 |
| 包分发 | 包预置进客户端版本，跟版本走 | 开发期不需要包服务器，过度工程 |
| 权限层 | 开发期不做，商用期补 | 当前自己用，未来按 customer / agent / admin 渲染 |
| 数据格式 | JSON 为主，YAML 兼容期 6 个月 | JSON 更适合工作台前端编辑 |
| 频控 | 原子层强制，业务包无法绕过 | 防封号是不可协商的 |
| 坐标存储 | 窗口客户区相对坐标 | 窗口移动不影响回放 |
| 三层 click 数据 | 图像模板 + OCR 锚点 + 相对坐标 | 行业最佳实践（Power Automate） |
| 录制原始数据 | 鼠标事件 + 键盘事件 + 截图 | 不依赖 UIA（微信 4.0 已废） |
| 截图技术 | MVP 用 mss，正式版升 Windows.Graphics.Capture | 后者性能更好但工程量大 |
| 状态匹配阈值 | 默认 0.75，可在 Atom 配置中覆盖 | 实测调参 |
| 测试运行 | 起点 fingerprint 校验 + 终点 assert_state | 双端验证保证可靠性 |
| 多场景上限 | 单 Atom 最多 10 个场景 | 超出说明任务粒度太粗，应拆 Atom |

---

## 十四、术语表

| 术语 | 含义 |
|---|---|
| Pack（逻辑包） | 业务任务级脚本，线性步骤序列，调用 Atom |
| Atom（原子） | 单一职责的可复用能力块，三种子类型 |
| Scenario（场景） | multi_scenario Atom 内的一个状态变体路径 |
| State Fingerprint（状态指纹） | OCR 关键词 + 区域 phash + layout 的组合签名 |
| Three-Layer Click Data（三层点击数据） | 相对坐标 + 图像模板 + OCR 锚点 |
| Block VM | programmatic Atom 的执行虚拟机 |
| Linear Executor | 线性步骤执行器 |
| Scenario Matcher | 多场景状态匹配器 |
| RateLimiter | 频控装饰器 |
| target_app | Pack / Atom 归属的目标平台标识（wechat / xhs / ...）|

---

## 十五、参考资料

| 文档 | 用途 |
|---|---|
| [Power Automate Desktop Recorder](https://learn.microsoft.com/en-us/power-automate/desktop-flows/recording-flow) | 录制器架构参考 |
| [Power Automate Image Matching](https://learn.microsoft.com/en-us/power-automate/desktop-flows/images) | 图像匹配算法参考 |
| [pywechat 项目](https://github.com/Hello-Mr-Crab/pywechat) | 微信 4.0 操作参考实现 |
| [微信 4.0 RPA 深度报告](https://getquicker.net/KC/Kb/Article/1171) | 微信 4.0 渲染机制变化分析 |
| [影刀 RPA 微信实战](https://blog.csdn.net/m0_63268059/article/details/148796278) | 防封号频控经验值 |
| 内部文档 [07-anchor-studio.md](./07-anchor-studio.md) | 现有 Anchor Studio 设计 |
| 内部文档 [11-locking-tech-spec.md](./11-locking-tech-spec.md) | 窗口锁定技术规格 |

---

## 十六、附录：典型业务案例端到端实现

以"拷贝通讻录联系人"为例，展示三类 Atom 配合 Pack 的完整实现。

### 业务任务

输入：联系人姓名 `name`
输出：`{nick, phone, note}`

### Pack 实现

```json
{
  "type": "pack",
  "id": "copy_contact_info",
  "target_app": "wechat",
  "params": [{ "name": "name", "type": "string" }],
  "returns": [
    { "name": "nick", "type": "string" },
    { "name": "phone", "type": "string" },
    { "name": "note", "type": "string" }
  ],
  "steps": [
    { "type": "call_atom", "atom": "ensure_contacts_base" },
    { "type": "call_atom", "atom": "find_contact_by_name", "args": { "name": "${params.name}" } },
    { "type": "call_atom", "atom": "open_contact_detail" },
    { "type": "call_atom", "atom": "extract_contact_fields", "out": ["nick", "phone", "note"] },
    { "type": "return", "values": { "nick": "${nick}", "phone": "${phone}", "note": "${note}" } }
  ]
}
```

### 涉及的 Atom

| Atom | 子类型 | 实现方式 | 工作量 |
|---|---|---|---|
| `ensure_contacts_base` | multi_scenario | 5 个场景录制 | 半天 |
| `find_contact_by_name(name)` | programmatic | 循环 + OCR 搜索 + 条件 | 1 天 |
| `open_contact_detail` | linear | 1 段录制 + 图像模板 | 10 分钟 |
| `extract_contact_fields` | linear | 录制 + 区域标注 OCR | 30 分钟 |

总创作工作量：约 2 天。

---

---

## 十七、附录：微信原子库目录（Phase 4 交付目标）

Phase 4 造包阶段，团队需要系统录制微信原子库。以下是完整目录，开发时按 A → G 顺序实施，每类完成后再进入下一类。

原子 ID 命名规范：`{动词}_{对象}`，全小写下划线，以 `wechat_` 开头（唯一区分 target_app，不需要平台适配层）。

---

### A 类：导航归位（~6 个）

**职责**：从任意状态回到指定基础态。Pack 的第一步通常是调用此类原子。

| 原子 ID | 子类型 | 功能 | 入参 | 出参 |
|---|---|---|---|---|
| `ensure_chat_list` | multi_scenario | 从任意状态回到聊天列表 | — | — |
| `ensure_contacts_base` | multi_scenario | 从任意状态回到通讻录基础态 | — | — |
| `ensure_moments_base` | multi_scenario | 从任意状态进入朋友圈 | — | — |
| `close_overlay` | multi_scenario | 关闭任意弹出浮层（联系人资料卡、预览图、菜单） | — | — |
| `close_search_panel` | linear | 关闭搜索框（按 ESC 或点 X） | — | — |
| `dismiss_notification_banner` | multi_scenario | 关闭顶部消息通知横幅（如有） | — | — |

**录制要求**：`ensure_chat_list` 和 `ensure_contacts_base` 各需覆盖至少 5 种起点场景（聊天中 / 朋友圈 / 搜索结果 / 联系人详情 / 群聊中）。

---

### B 类：查找定位（~5 个）

**职责**：在列表或搜索结果中定位目标联系人 / 对话 / 内容。

| 原子 ID | 子类型 | 功能 | 入参 | 出参 |
|---|---|---|---|---|
| `find_contact_by_name` | programmatic | 在当前通讻录列表中循环滚动查找联系人 | `name: str` | `found: bool` |
| `search_contacts` | linear | 在通讻录搜索框输入关键词并等待结果 | `query: str` | — |
| `search_chat_list` | linear | 在聊天列表搜索框输入关键词 | `query: str` | — |
| `open_chat_with_contact` | linear | 点击搜索结果中的联系人，进入单聊页 | — | — |
| `scroll_list_until_text` | programmatic | 在指定区域滚动直到找到某文字 | `text: str`, `region: rect`, `max_scroll: int` | `found: bool`, `location: point` |

---

### C 类：内容读取（~5 个）

**职责**：从当前页面 OCR 提取结构化数据。

| 原子 ID | 子类型 | 功能 | 入参 | 出参 |
|---|---|---|---|---|
| `extract_contact_fields` | linear | 在联系人资料卡提取昵称 / 手机 / 备注 | — | `nick: str`, `phone: str`, `note: str` |
| `read_last_message` | linear | 读取单聊最后一条消息文本 | — | `text: str`, `is_sent_by_me: bool` |
| `read_group_member_count` | linear | 从群聊头部 OCR 读取群成员数 | — | `count: int` |
| `ocr_fixed_region` | linear | 在固定坐标区域跑 OCR，返回文本 | `region: rect` | `text: str` |
| `extract_wechat_id` | linear | 在联系人资料卡提取微信号 | — | `wechat_id: str` |

---

### D 类：交互操作（~8 个）

**职责**：在微信内执行实际操作，高风险原子声明 `rate_limit`。

| 原子 ID | 子类型 | 功能 | 入参 | 出参 | rate_limit |
|---|---|---|---|---|---|
| `send_text_message` | linear | 在已打开的单聊页输入并发送消息 | `text: str` | — | min_interval=5s, daily_cap=50 |
| `send_image_from_clipboard` | linear | 粘贴剪贴板图片并发送 | — | — | min_interval=5s, daily_cap=30 |
| `open_contact_profile` | linear | 点击联系人头像打开资料卡 | — | — | — |
| `set_contact_remark` | linear | 在资料卡设置备注（需先打开资料卡） | `remark: str` | — | — |
| `add_friend_by_wechat_id` | linear | 通过微信号添加好友并附加验证消息 | `wechat_id: str`, `greeting: str` | — | min_interval=60s, daily_cap=10 |
| `right_click_copy_message` | linear | 右键选中消息→复制 | — | — | — |
| `forward_message` | linear | 右键消息→转发→选目标→确认 | `target_name: str` | — | min_interval=10s |
| `click_link_in_last_message` | linear | 点击最后一条消息中的小程序/H5 链接 | — | — | — |

---

### E 类：朋友圈（~4 个）

**职责**：朋友圈相关操作。均属高风险，强制频控。

| 原子 ID | 子类型 | 功能 | 入参 | 出参 | rate_limit |
|---|---|---|---|---|---|
| `like_current_moment_post` | linear | 双击或点赞当前可见的第一条朋友圈 | — | — | min_interval=30s, daily_cap=100 |
| `comment_current_moment_post` | linear | 长按→评论→输入文字→发送 | `text: str` | — | min_interval=60s, daily_cap=20 |
| `scroll_moments_n_posts` | linear | 向下滚动 N 条朋友圈内容 | `count: int` | — | — |
| `open_contact_moments` | linear | 在联系人资料卡点击"朋友圈"入口 | — | — | — |

---

### F 类：验证等待（~4 个）

**职责**：断言当前状态 / 等待某事件完成，用于步骤间的校验节点。

| 原子 ID | 子类型 | 功能 | 入参 | 出参 |
|---|---|---|---|---|
| `assert_in_chat_single` | linear | 断言当前界面是单聊页（否则报错中断） | `timeout_ms: int = 3000` | — |
| `assert_in_contacts_base` | linear | 断言当前界面是通讻录基础态 | `timeout_ms: int = 3000` | — |
| `wait_for_message_delivered` | linear | 等待发送消息变为"已送达"状态（OCR 检测） | `timeout_ms: int = 5000` | `success: bool` |
| `wait_for_page_stable` | linear | 等待界面 OCR 内容停止变化（页面加载完毕） | `stable_ms: int = 500`, `timeout_ms: int = 5000` | — |

---

### G 类：系统工具（~3 个）

**职责**：客户端元数据和窗口级操作。

| 原子 ID | 子类型 | 功能 | 入参 | 出参 |
|---|---|---|---|---|
| `get_wechat_version` | linear | 通过"帮助→关于"OCR 读取当前微信版本号 | — | `version: str` |
| `check_unread_count` | linear | 在聊天列表 OCR 读取未读消息总数 | — | `count: int` |
| `screenshot_active_area` | linear | 截取当前锁定窗口指定区域并保存到本地 | `region: rect`, `path: str` | — |

---

### Phase 4 交付时序

| 优先级 | 类别 | 原因 |
|---|---|---|
| P0（先做） | A 类 + B 类 + D 类前 3 个 | 所有业务 Pack 的基础依赖 |
| P1 | C 类 + D 类后 5 个 | 数据读取和完整操作能力 |
| P2 | E 类 + F 类 | 朋友圈互动 + 稳定性保障 |
| P3（按需） | G 类 | 工具类，不阻塞业务包 |

---

## 十八、附录：小红书原子库目录（按需实施）

小红书目标 app 通过浏览器锁定，执行方式与微信相同（OCR + 鼠标），仅 `target_app: "xhs_web"` 不同。

以下为最高优先级原子，按业务包需求再扩充：

| 原子 ID | 子类型 | 功能 |
|---|---|---|
| `xhs_ensure_home_feed` | multi_scenario | 从任意状态回到首页信息流 |
| `xhs_open_dm_inbox` | linear | 进入私信收件箱 |
| `xhs_send_dm` | linear | 在已打开的私信对话里发送消息 |
| `xhs_like_current_post` | linear | 点赞当前笔记 |
| `xhs_follow_author` | linear | 关注当前笔记作者 |
| `xhs_comment_current_post` | linear | 在当前笔记发评论 |
| `xhs_extract_author_info` | linear | 从笔记详情页 OCR 提取作者昵称和粉丝数 |
| `xhs_search` | linear | 在搜索框输入关键词 |

---

> 本 PRD 完成后，开发团队可直接按 Phase 0 → Phase 5 顺序实施。每个 Phase 完成后做评审，根据实际情况调整后续 Phase 的范围。

---

## 十九、使用指南（保姆级上手教程）

> 本章面向**完全没用过 Anchor Studio 的操作者**，按实际操作顺序逐步说明。  
> 读完后你应该能独立完成：录制一段微信操作 → 生成 Pack → 测试跑通 → 管理原子库。

---

### 19.1 前置条件（操作前必看）

在打开 Anchor Studio 之前，确保以下两件事已经就绪：

**① 软件已启动，且微信已经"锁定"进主窗口**

- 打开私域客户经营桌面端软件。
- 主界面左侧是会话列表。如果列表里已经有微信窗口的条目（显示 `💬 微信`），说明微信已锁定，可以继续。
- 如果列表是空的：点击顶部栏的"绑定微信"按钮，软件会自动寻找已打开的微信窗口并锁定。锁定成功后，微信窗口会嵌入到软件右侧区域。

**② 微信处于正常可见状态（不是最小化）**

- 录制期间软件会捕获你在微信区域内的所有鼠标点击/滚动/键盘输入，所以微信必须可见并且可以正常操作。

---

### 19.2 打开 Anchor Studio

1. 在软件主界面，找到右上角的 **⚙️ 设置** 图标（或者底部 TAB 栏里的 **🔧 小扳手** 图标），点击它。
2. 弹出的浮层就是 **Anchor Studio**，顶部显示 `Anchor Studio` 标题。
3. 界面顶部有一个下拉框写着"选择 Group"，以及四个 TAB：

| TAB 名称 | 作用 |
|---|---|
| 📦 已安装包 | 查看和运行已经生成好的 Pack |
| 🎬 录制工作台 | 录制操作、生成 Pack（**日常用这里**） |
| 🧱 原子库 | 管理可复用的 Atom（高级用法） |
| 📐 手动标注 (legacy) | 老式手动画坐标方式，一般不用动 |

---

### 19.3 第一次使用：选择 Group（只做一次）

**Group 是什么**：每个目标应用对应一个 Group。微信对应 `wechat`，小红书对应 `xhs`。Group 决定了录制的坐标、Pack、Atom 存在哪个文件夹。

**操作步骤**：

1. 点击顶部的"选择 Group"下拉框。
2. 如果已有 `wechat（🖥️ 桌面应用）`的选项，直接选它，后续步骤正常继续。
3. 如果下拉框是空的，需要新建：
   - 点击"选择 Group"右边的 **`+ 新建 Group`** 按钮。
   - 填写表单：
     - **Group ID**：填 `wechat`（英文、字母开头、无空格）
     - **显示名称**：填 `微信`
     - **类型**：选 `🖥️ 桌面应用（native_app）`
   - 点击"确认"。
4. 下拉框选中你刚建的 Group，顶部会显示 `🖥️ 桌面应用` 的标签。

> **注意**：Group 只需建一次，以后直接选就好。

---

### 19.4 核心操作：录制一段操作并生成 Pack

这是最常用的流程，适合录制"固定步骤的微信操作"，比如"打开联系人详情"、"发一条消息"。

#### 步骤一：切到录制工作台

点击 **`🎬 录制工作台`** TAB。

你会看到顶部工具栏有几个按钮：

```
[ 选择已锁定会话 ▼ ]  [ 开始录制 ]  [ 停止录制 ]  [ 生成Pack ]  [ ▶ 测试当前Pack ]   状态：空闲   步骤数：0
```

#### 步骤二：选择会话

点击"选择已锁定会话"下拉框，从列表里选微信对应的条目（通常显示为 `💬 微信 (wechat)`）。

> 如果下拉框是空的，说明微信还没有锁定，回到 19.1 先完成前置条件。

#### 步骤三：想清楚要录什么

在点"开始录制"之前，先把微信切换到**操作的起点状态**。

比如你要录制"打开联系人详情"，就先让微信显示在联系人列表界面，然后再开始录制。

> **关键原则**：从哪里开始操作，就从哪里开始录制。录制只捕获"开始录制"之后你做的动作。

#### 步骤四：开始录制

点击 **`开始录制`** 按钮。

- 按钮变灰，状态标签变为绿色"**录制中**"。
- 界面下方的步骤列表清空，准备接收新事件。

#### 步骤五：在微信里做操作

正常用鼠标在右侧**微信窗口**里做你想录制的操作：

- **点击**：正常点
- **滚动**：正常滚鼠标滚轮
- **输入文字**：先点击输入框，再打字

每做一个动作，左侧步骤列表会实时新增一行：

```
[1] click   x=320, y=156
[2] click   x=320, y=410
[3] input   text="你好"
[4] key     key=Enter
```

> **注意事项**：
> - 只有在**微信嵌入区域内**的操作才会被捕获，点击软件自己的界面不会被记录。
> - 录制期间不要切换到其他应用，否则鼠标事件会丢失。
> - 操作不需要很快，正常速度即可，步骤之间的停顿会被自动压缩。

#### 步骤六：停止录制

操作完成后，点击 **`停止录制`** 按钮。

- 状态标签变回"**空闲**"。
- 步骤列表保留所有捕获的操作。

#### 步骤七：检查步骤列表

停止后，检查步骤列表是否和你实际的操作一致：

- 每行显示 `[序号] 类型 坐标/文字/按键`
- 如果某个步骤的坐标看起来明显偏差很大，可以点该步骤右侧的 **`legacy 精调`** 按钮，跳到手动标注界面微调。
- 如果有多余的误触步骤，目前还不能在界面上单独删除某一步（后续版本会加），可以重新录制。

#### 步骤八：生成 Pack

确认步骤无误后，点击 **`生成 Pack`** 按钮。

- 软件会自动：
  1. 把录制步骤转成 Pack 格式
  2. 捕获当前微信界面的**起点指纹**（用于运行前验证起点状态正确）
  3. 把 Pack 保存到本地文件（`groups/wechat/packs-v2/recorded_xxx.json`）
- 弹出成功提示：`已生成线性 Pack`（如有部分步骤无法转换会提示忽略数量）。

#### 步骤九：测试 Pack

点击 **`▶ 测试当前 Pack`** 按钮。

- 软件会让微信自动重现刚才录制的所有操作。
- 运行时微信会自动点击，不要碰鼠标和键盘。
- 成功后弹出 `当前 Pack 测试通过`；失败则弹出错误信息，根据提示调整。

> **调试技巧**：如果测试失败，最常见原因是：
> - **起点状态不对**：测试前先手动把微信切回录制时的起点界面。
> - **窗口大小变了**：确保微信窗口在软件里的尺寸没有变化，坐标是按固定尺寸计算的。

---

### 19.5 查看和运行已有的 Pack

点击 **`📦 已安装包`** TAB，可以看到所有已生成的 Pack 列表。

每个 Pack 卡片显示：
- Pack 名称（录制时间戳自动命名，如 `录制流程 14:30:25`）
- 步骤数量
- **▶ 运行** 按钮

点击"运行"会在当前选中的会话里执行这个 Pack。

> **提示**：如果想给 Pack 改一个有意义的名字，目前需要直接编辑本地 JSON 文件（路径见上面步骤八）。

---

### 19.6 原子库（Atom Library）的使用

点击 **`🧱 原子库`** TAB。这里是管理**可复用操作单元**的地方，适合高级用法。

**Atom 和 Pack 的区别**：

| | Pack | Atom |
|---|---|---|
| 定位 | 完整业务流程（如"拷贝联系人"） | 单一可复用能力（如"回到联系人列表"） |
| 创作者 | 你自己录制 | 通常由产品团队维护，预置在软件里 |
| 复杂度 | 线性（A→B→C） | 可以有多个场景分支（从任意状态回到目标状态） |

**在原子库里测试一个 Atom**：

1. 在原子库 TAB 左侧，点击你想测试的 Atom（比如 `ensure_contacts_base`）。
2. 右侧面板顶部选择"会话"（选微信的那个）。
3. 点击 **`匹配场景`** 按钮：系统会截图当前微信界面，分析"现在处于哪个状态"，并列出匹配分数最高的场景。分数 > 0 说明可以运行。
4. 点击 **`运行 Atom`** 按钮：在微信里执行这个 Atom 的步骤序列。
5. 运行结果显示在右侧"运行结果"区域。

---

### 19.7 频控配置（防封号必看）

某些操作有被微信风控的风险（如发消息、添加好友），系统在 Atom 层有强制频控保护。

**频控配置在哪里**：在 Atom 的 JSON 文件里（位于 `groups/wechat/atoms/xxx.json`），有一个 `rateLimit` 字段：

```json
{
  "id": "send_message",
  "name": "发送消息",
  "rateLimit": {
    "minIntervalMs": 5000,
    "maxJitterMs": 2000,
    "dailyCap": 200
  }
}
```

三个参数含义：

| 参数 | 含义 | 示例 |
|---|---|---|
| `minIntervalMs` | 两次调用之间的最短间隔（毫秒） | `5000` = 至少间隔 5 秒 |
| `maxJitterMs` | 在 minInterval 基础上额外加的随机延迟上限（毫秒） | `2000` = 再随机多等 0~2 秒 |
| `dailyCap` | 每天最多调用次数（软件启动后计算，重启清零） | `200` = 当天最多执行 200 次 |

**如何修改**：

1. 用记事本或 VS Code 打开对应的 Atom JSON 文件。
2. 修改 `rateLimit` 字段的数值。
3. 保存文件。软件读取 Atom 时自动加载新配置（无需重启）。

> **建议**：对于发消息类 Atom，`minIntervalMs` 不要设低于 3000（3秒），`dailyCap` 不要超过 500。

---

### 19.8 常见问题（FAQ）

**Q：开始录制后，步骤列表一直是空的，什么动作都没捕获到？**

A：检查以下几点：
1. 你的鼠标点击是不是发生在**微信嵌入区域内**，而不是软件自己的左侧面板或 Anchor Studio 浮层里。
2. 检查软件底部有没有 `Recorder Worker 出错` 的红色提示，如有说明 Python 录制进程启动失败，重启软件重试。
3. 确认 Python 环境已正常安装（首次使用软件时应该已自动下载）。

---

**Q：测试 Pack 时报错"起点指纹不匹配"**

A：Pack 生成时记住了微信界面的"起点状态"。测试前需要把微信手动切回和录制时完全一样的界面，再点"测试当前 Pack"。

---

**Q：录制时误操作了，如何重新录制？**

A：直接再点一次"开始录制"，步骤列表会自动清空，重新开始捕获。

---

**Q：生成 Pack 时提示"忽略 N 个暂不支持事件"**

A：部分操作类型（如右键菜单、拖拽）暂时不能被转换成步骤，会被跳过。忽略数量少（1~2 个）时通常不影响 Pack 功能，可以先测试。如果关键步骤被忽略，需要用"手动标注"补充。

---

**Q：Pack 运行时微信自动点击位置偏了**

A：最常见原因是**窗口大小改变了**。坐标是按录制时的窗口尺寸存储的。确保软件主窗口没有被拖拽改变大小。如果窗口大小确实变了，需要重新录制。

---

**Q：我想让同一个操作对应"从不同界面出发"的多种路径，怎么办？**

A：这需要创建 `multi_scenario` 类型的 Atom（见第四章）。目前 Atom 需要通过编辑 JSON 文件手动创建，不能在录制工作台直接生成。具体格式参考 `groups/wechat/atoms/` 目录下已有的 Atom 文件。

---

**Q：Atom 频控报错"cooldown Xms remaining"**

A：某个 Atom 在冷却时间内被重复调用。等待提示的毫秒数后重试，或者调整该 Atom JSON 文件里的 `rateLimit.minIntervalMs` 值。

---

### 19.9 操作流程速查（总结）

```
日常录制流程（5步）：
─────────────────────────────────────────────────────
① 确认微信已锁定（主界面左侧有微信会话条目）
② 打开 Anchor Studio → 选 Group（wechat）
③ 切到「🎬 录制工作台」→ 选会话 → 点「开始录制」
④ 在微信里正常操作（点击/输入/滚动）→ 点「停止录制」
⑤ 检查步骤列表 → 点「生成 Pack」→ 点「测试当前 Pack」
─────────────────────────────────────────────────────

测试已有 Atom（3步）：
─────────────────────────────────────────────────────
① 切到「🧱 原子库」→ 左侧点击目标 Atom
② 右侧选会话 → 点「匹配场景」（确认分数 > 0）
③ 点「运行 Atom」→ 查看运行结果
─────────────────────────────────────────────────────
```
