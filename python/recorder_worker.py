import ctypes
import json
import sys
import threading
import time
from dataclasses import dataclass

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
    # Don't emit status here — the TS service synthesizes a status update from
    # each step event and forwards it to the renderer, so a second emit just
    # doubles per-click IPC traffic.
    emit({"event": "recorder.step", "step": step})


_last_click_time = 0
_last_click_pos = (0, 0)

def on_click(x: int, y: int, button, pressed: bool) -> None:
    global _last_click_time, _last_click_pos

    if not pressed or button != mouse.Button.left:
        return
    if ctx.state != "recording" or not inside_bounds(x, y):
        return

    # Debounce: ignore clicks within 100ms and 5px of the last recorded click
    now = int(time.time() * 1000)
    if now - _last_click_time < 100 and abs(x - _last_click_pos[0]) < 5 and abs(y - _last_click_pos[1]) < 5:
        return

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
        "button": str(button),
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


def on_press(key) -> None:
    if ctx.state != "recording":
        return
    text = getattr(key, "char", None)
    if text:
        emit_step({
            "id": f"step_{int(time.time() * 1000)}",
            "seq": next_seq(),
            "type": "input",
            "ts": int(time.time() * 1000),
            "text": text,
        })
        return
    emit_step({
        "id": f"step_{int(time.time() * 1000)}",
        "seq": next_seq(),
        "type": "key",
        "ts": int(time.time() * 1000),
        "key": str(key),
    })


def ensure_listeners() -> None:
    global mouse_listener, keyboard_listener
    if mouse is None or keyboard is None:
        raise RuntimeError("pynput not available")
    if mouse_listener is None:
        mouse_listener = mouse.Listener(on_click=on_click, on_scroll=on_scroll)
        mouse_listener.start()
    if keyboard_listener is None:
        keyboard_listener = keyboard.Listener(on_press=on_press)
        keyboard_listener.start()


def stop_listeners() -> None:
    global mouse_listener, keyboard_listener
    if mouse_listener is not None:
        mouse_listener.stop()
        mouse_listener = None
    if keyboard_listener is not None:
        keyboard_listener.stop()
        keyboard_listener = None


def handle(req: dict) -> dict:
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
        status = snapshot()
        emit_status()
        return {"id": req.get("id"), "ok": True, "status": status}

    if cmd == "stop":
        stop_listeners()
        ctx.state = "idle"
        ctx.session_id = None
        ctx.group_id = None
        ctx.label = None
        global _last_click_time, _last_click_pos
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
