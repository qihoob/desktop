# 11 - 锁定机制技术规格

> 本文是 [10-window-mechanics.md](./10-window-mechanics.md) 的实现级补充，给开发同学落地用。
> 涵盖：模块拆解、koffi 绑定、数据结构、状态机、IPC 契约、竞态与异常、测试策略。

## 一、模块拆解

### 1.1 新增模块

```
src/main/window-lock/                          # 新增模块
├── window-lock.module.ts                      # NestJS Module 注册
├── win32/
│   ├── win32-bindings.ts                      # koffi FFI 绑定（扩展现有）
│   ├── win32-types.ts                         # HWND/RECT/STYLE 类型
│   └── win32-constants.ts                     # SW_HIDE, WS_THICKFRAME 等
├── global-mouse-hook.service.ts               # 全局鼠标钩子（拖拽监测）
├── window-locker.service.ts                   # 锁定/解锁 单窗口
├── window-follower.service.ts                 # 监听外壳移动 → 目标跟随
├── session-manager.service.ts                 # 多 TAB 会话生命周期
├── session-health.service.ts                  # 健康检查（IsWindow 轮询）
└── platform-detector.service.ts              # 进程名/标题 → 平台 group
```

### 1.2 修改的现有模块

| 文件 | 改动 |
|------|------|
| `src/main/window-bind/window-bind.service.ts` | 重构：把锁定逻辑剥离到 window-locker，本服务仅保留"会话注册" |
| `src/toolkit/coordinate-map/coordinate-map.service.ts` | 删除 DomElement 类型 |
| `src/main/main.module.ts` | 引入 WindowLockModule |
| `src/preload/index.ts` | 暴露 IPC：drag-monitor:* / session:* |
| `src/renderer/index.html` | 主界面改为 TAB 容器 |

### 1.3 模块依赖

```
SessionManager
  ├─→ WindowLocker
  │     └─→ Win32Bindings (koffi)
  ├─→ WindowFollower
  │     └─→ Win32Bindings
  ├─→ SessionHealth
  │     └─→ Win32Bindings
  └─→ PlatformDetector
        └─→ Win32Bindings

GlobalMouseHook (独立)
  └─→ Win32Bindings

PackRunner (现有)
  └─→ SessionManager (查询当前激活 hwnd)
```

## 二、Win32 绑定（koffi）

### 2.1 类型与常量

```typescript
// src/main/window-lock/win32/win32-types.ts
import koffi from 'koffi';

export const HWND = koffi.pointer('HWND', 'void');
export const HHOOK = koffi.pointer('HHOOK', 'void');
export const HMODULE = koffi.pointer('HMODULE', 'void');

export const RECT = koffi.struct('RECT', {
  left: 'long',
  top: 'long',
  right: 'long',
  bottom: 'long',
});

export const POINT = koffi.struct('POINT', {
  x: 'long',
  y: 'long',
});

export const MSLLHOOKSTRUCT = koffi.struct('MSLLHOOKSTRUCT', {
  pt: POINT,
  mouseData: 'uint32',
  flags: 'uint32',
  time: 'uint32',
  dwExtraInfo: 'uintptr_t',
});

// src/main/window-lock/win32/win32-constants.ts
export const GWL_STYLE = -16;
export const GWL_EXSTYLE = -20;

export const WS_THICKFRAME = 0x00040000;
export const WS_MAXIMIZEBOX = 0x00010000;
export const WS_CAPTION = 0x00C00000;

export const SWP_NOZORDER = 0x0004;
export const SWP_NOACTIVATE = 0x0010;
export const SWP_FRAMECHANGED = 0x0020;
export const SWP_SHOWWINDOW = 0x0040;
export const SWP_NOMOVE = 0x0002;
export const SWP_NOSIZE = 0x0001;

export const SW_HIDE = 0;
export const SW_SHOW = 5;
export const SW_RESTORE = 9;

export const HWND_TOP = 0 as unknown;
export const HWND_TOPMOST = -1 as unknown;
export const HWND_NOTOPMOST = -2 as unknown;
export const HWND_BOTTOM = 1 as unknown;

export const WH_MOUSE_LL = 14;
export const WM_LBUTTONDOWN = 0x0201;
export const WM_LBUTTONUP = 0x0202;
export const WM_MOUSEMOVE = 0x0200;
```

