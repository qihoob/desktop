import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const { MockWebSocket, getInstance } = vi.hoisted(() => {
  let current: InstanceType<typeof MockWebSocket>;

  class MockWebSocket {
    static OPEN = 1;
    static CLOSED = 3;
    readyState = 1;
    private listeners: Record<string, Array<(...a: unknown[]) => void>> = {};
    send = vi.fn();
    close = vi.fn(function(this: MockWebSocket) {
      this.readyState = MockWebSocket.CLOSED;
      this.emit('close');
    });
    constructor(_url: string, _opts?: unknown) { current = this; } // eslint-disable-line @typescript-eslint/no-this-alias, @typescript-eslint/no-unused-vars
    on(event: string, cb: (...a: unknown[]) => void) { (this.listeners[event] ??= []).push(cb); }
    emit(event: string, ...args: unknown[]) { (this.listeners[event] ?? []).forEach((cb) => { cb(...args); }); }
  }

  return { MockWebSocket, getInstance: () => current };
});

vi.mock('ws', () => ({ default: MockWebSocket }));

import { WssClientService } from './wss-client';

describe('WssClientService', () => {
  let svc: WssClientService;

  beforeEach(() => {
    vi.useFakeTimers();
    svc = new WssClientService();
  });

  afterEach(() => {
    svc.onModuleDestroy();
    vi.useRealTimers();
  });

  it('send does nothing when not connected', () => {
    expect(() => { svc.send({ type: 'heartbeat' }); }).not.toThrow();
  });

  it('send serialises message when OPEN', () => {
    svc.connect('ws://localhost', 'tok');
    getInstance().emit('open');
    svc.send({ type: 'heartbeat' });
    expect(getInstance().send).toHaveBeenCalledWith('{"type":"heartbeat"}');
  });

  it('isConnected is true after open', () => {
    svc.connect('ws://localhost', 'tok');
    getInstance().emit('open');
    expect(svc.isConnected).toBe(true);
  });

  it('isConnected is false when readyState is not OPEN', () => {
    svc.connect('ws://localhost', 'tok');
    getInstance().readyState = MockWebSocket.CLOSED;
    expect(svc.isConnected).toBe(false);
  });

  it('onMessage handler fires for non-ping messages', () => {
    svc.connect('ws://localhost', 'tok');
    const handler = vi.fn();
    svc.onMessage(handler);
    getInstance().emit('message', JSON.stringify({ type: 'intent', payload: { id: '1' } }));
    expect(handler).toHaveBeenCalledWith({ type: 'intent', payload: { id: '1' } });
  });

  it('heartbeat_ack is swallowed and does not fire message handlers', () => {
    svc.connect('ws://localhost', 'tok');
    getInstance().emit('open');
    const handler = vi.fn();
    svc.onMessage(handler);
    getInstance().emit('message', JSON.stringify({ type: 'heartbeat_ack' }));
    expect(handler).not.toHaveBeenCalled();
  });

  it('malformed message is skipped silently', () => {
    svc.connect('ws://localhost', 'tok');
    const handler = vi.fn();
    svc.onMessage(handler);
    expect(() => { getInstance().emit('message', 'not json'); }).not.toThrow();
    expect(handler).not.toHaveBeenCalled();
  });

  it('handler errors are isolated — other handlers still run', () => {
    svc.connect('ws://localhost', 'tok');
    svc.onMessage(() => { throw new Error('boom'); });
    const safe = vi.fn();
    svc.onMessage(safe);
    getInstance().emit('message', JSON.stringify({ type: 'result', payload: {} }));
    expect(safe).toHaveBeenCalled();
  });

  it('onMessage returns unsubscribe function', () => {
    svc.connect('ws://localhost', 'tok');
    const handler = vi.fn();
    const unsub = svc.onMessage(handler);
    unsub();
    getInstance().emit('message', JSON.stringify({ type: 'result', payload: {} }));
    expect(handler).not.toHaveBeenCalled();
  });

  it('onConnect fires when WebSocket opens', () => {
    svc.connect('ws://localhost', 'tok');
    const handler = vi.fn();
    svc.onConnect(handler);
    getInstance().emit('open');
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it('onConnect returns unsubscribe function', () => {
    svc.connect('ws://localhost', 'tok');
    const handler = vi.fn();
    const unsub = svc.onConnect(handler);
    unsub();
    getInstance().emit('open');
    expect(handler).not.toHaveBeenCalled();
  });

  it('heartbeat timer fires after 30s', () => {
    svc.connect('ws://localhost', 'tok');
    getInstance().emit('open');
    vi.advanceTimersByTime(30_000);
    expect(getInstance().send).toHaveBeenCalledWith('{"type":"heartbeat"}');
  });

  it('reconnects after close with 3s base delay', () => {
    vi.spyOn(MockWebSocket.prototype, 'constructor' as any); // eslint-disable-line @typescript-eslint/no-explicit-any
    svc.connect('ws://localhost', 'tok');
    const first = getInstance();
    first.readyState = MockWebSocket.CLOSED;
    first.emit('close');
    vi.advanceTimersByTime(3_000);
    expect(getInstance()).not.toBe(first);
  });

  it('second reconnect uses doubled delay (6s)', () => {
    svc.connect('ws://localhost', 'tok');
    const first = getInstance();
    first.readyState = MockWebSocket.CLOSED;
    first.emit('close');
    vi.advanceTimersByTime(3_000);
    const second = getInstance();
    expect(second).not.toBe(first);
    second.readyState = MockWebSocket.CLOSED;
    second.emit('close');
    vi.advanceTimersByTime(5_999);
    expect(getInstance()).toBe(second);
    vi.advanceTimersByTime(1);
    expect(getInstance()).not.toBe(second);
  });

  it('onModuleDestroy prevents reconnect after close', () => {
    svc.connect('ws://localhost', 'tok');
    const first = getInstance();
    svc.onModuleDestroy();
    first.readyState = MockWebSocket.CLOSED;
    first.emit('close');
    vi.advanceTimersByTime(60_000);
    expect(getInstance()).toBe(first);
  });
});
