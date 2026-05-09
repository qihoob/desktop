import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { existsSync, readFileSync, writeFile } from 'fs';
import { join } from 'path';
import { app } from 'electron';
import { VisualEngineService } from '../../toolkit/visual-engine/visual-engine.service';
import { DoubleOcrService } from '../../toolkit/ocr/double-ocr.service';
import type { OcrBox } from '../../toolkit/ocr/types';
import { WindowBindService } from '../window-bind/window-bind.service';
import { BackendHttpService } from '../bridge/backend-http.service';

const POLL_MS = 5000;
const MAX_RETRY_QUEUE = 50;
const RETRY_DELAYS_MS = [30_000, 60_000, 120_000]; // 3 attempts with exponential backoff
const SENT_CACHE_MAX = 10_000;
const SENT_CACHE_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours

// Platform-specific OCR capture regions (relative to window origin).
// Each platform has its own layout — these values were calibrated for standard window sizes.
interface PlatformConfig {
  chatX: number;    // chat area left edge
  chatW: number;    // chat area width
  headerY: number;  // contact name header top
  headerH: number;   // contact name header height
  headerX: number;  // contact name area left edge (offset from chatX)
  headerW: number;  // contact name area width
  msgScanY: number; // message scan region top
  msgScanH: number; // message scan region height
  inboundXMax: number; // x < this = inbound (left-aligned) message
}

const PLATFORM_CONFIG: Record<string, PlatformConfig | undefined> = {
  wechat: {
    chatX: 340, chatW: 940,
    headerY: 5, headerH: 45, headerX: 360, headerW: 400,
    msgScanY: 540, msgScanH: 220,
    inboundXMax: 430,
  },
  // TODO: calibrate these values for other platforms
  xhs: {
    chatX: 200, chatW: 800,
    headerY: 10, headerH: 50, headerX: 220, headerW: 400,
    msgScanY: 100, msgScanH: 400,
    inboundXMax: 400,
  },
  douyin: {
    chatX: 300, chatW: 900,
    headerY: 5, headerH: 50, headerX: 320, headerW: 400,
    msgScanY: 80, msgScanH: 400,
    inboundXMax: 420,
  },
};

function getPlatformConfig(groupId: string): PlatformConfig {
  const cfg = PLATFORM_CONFIG[groupId];
  if (!cfg) {
    // eslint-disable-next-line no-console
    console.warn(`[MessageMonitor] Platform "${groupId}" not calibrated, falling back to wechat config`);
    return PLATFORM_CONFIG['wechat'] as PlatformConfig;
  }
  return cfg;
}

interface SessionState {
  timer: ReturnType<typeof setInterval>;
  polling: boolean;
  lastHash: string;
  contactName: string;
  customerId: string | null;  // resolved from backend
}

interface PendingEvent {
  payload: Record<string, unknown>;
  attempts: number;
  nextRetryAt: number;
}

@Injectable()
export class MessageMonitorService implements OnModuleInit, OnModuleDestroy {
  private sessions = new Map<string, SessionState>();
  private retryQueue: PendingEvent[] = [];
  private drainTimer: ReturnType<typeof setInterval> | null = null;

  // Persistent dedup cache: key → timestamp_ms (survives app restarts within TTL)
  private sentCache = new Map<string, number>();
  private sentCachePath = '';

  constructor(
    private readonly visualEngine: VisualEngineService,
    private readonly ocr: DoubleOcrService,
    private readonly bindSvc: WindowBindService,
    private readonly http: BackendHttpService,
  ) {
    this.drainTimer = setInterval(() => { void this.drainRetryQueue(); }, 15_000);
  }

  onModuleInit(): void {
    try {
      this.sentCachePath = join(app.getPath('userData'), 'sent-cache.json');
      if (existsSync(this.sentCachePath)) {
        const raw = JSON.parse(readFileSync(this.sentCachePath, 'utf8')) as [string, number][];
        const cutoff = Date.now() - SENT_CACHE_TTL_MS;
        for (const [key, ts] of raw) {
          if (ts > cutoff) this.sentCache.set(key, ts);
        }
      }
    } catch { /* ignore — in test environments app.getPath may be unavailable */ }
  }

  startSession(sessionId: string): void {
    if (this.sessions.has(sessionId)) return;
    const timer = setInterval(() => { void this.poll(sessionId); }, POLL_MS);
    this.sessions.set(sessionId, {
      timer, polling: false, lastHash: '',
      contactName: '', customerId: null,
    });
  }

  stopSession(sessionId: string): void {
    const s = this.sessions.get(sessionId);
    if (!s) return;
    clearInterval(s.timer);
    this.sessions.delete(sessionId);
  }

