<!-- Parent: ../AGENTS.md -->
<!-- Generated: 2026-05-08 -->

# Renderer Module

React-based UI layer for the desktop application. Provides the main control interface, session management, visual automation recording tools, and real-time execution feedback.

## Application Structure

### Entry Points

- **main.tsx** — Renderer process entry point.
- **index.html** — HTML template.
- **App.tsx** — Root React component. Main application frame.

### Overlay Applications

Separate React applications rendered in floating windows for specific UI contexts:

- **RecorderOverlayApp.tsx** — Floating overlay for Anchor Studio recording. Displays the floating console during automation pack recording.

- **ExecutionOverlayApp.tsx** — Floating overlay during pack execution. Real-time step progress and status display.

- **DrawFrameApp.tsx** — Overlay for drawing anchor frames during visual annotation.

## Feature Modules

### Automation Recording & Packing

- **anchor-studio/** — Visual automation recording tool (Anchor Studio). Complete UI for creating automation packs through visual interaction recording. Subdirs:
  - tab-annotate/ — Screenshot annotation UI. ScreenshotCanvas.tsx for on-canvas markup.
  - tab-pack/ — Pack editor UI. Manages pack structure and step configuration.
  - Top-level components: MultiBranchSegmentRecorder.tsx (most-modified), LinearSegmentRecorder.tsx, LoopSegmentRecorder.tsx.

### Main Control Panel

- **control-panel/** — Primary user interface for pack management, session switching, and execution control.

### Session Management

- **add-session/** — UI for adding new WeChat sessions.
- **session-lost/** — UI displayed when a session is disconnected.

### Execution & Feedback

- **approval-overlay/** — Step approval overlay during execution. Manual intervention for conditional branches.
- **pause-dialog/** — Pause/resume dialog for running automation packs.
- **status-bar/** — Real-time status display. Task progress, error states, connection status.

### Data & Settings

- **contact-book/** — Contact management UI.
- **data-dashboard/** — Analytics and reporting dashboard.
- **settings/** — Application settings and preferences.

### Intent & AI Features

- **intent-confirm/** — Intent confirmation dialog. User confirms automation intent before execution.
- **ai-drawer/** — AI suggestion drawer for automation recommendations.

### UI Infrastructure

- **tab-bar/** — Tab navigation between major features.
- **drop-zone/** — File drop zone for pack import.
- **styles/** — Global CSS/styling. Theme definitions.
- **shared/** — Shared renderer components and hooks.
- **bootstrap/** — Renderer initialization and setup.

## Key Patterns

1. **Overlay Pattern**: RecorderOverlayApp, ExecutionOverlayApp, DrawFrameApp are separate React roots for floating windows.
2. **Component Organization**: Feature modules group related UI components (control-panel, settings, data-dashboard).
3. **Shared Utilities**: Reusable components and hooks in shared/ and styles/.
4. **State Management**: App.tsx acts as the root state container; child modules manage local state.
