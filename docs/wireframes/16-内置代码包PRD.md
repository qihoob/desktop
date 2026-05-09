# §13 内置代码包（Built-in Code Packs）

> 版本 1.0 | 2026-05-07  
> 状态：P2 开发中

---

## 一、概述

"代码包"是针对无法通过录制解决的高复杂度任务而内置的 TypeScript 自动化脚本。  
与录制控制包（JSON 描述的步骤序列）不同，代码包直接运行在 Electron 主进程，可以实现：

- **断点续传**：通过 SQLite 记录每条联系人的处理状态，中途停止后下次自动接续
- **反封号策略**：随机人工延迟（320–680 ms）、每分钟≤30次操作、每小时≤1500次操作、每30次操作后长休息（3–8 s）
- **进度推送**：实时向渲染层推送进度事件（`cpack:*:progress`）

---

## 二、已实现代码包

### 2.1 `copy-wechat-contacts` — 微信通讯录批量拷贝

#### 功能

自动遍历微信通讯录列表，逐条点击联系人，OCR 提取详情面板字段，写入本地 SQLite。

#### 触发条件

用户需先手动打开微信 → 通讯录页面，锁定窗口后执行。

#### 算法流程

```
1. 查询 wechat_contacts 表获取 max(scroll_index) → 断点位置
2. 快速滚动到断点位置（无 OCR，50 ms/格）
3. 循环：
   a. OCR 左侧联系人列表（窗口宽 30% 以内）
   b. 过滤：跳过单字母分组标题（A/B/C…）和已知 UI 标签
   c. 对每行未处理联系人：
      - HumanBehavior.beforeOp() — 速率限制 + 随机延迟
      - lock.click() 点击该行
      - 等待 700 ms 让右侧详情面板渲染
      - OCR 右侧面板（窗口宽 30%~100%）
      - 正则解析：昵称 / 微信号 / 手机 / 地区 / 个性签名 / 备注
      - upsertContact() 写入 DB + markDone() 更新断点
      - 推送 progress 事件
   d. 向下滚动 3 格
   e. 对比滚动前后截图 hash，连续 2 次相同 → 到达底部，结束
```

#### 数据表：`wechat_contacts`

| 列 | 类型 | 说明 |
|----|------|------|
| session_id | TEXT | 锁定会话 ID |
| wechat_name | TEXT | 昵称（备注优先） |
| wechat_id | TEXT | 微信号 |
| phone | TEXT | 手机号 |
| remark_name | TEXT | 备注名 |
| region | TEXT | 地区 |
| signature | TEXT | 个性签名 |
| scroll_index | INTEGER | 拍摄时的滚动位次（用于续传定位） |
| captured_at | DATETIME | 采集时间 |

#### IPC 接口

| 频道 | 方向 | 说明 |
|------|------|------|
| `cpack:contacts:start` | renderer→main | 参数：`(sessionId: string, restart: boolean)` |
| `cpack:contacts:stop` | renderer→main | 立即终止当前运行 |
| `cpack:contacts:count` | renderer→main | 返回已采集数量 |
| `cpack:contacts:progress` | main→renderer | 推送 `ContactsProgress` 事件 |

#### 进度事件 `ContactsProgress`

```ts
interface ContactsProgress {
  event: 'started' | 'progress' | 'done' | 'error';
  count?: number;          // 已采集联系人总数
  currentName?: string;    // 当前正在处理的联系人
  scrollIndex?: number;    // 当前滚动位次
  resumeScrollIndex?: number; // 续传起始位次（started 事件）
  message?: string;        // 错误消息（error 事件）
}
```

---

### 2.2 `copy-wechat-chat-history` — 微信聊天记录截屏拷贝

#### 功能

在已打开的聊天窗口中，连续向上滚动并 OCR，采集最近 5 屏聊天内容，写入 SQLite。  
图片消息（OCR 无法识别）统一以 `[图片]` 占位。

#### 触发条件

用户需先打开目标联系人的聊天窗口，再调用该代码包，传入联系人名称。

#### 算法流程

```
1. 清除该联系人已有记录（本次采集为全量 5 屏，不续传）
2. 循环 0–4（最多 5 屏）：
   a. 截取全窗口 → 计算 hash
   b. 若 hash 与上一屏相同 → 已到历史顶端，提前结束
   c. OCR 聊天内容区域（窗口宽 28%～100%）
   d. 文本规范化（合并空白、标注 [图片]）
   e. insertChatScreen() 写入 DB（screen_index = i）
   f. 推送 screen 事件
   g. 向上滚动 5 格，等待 600 ms 渲染
3. 推送 done 事件
```

#### 数据表：`wechat_chat_history`

| 列 | 类型 | 说明 |
|----|------|------|
| session_id | TEXT | 锁定会话 ID |
| contact_name | TEXT | 联系人名称（调用时传入） |
| screen_index | INTEGER | 第几屏（0 = 最新，4 = 最旧） |
| content | TEXT | 该屏 OCR 文本 |
| captured_at | DATETIME | 采集时间 |

#### IPC 接口

| 频道 | 方向 | 说明 |
|------|------|------|
| `cpack:chat-history:start` | renderer→main | 参数：`(sessionId: string, contactName: string)` |
| `cpack:chat-history:stop` | renderer→main | 立即终止当前运行 |
| `cpack:chat-history:progress` | main→renderer | 推送 `ChatHistoryProgress` 事件 |

---

## 三、反封号策略（HumanBehavior）

所有代码包通过 `HumanBehavior` 类统一管理操作节奏：

| 参数 | 值 |
|------|----|
| 标准操作间隔 | 320–680 ms（均匀随机） |
| 最小操作间隔 | 2 000 ms（30 ops/min 上限） |
| 每小时上限 | 1 500 次操作 |
| 每 30 次操作 | 额外休息 3–8 s（打破节奏检测） |
| 鼠标移动 | WindMouse 算法（MouseService 实现，无需代码包额外处理） |

---

## 四、断点续传设计

`copy-wechat-contacts` 使用双重机制：

1. **`completed_items` 表**：每条联系人名称作为 `item_key`，处理完后立即 `markDone()`
2. **`wechat_contacts.scroll_index`**：记录采集时的滚动位次

续传逻辑：
- 查询 `max(scroll_index)` 确定上次到达的位置
- 以 50 ms/格快速滚动到该位置（不做 OCR）
- 继续逐行处理（已完成的行通过 `isDone()` 跳过，无需重新点击）

---

## 五、待办（P3 前端）

- [ ] Anchor Studio "代码包" Tab：展示可用代码包列表、参数输入、启动/停止按钮
- [ ] 运行中浮层进度面板：实时展示 count / currentName / scrollIndex
- [ ] 续传对话框：检测到已有进度时弹出 继续 / 重新开始 / 取消
