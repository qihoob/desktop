import { Injectable } from '@nestjs/common';
import { PaddleResidentService } from './paddle-resident.service';
import { VisualEngineService } from '../visual-engine/visual-engine.service';
import { vote } from './voting';
import type { OcrRequest, OcrResult } from './types';

@Injectable()
export class DoubleOcrService {
  constructor(
    private readonly paddle: PaddleResidentService,
    private readonly visualEngine: VisualEngineService,
  ) {}

  /** Pre-warm both OCR engines. */
  async warmup(): Promise<void> {
    await Promise.allSettled([
      this.paddle.warmup(),
      this.visualEngine.warmup(),
    ]);
  }

  async recognize(req: OcrRequest): Promise<OcrResult> {
    const [paddleResult, rapidResult] = await Promise.allSettled([
      this.paddle.recognize(req),
      this.visualEngine.ocrOnImage(req.image_b64),
    ]);

    if (paddleResult.status === 'fulfilled' && rapidResult.status === 'fulfilled') {
      return vote(paddleResult.value, rapidResult.value);
    }
    if (paddleResult.status === 'fulfilled') return paddleResult.value;
    if (rapidResult.status === 'fulfilled') return rapidResult.value;
    throw new Error('Both OCR engines failed');
  }
}