  private async poll(sessionId: string): Promise<void> {
    const state = this.sessions.get(sessionId);
    if (!state || state.polling) return;

    const session = this.bindSvc.sessions.get(sessionId);
    if (!session?.hwnd || session.state !== 'active') return;

    state.polling = true;
    try {
      await this.doPoll(sessionId, state, session.hwnd, session.groupId);
    } finally {
      state.polling = false;
    }
  }

  private async doPoll(
    sessionId: string,
    state: SessionState,
    hwnd: bigint,
    groupId: string,
  ): Promise<void> {
    const cfg = getPlatformConfig(groupId);

    let scanShot: { pngBase64: string };
    try {
      scanShot = await this.visualEngine.screenshot({
        hwnd, x: cfg.chatX, y: cfg.msgScanY, w: cfg.chatW, h: cfg.msgScanH,
      });
    } catch { return; }

    let scanOcr;
    try {
      scanOcr = await this.ocr.recognize({ image_b64: scanShot.pngBase64 });
    } catch { return; }

    const hash = scanOcr.boxes.map((b) => `${b.text}@${String(Math.round(b.box[1] / 10))}`).join('|');
    if (hash === state.lastHash) return;
    state.lastHash = hash;

    const inbound = scanOcr.boxes.filter((b) => b.box[0] < cfg.inboundXMax);
    if (inbound.length === 0) return;

    if (!state.contactName) {
      state.contactName = await this.extractContactName(hwnd, cfg) ?? '';
    }

    const messageText = this.clusterToText(inbound);
    if (!messageText) return;

    const dedupeKey = `${state.contactName}|${messageText}`;
    if (this.sentCache.has(dedupeKey)) return;

    this.sentCache.set(dedupeKey, Date.now());
    // FIFO eviction when over limit
    if (this.sentCache.size > SENT_CACHE_MAX) {
      const firstKey = this.sentCache.keys().next().value;
      if (firstKey !== undefined) this.sentCache.delete(firstKey);
    }
    this.saveSentCache();

    const conversationId = state.customerId
      ? `${sessionId}:${state.customerId}`
      : (state.contactName ? `${sessionId}:${state.contactName}` : sessionId);

    const payload = {
      event_id: randomUUID(),
      session_id: sessionId,
      platform: groupId,
      conversation_id: conversationId,
      message_text: messageText,
      outbound: false,
      source: groupId,
      occurred_at: new Date().toISOString(),
    };

    await this.postWithRetry(payload);
  }

  private saveSentCache(): void {
    if (!this.sentCachePath) return;
    const entries = [...this.sentCache.entries()];
    writeFile(this.sentCachePath, JSON.stringify(entries), 'utf8');
  }

  private async postWithRetry(payload: Record<string, unknown>): Promise<void> {
    try {
      await this.http.post('/events/desktop/message', payload);
    } catch {
      if (this.retryQueue.length < MAX_RETRY_QUEUE) {
        this.retryQueue.push({ payload, attempts: 0, nextRetryAt: Date.now() + RETRY_DELAYS_MS[0] });
      }
    }
  }

  private async drainRetryQueue(): Promise<void> {
    const now = Date.now();
    const due = this.retryQueue.filter((e) => e.nextRetryAt <= now);
    for (const event of due) {
      try {
        await this.http.post('/events/desktop/message', event.payload);
        this.retryQueue.splice(this.retryQueue.indexOf(event), 1);
      } catch {
        event.attempts += 1;
        if (event.attempts >= RETRY_DELAYS_MS.length) {
          this.retryQueue.splice(this.retryQueue.indexOf(event), 1);
        } else {
          event.nextRetryAt = now + RETRY_DELAYS_MS[event.attempts];
        }
      }
    }
  }

  private clusterToText(boxes: OcrBox[]): string {
    if (boxes.length === 0) return '';
    const sorted = [...boxes].sort((a, b) => b.box[1] - a.box[1]);
    const anchor = sorted[0];
    const cluster = sorted.filter((b) => anchor.box[1] - b.box[1] < 60);
    cluster.sort((a, b) => a.box[1] - b.box[1] || a.box[0] - b.box[0]);
    return cluster.map((b) => b.text).join(' ').trim();
  }

  private async extractContactName(hwnd: bigint, cfg: PlatformConfig): Promise<string | null> {
    try {
      const shot = await this.visualEngine.screenshot({
        hwnd, x: cfg.headerX, y: cfg.headerY, w: cfg.headerW, h: cfg.headerH,
      });
      const result = await this.ocr.recognize({ image_b64: shot.pngBase64 });
      const top = result.boxes.reduce<OcrBox | null>(
        (min, b) => (min === null || b.box[1] < min.box[1] ? b : min),
        null,
      );
      return top?.text ?? null;
    } catch {
      return null;
    }
  }

  onModuleDestroy(): void {
    for (const s of this.sessions.values()) clearInterval(s.timer);
    this.sessions.clear();
    if (this.drainTimer) clearInterval(this.drainTimer);
  }
}
