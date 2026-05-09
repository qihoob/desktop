<!-- Parent: ../AGENTS.md -->
<!-- Generated: 2026-05-08 | Updated: 2026-05-08 -->

# Pack Runtime (Execution Engine)

## Purpose
Orchestrates automation pack execution. Loads pack definitions, validates scenarios, executes steps with visual element resolution, handles checkpoints for resume, and forwards execution trace events to the overlay window.

This is the **hottest execution path** — most frequently modified for new step types, visual engine improvements, and execution reliability.

## Key Files
| File | Description |
|------|-------------|
| `pack-runner.service.ts` | Orchestrates pack/atom execution; manages run handles, pause/resume, navigation recovery; forwards trace events to overlay |
| `step-executor.service.ts` | Executes individual steps (click, input, scroll, ocr-read, capture, loop, branch); resolves visual anchors and regions via visual engine |
| `loop-executor.ts` | Handles loop step execution with variable interpolation and iteration control |
| `checkpoint.service.ts` | Logs step completion for resume support; persists state to userData directory |
| `human-delay.ts` | Human-like timing delays between actions (varies by step type: click slower than input) |
| `human-behavior.ts` | Utilities for human-like behavior modeling (cursor paths, wait patterns) |
| `wechat-event-monitor.service.ts` | Background monitor for WeChat message/event triggers; runs remaining pack steps when event fires |
| `pack-runtime.module.ts` | NestJS module exporting all pack-runtime services |

## Execution Flow

### Pack Run (pack-runner.service.ts → run)
1. Resolve pack from disk via PackResolverService
2. Detect current UI state via StateDetectorService
3. Validate start fingerprint (state ID + OCR keywords)
4. Open execution trace overlay
5. Execute steps in order with human delays
6. On step failure: detect actual state, navigate back via navigation.yml BFS graph, retry once
7. Validate end state if specified
8. Close trace overlay and return final variables

### Step Execution (step-executor.service.ts → execute)
For each step type:
- **click**: Resolve anchor/region, clamp coordinates to max(0,...), simulate click with human timing
- **input**: Paste text via clipboard, verify via OCR (PASTE_VERIFY region centered on anchor)
- **scroll**: Calculate scroll vector, simulate scroll events
- **ocr-read**: Capture screen region, run OCR, extract text into variable
- **wait**: Pause execution with optional timeout
- **loop**: Execute loop steps with variable interpolation
- **if/else**: Branch on condition evaluation
- **captureScreenshot**: Capture frame for template/fingerprinting

### Visual Element Resolution
1. **Anchor Resolution** (skip if `skipAnchorResolution` flag set):
   - Load anchors from state/scenario definition
   - Match anchors via visual engine: template matching (FFT-NCC via Python visual_engine.py)
   - Return center point with confidence score
2. **Region Clamping**:
   - `execClick` clamps click coordinates: `Math.max(0, resolved_x)` to avoid negative screen coords
3. **Coordinate Mapping**:
   - CoordinateMapService resolves logical anchors to physical screen coordinates
   - LockService.windowToScreen() converts window-local coords to screen coords

## Key Services

### CheckpointService
- Logs each step's completion to `userData/checkpoints/{runId}.json`
- On resume: loads checkpoint, skips completed steps
- Used by recorder and pack execution for long-task recovery

### LoopExecutor
- Expands loop steps with condition checking
- Interpolates variables: `{variable_name}` → value from context
- Tracks iteration state across nested loops

### HumanDelay
- Step-type-aware delays: click (1000-1500ms), input (500-800ms), scroll (200-400ms)
- Adds randomness ±20% to avoid detection
- Skipped between loop iterations to maintain throughput

### StateDetectorService
- Captures screen, runs OCR/template matching against state fingerprints
- Returns current state ID for navigation and validation

## For AI Agents

### Working In This Directory
- Visual engine integration: all `execClick`/`execScroll` coordinate resolution routes through VisualEngineService
- Checkpoint logic: always log completed steps before cleanup
- Human delays: tune via heuristic delays, don't remove or replace with fixed intervals
- Error recovery: the navigation retry (tryNavigateAndRetry in pack-runner) is the primary safety net

### Common Patterns
- **Visual Matching**: Call `visualEngine.ocrOnImage()` or `visualEngine.extract()` (pHash/pixel samples for FFT-NCC)
- **Step Tracing**: Emit `onTrace()` events for overlay updates: `{ type: 'step_started'|'step_done'|'step_error', stepId, stepType, stepLabel }`
- **Anchor Centers**: Use `anchorCenter(anchor)` helper to get [cx, cy] from anchor definition
- **Variable Interpolation**: Use `interpolate(text, variables)` to resolve `{key}` placeholders
- **Region Capture**: Call `lock.captureWindow(sessionId, { x, y, width, height })` for region screenshot

## Template Matching Details
- **FFT-NCC** via Python `visual_engine.py`: normalized cross-correlation in frequency domain
- **Pixel Sampling**: Extract representative pixels for comparison (rotation/scale invariant)
- **pHash**: Perceptual hash for fast similarity (used for scroll/wait verification)
- **Coordinate Clamping**: Ensure click coordinates ≥ 0 to prevent absolute coordinate wrapping to 2^32

## Dependencies
- `../../toolkit/visual-engine/` — Template matching, OCR, pixel sampling
- `../../toolkit/ocr/` — Double-OCR service (fallback OCR)
- `../../toolkit/coordinate-map/` — Anchor-to-screen coordinate resolution
- `../window-bind/` — LockService for window captures and coordinate mapping
- `../state/` — StateDetectorService for UI state detection
- `../resolver/` — PackResolverService for pack/atom definition loading
- `../session-log/` — SessionLogService for execution event logging
- `@shared/anchor-studio-schema` — Type definitions for packs, steps, anchors

<!-- MANUAL: -->
