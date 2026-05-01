import { BrowserWindow, ipcMain, screen } from 'electron';
import { join } from 'path';
import type { RecorderStatus } from '@shared/anchor-studio-recorder';

const OVERLAY_WIDTH = 320;
const OVERLAY_HEIGHT = 104;
const OVERLAY_MARGIN = 16;

export class RecorderOverlayController {
  private overlayWin: BrowserWindow | null = null;
  private currentStatus: RecorderStatus | null = null;
  private hiddenByOverlay = false;
  private placedSessionId: string | null = null;

  constructor(private readonly shellWin: BrowserWindow) {
    this.shellWin.once('closed', () => this.close());
  }

  registerIpc(): void {
    ipcMain.handle('as:overlay-open-studio', () => {
      this.openStudio();
      return { ok: true };
    });
  }

  updateStatus(status: RecorderStatus): void {
    this.currentStatus = status;

    if (status.state !== 'recording') {
      this.hiddenByOverlay = false;
      this.placedSessionId = null;
      this.close();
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
    if (this.overlayWin && !this.overlayWin.isDestroyed()) {
      this.overlayWin.hide();
    }
  }

  restoreAfterOverlay(): void {
    this.hiddenByOverlay = false;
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

  private ensureWindow(): BrowserWindow | null {
    if (this.overlayWin && !this.overlayWin.isDestroyed()) return this.overlayWin;

    const win = new BrowserWindow({
      width: OVERLAY_WIDTH,
      height: OVERLAY_HEIGHT,
      frame: false,
      transparent: true,
      resizable: false,
      minimizable: false,
      maximizable: false,
      movable: true,
      show: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      focusable: true,
      hasShadow: false,
      webPreferences: {
        preload: join(__dirname, '../preload/index.js'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: false,
      },
    });

    this.overlayWin = win;
    win.on('closed', () => {
      if (this.overlayWin === win) this.overlayWin = null;
    });

    void this.loadOverlayPage(win);
    win.once('ready-to-show', () => {
      if (this.hiddenByOverlay || this.currentStatus?.state !== 'recording' || win.isDestroyed()) return;
      if (this.currentStatus) {
        this.positionWindow(win, this.currentStatus);
      }
      win.setAlwaysOnTop(true, 'screen-saver');
      win.showInactive();
      if (!win.webContents.isLoadingMainFrame() && this.currentStatus) {
        win.webContents.send('as:recorder-status', this.currentStatus);
      }
    });

    return win;
  }

  private async loadOverlayPage(win: BrowserWindow): Promise<void> {
    if (process.env['ELECTRON_RENDERER_URL']) {
      await win.loadURL(`${process.env['ELECTRON_RENDERER_URL']}#recorder-overlay`);
      return;
    }
    await win.loadFile(join(__dirname, '../renderer/index.html'), { hash: 'recorder-overlay' });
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
