import { Module } from '@nestjs/common';
import { WssClientService } from './wss-client';
import { IntentReceiverService } from './intent-receiver';
import { ResultReporterService } from './result-reporter';
import { AiSuggestionService } from './ai-suggestion.service';
import { BackendHttpService } from './backend-http.service';
import { WindowBindModule } from '../window-bind/window-bind.module';

@Module({
  imports: [WindowBindModule],
  providers: [WssClientService, IntentReceiverService, ResultReporterService, AiSuggestionService, BackendHttpService],
  exports: [WssClientService, IntentReceiverService, ResultReporterService, AiSuggestionService, BackendHttpService],
})
export class BridgeModule {}
