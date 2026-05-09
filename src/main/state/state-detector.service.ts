import { Injectable } from '@nestjs/common';
import { existsSync, readFileSync } from 'fs';
import { join } from 'path';
import { load as yamlLoad } from 'js-yaml';
import { GROUPS_DIR } from '../config/paths';
import { GetWindowTextLengthW, GetWindowTextW } from '../../toolkit/window-finder/win32-bindings';
import { VisualEngineService } from '../../toolkit/visual-engine/visual-engine.service';
import { WindowBindService } from '../window-bind/window-bind.service';
import type { OcrBox } from '../../toolkit/ocr/types';
import type { RegionSignal } from '@shared/anchor-studio-schema';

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
  /** Image regions captured during 框选 recording; all must match for state to be recognised. */
  imageRegions?: RegionSignal[];
}

interface StatesDoc {
  states: Record<string, StateDefinition>;
}

const FULL_KEY = '__full__';

@Injectable()
export class StateDetectorService {
  private statesCache = new Map<string, Record<string, StateDefinition>>();

  constructor(
    private readonly visualEngine: VisualEngineService,
    private readonly windowBind: WindowBindService,
  ) {}

  /**
   * Detect current state from window content.
   *
   * Optimisation: states with framed regions only capture+OCR those regions
   * (smaller image → much faster OCR, no false matches from outside the region).
   * States without a region fall back to full-window OCR.
   */
  async detect(groupId: string, sessionId: string): Promise<string | null> {
    const states = this.loadStates(groupId);
    if (!Object.keys(states).length) return null;

    const session = this.windowBind.sessions.get(sessionId);
    const hwnd = session?.hwnd;
    if (!hwnd) return null;

    const windowTitle = this.getWindowTitle(hwnd);

    // Collect unique capture regions from all state definitions
    const regionMap = this.collectCaptureRegions(states);

    // Capture+OCR each unique region in parallel
    const regionBoxes = new Map<string, OcrBox[]>();
    const tasks: Array<Promise<void>> = [];
    for (const [key, region] of regionMap) {
      tasks.push(
        (async () => {
          if (key === FULL_KEY || !region) {
            regionBoxes.set(key, await this.captureOcrFull(hwnd));
          } else {
            regionBoxes.set(key, await this.captureOcrRegion(hwnd, region));
          }
        })(),
      );
    }

    // Image region checks run in parallel with OCR
    const imageMatched = new Map<string, boolean>();
    const imageTasks: Array<Promise<void>> = [];
    for (const [stateName, def] of Object.entries(states)) {
      if (def.imageRegions?.length) {
        imageTasks.push(
          this.checkImageRegions(hwnd, def.imageRegions).then(ok => {
            imageMatched.set(stateName, ok);
          }),
        );
      }
    }

    await Promise.all([...tasks, ...imageTasks]);

    return this.matchState(states, windowTitle, regionBoxes, imageMatched);
  }

  /**
   * Detect state from pre-computed OCR boxes.
   *
   * Used by captureScenarioContext (which already has full-window OCR results).
   * Per-rule region filtering is applied against the provided boxes.
   */
  detectFromOcrBoxes(groupId: string, sessionId: string, boxes: OcrBox[]): string | null {
    const states = this.loadStates(groupId);
    if (!Object.keys(states).length) return null;
    const session = this.windowBind.sessions.get(sessionId);
    const hwnd = session?.hwnd;
    const windowTitle = hwnd ? this.getWindowTitle(hwnd) : '';
    return this.matchState(states, windowTitle, new Map([[FULL_KEY, boxes]]));
  }

  invalidateCache(groupId: string): void {
    this.statesCache.delete(groupId);
  }

  // ── Matching ────────────────────────────────────────────────────────────

  private matchState(
    states: Record<string, StateDefinition>,
    windowTitle: string,
    regionBoxes: Map<string, OcrBox[]>,
    imageMatched?: Map<string, boolean>,
  ): string | null {
    // States with no detection criteria at all are treated as catch-all fallback.
    const fallback = Object.entries(states).find(
      ([, def]) => !def.ocrRules?.length && !def.windowTitle && !def.imageRegions?.length,
    )?.[0] ?? null;

    for (const [stateName, def] of Object.entries(states)) {
      if (def.windowTitle && !windowTitle.includes(def.windowTitle)) continue;

      // Image regions must ALL match when present (imageMatched is populated by detect())
      if (def.imageRegions?.length && imageMatched && !imageMatched.get(stateName)) continue;

      if (def.ocrRules?.length) {
        const allMatch = def.ocrRules.every((rule) => {
          const boxes = this.boxesForRule(rule, regionBoxes);
          return rule.keywords.every((kw) =>
            boxes.some((box) => box.text.includes(kw)),
          );
        });
        if (!allMatch) continue;
      } else if (def.windowTitle) {
        // windowTitle already matched above
      } else if (def.imageRegions?.length) {
        // image regions already checked above — if we reach here they matched
      } else {
        continue; // no criteria → fallback only
      }

      return stateName;
    }

    if (fallback) return fallback;
    return null;
  }

