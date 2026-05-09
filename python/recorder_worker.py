import ctypes
import json
import os
import sys
import threading
import time
from dataclasses import dataclass

_DEBUG = os.environ.get('RECORDER_DEBUG', '0') == '1'

def _debug(msg: str) -> None:
    if _DEBUG:
        sys.stderr.write(msg)
        sys.stderr.flush()

# Match Electron Main's PerMonitorV2 DPI awareness so pynput hook coordinates
# align with GetClientRect/ClientToScreen (physical pixels). Without this, the
# parent passes physical-pixel bounds but pynput reports OS-scaled logical
# coordinates, and inside_bounds() rejects every click.
try:
    ctypes.windll.shcore.SetProcessDpiAwareness(2)
except Exception:
    try:
        ctypes.windll.user32.SetProcessDPIAware()
    except Exception:
        pass

try:
    from pynput import mouse, keyboard
except Exception:
    mouse = None
    keyboard = None


@dataclass
class RecorderContext:
    session_id: str | None = None
    group_id: str | None = None
    label: str | None = None
    bounds: dict | None = None
    state: str = "idle"
    step_count: int = 0
    last_error: str | None = None


ctx = RecorderContext()
mouse_listener = None
keyboard_listener = None
lock = threading.Lock()


def emit(payload: dict) -> None:
    sys.stdout.write(json.dumps(payload, ensure_ascii=False) + "\n")
    sys.stdout.flush()


def snapshot() -> dict:
    return {
        "state": ctx.state,
        "sessionId": ctx.session_id,
        "groupId": ctx.group_id,
        "label": ctx.label,
        "stepCount": ctx.step_count,
        "bounds": ctx.bounds,
        "lastError": ctx.last_error,
    }


def inside_bounds(x: int, y: int) -> bool:
    if not ctx.bounds:
        return False
    left = int(ctx.bounds.get("left", 0))
    top = int(ctx.bounds.get("top", 0))
    width = int(ctx.bounds.get("width", 0))
    height = int(ctx.bounds.get("height", 0))
    return left <= x < left + width and top <= y < top + height


def to_relative(x: int, y: int) -> tuple[int, int]:
    left = int(ctx.bounds.get("left", 0))
    top = int(ctx.bounds.get("top", 0))
    return x - left, y - top


def next_seq() -> int:
    with lock:
      ctx.step_count += 1
      return ctx.step_count


def emit_status() -> None:
    emit({"event": "recorder.status", "status": snapshot()})


def emit_step(step: dict) -> None:
    emit({"event": "recorder.step", "step": step})


# ─── Mouse ───────────────────────────────────────────────────────────────────

_last_click_time = 0
_last_click_pos = (0, 0)

def on_click(x: int, y: int, button, pressed: bool) -> None:
    global _last_click_time, _last_click_pos

    if not pressed:
        return
    if ctx.state != "recording" or not inside_bounds(x, y):
        return

    is_left = mouse and button == mouse.Button.left
    is_right = mouse and button == mouse.Button.right
    if not is_left and not is_right:
        return

    now = int(time.time() * 1000)
    same_pos = abs(x - _last_click_pos[0]) < 8 and abs(y - _last_click_pos[1]) < 8
    elapsed = now - _last_click_time

    if is_left:
        # pynput artifact: ignore if within 50ms at same position (hardware double-fire).
        if elapsed < 50 and same_pos:
            return
        # Double-click: second left click within 400ms at same position.
        if same_pos and 50 <= elapsed < 400:
            _last_click_time = now
            rx, ry = to_relative(x, y)
            emit_step({
                "id": f"step_{now}",
                "seq": next_seq(),
                "type": "click",
                "ts": now,
                "x": rx,
                "y": ry,
                "button": "Button.left",
                "count": 2,
            })
            return
        # Slow duplicate (> 400ms): treat as new single click.
        _last_click_time = now
        _last_click_pos = (x, y)
        rx, ry = to_relative(x, y)
        emit_step({
            "id": f"step_{now}",
            "seq": next_seq(),
            "type": "click",
            "ts": now,
            "x": rx,
            "y": ry,
            "button": "Button.left",
        })
        return

    if is_right:
        # Right-click: no debounce needed (pynput doesn't double-fire right clicks).
        _last_click_time = now
        _last_click_pos = (x, y)
        rx, ry = to_relative(x, y)
        emit_step({
            "id": f"step_{now}",
            "seq": next_seq(),
            "type": "click",
            "ts": now,
            "x": rx,
            "y": ry,
            "button": "Button.right",
        })


