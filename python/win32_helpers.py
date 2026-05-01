"""One-shot Win32 helpers — reads JSON request from argv[1], prints JSON result to stdout.

Supported commands:
  get_window_info: {"cmd": "get_window_info", "hwnd_hex": "..."}
  type_text:       {"cmd": "type_text", "hwnd_hex": "...", "text": "..."}
  uia_inspect:     {"cmd": "uia_inspect", "hwnd_hex": "..."}
"""
import sys, json, ctypes, ctypes.wintypes


def get_window_info(hwnd: int) -> dict:
    rc = ctypes.wintypes.RECT()
    ctypes.windll.user32.GetWindowRect(hwnd, ctypes.byref(rc))
    buf = ctypes.create_unicode_buffer(512)
    ctypes.windll.user32.GetWindowTextW(hwnd, buf, 512)
    return {"rect": {"left": rc.left, "top": rc.top, "right": rc.right, "bottom": rc.bottom}, "title": buf.value}


def type_text_via_postmessage(hwnd: int, text: str) -> None:
    for ch in text:
        vk = ctypes.windll.user32.VkKeyScanW(ord(ch)) & 0xFF
        ctypes.windll.user32.PostMessageW(hwnd, 0x0100, vk, 0)   # WM_KEYDOWN
        ctypes.windll.user32.PostMessageW(hwnd, 0x0102, ord(ch), 0)  # WM_CHAR
        ctypes.windll.user32.PostMessageW(hwnd, 0x0101, vk, 0)   # WM_KEYUP


def uia_inspect(hwnd: int) -> dict:
    try:
        import pywinauto
        app = pywinauto.Application(backend="uia").connect(handle=hwnd)
        win = app.window(handle=hwnd)
        children = [{"title": c.window_text(), "ctrl_type": str(c.element_info.control_type)} for c in win.children()]
        return {"ok": True, "children": children}
    except Exception as e:
        return {"ok": False, "error": str(e)}


def main():
    if len(sys.argv) < 2:
        print(json.dumps({"error": "no request"}))
        return
    try:
        req = json.loads(sys.argv[1])
    except json.JSONDecodeError as e:
        print(json.dumps({"error": str(e)}))
        return
    cmd = req.get("cmd")
    hwnd = int(req.get("hwnd_hex", "0"), 16)
    if cmd == "get_window_info":
        print(json.dumps(get_window_info(hwnd)))
    elif cmd == "type_text":
        type_text_via_postmessage(hwnd, req.get("text", ""))
        print(json.dumps({"ok": True}))
    elif cmd == "uia_inspect":
        print(json.dumps(uia_inspect(hwnd)))
    else:
        print(json.dumps({"error": f"unknown cmd: {cmd}"}))


if __name__ == "__main__":
    main()
