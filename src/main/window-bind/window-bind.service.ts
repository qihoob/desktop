// @PROTECTED — DO NOT MODIFY without the user's explicit permission.
// Core window-locking subsystem: lock, unlock, park, show, resize,
// position compensation, owner binding, health checks.
import { Injectable, OnModuleDestroy } from '@nestjs/common';
import type { BrowserWindow } from 'electron';
import { randomUUID } from 'crypto';
import { WindowFinderService } from '../../toolkit/window-finder/window-finder.service';
import { WindowSyncService } from '../../toolkit/window-sync/window-sync.service';
import { SessionRegistry, DesktopSession, type WindowPlacementSnapshot } from './multi-session';
import { DROP_ZONE_X_OFFSET, DROP_ZONE_Y_OFFSET, STATUS_BAR_HEIGHT } from './size-lock';
import { getDpiScale } from './dpi';
import { detectGroupFromHwnd, groupIcon } from './platform-detector';
import { DragLockDetector } from './drag-lock';
import {
  ShowWindow,
  IsWindow,
  IsWindowVisible,
  IsIconic,
  GetWindowRect,
  GetClientRect,
  ClientToScreen,
  SetWindowPos,
  GetWindowPlacement,
  SetWindowPlacement,
  DwmGetWindowAttribute,
  DWMWA_EXTENDED_FRAME_BOUNDS,
  SW_HIDE,
  SW_SHOWNOACTIVATE,
  SW_RESTORE,
  SWP_NOACTIVATE,
  SWP_NOZORDER,
  SWP_NOSENDCHANGING,
  SWP_SHOWWINDOW,
  SWP_NOMOVE,
  SWP_NOSIZE,
  SetWindowLongPtrW,
  GWLP_HWNDPARENT,
} from '../../toolkit/window-finder/win32-bindings';


type Bounds = { x: number; y: number; width: number; height: number };
type Insets = { left: number; top: number; right: number; bottom: number };

type Rect = { left: number; top: number; right: number; bottom: number };

const RECOVERY_BOUNDS: Bounds = { x: 100, y: 100, width: 1000, height: 760 };
const MIN_VALID_WINDOW_SIZE = 64;
const MAX_REASONABLE_INSET = 256;

function toPhysicalBounds(bounds: Bounds, scale: number): Bounds {
  return {
    x: Math.round(bounds.x * scale),
    y: Math.round(bounds.y * scale),
    width: Math.round(bounds.width * scale),
    height: Math.round(bounds.height * scale),
  };
}

function rectToBounds(rect: Rect): Bounds {
  return {
    x: rect.left,
    y: rect.top,
    width: rect.right - rect.left,
    height: rect.bottom - rect.top,
  };
}

function boundsArea(bounds: Bounds): number {
  return Math.max(0, bounds.width) * Math.max(0, bounds.height);
}

function makePlacementBuffer(): { length: number; flags: number; showCmd: number; ptMinPosition: { x: number; y: number }; ptMaxPosition: { x: number; y: number }; rcNormalPosition: { left: number; top: number; right: number; bottom: number } } {
  return {
    length: 44,
    flags: 0,
    showCmd: 0,
    ptMinPosition: { x: 0, y: 0 },
    ptMaxPosition: { x: 0, y: 0 },
    rcNormalPosition: { left: 0, top: 0, right: 0, bottom: 0 },
  };
}

export type { DesktopSession };

@Injectable()
export class WindowBindService implements OnModuleDestroy {
  private shellWin: BrowserWindow | null = null;
  readonly sessions = new SessionRegistry();
  private healthTimer: ReturnType<typeof setInterval> | null = null;
  private sessionLostCallbacks: Array<(sessionId: string) => void> = [];
  private readonly reportedLost = new Set<string>();
  private dragDetector: DragLockDetector | null = null;
  overlayActive = false;

  constructor(
    private readonly finder: WindowFinderService,
    private readonly windowSync: WindowSyncService,
  ) {}