def on_scroll(x: int, y: int, dx: int, dy: int) -> None:
    if ctx.state != "recording" or not inside_bounds(x, y):
        return
    rx, ry = to_relative(x, y)
    emit_step({
        "id": f"step_{int(time.time() * 1000)}",
        "seq": next_seq(),
        "type": "scroll",
        "ts": int(time.time() * 1000),
        "x": rx,
        "y": ry,
        "direction": "up" if dy > 0 else "down",
        "amount": abs(int(dy)) or 1,
    })


# ─── Keyboard ────────────────────────────────────────────────────────────────

# Read text from Windows clipboard using ctypes (no external deps).
# Retries on transient OpenClipboard failures (target app may have it locked).
def _read_clipboard_text() -> str | None:
    CF_UNICODETEXT = 13
    last_err = None
    for attempt in range(5):
        try:
            if not ctypes.windll.user32.OpenClipboard(0):
                last_err = "OpenClipboard failed"
                time.sleep(0.02)
                continue
            try:
                h = ctypes.windll.user32.GetClipboardData(CF_UNICODETEXT)
                if not h:
                    last_err = "GetClipboardData returned NULL (no unicode text)"
                    return None
                p = ctypes.windll.kernel32.GlobalLock(h)
                if not p:
                    last_err = "GlobalLock failed"
                    return None
                try:
                    text = ctypes.wstring_at(p)
                    _debug(f"[REC] clipboard read OK len={len(text)} preview={text[:30]!r}\n")
                    return text
                finally:
                    ctypes.windll.kernel32.GlobalUnlock(h)
            finally:
                ctypes.windll.user32.CloseClipboard()
        except Exception as e:
            last_err = f"exception: {e!r}"
            time.sleep(0.02)
    sys.stderr.write(f"[REC] clipboard read FAILED after 5 retries: {last_err}\n")
    sys.stderr.flush()
    return None


# ─── Direct WH_KEYBOARD_LL hook for Ctrl+V (pynput bypass) ──────────────────
# pynput on Windows calls ToUnicode() to resolve key chars. With Ctrl held,
# ToUnicode(VK_V) returns chr(22) or '' which some pynput versions mishandle,
# silently not calling on_press. Our own ctypes hook checks vkCode directly —
# no char translation, no ambiguity. Runs in a dedicated thread with its own
# Win32 message pump (required for LL hooks to receive events).

_WH_KEYBOARD_LL = 13
_WM_KEYDOWN     = 0x0100
_WM_SYSKEYDOWN  = 0x0104
_WM_QUIT        = 0x0012
_VK_V_CODE      = 0x56
# _VK_CONTROL already defined below; use 0x11 inline to avoid forward-ref


class _KBDLLHOOKSTRUCT(ctypes.Structure):
    _fields_ = [
        ("vkCode",      ctypes.c_ulong),
        ("scanCode",    ctypes.c_ulong),
        ("flags",       ctypes.c_ulong),
        ("time",        ctypes.c_ulong),
        ("dwExtraInfo", ctypes.POINTER(ctypes.c_ulong)),
    ]


_LowLevelKeyboardProc = ctypes.WINFUNCTYPE(
    ctypes.c_ssize_t,   # LRESULT
    ctypes.c_int,       # nCode
    ctypes.c_size_t,    # wParam (WPARAM)
    ctypes.c_ssize_t,   # lParam (LPARAM — pointer to KBDLLHOOKSTRUCT)
)

_raw_hook_handle = None
_raw_hook_proc_ref = None    # keep reference — WINFUNCTYPE objects are GC'd if not retained
_raw_hook_thread: "threading.Thread | None" = None
_raw_hook_thread_id: "int | None" = None
_raw_hook_ready = threading.Event()


_VK_C_CODE = 0x43


def _ctrl_held_in_hook() -> bool:
    """Check Ctrl state inside a WH_KEYBOARD_LL callback. Must use GetKeyState,
    not GetAsyncKeyState — MSDN: async state is updated AFTER the hook fires."""
    return (bool(ctypes.windll.user32.GetKeyState(0xA2) & 0x8000) or   # VK_LCONTROL
            bool(ctypes.windll.user32.GetKeyState(0xA3) & 0x8000))      # VK_RCONTROL


