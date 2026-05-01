import { Injectable } from '@nestjs/common';
import { WssClientService } from './wss-client';
import type { InteractionIntent } from './types';

@Injectable()
export class IntentReceiverService {
  constructor(private readonly wss: WssClientService) {}

  onIntent(handler: (intent: InteractionIntent) => void): () => void {
    return this.wss.onMessage((msg) => {
      if (msg.type === 'intent') handler(msg.payload);
    });
  }
}
