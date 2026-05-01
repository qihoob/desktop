// @PROTECTED — DO NOT MODIFY without the user's explicit permission.
// Drag-lock detector: detects windows dragged over the shell drop zone.
import koffi from 'koffi';
import {
  VK_LBUTTON, GW_HWNDNEXT, GA_ROOT,
  GetAsyncKeyState, GetCursorPos, GetTopWindow, GetWindowZ, GetAncestor,
  GetWindowRect, IsWindowVisible,
} from '../../toolkit/window-finder/win32-bindings';

type Bounds = { x: number; y: number; width: number; height: number };

function hwndHex(hwnd: bigint): string {
  return hwnd.toString(16).padStart(16, '0');
}

const MIN_DRAG_PX = 10;

export class DragLockDetector {
  private timer: ReturnType<typeof setInterval> | null = null;
  private prevDown = false;
  private downAt: { x: number; y: number } | null = null;

  constructor(
    private readonly shellHwnd: bigint,
    private readonly getBounds: () => Bounds | null,
    private readonly isLocked: (hwnd: bigint) => boolean,
    private readonly onDrop: (hwnd: bigint) => void,
  ) {}

  start(): void {
    if (!GetAsyncKeyState || !GetCursorPos || !GetTopWindow || !GetWindowZ) return;
    this.timer = setInterval(() => { this.poll(); }, 50);
  }

  stop(): void {
    if (this.timer) { clearInterval(this.timer); this.timer = null; }
  }

  private poll(): void {
    const down = ((GetAsyncKeyState!(VK_LBUTTON) as number) & 0x8000) !== 0;
    const wasDown = this.prevDown;
    this.prevDown = down;

    if (!wasDown && down) {
      const pt = { x: 0, y: 0 };
      GetCursorPos!(pt);
      this.downAt = { x: pt.x, y: pt.y };
      return;
    }

    if (!wasDown || down) return;

    const pt = { x: 0, y: 0 };
    GetCursorPos!(pt);

    if (this.downAt) {
      const dx = pt.x - this.downAt.x;
      const dy = pt.y - this.downAt.y;
      this.downAt = null;
      if (Math.sqrt(dx * dx + dy * dy) < MIN_DRAG_PX) return;
    }

    const bounds = this.getBounds();
    if (!bounds) return;
    if (pt.x < bounds.x || pt.x > bounds.x + bounds.width || pt.y < bounds.y || pt.y > bounds.y + bounds.height) return;

    const target = this.findWindowAtPoint(pt.x, pt.y);
    if (target !== null) this.onDrop(target);
  }

  private findWindowAtPoint(px: number, py: number): bigint | null {
    let hwnd = koffi.address(GetTopWindow!(null) as object);
    const shellKey = hwndHex(this.shellHwnd);

    while (hwnd !== 0n) {
      const key = hwndHex(hwnd);

      if (key !== shellKey && IsWindowVisible && (IsWindowVisible(hwnd) as boolean)) {
        const rect = { left: 0, top: 0, right: 0, bottom: 0 };
        if (GetWindowRect && (GetWindowRect(hwnd, rect) as boolean)) {
          if (px >= rect.left && px < rect.right && py >= rect.top && py < rect.bottom) {
            const root = GetAncestor
              ? koffi.address(GetAncestor(hwnd, GA_ROOT) as object)
              : hwnd;
            if (root !== 0n && hwndHex(root) !== shellKey && !this.isLocked(root)) {
              return root;
            }
          }
        }
      }

      hwnd = koffi.address(GetWindowZ!(hwnd, GW_HWNDNEXT) as object);
    }
    return null;
  }
}
