import { Injectable } from '@nestjs/common';
import { PythonResidentService } from '../python-bridge/python-resident.service';
import type { OcrBox, OcrResult, OcrRequest } from './types';

interface PaddleResponse {
  id: number;
  results: Array<{ text: string; confidence: number; box: [number, number, number, number] }>;
  error?: string;
}

@Injectable()
export class PaddleResidentService extends PythonResidentService {
  protected readonly scriptName = 'ocr_paddle_resident.py';

  async recognize(req: OcrRequest): Promise<OcrResult> {
    const res = await this.call<PaddleResponse>({ image_b64: req.image_b64 });
    if (res.error) throw new Error(`PaddleOCR error: ${res.error}`);
    const boxes: OcrBox[] = res.results
      .filter((r) => r.text.length > 0)
      .map((r) => ({ text: r.text, confidence: r.confidence, box: r.box }));
    return { boxes, engine: 'paddle' };
  }
}
