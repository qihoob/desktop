"""
Unified visual engine — screenshot + template matching + RapidOCR in one process.

Replaces: screenshot_mss.py + signal_extractor.py + ocr_rapid_resident.py
Advantage: visual operations stay in-process — no PNG/base64 round-trips between steps.

Commands:
  locate         Screenshot → template match → OCR → return click coords (1 call)
  screenshot     Capture window region → png_b64
  ocr            Capture window → RapidOCR → boxes + text
  template_match Capture window → multi-scale NCC match → position
  extract        Compute pHash + pixel samples for a region
  compare        Compare live region against stored pHash/pixel samples
"""

import sys
import json
import base64
import io
import os
import math
import traceback
import ctypes
import ctypes.wintypes
import time
from pathlib import Path

# ---------------------------------------------------------------------------
# Optional imports
# ---------------------------------------------------------------------------
try:
    from PIL import Image, ImageFilter
    HAS_PIL = True
except ImportError:
    HAS_PIL = False

try:
    import numpy as np
    HAS_NUMPY = True
except ImportError:
    HAS_NUMPY = False

try:
    import mss
    HAS_MSS = True
except ImportError:
    HAS_MSS = False

try:
    import dxcam
    HAS_DXCAM = True
except ImportError:
    HAS_DXCAM = False

# ---------------------------------------------------------------------------
# Paths
# ---------------------------------------------------------------------------
_SCRIPT_DIR = Path(__file__).parent
_PROJECT_DIR = _SCRIPT_DIR.parent
_RAPIDOCR_MODEL_DIR = _PROJECT_DIR / "resources" / "models" / "rapidocr"
_RAPIDOCR_DET = _RAPIDOCR_MODEL_DIR / "det.onnx"
_RAPIDOCR_REC = _RAPIDOCR_MODEL_DIR / "rec.onnx"

# Multi-scale template matching scales — 8 levels covering 0.5×–2.0× (PRD §5.2).
_MULTI_SCALES = [1.0, 0.75, 1.25, 0.5, 0.6, 1.5, 1.75, 2.0]


# ===========================================================================
#  Safe path (Chinese / non-ASCII workaround)
# ===========================================================================

def _safe_path(file_path: Path) -> str:
    """Mirror to ~/ocr_models/ if path contains non-ASCII characters."""
    try:
        str(file_path).encode("ascii")
        return str(file_path)
    except UnicodeEncodeError:
        safe_dir = Path.home() / "ocr_models" / "rapidocr"
        safe_path = safe_dir / file_path.name
        if not safe_path.exists():
            safe_dir.mkdir(parents=True, exist_ok=True)
            import shutil
            shutil.copy2(str(file_path), str(safe_path))
        return str(safe_path)


# ===========================================================================
#  Screenshot (from screenshot_mss.py)
# ===========================================================================

def _dpi_aware():
    try:
        ctypes.windll.shcore.SetProcessDpiAwareness(2)
    except Exception:
        pass


def _hwnd_rect(hwnd: int) -> tuple:
    rc = ctypes.wintypes.RECT()
    ctypes.windll.user32.GetClientRect(hwnd, ctypes.byref(rc))
    pt = ctypes.wintypes.POINT(0, 0)
    ctypes.windll.user32.ClientToScreen(hwnd, ctypes.byref(pt))
    return pt.x, pt.y, rc.right - rc.left, rc.bottom - rc.top


def _hwnd_dpi_scale(hwnd: int) -> float:
    """DPI scale factor for the monitor containing this HWND.

    Per-Monitor DPI V2: GetClientRect / ClientToScreen return LOGICAL pixels.
    DXcam Desktop Duplication API operates in PHYSICAL pixels.
    Multiply logical coords by this scale to get physical for DXcam region=.
    """
    try:
        dpi = ctypes.windll.user32.GetDpiForWindow(hwnd)
        return dpi / 96.0
    except Exception:
        try:
            dpi = ctypes.windll.user32.GetDpiForSystem()
            return dpi / 96.0
        except Exception:
            return 1.0