def _raw_hook_cb(nCode: int, wParam: int, lParam: int) -> int:
    if nCode >= 0 and wParam in (_WM_KEYDOWN, _WM_SYSKEYDOWN) and ctx.state == "recording":
        kb = ctypes.cast(lParam, ctypes.POINTER(_KBDLLHOOKSTRUCT)).contents
        vk = kb.vkCode

        if vk == _VK_V_CODE and _ctrl_held_in_hook():
            _debug("[HOOK] raw Ctrl+V detected\n")
            if _key_debounced("ctrl+v"):
                # Offload so hook callback returns in <1ms (avoids LowLevelHooksTimeout).
                threading.Thread(target=_emit_paste_step, daemon=True).start()

        elif vk == _VK_C_CODE and _ctrl_held_in_hook():
            _debug("[HOOK] raw Ctrl+C detected\n")
            if _key_debounced("ctrl+c"):
                now = int(time.time() * 1000)
                emit_step({"id": f"step_{now}", "seq": next_seq(), "type": "key", "ts": now, "key": "Ctrl+C"})
                _debug("[HOOK] Ctrl+C step emitted\n")

    return ctypes.windll.user32.CallNextHookEx(None, nCode, wParam, lParam)


def _emit_paste_step() -> None:
    text = _read_clipboard_text() or ''
    now = int(time.time() * 1000)
    # Always emit as `input` type regardless of clipboard state.
    # Empty text → step is still created so the user can fill in text (or a
    # {变量名}) via the StepTextEditor in the step-detail drawer.
    emit_step({"id": f"step_{now}", "seq": next_seq(), "type": "input", "ts": now, "text": text})
    if text:
        _debug(f"[HOOK] input step emitted len={len(text)} preview={text[:30]!r}\n")
    else:
        _debug("[HOOK] clipboard empty — emitted input step with empty text (edit in drawer)\n")


def _raw_hook_thread_main() -> None:
    global _raw_hook_handle, _raw_hook_proc_ref, _raw_hook_thread_id
    _raw_hook_proc_ref = _LowLevelKeyboardProc(_raw_hook_cb)
    # hMod must be NULL for WH_KEYBOARD_LL (MSDN: hook proc is in calling process, not a DLL).
    _raw_hook_handle = ctypes.windll.user32.SetWindowsHookExW(
        _WH_KEYBOARD_LL, _raw_hook_proc_ref, None, 0
    )
    if not _raw_hook_handle:
        err = ctypes.GetLastError()
        sys.stderr.write(f"[HOOK] SetWindowsHookExW FAILED err={err}\n"); sys.stderr.flush()  # always log errors
        _raw_hook_ready.set()
        return
    _raw_hook_thread_id = ctypes.windll.kernel32.GetCurrentThreadId()
    _debug(f"[HOOK] WH_KEYBOARD_LL installed handle={_raw_hook_handle} tid={_raw_hook_thread_id}\n")
    _raw_hook_ready.set()
    # Message pump — without this the OS never delivers events to our hook.
    msg_buf = (ctypes.c_byte * 64)()
    while True:
        ret = ctypes.windll.user32.GetMessageW(msg_buf, None, 0, 0)
        if ret == 0 or ret == -1:
            break
        ctypes.windll.user32.TranslateMessage(msg_buf)
        ctypes.windll.user32.DispatchMessageW(msg_buf)
    if _raw_hook_handle:
        ctypes.windll.user32.UnhookWindowsHookEx(_raw_hook_handle)
        _raw_hook_handle = None
    sys.stderr.write("[HOOK] thread exited\n"); sys.stderr.flush()  # always log


def _start_raw_hook() -> None:
    global _raw_hook_thread
    if _raw_hook_thread and _raw_hook_thread.is_alive():
        return
    _raw_hook_ready.clear()
    _raw_hook_thread = threading.Thread(target=_raw_hook_thread_main, daemon=True, name="raw-kb-hook")
    _raw_hook_thread.start()
    _raw_hook_ready.wait(timeout=1.0)


def _stop_raw_hook() -> None:
    global _raw_hook_thread_id
    tid = _raw_hook_thread_id
    if tid:
        ctypes.windll.user32.PostThreadMessageW(tid, _WM_QUIT, 0, 0)
        _raw_hook_thread_id = None


