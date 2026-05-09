import { Injectable } from '@nestjs/common';
import { sleep, randMs } from '../utils/sleep';
import {
  mouse_event,
  MOUSEEVENTF_WHEEL,
  GetClientRect,
  ClientToScreen,
  ScreenToClient,
  IsIconic,
} from '../../toolkit/window-finder/win32-bindings';
import { VisualEngineService } from '../../toolkit/visual-engine/visual-engine.service';
import { MouseService } from '../../toolkit/mouse/mouse.service';
import { KeyboardService } from '../../toolkit/keyboard/keyboard.service';
import { WindowBindService } from './window-bind.service';

export interface LockPoint {
  x: number;
  y: number;
}

export interface LockRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface LockSessionSnapshot {
  sessionId: string;
  hwnd: bigint;
  label: string;
  groupId: string;
}

// Human-simulation pause ranges [min_ms, extra_ms]: tuned to avoid bot-detection heuristics.
const PRE_CLICK_MS     = [30,  80] as const;
const SCROLL_SETTLE_MS = [50,  80] as const;
const SCROLL_TICK_MS   = [50,  80] as const;
const POST_FOCUS_MS    = [280, 330] as const;
const POST_CLEAR_MS    = [60,  100] as const;
const PRE_KEY_MS       = [30,  60] as const;
const POST_KEY_MS      = [30,  60] as const;

@Injectable()
export class LockService {
  constructor(
    private readonly windowBind: WindowBindService,
    private readonly visualEngine: VisualEngineService,
    private readonly mouse: MouseService,
    private readonly keyboard: KeyboardService,
  ) {}

  getActiveSession(): LockSessionSnapshot | null {
    const session = this.windowBind.sessions.getActive();
    if (!session?.hwnd) return null;
    return {
      sessionId: session.sessionId,
      hwnd: session.hwnd,
      label: session.label,
      groupId: session.groupId,
    };
  }

  getSession(sessionId: string): LockSessionSnapshot | null {
    const session = this.windowBind.sessions.get(sessionId);
    if (!session?.hwnd) return null;
    return {
      sessionId: session.sessionId,
      hwnd: session.hwnd,
      label: session.label,
      groupId: session.groupId,
    };
  }

  getClientRect(sessionId: string): LockRect {
    const session = this.requireSession(sessionId);
    const rect = { left: 0, top: 0, right: 0, bottom: 0 };
    if (!GetClientRect || !(GetClientRect(session.hwnd, rect) as boolean)) {
      throw new Error(`GetClientRect failed for session ${sessionId}`);
    }
    return {
      x: 0,
      y: 0,
      width: rect.right - rect.left,
      height: rect.bottom - rect.top,
    };
  }

  getWindowFrameBounds(sessionId: string): LockRect {
    const bounds = this.windowBind.getWindowFrameBounds(sessionId);
    if (!bounds) throw new Error(`GetWindowRect failed for session ${sessionId}`);
    return bounds;
  }

  windowToScreen(sessionId: string, point: LockPoint): LockPoint {
    const session = this.requireSession(sessionId);
    if (IsIconic && (IsIconic(session.hwnd) as boolean)) {
      // The locked WeChat window must never be minimized — don't restore it from
      // code. Throw so the caller sees a clear error rather than a silent
      // mouse-event misfire at (0,0).
      throw new Error('点击失败：锁定窗口意外最小化。请手动恢复微信窗口后重试。');
    }
    const pt = { x: Math.round(point.x), y: Math.round(point.y) };
    if (!ClientToScreen || !(ClientToScreen(session.hwnd, pt) as boolean)) {
      throw new Error(`ClientToScreen failed for session ${sessionId}`);
    }
    if (pt.x < -1000 || pt.y < -1000) {
      throw new Error(`点击目标偏出屏幕 (${String(pt.x)}, ${String(pt.y)})：目标窗口被最小化，请先恢复后重试`);
    }
    // Warn when the resolved screen coordinate falls in the shell control-panel
    // area (x < 400 is a heuristic; the panel occupies x = 0..380 at 1x DPI).
    // This usually means a template mis-match returned coordinates near the
    // window's left edge, or the window has not been locked into the drop zone.
    if (pt.x < 400) {
      // eslint-disable-next-line no-console
      console.warn(`[windowToScreen] WARN: screen x=${String(pt.x)} < 400 — click may land on shell control panel. ` +
        `client input was (${String(point.x)},${String(point.y)})`);
    }
    return pt;
  }

  screenToWindow(sessionId: string, point: LockPoint): LockPoint {
    const session = this.requireSession(sessionId);
    const pt = { x: Math.round(point.x), y: Math.round(point.y) };
    if (!ScreenToClient || !(ScreenToClient(session.hwnd, pt) as boolean)) {
      throw new Error(`ScreenToClient failed for session ${sessionId}`);
    }
    return pt;
  }

