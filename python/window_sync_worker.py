# @PROTECTED — DO NOT MODIFY without the user's explicit permission.
# Python window-sync worker: enforces locked window position every 2ms,
# handles WS_MAXIMIZE edge detection, IsIconic restoration, and owner binding.
"""Persistent window-sync worker — protocol ported from reference implementation.

Plain-text line protocol (stdin):
  move <hwnd> <main_hwnd> <shell_x> <shell_y> <shell_w> <shell_h> <x_offset> <y_offset> <bottom_reserve> <frame_left> <frame_top> <frame_right> <frame_bottom>
  owner <hwnd> <owner_hwnd>
  quit

Responses (stdout):
  O    — move acknowledged
  OK   — owner acknowledged

The caller provides the shell client rect in physical screen pixels. The
worker applies the drop-zone offsets directly to that rect so the locked
window stays inside the visible content area.
"""
import ctypes
import ctypes.wintypes
import sys

user32 = ctypes.windll.user32
try:
    user32.SetProcessDPIAware()
except Exception:
    pass

# WS_MAXIMIZE edge-detect constants — Qt's frameless title-bar double-click
# calls showMaximized() directly (bypassing WM_SYSCOMMAND), so we watch the
# style bit and use ShowWindow(SW_RESTORE) on the rising edge.
GWL_STYLE      = -16
WS_MAXIMIZE    = 0x01000000
SW_RESTORE     = 9
WM_CANCELMODE  = 0x001F

# SetWindowPos flags:
#   SWP_NOACTIVATE (0x10) — don't steal focus
#   SWP_NOZORDER   (0x04) — don't change z-order
#   SWP_NOSENDCHANGING (0x400) — skip WM_WINDOWPOSCHANGING so the target
#     window cannot veto or modify the proposed rect (prevents minimum-size
#     enforcement and custom snap logic from breaking alignment).
SWP_FLAGS = 0x0414

# SendMessageTimeoutW flags:
#   SMTO_ABORTIFHUNG (0x02) — return immediately if target is unresponsive.
#   SMTO_NOTIMEOUTIFNOTHUNG was removed: it disables the timeout for non-hung
#   windows, blocking this worker indefinitely if the target's message pump is
#   busy. That stall freezes the 2 ms enforcement loop and the lock appears to
#   "not work". With ABORTIFHUNG only, we always return within SMTO_TIMEOUT.
SMTO_FLAGS   = 0x0002
SMTO_TIMEOUT = 20   # ms; bounded — the 2 ms enforcement loop must keep ticking

# Wire up SendMessageTimeoutW once at startup.
# restype = LRESULT (c_ssize_t on x64). No argtypes — consistent with all
# other user32 calls in this file; avoids the c_ulong/DWORD_PTR size mismatch
# that would overflow a 4-byte buffer with an 8-byte write on 64-bit Windows.
_SendMsgTimeout = user32.SendMessageTimeoutW
_SendMsgTimeout.restype = ctypes.c_ssize_t

last_x, last_y = -9999, -9999
last_max      = {}   # hwnd -> bool, for WS_MAXIMIZE edge detection