# Use GetKeyState (not GetAsyncKeyState) — MSDN says GetAsyncKeyState is unreliable
# inside keyboard hook callbacks because async state is updated AFTER the callback fires.
def _is_ctrl_down() -> bool:
    return (bool(ctypes.windll.user32.GetKeyState(0xA2) & 0x8000) or  # VK_LCONTROL
            bool(ctypes.windll.user32.GetKeyState(0xA3) & 0x8000))     # VK_RCONTROL


_ctrl_held = False
_shift_held = False
_alt_held = False
# Debounce: track last key event to prevent pynput double-fires on Windows.
_last_key_seq_time: dict[str, int] = {}
_KEY_DEBOUNCE_MS = 80

# Ctrl+key combos that are meaningful to capture (exclude V which has special handling).
_CTRL_COMBO_KEYS = {"a", "c", "x", "z", "y", "s", "f", "h", "p", "w"}


def _key_debounced(key_name: str) -> bool:
    """Returns True and records the time if this key should be processed; False if it's a duplicate fire."""
    now = int(time.time() * 1000)
    last = _last_key_seq_time.get(key_name, 0)
    if now - last < _KEY_DEBOUNCE_MS:
        return False
    _last_key_seq_time[key_name] = now
    return True


def on_press(key) -> None:
    global _ctrl_held, _shift_held, _alt_held
    if ctx.state != "recording":
        return

    # Track modifier states (kept as fallback; Windows API is primary).
    if keyboard and key in (keyboard.Key.ctrl, keyboard.Key.ctrl_l, keyboard.Key.ctrl_r):
        _ctrl_held = True
        _debug("[KEY] >>> CTRL DOWN\n")
        return
    if keyboard and key in (keyboard.Key.shift, keyboard.Key.shift_l, keyboard.Key.shift_r):
        _shift_held = True
        return
    if keyboard and key in (keyboard.Key.alt, keyboard.Key.alt_l, keyboard.Key.alt_r, keyboard.Key.alt_gr):
        _alt_held = True
        return

    char = getattr(key, "char", None)
    vk   = getattr(key, "vk",   None)

    # Use Windows API for reliable Ctrl detection (pynput hook tracking can miss events).
    ctrl_down = _is_ctrl_down() or _ctrl_held

    # pynput on Windows can give:
    #   1) char = '\x16'  (control char, e.g. Ctrl+V → chr(22))
    #   2) char = None    with vk = 86  (virtual-key code for 'V')
    #   3) char = 'v'     (plain letter)
    # Normalize cases 1 and 2 to plain lowercase letter.
    if char and len(char) == 1:
        code = ord(char)
        if 1 <= code <= 26:                              # control char → letter
            char = chr(ord('a') + code - 1)
    elif char is None and vk is not None and 65 <= vk <= 90:
        char = chr(vk - 65 + ord('a'))                   # VK_A=65…VK_Z=90 → letter

    _debug(f"[KEY] press char={char!r} vk={vk} ctrl={ctrl_down}\n")

    # Ctrl+V is handled exclusively by the raw WH_KEYBOARD_LL hook (_raw_hook_cb).
    # Do NOT handle it here — pynput could set the debounce flag without emitting
    # a step (empty clipboard case), which would then block the raw hook from firing.
    is_v = (char is not None and char.lower() == "v") or vk == 86
    if ctrl_down and is_v:
        return

    # Detect other Ctrl+key combos (Ctrl+A, Ctrl+C, Ctrl+X, Ctrl+Z, etc.).
    if ctrl_down and char and char.lower() in _CTRL_COMBO_KEYS:
        combo = f"Ctrl+{char.upper()}"
        if not _key_debounced(combo):
            return
        now = int(time.time() * 1000)
        emit_step({
            "id": f"step_{now}",
            "seq": next_seq(),
            "type": "key",
            "ts": now,
            "key": combo,
        })
        return

    # Skip raw letter/digit keystrokes — these are IME pinyin input and produce
    # garbled text (e.g. "sshhuuaanngg" instead of "双全"). Text input should
    # be recorded via Ctrl+V paste (see above).
    if char and len(char) == 1 and (char.isalpha() or char.isdigit()):
        return

    # Special keys: Enter, Tab, Escape, Backspace, Delete, arrows, F-keys, etc.
    key_str = str(key)
    if not _key_debounced(key_str):
        return

    normalized = _normalize_key(key_str)
    if normalized:
        now = int(time.time() * 1000)
        emit_step({
            "id": f"step_{now}",
            "seq": next_seq(),
            "type": "key",
            "ts": now,
            "key": normalized,
        })


