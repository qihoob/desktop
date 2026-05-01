import { Injectable } from '@nestjs/common';
import { PythonResidentService } from '../python-bridge/python-resident.service';
import type { OcrBox, OcrResult, OcrRequest } from './types';

interface RapidResponse {
  id: number;
  results: Array<{ text: string; confidence: number; box: [number, number, number, number] }>;
  error?: string;
}

@Injectable()
export class RapidResidentService extends PythonResidentService {
  protected readonly scriptName = 'ocr_rapid_resident.py';

  async recognize(req: OcrRequest): Promise<OcrResult> {
    const res = await this.call<RapidResponse>({ image_b64: req.image_b64 });
    if (res.error) throw new Error(`RapidOCR error: ${res.error}`);
    const boxes: OcrBox[] = (res.results ?? []).map((r) => ({
      text: r.text,
      confidence: r.confidence,
      box: r.box,
    }));
    return { boxes, engine: 'rapid' };
  }
}
