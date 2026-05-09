import { Injectable } from '@nestjs/common';
import { readFileSync } from 'fs';
import { DoubleOcrService } from '../../toolkit/ocr/double-ocr.service';
import { VisualEngineService } from '../../toolkit/visual-engine/visual-engine.service';
import { CoordinateMapService } from '../../toolkit/coordinate-map/coordinate-map.service';
import { WebContentsAdapterService } from '../../toolkit/web-contents-adapter/web-contents-adapter.service';
import { LockService } from '../window-bind/lock.service';
import { StateDetectorService } from '../state/state-detector.service';
import type { AnchorDef } from '../../toolkit/coordinate-map/types';
import type { OcrBox } from '../../toolkit/ocr/types';
import { PackResolverService, type AtomDef, type AtomScenarioDef, type PackStep, type StepCondition } from '../resolver/pack-resolver.service';
import type { RateLimit } from '@shared/anchor-studio-schema';
import { humanDelay } from './human-delay';
import { sleep, AbortError } from '../utils/sleep';
import { hashScreenshot } from './loop-executor';
import { CheckpointService } from './checkpoint.service';

// Dimensions of the OCR region used to verify pasted text (centered on anchor).
const PASTE_VERIFY_HALF_W = 200;  // px — covers typical single-line input width
const PASTE_VERIFY_HALF_H = 20;   // px — single text line height

function interpolate(text: string, vars: Record<string, string>): string {
  return text.replace(/\{([\w.一-鿿]+)\}/g, (_, k: string) => k in vars ? vars[k] : `{${k}}`);
}

function anchorCenter(anchor: AnchorDef): [number, number] {
  return [(anchor.x ?? 0) + (anchor.w ?? 0) / 2, (anchor.y ?? 0) + (anchor.h ?? 0) / 2];
}

export interface ExecTraceEvent {
  type: 'atom_selected' | 'step_started' | 'step_done' | 'step_error' | 'pack_done';
  atomId?: string;
  scenarioId?: string;
  scenarioName?: string;
  score?: number;
  stepId?: string;
  stepType?: string;
  stepLabel?: string;
  /** Human-readable description of what this step does (coordinates, OCR text, input value, etc.) */
  detail?: string;
  error?: string;
  /** Absolute path to the debug screenshot saved on step failure (PRD §5.5). */
  screenshotPath?: string;
  /** Completion stats emitted with pack_done event. */
  totalSteps?: number;
  elapsedMs?: number;
}

export interface TraceOverlay {
  open: (name: string, steps: Array<{ id: string; type: string; label: string }>, sessionId?: string) => void;
  send: (event: ExecTraceEvent) => void;
  close: () => void;
}

export interface AtomMatchResult {
  scenarioId: string;
  scenarioName: string;
  score: number;
  selected?: boolean;
}

export interface ScenarioValidationResult {
  scenarioId: string;
  scenarioName: string;
  score: number;
  stateCheck?: { expected: string; actual: string | null; matched: boolean };
  titleCheck?: { expected: string; actual: string; matched: boolean };
  topLevelKeywords: Array<{ kw: string; found: boolean }>;
  regionResults: Array<{ regionIdx: number; keywords: Array<{ kw: string; found: boolean }>; allMatched: boolean }>;
}

export interface AtomSelectFailure {
  atomId: string;
  scores: AtomMatchResult[];
}

const PROGRAMMATIC_SCENARIO_ID = '__programmatic__';

interface RateEntry {
  lastRunAt: number;
  dailyCount: number;
  dailyResetAt: number;
}

class AtomRateLimiter {
  private readonly entries = new Map<string, RateEntry>();

  check(atomId: string, rateLimit: RateLimit): void {
    const now = Date.now();
    let entry = this.entries.get(atomId);
    if (entry && entry.dailyResetAt <= now) {
      entry = { lastRunAt: entry.lastRunAt, dailyCount: 0, dailyResetAt: this.nextMidnight() };
      this.entries.set(atomId, entry);
    }
    if (entry) {
      if (rateLimit.minIntervalMs > 0) {
        const elapsed = now - entry.lastRunAt;
        if (elapsed < rateLimit.minIntervalMs) {
          const waitMs = rateLimit.minIntervalMs - elapsed;
          throw new Error(`Rate limit: atom "${atomId}" cooldown ${String(waitMs)}ms remaining`);
        }
      }
      if (rateLimit.dailyCap !== undefined && entry.dailyCount >= rateLimit.dailyCap) {
        throw new Error(`Rate limit: atom "${atomId}" daily cap of ${String(rateLimit.dailyCap)} reached`);
      }
    }
  }

  record(atomId: string): void {
    const now = Date.now();
    const entry = this.entries.get(atomId);
    this.entries.set(atomId, {
      lastRunAt: now,
      dailyCount: (entry?.dailyCount ?? 0) + 1,
      dailyResetAt: entry?.dailyResetAt ?? this.nextMidnight(),
    });
  }

  private nextMidnight(): number {
    const d = new Date();
    d.setHours(24, 0, 0, 0);
    return d.getTime();
  }
}

export interface ExecContext {
  sessionId: string;
  groupId: string;
  currentState: string;
  variables: Record<string, string>;
  /** Per-step text overrides provided at run time (stepId → text). Takes precedence over step.text. */
  stepTextOverrides?: Record<string, string>;
  abortSignal: AbortSignal;
  isPaused?: () => boolean;
  breakRequested?: boolean;
  returnValue?: string;
  onTrace?: (event: ExecTraceEvent) => void;
  /** Skip OCR/template anchor resolution — use recorded base coordinates directly (for trace preview). */
  skipAnchorResolution?: boolean;
  /** Trial run: keep scenario/state detection but skip per-step anchor OCR refinement, paste verify, delays. */
  trialMode?: boolean;
}

@Injectable()
export class StepExecutorService {
  private readonly rateLimiter = new AtomRateLimiter();
  private lastSelectFailure: AtomSelectFailure | null = null;
  private visualEngine: VisualEngineService | null = null;
  private hideExecOverlayFn: (() => void) | null = null;
  private restoreExecOverlayFn: (() => void) | null = null;

  constructor(
    private readonly ocr: DoubleOcrService,
    private readonly coordMap: CoordinateMapService,
    private readonly webAdapter: WebContentsAdapterService,
    private readonly lock: LockService,
    private readonly stateDetector: StateDetectorService,
    private readonly resolver: PackResolverService,
    private readonly checkpoint: CheckpointService,
  ) {}

  setVisualEngine(svc: VisualEngineService): void {
    this.visualEngine = svc;
  }

  /** Wire exec-trace overlay hide/restore so visual-engine captures are uncontaminated. */
  setExecOverlayHooks(hide: () => void, restore: () => void): void {
    this.hideExecOverlayFn = hide;
    this.restoreExecOverlayFn = restore;
  }