def _hwnd_rect_physical(hwnd: int):
    """Window client rect in PHYSICAL screen pixels for DXcam.

    Returns ((left, top, width, height), scale) in physical pixel space.
    """
    rc = ctypes.wintypes.RECT()
    ctypes.windll.user32.GetClientRect(hwnd, ctypes.byref(rc))
    pt = ctypes.wintypes.POINT(0, 0)
    ctypes.windll.user32.ClientToScreen(hwnd, ctypes.byref(pt))
    scale = _hwnd_dpi_scale(hwnd)
    return (
        int(pt.x * scale),
        int(pt.y * scale),
        int((rc.right - rc.left) * scale),
        int((rc.bottom - rc.top) * scale),
    ), scale


_dxcam_cameras = {}


def _get_dxcam_camera(monitor_idx: int):
    """Get or create a DXcam camera for the given monitor index."""
    if not HAS_DXCAM:
        return None
    if monitor_idx not in _dxcam_cameras:
        try:
            _dxcam_cameras[monitor_idx] = dxcam.create(output=monitor_idx)
        except Exception:
            return None
    return _dxcam_cameras[monitor_idx]


def _capture_dxcam(hwnd: int, x: int, y: int, w: int, h: int):
    """Capture window region via DXcam (Desktop Duplication API).

    Returns (PIL.Image, numpy BGRA array, PNG bytes) or None on failure.
    Operates in PHYSICAL pixel coordinates required by Desktop Duplication API.
    x, y, w, h are expected in LOGICAL pixels (from callers).
    """
    if not HAS_DXCAM:
        return None

    try:
        (cx, cy, cw, ch), scale = _hwnd_rect_physical(hwnd)

        # Convert logical offset/size from callers to physical pixels.
        # w=0 means "full client width" — use physical cw; same for h.
        px = int(round(x * scale))
        py = int(round(y * scale))
        pw = int(round(w * scale)) if w else cw
        ph = int(round(h * scale)) if h else ch

        region = (cx + px, cy + py, cx + px + pw, cy + py + ph)

        # Determine monitor index from hwnd screen position
        monitor = ctypes.windll.user32.MonitorFromWindow(hwnd, 2)  # MONITOR_DEFAULTTONEAREST
        # Enumerate monitors to find index — for now default to primary (0)
        # Multi-monitor support can be added later via EnumDisplayMonitors
        camera = _get_dxcam_camera(0)
        if camera is None:
            return None

        frame = camera.grab(region=region)
        if frame is None:
            # Screen hasn't changed since last grab — retry once after brief delay
            time.sleep(0.005)  # 5ms — wait for next vsync
            frame = camera.grab(region=region)
            if frame is None:
                return None

        # DXcam returns RGB numpy array (H, W, 3)
        # Build BGRA array (H, W, 4) matching mss output format
        hh, ww = frame.shape[:2]
        bgra = np.zeros((hh, ww, 4), dtype=np.uint8)
        bgra[..., 0] = frame[..., 2]  # R → B
        bgra[..., 1] = frame[..., 1]  # G → G
        bgra[..., 2] = frame[..., 0]  # B → R
        bgra[..., 3] = 255            # A = opaque

        img = Image.fromarray(frame, "RGB")

        # DXcam captures in PHYSICAL pixels (Desktop Duplication API).
        # MSS fallback captures in LOGICAL pixels (Per-Monitor DPI V2).
        # Resize to logical dimensions so ALL downstream code — NCC template
        # matching, OCR, coordinate arithmetic — works in a single consistent
        # pixel space regardless of which capture backend fired.
        # BILINEAR is used instead of LANCZOS: the quality difference is
        # negligible for NCC/OCR but LANCZOS on a full-window ~6Mpx image can
        # take several seconds and push locate() past the 30s RPC timeout.
        if scale != 1.0:
            target_w = w if w else int(cw / scale)
            target_h = h if h else int(ch / scale)
            if target_w > 0 and target_h > 0:
                bgra_pil = Image.fromarray(bgra, "RGBA")
                bgra_pil = bgra_pil.resize((target_w, target_h), Image.BILINEAR)
                bgra = np.array(bgra_pil, dtype=np.uint8)
                img = img.resize((target_w, target_h), Image.BILINEAR)

        buf = io.BytesIO()
        img.save(buf, format="PNG")
        return img, bgra, buf.getvalue()

    except Exception as e:
        print(f"[dxcam] capture failed: {e}", flush=True)
        return None