### 2.2 函数绑定

```typescript
// src/main/window-lock/win32/win32-bindings.ts
import koffi from 'koffi';
import { HWND, HHOOK, RECT } from './win32-types';

const user32 = koffi.load('user32.dll');
const kernel32 = koffi.load('kernel32.dll');
const psapi = koffi.load('psapi.dll');

// === 窗口操作 ===
export const IsWindow = user32.func('bool IsWindow(HWND hwnd)');
export const GetWindowRect = user32.func('bool GetWindowRect(HWND hwnd, _Out_ RECT*)');
export const SetWindowPos = user32.func(
  'bool SetWindowPos(HWND hwnd, HWND hwndInsertAfter, int x, int y, int cx, int cy, uint32 flags)'
);
export const ShowWindow = user32.func('bool ShowWindow(HWND hwnd, int nCmdShow)');
export const IsIconic = user32.func('bool IsIconic(HWND hwnd)');
export const GetWindowLongPtrW = user32.func(
  'long_ptr GetWindowLongPtrW(HWND hwnd, int nIndex)'
);
export const SetWindowLongPtrW = user32.func(
  'long_ptr SetWindowLongPtrW(HWND hwnd, int nIndex, long_ptr dwNewLong)'
);
export const GetWindowTextW = user32.func(
  'int GetWindowTextW(HWND hwnd, _Out_ uint16* lpString, int nMaxCount)'
);
export const GetClassNameW = user32.func(
  'int GetClassNameW(HWND hwnd, _Out_ uint16* lpClassName, int nMaxCount)'
);
export const WindowFromPoint = user32.func('HWND WindowFromPoint(POINT pt)');
export const GetAncestor = user32.func('HWND GetAncestor(HWND hwnd, uint32 gaFlags)');

// === 进程信息 ===
export const GetWindowThreadProcessId = user32.func(
  'uint32 GetWindowThreadProcessId(HWND hwnd, _Out_ uint32* lpdwProcessId)'
);
export const OpenProcess = kernel32.func(
  'void* OpenProcess(uint32 dwDesiredAccess, bool bInheritHandle, uint32 dwProcessId)'
);
export const CloseHandle = kernel32.func('bool CloseHandle(void* hObject)');
export const QueryFullProcessImageNameW = kernel32.func(
  'bool QueryFullProcessImageNameW(void* hProcess, uint32 dwFlags, _Out_ uint16* lpExeName, _Inout_ uint32* lpdwSize)'
);

// === 全局钩子 ===
export const SetWindowsHookExW = user32.func(
  'HHOOK SetWindowsHookExW(int idHook, void* lpfn, HMODULE hmod, uint32 dwThreadId)'
);
export const UnhookWindowsHookEx = user32.func('bool UnhookWindowsHookEx(HHOOK hhk)');
export const CallNextHookEx = user32.func(
  'long_ptr CallNextHookEx(HHOOK hhk, int nCode, uintptr_t wParam, uintptr_t lParam)'
);
```

### 2.3 高层封装函数

