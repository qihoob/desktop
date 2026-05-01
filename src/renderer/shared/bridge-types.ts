export interface InteractionIntent {
  intent_id: string;
  session_id: string;
  group: string;
  package: string;
  payload: Record<string, unknown>;
  /** 'ai_auto' = auto-execute, 'manual_confirm' = show confirm dialog */
  ai_mode: 'ai_auto' | 'manual_confirm';
}