  async execute(step: PackStep, ctx: ExecContext, depth = 0): Promise<void> {
    if (ctx.abortSignal.aborted) throw new AbortError();
    if (depth > 20) throw new Error('Pack step recursion depth limit exceeded');
    if (ctx.breakRequested || ctx.returnValue !== undefined) return;

    while (ctx.isPaused?.()) {
      // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
      if (ctx.abortSignal.aborted) throw new AbortError();
      await sleep(200);
    }

    switch (step.type) {
      case 'click':               return this.execClick(step, ctx);
      case 'input':               return this.execInput(step, ctx);
      case 'scroll':              return this.execScroll(step, ctx);
      case 'pressKey':            return this.execPressKey(step, ctx);
      case 'waitForState':        return this.execWaitForState(step, ctx);
      case 'waitForAnchor':       return this.execWaitForAnchor(step, ctx);
      case 'delay':               return sleep(step.delayMs ?? 1000);
      case 'if':                  return this.execIf(step, ctx, depth);
      case 'callAtom':            return this.execCallAtom(step, ctx, depth);
      case 'wait':                return this.execWait(step, ctx);
      case 'assertState':         return this.execAssertState(step, ctx);
      case 'ocrSearch':           return this.execOcrSearch(step, ctx);
      case 'ocrExtract':          return this.execOcrExtract(step, ctx);
      case 'loop':                return this.execLoop(step, ctx, depth);
      case 'break':               ctx.breakRequested = true; return;
      case 'return':              ctx.returnValue = step.value ?? step.text ?? ''; return;
      case 'setVar':              { this.execSetVar(step, ctx); return; }
      case 'findTemplate':        return this.execFindTemplate(step, ctx);
      case 'clickAt':             return this.execClickAt(step, ctx);
      case 'extractContactCard':  return this.execExtractContactCard(step, ctx);
      case 'apiCall':             return this.execApiCall(step, ctx);
      case 'captureScreenshot':   return this.execCaptureScreenshot(step, ctx);
      case 'checkpointCheck':     { this.execCheckpointCheck(step, ctx); return; }
      case 'checkpointMark':      { this.execCheckpointMark(step, ctx); return; }
      case 'checkpointClear':     { this.execCheckpointClear(step, ctx); return; }
      default: throw new Error(`Unknown step type: ${step.type as string}`);
    }
  }

  /** Build a human-readable action description for a step — shown in the trace overlay. */
  private buildStepDetail(step: PackStep, ctx: ExecContext): string {
    switch (step.type) {
      case 'click':
      case 'scroll': {
        const anchor = this.coordMap.getAnchor(ctx.groupId, ctx.currentState, step.anchorId ?? '');
        if (!anchor) return `锚点不存在: ${step.anchorId ?? ''}`;
        const cx = anchor.type === 'Point' ? anchor.x : Math.round((anchor.x ?? 0) + (anchor.w ?? 0) / 2);
        const cy = anchor.type === 'Point' ? anchor.y : Math.round((anchor.y ?? 0) + (anchor.h ?? 0) / 2);
        if (step.type === 'scroll') {
          return `向${step.direction === 'up' ? '上' : '下'}滚动 ${String(step.amount ?? 1)} 格 @ (${String(cx)}, ${String(cy)})`;
        }
        const btn = step.button === 'right' ? '右键' : step.count === 2 ? '双击' : '点击';
        const ocr = anchor.verifyText ? ` · OCR「${anchor.verifyText}」` : '';
        return `${btn} (${String(cx)}, ${String(cy)})${ocr}`;
      }
      case 'input': {
        const txt = step.text ?? '';
        return `输入「${txt.length > 40 ? txt.slice(0, 40) + '…' : txt}」`;
      }
      case 'pressKey':
        return `按键 ${step.key ?? ''}`;
      case 'delay':
        return `等待 ${String(step.delayMs ?? 1000)} ms`;
      case 'waitForState':
        return `等待状态「${step.stateId ?? ''}」`;
      case 'callAtom':
        return `调用多状态 ${step.atomId ?? ''}`;
      case 'ocrSearch':
        return `OCR搜索「${step.query ?? ''}」`;
      case 'ocrExtract':
        return `OCR提取 → ${step.variable ?? ''}`;
      case 'captureScreenshot': {
        const captureVar = step.variable ?? step.resultVar ?? '';
        const region = step.region ? ` (${String(step.region.x)},${String(step.region.y)} ${String(step.region.w)}×${String(step.region.h)})` : ' 全屏';
        return `截图${region} → ${captureVar}`;
      }
      default:
        return '';
    }
  }

  private requireAnchor(groupId: string, state: string, anchorId: string): AnchorDef {
    const anchor = this.coordMap.getAnchor(groupId, state, anchorId);
    if (!anchor) throw new Error(`Anchor not found: group="${groupId}" state="${state}" anchorId="${anchorId}"`);
    return anchor;
  }