  setControlWindow(win: BrowserWindow): void {
    this.shellWin = win;
    win.once('closed', () => { this.shellWin = null; });
    this.startHealthCheck();
  }

  // ── Session lifecycle ──────────────────────────────────────────────────────

  lockWindow(hwnd: bigint, label?: string, groupId?: string): string {
    const sessionId = randomUUID();
    const resolvedGroup = groupId ?? detectGroupFromHwnd(hwnd);
    const resolvedLabel = label ?? `${groupIcon(resolvedGroup)} ${resolvedGroup}`;

    // eslint-disable-next-line no-console
    console.log(`[lockWindow] ▶ hwnd=0x${hwnd.toString(16)} group=${resolvedGroup} label=${resolvedLabel}`);

    const originalPlacement = this.captureWindowPlacement(hwnd);
    let originalBounds: Bounds | null = null;
    let shouldRecoverZeroSize = false;
    if (GetWindowRect) {
      const rect = { left: 0, top: 0, right: 0, bottom: 0 };
      if (GetWindowRect(hwnd, rect) as boolean) {
        const bounds = { x: rect.left, y: rect.top, width: rect.right - rect.left, height: rect.bottom - rect.top };
        if (bounds.width > 0 && bounds.height > 0) {
          originalBounds = bounds;
          // eslint-disable-next-line no-console
          console.log(`[lockWindow] saved originalBounds x=${String(originalBounds.x)} y=${String(originalBounds.y)} w=${String(originalBounds.width)} h=${String(originalBounds.height)}`);
        } else {
          // eslint-disable-next-line no-console
          console.warn(`[lockWindow] ignore zero-size originalBounds hwnd=0x${hwnd.toString(16)} rect=${String(rect.left)},${String(rect.top)}-${String(rect.right)},${String(rect.bottom)}`);
          shouldRecoverZeroSize = true;
        }
      }
    }
    const originalFrameInsets = originalBounds ? this.getWindowFrameInsets(hwnd) : null;
    if (shouldRecoverZeroSize) {
      originalBounds = this.recoverZeroSizeWindow(hwnd) ?? this.captureWindowBounds(hwnd);
    }

    const active = this.sessions.getActive();
    if (active) {
      // eslint-disable-next-line no-console
      console.log(`[lockWindow] parking previous active session=${active.sessionId.slice(0, 8)}`);
      this.doHide(active);
    }

    const session: DesktopSession = {
      sessionId, hwnd, label: resolvedLabel, groupId: resolvedGroup,
      state: 'active', packStatus: 'idle',
      hasAiSuggestion: false, currentPackage: null,
      originalBounds, originalFrameInsets, originalPlacement, parkedBounds: null, lockedBounds: null,
      lockedAt: Date.now(), lastActiveAt: Date.now(), pendingTasks: 0,
    };
    this.sessions.add(session);
    // eslint-disable-next-line no-console
    console.log(`[lockWindow] ✓ session created id=${sessionId.slice(0, 8)}, calling doShow`);
    this.doShow(session);

    return sessionId;
  }

  setActiveSession(sessionId: string): void {
    const target = this.sessions.get(sessionId);
    if (!target?.hwnd) {
      // eslint-disable-next-line no-console
      console.warn(`[setActiveSession] ✗ session=${sessionId.slice(0, 8)} not found or hwnd=null`);
      return;
    }

    const active = this.sessions.getActive();
    // Already active: just refresh the timestamp. Re-entering doShow would
    // call windowSync.lock() a second time which can race with the existing
    // sync worker and visibly break the lock.
    if (active?.sessionId === sessionId) {
      this.sessions.update(sessionId, { lastActiveAt: Date.now() });
      return;
    }
    if (active && active.sessionId !== sessionId) {
      // eslint-disable-next-line no-console
      console.log(`[setActiveSession] hiding prev=${active.sessionId.slice(0, 8)}`);
      this.doHide(active);
    }

    this.sessions.update(sessionId, { state: 'active', lastActiveAt: Date.now() });
    // eslint-disable-next-line no-console
    console.log(`[setActiveSession] ▶ showing session=${sessionId.slice(0, 8)} hwnd=0x${target.hwnd.toString(16)}`);
    const refreshed = this.sessions.get(sessionId);
    if (refreshed) this.doShow(refreshed);
  }

