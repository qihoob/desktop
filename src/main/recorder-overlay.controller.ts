import { BrowserWindow, ipcMain, screen } from 'electron';
import { join, resolve } from 'path';
import { mkdirSync, writeFileSync } from 'fs';
import type { RecorderStatus, RecorderStep } from '@shared/anchor-studio-recorder';
import type { RegionSignal } from '@shared/anchor-studio-schema';
import type { ExecTraceEvent } from './pack-runtime/step-executor.service';

const OVERLAY_WIDTH = 340;
const OVERLAY_HEIGHT = 400;
const OVERLAY_MARGIN = 16;
const EXEC_OVERLAY_WIDTH = 340;
const EXEC_OVERLAY_HEIGHT = 400;

export class RecorderOverlayController {
  private overlayWin: BrowserWindow | null = null;
  private currentStatus: RecorderStatus | null = null;
  private hiddenByOverlay = false;
  private placedSessionId: string | null = null;
  private drawFrameFn: ((sessionId: string) => Promise<RegionSignal | null>) | null = null;
  private onCaptureScreenshotFn: ((sessionId: string, signal: RegionSignal) => void) | null = null;
  private onHideForOverlay?: () => void;
  private onRestoreAfterOverlay?: () => void;
  private injectStepFn: ((step: RecorderStep) => void) | null = null;
  private getStepCountFn: (() => number) | null = null;
  private getAllStepsFn: (() => RecorderStep[]) | null = null;
  private undoLastStepFn: (() => RecorderStep | null) | null = null;
  private deleteStepFn: ((stepId: string) => RecorderStep | null) | null = null;
  private beginIfBranchFn: ((condition: { templateFile: string; imageTemplate: string }) => void) | null = null;
  private userDataDir = '';

  // Execution trace overlay
  private execWin: BrowserWindow | null = null;
  private execSteps: Array<{ id: string; type: string; label: string }> = [];
  private execBranchName = '';
  private execSessionId = '';

  constructor(private readonly shellWin: BrowserWindow) {
    this.shellWin.once('closed', () => { this.close(); this.closeExecution(); });
  }

  get isRecording(): boolean {
    return this.currentStatus?.state === 'recording';
  }

  setDrawFrameFn(fn: (sessionId: string) => Promise<RegionSignal | null>): void {
    this.drawFrameFn = fn;
  }

  setOnCaptureScreenshot(fn: (sessionId: string, signal: RegionSignal) => void): void {
    this.onCaptureScreenshotFn = fn;
  }

  setOverlayCallbacks(hide: () => void, restore: () => void): void {
    this.onHideForOverlay = hide;
    this.onRestoreAfterOverlay = restore;
  }

  setRecorderCallbacks(
    injectStep: (step: RecorderStep) => void,
    getStepCount: () => number,
    getAllSteps: () => RecorderStep[],
    undoLastStep: () => RecorderStep | null,
    deleteStep: (stepId: string) => RecorderStep | null,
  ): void {
    this.injectStepFn = injectStep;
    this.getStepCountFn = getStepCount;
    this.getAllStepsFn = getAllSteps;
    this.undoLastStepFn = undoLastStep;
    this.deleteStepFn = deleteStep;
  }

  setBranchCallbacks(
    beginIfBranch: (condition: { templateFile: string; imageTemplate: string }) => void,
  ): void {
    this.beginIfBranchFn = beginIfBranch;
  }

  setUserDataDir(dir: string): void {
    this.userDataDir = dir;
  }

  // ─── Execution overlay ────────────────────────────────────────────────────

  openExecution(branchName: string, steps: Array<{ id: string; type: string; label: string }>, sessionId = ''): void {
    this.execBranchName = branchName;
    this.execSteps = steps;
    this.execSessionId = sessionId;
    this.closeExecution();

    const win = this.createOverlayWindow(EXEC_OVERLAY_WIDTH, EXEC_OVERLAY_HEIGHT, false);

    this.execWin = win;
    win.on('closed', () => {
      if (this.execWin === win) this.execWin = null;
    });

    void this.loadOverlayPage(win, 'execution-overlay');
    win.once('ready-to-show', () => {
      if (win.isDestroyed()) return;
      const display = screen.getPrimaryDisplay();
      const area = display.workArea;
      const x = area.x + area.width - EXEC_OVERLAY_WIDTH - OVERLAY_MARGIN;
      const y = area.y + OVERLAY_MARGIN;
      win.setBounds({ x, y, width: EXEC_OVERLAY_WIDTH, height: EXEC_OVERLAY_HEIGHT }, false);
      win.setAlwaysOnTop(true, 'screen-saver');
      win.showInactive();
    });
  }

