import { describe, it, expect, vi, beforeEach } from 'vitest';
import { AiSuggestionService } from './ai-suggestion.service';
import type { WssClientService } from './wss-client';
import type { WindowBindService } from '../window-bind/window-bind.service';
import type { AiSuggestion } from './types';

vi.mock('electron', () => ({}));

function makeWss() {
  let _handler: ((msg: unknown) => void) | null = null;
  return {
    onMessage: vi.fn((h: (msg: unknown) => void) => {
      _handler = h;
      return () => { _handler = null; };
    }),
    _emit(msg: unknown) { _handler?.(msg); },
  };
}

function makeWindowBind() {
  return { sessions: { update: vi.fn() } } as unknown as WindowBindService;
}

function makeSuggestion(sessionId: string, extra: Partial<AiSuggestion> = {}): AiSuggestion {
  return { suggestion_id: 'sg-1', session_id: sessionId, content: 'hello', created_at: new Date().toISOString(), ...extra };
}

describe('AiSuggestionService', () => {
  let wss: ReturnType<typeof makeWss>;
  let windowBind: WindowBindService;
  let svc: AiSuggestionService;

  beforeEach(() => {
    vi.clearAllMocks();
    wss = makeWss();
    windowBind = makeWindowBind();
    svc = new AiSuggestionService(wss as unknown as WssClientService, windowBind);
  });

  it('getSuggestion returns null before any suggestion arrives', () => {
    expect(svc.getSuggestion('s1')).toBeNull();
  });

  it('receives suggestion via WSS and stores it per session', () => {
    wss._emit({ type: 'ai_suggestion', payload: makeSuggestion('s1') });
    expect(svc.getSuggestion('s1')).toMatchObject({ content: 'hello' });
  });

  it('getSuggestion isolates suggestions by sessionId', () => {
    wss._emit({ type: 'ai_suggestion', payload: makeSuggestion('s1') });
    expect(svc.getSuggestion('s2')).toBeNull();
  });

  it('clearSuggestion removes only the specified session', () => {
    wss._emit({ type: 'ai_suggestion', payload: makeSuggestion('s1') });
    wss._emit({ type: 'ai_suggestion', payload: makeSuggestion('s2') });
    svc.clearSuggestion('s1');
    expect(svc.getSuggestion('s1')).toBeNull();
    expect(svc.getSuggestion('s2')).not.toBeNull();
  });

  it('marks session hasAiSuggestion=true when suggestion arrives', () => {
    wss._emit({ type: 'ai_suggestion', payload: makeSuggestion('s1') });
    expect(windowBind.sessions.update).toHaveBeenCalledWith('s1', { hasAiSuggestion: true }); // eslint-disable-line @typescript-eslint/unbound-method
  });

  it('marks session hasAiSuggestion=false when cleared', () => {
    wss._emit({ type: 'ai_suggestion', payload: makeSuggestion('s1') });
    svc.clearSuggestion('s1');
    expect(windowBind.sessions.update).toHaveBeenLastCalledWith('s1', { hasAiSuggestion: false }); // eslint-disable-line @typescript-eslint/unbound-method
  });

  it('onSuggestion handler fires when suggestion arrives', () => {
    const handler = vi.fn();
    svc.onSuggestion(handler);
    wss._emit({ type: 'ai_suggestion', payload: makeSuggestion('s1') });
    expect(handler).toHaveBeenCalledTimes(1);
    expect(handler).toHaveBeenCalledWith(expect.objectContaining({ session_id: 's1' }));
  });

  it('onSuggestion unsubscribe stops handler from firing', () => {
    const handler = vi.fn();
    const unsub = svc.onSuggestion(handler);
    unsub();
    wss._emit({ type: 'ai_suggestion', payload: makeSuggestion('s1') });
    expect(handler).not.toHaveBeenCalled();
  });

  it('ignores non-ai_suggestion WSS messages', () => {
    wss._emit({ type: 'handshake', payload: {} });
    expect(svc.getSuggestion('s1')).toBeNull();
  });

  it('onModuleDestroy clears all handlers', () => {
    const handler = vi.fn();
    svc.onSuggestion(handler);
    svc.onModuleDestroy();
    wss._emit({ type: 'ai_suggestion', payload: makeSuggestion('s1') });
    expect(handler).not.toHaveBeenCalled();
  });
});