  async destroySession(sessionId: string): Promise<void> {
    const s = this.sessions.get(sessionId);
    // eslint-disable-next-line no-console
    console.log(`[destroySession] id=${sessionId.slice(0, 8)} hwnd=0x${(s?.hwnd ?? 0n).toString(16)}`);
    if (s?.hwnd) {
      await this.windowSync.waitForStop();
      this.windowSync.unlock(s.hwnd);
      this.restoreLockedWindow(s);
    }
    this.reportedLost.delete(sessionId);
    this.sessions.remove(sessionId);
    const remaining = this.sessions.getAll().filter((r) => r.state === 'parked');
    if (remaining.length > 0) {
      this.setActiveSession(remaining[remaining.length - 1].sessionId);
    }
  }

  // ── Drag-lock ──────────────────────────────────────────────────────────────

  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  startDragLock(_shellHwnd: Buffer, _onNewSession: (sessionId: string) => void): void {
    this.dragDetector?.stop();
    this.dragDetector = null;
  }

  // ── Modal / minimize visibility control ────────────────────────────────────

  /**
   * Bring shell (+Settings/Studio) above the locked WeChat window.
   *
   * WeChat is an owned window (GWLP_HWNDPARENT → shell), so Windows forces it
   * above the shell. We clear the owner so WeChat doesn't auto-rise with the
   * shell, then move the shell to top. The shell already has focus when this is
   * called from the focus handler.
   */
  hideActiveForOverlay(): void {
    this.overlayActive = true;
    const active = this.sessions.getActive();
    if (!active?.hwnd || !this.shellWin || this.shellWin.isDestroyed() || !SetWindowLongPtrW) return;
    // Clear owner so WeChat doesn't rise when shell comes to front.
    SetWindowLongPtrW(active.hwnd, GWLP_HWNDPARENT, 0);
    // Bring shell to top via Electron (avoids koffi bigint→void* conversion).
    this.shellWin.moveTop();
  }

  /**
   * Let WeChat rise back above the shell. Re-establish the owner relationship
   * and bring WeChat to the top of the z-order — as an owned window, it then
   * stays above the shell naturally.
   */
  restoreAfterOverlay(): void {
    this.overlayActive = false;
    const active = this.sessions.getActive();
    if (!active?.hwnd || !this.shellWin || this.shellWin.isDestroyed()) return;
    if (!SetWindowLongPtrW) return;
    // Re-establish owner so WeChat stays above the shell.
    const buf = this.shellWin.getNativeWindowHandle();
    const shellHwnd = buf.readBigUInt64LE(0);
    SetWindowLongPtrW(active.hwnd, GWLP_HWNDPARENT, shellHwnd);
    // Only raise WeChat in z-order when the shell is actually visible.
    // If shell is hidden (e.g. during recording), calling SetWindowPos(HWND_TOP)
    // makes WeChat an owned window of a hidden owner, which can cause Windows to
    // cascade-minimize WeChat — violating "保持锁定窗口的一丝不动".
    if (SetWindowPos && this.shellWin.isVisible()) {
      SetWindowPos(active.hwnd, 0, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE);
    }
  }

  /**
   * Hide every locked target window — used when the shell minimizes so the
   * locked window(s) disappear together with their host. Without this, WeChat
   * stays visible after shell minimize whenever its owner relationship has
   * been cleared by a focus/overlay swap.
   */
  hideLockedForShellMinimize(): void {
    if (!ShowWindow) return;
    for (const s of this.sessions.getAll()) {
      if (s.hwnd) ShowWindow(s.hwnd, SW_HIDE);
    }
  }