```typescript
// src/main/window-lock/win32/window-utils.ts
export function getWindowTitle(hwnd: HWND): string {
  const buf = Buffer.alloc(512 * 2);  // UTF-16
  const len = GetWindowTextW(hwnd, buf, 512);
  return buf.subarray(0, len * 2).toString('utf16le');
}

export function getProcessExePath(hwnd: HWND): string | null {
  const pidBuf = Buffer.alloc(4);
  GetWindowThreadProcessId(hwnd, pidBuf);
  const pid = pidBuf.readUInt32LE(0);
  if (!pid) return null;

  const PROCESS_QUERY_LIMITED_INFORMATION = 0x1000;
  const handle = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid);
  if (!handle) return null;

  try {
    const pathBuf = Buffer.alloc(1024 * 2);
    const sizeBuf = Buffer.alloc(4);
    sizeBuf.writeUInt32LE(1024, 0);
    if (!QueryFullProcessImageNameW(handle, 0, pathBuf, sizeBuf)) return null;
    const len = sizeBuf.readUInt32LE(0);
    return pathBuf.subarray(0, len * 2).toString('utf16le');
  } finally {
    CloseHandle(handle);
  }
}

export function getRootOwnerWindow(hwnd: HWND): HWND {
  const GA_ROOTOWNER = 3;
  return GetAncestor(hwnd, GA_ROOTOWNER);
}

export function getWindowRect(hwnd: HWND): { x: number; y: number; w: number; h: number } {
  const rect = { left: 0, top: 0, right: 0, bottom: 0 };
  GetWindowRect(hwnd, rect);
  return {
    x: rect.left,
    y: rect.top,
    w: rect.right - rect.left,
    h: rect.bottom - rect.top,
  };
}
```

## 三、核心数据结构

### 3.1 SessionLock

```typescript
// src/main/window-lock/types.ts
export interface OriginalWindowState {
  /** 原始窗口屏幕位置和尺寸 */
  rect: { x: number; y: number; w: number; h: number };
  /** 原始 GWL_STYLE */
  style: number;
  /** 原始 GWL_EXSTYLE */
  exStyle: number;
}

export type SessionLockState =
  | 'locking'      // 正在锁定（注入尺寸中）
  | 'active'       // 当前激活，可见可控
  | 'parked'       // 已锁定但不激活（其他 TAB），目标窗口 SW_HIDE
  | 'frozen'       // 用户冻结，目标窗口隐藏，不接受任务
  | 'lost'         // 目标 HWND 失效
  | 'unlocking';   // 正在解锁

export interface SessionLock {
  sessionId: string;          // 业务 ID（持久化）
  hwnd: bigint;               // 目标 HWND（重启后失效）
  groupId: string;            // 平台标识 wechat/xhs/...
  displayName: string;        // 用户自定义会话名
  state: SessionLockState;
  original: OriginalWindowState;  // 关闭时恢复用
  lockedAt: number;           // 时间戳
  lastActiveAt: number;
  pendingTasks: number;       // 待执行后端任务数
}
```

### 3.2 SessionManager 接口

```typescript
@Injectable()
export class SessionManagerService {
  private sessions = new Map<string, SessionLock>();
  private activeSessionId: string | null = null;

  /** 创建新会话（拖拽锁定后调用） */
  async createSession(hwnd: bigint, groupId: string, displayName: string): Promise<SessionLock>;

  /** 切换激活会话 */
  async setActive(sessionId: string): Promise<void>;

  /** 冻结会话（目标窗口隐藏，不接受任务） */
  async freeze(sessionId: string): Promise<void>;

  /** 解冻 */
  async unfreeze(sessionId: string): Promise<void>;

  /** 销毁会话（解锁目标窗口） */
  async destroySession(sessionId: string): Promise<void>;

  /** 标记失效（HWND 失效时） */
  markLost(sessionId: string): void;

  /** 查询 */
  getActiveSession(): SessionLock | null;
  getSession(sessionId: string): SessionLock | null;
  getAllSessions(): SessionLock[];

  /** 事件 */
  onSessionStateChanged: EventEmitter<{ sessionId: string; from: SessionLockState; to: SessionLockState }>;
  onSessionLost: EventEmitter<string>;
}
```

## 四、状态机

### 4.1 SessionLock 状态转换

```
                          createSession
            null  ────────────────────────────►  locking
                                                    │
                                                    │ lock 成功
                                                    ▼
                                                  active  ◄──────┐
                                                    │            │
                                                    │ setActive  │ setActive
                                                    │ (其他)     │ (回到本会话)
                                                    ▼            │
                                                  parked  ───────┘
                                                    │
                                              user freezes / 后端任务过多
                                                    │
                                                    ▼
                                                  frozen  ───────┐
                                                    │            │
                                                    │ unfreeze   │
                                                    └────────────┘

      [任意状态]                                      │
            │  IsWindow(hwnd) === false              │ destroySession
            ▼                                         ▼
          lost                                    unlocking
                                                      │
                                                      │ unlock 完成
                                                      ▼
                                                    null（销毁）
```

