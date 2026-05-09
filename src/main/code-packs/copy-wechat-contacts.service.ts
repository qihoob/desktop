import { Injectable } from '@nestjs/common';
import { ipcMain, type BrowserWindow } from 'electron';
import { LockService } from '../window-bind/lock.service';
import { DoubleOcrService } from '../../toolkit/ocr/double-ocr.service';
import { CheckpointService } from '../pack-runtime/checkpoint.service';
import { HumanBehavior } from '../pack-runtime/human-behavior';
import { AbortError, sleep } from '../utils/sleep';
import { hashScreenshot } from '../pack-runtime/loop-executor';
import type { OcrBox } from '../../toolkit/ocr/types';

// Known WeChat contacts-list header strings to skip during row detection.
const SKIP_LABELS = new Set(['新的朋友', '公众号', '群聊', '企业微信联系人', '星标朋友', '搜索']);

export interface ContactsProgress {
  event: 'started' | 'progress' | 'done' | 'error';
  count?: number;
  currentName?: string;
  scrollIndex?: number;
  resumeScrollIndex?: number;
  message?: string;
}

@Injectable()
export class CopyWechatContactsService {
  private abort: AbortController | null = null;
  private shellWin: BrowserWindow | null = null;

  constructor(
    private readonly lock: LockService,
    private readonly ocr: DoubleOcrService,
    private readonly checkpoint: CheckpointService,
  ) {}

  setShellWin(win: BrowserWindow): void { this.shellWin = win; }

  registerIpc(): void {
    ipcMain.handle('cpack:contacts:start', (_, sessionId: string, restart = false) =>
      this.start(sessionId, restart));
    ipcMain.handle('cpack:contacts:stop', () => { this.stop(); });
    ipcMain.handle('cpack:contacts:count', (_, sessionId: string) =>
      this.checkpoint.getContactCount(sessionId));
  }

  stop(): void {
    this.abort?.abort();
    this.abort = null;
  }

  async start(sessionId: string, restart: boolean): Promise<void> {
    this.stop();
    this.abort = new AbortController();
    const { signal } = this.abort;

    try {
      await this.run(sessionId, signal, restart);
    } catch (err) {
      if (!(err instanceof AbortError)) {
        this.emit({ event: 'error', message: (err as Error).message });
      }
    } finally {
      this.abort = null;
    }
  }

  private emit(data: ContactsProgress): void {
    this.shellWin?.webContents.send('cpack:contacts:progress', data);
  }

