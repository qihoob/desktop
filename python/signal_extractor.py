import sys
import json
import base64
import io
import math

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

# Multi-scale template matching scales — tried in order from most likely to least.
# Handles DPI/resolution changes: 1.0 = same DPI, 0.75/1.25 ≈ small DPI delta,
# 0.5/2.0 ≈ 2x DPI jump (e.g. 1080p→4K at 200% scaling).
_MULTI_SCALES = [1.0, 0.75, 1.25, 0.5, 1.5, 2.0]


def compute_dhash(img, size=8):
    """Difference hash — 16-char hex (64 bits). Robust for scene matching."""
    resized = img.convert('L').resize((size + 1, size), Image.LANCZOS)
    pixels = list(resized.getdata())
    bits = 0
    for r in range(size):
        for c in range(size):
            bit = 1 if pixels[r * (size + 1) + c] > pixels[r * (size + 1) + c + 1] else 0
            bits = (bits << 1) | bit
    return format(bits, '016x')


def sample_pixels(img, grid=3):
    """Sample pixels at a grid×grid lattice; returns relative coords + hex color."""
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


def hamming_distance(hash1, hash2):
    """Compute hamming distance between two hex hash strings."""
    try:
        n1 = int(hash1, 16)
        n2 = int(hash2, 16)
        return bin(n1 ^ n2).count('1')
    except (ValueError, TypeError):
        return 64


def hex_to_rgb(hex_color):
    h = hex_color.lstrip('#')
    if len(h) != 6:
        return (0, 0, 0)
    return (int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16))


def color_distance(c1, c2):
    return math.sqrt(sum((a - b) ** 2 for a, b in zip(c1, c2)))