def handle_move(parts):
    hwnd           = int(parts[1])
    # parts[2] is main_hwnd — currently unused in the move handler.
    shell_x        = int(parts[3])
    shell_y        = int(parts[4])
    shell_w        = int(parts[5])
    shell_h        = int(parts[6])
    x_offset       = int(parts[7])
    y_offset       = int(parts[8])
    bottom_reserve = int(parts[9])
    frame_left     = int(parts[10])
    frame_top      = int(parts[11])
    frame_right    = int(parts[12])
    frame_bottom   = int(parts[13])
    global last_x, last_y
    wr = ctypes.wintypes.RECT()
    user32.GetWindowRect(hwnd, ctypes.byref(wr))
    client_x = shell_x + x_offset
    client_y = shell_y + y_offset
    client_w = shell_w - x_offset
    client_h = shell_h - y_offset - bottom_reserve
    nx = client_x - frame_left
    ny = client_y - frame_top
    lock_w = client_w + frame_left + frame_right
    lock_h = client_h + frame_top + frame_bottom
    ax, ay = wr.left, wr.top
    cw, ch = wr.right - wr.left, wr.bottom - wr.top
    # If the locked window was minimized externally, restore it so it stays
    # visible inside the shell.
    if user32.IsIconic(hwnd):
        user32.ShowWindow(hwnd, SW_RESTORE)
    # WS_MAXIMIZE rising edge — Qt's frameless title-bar double-click calls
    # showMaximized() directly (bypassing WM_SYSCOMMAND), so we watch the
    # style bit and call ShowWindow(SW_RESTORE) on the False→True edge.
    style  = user32.GetWindowLongW(hwnd, GWL_STYLE)
    is_max = bool(style & WS_MAXIMIZE)
    if is_max and not last_max.get(hwnd, False):
        user32.ShowWindow(hwnd, SW_RESTORE)
    last_max[hwnd] = is_max
    drift = (ax != nx) or (ay != ny) or (cw != lock_w) or (ch != lock_h)
    if drift:
        # Best-effort cancel of any in-progress drag/size modal loop.
        # Bounded by SMTO_TIMEOUT so this can never stall the 2 ms loop;
        # if WM_CANCELMODE is missed, SWP_NOSENDCHANGING below still wins.
        try:
            _SendMsgTimeout(hwnd, WM_CANCELMODE, 0, 0, SMTO_FLAGS, SMTO_TIMEOUT, None)
        except Exception:
            pass
    if nx != last_x or ny != last_y or drift:
        # SWP_NOSENDCHANGING bypasses WM_WINDOWPOSCHANGING so the target
        # window cannot veto or adjust our proposed rect.
        user32.SetWindowPos(hwnd, 0, nx, ny, lock_w, lock_h, SWP_FLAGS)

        # Verify and compensate: some windows enforce constraints (minimum
        # size, aspect ratio) AFTER SetWindowPos — the Win32 rect will not
        # match our target.  Read back the actual position and apply a
        # delta correction so the client area is pixel-perfect against the
        # lock-zone boundary.
        vr = ctypes.wintypes.RECT()
        if user32.GetWindowRect(hwnd, ctypes.byref(vr)):
            vx, vy = vr.left, vr.top
            if vx != nx or vy != ny:
                dx = vx - nx
                dy = vy - ny
                user32.SetWindowPos(hwnd, 0, nx - dx, ny - dy,
                                    lock_w, lock_h, SWP_FLAGS)

        last_x, last_y = nx, ny


def handle_owner(parts):
    hwnd  = int(parts[1])
    owner = int(parts[2])
    try:
        user32.SetWindowLongPtrW.restype  = ctypes.c_void_p
        user32.SetWindowLongPtrW.argtypes = [
            ctypes.wintypes.HWND, ctypes.c_int, ctypes.c_void_p
        ]
        user32.SetWindowLongPtrW(hwnd, -8, owner)
    except Exception:
        user32.SetWindowLongW(hwnd, -8, owner)


for line in sys.stdin:
    line = line.strip()
    if not line:
        continue
    parts = line.split()
    cmd = parts[0]

    if cmd == 'move':
        # Per-command try/except: a single bad hwnd or transient Win32 error
        # must NOT kill the worker — otherwise the lock silently dies and the
        # window can be dragged / does not stay sized.  Always ack 'O' so the
        # Node side knows the worker is still alive.
        try:
            handle_move(parts)
        except Exception as e:
            sys.stderr.write(f'[move] err: {e}\n')
            sys.stderr.flush()
        sys.stdout.write('O')
        sys.stdout.flush()

    elif cmd == 'owner':
        try:
            handle_owner(parts)
        except Exception as e:
            sys.stderr.write(f'[owner] err: {e}\n')
            sys.stderr.flush()
        sys.stdout.write('OK')
        sys.stdout.flush()

    elif cmd == 'quit':
        break
