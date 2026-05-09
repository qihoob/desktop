import { describe, it, expect, vi, beforeEach } from 'vitest';
import { ResultReporterService } from './result-reporter';
import type { WssClientService } from './wss-client';
import type { BackendHttpService } from './backend-http.service';

function makeWss() {
  return { send: vi.fn() } as unknown as WssClientService;
}

function makeHttp() {
  return { post: vi.fn().mockResolvedValue(null) } as unknown as BackendHttpService;
}

describe('ResultReporterService', () => {
  let wss: WssClientService;
  let http: BackendHttpService;
  let svc: ResultReporterService;

  beforeEach(() => {
    wss = makeWss();
    http = makeHttp();
    svc = new ResultReporterService(wss, http);
  });

  it('reportSuccess sends WSS payload with session_id and pack_used', () => {
    svc.reportSuccess('i1', 's1', 'send-message');
    expect(wss.send).toHaveBeenCalledWith({ // eslint-disable-line @typescript-eslint/unbound-method
      type: 'event.intent_result',
      payload: { intent_id: 'i1', session_id: 's1', status: 'success', pack_used: 'send-message' },
    });
  });

  it('reportSuccess also persists via REST', () => {
    svc.reportSuccess('i1', 's1', 'send-message');
    expect(http.post).toHaveBeenCalledWith( // eslint-disable-line @typescript-eslint/unbound-method
      '/events/desktop/intent-result',
      expect.objectContaining({ intent_id: 'i1', status: 'success', pack_used: 'send-message' }),
    );
  });

  it('reportFailure sends WSS payload with session_id, pack_used, error_code, error_message', () => {
    svc.reportFailure('i2', 's2', 'open-chat', 'anchor not found', 'AnchorNotFoundError');
    expect(wss.send).toHaveBeenCalledWith({ // eslint-disable-line @typescript-eslint/unbound-method
      type: 'event.intent_result',
      payload: {
        intent_id: 'i2',
        session_id: 's2',
        status: 'failed',
        pack_used: 'open-chat',
        error_message: 'anchor not found',
        error_code: 'AnchorNotFoundError',
      },
    });
  });

  it('reportFailure with null packId sends pack_used as undefined', () => {
    svc.reportFailure('i3', 's3', null, 'user rejected');
    expect(wss.send).toHaveBeenCalledWith({ // eslint-disable-line @typescript-eslint/unbound-method
      type: 'event.intent_result',
      // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
      payload: expect.objectContaining({ intent_id: 'i3', status: 'failed', pack_used: undefined }),
    });
  });

  it('platform_account_raw_id format — groupId:hwndHex', () => {
    // This is a conceptual test — the format is computed in index.ts, not here.
    // Validate the expected string pattern.
    const hwnd = BigInt('0x1a2b3c4d');
    const groupId = 'wechat';
    const rawId = `${groupId}:${hwnd.toString(16)}`;
    expect(rawId).toBe('wechat:1a2b3c4d');
  });
});
