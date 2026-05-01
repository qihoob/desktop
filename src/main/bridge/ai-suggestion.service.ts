import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { WssClientService } from './wss-client';
import { WindowBindService } from '../window-bind/window-bind.service';
import type { AiSuggestion } from './types';

const MAX_BUFFERED = 200;

@Injectable()
export class AiSuggestionService implements OnModuleDestroy {
  private readonly suggestions = new Map<string, AiSuggestion>();
  private readonly handlers = new Set<(suggestion: AiSuggestion) => void>();
  private readonly unsubWss: () => void;

  constructor(
    private readonly wss: WssClientService,
    private readonly windowBind: WindowBindService,
  ) {
    this.unsubWss = this.wss.onMessage((msg) => {
      if (msg.type === 'ai_suggestion') this.handleSuggestion(msg.payload);
    });
  }

  private handleSuggestion(suggestion: AiSuggestion): void {
    if (this.suggestions.size >= MAX_BUFFERED) {
      const oldest = this.suggestions.keys().next().value;
      if (oldest !== undefined) this.suggestions.delete(oldest);
    }
    this.suggestions.set(suggestion.session_id, suggestion);
    this.windowBind.sessions.update(suggestion.session_id, { hasAiSuggestion: true });
    for (const h of this.handlers) {
      try { h(suggestion); } catch { /* isolate */ }
    }
  }

  getSuggestion(sessionId: string): AiSuggestion | null {
    return this.suggestions.get(sessionId) ?? null;
  }

  clearSuggestion(sessionId: string): void {
    this.suggestions.delete(sessionId);
    this.windowBind.sessions.update(sessionId, { hasAiSuggestion: false });
  }

  onSuggestion(handler: (suggestion: AiSuggestion) => void): () => void {
    this.handlers.add(handler);
    return () => this.handlers.delete(handler);
  }

  onModuleDestroy(): void {
    this.unsubWss();
    this.handlers.clear();
  }
}
