export interface InteractionIntent {
  intent_id: string;
  session_id: string;
  group: string;
  package: string;
  payload: Record<string, unknown>;
  ai_mode: 'ai_auto' | 'manual_confirm';
}

export interface HandshakePayload {
  device_id: string;
  packs_available: string[];
  toolkit_health: Record<string, boolean>;
}

export interface AiSuggestion {
  suggestion_id: string;
  session_id: string;
  content: string;       // suggested reply text
  context?: string;      // customer message that triggered the suggestion
  confidence?: number;   // 0–1
  created_at: string;
}

export interface SessionBoundPayload {
  session_id: string;
  platform: string;
  platform_account_raw_id?: string;
  platform_account_nickname?: string;
}

export interface IntentResultPayload {
  intent_id: string;
  status: 'success' | 'failed';
  error_message?: string;
}

export type WssMessage =
  | { type: 'handshake'; payload: HandshakePayload }
  | { type: 'session.bound'; payload: SessionBoundPayload }
  | { type: 'session.detached'; payload: { session_id: string } }
  | { type: 'heartbeat' }
  | { type: 'heartbeat_ack' }
  | { type: 'intent'; payload: InteractionIntent }
  | { type: 'event.intent_result'; payload: IntentResultPayload }
  | { type: 'ai_suggestion'; payload: AiSuggestion };