  sendExecutionEvent(event: ExecTraceEvent): void {
    if (this.execWin && !this.execWin.isDestroyed()) {
      this.execWin.webContents.send('as:branch-trace-event', event);
    }
  }

  closeExecution(): void {
    if (this.execWin && !this.execWin.isDestroyed()) {
      this.execWin.close();
    }
    this.execWin = null;
  }

  // ─── Recorder overlay ─────────────────────────────────────────────────────

  registerIpc(): void {
    ipcMain.handle('as:exec-get-init', () => ({
      branchName: this.execBranchName,
      steps: this.execSteps,
      sessionId: this.execSessionId,
    }));

    ipcMain.handle('as:overlay-open-studio', () => {
      this.openStudio();
      return { ok: true };
    });

    ipcMain.handle('as:overlay-restore', () => {
      this.restoreAfterOverlay();
      return { ok: true };
    });

    ipcMain.handle('as:recorder-draw-frame', async () => {
      const sessionId = this.currentStatus?.sessionId;
      if (!sessionId || !this.drawFrameFn) return { ok: false };
      this.hideForOverlay();
      try {
        const result = await this.drawFrameFn(sessionId);
        if (result && !this.shellWin.isDestroyed()) {
          this.shellWin.webContents.send('as:branch-fingerprint', result);
        }
        return { ok: true };
      } finally {
        this.restoreAfterOverlay();
      }
    });

    ipcMain.handle('as:recorder-capture-screenshot', async () => {
      const sessionId = this.currentStatus?.sessionId;
      if (!sessionId || !this.drawFrameFn) return { ok: false };
      this.hideForOverlay();
      try {
        const result = await this.drawFrameFn(sessionId);
        if (result && this.onCaptureScreenshotFn) {
          this.onCaptureScreenshotFn(sessionId, result);
        }
        return { ok: true };
      } finally {
        this.restoreAfterOverlay();
      }
    });

    // ── Explicit semi-auto recording action buttons ────────────────────────

    ipcMain.handle('as:recorder-action-click', async () => {
      const sessionId = this.currentStatus?.sessionId;
      if (!sessionId || !this.drawFrameFn || !this.injectStepFn) return { ok: false };
      this.hideForOverlay();
      try {
        const signal = await this.drawFrameFn(sessionId);
        if (!signal?.imageTemplateB64) return { ok: false, reason: 'cancelled' };
        const templateFile = this.saveTemplateFile(signal.imageTemplateB64);
        const seq = (this.getStepCountFn?.() ?? 0) + 1;
        const cx = signal.windowRect ? signal.windowRect.x + signal.windowRect.w / 2 : (signal.rect.x + signal.rect.w / 2);
        const cy = signal.windowRect ? signal.windowRect.y + signal.windowRect.h / 2 : (signal.rect.y + signal.rect.h / 2);
        // ocrFallbackText: the first keyword OCR'd from the template image.
        // Stored as searchText → anchor.verifyText so that the playback
        // Level 1.5 / Level 2 OCR text-search can disambiguate and
        // click when NCC scores are too low.
        const ocrFallbackText = signal.ocrKeywords?.length
          ? signal.ocrKeywords[0]
          : undefined;
        const step: RecorderStep = {
          id: `click_${Date.now()}`,
          seq, type: 'click', ts: Date.now(),
          x: Math.round(cx), y: Math.round(cy),
          templateFile,
          imageTemplate: signal.imageTemplateB64,
          ...(ocrFallbackText ? { searchText: ocrFallbackText } : {}),
        };
        this.injectStepFn(step);
        return { ok: true };
      } finally {
        this.restoreAfterOverlay();
      }
    });

    ipcMain.handle('as:recorder-action-input', async (_evt, args: { text: string; clearFirst?: boolean }) => {
      const sessionId = this.currentStatus?.sessionId;
      if (!sessionId || !this.drawFrameFn || !this.injectStepFn) return { ok: false };
      this.hideForOverlay();
      try {
        const signal = await this.drawFrameFn(sessionId);
        if (!signal?.imageTemplateB64) return { ok: false, reason: 'cancelled' };
        const templateFile = this.saveTemplateFile(signal.imageTemplateB64);
        const seq = (this.getStepCountFn?.() ?? 0) + 1;
        const cx = signal.windowRect ? signal.windowRect.x + signal.windowRect.w / 2 : (signal.rect.x + signal.rect.w / 2);
        const cy = signal.windowRect ? signal.windowRect.y + signal.windowRect.h / 2 : (signal.rect.y + signal.rect.h / 2);
        const step: RecorderStep = {
          id: `input_${Date.now()}`,
          seq, type: 'input', ts: Date.now(),
          x: Math.round(cx), y: Math.round(cy),
          text: args.text,
          clearFirst: args.clearFirst ?? false,
          templateFile,
          imageTemplate: signal.imageTemplateB64,
        };
        this.injectStepFn(step);
        return { ok: true };
      } finally {
        this.restoreAfterOverlay();
      }
    });

    ipcMain.handle('as:recorder-action-find-text', async (_evt, args: { searchText: string }) => {
      const sessionId = this.currentStatus?.sessionId;
      if (!sessionId || !this.drawFrameFn || !this.injectStepFn) return { ok: false };
      this.hideForOverlay();
      try {
        const signal = await this.drawFrameFn(sessionId);
        if (!signal?.imageTemplateB64) return { ok: false, reason: 'cancelled' };
        const templateFile = this.saveTemplateFile(signal.imageTemplateB64);
        const seq = (this.getStepCountFn?.() ?? 0) + 1;
        const step: RecorderStep = {
          id: `findtext_${Date.now()}`,
          seq, type: 'click', ts: Date.now(),
          searchText: args.searchText,
          templateFile,
          imageTemplate: signal.imageTemplateB64,
          x: signal.windowRect?.x, y: signal.windowRect?.y,
          regionW: signal.windowRect?.w, regionH: signal.windowRect?.h,
        };
        this.injectStepFn(step);
        return { ok: true };
      } finally {
        this.restoreAfterOverlay();
      }
    });

    ipcMain.handle('as:recorder-action-scroll', async (_evt, args: { amount?: number; direction?: string }) => {
      const sessionId = this.currentStatus?.sessionId;
      if (!sessionId || !this.drawFrameFn || !this.injectStepFn) return { ok: false };
      this.hideForOverlay();
      try {
        const signal = await this.drawFrameFn(sessionId);
        if (!signal) return { ok: false, reason: 'cancelled' };
        const seq = (this.getStepCountFn?.() ?? 0) + 1;
        const step: RecorderStep = {
          id: `scroll_${Date.now()}`,
          seq, type: 'scroll', ts: Date.now(),
          direction: (args.direction as 'down' | 'up') ?? 'down',
          amount: args.amount ?? 3,
          x: signal.windowRect?.x, y: signal.windowRect?.y,
          regionW: signal.windowRect?.w, regionH: signal.windowRect?.h,
        };
        this.injectStepFn(step);
        return { ok: true };
      } finally {
        this.restoreAfterOverlay();
      }
    });

    ipcMain.handle('as:recorder-action-ocr-read', async (_evt, args: { variable: string }) => {
      const sessionId = this.currentStatus?.sessionId;
      if (!sessionId || !this.drawFrameFn || !this.injectStepFn) return { ok: false };
      this.hideForOverlay();
      try {
        const signal = await this.drawFrameFn(sessionId);
        if (!signal?.imageTemplateB64) return { ok: false, reason: 'cancelled' };
        const templateFile = this.saveTemplateFile(signal.imageTemplateB64);
        const seq = (this.getStepCountFn?.() ?? 0) + 1;
        const step: RecorderStep = {
          id: `ocr_${Date.now()}`,
          seq, type: 'captureScreenshot', ts: Date.now(),
          variable: args.variable,
          templateFile,
          imageTemplate: signal.imageTemplateB64,
          x: signal.windowRect?.x, y: signal.windowRect?.y,
          regionW: signal.windowRect?.w, regionH: signal.windowRect?.h,
        };
        this.injectStepFn(step);
        return { ok: true };
      } finally {
        this.restoreAfterOverlay();
      }
    });

    ipcMain.handle('as:recorder-action-state-image', async () => {
      const sessionId = this.currentStatus?.sessionId;
      if (!sessionId || !this.drawFrameFn || !this.injectStepFn) return { ok: false };
      this.hideForOverlay();
      try {
        const signal = await this.drawFrameFn(sessionId);
        if (!signal?.imageTemplateB64) return { ok: false, reason: 'cancelled' };
        const templateFile = this.saveTemplateFile(signal.imageTemplateB64);
        const seq = (this.getStepCountFn?.() ?? 0) + 1;
        const step: RecorderStep = {
          id: `state_${Date.now()}`,
          seq, type: 'captureScreenshot', ts: Date.now(),
          variable: `状态图_${seq}`,
          templateFile,
          imageTemplate: signal.imageTemplateB64,
          x: signal.windowRect?.x, y: signal.windowRect?.y,
          regionW: signal.windowRect?.w, regionH: signal.windowRect?.h,
        };
        this.injectStepFn(step);
        return { ok: true };
      } finally {
        this.restoreAfterOverlay();
      }
    });

    // ── Conditional branch recording ──────────────────────────────────────────

    ipcMain.handle('as:recorder-action-if-click', async () => {
      const sessionId = this.currentStatus?.sessionId;
      if (!sessionId || !this.drawFrameFn || !this.injectStepFn) return { ok: false };
      this.hideForOverlay();
      try {
        const signal = await this.drawFrameFn(sessionId);
        if (!signal?.imageTemplateB64) return { ok: false, reason: 'cancelled' };
        const templateFile = this.saveTemplateFile(signal.imageTemplateB64);
        const seq = (this.getStepCountFn?.() ?? 0) + 1;
        const cx = signal.windowRect ? signal.windowRect.x + signal.windowRect.w / 2 : (signal.rect.x + signal.rect.w / 2);
        const cy = signal.windowRect ? signal.windowRect.y + signal.windowRect.h / 2 : (signal.rect.y + signal.rect.h / 2);
        const ocrFallbackText = signal.ocrKeywords?.length
          ? signal.ocrKeywords[0]
          : undefined;
        const clickStep: RecorderStep = {
          id: `click_${Date.now()}`,
          seq: 1, type: 'click', ts: Date.now(),
          x: Math.round(cx), y: Math.round(cy),
          templateFile, imageTemplate: signal.imageTemplateB64,
          ...(ocrFallbackText ? { searchText: ocrFallbackText } : {}),
        };
        const ifStep: RecorderStep = {
          id: `if_${Date.now()}`,
          seq, type: 'if', ts: Date.now(),
          conditionTemplateFile: templateFile,
          conditionImageTemplate: signal.imageTemplateB64,
          ...(ocrFallbackText ? { searchText: ocrFallbackText } : {}),
          then: [clickStep],
          else: [],
        };
        this.injectStepFn(ifStep);
        return { ok: true };
      } finally {
        this.restoreAfterOverlay();
      }
    });

    ipcMain.handle('as:recorder-action-if-begin', async () => {
      const sessionId = this.currentStatus?.sessionId;
      if (!sessionId || !this.drawFrameFn || !this.beginIfBranchFn) return { ok: false };
      this.hideForOverlay();
      try {
        const signal = await this.drawFrameFn(sessionId);
        if (!signal?.imageTemplateB64) return { ok: false, reason: 'cancelled' };
        const templateFile = this.saveTemplateFile(signal.imageTemplateB64);
        this.beginIfBranchFn({ templateFile, imageTemplate: signal.imageTemplateB64 });
        return { ok: true };
      } finally {
        this.restoreAfterOverlay();
      }
    });

    ipcMain.handle('as:recorder-action-key', (_evt, args: { key: string }) => {
      if (!this.injectStepFn) return { ok: false };
      const seq = (this.getStepCountFn?.() ?? 0) + 1;
      const step: RecorderStep = {
        id: `key_${Date.now()}`,
        seq, type: 'key', ts: Date.now(),
        key: args.key,
      };
      this.injectStepFn(step);
      return { ok: true };
    });

    ipcMain.handle('as:recorder-action-wait', (_evt, args: { ms: number }) => {
      if (!this.injectStepFn) return { ok: false };
      const seq = (this.getStepCountFn?.() ?? 0) + 1;
      const step: RecorderStep = {
        id: `wait_${Date.now()}`,
        seq, type: 'key', ts: Date.now(),
        key: `wait:${Math.max(100, args.ms)}`,
      };
      this.injectStepFn(step);
      return { ok: true };
    });

    ipcMain.handle('as:recorder-undo-step', () => {
      const removed = this.undoLastStepFn?.() ?? null;
      return { ok: removed !== null, removed };
    });

    ipcMain.handle('as:recorder-delete-step', (_evt, stepId: string) => {
      const removed = this.deleteStepFn?.(stepId) ?? null;
      return { ok: removed !== null, removed };
    });

    ipcMain.handle('as:recorder-get-steps', () => {
      return this.getAllStepsFn?.() ?? [];
    });
  }

