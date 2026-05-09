import { Injectable } from '@nestjs/common';
import { PythonResidentService, type RpcResponse } from '../python-bridge/python-resident.service';
import type { OcrBox } from '../ocr/types';

export interface LocateRequest {
  hwnd: bigint;
  templateB64?: string;
  ocrText?: string;
  ocrOffset?: [number, number];
  fallbackX: number;
  fallbackY: number;
  ocrRegion?: { x: number; y: number; w: number; h: number };
}

export interface LocateResult {
  x: number;
  y: number;
  method: 'template' | 'ocr' | 'fallback';
  score: number;
}

interface ScreenshotResponse extends RpcResponse {
  png_b64?: string;
}

interface OcrResponse extends RpcResponse {
  boxes: Array<{ text: string; box: number[]; confidence: number }>;
}

interface TemplateMatchResponse extends RpcResponse {
  match: { x: number; y: number; score: number } | null;
}

interface LocateResponse extends RpcResponse {
  x: number;
  y: number;
  method: string;
  score: number;
}

interface ExtractResponse extends RpcResponse {
  pHash?: string;
  pixelSamples?: Array<{ rx: number; ry: number; color: string }>;
}

interface CompareResponse extends RpcResponse {
  pHashMatch?: boolean;
  pHashDistance?: number;
  pixelMatch?: boolean;
  pixelMatchRatio?: number;
}

@Injectable()
export class VisualEngineService extends PythonResidentService {
  protected readonly scriptName = 'visual_engine.py';

  // ── Composite locate (screenshot + template + OCR in one call) ──

  async locate(req: LocateRequest): Promise<LocateResult> {
    const result = await this.call<LocateResponse>({
      cmd: 'locate',
      hwnd_hex: req.hwnd != null ? req.hwnd.toString(16).padStart(16, '0') : '',
      template_b64: req.templateB64 ?? '',
      ocr_text: req.ocrText ?? '',
      ocr_offset: req.ocrOffset ?? null,
      fallback_x: req.fallbackX,
      fallback_y: req.fallbackY,
      ocr_region: req.ocrRegion ?? null,
    });
    if (result.error) throw new Error(`visual_engine locate: ${result.error}`);
    return { x: result.x, y: result.y, method: result.method as LocateResult['method'], score: result.score };
  }

  // ── Screenshot ──

  async screenshot(opts: {
    hwnd?: bigint; x?: number; y?: number; w?: number; h?: number;
  }): Promise<{ pngBase64: string }> {
    const result = await this.call<ScreenshotResponse>({
      cmd: 'screenshot',
      hwnd_hex: opts.hwnd != null ? opts.hwnd.toString(16).padStart(16, '0') : '',
      x: opts.x ?? 0, y: opts.y ?? 0, w: opts.w ?? 0, h: opts.h ?? 0,
    });
    if (result.error || !result.png_b64) throw new Error(`visual_engine screenshot: ${result.error ?? 'no image'}`);
    return { pngBase64: result.png_b64 };
  }

  // ── OCR (capture internally, fast path) ──

  async captureOcr(opts: {
    hwnd: bigint; region?: { x: number; y: number; w: number; h: number };
  }): Promise<{ boxes: OcrBox[] }> {
    const result = await this.call<OcrResponse>({
      cmd: 'ocr',
      hwnd_hex: opts.hwnd.toString(16).padStart(16, '0'),
      region: opts.region ?? null,
    });
    if (result.error) throw new Error(`visual_engine ocr: ${result.error}`);
    return {
      boxes: (result.boxes ?? []).map((b) => ({
        text: b.text,
        box: b.box as [number, number, number, number],
        confidence: b.confidence,
      })),
    };
  }

  // ── OCR on provided image (for dual-engine flow) ──

  async ocrOnImage(imageB64: string): Promise<{ boxes: OcrBox[] }> {
    const result = await this.call<OcrResponse>({
      cmd: 'ocr_image',
      image_b64: imageB64,
    });
    if (result.error) throw new Error(`visual_engine ocr_image: ${result.error}`);
    return {
      boxes: (result.boxes ?? []).map((b) => ({
        text: b.text,
        box: b.box as [number, number, number, number],
        confidence: b.confidence,
      })),
    };
  }

  // ── Template matching ──

  async matchTemplate(
    haystackB64: string, needleB64: string, minScore = 0.85,
  ): Promise<{ x: number; y: number; score: number } | null> {
    const result = await this.call<TemplateMatchResponse>({
      cmd: 'template_match',
      haystack_b64: haystackB64,
      needle_b64: needleB64,
      min_score: minScore,
    });
    if (result.error) return null;
    return result.match ?? null;
  }

  // ── pHash / pixel extract & compare (for anchor studio) ──

  async extract(imageB64: string): Promise<{ pHash?: string; pixelSamples?: Array<{ rx: number; ry: number; color: string }> }> {
    const result = await this.call<ExtractResponse>({ cmd: 'extract', image_b64: imageB64 });
    if (result.error) return {};
    return { pHash: result.pHash, pixelSamples: result.pixelSamples };
  }

  async compare(
    imageB64: string,
    opts: { storedPHash?: string; storedPixelSamples?: Array<{ rx: number; ry: number; color: string }> },
  ): Promise<{ pHashMatch?: boolean; pixelMatch?: boolean }> {
    try {
      const result = await this.call<CompareResponse>({
        cmd: 'compare',
        image_b64: imageB64,
        stored_phash: opts.storedPHash,
        stored_pixel_samples: opts.storedPixelSamples,
      });
      if (result.error) return {};
      return { pHashMatch: result.pHashMatch, pixelMatch: result.pixelMatch };
    } catch {
      return {};
    }
  }
}