  /**
   * Re-show every locked target window after the shell is restored so they
   * appear together with their host.
   */
  showLockedForShellRestore(): void {
    if (!ShowWindow) return;
    for (const s of this.sessions.getAll()) {
      if (s.hwnd) ShowWindow(s.hwnd, SW_SHOWNOACTIVATE);
    }
  }

  // ── Auto-discovery ─────────────────────────────────────────────────────────

  findAndBindWechat(): string | null {
    const win = this.finder.findWechat();
    if (!win) return null;
    return this.lockWindow(win.hwnd, `💬 微信`, 'wechat');
  }

  listWindows(): Array<{ hwnd: string; title: string; className: string; pid: number }> {
    return this.finder.findAll().map((w) => ({
      hwnd: w.hwnd.toString(16).padStart(16, '0'),
      title: w.title,
      className: w.className,
      pid: w.pid,
    }));
  }

  // ── Health check ───────────────────────────────────────────────────────────

  private startHealthCheck(): void {
    this.healthTimer = setInterval(() => {
      for (const s of this.sessions.getAll()) {
        if (!s.hwnd || s.state === 'lost' || s.state === 'unlocking') continue;
        const alive = IsWindow ? (IsWindow(s.hwnd) as boolean) : true;
        if (!alive) this.fireSessionLost(s.sessionId);
      }
    }, 1000);
  }

  onSessionLost(cb: (sessionId: string) => void): void {
    this.sessionLostCallbacks.push(cb);
  }

  private fireSessionLost(sessionId: string): void {
    if (this.reportedLost.has(sessionId)) return;
    this.reportedLost.add(sessionId);
    this.sessions.update(sessionId, { state: 'lost', hwnd: null });
    this.sessionLostCallbacks.forEach((cb) => { cb(sessionId); });
  }

  // ── Helpers ────────────────────────────────────────────────────────────────

  private doShow(s: DesktopSession): void {
    if (!s.hwnd) return;
    // Only call ShowWindow when the window is actually minimized or hidden.
    // Calling SW_SHOWNOACTIVATE on an already-visible locked window causes a
    // visual flash / unexpected foreground raise — "保持锁定窗口的一丝不动".
    const iconic = IsIconic ? (IsIconic(s.hwnd) as boolean) : false;
    const visible = IsWindowVisible ? (IsWindowVisible(s.hwnd) as boolean) : true;
    let showOk: boolean | null = null;
    if (iconic || !visible) {
      if (ShowWindow) ShowWindow(s.hwnd, SW_RESTORE);
      showOk = ShowWindow ? (ShowWindow(s.hwnd, SW_SHOWNOACTIVATE) as boolean) : null;
    }
    // eslint-disable-next-line no-console
    console.log(`[doShow] hwnd=0x${s.hwnd.toString(16)} iconic=${String(iconic)} visible=${String(visible)} ShowWindow=${showOk === null ? 'skip/null' : String(showOk)}`);
    if (!this.shellWin || this.shellWin.isDestroyed()) {
      // eslint-disable-next-line no-console
      console.warn('[doShow] ✗ shellWin destroyed, skip windowSync.lock');
      return;
    }
    // HWND is a 64-bit pointer on x64 Windows; readInt32LE truncates the
    // upper 32 bits, which silently produced a stale handle that GetClientRect
    // resolved to 0×0 even for a fully-rendered shell window.
    const buf = this.shellWin.getNativeWindowHandle();
    const mainHwnd = buf.readBigUInt64LE(0);
    const scale = getDpiScale();
    const shellBounds = this.getEffectiveShellBounds(mainHwnd, scale);
    const xOffset       = Math.round(DROP_ZONE_X_OFFSET * scale);
    const yOffset       = Math.round(DROP_ZONE_Y_OFFSET * scale);
    const bottomReserve = Math.round(STATUS_BAR_HEIGHT  * scale);
    const frameInsets = this.getLockFrameInsets(s.hwnd);
    if (!this.hasUsableLockArea(shellBounds, xOffset, yOffset, bottomReserve)) {
      // eslint-disable-next-line no-console
      console.warn(`[doShow] ✗ invalid shell bounds ${String(shellBounds.x)},${String(shellBounds.y)} ${String(shellBounds.width)}x${String(shellBounds.height)}; skip windowSync.lock`);
      return;
    }
    // Sync resize before handing off to the async worker — otherwise
    // GetClientRect stays 0×0 for ~150ms until spawn → owner-ack → first
    // move-tick completes, breaking recorder.start and other immediate reads.
    const lockedBounds = this.resizeChild(shellBounds, s.hwnd, xOffset, yOffset, bottomReserve, frameInsets);
    if (lockedBounds) this.sessions.update(s.sessionId, { lockedBounds });
    const { sessionId } = s;
    this.windowSync.lock(
      s.hwnd,
      mainHwnd,
      shellBounds.x,
      shellBounds.y,
      shellBounds.width,
      shellBounds.height,
      xOffset,
      yOffset,
      bottomReserve,
      frameInsets.left,
      frameInsets.top,
      frameInsets.right,
      frameInsets.bottom,
      true, // always bind owner — prevents Chromium popup windows from minimizing on deactivation
      () => { this.fireSessionLost(sessionId); },
      () => { this.rollbackFailedLock(sessionId); },
    );
  }