  private saveTemplateFile(pngBase64: string): string {
    const dir = resolve(this.userDataDir, 'assets', 'templates');
    mkdirSync(dir, { recursive: true });
    const name = `tpl_${Date.now()}.png`;
    const filePath = resolve(dir, name);
    const buf = Buffer.from(pngBase64, 'base64');
    writeFileSync(filePath, buf);
    return filePath;
  }

  updateStatus(status: RecorderStatus): void {
    const wasRecording = this.currentStatus?.state === 'recording';
    this.currentStatus = status;

    if (status.state !== 'recording') {
      // Auto-reopen studio when recording stops — unless user already clicked
      // "查看步骤" (which sets hiddenByOverlay=true and opens studio manually).
      const shouldReopen = wasRecording && !this.hiddenByOverlay;
      this.hiddenByOverlay = false;
      this.placedSessionId = null;
      this.close();
      if (shouldReopen) this.openStudio();
      return;
    }

    const win = this.ensureWindow();
    if (!win || win.isDestroyed()) return;

    if (this.placedSessionId !== status.sessionId) {
      this.positionWindow(win, status);
      this.placedSessionId = status.sessionId;
    }

    if (!this.hiddenByOverlay) {
      win.setAlwaysOnTop(true, 'screen-saver');
      if (!win.isVisible()) win.showInactive();
      else win.showInactive();
    }

    if (!win.webContents.isLoadingMainFrame()) {
      win.webContents.send('as:recorder-status', status);
    }
  }