def _capture(hwnd_hex: str, x: int, y: int, w: int, h: int):
    """Capture window region. DXcam first, mss fallback. Returns (PIL.Image, numpy BGRA, PNG bytes)."""
    hwnd = int(hwnd_hex, 16) if hwnd_hex else 0

    # Try DXcam first (operates in physical pixels — conversion handled internally)
    if hwnd and HAS_DXCAM:
        result = _capture_dxcam(hwnd, x, y, w, h)
        if result is not None:
            return result

    # Fallback to mss (operates in logical pixels via per-monitor DPI awareness)
    if hwnd:
        cx, cy, cw, ch = _hwnd_rect(hwnd)
        mon = {"left": cx + x, "top": cy + y, "width": w or cw, "height": h or ch}
    else:
        mon = {"left": x, "top": y, "width": w, "height": h}

    if not HAS_MSS:
        raise RuntimeError("mss not available")

    with mss.mss() as sct:
        shot = sct.grab(mon)
        arr = np.array(shot, dtype=np.uint8)  # BGRA
        img = Image.frombytes("RGB", shot.size, shot.bgra, "raw", "BGRX")
        buf = io.BytesIO()
        img.save(buf, format="PNG")
        return img, arr, buf.getvalue()


def _capture_to_png_b64(hwnd_hex, x, y, w, h):
    """Capture and return base64-encoded PNG (for backward-compat screenshot cmd)."""
    _, _, png_bytes = _capture(hwnd_hex, x, y, w, h)
    return base64.b64encode(png_bytes).decode()


# ===========================================================================
#  pHash & pixel sampling (from signal_extractor.py)
# ===========================================================================

def _compute_dhash(img, size=8):
    resized = img.convert('L').resize((size + 1, size), Image.LANCZOS)
    pixels = list(resized.getdata())
    bits = 0
    for r in range(size):
        for c in range(size):
            bit = 1 if pixels[r * (size + 1) + c] > pixels[r * (size + 1) + c + 1] else 0
            bits = (bits << 1) | bit
    return format(bits, '016x')


def _sample_pixels(img, grid=3):
    w, h = img.size
    rgb = img.convert('RGB')
    samples = []
    for r in range(grid):
        for c in range(grid):
            x = int(w * (c + 0.5) / grid)
            y = int(h * (r + 0.5) / grid)
            color = '#{:02x}{:02x}{:02x}'.format(*rgb.getpixel((x, y)))
            samples.append({'rx': round(x / w, 3), 'ry': round(y / h, 3), 'color': color})
    return samples


def _hamming_distance(h1, h2):
    try:
        return bin(int(h1, 16) ^ int(h2, 16)).count('1')
    except (ValueError, TypeError):
        return 64


def _hex_to_rgb(hex_color):
    h = hex_color.lstrip('#')
    if len(h) != 6:
        return (0, 0, 0)
    return (int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16))


def _color_distance(c1, c2):
    return math.sqrt(sum((a - b) ** 2 for a, b in zip(c1, c2)))


# ===========================================================================
#  Template matching (from signal_extractor.py)
# ===========================================================================

