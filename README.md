# 私域客户经营 · 桌面端

Electron 30 + NestJS + React 19 + AntD 6 桌面控制端。
负责感知和控制 Windows GUI 应用（微信桌面版等）以及强制内嵌 Web 平台（小红书等）。

---

## 快速开始

### 环境要求

| 工具 | 版本 |
|---|---|
| Node.js | 20 LTS+ |
| pnpm | 9+ |
| Python | 3.10+（子进程 OCR，需单独安装） |

### 安装

```bash
pnpm install
```

### 本地开发

```bash
pnpm dev
```

Electron 启动后自动打开控制窗口；Renderer 走 Vite HMR。

### 类型检查

```bash
pnpm typecheck
```

### Lint

```bash
pnpm lint          # 检查
pnpm lint:fix      # 自动修复
```

### 测试

```bash
pnpm test              # 单次运行
pnpm test:watch        # 监听模式
pnpm test:coverage     # 覆盖率报告
```

### 打包（Windows NSIS 安装包）

```bash
pnpm package
# 输出：dist/
```

---

## Python 子进程

桌面端依赖 Python 子进程做 OCR（PaddleOCR + RapidOCR）。

### 安装 Python 依赖

```bash
pip install -r python/requirements.txt
```

### 验证依赖

```bash
pnpm py:check
# 或
python python/setup_check.py
```

### 模型文件

模型不随代码仓库分发（体积 > 1GB），需单独下载后放入：

```
resources/models/
├── paddleocr/     # ch_PP-OCRv4_det / rec / cls
├── rapidocr/      # det.onnx + rec.onnx
└── whisper/       # ggml-base.bin（ASR，Sprint 2）
```

---

## 调试

### Electron Main 进程

```bash
# 在 electron.vite.config.ts 主进程构建中加 --inspect
pnpm dev
# 打开 chrome://inspect 连接 9229 端口
```

### Renderer 进程

开发模式自动打开 DevTools（detached）。

### Python 子进程

单独测试 OCR 子进程：

```bash
# 发送一条 JSON 请求
echo '{"id":1,"image_b64":"..."}' | python python/ocr_paddle_resident.py
```

---

## 目录结构

```
src/
├── main/          # Electron Main（NestJS IoC）
│   ├── window-bind/   # Sprint 1：侧边吸附 + 窗口锁
│   ├── bridge/        # Sprint 1：WSS 反向连接
│   ├── pack-runtime/  # Sprint 5：Pack 解释执行
│   ├── resolver/      # Sprint 5：Strategy 选择
│   ├── state/         # Sprint 5：StateDetector
│   └── navigation/    # Sprint 5：NavigationRunner
├── preload/       # Electron Preload（contextBridge）
├── renderer/      # React UI（控制中心 + anchor-studio）
├── toolkit/       # Sprint 2：DoubleOCR / Mouse / Keyboard 等原子能力
├── groups/        # Sprint 6-7：wechat / xhs-web Pack 配置
└── tools/         # Sprint 3-4：anchor-studio 标注工具
python/            # OCR + Win32 子进程脚本
resources/         # 模型 + 出厂 Pack + 坐标地图
```

---

## Groups / Pack 配置格式

每个 Group（业务平台）放在 `src/groups/<groupId>/` 下，包含以下文件：

### group.yml

```yaml
id: wechat            # 唯一标识，与目录名一致
displayName: 微信
type: native_app      # native_app | embedded_web
# embedded_web 时额外字段：
url: https://...
viewportWidth: 1440
viewportHeight: 900
```

### states.yml

定义该平台的可识别界面状态，用于 StateDetector OCR 匹配：

```yaml
platform: wechat
version: '1.0.0'
states:
  main:
    name: main
    display: 微信主界面
    ocrRules:
      - keywords:        # 同一 keywords 数组内 AND
          - 微信
      - keywords:        # 不同 keywords 数组之间 OR
          - 聊天
    windowTitle: 微信    # 可选，与 OCR 结合判断
```

### coord-map.yml

每个状态下可操作的 Anchor 坐标（相对于目标窗口左上角，单位 px）：

```yaml
states:
  main:
    chats_tab:
      id: chats_tab
      type: Point        # Point | Area | List | Input | ...
      x: 34
      y: 70
      ocr_hint: 聊天     # 可选，用于可视化调试
    chat_input:
      type: Input
      x: 340
      y: 828
      w: 740
      h: 60
```

### navigation.yml

定义状态之间的有向边，供 NavigationRunner BFS 路径规划：

```yaml
edges:
  - from: main
    to: chat
    packId: open-chat   # 执行此 Pack 完成状态跳转
```

### packs/\<id\>.yml

原子操作序列。支持的 step 类型：

| type | 必填字段 | 说明 |
|---|---|---|
| `click` | `anchorId` | 点击 Anchor 中心 |
| `input` | `anchorId`, `text` | 输入文本，支持 `{variable}` 插值 |
| `scroll` | `anchorId`, `direction`, `amount` | 滚动（up/down） |
| `waitForState` | `stateId`, `timeoutMs` | 等待界面进入指定状态 |
| `waitForAnchor` | `anchorId`, `timeoutMs` | 等待指定 Anchor 出现 |
| `delay` | `delayMs` | 固定延迟 |

```yaml
id: send-message
name: 发送消息
triggerState: chat     # 可选：在控制中心 Pack 选择器中自动归类
steps:
  - id: step_input
    type: input
    anchorId: chat_input
    text: '{message}'  # 由调用方通过 variables 注入
    clearFirst: true
  - id: step_send
    type: click
    anchorId: send_btn
```

---

## 设计文档

- 桌面端设计：`../docs/03-桌面端设计.md`
- 开发任务单：`../docs/08-桌面端开发任务-P0.md`
- 开发规范：`../docs/开发规范-通用.md`
- 开发进度：`../docs/开发进度.md`