  hideForOverlay(): void {
    this.hiddenByOverlay = true;
    // During recording the shell is already hidden, so skip the window-bind
    // callback that manipulates WeChat's owner/z-order — those changes can
    // cascade-minimize the locked WeChat window ("保持锁定窗口的一丝不动").
    if (this.currentStatus?.state !== 'recording') {
      this.onHideForOverlay?.();
    }
    if (this.overlayWin && !this.overlayWin.isDestroyed()) {
      this.overlayWin.hide();
    }
  }

  restoreAfterOverlay(): void {
    this.hiddenByOverlay = false;
    // Same guard: during recording, skip owner/z-order manipulation on WeChat.
    if (this.currentStatus?.state !== 'recording') {
      this.onRestoreAfterOverlay?.();
    }
    if (this.currentStatus?.state !== 'recording') return;
    const win = this.ensureWindow();
    if (!win || win.isDestroyed()) return;
    win.setAlwaysOnTop(true, 'screen-saver');
    if (!win.isVisible()) win.showInactive();
    else win.showInactive();
    if (!win.webContents.isLoadingMainFrame()) {
      win.webContents.send('as:recorder-status', this.currentStatus);
    }
  }

  /**
   * Hide only the overlay BrowserWindow for a brief screenshot capture.
   * Unlike hideForOverlay(), does NOT pause recording or fire onHideForOverlay.
   */
  hideWindowOnly(): void {
    this.hiddenByOverlay = true;
    if (this.overlayWin && !this.overlayWin.isDestroyed()) {
      this.overlayWin.hide();
    }
    if (this.execWin && !this.execWin.isDestroyed()) {
      this.execWin.hide();
    }
  }