  private async run(sessionId: string, signal: AbortSignal, restart: boolean): Promise<void> {
    const runId = `contacts__${sessionId}`;

    if (restart) {
      this.checkpoint.clearRun(runId);
      this.checkpoint.clearContacts(sessionId);
    }

    const resumeScrollIndex = this.checkpoint.getContactScrollIndex(sessionId);
    this.emit({ event: 'started', resumeScrollIndex });

    const behavior = new HumanBehavior();
    const rect = this.lock.getClientRect(sessionId);

    // Left panel (contacts list): left 30% of the window.
    // Right panel (contact detail): remaining 70%.
    const listPanelWidth = Math.round(rect.width * 0.30);
    const listScrollPt = { x: Math.round(rect.width * 0.15), y: Math.round(rect.height * 0.5) };

    // Fast-scroll to resume position without OCR processing.
    for (let i = 0; i < resumeScrollIndex; i++) {
      if (signal.aborted) return;
      await this.lock.scroll(sessionId, listScrollPt, 'down', 3);
      await sleep(60);
    }

    let scrollIndex = resumeScrollIndex;
    let staleCount = 0;

    while (!signal.aborted) {
      const shot = await this.lock.captureWindow(sessionId);
      const ocrResult = await this.ocr.recognize({ image_b64: shot.pngBase64 });
      const rows = parseContactRows(ocrResult.boxes, listPanelWidth);

      for (const row of rows) {
        if (signal.aborted) break;
        if (this.checkpoint.isDone(runId, row.name)) continue;

        await behavior.beforeOp(signal);
        if (signal.aborted) break;

        // Click contact in the left panel to load their detail on the right.
        await this.lock.click(sessionId, { x: row.x, y: row.y });
        await sleep(700);

        // OCR the right panel only (x starts after the list panel).
        const detailShot = await this.lock.captureWindow(sessionId, {
          x: listPanelWidth, y: 0,
          width: rect.width - listPanelWidth, height: rect.height,
        });
        const detailOcr = await this.ocr.recognize({ image_b64: detailShot.pngBase64 });
        const detailText = detailOcr.boxes.map((b) => b.text).join('\n');

        const fields = parseContactDetail(detailText, row.name);
        this.checkpoint.upsertContact(sessionId, { ...fields, scroll_index: scrollIndex });
        this.checkpoint.markDone(runId, row.name);

        const count = this.checkpoint.getContactCount(sessionId);
        this.emit({ event: 'progress', count, currentName: fields.wechat_name, scrollIndex });
      }

      if (signal.aborted) break;

      // Scroll the contacts list down.
      const preScrollHash = hashScreenshot(shot.pngBase64);
      await this.lock.scroll(sessionId, listScrollPt, 'down', 3);
      await sleep(350);

      const afterShot = await this.lock.captureWindow(sessionId);
      const afterHash = hashScreenshot(afterShot.pngBase64);

      if (afterHash === preScrollHash) {
        staleCount++;
        if (staleCount >= 2) break; // reached the bottom of the list
      } else {
        staleCount = 0;
        scrollIndex++;
      }
    }

    const count = this.checkpoint.getContactCount(sessionId);
    this.emit({ event: 'done', count });
  }
}

// ── OCR helpers ──────────────────────────────────────────────────────────────

interface ContactRow { name: string; x: number; y: number; }

function parseContactRows(boxes: OcrBox[], listMaxX: number): ContactRow[] {
  const rows: ContactRow[] = [];
  for (const box of boxes) {
    const [bx, by, bw, bh] = box.box;
    // Must sit within the contacts-list panel.
    if (bx + bw > listMaxX) continue;
    const text = box.text.trim();
    if (!text || text.length <= 1) continue;
    // Skip single uppercase letter section headers (A, B, C…).
    if (/^[A-Z]$/u.test(text)) continue;
    if (SKIP_LABELS.has(text)) continue;
    rows.push({ name: text, x: Math.round(bx + bw / 2), y: Math.round(by + bh / 2) });
  }
  // Top-to-bottom order.
  rows.sort((a, b) => a.y - b.y);
  return rows;
}

interface ContactFields {
  wechat_name: string;
  wechat_id?: string;
  phone?: string;
  remark_name?: string;
  region?: string;
  signature?: string;
}

function parseContactDetail(text: string, fallbackName: string): ContactFields {
  const fields: ContactFields = { wechat_name: fallbackName };

  const idMatch = /微信号[：:\s]*([A-Za-z0-9_-]{5,30})/u.exec(text);
  if (idMatch) fields.wechat_id = idMatch[1];

  const phoneMatch = /1[3-9]\d{9}/.exec(text);
  if (phoneMatch) fields.phone = phoneMatch[0];

  const regionMatch = /地区[：:\s]*([^\n\r]{2,30})/u.exec(text);
  if (regionMatch) fields.region = regionMatch[1].trim();

  const sigMatch = /个性签名[：:\s]*([^\n\r]{1,200})/u.exec(text);
  if (sigMatch) fields.signature = sigMatch[1].trim();

  const remarkMatch = /备注[：:\s]*([^\n\r]{1,60})/u.exec(text);
  if (remarkMatch) fields.remark_name = remarkMatch[1].trim();

  // First non-empty line is the display name (昵称 / remark shown at top of card).
  const firstLine = text.split(/[\n\r]+/).map((l) => l.trim()).find((l) => l.length > 0);
  if (firstLine && firstLine.length <= 60) fields.wechat_name = firstLine;

  return fields;
}
