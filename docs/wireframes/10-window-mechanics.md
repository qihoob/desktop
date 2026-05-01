# 10 - 窗口锁定机制（Win32 实现细节）

> 本文档面向开发者，描述桌面端如何用 Win32 API 实现「视觉包裹」「TAB 切换」「窗口跟随」「自动恢复」等行为。

## 一、关键 Win32 API

| API | 用途 |
|-----|------|
| `GetWindowThreadProcessId` | 通过 HWND 取进程 ID |
| `QueryFullProcessImageName` | 通过进程 ID 取 .exe 路径（识别平台） |
| `GetWindowText` / `GetClassName` | 取窗口标题和类名 |
| `WindowFromPoint` | 屏幕坐标 → HWND（拖拽时识别目标） |
| `IsWindow` | 检查 HWND 是否仍然有效 |
| `GetWindowLongPtr(GWL_STYLE)` | 读窗口样式（保存原始状态） |
| `SetWindowLongPtr(GWL_STYLE)` | 改窗口样式（去边框、去最大化按钮） |
| `GetWindowRect` | 读窗口屏幕坐标（保存原始位置） |
| `SetWindowPos` | 同时设位置 / 尺寸 / Z-Order / 重绘 |
| `ShowWindow` | 显示 / 隐藏 / 最小化 |
| `SetWindowsHookEx(WH_MOUSE_LL)` | 全局鼠标钩子（拖拽监测） |

## 二、核心流程实现

### 2.1 拖拽监测（Drag Detection）

桌面端启动时安装全局低级鼠标钩子：

```typescript
// pseudo-code
const hookProc = (nCode, wParam, lParam) => {
  if (nCode < 0) return CallNextHookEx(...);

  const msg = wParam;
  const data = parseMSLLHOOKSTRUCT(lParam);

  if (msg === WM_LBUTTONDOWN) {
    const hwnd = WindowFromPoint(data.pt);
    if (hwnd === ourMainHwnd) return CallNextHookEx(...);
    dragSession = {
      startHwnd: getRootOwner(hwnd),
      startPoint: data.pt,
    };
  }

  if (msg === WM_MOUSEMOVE && dragSession) {
    if (isPointInDropZone(data.pt)) {
      showDropHighlight(true);
    } else {
      showDropHighlight(false);
    }
  }

  if (msg === WM_LBUTTONUP && dragSession) {
    if (isPointInDropZone(data.pt)) {
      onDropTarget(dragSession.startHwnd);
    }
    dragSession = null;
    showDropHighlight(false);
  }

  return CallNextHookEx(...);
};

SetWindowsHookEx(WH_MOUSE_LL, hookProc, hMod, 0);
```

**注意**：
- WH_MOUSE_LL 是全局钩子，需要单独的消息泵线程
- 钩子回调里不能做耗时操作（< 5ms），重活转 IPC 给主进程
- 必须 `getRootOwner(hwnd)`，因为子控件 HWND 不是顶层窗口

### 2.2 锁定（Lock）

```typescript
async function lockTargetWindow(hwnd: HWND): Promise<SessionLock> {
  // 1. 保存原始状态（关闭时恢复）
  const originalRect = GetWindowRect(hwnd);
  const originalStyle = GetWindowLongPtr(hwnd, GWL_STYLE);
  const originalExStyle = GetWindowLongPtr(hwnd, GWL_EXSTYLE);

  // 2. 移除可调整样式
  let newStyle = originalStyle;
  if (config.removeThickFrame) newStyle &= ~WS_THICKFRAME;
  if (config.removeMaximizeBox) newStyle &= ~WS_MAXIMIZEBOX;
  if (config.removeCaption) newStyle &= ~WS_CAPTION;
  SetWindowLongPtr(hwnd, GWL_STYLE, newStyle);

  // 3. 计算投放区在屏幕中的坐标
  const [shellX, shellY] = mainWindow.getPosition();
  const targetX = shellX + DROP_ZONE_OFFSET_X;  // 380
  const targetY = shellY + DROP_ZONE_OFFSET_Y;  // 40

  // 4. 注入尺寸 + 定位 + 强制重绘
  SetWindowPos(
    hwnd, HWND_TOP,
    targetX, targetY, 1280, 800,
    SWP_FRAMECHANGED | SWP_SHOWWINDOW
  );

  return {
    hwnd,
    originalRect,
    originalStyle,
    originalExStyle,
    sessionId: generateId(),
  };
}
```

### 2.3 解锁（Unlock）

```typescript
async function unlockTargetWindow(lock: SessionLock): Promise<void> {
  if (!IsWindow(lock.hwnd)) return; // 已被关闭，无需恢复

  // 1. 恢复原始样式
  SetWindowLongPtr(lock.hwnd, GWL_STYLE, lock.originalStyle);
  SetWindowLongPtr(lock.hwnd, GWL_EXSTYLE, lock.originalExStyle);

  // 2. 恢复原始位置和尺寸
  SetWindowPos(
    lock.hwnd, HWND_TOP,
    lock.originalRect.x,
    lock.originalRect.y,
    lock.originalRect.w,
    lock.originalRect.h,
    SWP_FRAMECHANGED
  );
}
```

