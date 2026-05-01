import { Injectable } from '@nestjs/common';
import { WssClientService } from './wss-client';
import { BackendHttpService } from './backend-http.service';

@Injectable()
export class ResultReporterService {
  constructor(
    private readonly wss: WssClientService,
    private readonly http: BackendHttpService,
  ) {}

  reportSuccess(intentId: string, sessionId: string, packId: string): void {
    const wssPayload = { intent_id: intentId, session_id: sessionId, status: 'success', pack_used: packId };
    this.wss.send({ type: 'event.intent_result', payload: wssPayload });
    const restPayload = { intent_id: intentId, session_id: sessionId, status: 'success', pack_used: packId };
    void this.http.post('/events/desktop/intent-result', restPayload).catch((err: unknown) => {
      // eslint-disable-next-line no-console
      console.error('[ResultReporter] REST persist failed:', err);
    });
  }

  reportFailure(intentId: string, sessionId: string, packId: string | null, error: string, errorCode?: string): void {
    const wssPayload = {
      intent_id: intentId,
      session_id: sessionId,
      status: 'failed',
      pack_used: packId ?? undefined,
      error_message: error,
      error_code: errorCode,
    };
    this.wss.send({ type: 'event.intent_result', payload: wssPayload });
    const restPayload = {
      intent_id: intentId,
      session_id: sessionId,
      status: 'failed',
      pack_used: packId ?? undefined,
      error_message: error,
      error_code: errorCode,
    };
    void this.http.post('/events/desktop/intent-result', restPayload).catch((err: unknown) => {
      // eslint-disable-next-line no-console
      console.error('[ResultReporter] REST persist failed:', err);
    });
  }
}
