<!-- Parent: ../AGENTS.md -->
<!-- Generated: 2026-05-08 | Updated: 2026-05-08 -->

# Window Bind (WeChat Window Locking)

## Purpose
Locks a WeChat hwnd to the shell window and keeps them synchronized: position, size, frame insets, and z-order ownership. Manages session lifecycle, drag-lock detection, and health checking.

## Key Files
| File | Description |
|------|-------------|
| `window-bind.service.ts` | Core service: lock/unlock windows, manage sessions, sync position/size, hide/restore for overlays |
| `size-lock.ts` | Physical size constants: drop zone offsets, status bar height |
| `dpi.ts` | DPI scale factor detection for physical ↔ logical coordinate conversion |
| `lock.service.ts` | Low-level window capture and click injection via visual engine |
| `multi-session.ts` | SessionRegistry: in-memory session storage with state transitions |
| `drag-lock.ts` | Drag-lock detector for automatic session binding on window drag |
| `attach-mode.ts` | Attach mode utilities for window ownership and z-order management |
| `platform-detector.ts` | Detect platform/app from hwnd (WeChat, other IM) and choose icon |
| `window-bind.module.ts` | NestJS module exporting WindowBindService and LockService |

## Session Lifecycle

### Lock (WindowBindService.lockWindow)
1. Resolve platform/group from hwnd via platform detector
2. Capture original window placement (WINDOWPLACEMENT) and bounds
3. Park any active session (show → hide transition)
4. Create new DesktopSession with state='active'
5. Call doShow() to resize child and start async windowSync.lock()

### Active (doShow)
- Resize WeChat window to fit drop zone inside shell (with frame inset compensation)
- Call WindowSyncService.lock() which:
  - Spawns background worker
  - Syncs WeChat position/size on every shell move/resize
  - Sets WeChat as owned window: `GWLP_HWNDPARENT → shell`

### Parked
- Hide WeChat window via ShowWindow(SW_HIDE)
- State='parked'; can be activated later
- Released window no longer receives sync updates

### Destroyed
- Call windowSync.unlock() to stop sync worker
- Restore original bounds or placement
- Remove from SessionRegistry

## Modal Overlay Flow

### hideActiveForOverlay() (called when modal/Settings dialog opens)
1. Set overlayActive = true
2. Clear owner relationship: `GWLP_HWNDPARENT → 0`
   - Otherwise WeChat auto-rises with shell (owned window semantics)
3. Move shell to top via Electron (avoids koffi bigint conversions)
4. Result: shell (+ modal) visible above WeChat

### restoreAfterOverlay() (called when modal closes)
1. Set overlayActive = false
2. Re-establish owner: `GWLP_HWNDPARENT → shell hwnd`
3. Call SetWindowPos(HWND_TOP) to raise WeChat above shell
4. WeChat now auto-stays above shell (owned window behavior)

## For AI Agents

### Working In This Directory
- **Protected Code**: Window binding is explicitly marked @PROTECTED — changes require user permission
- **Frame Inset Compensation**: Always account for window chrome (title bar, borders) when resizing
- **DPI Scaling**: Convert between logical (Electron) and physical (Windows) coordinates using getDpiScale()
- **Bounds Validation**: Check bounds are reasonable (>64×64) before applying; handle zero-size windows
- **Health Checks**: Sessions are validated every 1000ms via IsWindow() call; lost windows fire callbacks

### Common Patterns
- **Get Session**: `windowBind.sessions.get(sessionId)` returns DesktopSession or undefined
- **Get All Sessions**: `windowBind.sessions.getAll()` returns array (filtered by state)
- **Update Session**: `windowBind.sessions.update(sessionId, { state, packStatus, ... })`
- **Remove Session**: `windowBind.sessions.remove(sessionId)`
- **Get Active**: `windowBind.sessions.getActive()` returns currently active session
- **Capture Bounds**: Use `lock.captureWindow(sessionId, region)` to screenshot a region
- **Inject Click**: Use `lock.injectClick()` for automated clicks (uses visual engine for coordinate resolution)

## Window Synchronization (WindowSyncService)
Runs in background worker; called by doShow() and stopped by doHide():
```
while (locked):
  onShellMove/Resize:
    newBounds = getShellBounds()
    physical = toPhysicalCoords(newBounds, dpi)
    newChildBounds = calculateDropZone(physical, frameInsets)
    SetWindowPos(childHwnd, newX, newY, newW, newH, SWP_NOACTIVATE)
```

## Key Constants (size-lock.ts)
```
DROP_ZONE_X_OFFSET = 8px        # Left margin inside shell
DROP_ZONE_Y_OFFSET = 32px       # Top margin (below shell titlebar)
STATUS_BAR_HEIGHT = 48px        # Bottom reserve for status bar
MIN_VALID_WINDOW_SIZE = 64px    # Sanity check for bounds
```

## Dependencies
- `../../toolkit/window-finder/` — Window enumeration, hwnd validation, Win32 bindings
- `../../toolkit/window-sync/` — Background worker for continuous position/size sync
- `../../toolkit/visual-engine/` — Used by LockService for click injection
- `electron` — BrowserWindow for shell hwnd and bounds
- Win32 APIs (via koffi): ShowWindow, SetWindowPos, SetWindowLongPtrW, GetWindowRect, ClientToScreen, DwmGetWindowAttribute

<!-- MANUAL: -->
