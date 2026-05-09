import { Injectable } from '@nestjs/common';
import { ipcMain, type BrowserWindow } from 'electron';
import { LockService } from '../window-bind/lock.service';
import { DoubleOcrService } from '../../toolkit/ocr/double-ocr.service';
import { CheckpointService } from '../pack-runtime/checkpoint.service';
import { AbortError, sleep } from '../utils/sleep';
import { hashScreenshot } from '../pack-runtime/loop-executor';

const SCREENS_TO_CAPTURE = 5;
// Pause between screen captures: long enough for WeChat to finish rendering.
const SCREEN_SETTLE_MS = 600;
// Marker substituted for image messages ([图片]).
const IMG_PLACEHOLDER = '[图片]';

export interface ChatHistoryProgress {
  event: 'started' | 'screen' | 'done' | 'error';
  screenIndex?: number;
  totalScreens?: number;
  contactName?: string;
  message?: string;
}

@Injectable()
export class CopyWechatChatHistoryService {
  private abort: AbortController | null = null;
  private shellWin: BrowserWindow | null = null;

  constructor(
    private readonly lock: LockService,
    private readonly ocr: DoubleOcrService,
    private readonly checkpoint: CheckpointService,
  ) {}

  setShellWin(win: BrowserWindow): void { this.shellWin = win; }

  registerIpc(): void {
    ipcMain.handle('cpack:chat-history:start', (_, sessionId: string, contactName: string) =>
      this.start(sessionId, contactName));
    ipcMain.handle('cpack:chat-history:stop', () => { this.stop(); });
  }

  stop(): void {
    this.abort?.abort();
    this.abort = null;
  }

  async start(sessionId: string, contactName: string): Promise<void> {
    this.stop();
    this.abort = new AbortController();
    const { signal } = this.abort;

    try {
      await this.run(sessionId, contactName, signal);
    } catch (err) {
      if (!(err instanceof AbortError)) {
        this.emit({ event: 'error', message: (err as Error).message });
      }
    } finally {
      this.abort = null;
    }
  }

  private emit(data: ChatHistoryProgress): void {
    this.shellWin?.webContents.send('cpack:chat-history:progress', data);
  }

  private async run(sessionId: string, contactName: string, signal: AbortSignal): Promise<void> {
    // Clear any previous history for this contact so the 5-screen capture is fresh.
    this.checkpoint.clearChatHistory(sessionId, contactName);
    this.emit({ event: 'started', contactName, totalScreens: SCREENS_TO_CAPTURE });

    const rect = this.lock.getClientRect(sessionId);
    // Scroll within the chat area (right two-thirds of the window, vertically centred).
    const chatScrollPt = { x: Math.round(rect.width * 0.65), y: Math.round(rect.height * 0.5) };

    let prevHash = '';

    for (let i = 0; i < SCREENS_TO_CAPTURE; i++) {
      if (signal.aborted) return;

      // Capture current visible chat area.
      const shot = await this.lock.captureWindow(sessionId);
      const currentHash = hashScreenshot(shot.pngBase64);

      // Stop early if scrolling has not moved the page (reached the top of history).
      if (i > 0 && currentHash === prevHash) break;
      prevHash = currentHash;

      // OCR the chat content area (exclude the left contacts sidebar).
      const chatAreaX = Math.round(rect.width * 0.28);
      const chatShot = await this.lock.captureWindow(sessionId, {
        x: chatAreaX, y: 0,
        width: rect.width - chatAreaX, height: rect.height,
      });
      const ocrResult = await this.ocr.recognize({ image_b64: chatShot.pngBase64 });
      const rawText = ocrResult.boxes.map((b) => b.text).join('\n');
      const content = normaliseContent(rawText);

      this.checkpoint.insertChatScreen(sessionId, contactName, i, content);
      this.emit({ event: 'screen', screenIndex: i, totalScreens: SCREENS_TO_CAPTURE, contactName });

      if (i < SCREENS_TO_CAPTURE - 1) {
        // Scroll up to reveal earlier messages.
        await this.lock.scroll(sessionId, chatScrollPt, 'up', 5);
        await sleep(SCREEN_SETTLE_MS);
      }
    }

    this.emit({ event: 'done', contactName, totalScreens: SCREENS_TO_CAPTURE });
  }
}

/**
 * Post-process raw OCR text from a chat screen:
 * - Collapse excessive whitespace.
 * - Mark image attachments that the OCR engine skips over.
 */
function normaliseContent(raw: string): string {
  return raw
    .replace(/\[图片\]/gu, IMG_PLACEHOLDER)
    .replace(/[ \t]{2,}/gu, ' ')
    .replace(/\n{3,}/gu, '\n\n')
    .trim();
}