  private resizeChild(shellBounds: Bounds, childHwnd: bigint, xOffset: number, yOffset: number, bottomReserve: number, frameInsets: Insets): Bounds | null {
    if (!SetWindowPos) return null;
    const clientX = shellBounds.x + xOffset;
    const clientY = shellBounds.y + yOffset;
    const clientW = shellBounds.width - xOffset;
    const clientH = shellBounds.height - yOffset - bottomReserve;
    const nx = clientX - frameInsets.left;
    const ny = clientY - frameInsets.top;
    const w = clientW + frameInsets.left + frameInsets.right;
    const h = clientH + frameInsets.top + frameInsets.bottom;
    // eslint-disable-next-line no-console
    console.log(`[resizeChild] client=${String(clientX)},${String(clientY)} ${String(clientW)}x${String(clientH)} insets=${String(frameInsets.left)},${String(frameInsets.top)},${String(frameInsets.right)},${String(frameInsets.bottom)} → child @ (${String(nx)},${String(ny)}) ${String(w)}x${String(h)}`);
    if (clientW <= 0 || clientH <= 0 || w <= 0 || h <= 0) return null;
    SetWindowPos(childHwnd, null, nx, ny, w, h, SWP_NOACTIVATE | SWP_NOZORDER | SWP_NOSENDCHANGING);

    const actualRect = { left: 0, top: 0, right: 0, bottom: 0 };
    if (!GetWindowRect || !(GetWindowRect(childHwnd, actualRect) as boolean)) {
      return { x: nx, y: ny, width: w, height: h };
    }

    const actualW = actualRect.right - actualRect.left;
    const actualH = actualRect.bottom - actualRect.top;
    if (actualW === w && actualH === h && actualRect.left === nx && actualRect.top === ny) {
      return { x: nx, y: ny, width: w, height: h };
    }

    // Window enforced different geometry — compensate position so the
    // client area fills the lock region.
    const dx = actualRect.left - nx;
    const dy = actualRect.top - ny;
    let cx = nx - dx;
    let cy = ny - dy;
    if (actualW > w) cx -= (actualW - w);
    if (actualH > h) cy -= (actualH - h);

    // Chromium sometimes rejects the first SetWindowPos during its async
    // layout pass — retry once with the desired size.
    if (actualW < w || actualH < h) {
      SetWindowPos(childHwnd, null, cx, cy, w, h, SWP_NOACTIVATE | SWP_NOZORDER | SWP_NOSENDCHANGING);
      if (GetWindowRect(childHwnd, actualRect) as boolean) {
        return {
          x: actualRect.left, y: actualRect.top,
          width: actualRect.right - actualRect.left, height: actualRect.bottom - actualRect.top,
        };
      }
    }
    if (cx !== nx || cy !== ny) {
      SetWindowPos(childHwnd, null, cx, cy, actualW, actualH, SWP_NOACTIVATE | SWP_NOZORDER | SWP_NOSENDCHANGING);
    }
    return { x: cx, y: cy, width: actualW, height: actualH };
  }