  // ── Region helpers ──────────────────────────────────────────────────────

  /**
   * Collect (regionKey → region) map from all state definitions.
   *
   * Rules without a region are grouped under FULL_KEY (full-window OCR).
   * Rules with the same region share a single capture+OCR call.
   */
  private collectCaptureRegions(states: Record<string, StateDefinition>): Map<string, [number, number, number, number] | null> {
    const map = new Map<string, [number, number, number, number] | null>();
    for (const def of Object.values(states)) {
      for (const rule of def.ocrRules ?? []) {
        if (rule.region) {
          const key = this.regionKey(rule.region);
          if (!map.has(key)) map.set(key, rule.region);
        } else {
          map.set(FULL_KEY, null);
        }
      }
    }
    // Only add full-window capture when at least one rule lacks a region —
    // otherwise per-region captures are sufficient.
    if (!map.has(FULL_KEY)) {
      const hasNoRegionRule = Object.values(states).some((def) =>
        def.ocrRules?.some((r) => !r.region),
      );
      if (hasNoRegionRule) map.set(FULL_KEY, null);
    }
    return map;
  }

  private regionKey(region: [number, number, number, number]): string {
    return `r${region[0]}_${region[1]}_${region[2]}_${region[3]}`;
  }

  /**
   * Get OCR boxes for a specific rule.
   *
   * If a region-specific capture exists → use it directly (boxes are already
   * constrained to that region). Otherwise filter full-window boxes by region.
   */
  private boxesForRule(rule: OcrRule, regionBoxes: Map<string, OcrBox[]>): OcrBox[] {
    if (rule.region) {
      const key = this.regionKey(rule.region);
      const specific = regionBoxes.get(key);
      if (specific) return specific;
      // No dedicated region capture → filter from full-window
      const full = regionBoxes.get(FULL_KEY);
      if (full) return this.filterBoxesInRegion(full, rule.region);
    }
    return regionBoxes.get(FULL_KEY) ?? [];
  }

  private filterBoxesInRegion(boxes: OcrBox[], region: [number, number, number, number]): OcrBox[] {
    const [rx, ry, rw, rh] = region;
    return boxes.filter((b) => {
      const cx = b.box[0] + b.box[2] / 2;
      const cy = b.box[1] + b.box[3] / 2;
      return cx >= rx && cx <= rx + rw && cy >= ry && cy <= ry + rh;
    });
  }

  // ── Capture + OCR ───────────────────────────────────────────────────────

  private async captureOcrFull(hwnd: bigint): Promise<OcrBox[]> {
    try {
      const result = await this.visualEngine.captureOcr({ hwnd });
      return result.boxes;
    } catch {
      return [];
    }
  }

  private async captureOcrRegion(hwnd: bigint, region: [number, number, number, number]): Promise<OcrBox[]> {
    try {
      const result = await this.visualEngine.captureOcr({
        hwnd,
        region: { x: region[0], y: region[1], w: region[2], h: region[3] },
      });
      return result.boxes;
    } catch {
      return [];
    }
  }

  // ── Image region matching ───────────────────────────────────────────────

  /**
   * Capture each region rect and compare against stored pHash / pixelSamples.
   * Returns true only when ALL regions match.
   */
  private async checkImageRegions(hwnd: bigint, regions: RegionSignal[]): Promise<boolean> {
    for (const region of regions) {
      const { x, y, w, h } = region.rect;
      try {
        const shot = await this.visualEngine.screenshot({ hwnd, x, y, w, h });
        const cmp = await this.visualEngine.compare(shot.pngBase64, {
          storedPHash: region.pHash,
          storedPixelSamples: region.pixelSamples,
        });
        if (!cmp.pHashMatch && !cmp.pixelMatch) return false;
      } catch {
        return false;
      }
    }
    return true;
  }

  // ── Utilities ───────────────────────────────────────────────────────────

  private loadStates(groupId: string): Record<string, StateDefinition> {
    const cached = this.statesCache.get(groupId);
    if (cached) return cached;
    const path = join(GROUPS_DIR, groupId, 'states.yml');
    if (!existsSync(path)) { this.statesCache.set(groupId, {}); return {}; }
    const doc = yamlLoad(readFileSync(path, 'utf8')) as StatesDoc;
    const states = doc.states;
    this.statesCache.set(groupId, states);
    return states;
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