  private async execClick(step: PackStep, ctx: ExecContext): Promise<void> {
    const anchor = this.requireAnchor(ctx.groupId, ctx.currentState, step.anchorId ?? '');

    if (anchor.type === 'DomElement') {
      await this.webAdapter.domClick(ctx.sessionId, anchor.selector ?? '');
      return;
    }

    const basePoint = anchor.type === 'Point' && anchor.x !== undefined && anchor.y !== undefined
      ? { x: anchor.x, y: anchor.y }
      : anchor.w !== undefined ? { x: anchorCenter(anchor)[0], y: anchorCenter(anchor)[1] } : null;

    if (!basePoint) return;

    // basePoint is already client-relative (stored as windowRect during recording)
    const baseClient = basePoint;
    let point = baseClient;

    // eslint-disable-next-line no-console
    console.log(
      `[execClick] anchor=${step.anchorId ?? ''} ` +
      `baseClient=(${String(baseClient.x)},${String(baseClient.y)}) [client-rel] ` +
      `tpl=${String(Boolean(anchor.imageTemplateB64 || anchor.templateFile))} ocr=${String(Boolean(anchor.verifyText))}`,
    );

    if (ctx.skipAnchorResolution) {
      if (step.button === 'right') {
        await this.lock.rightClick(ctx.sessionId, point);
      } else if (step.count === 2) {
        await this.lock.doubleClick(ctx.sessionId, point);
      } else {
        await this.lock.click(ctx.sessionId, point);
      }
      return;
    }

    // Use unified visual engine: one IPC call handles screenshot + template + OCR.
    // ocrRegion constrains both the mss capture and the OCR search to a 400×400 window
    // centered on the recorded click point — matching the area used during augmentClickStep.
    // Hiding the exec overlay before capture prevents the trace window (always-on-top) from
    // contaminating the haystack image and producing false template/OCR matches.
    const tplB64 = this.anchorTemplateB64(anchor);
    const hasTpl = Boolean(tplB64);
    const hasOcr = Boolean(anchor.verifyText);
    if (this.visualEngine && (hasTpl || hasOcr)) {
      this.hideExecOverlayFn?.();
      // Allow GPU compositor to flush the hide before mss captures the screen.
      await new Promise<void>(r => setTimeout(r, 40));
      try {
        const session = this.lock.getSession(ctx.sessionId);
        if (session) {
          const regionX = Math.max(0, baseClient.x - 200);
          const regionY = Math.max(0, baseClient.y - 200);
          const result = await this.visualEngine.locate({
            hwnd: session.hwnd,
            templateB64: tplB64,
            ocrText: anchor.verifyText,
            ocrOffset: anchor.ocrOffset,
            fallbackX: baseClient.x,
            fallbackY: baseClient.y,
            ocrRegion: {
              x: regionX,
              y: regionY,
              w: 400,
              h: 400,
            },
          });
          // eslint-disable-next-line no-console
          console.log(`[execClick] anchor=${step.anchorId ?? ''} method=${result.method} result=(${String(result.x)},${String(result.y)}) recorded=(${String(baseClient.x)},${String(baseClient.y)}) offset=(${String(result.x - baseClient.x)},${String(result.y - baseClient.y)}) tpl=${String(hasTpl)} ocr=${String(hasOcr)} score=${String(result.score)}`);
          if (result.method !== 'fallback') {
            point = { x: result.x, y: result.y };
          } else {
            // All three locate levels (NCC → OCR → template OCR) failed.
            // Degrade to recorded coordinates — better than aborting the pack.
            // Consistent with execInput/execScroll which also use saved coords on fallback.
            // eslint-disable-next-line no-console
            console.warn(`[execClick] visual locate fallback for anchor="${step.anchorId ?? ''}", using saved coords (${String(baseClient.x)},${String(baseClient.y)}) tpl=${String(hasTpl)} ocr=${String(hasOcr)}`);
          }
        }
      } catch (err) {
        throw new Error(
          `视觉定位异常: 锚点="${step.anchorId ?? ''}" ${(err as Error).message ?? String(err)}`
        );
      } finally {
        this.restoreExecOverlayFn?.();
      }
    } else {
      // eslint-disable-next-line no-console
      console.log(`[execClick] anchor=${step.anchorId ?? ''} NO visual data — using baseClient (${String(baseClient.x)},${String(baseClient.y)})`);
    }

    // point is client-relative — lock.click → windowToScreen(ClientToScreen) → mouse_event
    // eslint-disable-next-line no-console
    console.log(
      `[execClick] final point=(${String(point.x)},${String(point.y)}) [client-rel] ` +
      `button=${step.button ?? 'left'} count=${step.count ?? 1}`,
    );
    if (step.button === 'right') {
      await this.lock.rightClick(ctx.sessionId, point);
    } else if (step.count === 2) {
      await this.lock.doubleClick(ctx.sessionId, point);
    } else {
      await this.lock.click(ctx.sessionId, point);
    }
  }

  /** Resolve the template base64 from an anchor — prefers templateFile (PNG file) over imageTemplateB64. */
  private anchorTemplateB64(anchor: AnchorDef): string | undefined {
    if (anchor.templateFile) {
      try {
        return readFileSync(anchor.templateFile).toString('base64');
      } catch {
        // Fall through to inline base64
      }
    }
    return anchor.imageTemplateB64;
  }

  async resolveTemplatePoint(
    sessionId: string,
    templateB64: string,
    ocrText?: string,
  ): Promise<{ x: number; y: number } | null> {
    if (!this.visualEngine) return null;
    try {
      const session = this.lock.getSession(sessionId);
      if (!session) return null;
      const result = await this.visualEngine.locate({
        hwnd: session.hwnd,
        templateB64,
        ocrText,
        fallbackX: 0, fallbackY: 0,
      });
      return result.method !== 'fallback' ? { x: result.x, y: result.y } : null;
    } catch {
      return null;
    }
  }

  private async execInput(step: PackStep, ctx: ExecContext): Promise<void> {
    const anchor = this.requireAnchor(ctx.groupId, ctx.currentState, step.anchorId ?? '');
    const rawText = ctx.stepTextOverrides?.[step.id] ?? step.text ?? '';
    const text = interpolate(rawText, ctx.variables);

    if (anchor.type === 'DomElement') {
      await this.webAdapter.domInput(ctx.sessionId, anchor.selector ?? '', text, step.clearFirst);
      return;
    }

    const [cx, cy] = anchorCenter(anchor);
    // anchorCenter coords are already client-relative (stored as windowRect during recording)
    const baseClient = { x: cx, y: cy };
    let inputPt = baseClient;

    const inputTplB64 = this.anchorTemplateB64(anchor);
    if (!ctx.skipAnchorResolution && this.visualEngine && (inputTplB64 || anchor.verifyText)) {
      this.hideExecOverlayFn?.();
      await new Promise<void>(r => setTimeout(r, 40));
      try {
        const session = this.lock.getSession(ctx.sessionId);
        if (session) {
          const r = await this.visualEngine.locate({
            hwnd: session.hwnd,
            templateB64: inputTplB64,
            ocrText: anchor.verifyText,
            ocrOffset: anchor.ocrOffset,
            fallbackX: baseClient.x, fallbackY: baseClient.y,
            // Input bar templates can span the full window width — omit ocrRegion so
            // the capture is the full client area; a small crop would exclude wide needles.
            // Keep a generous region only when verifyText drives OCR (to avoid false matches).
            ocrRegion: anchor.verifyText ? {
              x: baseClient.x - 200,
              y: baseClient.y - 200,
              w: 400,
              h: 400,
            } : undefined,
          });
          if (r.method !== 'fallback') {
            inputPt = { x: r.x, y: r.y };
          } else {
            // Template/OCR failed (e.g. field has text, appearance changed).
            // Input fields are large fixed targets — degrade to saved anchor coordinates.
            // eslint-disable-next-line no-console
            console.warn(`[execInput] visual locate fallback for anchor="${step.anchorId ?? ''}", using saved coords (${String(baseClient.x)},${String(baseClient.y)})`);
          }
        }
      } finally {
        this.restoreExecOverlayFn?.();
      }
    }

    // inputPt is client-relative — lock.input → click(windowToScreen) → pasteText
    await this.lock.input(ctx.sessionId, inputPt, text, step.clearFirst);

    if (text.length > 0 && !ctx.skipAnchorResolution && !ctx.trialMode) {
      await this.verifyPastedText(ctx.sessionId, text, inputPt.x, inputPt.y);
    }
  }

