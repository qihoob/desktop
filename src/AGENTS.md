<!-- Parent: ../AGENTS.md -->
<!-- Generated: 2026-05-08 | Updated: 2026-05-08 -->

# Source Root: Main, Renderer, Toolkit, Groups

## Purpose

TypeScript source directory containing the Electron application core. Organized into four main pillars: main process (NestJS), renderer UI (React), shared toolkit (services), and automation groups (platform-specific packs).

## Subdirectories

| Directory | Purpose |
|-----------|---------|
| `main/` | **NestJS Main Process** — Electron window lifecycle, IPC handlers, pack orchestration, config management, session tracking, contact book, message monitoring, logging |
| `renderer/` | **React UI** — Control panels, Anchor Studio (visual template editor), settings, status bar, tab bar, overlays (execution, approval, drop zone, intent confirm) |
| `toolkit/` | **Shared Services** — Screenshot, OCR, visual engine, ASR, window finding/tracking/syncing, keyboard/mouse UI automation, python bridge, coordinate mapping |
| `groups/` | **Automation Packs** — wechat/, douyin/, wecom/, xhs-web/ (platform-specific automation scripts, templates, icons) |
| `shared/` | **Shared Types & Schemas** — anchor-studio-schema.ts (template/atom/pack definitions), anchor-studio-recorder.ts (recording metadata) |
| `preload/` | **IPC Security Bridge** — Context bridge exposing sanitized electronAPI (invoke/on/send with whitelist validation) |
| `tools/` | **UI Tools** — anchor-studio/ (template editor UI components) |

## For AI Agents

### Working In This Directory

**main/** — NestJS Bootstrap
```
bootstrap/       → App initialization, service discovery
bridge/          → IPC listeners & handlers for pack, session, config, contacts
code-packs/      → Pack loading, parsing, validation
config/          → Settings persistence (YAML/JSON)
contact-book/    → Contact CRUD operations
local-api/       → REST API for internal use
message-monitor/ → WeChat message event tracking
navigation/      → Window/tab navigation state
pack-runtime/    → Pack executor (script playback, template matching, OCR)
resolver/        → Service resolution, dependency injection
session-log/     → Execution logs & session history
state/           → Main process state management
utils/           → Helpers, window utils
window-bind/     → Window event binding, lifecycle tracking
```

**renderer/** — React Components
```
App.tsx                    → Root app router
DrawFrameApp.tsx           → Drawing overlay (template capture)
ExecutionOverlayApp.tsx    → Execution status overlay
RecorderOverlayApp.tsx     → Recording UI overlay
add-session/               → New session form
anchor-studio/             → Template editor (visual matching UI)
approval-overlay/          → Human approval prompts
bootstrap/                 → App startup UI
contact-book/              → Contact management UI
control-panel/             → Main control interface
data-dashboard/            → Analytics & metrics
drop-zone/                 → File upload area
intent-confirm/            → Intent confirmation dialog
pause-dialog/              → Pause/resume prompts
session-lost/              → Error recovery UI
settings/                  → Application settings
shared/                    → Shared React components
status-bar/                → Window status bar
styles/                    → Global CSS (theme, layout)
tab-bar/                   → Tab navigation
```

**toolkit/** — Services Layer
```
asr/              → Automatic speech recognition (Whisper bridge)
clipboard/        → Clipboard read/write
coordinate-map/   → Screen coordinate transformation (DPI-aware)
evidence-recorder/ → Screenshot evidence capture
file-reader/      → File I/O
keyboard/         → Keyboard input (koffi/pynput bridge)
mouse/            → Mouse input (click, move, drag)
ocr/              → OCR service (rapid/paddle)
python-bridge/    → Subprocess JSON RPC to python/ workers
screenshot/       → Window capture (mss bridge)
ui-automation/    → UI state inspection, element finding
visual-engine/    → Template matching (NCC + FFT), visual processing
web-contents-adapter/ → Renderer IPC adapter
window-finder/    → Window enumeration (hwnd lookup)
window-sync/      → WeChat window state (title, focus, rect)
window-tracker/   → Window lifecycle & DPI tracking
```

**groups/** — Platform Packs
```
wechat/    → WeChat automation templates, actions, scripts
douyin/    → Douyin (TikTok-like) automation
wecom/     → WeChat Work / WeCom automation
xhs-web/   → Xiaohongshu (RED) web automation
```

**shared/** — Type Definitions
```
anchor-studio-schema.ts    → Atom, Branch, Scenario, Pack, Group schema
anchor-studio-recorder.ts  → Recording session types
```

### Common Patterns

**Main Process Architecture (NestJS)**
- Entry: `main/index.ts` compiles to `out/main/index.js`
- Bootstrap via `main/bootstrap/` creates NestJS app + Electron window
- Services decorated with `@Injectable()` for DI
- IPC handlers in `main/bridge/` listen to whitelist in `preload/index.ts`
- Pack runtime: load group → parse atoms → execute on Python backend

**Renderer Architecture (React + Zustand)**
- Root: `renderer/App.tsx` router
- State managed by Zustand stores (in `renderer/shared/`)
- IPC via `window.electronAPI` (sanitized in preload)
- Components mount on `renderer/index.html` entry
- Multiple overlay apps: DrawFrameApp, ExecutionOverlayApp, RecorderOverlayApp

**Toolkit Service Layer**
- Each toolkit module exports a service class (e.g., `ScreenshotService`, `OCRService`)
- Services registered in `toolkit-registry.ts` and `toolkit.module.ts` (NestJS module)
- Python bridge handles async subprocess communication (JSON RPC)
- Visual engine: FFT-based NCC matching + OCR fusion

**Pack Execution Flow**
1. Renderer requests `pack:run` via IPC
2. Main loads pack from `src/groups/{platform}/packs/`
3. Pack-runtime parses atoms (visual steps) and branches (conditionals)
4. For each atom: screenshot → template match (visual-engine) → OCR verify → action (keyboard/mouse)
5. Logs returned to renderer via `pack:status` events

**Coordinate Systems**
- Monitor coordinates (global, DPI-aware)
- Window client coordinates (relative to hwnd)
- Template image coordinates (source image space)
- coordinate-map service bridges these transformations

## Dependencies

### Internal Cross-Module
- main → toolkit (all services via DI)
- main → shared (types)
- renderer → shared (types)
- renderer → toolkit (via IPC proxy in web-contents-adapter)
- toolkit → python/ (python-bridge JSON RPC)

### External
- **Main**: NestJS, Electron, better-sqlite3, ws, RxJS, koffi
- **Renderer**: React, Ant Design, Zustand, RxJS
- **Toolkit**: PIL/numpy (via python bridge), mss, pywinauto, pynput

<!-- MANUAL: -->