  /**
   * Restore overlay windows after a hideWindowOnly() capture.
   * Unlike restoreAfterOverlay(), does NOT resume recording or fire onRestoreAfterOverlay.
   */
  restoreWindowOnly(): void {
    this.hiddenByOverlay = false;
    if (this.overlayWin && !this.overlayWin.isDestroyed() && this.currentStatus?.state === 'recording') {
      this.overlayWin.setAlwaysOnTop(true, 'screen-saver');
      this.overlayWin.showInactive();
    }
    if (this.execWin && !this.execWin.isDestroyed()) {
      this.execWin.setAlwaysOnTop(true, 'screen-saver');
      this.execWin.showInactive();
    }
  }

  /** Hide only the execution trace overlay for a brief visual-engine capture during pack execution. */
  hideExecWindowOnly(): void {
    if (this.execWin && !this.execWin.isDestroyed()) {
      this.execWin.hide();
    }
  }

  /** Restore the execution trace overlay after a hideExecWindowOnly() capture. */
  restoreExecWindowOnly(): void {
    if (this.execWin && !this.execWin.isDestroyed()) {
      this.execWin.setAlwaysOnTop(true, 'screen-saver');
      this.execWin.showInactive();
    }
  }

  close(): void {
    if (this.overlayWin && !this.overlayWin.isDestroyed()) {
      this.overlayWin.close();
    }
    this.overlayWin = null;
  }