def on_release(key) -> None:
    global _ctrl_held, _shift_held, _alt_held
    if keyboard and key in (keyboard.Key.ctrl, keyboard.Key.ctrl_l, keyboard.Key.ctrl_r):
        _ctrl_held = False
    if keyboard and key in (keyboard.Key.shift, keyboard.Key.shift_l, keyboard.Key.shift_r):
        _shift_held = False
    if keyboard and key in (keyboard.Key.alt, keyboard.Key.alt_l, keyboard.Key.alt_r, keyboard.Key.alt_gr):
        _alt_held = False


def _normalize_key(key_str: str) -> str | None:
    mapping = {
        "Key.enter": "Enter",
        "Key.tab": "Tab",
        "Key.esc": "Escape",
        "Key.escape": "Escape",
        "Key.backspace": "Backspace",
        "Key.delete": "Delete",
        "Key.space": " ",
        "Key.up": "ArrowUp",
        "Key.down": "ArrowDown",
        "Key.left": "ArrowLeft",
        "Key.right": "ArrowRight",
        "Key.f1": "F1", "Key.f2": "F2", "Key.f3": "F3", "Key.f4": "F4",
        "Key.f5": "F5", "Key.f6": "F6", "Key.f7": "F7", "Key.f8": "F8",
        "Key.f10": "F10", "Key.f11": "F11", "Key.f12": "F12",
    }
    return mapping.get(key_str)


# ─── Listener lifecycle ───────────────────────────────────────────────────────

def ensure_listeners() -> None:
    global mouse_listener, keyboard_listener
    if mouse is None or keyboard is None:
        raise RuntimeError("pynput not available")
    if mouse_listener is None:
        mouse_listener = mouse.Listener(on_click=on_click, on_scroll=on_scroll)
        mouse_listener.start()
        _debug(f"[REC] mouse listener started, alive={mouse_listener.running}\n")
    if keyboard_listener is None:
        keyboard_listener = keyboard.Listener(on_press=on_press, on_release=on_release)
        keyboard_listener.start()
        _debug(f"[REC] keyboard listener started, alive={keyboard_listener.running}\n")
    _start_raw_hook()


def stop_listeners() -> None:
    global mouse_listener, keyboard_listener, _ctrl_held, _shift_held, _alt_held, _last_key_seq_time
    if mouse_listener is not None:
        mouse_listener.stop()
        mouse_listener = None
    if keyboard_listener is not None:
        keyboard_listener.stop()
        keyboard_listener = None
    _stop_raw_hook()
    _ctrl_held = False
    _shift_held = False
    _alt_held = False
    _last_key_seq_time.clear()


# ─── RPC command handler ──────────────────────────────────────────────────────

def handle(req: dict) -> dict:
    # Single `global` declaration at function top — Python forbids declaring
    # a name `global` after any assignment to it within the same function.
    global _last_click_time, _last_click_pos
    cmd = req.get("cmd")
    if cmd == "status":
        return {"id": req.get("id"), "status": snapshot()}

    if cmd == "start":
        ensure_listeners()
        ctx.session_id = req.get("session_id")
        ctx.group_id = req.get("group_id")
        ctx.label = req.get("label")
        ctx.bounds = req.get("bounds")
        ctx.state = "recording"
        ctx.step_count = 0
        ctx.last_error = None
        _last_click_time = 0
        _last_click_pos = (0, 0)
        status = snapshot()
        emit_status()
        return {"id": req.get("id"), "ok": True, "status": status}

    if cmd == "stop":
        stop_listeners()
        ctx.state = "idle"
        ctx.session_id = None
        ctx.group_id = None
        ctx.label = None
        _last_click_time = 0
        _last_click_pos = (0, 0)
        status = snapshot()
        emit_status()
        return {"id": req.get("id"), "ok": True, "status": status}

    return {"id": req.get("id"), "error": f"unknown cmd: {cmd}"}


def main() -> None:
    emit_status()
    for raw_line in sys.stdin:
        line = raw_line.strip()
        if not line:
            continue
        req = json.loads(line)
        try:
            resp = handle(req)
        except Exception as exc:
            ctx.last_error = str(exc)
            emit({"event": "recorder.error", "error": ctx.last_error})
            emit_status()
            resp = {"id": req.get("id"), "error": str(exc)}
        emit(resp)
    stop_listeners()


if __name__ == "__main__":
    main()