  private async verifyPastedText(sessionId: string, expected: string, cx: number, cy: number): Promise<void> {
    const region = { x: cx - PASTE_VERIFY_HALF_W, y: cy - PASTE_VERIFY_HALF_H, w: PASTE_VERIFY_HALF_W * 2, h: PASTE_VERIFY_HALF_H * 2 };
    await sleep(80);
    let ocrText = '';
    if (this.visualEngine) {
      const session = this.lock.getSession(sessionId);
      if (session) {
        try {
          const result = await this.visualEngine.captureOcr({ hwnd: session.hwnd, region });
          ocrText = result.boxes.map((b) => b.text).join(' ');
        } catch { /* fall through to legacy path */ }
      }
    }
    if (!ocrText) {
      ocrText = await this.captureOcrText(sessionId, region).catch(() => '');
    }
    if (!ocrText.includes(expected) && !this.fuzzyMatch(expected, ocrText)) {
      // eslint-disable-next-line no-console
      console.warn(`[verifyPaste] text not confirmed in input field, expected="${expected.slice(0, 30)}" got="${ocrText.slice(0, 30)}"`);
    }
  }

  private fuzzyMatch(expected: string, actual: string): boolean {
    const clean = (s: string): string => s.replace(/[\s\n\r\t]/g, '');
    const e = clean(expected);
    const a = clean(actual);
    if (a.includes(e)) return true;
    if (e.length <= 6) return false;
    const aSet = new Set(a);
    let matches = 0;
    for (const ch of e) {
      if (aSet.has(ch)) matches++;
    }
    return matches / e.length > 0.8;
  }

  private async execScroll(step: PackStep, ctx: ExecContext): Promise<void> {
    const anchor = this.requireAnchor(ctx.groupId, ctx.currentState, step.anchorId ?? '');

    if (anchor.type === 'DomElement') {
      const px = (step.amount ?? 3) * 300 * (step.direction === 'up' ? -1 : 1);
      await this.webAdapter.evalJs(ctx.sessionId,
        `document.querySelector(${JSON.stringify(anchor.selector)})?.scrollBy(0, ${String(px)})`);
      return;
    }

    const [cx, cy] = anchorCenter(anchor);
    // anchorCenter coords are already client-relative (stored as windowRect during recording)
    const baseClient = { x: cx, y: cy };
    let scrollPt = baseClient;

    const scrollTplB64 = this.anchorTemplateB64(anchor);
    if (!ctx.skipAnchorResolution && this.visualEngine && (scrollTplB64 || anchor.verifyText)) {
      this.hideExecOverlayFn?.();
      await new Promise<void>(r => setTimeout(r, 40));
      try {
        const session = this.lock.getSession(ctx.sessionId);
        if (session) {
          const r = await this.visualEngine.locate({
            hwnd: session.hwnd,
            templateB64: scrollTplB64,
            ocrText: anchor.verifyText,
            ocrOffset: anchor.ocrOffset,
            fallbackX: baseClient.x, fallbackY: baseClient.y,
            ocrRegion: anchor.verifyText ? {
              x: baseClient.x - 200,
              y: baseClient.y - 200,
              w: 400,
              h: 400,
            } : undefined,
          });
          if (r.method !== 'fallback') {
            scrollPt = { x: r.x, y: r.y };
          } else {
            // eslint-disable-next-line no-console
            console.warn(`[execScroll] visual locate fallback for anchor="${step.anchorId ?? ''}", using saved coords (${String(baseClient.x)},${String(baseClient.y)})`);
          }
        }
      } finally {
        this.restoreExecOverlayFn?.();
      }
    }

    await this.lock.scroll(ctx.sessionId, scrollPt, step.direction ?? 'down', step.amount ?? 3);
  }

  private async execPressKey(step: PackStep, ctx: ExecContext): Promise<void> {
    await this.lock.pressKey(ctx.sessionId, step.key ?? 'Enter');
  }

  private async execWaitForState(step: PackStep, ctx: ExecContext): Promise<void> {
    const target = step.stateId ?? '';
    // In trace mode OCR is unavailable; trust the action and advance state optimistically.
    if (ctx.skipAnchorResolution) { ctx.currentState = target; return; }

    const timeout = step.timeoutMs ?? 10000;
    const deadline = Date.now() + timeout;
    let pollCount = 0;

    while (Date.now() < deadline) {
      if (ctx.abortSignal.aborted) throw new AbortError();
      const current = await this.stateDetector.detect(ctx.groupId, ctx.sessionId);
      if (current === target) {
        ctx.currentState = target;
        return;
      }
      // Adaptive polling: start fast (150ms), back off after several misses.
      const interval = pollCount < 3 ? 150 : pollCount < 8 ? 300 : 500;
      pollCount++;
      await sleep(interval);
    }

    throw new Error(`Timeout waiting for state "${target}"`);
  }

  private async execWaitForAnchor(step: PackStep, ctx: ExecContext): Promise<void> {
    if (ctx.skipAnchorResolution) return;
    const anchorId = step.anchorId ?? '';
    const timeout = step.timeoutMs ?? 5000;
    const deadline = Date.now() + timeout;

    const anchor = this.coordMap.getAnchor(ctx.groupId, ctx.currentState, anchorId);

    if (anchor?.type === 'DomElement') {
      let pollCount = 0;
      while (Date.now() < deadline) {
        if (ctx.abortSignal.aborted) throw new AbortError();
        const found = await this.webAdapter.evalJs<boolean>(
          ctx.sessionId,
          `!!document.querySelector(${JSON.stringify(anchor.selector)})`,
        );
        if (found) return;
        const interval = pollCount < 3 ? 100 : pollCount < 8 ? 200 : 300;
        pollCount++;
        await sleep(interval);
      }
      throw new Error(`Timeout waiting for DOM anchor "${anchorId}"`);
    }

    const verifyText = anchor?.ocr_hint;

    let pollCount = 0;
    while (Date.now() < deadline) {
      if (ctx.abortSignal.aborted) throw new AbortError();
      if (verifyText) {
        const allText = await this.captureOcrText(ctx.sessionId);
        if (allText.includes(verifyText)) return;
      } else {
        return;
      }
      const interval = pollCount < 3 ? 150 : pollCount < 8 ? 300 : 500;
      pollCount++;
      await sleep(interval);
    }

    throw new Error(`Timeout waiting for anchor "${anchorId}"`);
  }

  private async captureOcrBoxes(sessionId: string, region?: { x: number; y: number; w: number; h: number }): Promise<OcrBox[]> {
    // Fast path: visual engine captures + OCR in one IPC call
    if (this.visualEngine) {
      try {
        const session = this.lock.getSession(sessionId);
        if (session) {
          const result = await this.visualEngine.captureOcr({
            hwnd: session.hwnd,
            region: region ? { x: region.x, y: region.y, w: region.w, h: region.h } : undefined,
          });
          return result.boxes;
        }
      } catch { /* fall through to dual-engine path */ }
    }
    // Legacy dual-engine path
    const shot = await this.lock.captureWindow(sessionId, region ? {
      x: region.x, y: region.y, width: region.w, height: region.h,
    } : undefined);
    const result = await this.ocr.recognize({ image_b64: shot.pngBase64 });
    return result.boxes;
  }