### 4.2 状态对应的副作用

| 状态 | hwnd 可见性 | 鼠标可控 | 接受任务 | TAB 颜色 |
|------|------------|---------|---------|---------|
| locking | 锁定中 | ❌ | ❌ | 加载动画 |
| active | SW_SHOW + 投放区位置 | ✅ | ✅ | 蓝边 + ● 蓝 |
| parked | SW_HIDE | ❌ | ✅（排队） | 灰底 + ● 绿 |
| frozen | SW_HIDE | ❌ | ❌ | 灰底 + ⏸ 灰 |
| lost | 不存在 | ❌ | ❌（拒绝） | 灰底 + ⊗ 红 |
| unlocking | 恢复中 | ❌ | ❌ | 加载动画 |

## 五、IPC 契约

### 5.1 拖拽监测（global-mouse-hook → renderer）

```typescript
// preload 暴露
window.electronAPI.dragMonitor = {
  onDragStart: (cb: (info: { hwnd: bigint; title: string }) => void) => void,
  onDragOverDropZone: (cb: (over: boolean) => void) => void,
  onDragEnd: (cb: (info: { hwnd: bigint; inDropZone: boolean }) => void) => void,
};

// 主进程发送
mainWindow.webContents.send('drag:start', { hwnd, title });
mainWindow.webContents.send('drag:over-dropzone', isOver);
mainWindow.webContents.send('drag:end', { hwnd, inDropZone });
```

### 5.2 会话管理（renderer → main）

```typescript
window.electronAPI.session = {
  // Renderer 主动调用
  create: (params: { hwnd: bigint; groupId: string; displayName: string }) => Promise<SessionLock>,
  setActive: (sessionId: string) => Promise<void>,
  freeze: (sessionId: string) => Promise<void>,
  unfreeze: (sessionId: string) => Promise<void>,
  destroy: (sessionId: string) => Promise<void>,
  list: () => Promise<SessionLock[]>,

  // 事件订阅
  onActiveChanged: (cb: (sessionId: string | null) => void) => void,
  onStateChanged: (cb: (info: { sessionId: string; state: SessionLockState }) => void) => void,
  onLost: (cb: (sessionId: string) => void) => void,
};
```

### 5.3 拖拽到投放区的判定

Renderer 端把投放区屏幕坐标实时同步给主进程（Renderer 知道 React 元素的边界）：

```typescript
window.electronAPI.dropZone = {
  setBounds: (rect: { x: number; y: number; w: number; h: number }) => void,
};

// React 端 useLayoutEffect 监听 div 大小，同步给主进程
useEffect(() => {
  const el = dropZoneRef.current;
  if (!el) return;
  const observer = new ResizeObserver(() => {
    const rect = el.getBoundingClientRect();
    const screenRect = mapClientToScreen(rect);  // 加上窗口位置
    window.electronAPI.dropZone.setBounds(screenRect);
  });
  observer.observe(el);
  return () => observer.disconnect();
}, []);
```

## 六、关键时序

### 6.1 拖拽锁定时序

