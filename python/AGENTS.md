<!-- Parent: ../AGENTS.md -->
<!-- Generated: 2026-05-08 | Updated: 2026-05-08 -->

# Python Workers: Visual, OCR, ASR, Window Sync

## Purpose

Long-lived Python subprocess workers providing vision, OCR, speech recognition, and window synchronization for the Electron desktop app. Each worker communicates with the main process via stdin/stdout JSON RPC protocol.

**Design**: Resident processes (not CLI tools) that receive JSON commands and stream results back. This avoids repeated process spawn overhead and keeps large ML models resident in memory.

## Key Files

| File | Description |
|------|-------------|
| `visual_engine.py` | **Unified visual processor** — screenshot capture + multi-scale NCC template matching (FFT-based) + RapidOCR fusion; direct score verification; single entry point for all visual operations |
| `asr_whisper_resident.py` | **Speech recognition** — Whisper model resident worker; transcribes audio chunks to text |
| `ocr_paddle_resident.py` | **PaddleOCR worker** — Paddle OCR engine (slower, more accurate); runs as resident subprocess |
| `ocr_rapid_resident.py` | **RapidOCR worker** — Fast ONNX-based OCR engine; preferred for latency-sensitive tasks |
| `recorder_worker.py` | **UI recording** — Captures screen frames + mouse/keyboard events; saves to .mp4 + JSON log |
| `window_sync_worker.py` | **WeChat window tracking** — Monitors WeChat window focus, title, rect (hwnd → screen coords); broadcasts state changes |
| `window_guard_worker.py` | **HWND guardian** — Watches for window close/minimize; notifies main process of state changes |
| `win32_helpers.py` | **Win32 FFI utilities** — ctypes wrappers: GetWindowRect, GetClassName, SetWindowPos, mouse/keyboard events, DPI scaling |
| `requirements.txt` | Python 3.10+ dependencies: paddlepaddle, paddleocr, rapidocr-onnxruntime, mss, pywinauto, pynput, Pillow, numpy, onnxruntime |
| `setup_check.py` | Environment validation (Python version, dependencies, CUDA availability) |
| `debug_*.py` | Debug utilities: screenshot capture, template comparison, signal extraction |
| `screenshot_mss.py` | Utility: MSS screenshot capture (region support) |
| `signal_extractor.py` | Utility: pHash + pixel sampling for visual comparison |

## Subdirectories

None. All workers are in root `python/` directory.

## For AI Agents

### Working In This Directory

**Subprocess JSON RPC Protocol**

Each worker runs as a resident process. Communication via stdin/stdout:

```
Renderer/Main Process
  ↓ (JSON request)
Python Worker (visual_engine.py, etc.)
  ↓ (JSON response)
Renderer/Main Process
```

Example: visual_engine.py commands
```json
{"command": "screenshot", "hwnd": 123456}
→ {"status": "ok", "image_b64": "iVBORw0KG..."}

{"command": "locate", "hwnd": 123456, "template_b64": "iVBORw0KG...", "threshold": 0.85}
→ {"status": "ok", "x": 450, "y": 320, "score": 0.92}

{"command": "ocr", "hwnd": 123456}
→ {"status": "ok", "boxes": [[x1,y1,x2,y2], ...], "texts": ["hello", "world"], "scores": [0.98, 0.95]}
```

**visual_engine.py Entry Points**

- `screenshot`: Capture window region → PNG base64
- `locate`: Screenshot → multi-scale NCC template match → return (x, y, score)
- `ocr`: Capture window → RapidOCR → return boxes + text
- `template_match`: Capture → NCC match at multiple scales
- `extract`: Compute pHash + pixel samples for a region (for later comparison)
- `compare`: Compare live region against stored pHash/pixel samples

**Template Matching Algorithm (NCC + FFT)**

1. Capture screenshot from hwnd
2. Load template image (user-provided)
3. For each scale (0.8, 0.9, 1.0, 1.1, 1.2):
   - Resize template to scale
   - Compute normalized cross-correlation (FFT-based for speed)
   - Track max score and position
4. Return best match (x, y, score)
5. If score < threshold: return "not found"

Speed advantage: FFT-based NCC is O(n log n) vs naive O(n²) correlation.

**Window Synchronization (window_sync_worker.py)**

- Periodically polls WeChat hwnd
- Tracks: title, window rect (screen coords), focus state, DPI
- On state change: broadcast JSON to main process
- Main forwards to renderer for UI sync

**OCR Engine Selection**

- `ocr_rapid_resident.py`: Default, faster ONNX runtime (latency < 500ms)
- `ocr_paddle_resident.py`: Fallback, slower but higher accuracy
- Use rapid for real-time pack execution; paddle for verification

**Win32 Utilities (win32_helpers.py)**

```python
GetWindowRect(hwnd) → (x1, y1, x2, y2)  # screen coords
GetClassName(hwnd) → "ChatWnd"          # window class
SetWindowPos(hwnd, x, y, w, h)          # move/resize
GetDPIScale(hwnd) → 1.0 | 1.25 | 1.5    # DPI scaling factor
```

All coordinate transforms account for DPI (important for 4K monitors).

### Common Patterns

**Resident Process Lifecycle**

1. Main process spawns `python visual_engine.py` as subprocess
2. Worker enters stdin loop: read JSON → process → print JSON response
3. Main sends command: `{"command": "locate", ...}`
4. Worker sends response: `{"status": "ok", "x": 450, "y": 320, ...}`
5. Process lives until main closes it (no process-per-request overhead)

**Error Handling**

All responses include `"status"` field:
- `"status": "ok"` → success, check result fields
- `"status": "error"` → failure, check `"error"` field
- `"status": "not_found"` → template not found at threshold

**Dependencies & Models**

- PaddleOCR: downloads model on first run (180MB+ to ~/.paddleocr)
- RapidOCR: ONNX models bundled in package
- Whisper: auto-downloads model (~1.4GB for small model)
- All models cached; subsequent runs use cached copies

**Coordinate Systems**

- Screen coordinates: global (0,0) at top-left of all monitors
- Window client coordinates: relative to hwnd top-left
- Image coordinates: relative to captured image (0,0) at top-left
- coordinate-map service (in toolkit) bridges these spaces; DPI-aware

**Performance Notes**

- FFT NCC: ~50-200ms for 1920x1080 screenshot + 100x100 template
- RapidOCR: ~100-300ms for full screen
- Whisper: ~2-5s per audio segment (depending on duration)
- All workers should yield control frequently to avoid blocking main process

## Dependencies

### Internal
- Win32 FFI calls (ctypes)
- PIL/Pillow: image loading, resizing
- NumPy: matrix operations for NCC/FFT

### External
- **paddlepaddle** 2.6.2, **paddleocr** 2.8.1 → PaddleOCR model & inference
- **rapidocr-onnxruntime** 1.3.24 → RapidOCR ONNX engine
- **mss** 9.0.2 → Fast screenshot capture
- **pywinauto** 0.6.8 → Window element inspection
- **pynput** 1.7.7 → Keyboard/mouse input simulation
- **Pillow** 10.4.0 → Image processing (load, resize, filter)
- **numpy** 1.26.4 → FFT & matrix ops
- **onnxruntime** 1.18.1 → ONNX model inference (RapidOCR backend)

<!-- MANUAL: -->