  private async captureOcrText(sessionId: string, region?: { x: number; y: number; w: number; h: number }): Promise<string> {
    const boxes = await this.captureOcrBoxes(sessionId, region);
    return boxes.map((b) => b.text).join(' ');
  }

  /** Dual-engine OCR for steps that need highest accuracy (ocrSearch, ocrExtract). */
  private async captureOcrBoxesDual(sessionId: string, region?: { x: number; y: number; w: number; h: number }): Promise<OcrBox[]> {
    const shot = await this.lock.captureWindow(sessionId, region ? {
      x: region.x, y: region.y, width: region.w, height: region.h,
    } : undefined);
    const result = await this.ocr.recognize({ image_b64: shot.pngBase64 });
    return result.boxes;
  }

  private async execIf(step: PackStep, ctx: ExecContext, depth: number): Promise<void> {
    if (!step.condition) throw new Error(`'if' step "${step.id}" missing condition`);
    const branch = await this.evalCondition(step.condition, ctx) ? step.then : step.else;
    for (const s of branch ?? []) {
      await this.execute(s, ctx, depth + 1);
      if (ctx.breakRequested || ctx.returnValue !== undefined) break;
    }
  }

  private async execCallAtom(step: PackStep, ctx: ExecContext, depth: number): Promise<void> {
    const atomId = step.atomId ?? step.value;
    if (!atomId) throw new Error(`'callAtom' step "${step.id}" missing atomId`);
    const atom = this.resolver.resolveAtom(ctx.groupId, atomId);
    if (!atom) throw new Error(`Atom not found: ${atomId}`);
    await this.runAtom(atom, step.scenarioId, ctx, depth);
  }

  private async execWait(step: PackStep, ctx: ExecContext): Promise<void> {
    const timeout = step.timeoutMs ?? step.delayMs ?? 5000;
    const pollMs = step.pollMs ?? 300;
    if (!step.condition || ctx.skipAnchorResolution) {
      await sleep(ctx.skipAnchorResolution ? 0 : timeout);
      return;
    }
    const deadline = Date.now() + timeout;
    while (Date.now() < deadline) {
      if (ctx.abortSignal.aborted) throw new AbortError();
      if (await this.evalCondition(step.condition, ctx)) return;
      await sleep(pollMs);
    }
    throw new Error(`Timeout waiting for condition in step "${step.id}"`);
  }

  private async execAssertState(step: PackStep, ctx: ExecContext): Promise<void> {
    const expected = step.stateId ?? step.value;
    if (!expected) throw new Error(`'assertState' step "${step.id}" missing stateId`);
    const current = await this.stateDetector.detect(ctx.groupId, ctx.sessionId);
    if (current !== expected) {
      throw new Error(`Expected state "${expected}", got "${current ?? ''}"`);
    }
    ctx.currentState = expected;
  }

  private async execOcrSearch(step: PackStep, ctx: ExecContext): Promise<void> {
    const query = interpolate(step.query ?? step.text ?? step.value ?? '', ctx.variables).trim();
    if (!query) throw new Error(`'ocrSearch' step "${step.id}" missing query`);
    const boxes = await this.captureOcrBoxesDual(ctx.sessionId, step.region);
    const matches = boxes.filter((box) => box.text.includes(query));
    const match = matches[step.matchIndex ?? 0] as OcrBox | undefined;
    if (!match) throw new Error(`OCR search did not find "${query}"`);
    if (step.variable) ctx.variables[step.variable] = match.text;
  }

  private async execOcrExtract(step: PackStep, ctx: ExecContext): Promise<void> {
    const variable = step.variable ?? step.value;
    if (!variable) throw new Error(`'ocrExtract' step "${step.id}" missing variable`);
    const boxes = await this.captureOcrBoxesDual(ctx.sessionId, step.region);
    ctx.variables[variable] = boxes.map((b) => b.text).join(' ').trim();
  }

  private async execLoop(step: PackStep, ctx: ExecContext, depth: number): Promise<void> {
    const until = step.until;
    const hasUntil = until !== undefined;
    const maxIter = hasUntil
      ? (step.maxIterations ?? 1000)
      : Math.max(1, step.times ?? 1);

    // Screenshot hash used for scroll_unchanged detection — more reliable than OCR text
    // comparison because it catches layout changes that produce identical word sets.
    let prevScrollHash = '';

    for (let index = 0; index < maxIter; index += 1) {
      if (ctx.abortSignal.aborted) return;

      if (until === 'scroll_unchanged') {
        try {
          const shot = await this.lock.captureWindow(ctx.sessionId);
          prevScrollHash = hashScreenshot(shot.pngBase64);
        } catch { /* best effort — if capture fails, keep previous hash */ }
      }

      ctx.variables['loop.index'] = String(index);

      for (const child of step.steps ?? []) {
        await this.execute(child, ctx, depth + 1);
        if (ctx.returnValue !== undefined) return;
        if (ctx.breakRequested) {
          ctx.breakRequested = false;
          return;
        }
      }

      if (hasUntil) {
        if (until === 'scroll_unchanged') {
          try {
            const shot = await this.lock.captureWindow(ctx.sessionId);
            const currHash = hashScreenshot(shot.pngBase64);
            if (currHash === prevScrollHash) break;
            prevScrollHash = currHash;
          } catch { /* best effort */ }
        } else {
          const done = await this.evalCondition({ expect: until }, ctx);
          if (done) break;
        }
      }
    }
  }

  private execCheckpointCheck(step: PackStep, ctx: ExecContext): void {
    const runId = interpolate(step.checkpointId ?? '', ctx.variables);
    const key = interpolate(step.checkpointKey ?? ctx.variables['loop.itemKey'] ?? '', ctx.variables);
    const resultVar = step.resultVar ?? 'checkpoint.done';
    ctx.variables[resultVar] = this.checkpoint.isDone(runId, key) ? 'true' : 'false';
  }

  private execCheckpointMark(step: PackStep, ctx: ExecContext): void {
    const runId = interpolate(step.checkpointId ?? '', ctx.variables);
    const key = interpolate(step.checkpointKey ?? ctx.variables['loop.itemKey'] ?? '', ctx.variables);
    this.checkpoint.markDone(runId, key);
  }

  private execCheckpointClear(step: PackStep, ctx: ExecContext): void {
    const runId = interpolate(step.checkpointId ?? '', ctx.variables);
    if (runId) this.checkpoint.clearRun(runId);
  }

  private async execFindTemplate(step: PackStep, ctx: ExecContext): Promise<void> {
    const tpl = step.templateB64 ?? '';
    const varName = step.variable ?? step.value;
    const pt = tpl ? await this.resolveTemplatePoint(ctx.sessionId, tpl) : null;
    if (varName) {
      if (pt) {
        ctx.variables[varName] = JSON.stringify(pt);
      } else {
        delete ctx.variables[varName];
      }
    }
  }