  private hasUsableLockArea(shellBounds: Bounds, xOffset: number, yOffset: number, bottomReserve: number): boolean {
    return shellBounds.width - xOffset > 0 && shellBounds.height - yOffset - bottomReserve > 0;
  }

  private captureWindowBounds(hwnd: bigint): Bounds | null {
    if (!GetWindowRect) return null;
    const rect = { left: 0, top: 0, right: 0, bottom: 0 };
    if (!(GetWindowRect(hwnd, rect) as boolean)) return null;
    const bounds = rectToBounds(rect);
    return bounds.width > 0 && bounds.height > 0 ? bounds : null;
  }

  private getLockFrameInsets(hwnd: bigint): Insets {
    return this.getWindowVisualInsets(hwnd) ?? this.getWindowFrameInsets(hwnd);
  }

  private getWindowVisualInsets(hwnd: bigint): Insets | null {
    if (!GetWindowRect || !DwmGetWindowAttribute) return null;
    const outerRect = { left: 0, top: 0, right: 0, bottom: 0 };
    if (!(GetWindowRect(hwnd, outerRect) as boolean)) return null;
    const visualRect = { left: 0, top: 0, right: 0, bottom: 0 };
    const hr = DwmGetWindowAttribute(hwnd, DWMWA_EXTENDED_FRAME_BOUNDS, visualRect, 16) as number;
    if (hr !== 0) return null;
    const outer = rectToBounds(outerRect);
    const visual = rectToBounds(visualRect);
    if (!this.isReasonableBounds(outer, 1) || !this.isReasonableBounds(visual, 1)) return null;
    return this.sanitizeInsets({
      left: Math.max(0, visualRect.left - outerRect.left),
      top: Math.max(0, visualRect.top - outerRect.top),
      right: Math.max(0, outerRect.right - visualRect.right),
      bottom: Math.max(0, outerRect.bottom - visualRect.bottom),
    }, outer);
  }

  private getWindowFrameInsets(hwnd: bigint): Insets {
    const outer = this.captureWindowBounds(hwnd);
    if (!outer || !GetClientRect || !ClientToScreen) {
      return { left: 0, top: 0, right: 0, bottom: 0 };
    }
    const client = { left: 0, top: 0, right: 0, bottom: 0 };
    const origin = { x: 0, y: 0 };
    const clientOk = GetClientRect(hwnd, client) as boolean;
    const originOk = ClientToScreen(hwnd, origin) as boolean;
    if (!clientOk || !originOk) {
      return { left: 0, top: 0, right: 0, bottom: 0 };
    }
    const clientWidth = client.right - client.left;
    const clientHeight = client.bottom - client.top;
    if (clientWidth <= 0 || clientHeight <= 0 || clientWidth > outer.width || clientHeight > outer.height) {
      return { left: 0, top: 0, right: 0, bottom: 0 };
    }
    return this.sanitizeInsets({
      left: Math.max(0, origin.x - outer.x),
      top: Math.max(0, origin.y - outer.y),
      right: Math.max(0, outer.x + outer.width - (origin.x + clientWidth)),
      bottom: Math.max(0, outer.y + outer.height - (origin.y + clientHeight)),
    }, outer) ?? { left: 0, top: 0, right: 0, bottom: 0 };
  }

