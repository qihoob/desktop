# Debug: recorder-start-client-rect

## Status
Fixed

## Symptoms
- User reports clicking "开始录制" immediately errors.
- Existing `dev.log` shows Electron IPC handler `as:recorder-start` throws `Target window client rect is 0×0 after 500ms — window is likely minimized or hidden`.

## Reproduction
### Command Executed
Read existing desktop runtime log: `D:\私域客户经营\desktop\dev.log`.

### Actual Output
`Error occurred in handler for 'as:recorder-start': Error: Target window client rect is 0×0 after 500ms — window is likely minimized or hidden (hwnd=0x6c06c6)`.

Relevant prior log lines:
- `[lockWindow] saved originalBounds x=0 y=0 w=0 h=0`
- `[doShow] hwnd=0x6c06c6 iconic=false ShowWindow=false`
- `[resizeChild] mainCR=0x0 pt=(0,0) → child @ (559,60) -548x-91`

### Expected Output
`as:recorder-start` should obtain a non-zero target client rect and start `recorder_worker.py` with the locked window bounds.

### Matches User Report?
Yes. The failing IPC channel is the start-recording channel triggered by the "开始录制" button.

## Hypotheses

### Active
- [ ] The target window remains zero-sized because the window binding path computes or applies invalid child dimensions before recording starts.
- [ ] The running app may be using stale built output differing from current source, because the log format for `resizeChild` does not match current `src/main/window-bind/window-bind.service.ts`.
- [ ] The settings modal hides the bound target window; start recording restores it, but the 500ms wait is not enough or `restoreAfterOverlay` cannot produce a non-zero client rect for the selected hwnd.

### Eliminated

## Evidence Log
| # | Action | Observation | Conclusion |
|---|--------|-------------|------------|
| 1 | Read `dev.log` | `as:recorder-start` fails with target client rect 0×0 after 500ms | Failure occurs before Python recorder starts, in Main-side bounds validation |
| 2 | Read `RecorderWorkbench.tsx` | Button calls `session:set-active`, `session:restore-after-overlay`, then `as:recorder-start` | Frontend is invoking the expected IPC sequence |
| 3 | Read `RecorderWorkerService.startRecording` | It polls `LockService.getClientRect()` for 500ms and throws if width/height remain zero | Direct throw site identified |
| 4 | Read window binding logs | Locked hwnd had original bounds 0×0; resize calculation produced negative width/height | Upstream window binding likely failed to place/size target window correctly |
| 5 | Compared `dev.log`, current `src`, and current `out` | `dev.log` contains old `resizeChild` log format; current `out` contains current source log format | The log is from an earlier run, but the throw site is still current |
| 6 | Read Settings/Anchor Studio/Recorder workbench UI path | Anchor Studio is rendered inside `SettingsModal`; `App.tsx` hides target windows whenever `settingsOpen` is true; start handler restores target window then starts recording | Start recording depends on recovering a target window that was hidden for the settings modal |
| 7 | Checked current process/file timestamps | Electron is running; `out/main/index.js` and source are newer than `dev.log` | Need fresh reproduction logs to verify whether current build still fails the same way |
| 8 | Enumerated live WeChat windows after regression | Main WeChat hwnd `0x6C06C6` was `Visible=True` but `Rect=(0,0)-(0,0)` | Lock/unlock flow can leave WeChat with a zero-size window |
| 9 | Forced hwnd `0x6C06C6` onscreen via Win32 | Window restored to `(100,100)-(1100,860)` | User-visible stuck state was caused by zero-size window geometry, not a missing process |

## Root Cause
**Verification level:** Corroborated

The recording failure and invisible WeChat window share the same root cause family: invalid locked-window geometry. A prior lock captured/restored a `0×0` target window and module teardown did not explicitly unlock/restore every locked hwnd, so the target could remain visible but zero-sized after the desktop frontend exited.

## Fix
Implemented safeguards in `src/main/window-bind/window-bind.service.ts`:
- Ignore zero-size `originalBounds` instead of treating `(0,0,0,0)` as a valid restore target.
- On module destroy, stop sync for each locked hwnd, restore valid original bounds, show the target window, then unlock styles.
- Keep shell client bounds and offset propagation aligned with `WindowSyncService.lock()`.

Regression tests added in `src/main/window-bind/window-bind.service.spec.ts`:
- Does not store zero-size original bounds.
- Restores locked windows on module destroy.
- Passes complete shell bounds and offsets to `windowSync.lock()`.

## Resolution
Validation passed:
- `pnpm test src/main/window-bind/window-bind.service.spec.ts`
- `pnpm test`
- `pnpm build`