  private openStudio(): void {
    this.hideForOverlay();
    if (this.shellWin.isMinimized()) this.shellWin.restore();
    this.shellWin.show();
    this.shellWin.focus();
    this.shellWin.webContents.send('as:open-studio');
  }

  private createOverlayWindow(width: number, height: number, focusable: boolean): BrowserWindow {
    return new BrowserWindow({
      width, height,
      frame: false, transparent: true, resizable: false,
      minimizable: false, maximizable: false,
      movable: focusable,
      show: false, skipTaskbar: true, alwaysOnTop: true, focusable,
      hasShadow: false,
      webPreferences: {
        preload: join(__dirname, '../preload/index.js'),
        contextIsolation: true, nodeIntegration: false, sandbox: false,
      },
    });
  }

  private ensureWindow(): BrowserWindow | null {
    if (this.overlayWin && !this.overlayWin.isDestroyed()) return this.overlayWin;

    const win = this.createOverlayWindow(OVERLAY_WIDTH, OVERLAY_HEIGHT, true);

    this.overlayWin = win;
    win.on('closed', () => {
      if (this.overlayWin === win) this.overlayWin = null;
    });

    void this.loadOverlayPage(win, 'recorder-overlay');
    win.once('ready-to-show', () => {
      if (this.hiddenByOverlay || this.currentStatus?.state !== 'recording' || win.isDestroyed()) return;
      this.positionWindow(win, this.currentStatus);
      win.setAlwaysOnTop(true, 'screen-saver');
      win.showInactive();
      if (!win.webContents.isLoadingMainFrame()) {
        win.webContents.send('as:recorder-status', this.currentStatus);
      }
    });

    return win;
  }

  private async loadOverlayPage(win: BrowserWindow, hash: string): Promise<void> {
    if (process.env['ELECTRON_RENDERER_URL']) {
      await win.loadURL(`${process.env['ELECTRON_RENDERER_URL']}#${hash}`);
      return;
    }
    await win.loadFile(join(__dirname, '../renderer/index.html'), { hash });
  }

  private positionWindow(win: BrowserWindow, status: RecorderStatus): void {
    const bounds = status.bounds;
    const display = bounds
      ? screen.getDisplayMatching({ x: bounds.left, y: bounds.top, width: bounds.width, height: bounds.height })
      : screen.getPrimaryDisplay();
    const area = display.workArea;
    const targetX = bounds
      ? bounds.left + bounds.width - OVERLAY_WIDTH - OVERLAY_MARGIN
      : area.x + area.width - OVERLAY_WIDTH - OVERLAY_MARGIN;
    const targetY = bounds
      ? bounds.top + OVERLAY_MARGIN
      : area.y + OVERLAY_MARGIN;

    const x = clamp(targetX, area.x + OVERLAY_MARGIN, area.x + area.width - OVERLAY_WIDTH - OVERLAY_MARGIN);
    const y = clamp(targetY, area.y + OVERLAY_MARGIN, area.y + area.height - OVERLAY_HEIGHT - OVERLAY_MARGIN);
    win.setBounds({ x, y, width: OVERLAY_WIDTH, height: OVERLAY_HEIGHT }, false);
  }
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}