### 2.4 跟随（Follow）

桌面端外壳移动时，激活 TAB 的目标窗口实时跟随：

```typescript
// 在 main.ts 中
mainWindow.on('move', () => {
  const activeLock = sessionManager.getActiveLock();
  if (!activeLock) return;
  if (!IsWindow(activeLock.hwnd)) {
    sessionManager.markLost(activeLock.sessionId);
    return;
  }

  const [shellX, shellY] = mainWindow.getPosition();
  SetWindowPos(
    activeLock.hwnd, null,
    shellX + DROP_ZONE_OFFSET_X,
    shellY + DROP_ZONE_OFFSET_Y,
    1280, 800,
    SWP_NOZORDER | SWP_NOACTIVATE
  );
});
```

**性能注意**：
- `move` 事件可能高频触发（每帧 60Hz），需要防抖（throttle 16ms）
- `SetWindowPos` 是同步阻塞调用，主进程在拖动时不会卡
- 但目标窗口本身的重绘会有延迟，视觉上目标可能落后外壳 1-2 帧

### 2.5 TAB 切换（Switch Active）

```typescript
async function switchActiveTab(newSessionId: string): Promise<void> {
  const oldLock = sessionManager.getActiveLock();
  const newLock = sessionManager.getLock(newSessionId);

  // 1. 隐藏旧 TAB 的目标窗口
  if (oldLock && IsWindow(oldLock.hwnd)) {
    ShowWindow(oldLock.hwnd, SW_HIDE);
  }

  // 2. 显示新 TAB 的目标窗口并定位
  if (IsWindow(newLock.hwnd)) {
    const [shellX, shellY] = mainWindow.getPosition();
    SetWindowPos(
      newLock.hwnd, HWND_TOP,
      shellX + DROP_ZONE_OFFSET_X,
      shellY + DROP_ZONE_OFFSET_Y,
      1280, 800,
      SWP_FRAMECHANGED | SWP_SHOWWINDOW
    );
  } else {
    sessionManager.markLost(newLock.sessionId);
  }

  // 3. 标记新 active
  sessionManager.setActive(newSessionId);

  // 4. 通知 React 端切换控制面板内容
  mainWindow.webContents.send('session:active-changed', newSessionId);
}
```

### 2.6 健康检查（Heartbeat）

每 1 秒检查所有锁定的 HWND 是否仍有效：

```typescript
setInterval(() => {
  for (const lock of sessionManager.allLocks()) {
    if (!IsWindow(lock.hwnd)) {
      sessionManager.markLost(lock.sessionId);
      mainWindow.webContents.send('session:lost', lock.sessionId);
    }
  }
}, 1000);
```

### 2.7 桌面端关闭时清理

```typescript
app.on('before-quit', async () => {
  // 解锁所有 TAB
  for (const lock of sessionManager.allLocks()) {
    await unlockTargetWindow(lock);
  }
  // 卸载全局钩子
  UnhookWindowsHookEx(globalMouseHook);
});
```

## 三、Z-Order 编排

### 3.1 层次

```
[屏幕最上]
   ┌─────────────────────────────────────────┐
   │ 桌面端外壳（Electron BrowserWindow）    │  ← Z = HWND_TOP
   └─────────────────────────────────────────┘
   ┌─────────────────────────────────────────┐
   │ 激活 TAB 的目标窗口                      │  ← Z = 紧贴桌面端下方
   └─────────────────────────────────────────┘
   ┌─────────────────────────────────────────┐
   │ 其他 TAB 的目标窗口                      │  ← Z = HWND_BOTTOM
   │ (但都已 SW_HIDE 隐藏，所以不可见)        │
   └─────────────────────────────────────────┘
[屏幕最下]
```

### 3.2 关键约束

- 桌面端外壳与激活目标窗口的 z-order 是「相邻」关系：外壳 → 激活目标 → 其他系统窗口
- 如果用户点击其他应用的窗口，桌面端会失去焦点。**外壳和激活目标是否一起被压到下层？**
  - **设计决策**：保持系统行为一致 — 用户切到其他应用时，桌面端 + 激活目标都被压到下层
  - 用户切回桌面端时，激活目标自动跟回顶层（监听桌面端的 `focus` 事件）

### 3.3 始终置顶 (HWND_TOPMOST) 的取舍

| 选项 | 优势 | 劣势 |
|------|------|------|
| 不置顶 | 符合用户预期，可被其他应用覆盖 | 用户复制粘贴文本时可能被遮挡 |
| 桌面端置顶 + 目标也置顶 | 始终可见可操作 | 干扰其他工作 |
| 仅在 Pack 执行时置顶 | 平衡 | 状态切换有视觉抖动 |