  private captureWindowPlacement(hwnd: bigint): WindowPlacementSnapshot | null {
    if (!GetWindowPlacement) return null;
    const placement = makePlacementBuffer();
    if (!(GetWindowPlacement(hwnd, placement) as boolean)) return null;
    return {
      flags: placement.flags,
      showCmd: placement.showCmd,
      minPosition: { x: placement.ptMinPosition.x, y: placement.ptMinPosition.y },
      maxPosition: { x: placement.ptMaxPosition.x, y: placement.ptMaxPosition.y },
      normalPosition: {
        left: placement.rcNormalPosition.left,
        top: placement.rcNormalPosition.top,
        right: placement.rcNormalPosition.right,
        bottom: placement.rcNormalPosition.bottom,
      },
    };
  }

  private recoverZeroSizeWindow(hwnd: bigint): Bounds | null {
    if (!SetWindowPos) return null;
    const { x, y, width, height } = RECOVERY_BOUNDS;
    SetWindowPos(hwnd, null, x, y, width, height, SWP_NOACTIVATE | SWP_NOZORDER | SWP_SHOWWINDOW);
    if (ShowWindow) ShowWindow(hwnd, SW_SHOWNOACTIVATE);
    return RECOVERY_BOUNDS;
  }

  private getEffectiveShellBounds(hwnd: bigint, scale: number): Bounds {
    const shellWinBounds = this.shellWin?.getBounds() ?? { x: 0, y: 0, width: 0, height: 0 };
    const fallback = toPhysicalBounds(shellWinBounds, scale);
    const clientBounds = this.getShellClientBounds(hwnd);
    if (!this.isReasonableBounds(clientBounds, 1)) return fallback;
    const fallbackArea = boundsArea(fallback);
    const clientArea = boundsArea(clientBounds);
    if (clientArea === 0) return fallback;
    if (fallbackArea > 0 && clientArea < fallbackArea * 0.5) {
      // eslint-disable-next-line no-console
      console.warn(`[getEffectiveShellBounds] suspicious client bounds ${String(clientBounds.width)}x${String(clientBounds.height)}, fallback=${String(fallback.width)}x${String(fallback.height)}`);
      return fallback;
    }
    return clientBounds;
  }

  private getShellClientBounds(hwnd: bigint): Bounds | null {
    if (!GetClientRect || !ClientToScreen) return null;
    const client = { left: 0, top: 0, right: 0, bottom: 0 };
    const origin = { x: 0, y: 0 };
    const clientOk = GetClientRect(hwnd, client) as boolean;
    const originOk = ClientToScreen(hwnd, origin) as boolean;
    if (!clientOk || !originOk) {
      // eslint-disable-next-line no-console
      console.warn(`[getShellClientBounds] hwnd=0x${hwnd.toString(16)} clientOk=${String(clientOk)} originOk=${String(originOk)}`);
      return null;
    }
    return rectToBounds({
      left: origin.x,
      top: origin.y,
      right: origin.x + client.right - client.left,
      bottom: origin.y + client.bottom - client.top,
    });
  }

  private rollbackFailedLock(sessionId: string): void {
    const session = this.sessions.get(sessionId);
    if (!session?.hwnd) return;
    // eslint-disable-next-line no-console
    console.warn(`[rollbackFailedLock] session=${sessionId.slice(0, 8)} hwnd=0x${session.hwnd.toString(16)}`);
    this.windowSync.unlock(session.hwnd);
    this.restoreLockedWindow(session);
    this.reportedLost.delete(sessionId);
    this.sessions.remove(sessionId);
  }

