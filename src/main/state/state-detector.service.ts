import { Injectable } from '@nestjs/common';
import { existsSync, readFileSync } from 'fs';
import { join } from 'path';
import { load as yamlLoad } from 'js-yaml';
import { GROUPS_DIR } from '../config/paths';
import { GetWindowTextLengthW, GetWindowTextW } from '../../toolkit/window-finder/win32-bindings';
import { ScreenshotService } from '../../toolkit/screenshot/screenshot.service';
import { DoubleOcrService } from '../../toolkit/ocr/double-ocr.service';
import { WindowBindService } from '../window-bind/window-bind.service';

interface OcrRule {
  keywords: string[];
  region?: [number, number, number, number];
  minConfidence?: number;
}

interface StateDefinition {
  name: string;
  ocrRules?: OcrRule[];
  windowTitle?: string;
  anchorVisible?: string;
}

interface StatesDoc {
  states: Record<string, StateDefinition>;
}

@Injectable()
export class StateDetectorService {
  private statesCache = new Map<string, Record<string, StateDefinition>>();

  constructor(
    private readonly screenshot: ScreenshotService,
    private readonly ocr: DoubleOcrService,
    private readonly windowBind: WindowBindService,
  ) {}

  async detect(groupId: string, sessionId: string): Promise<string | null> {
    const states = this.loadStates(groupId);
    if (!Object.keys(states).length) return null;

    const session = this.windowBind.sessions.get(sessionId);
    const hwnd = session?.hwnd ?? undefined;

    const [windowTitle, ocrResult] = await Promise.all([
      Promise.resolve(hwnd ? this.getWindowTitle(hwnd) : ''),
      this.screenshot.capture({ hwnd }).then((r) =>
        this.ocr.recognize({ image_b64: r.pngBase64 }),
      ).catch((err: unknown) => {
        // eslint-disable-next-line no-console
        console.warn(`[StateDetector] OCR failed for session "${sessionId}":`, String(err));
        return null;
      }),
    ]);

    const ocrTexts = ocrResult?.boxes ?? [];

    // State with no ocrRules and no windowTitle acts as catch-all fallback (e.g. wechat "main")
    const fallback = Object.entries(states).find(
      ([, def]) => !def.ocrRules?.length && !def.windowTitle,
    )?.[0] ?? null;

    for (const [stateName, def] of Object.entries(states)) {
      if (def.windowTitle && !windowTitle.includes(def.windowTitle)) continue;

      if (def.ocrRules?.length) {
        const allMatch = def.ocrRules.every((rule) =>
          rule.keywords.every((kw) =>
            ocrTexts.some((box) => box.text.includes(kw)),
          ),
        );
        if (!allMatch) continue;
      } else if (def.windowTitle) {
        // windowTitle matched above, no OCR rules needed
      } else {
        // No rules at all — this is the fallback, skip during primary scan
        continue;
      }

      return stateName;
    }

    if (fallback) return fallback;

    // eslint-disable-next-line no-console
    console.warn(`[StateDetector] no state matched for group="${groupId}" session="${sessionId}"`);
    return null;
  }

  private loadStates(groupId: string): Record<string, StateDefinition> {
    const cached = this.statesCache.get(groupId);
    if (cached) return cached;

    const path = join(GROUPS_DIR, groupId, 'states.yml');
    if (!existsSync(path)) { this.statesCache.set(groupId, {}); return {}; }

    const doc = yamlLoad(readFileSync(path, 'utf8')) as StatesDoc;
    const states = doc.states ?? {};
    this.statesCache.set(groupId, states);
    return states;
  }

  invalidateCache(groupId: string): void {
    this.statesCache.delete(groupId);
  }

  private getWindowTitle(hwnd: bigint): string {
    if (!GetWindowTextLengthW || !GetWindowTextW) return '';
    const len = GetWindowTextLengthW(hwnd) as number;
    if (len <= 0) return '';
    const buf = Buffer.alloc((len + 1) * 2);
    GetWindowTextW(hwnd, buf, len + 1);
    return buf.toString('utf16le').replace(/\0/g, '');
  }
}
