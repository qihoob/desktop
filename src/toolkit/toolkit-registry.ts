import { Injectable } from '@nestjs/common';
import { PaddleResidentService } from './ocr/paddle-resident.service';
import { RapidResidentService } from './ocr/rapid-resident.service';
import { UiaInspectorService } from './ui-automation/uia-inspector.service';
import { AsrService } from './asr/asr.service';

export type ToolkitHealth = Record<string, boolean>;

const WHITE_PNG_B64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwADhQGAWjR9awAAAABJRU5ErkJggg==';

@Injectable()
export class ToolkitRegistryService {
  constructor(
    private readonly paddle: PaddleResidentService,
    private readonly rapid: RapidResidentService,
    private readonly uia: UiaInspectorService,
    private readonly asr: AsrService,
  ) {}

  async runSelfTest(): Promise<ToolkitHealth> {
    const [paddleOk, rapidOk] = await Promise.allSettled([
      this.paddle.recognize({ image_b64: WHITE_PNG_B64 }).then(() => true).catch(() => false),
      this.rapid.recognize({ image_b64: WHITE_PNG_B64 }).then(() => true).catch(() => false),
    ]);

    return {
      paddle_ocr: paddleOk.status === 'fulfilled' ? paddleOk.value : false,
      rapid_ocr: rapidOk.status === 'fulfilled' ? rapidOk.value : false,
      uia_inspector: this.uia.selfTest(),
      asr: this.asr.selfTest(),
      screenshot: true,
      mouse: process.platform === 'win32',
      keyboard: process.platform === 'win32',
      clipboard: true,
    };
  }
}