  /**
   * Convert frame-relative coordinates to client-relative.
   *
   * The recorder stores click positions as frame-relative offsets from the window
   * frame origin (GetWindowRect). Without this conversion, ClientToScreen treats
   * them as client-relative and produces coordinates shifted by the non-client
   * area (title bar + borders).
   *
   * Formula: client_x = frame_x - left_border_width
   *   where left_border_width = ClientToScreen(hwnd,(0,0)).x - GetWindowRect(hwnd).left
   */
  frameToClient(sessionId: string, frameRelative: LockPoint): LockPoint {
    const session = this.requireSession(sessionId);
    const frameBounds = this.getWindowFrameBounds(sessionId);
    const clientOrigin = { x: 0, y: 0 };
    if (!ClientToScreen || !(ClientToScreen(session.hwnd, clientOrigin) as boolean)) {
      // Do NOT silently return frame-relative coords as client-relative — the
      // caller (execClick, augmentClickStep) passes the result to ClientToScreen
      // again, which would add a second inset offset and land the mouse in the
      // wrong place. Throw so the failure is visible rather than silent.
      throw new Error(`frameToClient: ClientToScreen failed for session ${sessionId} — window may be minimized or destroyed`);
    }
    return {
      x: Math.round(frameRelative.x - (clientOrigin.x - frameBounds.x)),
      y: Math.round(frameRelative.y - (clientOrigin.y - frameBounds.y)),
    };
  }

  async captureWindow(sessionId: string, region?: Partial<LockRect>): Promise<{ pngBase64: string }> {
    const session = this.requireSession(sessionId);
    return this.visualEngine.screenshot({
      hwnd: session.hwnd,
      x: region?.x != null ? Math.round(region.x) : 0,
      y: region?.y != null ? Math.round(region.y) : 0,
      w: region?.width != null ? Math.round(region.width) : 0,
      h: region?.height != null ? Math.round(region.height) : 0,
    });
  }

  async click(sessionId: string, point: LockPoint): Promise<void> {
    // Real input is required because WeChat ignores PostMessage. AttachThreadInput
    // shares our thread's input queue with WeChat's so the click is delivered
    // without Windows promoting WeChat to the foreground above our shell.
    await sleep(randMs(PRE_CLICK_MS));
    const session = this.requireSession(sessionId);
    const screenPoint = this.windowToScreen(sessionId, point);
    const detach = this.keyboard.attachToHwnd(session.hwnd);
    try {
      await this.mouse.click(screenPoint.x, screenPoint.y);
    } finally {
      detach();
    }
  }

  async rightClick(sessionId: string, point: LockPoint): Promise<void> {
    await sleep(randMs(PRE_CLICK_MS));
    const session = this.requireSession(sessionId);
    const screenPoint = this.windowToScreen(sessionId, point);
    const detach = this.keyboard.attachToHwnd(session.hwnd);
    try {
      await this.mouse.rightClick(screenPoint.x, screenPoint.y);
    } finally {
      detach();
    }
  }

  async doubleClick(sessionId: string, point: LockPoint): Promise<void> {
    await sleep(randMs(PRE_CLICK_MS));
    const session = this.requireSession(sessionId);
    const screenPoint = this.windowToScreen(sessionId, point);
    const detach = this.keyboard.attachToHwnd(session.hwnd);
    try {
      await this.mouse.doubleClick(screenPoint.x, screenPoint.y);
    } finally {
      detach();
    }
  }

  async scroll(sessionId: string, point: LockPoint, direction: 'up' | 'down', amount = 3): Promise<void> {
    const screenPoint = this.windowToScreen(sessionId, point);
    await this.mouse.moveTo(screenPoint.x, screenPoint.y);
    await sleep(randMs(SCROLL_SETTLE_MS));
    if (!mouse_event) return;
    const delta = direction === 'up' ? 120 : -120;
    for (let i = 0; i < amount; i++) {
      mouse_event(MOUSEEVENTF_WHEEL, 0, 0, delta, 0);
      await sleep(randMs(SCROLL_TICK_MS));
    }
  }

  async input(sessionId: string, point: LockPoint, text: string, clearFirst = false): Promise<void> {
    const session = this.requireSession(sessionId);
    // Attach BEFORE click so WeChat's intra-process SetFocus on its input
    // control becomes visible to our thread's input queue. Hardware Ctrl+V
    // then routes via the shared queue to the focused control.
    const detach = this.keyboard.attachToHwnd(session.hwnd);
    try {
      await this.click(sessionId, point);
      await sleep(randMs(POST_FOCUS_MS));
      if (clearFirst) {
        this.keyboard.clearInput(session.hwnd);
        await sleep(randMs(POST_CLEAR_MS));
      }
      await this.keyboard.pasteText(session.hwnd, text);
    } finally {
      detach();
    }
  }

  async pressKey(sessionId: string, key: string): Promise<void> {
    await sleep(randMs(PRE_KEY_MS));
    const session = this.requireSession(sessionId);
    this.keyboard.pressKey(session.hwnd, key);
    await sleep(randMs(POST_KEY_MS));
  }

  private requireSession(sessionId: string): LockSessionSnapshot {
    const session = this.getSession(sessionId);
    if (!session) throw new Error(`No hwnd for session ${sessionId}`);
    return session;
  }
}
