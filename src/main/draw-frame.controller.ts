import { BrowserWindow, ipcMain, screen } from 'electron';
import { join } from 'path';
import type { LockService } from './window-bind/lock.service';
import type { WindowBindService } from './window-bind/window-bind.service';
import type { VisualEngineService } from '../toolkit/visual-engine/visual-engine.service';
import type { RegionSignal } from '@shared/anchor-studio-schema';

interface PendingDrawFrame {
  sessionId: string;
  resolve: (signal: RegionSignal | null) => void;
  win: BrowserWindow;
}

export class DrawFrameController {
  private pending: PendingDrawFrame | null = null;

  constructor(
    _shellWin: BrowserWindow,
    private readonly lock: LockService,
    private readonly visualEngine: VisualEngineService,
    private readonly windowBind: WindowBindService,
  ) {}

  /** Called by RecorderOverlayController to draw a frame during recording. */
  startDrawFrameForRecorder(sessionId: string): Promise<RegionSignal | null> {
    return this.startDrawFrame(sessionId, true);
  }

  registerIpc(): void {
    ipcMain.handle('as:draw-frame', (_evt, sessionId: string) => this.startDrawFrame(sessionId));
    // Same as as:draw-frame but skips shellWin minimize/restore — used during recording flows.
    ipcMain.handle('as:draw-frame-recorder', (_evt, sessionId: string) => this.startDrawFrameForRecorder(sessionId));
    ipcMain.handle('as:draw-frame-confirm', (_evt, rect: { x: number; y: number; w: number; h: number }) => {
      void this.handleConfirm(rect);
      return { ok: true };
    });
    ipcMain.handle('as:draw-frame-cancel', () => {
      this.handleCancel();
      return { ok: true };
    });
  }

  private startDrawFrame(sessionId: string, _recorderMode = false): Promise<RegionSignal | null> {
    if (this.pending) {
      this.pending.resolve(null);
      this.pending.win.destroy();
      this.pending = null;
    }

    return new Promise((resolve) => {
      // Do NOT call restoreAfterOverlay() here.
      // The draw-frame overlay is alwaysOnTop and appears above WeChat regardless.
      // Calling restoreAfterOverlay() when the shell is hidden (e.g. during recording)
      // makes WeChat an owned window of a hidden shell, which can cascade-minimize WeChat.

      const win = this.createOverlayWindow();
      this.pending = { sessionId, resolve, win };

      win.on('closed', () => {
        if (this.pending?.win === win) {
          this.pending.resolve(null);
          this.pending = null;
        }
      });
    });
  }

  private async handleConfirm(rect: { x: number; y: number; w: number; h: number }): Promise<void> {
    if (!this.pending) return;
    const { sessionId, resolve, win } = this.pending;
    this.pending = null;

    // Destroy the overlay before capturing so it doesn't appear in the screenshot.
    // Wait for the window 'closed' event so DWM has actually released the layer
    // (the transparent fullscreen overlay can otherwise leak white pixels into the
    // capture on high-DPI screens). Then add a compositor flush margin.
    await new Promise<void>((r) => {
      win.once('closed', () => { r(); });
      win.destroy();
    });
    await new Promise<void>((r) => setTimeout(r, 200));

    try {
      const origin = this.lock.windowToScreen(sessionId, { x: 0, y: 0 });

      const capX = Math.max(0, Math.round(rect.x) - origin.x);
      const capY = Math.max(0, Math.round(rect.y) - origin.y);
      const capW = Math.max(4, Math.round(rect.w));
      const capH = Math.max(4, Math.round(rect.h));

      // PRD §4.3 template size rule:
      //   ≥200×200 → center-crop to 200×200
      //   <200×200 → use actual size (no upscaling to avoid distortion)
      const TSIZE = 200;
      const finalX = capW >= TSIZE ? capX + Math.floor((capW - TSIZE) / 2) : capX;
      const finalY = capH >= TSIZE ? capY + Math.floor((capH - TSIZE) / 2) : capY;
      const finalW = capW >= TSIZE ? TSIZE : capW;
      const finalH = capH >= TSIZE ? TSIZE : capH;

      const shot = await this.lock.captureWindow(sessionId, { x: finalX, y: finalY, width: finalW, height: finalH });
      const [ocrResult, pyResult] = await Promise.allSettled([
        this.visualEngine.ocrOnImage(shot.pngBase64),
        this.visualEngine.extract(shot.pngBase64),
      ]);
      const ocrKeywords = ocrResult.status === 'fulfilled'
        ? [...new Set(ocrResult.value.boxes.flatMap((b) => b.text.split(/[\s，。、！？,.！？]+/)).filter((w) => w.length >= 2))].slice(0, 8)
        : undefined;
      const pHash = pyResult.status === 'fulfilled' ? pyResult.value.pHash : undefined;
      const pixelSamples = pyResult.status === 'fulfilled' ? pyResult.value.pixelSamples : undefined;

      // eslint-disable-next-line no-console
      console.log(
        `[draw-frame] captured template: rect=(${String(rect.x)},${String(rect.y)},${String(rect.w)},${String(rect.h)}) ` +
        `→ final=(${String(finalX)},${String(finalY)},${String(finalW)},${String(finalH)}) ` +
        `tplSize=${String(Math.round(shot.pngBase64.length / 1024))}KB ` +
        `ocr=${String(ocrKeywords?.length ?? 0)} pHash=${String(Boolean(pHash))}`
      );

      // windowRect keeps the FULL selected region coords (not cropped) so that
      // scroll/ocr-read steps can use the original area for execution-time capture.
      resolve({ rect, windowRect: { x: capX, y: capY, w: capW, h: capH }, ...(ocrKeywords?.length ? { ocrKeywords } : {}), imageTemplateB64: shot.pngBase64, ...(pHash ? { pHash } : {}), ...(pixelSamples?.length ? { pixelSamples } : {}) });
    } catch (err) {
      // eslint-disable-next-line no-console
      console.error('[draw-frame] capture failed:', err);
      resolve(null);
    }
  }

  private handleCancel(): void {
    if (!this.pending) return;
    const { resolve, win } = this.pending;
    this.pending = null;
    win.destroy();
    resolve(null);
  }

  private createOverlayWindow(): BrowserWindow {
    const { bounds } = screen.getPrimaryDisplay();
    const win = new BrowserWindow({
      x: bounds.x,
      y: bounds.y,
      width: bounds.width,
      height: bounds.height,
      frame: false,
      transparent: true,
      resizable: false,
      movable: false,
      minimizable: false,
      maximizable: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      focusable: true,
      hasShadow: false,
      show: false,
      webPreferences: {
        preload: join(__dirname, '../preload/index.js'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: false,
      },
    });

    win.once('ready-to-show', () => {
      win.setAlwaysOnTop(true, 'screen-saver');
      win.show();
      win.focus();
    });

    void this.loadDrawFramePage(win);
    return win;
  }

  private async loadDrawFramePage(win: BrowserWindow): Promise<void> {
    if (process.env['ELECTRON_RENDERER_URL']) {
      await win.loadURL(`${process.env['ELECTRON_RENDERER_URL']}#draw-frame`);
    } else {
      await win.loadFile(join(__dirname, '../renderer/index.html'), { hash: 'draw-frame' });
    }
  }
}
