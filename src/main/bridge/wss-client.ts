import { Injectable, OnModuleDestroy } from '@nestjs/common';
import WebSocket from 'ws';
import type { WssMessage } from './types';

const RECONNECT_BASE_MS = 3000;
const MAX_RECONNECT_ATTEMPTS = 10;
const MAX_RECONNECT_DELAY_MS = 60_000;
const PING_INTERVAL_MS = 30_000;
const LONG_RECONNECT_MS = 5 * 60_000;  // After max attempts, retry every 5 min

@Injectable()
export class WssClientService implements OnModuleDestroy {
  private ws: WebSocket | null = null;
  private reconnectAttempts = 0;
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private readonly handlers = new Set<(msg: WssMessage) => void>();
  private readonly connectHandlers = new Set<() => void>();
  private readonly disconnectHandlers = new Set<() => void>();
  private url = '';
  private token = '';
  private destroyed = false;

  connect(url: string, token: string): void {
    this.url = url;
    this.token = token;
    this.destroyed = false;
    this.doConnect();
  }

  private doConnect(): void {
    if (this.destroyed) return;

    const url = this.token ? `${this.url}?token=${encodeURIComponent(this.token)}` : this.url;
    this.ws = new WebSocket(url);

    this.ws.on('open', () => {
      this.reconnectAttempts = 0;
      this.startPing();
      for (const h of this.connectHandlers) {
        try { h(); } catch { /* isolate */ }
      }
    });

    this.ws.on('message', (raw) => {
      let msg: WssMessage;
      try {
        msg = JSON.parse(raw.toString()) as WssMessage;
      } catch {
        return; // skip malformed frames
      }
      if (msg.type === 'heartbeat_ack') { return; }
      for (const h of this.handlers) {
        try { Promise.resolve(h(msg)).catch(() => { /* isolate */ }); } catch { /* isolate */ }
      }
    });

    this.ws.on('close', () => {
      this.stopPing();
      for (const h of this.disconnectHandlers) {
        try { h(); } catch { /* isolate */ }
      }
      if (!this.destroyed && this.reconnectAttempts < MAX_RECONNECT_ATTEMPTS) {
        const delay = Math.min(RECONNECT_BASE_MS * 2 ** this.reconnectAttempts, MAX_RECONNECT_DELAY_MS);
        this.reconnectAttempts++;
        setTimeout(() => this.doConnect(), delay);
      } else if (!this.destroyed) {
        // Exceeded max attempts — schedule long-interval retry to recover from extended outages
        setTimeout(() => {
          this.reconnectAttempts = 0;
          this.doConnect();
        }, LONG_RECONNECT_MS);
      }
    });

    this.ws.on('error', () => { /* close always fires after error */ });
  }

  send(msg: WssMessage): void {
    if (this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(msg));
    }
  }

  onMessage(handler: (msg: WssMessage) => void): () => void {
    this.handlers.add(handler);
    return () => this.handlers.delete(handler);
  }

  onConnect(handler: () => void): () => void {
    this.connectHandlers.add(handler);
    return () => this.connectHandlers.delete(handler);
  }

  onDisconnect(handler: () => void): () => void {
    this.disconnectHandlers.add(handler);
    return () => this.disconnectHandlers.delete(handler);
  }

  get isConnected(): boolean {
    return this.ws?.readyState === WebSocket.OPEN;
  }

  private startPing(): void {
    this.pingTimer = setInterval(() => this.send({ type: 'heartbeat' }), PING_INTERVAL_MS);
  }

  private stopPing(): void {
    if (this.pingTimer) { clearInterval(this.pingTimer); this.pingTimer = null; }
  }

  onModuleDestroy(): void {
    this.destroyed = true;
    this.stopPing();
    this.handlers.clear();
    this.connectHandlers.clear();
    this.disconnectHandlers.clear();
    this.ws?.close();
  }
}
