import { describe, it, expect, vi } from 'vitest';
import { IntentReceiverService } from './intent-receiver';
import type { WssClientService } from './wss-client';
import type { WssMessage, InteractionIntent } from './types';

type WssWithEmit = WssClientService & { emit(msg: WssMessage): void };

function makeWss(): WssWithEmit {
  const handlers = new Set<(msg: WssMessage) => void>();
  return {
    onMessage: vi.fn((h: (msg: WssMessage) => void) => {
      handlers.add(h);
      return () => handlers.delete(h);
    }),
    emit(msg: WssMessage) { handlers.forEach((h) => { h(msg); }); },
  } as unknown as WssWithEmit;
}

describe('IntentReceiverService', () => {
  it('fires handler for intent messages', () => {
    const wss = makeWss();
    const svc = new IntentReceiverService(wss);
    const handler = vi.fn();
    svc.onIntent(handler);
    const intent: InteractionIntent = { intent_id: 'i1', session_id: 's1', group: 'g', package: 'p', payload: {}, ai_mode: 'manual_confirm' };
    wss.emit({ type: 'intent', payload: intent });
    expect(handler).toHaveBeenCalledWith(intent);
  });

  it('ignores non-intent messages', () => {
    const wss = makeWss();
    const svc = new IntentReceiverService(wss);
    const handler = vi.fn();
    svc.onIntent(handler);
    wss.emit({ type: 'ping' });
    wss.emit({ type: 'pong' });
    expect(handler).not.toHaveBeenCalled();
  });

  it('returns unsubscribe function', () => {
    const wss = makeWss();
    const svc = new IntentReceiverService(wss);
    const handler = vi.fn();
    const unsub = svc.onIntent(handler);
    unsub();
    const intent: InteractionIntent = { intent_id: 'i2', session_id: 's1', group: 'g', package: 'p', payload: {}, ai_mode: 'ai_auto' };
    wss.emit({ type: 'intent', payload: intent });
    expect(handler).not.toHaveBeenCalled();
  });
});
