<!-- Parent: ../AGENTS.md -->
<!-- Generated: 2026-05-08 | Updated: 2026-05-08 -->

# Main Process (NestJS)

## Purpose
Main Electron process orchestrating WeChat automation. Manages IPC bridge between renderer and system services, session/window binding, pack execution, and plugin architecture.

## Key Files
| File | Description |
|------|-------------|
| `index.ts` | Electron app entry point; initializes NestJS bootstrap, creates shell window, registers IPC handlers, manages WebSocket bridge to backend |
| `main.module.ts` | Root NestJS module importing all domain modules |
| `draw-frame.controller.ts` | IPC handler for Anchor Studio overlay window drawing frame selection (template/region capture) |
| `recorder-overlay.controller.ts` | IPC handler for recorder overlay window lifecycle and execution trace event forwarding |

## Subdirectories
| Directory | Purpose |
|-----------|---------|
| `bootstrap/` | App startup: NestJS bootstrapping, Python environment detection, settings initialization |
| `bridge/` | WebSocket bridge to backend: intent receiving, result reporting, AI suggestions |
| `code-packs/` | Code pack implementations: WeChat contact/history copy utilities |
| `config/` | Configuration paths and environment setup |
| `contact-book/` | Contact management: local contact storage and sync |
| `local-api/` | Local REST API server for Anchor Studio and recorder |
| `message-monitor/` | WeChat message monitoring and event triggers |
| `navigation/` | WeChat UI navigation helpers (screen state transitions) |
| `pack-runtime/` | **HOTTEST PATH** — Pack execution engine: step executor, atom runner, checkpoint resume |
| `resolver/` | Pack/atom resolver: loads and validates packs from disk |
| `session-log/` | Session execution logging: records pack runs, atom traces, step events |
| `state/` | App state: WeChat window state detector, current screen recognition |
| `utils/` | Utilities: sleep, abort signals, JSON file I/O |
| `window-bind/` | WeChat window binding/locking: hwnd management, size locking, position sync |

## Architecture Notes

### IPC Channels (Whitelisted)
All IPC channels are whitelisted in `src/preload/index.ts`. Pack runtime channels include:
- `pack:run` — Run a pack (returns final variables)
- `pack:execute` — Run a pack with parameter validation and return mapping
- `pack:stop` — Abort pack execution
- `pack:pause` / `pack:resume` — Pause/resume execution
- `checkpoint:*` — Resume checkpoint support

### Window Binding
`window-bind/` locks a WeChat hwnd to the shell window and keeps them synced (position, size, focus). WeChat is set as an owned window (`GWLP_HWNDPARENT`) so it auto-stays above the shell. Modal overlays temporarily clear the owner relationship.

### Session Tracking
Each locked WeChat window is a `DesktopSession` with state (active/parked/lost), pack status (running/paused/idle), and stored hwnd. Sessions persist until destroyed via IPC.

### Backend Integration
WebSocket bridge (`bridge/`) connects to backend at startup. Receives automation intents, sends execution results, handshakes with device fingerprint. Manual confirmation mode waits for user approval before running packs.

### Pack Execution Flow
1. **Resolver** (`resolver/`) loads pack definition from disk
2. **PackRunnerService** (`pack-runtime/pack-runner.service.ts`) orchestrates execution
3. **StepExecutorService** (`pack-runtime/step-executor.service.ts`) executes individual steps (click, input, scroll, etc.)
4. **CheckpointService** (`pack-runtime/checkpoint.service.ts`) logs step completion for resume support
5. **TraceOverlay** forwards execution events to the execution trace window

## For AI Agents

### Working In This Directory
- Modify only domain-specific modules — don't touch bootstrap or bridge unless changing startup sequence.
- Window binding is protected; changes require explicit user permission.
- All new IPC channels must be whitelisted in `src/preload/index.ts`.
- Pack runtime is the busiest path; optimize carefully with performance testing.

### Common Patterns
- **IPC Handlers**: Use `ipcMain.handle(channel, async (...) => { ... })` with whitelisted channels.
- **Service Injection**: NestJS @Injectable services injected via constructor.
- **Session Context**: Always validate `sessionId` against active sessions via `WindowBindService.sessions.get()`.
- **Async Operations**: Use `AbortController` for pack cancellation (stop/pause flow).
- **Logging**: Console.log calls are appended to `lock-debug.log` for offline diagnostics.

## Dependencies
- `@nestjs/common` — Dependency injection, module system
- `electron` — Electron IPC, window management
- `reflect-metadata` — NestJS reflection
- `./toolkit/` — Visual engine, OCR, coordinate mapping, window finding
- `./src/preload/` — Renderer context bridge (whitelisted IPC)

<!-- MANUAL: -->