  private async execClickAt(step: PackStep, ctx: ExecContext): Promise<void> {
    const varData = ctx.variables[step.fromVar ?? ''];
    if (!varData) return;
    let pt: { x: number; y: number };
    try { pt = JSON.parse(varData) as { x: number; y: number }; } catch { return; }
    const tx = Math.round(pt.x + (step.offsetX ?? 0));
    const ty = Math.round(pt.y + (step.offsetY ?? 0));
    // pt comes from findTemplate (client-relative) — use directly
    await this.lock.click(ctx.sessionId, { x: tx, y: ty });
  }

  private async execExtractContactCard(step: PackStep, ctx: ExecContext): Promise<void> {
    const varName = step.resultVar ?? step.variable;
    const text = await this.captureOcrText(ctx.sessionId, step.region);
    const card = parseContactCard(text);
    if (varName) {
      let arr: unknown[] = [];
      try { arr = JSON.parse(ctx.variables[varName] ?? '[]') as unknown[]; } catch { arr = []; }
      arr.push(card);
      ctx.variables[varName] = JSON.stringify(arr);
    }
  }

  private async execApiCall(step: PackStep, ctx: ExecContext): Promise<void> {
    const rawUrl = step.url ?? step.value ?? '';
    const url = interpolate(rawUrl, ctx.variables);
    if (!url) throw new Error(`'apiCall' step "${step.id}" missing url`);
    const method = (step.method ?? 'POST').toUpperCase();
    const body = step.bodyVar ? ctx.variables[step.bodyVar] : undefined;
    const response = await fetch(url, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: body ?? undefined,
    });
    const text = await response.text();
    if (step.resultVar) ctx.variables[step.resultVar] = text;
    if (!response.ok) throw new Error(`apiCall failed: ${String(response.status)} ${text.slice(0, 200)}`);
  }

  private async execCaptureScreenshot(step: PackStep, ctx: ExecContext): Promise<void> {
    const varName = step.variable ?? step.resultVar;
    if (!varName) throw new Error(`'captureScreenshot' step "${step.id}" missing variable`);
    // step.region is stored as client-relative (from draw-frame windowRect during
    // recording injection). Pass directly — captureWindow/_capture expects client-
    // relative offsets added to ClientToScreen(0,0).
    const region = step.region
      ? { x: step.region.x, y: step.region.y, width: step.region.w, height: step.region.h }
      : undefined;
    const shot = await this.lock.captureWindow(ctx.sessionId, region);
    ctx.variables[varName] = shot.pngBase64;
  }

  private execSetVar(step: PackStep, ctx: ExecContext): void {
    const variable = step.variable ?? step.key;
    if (!variable) throw new Error(`'setVar' step "${step.id}" missing variable`);
    ctx.variables[variable] = interpolate(step.value ?? step.text ?? '', ctx.variables);
  }

  async runAtom(atom: AtomDef, preferredScenarioId: string | undefined, ctx: ExecContext, depth = 0): Promise<AtomMatchResult> {
    if (atom.rateLimit) {
      this.rateLimiter.check(atom.id, atom.rateLimit);
      if (atom.rateLimit.maxJitterMs) {
        await sleep(Math.random() * atom.rateLimit.maxJitterMs);
      }
    }

    const scenarios = this.getScenarios(atom);
    const hasNormBranches = scenarios.some((s) => s.isNormalization);
    // Non-normalization atoms: single pass. Normalization atoms: loop until terminal branch.
    const maxRounds = hasNormBranches ? (atom.maxNormRounds ?? 5) : 1;

    try {
      for (let round = 0; round < maxRounds; round++) {
        if (ctx.abortSignal.aborted) throw new AbortError();
        // Only apply preferredScenarioId hint on first round; re-detect freely after normalization steps
        const preferred = round === 0 ? preferredScenarioId : undefined;

        // Trace mode: skip all OCR/state-detection overhead — scenario is known, coords are used as-is.
        const current = ctx.skipAnchorResolution
          ? { currentState: ctx.currentState, currentText: '', currentTitle: '' }
          : await this.captureScenarioContext(ctx.groupId, ctx.sessionId);
        // Backfill ctx.currentState when the caller skipped initial detection (e.g. trialMode).
        if (current.currentState && !ctx.currentState) {
          ctx.currentState = current.currentState;
        }
        const scenario = await this.selectScenario(atom, preferred, ctx, current);
        const score = ctx.skipAnchorResolution ? 1 : await this.scoreScenario(scenario, current, ctx.sessionId);

        ctx.onTrace?.({
          type: 'atom_selected',
          atomId: atom.id,
          scenarioId: scenario.id,
          scenarioName: scenario.name,
          score,
        });

        const activeSteps = this.getScenarioSteps(atom, scenario);
        for (const child of activeSteps) {
          const detail = ctx.onTrace ? this.buildStepDetail(child, ctx) : '';
          ctx.onTrace?.({ type: 'step_started', stepId: child.id, stepType: child.type, stepLabel: child.label ?? '', detail });
          try {
            await this.execute(child, ctx, depth + 1);
          } catch (err) {
            ctx.onTrace?.({ type: 'step_error', stepId: child.id, stepType: child.type, stepLabel: child.label ?? '', detail, error: String(err) });
            throw err;
          }
          if (ctx.breakRequested || ctx.returnValue !== undefined) break;
          ctx.onTrace?.({ type: 'step_done', stepId: child.id, stepType: child.type, stepLabel: child.label ?? '', detail });
          if (!ctx.skipAnchorResolution && !ctx.trialMode) await humanDelay(child.type);
        }

        // Trace mode: always exit after one pass — no OCR re-detection, no normalization loops.
        if (ctx.skipAnchorResolution) {
          return { scenarioId: scenario.id, scenarioName: scenario.name, score, selected: true };
        }

        if (!scenario.isNormalization) {
          // Terminal branch: verify end state and exit
          if (scenario.expectedEndState) {
            const nextState = await this.stateDetector.detect(ctx.groupId, ctx.sessionId);
            if (nextState !== scenario.expectedEndState) {
              throw new Error(`Atom "${atom.id}" expected end state "${scenario.expectedEndState}", got "${nextState ?? ''}"`);
            }
            ctx.currentState = nextState;
          }
          return { scenarioId: scenario.id, scenarioName: scenario.name, score, selected: true };
        }

        // Normalization branch: brief pause, then loop back to re-detect
        await humanDelay('click');
      }

      throw new Error(`Atom "${atom.id}" exhausted ${String(atom.maxNormRounds ?? 5)} normalization rounds without reaching terminal branch`);
    } finally {
      if (atom.rateLimit) this.rateLimiter.record(atom.id);
    }
  }

  async previewAtomMatches(atom: AtomDef, ctx: Pick<ExecContext, 'groupId' | 'sessionId'>): Promise<AtomMatchResult[]> {
    const current = await this.captureScenarioContext(ctx.groupId, ctx.sessionId);
    const scenarios = this.getScenarios(atom);
    const scored = await Promise.all(
      scenarios.map(async (scenario) => ({
        scenarioId: scenario.id,
        scenarioName: scenario.name,
        score: await this.scoreScenario(scenario, current, ctx.sessionId),
      })),
    );
    scored.sort((a, b) => b.score - a.score || a.scenarioId.localeCompare(b.scenarioId));
    return scored.map((item, idx) => ({
      ...item,
      selected: idx === 0 && item.score > 0,
    }));
  }

  getLastSelectFailure(): AtomSelectFailure | null { return this.lastSelectFailure; }

  async validateScenario(
    atom: AtomDef,
    scenarioId: string,
    ctx: Pick<ExecContext, 'groupId' | 'sessionId'>,
  ): Promise<ScenarioValidationResult> {
    const scenarios = this.getScenarios(atom);
    const scenario = scenarios.find((s) => s.id === scenarioId);
    if (!scenario) throw new Error(`Scenario not found: ${scenarioId}`);
    const current = await this.captureScenarioContext(ctx.groupId, ctx.sessionId);
    const score = await this.scoreScenario(scenario, current, ctx.sessionId);
    const fingerprint = scenario.fingerprint;
    const stateCheck = fingerprint?.stateId ? {
      expected: fingerprint.stateId,
      actual: current.currentState,
      matched: current.currentState === fingerprint.stateId,
    } : undefined;
    const titleCheck = fingerprint?.windowTitleIncludes ? {
      expected: fingerprint.windowTitleIncludes,
      actual: current.currentTitle,
      matched: current.currentTitle.includes(fingerprint.windowTitleIncludes),
    } : undefined;
    const topLevelKeywords = (fingerprint?.ocrKeywords ?? []).map((kw) => ({
      kw, found: current.currentText.includes(kw),
    }));
    const regionResults = (fingerprint?.imageRegions ?? [])
      .map((region, regionIdx) => {
        const keywords = (region.ocrKeywords ?? []).map((kw) => ({ kw, found: current.currentText.includes(kw) }));
        return { regionIdx, keywords, allMatched: keywords.length > 0 && keywords.every((r) => r.found) };
      })
      .filter((r) => r.keywords.length > 0);
    return { scenarioId: scenario.id, scenarioName: scenario.name, score, stateCheck, titleCheck, topLevelKeywords, regionResults };
  }

  private getScenarios(atom: AtomDef): AtomScenarioDef[] {
    if (atom.subtype === 'programmatic') {
      return [{
        id: PROGRAMMATIC_SCENARIO_ID,
        name: atom.name,
        expectedEndState: atom.expectedEndState,
        fingerprint: atom.startFingerprint,
        steps: atom.steps ?? [],
      }];
    }
    return atom.scenarios;
  }

  private getScenarioSteps(atom: AtomDef, scenario: AtomScenarioDef): PackStep[] {
    if (atom.subtype === 'programmatic' && scenario.id === PROGRAMMATIC_SCENARIO_ID) {
      return atom.steps ?? [];
    }
    return scenario.steps;
  }

  private async selectScenario(
    atom: AtomDef,
    preferredScenarioId: string | undefined,
    ctx: ExecContext,
    current?: { currentState: string | null; currentText: string; currentTitle: string },
  ): Promise<AtomScenarioDef> {
    const scenarios = this.getScenarios(atom);
    if (!current) current = await this.captureScenarioContext(ctx.groupId, ctx.sessionId);
    if (preferredScenarioId) {
      const preferred = scenarios.find((scenario) => scenario.id === preferredScenarioId);
      if (preferred) return preferred;
      throw new Error(`Scenario not found: ${preferredScenarioId}`);
    }
    // Trace mode with no valid preferredScenarioId: just run the first scenario.
    // OCR-based scoring is meaningless with the dummy context we pass in trace mode.
    if (ctx.skipAnchorResolution) {
      const first = scenarios[0];
      if (first) return first;
      throw new Error(`Atom "${atom.id}" has no scenarios`);
    }

    const scored = await Promise.all(
      scenarios.map(async (scenario) => ({ scenario, score: await this.scoreScenario(scenario, current, ctx.sessionId) })),
    );
    const best = scored.reduce<{ scenario: AtomScenarioDef; score: number } | null>(
      (acc, item) => {
        if (!acc) return item;
        if (item.score > acc.score) return item;
        // Tie-break: prefer terminal over normalization so the loop can exit
        if (item.score === acc.score && !item.scenario.isNormalization && acc.scenario.isNormalization) return item;
        return acc;
      },
      null,
    );

    // eslint-disable-next-line no-console
    console.log(
      `[selectScenario] atom="${atom.id}" current.state=${String(current.currentState)} ` +
      `current.title="${current.currentTitle}" current.textLen=${String(current.currentText.length)} ` +
      `\n  candidates: ${scored.sort((a, b) => b.score - a.score).map((it) => `${it.scenario.name}[${it.scenario.id}](score=${String(it.score.toFixed(2))}${it.scenario.isNormalization ? ',norm' : ''})`).join(' | ')} ` +
      `\n  → selected: ${best ? `${best.scenario.name}[${best.scenario.id}] (score=${String(best.score.toFixed(2))})` : 'NONE'}`
    );

    if (!best || best.score <= 0) {
      this.lastSelectFailure = {
        atomId: atom.id,
        scores: scored
          .map((item) => ({ scenarioId: item.scenario.id, scenarioName: item.scenario.name, score: item.score }))
          .sort((a, b) => b.score - a.score),
      };
      throw new Error(`No scenario matched atom "${atom.id}"`);
    }
    return best.scenario;
  }

  private async captureScenarioContext(groupId: string, sessionId: string): Promise<{
    currentState: string | null;
    currentText: string;
    currentTitle: string;
  }> {
    // Fast path: visual engine captures + OCR in one IPC
    if (this.visualEngine) {
      try {
        const session = this.lock.getSession(sessionId);
        if (session) {
          const ocrResult = await this.visualEngine.captureOcr({ hwnd: session.hwnd });
          const currentText = ocrResult.boxes.map((b) => b.text).join(' ');
          const currentState = this.stateDetector.detectFromOcrBoxes(groupId, sessionId, ocrResult.boxes);
          return { currentState, currentText, currentTitle: session.label };
        }
      } catch { /* fall through to legacy path */ }
    }
    // Legacy dual-engine path
    const shot = await this.lock.captureWindow(sessionId);
    const ocrResult = await this.ocr.recognize({ image_b64: shot.pngBase64 });
    const currentText = ocrResult.boxes.map((b) => b.text).join(' ');
    const currentState = this.stateDetector.detectFromOcrBoxes(groupId, sessionId, ocrResult.boxes);
    return {
      currentState,
      currentText,
      currentTitle: this.lock.getSession(sessionId)?.label ?? '',
    };
  }

  private async scoreScenario(
    scenario: AtomScenarioDef,
    current: { currentState: string | null; currentText: string; currentTitle: string },
    sessionId: string,
  ): Promise<number> {
    const fingerprint = scenario.fingerprint;
    const reasons: string[] = [];
    if (!fingerprint) {
      // eslint-disable-next-line no-console
      console.log(`[scoreScenario] "${scenario.name}"[${scenario.id}] no-fingerprint → score=1`);
      return 1;
    }

    let score = 0;
    if (fingerprint.stateId) {
      if (current.currentState !== fingerprint.stateId) {
        // eslint-disable-next-line no-console
        console.log(`[scoreScenario] "${scenario.name}"[${scenario.id}] stateId mismatch (want="${fingerprint.stateId}", got="${String(current.currentState)}") → 0`);
        return 0;
      }
      score += 3;
      reasons.push(`state+3`);
    }
    if (fingerprint.windowTitleIncludes) {
      if (!current.currentTitle.includes(fingerprint.windowTitleIncludes)) {
        // eslint-disable-next-line no-console
        console.log(`[scoreScenario] "${scenario.name}"[${scenario.id}] title mismatch (need="${fingerprint.windowTitleIncludes}") → 0`);
        return 0;
      }
      score += 2;
      reasons.push(`title+2`);
    }
    if (fingerprint.ocrKeywords?.length) {
      const matched = fingerprint.ocrKeywords.every((keyword) => current.currentText.includes(keyword));
      if (!matched) {
        const missing = fingerprint.ocrKeywords.filter((k) => !current.currentText.includes(k));
        // eslint-disable-next-line no-console
        console.log(`[scoreScenario] "${scenario.name}"[${scenario.id}] OCR keywords missing: [${missing.join(',')}] → 0`);
        return 0;
      }
      score += fingerprint.ocrKeywords.length;
      reasons.push(`ocr+${String(fingerprint.ocrKeywords.length)}`);
    }

    // imageRegions: score all regions in parallel to avoid serial screenshot latency
    const regionScores = await Promise.all(
      (fingerprint.imageRegions ?? []).map(async (region, idx) => {
        let s = 0;
        const regReasons: string[] = [];
        if (region.ocrKeywords?.length) {
          const allMatch = region.ocrKeywords.every((kw) => current.currentText.includes(kw));
          if (allMatch) {
            s += region.ocrKeywords.length * 2;
            regReasons.push(`ocr+${String(region.ocrKeywords.length * 2)}`);
          } else {
            const missing = region.ocrKeywords.filter((k) => !current.currentText.includes(k));
            regReasons.push(`ocr-miss[${missing.join(',')}]`);
          }
        }
        if (this.visualEngine && (region.pHash ?? region.pixelSamples?.length)) {
          try {
            const r = region.windowRect
              ? { x: region.windowRect.x, y: region.windowRect.y, width: region.windowRect.w, height: region.windowRect.h }
              : { ...this.lock.frameToClient(sessionId, { x: region.rect.x, y: region.rect.y }), width: region.rect.w, height: region.rect.h };
            const regionShot = await this.lock.captureWindow(sessionId, r);
            const cmp = await this.visualEngine.compare(regionShot.pngBase64, {
              storedPHash: region.pHash,
              storedPixelSamples: region.pixelSamples,
            });
            if (cmp.pHashMatch) { s += 3; regReasons.push('pHash+3'); } else { regReasons.push('pHash-miss'); }
            if (cmp.pixelMatch) { s += 2; regReasons.push('pixel+2'); } else if (region.pixelSamples?.length) { regReasons.push('pixel-miss'); }
          } catch (err) {
            regReasons.push(`capture-err:${(err as Error).message?.slice(0, 30) ?? ''}`);
          }
        }
        // eslint-disable-next-line no-console
        console.log(`[scoreScenario]   region#${String(idx)} ${regReasons.join(' ')} = ${String(s)}`);
        return s;
      }),
    );
    const regionTotal = regionScores.reduce((a, b) => a + b, 0);
    score += regionTotal;
    if (regionTotal > 0) reasons.push(`regions+${String(regionTotal)}`);

    // eslint-disable-next-line no-console
    console.log(`[scoreScenario] "${scenario.name}"[${scenario.id}] = ${String(score)} (${reasons.join(' ')})`);
    return score;
  }

  private async evalCondition(cond: StepCondition, ctx: ExecContext): Promise<boolean> {
    if (cond.expect === 'state_is') {
      const current = await this.stateDetector.detect(ctx.groupId, ctx.sessionId);
      return current === cond.value;
    }

    if (cond.expect === 'var_equals') {
      return (ctx.variables[cond.variable ?? ''] ?? '') === (cond.value ?? '');
    }

    if (cond.expect === 'var_set') {
      return Boolean(ctx.variables[cond.variable ?? '']);
    }

    if (cond.expect === 'template_found' || cond.expect === 'template_not_found') {
      const tpl = cond.templateB64
        ?? (cond.variable ? ctx.variables[cond.variable] : undefined)
        ?? cond.value
        ?? '';
      if (!tpl) return cond.expect === 'template_not_found';
      const pt = await this.resolveTemplatePoint(ctx.sessionId, tpl, cond.ocrText);
      return cond.expect === 'template_found' ? pt !== null : pt === null;
    }

    // scroll_unchanged is handled directly in execLoop, not here
    if (cond.expect === 'scroll_unchanged') return false;

    const allText = await this.captureOcrText(ctx.sessionId).catch(() => '');

    switch (cond.expect) {
      case 'contains':     return allText.includes(cond.value ?? '');
      case 'not_contains': return !allText.includes(cond.value ?? '');
      case 'equals':       return allText.trim() === (cond.value ?? '');
      default:             throw new Error(`Unknown condition expect: ${cond.expect as string}`);
    }
  }
}

function parseContactCard(text: string): Record<string, string> {
  const result: Record<string, string> = {
    wechat_name: '',
    wechat_id: '',
    phone: '',
    remark_name: '',
    captured_at: new Date().toISOString(),
  };

  const phoneMatch = /1[3-9]\d{9}/.exec(text);
  if (phoneMatch) result.phone = phoneMatch[0];

  const wechatIdMatch = /微信号[：:]\s*([A-Za-z0-9_-]{5,30})/u.exec(text);
  if (wechatIdMatch) result.wechat_id = wechatIdMatch[1];

  const remarkMatch = /备注[：:]\s*(.+)/u.exec(text);
  if (remarkMatch) result.remark_name = remarkMatch[1].trim().slice(0, 60);

  const lines = text.split(/[\n\r]+/u).map((l) => l.trim()).filter(Boolean);
  if (lines.length > 0) result.wechat_name = lines[0].slice(0, 60);

  return result;
}
