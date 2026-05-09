import { Injectable } from '@nestjs/common';
import { screen } from 'electron';
import { windMousePath } from './windmouse';
import {
  SetCursorPos, GetCursorPos, mouse_event,
  MOUSEEVENTF_MOVE, MOUSEEVENTF_ABSOLUTE,
  MOUSEEVENTF_LEFTDOWN, MOUSEEVENTF_LEFTUP,
  MOUSEEVENTF_RIGHTDOWN, MOUSEEVENTF_RIGHTUP,
  PostMessageW,
  WM_MOUSEMOVE, WM_LBUTTONDOWN, WM_LBUTTONUP, WM_RBUTTONDOWN, WM_RBUTTONUP,
  MK_LBUTTON, MK_RBUTTON,
} from '../window-finder/win32-bindings';

function makeLParam(x: number, y: number): bigint {
  const lo = x & 0xFFFF;
  const hi = y & 0xFFFF;
  return BigInt(lo | (hi << 16));
}

const SCREEN_W = 65535;
const SCREEN_H = 65535;

function toAbsolute(x: number, y: number, sw: number, sh: number): [number, number] {
  return [Math.round((x / sw) * SCREEN_W), Math.round((y / sh) * SCREEN_H)];
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

// Gaussian random — more human-like variation than uniform.
function gaussRand(mean: number, std: number): number {
  const u = 1 - Math.random();
  const v = Math.random();
  const z = Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  return Math.max(0, mean + z * std);
}

// Small random offset so repeated clicks on the same element aren't identical.
function jitter(v: number, spread: number): number {
  return v + (Math.random() - 0.5) * spread;
}

@Injectable()
export class MouseService {
  async moveTo(x: number, y: number): Promise<void> {
    if (!SetCursorPos || !mouse_event) return;

    // getPrimaryDisplay().bounds returns LOGICAL pixels (DPI-unscaled).
    // Per-Monitor DPI V2 (SetProcessDpiAwareness(2)): GetCursorPos returns
    // LOGICAL pixels. Multiply by scaleFactor to get physical screen dimensions
    // for the mouse_event(MOUSEEVENTF_ABSOLUTE) coordinate mapping.
    const display = screen.getPrimaryDisplay();
    const sw = Math.round(display.bounds.width  * display.scaleFactor);
    const sh = Math.round(display.bounds.height * display.scaleFactor);

    let fromX = 0;
    let fromY = 0;
    if (GetCursorPos) {
      const pt = { x: 0, y: 0 };
      if (GetCursorPos(pt) as boolean) { fromX = pt.x; fromY = pt.y; }
    }

    const dist = Math.hypot(x - fromX, y - fromY);
    if (dist < 2) return;

    // ~5% of moves have a brief pre-move hesitation (human reaction lag).
    if (Math.random() < 0.05) await sleep(gaussRand(38, 15));

    const path = windMousePath(fromX, fromY, x, y);

    // Compute max lateral deviation from the straight line for diagnostics.
    const distSq = dist * dist;
    let maxDev = 0;
    for (const pt of path) {
      const t = distSq > 0
        ? ((pt.x - fromX) * (x - fromX) + (pt.y - fromY) * (y - fromY)) / distSq
        : 0;
      const projX = fromX + t * (x - fromX);
      const projY = fromY + t * (y - fromY);
      maxDev = Math.max(maxDev, Math.hypot(pt.x - projX, pt.y - projY));
    }
    // Perf: console.log on every mouse move blocks the main process with synchronous terminal I/O.
    // Only log when SIYU_DEV_MOUSE_LOG=1 (dev-only debug aid).
    if (process.env['SIYU_DEV_MOUSE_LOG'] === '1') {
      console.log(
        `[mouse] moveTo (${fromX},${fromY})→(${x},${y}) dist=${Math.round(dist)} pts=${path.length} maxDev=${Math.round(maxDev)}px physScreen=${sw}x${sh} scale=${display.scaleFactor}`,
      );
    }

    for (const pt of path) {
      const [ax, ay] = toAbsolute(pt.x, pt.y, sw, sh);
      mouse_event(MOUSEEVENTF_MOVE | MOUSEEVENTF_ABSOLUTE, ax, ay, 0, 0);
      await sleep(pt.delayMs);
    }

    // Hard-set to guarantee landing exactly on the target pixel.
    SetCursorPos(x, y);
  }

  async click(x: number, y: number): Promise<void> {
    if (!mouse_event) return;
    // ±1 px jitter — realistic human hand precision, doesn't miss small buttons.
    const jx = Math.round(jitter(x, 2));
    const jy = Math.round(jitter(y, 2));
    await this.moveTo(jx, jy);

    // Pre-click pause: Gaussian ~80 ms (humans take 50–130 ms after landing).
    await sleep(gaussRand(80, 22));

    const d1 = screen.getPrimaryDisplay();
    const sw1 = Math.round(d1.bounds.width * d1.scaleFactor);
    const sh1 = Math.round(d1.bounds.height * d1.scaleFactor);
    const [ax, ay] = toAbsolute(jx, jy, sw1, sh1);
    mouse_event(MOUSEEVENTF_LEFTDOWN | MOUSEEVENTF_ABSOLUTE, ax, ay, 0, 0);
    await sleep(gaussRand(58, 16));
    mouse_event(MOUSEEVENTF_LEFTUP | MOUSEEVENTF_ABSOLUTE, ax, ay, 0, 0);
  }

  async rightClick(x: number, y: number): Promise<void> {
    if (!mouse_event) return;
    const jx = Math.round(jitter(x, 2));
    const jy = Math.round(jitter(y, 2));
    await this.moveTo(jx, jy);
    await sleep(gaussRand(80, 22));
    const d2 = screen.getPrimaryDisplay();
    const sw2 = Math.round(d2.bounds.width * d2.scaleFactor);
    const sh2 = Math.round(d2.bounds.height * d2.scaleFactor);
    const [ax, ay] = toAbsolute(jx, jy, sw2, sh2);
    mouse_event(MOUSEEVENTF_RIGHTDOWN | MOUSEEVENTF_ABSOLUTE, ax, ay, 0, 0);
    await sleep(gaussRand(58, 16));
    mouse_event(MOUSEEVENTF_RIGHTUP | MOUSEEVENTF_ABSOLUTE, ax, ay, 0, 0);
  }

  async doubleClick(x: number, y: number): Promise<void> {
    if (!mouse_event) return;
    const jx = Math.round(jitter(x, 2));
    const jy = Math.round(jitter(y, 2));
    await this.moveTo(jx, jy);
    await sleep(gaussRand(80, 22));
    const d3 = screen.getPrimaryDisplay();
    const sw3 = Math.round(d3.bounds.width * d3.scaleFactor);
    const sh3 = Math.round(d3.bounds.height * d3.scaleFactor);
    const [ax, ay] = toAbsolute(jx, jy, sw3, sh3);
    mouse_event(MOUSEEVENTF_LEFTDOWN | MOUSEEVENTF_ABSOLUTE, ax, ay, 0, 0);
    await sleep(gaussRand(52, 14));
    mouse_event(MOUSEEVENTF_LEFTUP | MOUSEEVENTF_ABSOLUTE, ax, ay, 0, 0);
    await sleep(gaussRand(75, 18));
    mouse_event(MOUSEEVENTF_LEFTDOWN | MOUSEEVENTF_ABSOLUTE, ax, ay, 0, 0);
    await sleep(gaussRand(52, 14));
    mouse_event(MOUSEEVENTF_LEFTUP | MOUSEEVENTF_ABSOLUTE, ax, ay, 0, 0);
  }

  // ─── HWND-direct mouse posting ───────────────────────────────────────────────
  // PostMessage WM_LBUTTONDOWN/UP delivers the click straight to the target HWND
  // without moving the system cursor or activating the window. This preserves
  // the locked-window invariant: WeChat must never be brought to foreground.
  // clientX/clientY are in CLIENT-relative pixel coords of the target HWND.

  async clickHwnd(hwnd: bigint, clientX: number, clientY: number): Promise<void> {
    if (!PostMessageW) return;
    const jx = Math.round(jitter(clientX, 2));
    const jy = Math.round(jitter(clientY, 2));
    const lParam = makeLParam(jx, jy);
    await sleep(gaussRand(80, 22));
    PostMessageW(hwnd, WM_MOUSEMOVE, BigInt(0), lParam);
    PostMessageW(hwnd, WM_LBUTTONDOWN, BigInt(MK_LBUTTON), lParam);
    await sleep(gaussRand(58, 16));
    PostMessageW(hwnd, WM_LBUTTONUP, BigInt(0), lParam);
  }

  async rightClickHwnd(hwnd: bigint, clientX: number, clientY: number): Promise<void> {
    if (!PostMessageW) return;
    const jx = Math.round(jitter(clientX, 2));
    const jy = Math.round(jitter(clientY, 2));
    const lParam = makeLParam(jx, jy);
    await sleep(gaussRand(80, 22));
    PostMessageW(hwnd, WM_MOUSEMOVE, BigInt(0), lParam);
    PostMessageW(hwnd, WM_RBUTTONDOWN, BigInt(MK_RBUTTON), lParam);
    await sleep(gaussRand(58, 16));
    PostMessageW(hwnd, WM_RBUTTONUP, BigInt(0), lParam);
  }

  async doubleClickHwnd(hwnd: bigint, clientX: number, clientY: number): Promise<void> {
    if (!PostMessageW) return;
    const jx = Math.round(jitter(clientX, 2));
    const jy = Math.round(jitter(clientY, 2));
    const lParam = makeLParam(jx, jy);
    await sleep(gaussRand(80, 22));
    PostMessageW(hwnd, WM_MOUSEMOVE, BigInt(0), lParam);
    PostMessageW(hwnd, WM_LBUTTONDOWN, BigInt(MK_LBUTTON), lParam);
    await sleep(gaussRand(52, 14));
    PostMessageW(hwnd, WM_LBUTTONUP, BigInt(0), lParam);
    await sleep(gaussRand(75, 18));
    PostMessageW(hwnd, WM_LBUTTONDOWN, BigInt(MK_LBUTTON), lParam);
    await sleep(gaussRand(52, 14));
    PostMessageW(hwnd, WM_LBUTTONUP, BigInt(0), lParam);
  }
}