```
  Renderer        Main             GlobalHook       Win32          Target.exe
     │              │                  │              │              │
     │              │   start hook     │              │              │
     │              │ ◄────────────────┤              │              │
     │              │                  │              │              │
                       (用户开始拖拽)
     │              │                  │   WM_LBDOWN  │              │
     │              │                  │ ◄────────────┤              │
     │              │ drag:start       │              │              │
     │ ◄────────────┤                  │              │              │
     │              │                  │              │              │
     │              │                  │   WM_MMOVE   │              │
     │              │                  │ ◄────────────┤              │
     │              │ drag:over-dz     │              │              │
     │ ◄────────────┤                  │              │              │
     │              │                  │              │              │
                       (用户释放)
     │              │                  │   WM_LBUP    │              │
     │              │                  │ ◄────────────┤              │
     │              │ drag:end         │              │              │
     │ ◄────────────┤                  │              │              │
     │              │                  │              │              │
     │ session:create                  │              │              │
     │─────────────►│                  │              │              │
     │              │ GetWindowRect                   │              │
     │              │────────────────────────────────►│              │
     │              │ ◄────────────────────────────────              │
     │              │ GetWindowLongPtr GWL_STYLE                     │
     │              │────────────────────────────────►│              │
     │              │ ◄────────────────────────────────              │
     │              │ SetWindowLongPtr (~WS_THICKFRAME)              │
     │              │────────────────────────────────►│─────────────►│
     │              │ SetWindowPos(380+shellX, 40+shellY, 1280, 800) │
     │              │────────────────────────────────►│─────────────►│ (resize)
     │              │ ◄────────────────────────────────              │
     │ ok           │                  │              │              │
     │ ◄────────────┤                  │              │              │
     │              │ session:state-changed (active)                 │
     │ ◄────────────┤                  │              │              │
```

### 6.2 TAB 切换时序

```
  Renderer        Main          Win32      OldTarget    NewTarget
     │              │              │           │            │
     │ session:set-active(B)       │           │            │
     │─────────────►│              │           │            │
     │              │ ShowWindow(SW_HIDE)      │            │
     │              │─────────────►│──────────►│            │
     │              │              │           │ (隐藏)      │
     │              │ ShowWindow(SW_SHOW)      │            │
     │              │─────────────►│──────────────────────►│
     │              │              │           │            │ (显示)
     │              │ SetWindowPos(投放区坐标)                │
     │              │─────────────►│──────────────────────►│
     │              │              │           │            │ (定位)
     │ ok           │                                        │
     │ ◄────────────┤                                        │
     │              │ session:active-changed(B)              │
     │ ◄────────────┤                                        │
     │ (UI 切换控制面板内容)                                    │
```

## 七、竞态与异常处理

### 7.1 主要竞态

| 竞态 | 处理 |
|------|------|
| 用户拖拽时桌面端被移动 | 冻结桌面端在拖拽期间不可移动（`mainWindow.setMovable(false)`），拖拽结束恢复 |
| 锁定过程中目标进程崩溃 | 锁定操作使用 try/catch，每步检查 IsWindow，失败则中止并清理 |
| 多 TAB 同时切换（用户连点 TAB） | SessionManager 用 mutex 串行化 setActive 调用 |
| 桌面端关闭时仍在执行 Pack | before-quit 等待 PackRunner 优雅退出（最多 3 秒），超时强制终止 |
| 同一个 hwnd 被多个 sessionId 持有 | createSession 之前查重，已存在则提示用户切到该 TAB |

### 7.2 锁定 / 解锁的原子性

```typescript
async function lockTargetWindow(hwnd: bigint): Promise<SessionLock> {
  // 1. 先做所有可能失败的"读"操作
  if (!IsWindow(hwnd)) throw new LockError('window-not-exists');
  const original = await captureOriginalState(hwnd);

  // 2. 再做修改操作（失败也能从 original 恢复）
  try {
    await applyStyleChanges(hwnd, original.style);
    await applySizePosition(hwnd);
    return buildSessionLock(hwnd, original);
  } catch (err) {
    // 回滚：尝试恢复原始状态
    await restoreOriginalState(hwnd, original);
    throw new LockError('lock-failed', err);
  }
}
```

### 7.3 异常退出的恢复

桌面端被强杀时无法解锁目标窗口，留下"被改过样式"的目标。处理：

1. **持久化原始状态**：每次 createSession 时把 SessionLock（含 original）写到 `%APPDATA%\siyu-desktop\sessions.json`
2. **下次启动时读取**：检查上次未解锁的 SessionLock，如果对应 hwnd 仍存在，提示用户"恢复或继续锁定"
3. **目标窗口被关再开**：用户重启目标，HWND 是新的，旧 SessionLock 失效（产品上不支持自动重连）