def _template_match_ncc(hay_arr, ndl_arr, min_score=0.85, prefer_xy=None):
    """Normalized cross-correlation via FFT. Returns {x,y,score} or None.

    prefer_xy: (px, py) preferred center in hay_arr pixel coordinates.
    When provided, all positions scoring >= min_score are collected and the
    one NEAREST to prefer_xy is returned instead of the global argmax.
    This prevents false matches on repeating identical elements (e.g. toggle
    switches in a contacts list) where many positions score above threshold.
    """
    h, w = hay_arr.shape
    nh, nw = ndl_arr.shape
    if nh > h or nw > w:
        return None
    ndl_mean = ndl_arr.mean()
    ndl_std = float(ndl_arr.std())
    # Reject visually ambiguous templates (blank or near-uniform regions like
    # empty input fields, plain backgrounds, separator lines). These have
    # little texture and NCC will assign deceptively high scores to any
    # similarly low-contrast haystack patch — producing false matches at
    # arbitrary positions. Fall through to OCR/recorded-coordinate path.
    if ndl_std < 12.0:
        print(f"[ncc-diag] SKIP ndl_std={ndl_std:.2f}<12 hay={h}x{w} ndl={nh}x{nw} prefer={prefer_xy}", flush=True)
        return None

    fft_h = h + nh - 1
    fft_w = w + nw - 1
    hay_f = hay_arr.astype(np.float32)
    ndl_norm = ((ndl_arr - ndl_mean) / ndl_std).astype(np.float32)

    # Convolution(hay, reverse(ndl)) ≡ correlation(hay, ndl).
    # Valid correlation positions live at conv_output[nh-1:h, nw-1:w] — the
    # earlier slice [:h-nh+1, :w-nw+1] was reading wrap-around (circular) values
    # which produced random scores ≈ 0 even for perfect matches.
    hay_fft = np.fft.rfft2(hay_f, s=(fft_h, fft_w))
    ndl_fft = np.fft.rfft2(ndl_norm[::-1, ::-1], s=(fft_h, fft_w))
    corr = np.fft.irfft2(hay_fft * ndl_fft)[nh - 1:h, nw - 1:w]

    ones_rev = np.ones((nh, nw), dtype=np.float32)  # ones is palindromic; reverse == identity
    ones_fft = np.fft.rfft2(ones_rev, s=(fft_h, fft_w))
    hay_sq_fft = np.fft.rfft2(hay_f ** 2, s=(fft_h, fft_w))
    patch_sq_sum = np.fft.irfft2(hay_sq_fft * ones_fft)[nh - 1:h, nw - 1:w]
    patch_sum = np.fft.irfft2(hay_fft * ones_fft)[nh - 1:h, nw - 1:w]

    n = nh * nw
    patch_var = np.maximum(patch_sq_sum / n - (patch_sum / n) ** 2, 0)
    patch_std = np.sqrt(patch_var)
    # corr was computed against ndl_norm = (ndl - mean) / ndl_std, so corr
    # already absorbs a 1/ndl_std factor. Standard NCC denominator is
    # n * patch_std * ndl_std, but with the absorbed factor it reduces to
    # n * patch_std. The previous code multiplied by ndl_std a second time,
    # collapsing all real scores into [0, 0.05] regardless of how good the match.
    ncc = corr / (n * patch_std + 1e-10)
    # NCC is mathematically defined only where the haystack patch has non-trivial
    # variance. Near-zero patch_std produces astronomically large (bogus) scores.
    # Mask those positions out so argmax never selects a featureless region.
    valid = patch_std > (ndl_std * 1e-3)
    ncc_safe = np.where(valid, ncc, np.float32(-1.0))

    def _direct_ncc_at(yy, xx):
        patch = hay_f[yy:yy + nh, xx:xx + nw]
        pm = float(patch.mean())
        ps = float(patch.std())
        if ps <= 1e-6:
            return 0.0
        v = float(np.sum((patch - pm) * (ndl_arr - ndl_mean)) / (n * ps * ndl_std))
        return max(-1.0, min(1.0, v))

    idx = np.unravel_index(np.argmax(ncc_safe), ncc_safe.shape)
    arg_y, arg_x = int(idx[0]), int(idx[1])
    arg_score = _direct_ncc_at(arg_y, arg_x)

    # When prefer_xy provided, also evaluate at recorded position and take the
    # better of the two. Argmax may land on a wrong but visually-similar element
    # (repeating toggles), while prefer position represents user's intent.
    chosen_y, chosen_x = arg_y, arg_x
    chosen_score = arg_score
    used_prefer = False
    if prefer_xy is not None:
        px, py = float(prefer_xy[0]), float(prefer_xy[1])
        prefer_y = max(0, min(int(py) - nh // 2, h - nh))
        prefer_x = max(0, min(int(px) - nw // 2, w - nw))
        prefer_score = _direct_ncc_at(prefer_y, prefer_x)
        # Bias toward prefer position: accept it if its score is "close enough"
        # to argmax (within 0.15) or higher. The recorded position is ground truth.
        if prefer_score >= arg_score - 0.15 or prefer_score >= 0.5:
            chosen_y, chosen_x = prefer_y, prefer_x
            chosen_score = prefer_score
            used_prefer = True
        print(f"[ncc-diag] argmax=({arg_x + nw // 2},{arg_y + nh // 2})={arg_score:.3f} prefer=({prefer_x + nw // 2},{prefer_y + nh // 2})={prefer_score:.3f} → used_prefer={used_prefer} ndl_std={ndl_std:.2f}", flush=True)

    # Recorded-position evidence: relax acceptance to 0.5. Rendering variations
    # (font anti-aliasing, hover state) cap real-world NCC below 0.85.
    accept_threshold = 0.5 if used_prefer else min_score

    print(f"[ncc-diag] direct_score={chosen_score:.3f} accept={accept_threshold} chosen=({chosen_x + nw // 2},{chosen_y + nh // 2}) prefer={prefer_xy} hay={h}x{w} ndl={nh}x{nw}", flush=True)

    if chosen_score >= accept_threshold:
        return {'x': int(chosen_x + nw // 2), 'y': int(chosen_y + nh // 2), 'score': chosen_score}
    return None


def _template_match_multiscale(hay_arr, ndl_arr, min_score=0.80, prefer_xy=None):
    """Multi-scale NCC — tries needle at [0.5x–2.0x] to handle DPI changes."""
    best = None
    hay_h, hay_w = hay_arr.shape
    ndl_h, ndl_w = ndl_arr.shape

    for scale in _MULTI_SCALES:
        if scale == 1.0:
            scaled_arr = ndl_arr
        else:
            new_w = max(4, int(ndl_w * scale))
            new_h = max(4, int(ndl_h * scale))
            if new_h > hay_h or new_w > hay_w:
                continue
            try:
                scaled_img = Image.fromarray(ndl_arr.astype(np.uint8)).resize(
                    (new_w, new_h), Image.LANCZOS)
                scaled_img = scaled_img.filter(ImageFilter.GaussianBlur(radius=0.5))
                scaled_arr = np.array(scaled_img, dtype=np.float32)
            except Exception:
                continue

        match = _template_match_ncc(hay_arr, scaled_arr, min_score, prefer_xy=prefer_xy)
        if match and (best is None or match['score'] > best['score']):
            best = match

    return best


def _run_template_match(hay_arr, ndl_arr, min_score=0.85, prefer_xy=None):
    """Two-phase: single-scale strict → multi-scale relaxed."""
    match = _template_match_ncc(hay_arr, ndl_arr, min_score, prefer_xy=prefer_xy)
    if match:
        return match
    relaxed = max(0.70, min_score - 0.10)
    return _template_match_multiscale(hay_arr, ndl_arr, relaxed, prefer_xy=prefer_xy)


def _decode_template(template_b64):
    """Decode base64 template → numpy grayscale array.

    Uses simple R+G+B mean to stay consistent with the screen capture grayscale
    in _cmd_locate (which also uses naive channel mean). PIL's convert('L')
    uses ITU-R luma weights which would produce a different grayscale space and
    artificially deflate NCC scores against the screen.
    """
    img = Image.open(io.BytesIO(base64.b64decode(template_b64))).convert('RGB')
    arr = np.array(img, dtype=np.float32)
    return arr.mean(axis=2)


# ===========================================================================
#  RapidOCR (from ocr_rapid_resident.py)
# ===========================================================================

_rapid_engine = None
_rapid_load_error = None


def _ensure_rapid_engine():
    global _rapid_engine, _rapid_load_error
    if _rapid_engine is not None:
        return
    if not _RAPIDOCR_DET.exists() or not _RAPIDOCR_REC.exists():
        missing = [str(p) for p in [_RAPIDOCR_DET, _RAPIDOCR_REC] if not p.exists()]
        _rapid_load_error = f"RapidOCR models missing: {', '.join(missing)}"
        return
    try:
        from rapidocr_onnxruntime import RapidOCR
        _rapid_engine = RapidOCR(
            det_model_path=_safe_path(_RAPIDOCR_DET),
            rec_model_path=_safe_path(_RAPIDOCR_REC),
        )
    except Exception:
        _rapid_load_error = traceback.format_exc()


def _run_ocr(bgra_array) -> list:
    """Run RapidOCR on BGRA numpy array → list of OCR boxes."""
    rgb = bgra_array[..., [2, 1, 0]]  # BGRA → RGB
    result, _ = _rapid_engine(rgb)
    if not result:
        return []
    return [
        {"text": item[1], "box": list(item[0]), "confidence": round(float(item[2]), 4)}
        for item in result
    ]


# ===========================================================================
#  Command handlers
# ===========================================================================

def _cmd_screenshot(req):
    """Capture window region → png_b64."""
    hwnd_hex = req.get("hwnd_hex", "")
    x, y, w, h = req.get("x", 0), req.get("y", 0), req.get("w", 0), req.get("h", 0)
    png_b64 = _capture_to_png_b64(hwnd_hex, x, y, w, h)
    return {"id": req.get("id"), "png_b64": png_b64, "error": None}


def _cmd_ocr(req):
    """Capture window → RapidOCR → boxes."""
    hwnd_hex = req.get("hwnd_hex", "")
    region = req.get("region")  # optional {x,y,w,h}
    x = region.get("x", 0) if region else 0
    y = region.get("y", 0) if region else 0
    w = region.get("w", 0) if region else 0
    h = region.get("h", 0) if region else 0

    _ensure_rapid_engine()
    if _rapid_load_error:
        return {"id": req.get("id"), "error": _rapid_load_error}

    _, bgra_arr, _ = _capture(hwnd_hex, x, y, w, h)
    boxes = _run_ocr(bgra_arr)
    return {"id": req.get("id"), "boxes": boxes, "error": None}


def _cmd_ocr_image(req):
    """Run RapidOCR on a provided base64-encoded image (for dual-engine flow)."""
    img_b64 = req.get("image_b64", "")
    if not img_b64:
        return {"id": req.get("id"), "error": "image_b64 required"}
    _ensure_rapid_engine()
    if _rapid_load_error:
        return {"id": req.get("id"), "error": _rapid_load_error}
    try:
        img = Image.open(io.BytesIO(base64.b64decode(img_b64))).convert("RGB")
        arr = np.array(img)
        boxes = _run_ocr(arr)
        return {"id": req.get("id"), "boxes": boxes, "error": None}
    except Exception as e:
        return {"id": req.get("id"), "error": str(e)}


def _cmd_template_match(req):
    """Capture window + match template → {x,y,score} or null."""
    hwnd_hex = req.get("hwnd_hex", "")
    template_b64 = req.get("template_b64", "")
    min_score = float(req.get("min_score", 0.85))

    if not template_b64:
        return {"id": req.get("id"), "error": "template_b64 required", "match": None}

    ndl_arr = _decode_template(template_b64)

    _, bgra_arr, _ = _capture(hwnd_hex, 0, 0, 0, 0)
    hay_arr = bgra_arr[..., [2, 1, 0]].mean(axis=2).astype(np.float32)  # RGB→grayscale

    match = _run_template_match(hay_arr, ndl_arr, min_score)
    return {"id": req.get("id"), "match": match, "error": None}


def _cmd_locate(req):
    """Composite: screenshot → template match → OCR → fallback coords.

    This is the core performance optimization — one IPC call replaces
    screenshot + template_match + OCR (previously 2-3 calls).
    """
    hwnd_hex = req.get("hwnd_hex", "")
    template_b64 = req.get("template_b64", "")
    ocr_text = req.get("ocr_text", "")
    ocr_offset = req.get("ocr_offset")  # [dx, dy] from OCR text center to click target
    fallback_x = req.get("fallback_x", 0)
    fallback_y = req.get("fallback_y", 0)
    ocr_region = req.get("ocr_region")  # optional {x,y,w,h} to constrain OCR search

    # Capture once, reuse for all stages
    region_x = ocr_region.get("x", 0) if ocr_region else 0
    region_y = ocr_region.get("y", 0) if ocr_region else 0
    region_w = ocr_region.get("w", 0) if ocr_region else 0
    region_h = ocr_region.get("h", 0) if ocr_region else 0
    _, bgra_arr, _ = _capture(hwnd_hex, region_x, region_y, region_w, region_h)

    # Level 1: Template matching (fastest, DPI-robust).
    # Two-phase per PRD §5.2: first strict (0.85) then relaxed (0.70).
    # _run_template_match internally does single-scale strict → multi-scale relaxed.
    if template_b64:
        ndl_arr = _decode_template(template_b64)
        hay_gray = bgra_arr[..., :3].mean(axis=2).astype(np.float32)
        prefer_xy = None
        if fallback_x > 0 or fallback_y > 0:
            prefer_xy = (fallback_x - region_x, fallback_y - region_y)
        match = _run_template_match(hay_gray, ndl_arr, min_score=0.85, prefer_xy=prefer_xy)
        if match:
            return {
                "id": req.get("id"),
                "x": region_x + match["x"], "y": region_y + match["y"],
                "method": "template", "score": match["score"],
                "error": None,
            }

    # Level 2: OCR text search (when ocr_text was pre-extracted at record time).
    # Run BEFORE Level 1.5 (OCR-from-template) because the pre-extracted text
    # is more reliable — it comes from a human-chosen draw-frame crop, not a
    # blind OCR of the entire template image. Level 1.5 is a fallback for
    # legacy packs that lack per-step ocr_text.
    if ocr_text:
        _ensure_rapid_engine()
        if _rapid_engine is not None:
            boxes = _run_ocr(bgra_arr)
            best_box = None
            best_dist = float('inf')
            for box in boxes:
                if ocr_text in box["text"]:
                    b = box["box"]
                    text_cx = b[0] + b[2] / 2
                    text_cy = b[1] + b[3] / 2
                    abs_cx = region_x + text_cx
                    abs_cy = region_y + text_cy
                    dist = (abs_cx - fallback_x) ** 2 + (abs_cy - fallback_y) ** 2
                    if dist < best_dist:
                        best_dist = dist
                        best_box = (text_cx, text_cy, box["confidence"])
            if best_box:
                text_cx, text_cy, confidence = best_box
                ox = ocr_offset[0] if ocr_offset else 0
                oy = ocr_offset[1] if ocr_offset else 0
                return {
                    "id": req.get("id"),
                    "x": int(region_x + text_cx + ox), "y": int(region_y + text_cy + oy),
                    "method": "ocr", "score": confidence,
                    "error": None,
                }

    # Level 1.5: NCC failed AND no pre-extracted ocr_text → OCR the template
    # image itself to extract text, then locate that text on screen.
    # Less reliable than Level 2 (the template may contain generic UI labels)
    # but better than nothing for legacy packs.
    if template_b64:
        _ensure_rapid_engine()
        if _rapid_engine is not None:
            try:
                tpl_img = Image.open(io.BytesIO(base64.b64decode(template_b64))).convert("RGB")
                tpl_rgb = np.array(tpl_img)
                tpl_boxes = _run_ocr(tpl_rgb)
                tpl_text = ''.join(b["text"] for b in tpl_boxes).strip()
                print(f"[ncc-diag] NCC failed → OCR template text='{tpl_text}'", flush=True)
                if tpl_text:
                    screen_boxes = _run_ocr(bgra_arr)
                    best_box = None
                    best_dist = float('inf')
                    for box in screen_boxes:
                        if tpl_text in box["text"] or box["text"] in tpl_text:
                            b = box["box"]
                            xs = [p[0] for p in b]; ys = [p[1] for p in b]
                            text_cx = (min(xs) + max(xs)) / 2
                            text_cy = (min(ys) + max(ys)) / 2
                            abs_cx = region_x + text_cx
                            abs_cy = region_y + text_cy
                            dist = ((abs_cx - fallback_x) ** 2 + (abs_cy - fallback_y) ** 2
                                    if (fallback_x or fallback_y) else 0)
                            if dist < best_dist:
                                best_dist = dist
                                best_box = (text_cx, text_cy, box["confidence"])
                    if best_box:
                        tcx, tcy, conf = best_box
                        print(f"[ncc-diag] OCR template-fallback hit '{tpl_text}' @ ({region_x + tcx:.0f},{region_y + tcy:.0f}) conf={conf:.3f}", flush=True)
                        return {
                            "id": req.get("id"),
                            "x": int(region_x + tcx), "y": int(region_y + tcy),
                            "method": "ocr_template", "score": conf,
                            "error": None,
                        }
            except Exception as e:
                print(f"[ncc-diag] OCR template fallback failed: {e}", flush=True)

    # Level 3: Recorded coordinates (last resort)
    return {
        "id": req.get("id"),
        "x": fallback_x, "y": fallback_y,
        "method": "fallback", "score": 0,
        "error": None,
    }


def _cmd_extract(req):
    """Compute pHash + pixel samples for a region image."""
    if not HAS_PIL:
        return {"id": req.get("id"), "error": "PIL not available"}
    img_b64 = req.get("image_b64", "")
    if not img_b64:
        return {"id": req.get("id"), "error": "image_b64 required"}
    try:
        img = Image.open(io.BytesIO(base64.b64decode(img_b64)))
    except Exception as e:
        return {"id": req.get("id"), "error": f"image decode failed: {e}"}
    return {
        "id": req.get("id"),
        "pHash": _compute_dhash(img),
        "pixelSamples": _sample_pixels(img),
    }


def _cmd_compare(req):
    """Compare region image against stored pHash/pixel samples."""
    if not HAS_PIL:
        return {"id": req.get("id"), "error": "PIL not available"}
    img_b64 = req.get("image_b64", "")
    stored_phash = req.get("stored_phash")
    stored_pixel_samples = req.get("stored_pixel_samples") or []

    if not img_b64:
        return {"id": req.get("id"), "error": "image_b64 required"}
    try:
        img = Image.open(io.BytesIO(base64.b64decode(img_b64)))
    except Exception as e:
        return {"id": req.get("id"), "error": f"image decode failed: {e}"}

    result = {"id": req.get("id")}

    if stored_phash:
        current = _compute_dhash(img)
        dist = _hamming_distance(current, stored_phash)
        result["pHashMatch"] = dist <= 12
        result["pHashDistance"] = dist

    if stored_pixel_samples:
        w, h = img.size
        rgb_img = img.convert('RGB')
        matched = 0
        total = len(stored_pixel_samples)
        for sample in stored_pixel_samples:
            px = min(max(0, int(sample['rx'] * w)), w - 1)
            py = min(max(0, int(sample['ry'] * h)), h - 1)
            actual = rgb_img.getpixel((px, py))
            expected = _hex_to_rgb(sample['color'])
            if _color_distance(expected, actual) <= 30:
                matched += 1
        result["pixelMatch"] = (matched / total >= 0.7) if total > 0 else False
        result["pixelMatchRatio"] = matched / total if total > 0 else 0.0

    return result


_COMMANDS = {
    "screenshot": _cmd_screenshot,
    "ocr": _cmd_ocr,
    "ocr_image": _cmd_ocr_image,
    "template_match": _cmd_template_match,
    "locate": _cmd_locate,
    "extract": _cmd_extract,
    "compare": _cmd_compare,
}


# ===========================================================================
#  Main loop
# ===========================================================================

def _send_status(ok, extra=None):
    status = {"ready": True, "engine": "visual_engine", "ok": ok}
    if extra:
        status.update(extra)
    sys.stdout.write(json.dumps(status) + "\n")
    sys.stdout.flush()


def main():
    _dpi_aware()

    # Pre-load RapidOCR
    load_ok = True
    status_extra = {}
    try:
        _ensure_rapid_engine()
        if _rapid_load_error:
            load_ok = False
            status_extra["error"] = _rapid_load_error
    except Exception:
        load_ok = False
        status_extra["error"] = traceback.format_exc()

    _send_status(load_ok, status_extra)

    for raw_line in sys.stdin:
        line = raw_line.strip()
        if not line:
            continue
        try:
            req = json.loads(line)
        except json.JSONDecodeError:
            sys.stdout.write(json.dumps({"id": None, "error": "invalid json"}) + "\n")
            sys.stdout.flush()
            continue

        cmd = req.get("cmd", "")
        handler = _COMMANDS.get(cmd)
        if handler is None:
            sys.stdout.write(json.dumps({"id": req.get("id"), "error": f"unknown cmd: {cmd}"}) + "\n")
            sys.stdout.flush()
            continue

        try:
            resp = handler(req)
        except Exception:
            resp = {"id": req.get("id"), "error": traceback.format_exc()}

        sys.stdout.write(json.dumps(resp) + "\n")
        sys.stdout.flush()


if __name__ == "__main__":
    main()
