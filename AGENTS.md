<!-- Generated: 2026-05-08 | Updated: 2026-05-08 -->

# Desktop: WeChat Automation Electron App

## Purpose

Root-level agent guide for the 私域客户经营 desktop application — a WeChat/Douyin/WeChat Work/Xiaohongshu automation engine built on Electron. The app combines NestJS main process services, React UI, Python visual/OCR workers, and pack-based automation scripts.

**Stack**: Electron 30.1.0 + NestJS + React 19 + TypeScript 5.8 + Vite + Vitest

## Key Files

| File | Description |
|------|-------------|
| `package.json` | Project metadata, build scripts, dependencies (NestJS, Electron, React, better-sqlite3, koffi) |
| `electron.vite.config.ts` | Vite configuration for main, preload, renderer with SWC transpiler |
| `electron-builder.yml` | Packager config: app ID, Windows target, NSIS installer, extraResources (python/, groups/) |
| `tsconfig.json` | Base TypeScript config; also tsconfig.node.json (main), tsconfig.web.json (renderer) |
| `vitest.config.ts` | Test runner config |
| `vite.test.config.ts` | Alternative test setup |
| `eslint.config.mjs` | Linting rules |
| `.prettierrc` | Code formatting |

## Subdirectories

| Directory | Purpose |
|-----------|---------|
| `src/` | TypeScript source root (main, renderer, toolkit, groups, shared, preload, tools) |
| `src/main/` | NestJS main process: bootstrap, config, pack runtime, bridge, window management, session tracking |
| `src/renderer/` | React UI: control panels, anchor studio, contact book, settings, status bar, tab bar, overlays |
| `src/toolkit/` | Shared services: screenshot, OCR, visual engine, window tracking, keyboard, mouse, python bridge, UI automation |
| `src/groups/` | Automation packs: wechat/, douyin/, wecom/, xhs-web/ (platform-specific scripts) |
| `src/shared/` | Shared types/schemas: anchor-studio-schema.ts, anchor-studio-recorder.ts |
| `src/preload/` | IPC bridge with whitelist validation (see Common Patterns) |
| `src/tools/` | Anchor Studio UI tools (anchor-studio/) |
| `python/` | Python workers: visual engine, OCR (paddle/rapid), ASR whisper, window sync, window guard, Win32 helpers |
| `docs/` | Documentation and wireframes |
| `e2e/` | Playwright end-to-end tests |
| `resources/` | Build resources: icons, models for ML workers |
| `scripts/` | Build scripts (predev.mjs, etc.) |
| `tests/` | Unit tests |

## For AI Agents

### Working In This Directory

Build and run commands:
```bash
# Install dependencies
pnpm install

# Development mode (watch + rebuild)
pnpm dev

# Build production binaries
pnpm build

# Package for distribution (Windows NSIS installer)
pnpm package

# Run tests
pnpm test

# Watch mode testing
pnpm test:watch

# Coverage report
pnpm test:coverage

# Lint + format check
pnpm lint

# Fix linting/formatting
pnpm lint:fix

# Type check
pnpm typecheck

# Python environment check
pnpm py:check
```

### Common Patterns

**Electron + NestJS + React Integration**
- Main process (NestJS) runs in `src/main/index.ts`, compiled to `out/main/index.js`
- Renderer (React) runs in `src/renderer/`, mounted at `src/renderer/index.html`
- Preload script sanitizes IPC in `src/preload/index.ts`

**IPC Security: Whitelist in src/preload/index.ts**
- `ALLOWED_INVOKE_CHANNELS`: channels renderer can invoke on main (session, pack, settings, contacts, backend proxies, AI, intent, python, anchor studio)
- `ALLOWED_ON_CHANNELS`: event channels renderer can listen to (sessions:update, python:status, backend:status, etc.)
- All other channels blocked at bridge level

**Pack Runtime**
- Automation packs stored in `src/groups/` (wechat/, douyin/, wecom/, xhs-web/)
- Main process orchestrates pack execution via pack-runtime service
- IPC channels: `pack:list`, `pack:run`, `pack:execute`, `pack:stop`, `pack:pause`, `pack:resume`

**Python Workers as Subprocesses**
- Long-lived processes in `python/` communicate via stdin/stdout JSON
- visual_engine.py: unified screenshot + template matching (NCC with FFT) + OCR
- ocr_paddle_resident.py, ocr_rapid_resident.py: OCR engines
- asr_whisper_resident.py: speech recognition
- window_sync_worker.py: WeChat window state tracking
- window_guard_worker.py: HWND monitoring
- win32_helpers.py: Win32 utilities (GetWindowRect, GetClassName, etc.)

**Build Artifact Structure**
- Main: `out/main/index.js` (entry in package.json: "main": "out/main/index.js")
- Renderer: built to dist/
- electron-builder packages to `dist/` with asar + Windows executable

## Dependencies

### Internal
- `src/main` → NestJS modules (bootstrap, config, pack-runtime, bridge)
- `src/renderer` → React components (panels, overlays, settings)
- `src/toolkit` → Shared services (screenshot, OCR, visual engine)
- `src/groups` → Platform-specific packs (wechat, douyin, wecom, xhs-web)
- `python/` → Visual/audio/OCR workers

### External
- **Electron**: 30.1.0 (main process, window management)
- **NestJS**: 10.4.15 (main process framework)
- **React**: 19.0.0 (UI)
- **Ant Design**: 6.3.7 (UI components)
- **Zustand**: 5.0.12 (state management)
- **better-sqlite3**: 12.9.0 (local DB)
- **koffi**: 2.9.0 (Win32 FFI)
- **ws**: 8.18.0 (WebSocket)
- **RxJS**: 7.8.2 (reactive streams)
- **Vite**: 6.3.5 (bundler)
- **SWC**: 1.15.32 (TypeScript transpiler)
- **Playwright**: 1.59.1 (e2e tests)
- **Vitest**: 4.1.0 (unit tests)

### Python
- paddlepaddle, paddleocr (OCR engine)
- rapidocr-onnxruntime (rapid OCR)
- mss (screenshot capture)
- pywinauto, pynput (UI automation)
- Pillow, numpy (image processing)
- onnxruntime (ML inference)

<!-- MANUAL: -->
