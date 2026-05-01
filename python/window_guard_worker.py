"""Persistent guard worker — detects when the locked window disappears."""
import ctypes
import ctypes.wintypes
import sys

user32 = ctypes.windll.user32

for line in sys.stdin:
    line = line.strip()
    if not line:
        continue
    if line == 'quit':
        break
    try:
        hwnd = int(line)
        r = ctypes.wintypes.RECT()
        user32.GetWindowRect(hwnd, ctypes.byref(r))
        if r.left == 0 and r.top == 0 and r.right == 0 and r.bottom == 0:
            sys.stdout.write('GONE\n')
            sys.stdout.flush()
    except Exception:
        pass
