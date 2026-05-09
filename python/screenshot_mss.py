"""Resident screenshot process — stdin/stdout JSON-RPC.

Request:  {"id": N, "hwnd_hex": "...", "x": 0, "y": 0, "w": W, "h": H}
          hwnd_hex + x/y/w/h: capture window region (0 values = full window)
Response: {"id": N, "png_b64": "...", "error": null}
"""
import sys, json, base64, ctypes, ctypes.wintypes, io, struct

try:
    import mss
    _MSS_OK = True
except ImportError:
    _MSS_OK = False


def _dpi_aware():
    try:
        ctypes.windll.shcore.SetProcessDpiAwareness(2)
    except Exception:
        pass


def _hwnd_rect(hwnd: int) -> tuple[int, int, int, int]:
    rc = ctypes.wintypes.RECT()
    ctypes.windll.user32.GetClientRect(hwnd, ctypes.byref(rc))
    pt = ctypes.wintypes.POINT(0, 0)
    ctypes.windll.user32.ClientToScreen(hwnd, ctypes.byref(pt))
    return pt.x, pt.y, rc.right - rc.left, rc.bottom - rc.top


def capture_mss(hwnd_hex: str, x: int, y: int, w: int, h: int) -> bytes:
    hwnd = int(hwnd_hex, 16) if hwnd_hex else 0
    if hwnd:
        cx, cy, cw, ch = _hwnd_rect(hwnd)
        mon = {"left": cx + x, "top": cy + y, "width": w or cw, "height": h or ch}
    else:
        mon = {"left": x, "top": y, "width": w, "height": h}
    with mss.mss() as sct:
        shot = sct.grab(mon)
        buf = io.BytesIO()
        from PIL import Image
        Image.frombytes("RGB", shot.size, shot.bgra, "raw", "BGRX").save(buf, format="PNG")
        return buf.getvalue()


def capture_printwindow(hwnd_hex: str) -> bytes:
    import win32gui, win32ui, win32con
    hwnd = int(hwnd_hex, 16)
    l, t, r, b = win32gui.GetWindowRect(hwnd)
    w, h = r - l, b - t
    hwnd_dc = win32gui.GetWindowDC(hwnd)
    mfc_dc = win32ui.CreateDCFromHandle(hwnd_dc)
    save_dc = mfc_dc.CreateCompatibleDC()
    bmp = win32ui.CreateBitmap()
    bmp.CreateCompatibleBitmap(mfc_dc, w, h)
    save_dc.SelectObject(bmp)
    ctypes.windll.user32.PrintWindow(hwnd, save_dc.GetSafeHdc(), 0x00000002)
    bmpinfo = bmp.GetInfo()
    bmpstr = bmp.GetBitmapBits(True)
    from PIL import Image
    img = Image.frombuffer("RGBA", (bmpinfo["bmWidth"], bmpinfo["bmHeight"]), bmpstr, "raw", "BGRA", 0, 1)
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    win32gui.DeleteObject(bmp.GetHandle())
    save_dc.DeleteDC()
    mfc_dc.DeleteDC()
    win32gui.ReleaseDC(hwnd, hwnd_dc)
    return buf.getvalue()


def handle(req: dict) -> dict:
    req_id = req.get("id")
    try:
        hwnd_hex = req.get("hwnd_hex", "")
        x, y, w, h = req.get("x", 0), req.get("y", 0), req.get("w", 0), req.get("h", 0)
        if _MSS_OK:
            data = capture_mss(hwnd_hex, x, y, w, h)
        else:
            data = capture_printwindow(hwnd_hex)
        return {"id": req_id, "png_b64": base64.b64encode(data).decode(), "error": None}
    except Exception as e:
        return {"id": req_id, "png_b64": None, "error": str(e)}


def main():
    _dpi_aware()
    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        try:
            req = json.loads(line)
        except json.JSONDecodeError:
            continue
        resp = handle(req)
        sys.stdout.write(json.dumps(resp) + "\n")
        sys.stdout.flush()


if __name__ == "__main__":
    main()