### 7.4 全局钩子的异常处理

低级钩子回调里抛异常会被 Windows 静默吞掉，导致钩子被卸载：

```typescript
const safeHookProc: HookProc = (nCode, wParam, lParam) => {
  try {
    if (nCode < 0) return CallNextHookEx(hhk, nCode, wParam, lParam);
    handleMouseEvent(wParam, lParam);
  } catch (err) {
    console.error('[mouse-hook] callback error:', err);
    // 不抛出，继续返回
  }
  return CallNextHookEx(hhk, nCode, wParam, lParam);
};
```

钩子还需要单独的消息泵线程，主进程的 Electron 事件循环不会泵 WH_MOUSE_LL 消息：

- 方案 A：用 worker_thread 跑 GetMessage/DispatchMessage 循环
- 方案 B：把钩子放到 Electron 主进程的 PeekMessage 循环里（macOS 也行但桌面端只支持 Windows）

**采用方案 B**，因为 Electron 主进程已经在泵消息，钩子可直接挂上。

## 八、性能与资源

### 8.1 性能预算

| 操作 | 预算（P50） | 预算（P99） |
|------|------------|------------|
| 锁定流程（拖入到完成） | 800ms | 1500ms |
| 解锁流程 | 200ms | 500ms |
| TAB 切换 | 150ms | 300ms |
| SetWindowPos 单次 | 5ms | 50ms |
| IsWindow 健康检查 | 0.1ms | 1ms |
| 钩子回调 | 0.5ms | 5ms |

### 8.2 资源占用

| 项 | 数值 |
|----|------|
| 全局钩子额外 CPU | < 0.5%（仅鼠标移动时） |
| 健康检查内存 | 24 字节 × N session（忽略不计） |
| 桌面端跟随 throttle | 16ms（60Hz） |

## 九、测试策略

### 9.1 单元测试

| 测试对象 | 用例 |
|---------|------|
| Win32 类型转换 | RECT/POINT 互转、UTF-16 ↔ UTF-8 字符串 |
| PlatformDetector | 进程名/标题 → groupId 的全部 mapping |
| SessionManager 状态机 | 所有状态转换合法/非法路径 |
| 坐标系转换 | screen ↔ dropZone ↔ anchor 三套坐标 |

### 9.2 集成测试（需要 Windows 环境）

| 测试 | 描述 |
|------|------|
| 锁定记事本 | 锁定一个 notepad.exe，验证尺寸/样式注入 |
| TAB 切换记事本×2 | 锁定两个 notepad，切换时验证显示/隐藏 |
| 跟随 | 锁定 notepad，移动桌面端，验证 notepad 跟随 |
| 解锁恢复 | 锁定后解锁，验证 notepad 完全恢复原状 |
| 异常退出恢复 | kill 桌面端进程后重启，验证 sessions.json 恢复流程 |
| 健康检查 | 锁定 notepad 后手动关闭，1 秒内检测到失效 |

### 9.3 不可自动测试的场景

- 拖拽全局钩子（需要真实鼠标按键事件）
- 多显示器（需要物理多屏）
- 高 DPI 场景（需要不同分辨率屏幕）

这些走人工 QA 用例。

## 十、实施里程碑

### Milestone 1：基础锁定（Sprint 8 W1）
- Win32 绑定 + 类型
- WindowLockerService（lock / unlock 单窗口）
- 锁定 notepad 验证

### Milestone 2：会话管理（Sprint 8 W2）
- SessionManagerService + 状态机
- IPC 契约联通
- 主界面 TAB Bar 接入

### Milestone 3：拖拽监测（Sprint 9 W1）
- GlobalMouseHookService
- 投放区高亮
- 平台识别

### Milestone 4：跟随 + 健康检查（Sprint 9 W2）
- WindowFollowerService
- SessionHealthService
- 异常恢复 sessions.json

### Milestone 5：联调与产品验证（Sprint 10）
- 全平台拖拽锁定测试（微信 / 千牛 / 浏览器）
- Pack 执行集成
- 用户验收
