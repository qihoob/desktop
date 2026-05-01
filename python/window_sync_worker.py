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
WM_EXITSIZEMOVE = 0x0232

last_x, last_y = -9999, -9999
last_max      = {}   # hwnd -> bool, for WS_MAXIMIZE edge detection

for line in sys.stdin:
    line = line.strip()
    if not line:
        continue
    parts = line.split()
    cmd = parts[0]

    if cmd == 'move':
        hwnd           = int(parts[1])
        main_hwnd      = int(parts[2])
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
        # WS_MAXIMIZE rising edge — earlier attempts posted SC_RESTORE on
        # every drift, which Qt's frameless handler ignores (it never went
        # through WM_SYSCOMMAND in the first place) and which oscillated
        # against Qt's own state machine, making the jump worse.  Instead:
        # detect the False→True transition once and call ShowWindow with
        # SW_RESTORE — high-level public API, indistinguishable from the
        # user clicking a real restore button, no style-bit forcing.
        # If the locked window was minimized externally (e.g. user clicked
        # its minimize button), SetWindowPos would update the restored rect
        # and DWM may render a ghost preview at the lock position.
        # Restore it immediately so it stays visible inside the shell.
        if user32.IsIconic(hwnd):
            user32.ShowWindow(hwnd, SW_RESTORE)
        style  = user32.GetWindowLongW(hwnd, GWL_STYLE)
        is_max = bool(style & WS_MAXIMIZE)
        if is_max and not last_max.get(hwnd, False):
            user32.ShowWindow(hwnd, SW_RESTORE)
        last_max[hwnd] = is_max
        drift = (ax != nx) or (ay != ny) or (cw != lock_w) or (ch != lock_h)
        if drift:
            user32.PostMessageW(hwnd, WM_CANCELMODE, 0, 0)
            user32.PostMessageW(hwnd, WM_EXITSIZEMOVE, 0, 0)
        if nx != last_x or ny != last_y or drift:
            user32.SetWindowPos(hwnd, 0, nx, ny, lock_w, lock_h, 0x14)
            last_x, last_y = nx, ny
        sys.stdout.write('O')
        sys.stdout.flush()

    elif cmd == 'owner':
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
        sys.stdout.write('OK')
        sys.stdout.flush()

    elif cmd == 'quit':
        break
