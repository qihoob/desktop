import { Injectable } from '@nestjs/common';
import { PythonResidentService } from '../python-bridge/python-resident.service';

export interface AsrResult {
  text: string;
  language?: string;
  confidence?: number;
}

interface AsrResponse {
  id: number;
  text: string;
  language?: string;
  confidence?: number;
  error?: string;
}

@Injectable()
export class AsrService extends PythonResidentService {
  protected readonly scriptName = 'asr_whisper_resident.py';
  private available = false;

  async selfTest(): Promise<boolean> {
    try {
      const res = await this.call<AsrResponse & { available?: boolean }>({ action: 'selftest' });
      this.available = !res.error && !!res.available;
    } catch {
      this.available = false;
    }
    return this.available;
  }

  get isAvailable(): boolean { return this.available; }

  async transcribe(audioBase64: string, language?: string): Promise<AsrResult> {
    if (!this.available) throw new Error('ASR not available — run selfTest() first or install openai-whisper');
    const res = await this.call<AsrResponse>({ audio_b64: audioBase64, language });
    if (res.error) throw new Error(`ASR error: ${res.error}`);
    return { text: res.text, language: res.language, confidence: res.confidence };
  }
}