def template_match_numpy(hay_arr, ndl_arr, min_score=0.85):
    """Normalized cross-correlation via FFT. Returns (x, y, score) or None."""
    h, w = hay_arr.shape
    nh, nw = ndl_arr.shape
    if nh > h or nw > w:
        return None
    ndl_mean = ndl_arr.mean()
    ndl_std = float(ndl_arr.std())
    if ndl_std < 1e-5:
        return None

    fft_h = h + nh - 1
    fft_w = w + nw - 1
    hay_f = hay_arr.astype(np.float32)
    ndl_norm = ((ndl_arr - ndl_mean) / ndl_std).astype(np.float32)

    hay_fft = np.fft.rfft2(hay_f, s=(fft_h, fft_w))
    ndl_fft = np.fft.rfft2(ndl_norm[::-1, ::-1], s=(fft_h, fft_w))
    corr = np.fft.irfft2(hay_fft * ndl_fft)[:h - nh + 1, :w - nw + 1]

    ones_fft = np.fft.rfft2(np.ones((nh, nw), dtype=np.float32), s=(fft_h, fft_w))
    hay_sq_fft = np.fft.rfft2(hay_f ** 2, s=(fft_h, fft_w))
    patch_sq_sum = np.fft.irfft2(hay_sq_fft * ones_fft)[:h - nh + 1, :w - nw + 1]
    patch_sum = np.fft.irfft2(hay_fft * ones_fft)[:h - nh + 1, :w - nw + 1]

    n = nh * nw
    patch_var = np.maximum(patch_sq_sum / n - (patch_sum / n) ** 2, 0)
    patch_std = np.sqrt(patch_var)

    ncc = corr / (n * ndl_std * patch_std + 1e-10)
    idx = np.unravel_index(np.argmax(ncc), ncc.shape)
    score = float(ncc[idx])

    if score >= min_score:
        return {'x': int(idx[1] + nw // 2), 'y': int(idx[0] + nh // 2), 'score': score}
    return None


def template_match_multiscale(hay_arr, ndl_arr, min_score=0.80):
    """Try matching the needle at multiple scales against the haystack.

    Handles DPI/resolution changes by trying the needle at scales from 0.5x to 2.0x.
    Each scale applies a slight Gaussian blur to smooth aliasing artifacts.
    Returns the best match across all scales, or None.
    """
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
                    (new_w, new_h), Image.LANCZOS
                )
                # Slight blur to reduce aliasing from resize
                scaled_img = scaled_img.filter(ImageFilter.GaussianBlur(radius=0.5))
                scaled_arr = np.array(scaled_img, dtype=np.float32)
            except Exception:
                continue

        match = template_match_numpy(hay_arr, scaled_arr, min_score)
        if match and (best is None or match['score'] > best['score']):
            best = match

    return best


def handle_extract(req):
    if not HAS_PIL:
        return {'id': req.get('id'), 'error': 'PIL (Pillow) not available'}
    img_b64 = req.get('image_b64', '')
    if not img_b64:
        return {'id': req.get('id'), 'error': 'image_b64 is required'}
    try:
        img_data = base64.b64decode(img_b64)
        img = Image.open(io.BytesIO(img_data))
    except Exception as e:
        return {'id': req.get('id'), 'error': f'image decode failed: {e}'}

    return {
        'id': req.get('id'),
        'pHash': compute_dhash(img),
        'pixelSamples': sample_pixels(img),
    }


def handle_compare(req):
    """Compare a region image against stored pHash and/or pixelSamples."""
    if not HAS_PIL:
        return {'id': req.get('id'), 'error': 'PIL not available'}
    image_b64 = req.get('image_b64', '')
    stored_phash = req.get('stored_phash')
    stored_pixel_samples = req.get('stored_pixel_samples') or []

    if not image_b64:
        return {'id': req.get('id'), 'error': 'image_b64 required'}

    try:
        img_data = base64.b64decode(image_b64)
        img = Image.open(io.BytesIO(img_data))
    except Exception as e:
        return {'id': req.get('id'), 'error': f'image decode failed: {e}'}

    result = {'id': req.get('id')}

    if stored_phash:
        current_phash = compute_dhash(img)
        dist = hamming_distance(current_phash, stored_phash)
        result['pHashMatch'] = dist <= 12
        result['pHashDistance'] = dist

    if stored_pixel_samples:
        w, h = img.size
        rgb_img = img.convert('RGB')
        matched = 0
        total = len(stored_pixel_samples)
        for sample in stored_pixel_samples:
            px = min(max(0, int(sample['rx'] * w)), w - 1)
            py = min(max(0, int(sample['ry'] * h)), h - 1)
            actual = rgb_img.getpixel((px, py))
            expected = hex_to_rgb(sample['color'])
            if color_distance(expected, actual) <= 30:
                matched += 1
        result['pixelMatch'] = (matched / total >= 0.7) if total > 0 else False
        result['pixelMatchRatio'] = matched / total if total > 0 else 0.0

    return result


def handle_template_match(req):
    """Find needle image in haystack image via NCC with multi-scale fallback.
    Returns match position + score, or null.

    Two-phase strategy:
    1. Single-scale (1.0x) at strict threshold (0.85) — fast path for same-DPI.
    2. Multi-scale at relaxed threshold (0.75) — handles DPI/resolution changes.
    """
    if not HAS_PIL:
        return {'id': req.get('id'), 'error': 'PIL not available', 'match': None}
    if not HAS_NUMPY:
        return {'id': req.get('id'), 'error': 'numpy not available', 'match': None}

    haystack_b64 = req.get('haystack_b64', '')
    needle_b64 = req.get('needle_b64', '')
    min_score = float(req.get('min_score', 0.85))

    if not haystack_b64 or not needle_b64:
        return {'id': req.get('id'), 'error': 'haystack_b64 and needle_b64 required', 'match': None}

    try:
        hay_img = Image.open(io.BytesIO(base64.b64decode(haystack_b64))).convert('L')
        ndl_img = Image.open(io.BytesIO(base64.b64decode(needle_b64))).convert('L')
    except Exception as e:
        return {'id': req.get('id'), 'error': f'image decode failed: {e}', 'match': None}

    hay_arr = np.array(hay_img, dtype=np.float32)
    ndl_arr = np.array(ndl_img, dtype=np.float32)

    # Phase 1: single-scale at strict threshold (fast, same-DPI)
    match = template_match_numpy(hay_arr, ndl_arr, min_score)
    if match:
        return {'id': req.get('id'), 'match': match}

    # Phase 2: multi-scale at relaxed threshold (DPI/resolution changes)
    relaxed = max(0.70, min_score - 0.10)
    match = template_match_multiscale(hay_arr, ndl_arr, relaxed)
    return {'id': req.get('id'), 'match': match}


def main():
    for raw_line in sys.stdin:
        line = raw_line.strip()
        if not line:
            continue
        try:
            req = json.loads(line)
            cmd = req.get('cmd')
            if cmd == 'extract':
                resp = handle_extract(req)
            elif cmd == 'compare':
                resp = handle_compare(req)
            elif cmd == 'template_match':
                resp = handle_template_match(req)
            else:
                resp = {'id': req.get('id'), 'error': f'unknown cmd: {cmd}'}
        except Exception as e:
            resp = {'error': str(e)}
        sys.stdout.write(json.dumps(resp) + '\n')
        sys.stdout.flush()


if __name__ == '__main__':
    main()
