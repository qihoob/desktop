import { Injectable } from '@nestjs/common';
import {
  mouse_event,
  MOUSEEVENTF_WHEEL,
  GetClientRect,
  ClientToScreen,
  ScreenToClient,
} from '../../toolkit/window-finder/win32-bindings';
import { ScreenshotService, type ScreenshotRequest, type ScreenshotResult } from '../../toolkit/screenshot/screenshot.service';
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

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

@Injectable()
export class LockService {
  constructor(
    private readonly windowBind: WindowBindService,
    private readonly screenshot: ScreenshotService,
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
    const pt = { x: Math.round(point.x), y: Math.round(point.y) };
    if (!ClientToScreen || !(ClientToScreen(session.hwnd, pt) as boolean)) {
      throw new Error(`ClientToScreen failed for session ${sessionId}`);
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

  async captureWindow(sessionId: string, region?: Partial<LockRect>): Promise<ScreenshotResult> {
    const session = this.requireSession(sessionId);
    const req: ScreenshotRequest = {
      hwnd: session.hwnd,
      x: region?.x ? Math.round(region.x) : 0,
      y: region?.y ? Math.round(region.y) : 0,
      w: region?.width ? Math.round(region.width) : 0,
      h: region?.height ? Math.round(region.height) : 0,
    };
    return this.screenshot.capture(req);
  }

  async click(sessionId: string, point: LockPoint): Promise<void> {
    const screenPoint = this.windowToScreen(sessionId, point);
    await this.mouse.click(screenPoint.x, screenPoint.y);
  }

  async rightClick(sessionId: string, point: LockPoint): Promise<void> {
    const screenPoint = this.windowToScreen(sessionId, point);
    await this.mouse.rightClick(screenPoint.x, screenPoint.y);
  }

  async scroll(sessionId: string, point: LockPoint, direction: 'up' | 'down', amount = 3): Promise<void> {
    const screenPoint = this.windowToScreen(sessionId, point);
    await this.mouse.moveTo(screenPoint.x, screenPoint.y);
    await sleep(60);
    if (!mouse_event || !MOUSEEVENTF_WHEEL) return;
    const delta = direction === 'up' ? 120 : -120;
    for (let i = 0; i < amount; i++) {
      mouse_event(MOUSEEVENTF_WHEEL, 0, 0, delta, 0);
      await sleep(60 + Math.random() * 40);
    }
  }

  async input(sessionId: string, point: LockPoint, text: string, clearFirst = false): Promise<void> {
    const session = this.requireSession(sessionId);
    await this.click(sessionId, point);
    await sleep(80);
    if (clearFirst) {
      this.keyboard.clearInput(session.hwnd);
      await sleep(40);
    }
    await this.keyboard.typeText(session.hwnd, text);
  }

  pressKey(sessionId: string, key: string): void {
    const session = this.requireSession(sessionId);
    this.keyboard.pressKey(session.hwnd, key);
  }

  private requireSession(sessionId: string): LockSessionSnapshot {
    const session = this.getSession(sessionId);
    if (!session) throw new Error(`No hwnd for session ${sessionId}`);
    return session;
  }
}
