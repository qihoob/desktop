import { Injectable } from '@nestjs/common';
import { PythonResidentService } from '../python-bridge/python-resident.service';

export interface ScreenshotRequest {
  hwnd?: bigint;
  x?: number;
  y?: number;
  w?: number;
  h?: number;
}

export interface ScreenshotResult {
  pngBase64: string;
}

interface ScreenshotResponse {
  id: number;
  png_b64: string | null;
  error?: string;
}

@Injectable()
export class ScreenshotService extends PythonResidentService {
  protected readonly scriptName = 'screenshot_mss.py';

  async capture(req: ScreenshotRequest = {}): Promise<ScreenshotResult> {
    const hwndHex = req.hwnd != null ? req.hwnd.toString(16).padStart(16, '0') : '';
    const res = await this.call<ScreenshotResponse>({
      hwnd_hex: hwndHex,
      x: req.x ?? 0,
      y: req.y ?? 0,
      w: req.w ?? 0,
      h: req.h ?? 0,
    });
    if (res.error || !res.png_b64) throw new Error(`Screenshot failed: ${res.error}`);
    return { pngBase64: res.png_b64 };
  }
}