  private restoreLockedWindow(session: DesktopSession): void {
    if (!session.hwnd) return;
    let restored = false;
    if (session.originalPlacement && SetWindowPlacement && this.isValidPlacement(session.originalPlacement)) {
      const placement = makePlacementBuffer();
      placement.flags = session.originalPlacement.flags;
      placement.showCmd = session.originalPlacement.showCmd;
      placement.ptMinPosition = { ...session.originalPlacement.minPosition };
      placement.ptMaxPosition = { ...session.originalPlacement.maxPosition };
      placement.rcNormalPosition = { ...session.originalPlacement.normalPosition };
      SetWindowPlacement(session.hwnd, placement);
      restored = true;
    }
    if (!restored && session.originalBounds && SetWindowPos && this.isReasonableBounds(session.originalBounds, MIN_VALID_WINDOW_SIZE)) {
      const { x, y, width, height } = session.originalBounds;
      // eslint-disable-next-line no-console
      console.log(`[restoreLockedWindow] restoring original bounds x=${String(x)} y=${String(y)} w=${String(width)} h=${String(height)}`);
      SetWindowPos(session.hwnd, null, x, y, width, height, SWP_NOACTIVATE | SWP_NOZORDER);
      restored = true;
    }
    if (ShowWindow && !restored && !this.hasUsableCapturedBounds(session.hwnd)) ShowWindow(session.hwnd, SW_SHOWNOACTIVATE);
  }

  private doHide(s: DesktopSession): void {
    this.parkWindow(s, true);
  }

  private parkWindow(s: DesktopSession, markParked: boolean): void {
    if (s.state === 'parked') return;
    const hideOk = s.hwnd && ShowWindow ? (ShowWindow(s.hwnd, SW_HIDE) as boolean) : null;
    // eslint-disable-next-line no-console
    console.log(`[parkWindow] hwnd=0x${(s.hwnd ?? 0n).toString(16)} ShowWindow=${hideOk === null ? 'null' : String(hideOk)} → hidden`);
    if (markParked) this.sessions.update(s.sessionId, { state: 'parked' });
  }

  getDropZoneBounds(): { x: number; y: number; width: number; height: number } | null {
    if (!this.shellWin || this.shellWin.isDestroyed()) return null;
    const scale = getDpiScale();
    const buf = this.shellWin.getNativeWindowHandle();
    const mainHwnd = buf.readBigUInt64LE(0);
    const bounds = this.getEffectiveShellBounds(mainHwnd, scale);
    const xOffset = Math.round(DROP_ZONE_X_OFFSET * scale);
    const yOffset = Math.round(DROP_ZONE_Y_OFFSET * scale);
    const bottomReserve = Math.round(STATUS_BAR_HEIGHT * scale);
    return {
      x: bounds.x + xOffset,
      y: bounds.y + yOffset,
      width: bounds.width - xOffset,
      height: bounds.height - yOffset - bottomReserve,
    };
  }

  getWindowFrameBounds(sessionId: string): Bounds | null {
    const session = this.sessions.get(sessionId);
    if (!session?.hwnd) return null;
    return this.captureWindowBounds(session.hwnd);
  }

  onModuleDestroy(): void {
    if (this.healthTimer) clearInterval(this.healthTimer);
    this.dragDetector?.stop();
    for (const session of this.sessions.getAll()) {
      if (!session.hwnd) continue;
      this.windowSync.unlock(session.hwnd);
      this.restoreLockedWindow(session);
    }
  }

  private sanitizeInsets(insets: Insets, outer: Bounds): Insets | null {
    const horizontal = insets.left + insets.right;
    const vertical = insets.top + insets.bottom;
    if ([insets.left, insets.top, insets.right, insets.bottom].some((value) => value < 0 || value > MAX_REASONABLE_INSET)) {
      return null;
    }
    if (horizontal >= outer.width || vertical >= outer.height) return null;
    return insets;
  }

  private isReasonableBounds(bounds: Bounds | null | undefined, minSize = MIN_VALID_WINDOW_SIZE): bounds is Bounds {
    if (!bounds) return false;
    return bounds.width >= minSize && bounds.height >= minSize;
  }

  private isValidPlacement(placement: WindowPlacementSnapshot): boolean {
    const bounds = rectToBounds(placement.normalPosition);
    return this.isReasonableBounds(bounds, MIN_VALID_WINDOW_SIZE);
  }

  private hasUsableCapturedBounds(hwnd: bigint): boolean {
    return this.isReasonableBounds(this.captureWindowBounds(hwnd), MIN_VALID_WINDOW_SIZE);
  }
}