**默认采用：不置顶**。仅当 Pack 执行时临时置顶（避免被遮挡导致 OCR 失败）。

## 四、坐标系转换

### 4.1 三套坐标系

| 坐标系 | 原点 | 例 |
|------|------|---|
| 屏幕坐标 | 主屏幕左上角 | `SetWindowPos` 用这个 |
| 桌面端外壳坐标 | 外壳左上角 | React DOM 用这个 |
| 投放区坐标（= 目标窗口客户区） | 投放区左上角（即目标窗口左上角） | OCR / Anchor 用这个 |

### 4.2 转换公式

```typescript
// 屏幕坐标 → 投放区坐标
function screenToDropZone(sx: number, sy: number) {
  const [shellX, shellY] = mainWindow.getPosition();
  return {
    x: sx - shellX - DROP_ZONE_OFFSET_X,
    y: sy - shellY - DROP_ZONE_OFFSET_Y,
  };
}

// 投放区坐标 → 屏幕坐标
function dropZoneToScreen(dx: number, dy: number) {
  const [shellX, shellY] = mainWindow.getPosition();
  return {
    x: dx + shellX + DROP_ZONE_OFFSET_X,
    y: dy + shellY + DROP_ZONE_OFFSET_Y,
  };
}

// 锚点（在投放区坐标）→ 屏幕坐标（鼠标点击用）
function anchorToScreenClick(anchor: Anchor) {
  const cx = anchor.x + anchor.w / 2;
  const cy = anchor.y + anchor.h / 2;
  return dropZoneToScreen(cx, cy);
}
```

### 4.3 DPI 处理

```
桌面端启动时强制 PROCESS_PER_MONITOR_DPI_AWARE：
  SetProcessDpiAwareness(PROCESS_PER_MONITOR_DPI_AWARE);

  ↓ 副作用：所有 SetWindowPos 用物理像素

但产品决策：固定 1280×800 + 不考虑缩放（Windows 缩放强制 100%）
  → 用户文档要求"显示设置 → 缩放比例 = 100%"
  → 启动时检测 GetDpiForWindow(mainHwnd)，非 96 DPI 则提示用户
```

## 五、技术风险与边缘场景

### 5.1 多显示器

- 用户把桌面端拖到第二屏 → 跟随逻辑没问题（屏幕坐标统一）
- 第二屏分辨率不同 → 不影响（注入尺寸是固定的 1280×800）
- 第二屏缩放不同 → 启动时已检测，要求统一缩放 100%

### 5.2 全屏游戏 / 受保护窗口

- 全屏 DirectX 游戏 → 桌面端被压底，目标也被压底
- UWP 应用沙箱内的窗口 → SetWindowPos 可能失败 → §2 错误流
- 系统对话框（UAC、登录） → 不可锁定

### 5.3 目标窗口主动改变尺寸

如果目标 .exe 在锁定后调用 `SetWindowPos` 改自己的尺寸（少见，但可能）：

- 桌面端的 `WM_WINDOWPOSCHANGING` 钩子（如果有）可以拦截
- 简单方案：每 200ms 检查一次目标窗口尺寸，发现不对就重新 SetWindowPos
- 更激进：subclass 目标窗口的 WndProc，但需要注入 DLL，**不采纳**（违反"不注入"原则）

### 5.4 目标窗口被最小化

- 用户在任务栏点了目标窗口最小化 → 锁定关系破坏
- 桌面端检测到 `IsIconic(hwnd) === true` → 自动 `ShowWindow(SW_RESTORE)` + `SetWindowPos` 重新定位
- 频率：每 1 秒健康检查时

## 六、性能预算

| 操作 | 预算 | 实测目标 |
|------|------|---------|
| 拖拽监测延迟 | < 50ms | 鼠标释放到投放区高亮关闭 |
| 锁定流程总耗时 | < 1500ms | 拖入到目标窗口贴入投放区 |
| TAB 切换 | < 200ms | 视觉过渡完成 |
| 跟随延迟 | < 16ms | 一帧 60Hz |
| 健康检查 | < 5ms | 每 1 秒一次，不卡 UI |

## 七、与已有代码的对应

| 本文档章节 | 已有代码 | 状态 |
|----------|---------|------|
| 锁定/解锁 | `src/main/window-bind/window-bind.service.ts` | 部分实现，需扩展样式注入 |
| 拖拽监测 | 无 | **新增**：`global-mouse-hook.service.ts` |
| 跟随 | 无 | **新增**：监听 mainWindow.move |
| TAB 切换 | 无 | **新增**：`session-manager.service.ts` |
| 健康检查 | 无 | **新增**：定时器 + IsWindow |
| Anchor 类型简化 | `src/toolkit/coordinate-map/coordinate-map.service.ts` | 删除 DomElement 类型 |

详细实施计划见后续技术评审文档（不在骨线图范围）。
