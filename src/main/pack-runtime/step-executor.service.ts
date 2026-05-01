import { Injectable } from '@nestjs/common';
import { DoubleOcrService } from '../../toolkit/ocr/double-ocr.service';
import { CoordinateMapService } from '../../toolkit/coordinate-map/coordinate-map.service';
import { WebContentsAdapterService } from '../../toolkit/web-contents-adapter/web-contents-adapter.service';
import { LockService } from '../window-bind/lock.service';
import { StateDetectorService } from '../state/state-detector.service';
import type { AnchorDef } from '../../toolkit/coordinate-map/types';
import type { OcrBox } from '../../toolkit/ocr/types';
import { PackResolverService, type AtomDef, type AtomScenarioDef, type PackStep, type StepCondition } from '../resolver/pack-resolver.service';
import type { RateLimit } from '@shared/anchor-studio-schema';

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

function interpolate(text: string, vars: Record<string, string>): string {
  return text.replace(/\{([\w.]+)\}/g, (_, k) => vars[k] ?? `{${k}}`);
}

function anchorCenter(anchor: AnchorDef): [number, number] {
  return [(anchor.x ?? 0) + (anchor.w ?? 0) / 2, (anchor.y ?? 0) + (anchor.h ?? 0) / 2];
}

export interface ExecTraceEvent {
  type: 'atom_selected';
  atomId: string;
  scenarioId: string;
  scenarioName: string;
  score: number;
}

export interface AtomMatchResult {
  scenarioId: string;
  scenarioName: string;
  score: number;
  selected?: boolean;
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
          throw new Error(`Rate limit: atom "${atomId}" cooldown ${waitMs}ms remaining`);
        }
      }
      if (rateLimit.dailyCap !== undefined && entry.dailyCount >= rateLimit.dailyCap) {
        throw new Error(`Rate limit: atom "${atomId}" daily cap of ${rateLimit.dailyCap} reached`);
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
  abortSignal: AbortSignal;
  isPaused?: () => boolean;
  breakRequested?: boolean;
  returnValue?: string;
  onTrace?: (event: ExecTraceEvent) => void;
}

@Injectable()
export class StepExecutorService {
  private readonly rateLimiter = new AtomRateLimiter();

  constructor(
    private readonly ocr: DoubleOcrService,
    private readonly coordMap: CoordinateMapService,
    private readonly webAdapter: WebContentsAdapterService,
    private readonly lock: LockService,
    private readonly stateDetector: StateDetectorService,
    private readonly resolver: PackResolverService,
  ) {}

  async execute(step: PackStep, ctx: ExecContext, depth = 0): Promise<void> {
    if (ctx.abortSignal.aborted) throw new Error('Aborted');
    if (depth > 20) throw new Error('Pack step recursion depth limit exceeded');
    if (ctx.breakRequested || ctx.returnValue !== undefined) return;

    while (ctx.isPaused?.()) {
      if (ctx.abortSignal.aborted) throw new Error('Aborted');
      await sleep(200);
    }

    switch (step.type) {
      case 'click':         return this.execClick(step, ctx);
      case 'input':         return this.execInput(step, ctx);
      case 'scroll':        return this.execScroll(step, ctx);
      case 'pressKey':      return this.execPressKey(step, ctx);
      case 'waitForState':  return this.execWaitForState(step, ctx);
      case 'waitForAnchor': return this.execWaitForAnchor(step, ctx);
      case 'delay':         return sleep(step.delayMs ?? 1000);
      case 'if':            return this.execIf(step, ctx, depth);
      case 'callAtom':      return this.execCallAtom(step, ctx, depth);
      case 'wait':          return this.execWait(step, ctx);
      case 'assertState':   return this.execAssertState(step, ctx);
      case 'ocrSearch':     return this.execOcrSearch(step, ctx);
      case 'ocrExtract':    return this.execOcrExtract(step, ctx);
      case 'loop':          return this.execLoop(step, ctx, depth);
      case 'break':         ctx.breakRequested = true; return;
      case 'return':        ctx.returnValue = step.value ?? step.text ?? ''; return;
      case 'setVar':        return this.execSetVar(step, ctx);
      default: throw new Error(`Unknown step type: ${step.type}`);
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
      await this.webAdapter.domClick(ctx.sessionId, anchor.selector!);
      return;
    }

    if (anchor.type === 'Point' && anchor.x !== undefined && anchor.y !== undefined) {
      await this.lock.click(ctx.sessionId, { x: anchor.x, y: anchor.y });
    } else if (anchor.w !== undefined) {
      const [cx, cy] = anchorCenter(anchor);
      await this.lock.click(ctx.sessionId, { x: cx, y: cy });
    }
  }

  private async execInput(step: PackStep, ctx: ExecContext): Promise<void> {
    const anchor = this.requireAnchor(ctx.groupId, ctx.currentState, step.anchorId ?? '');
    const text = interpolate(step.text ?? '', ctx.variables);

    if (anchor.type === 'DomElement') {
      await this.webAdapter.domInput(ctx.sessionId, anchor.selector!, text, step.clearFirst);
      return;
    }

    const [cx, cy] = anchorCenter(anchor);
    await this.lock.input(ctx.sessionId, { x: cx, y: cy }, text, step.clearFirst);
  }

  private async execScroll(step: PackStep, ctx: ExecContext): Promise<void> {
    const anchor = this.requireAnchor(ctx.groupId, ctx.currentState, step.anchorId ?? '');

    if (anchor.type === 'DomElement') {
      const px = (step.amount ?? 3) * 300 * (step.direction === 'up' ? -1 : 1);
      await this.webAdapter.evalJs(ctx.sessionId,
        `document.querySelector(${JSON.stringify(anchor.selector)})?.scrollBy(0, ${px})`);
      return;
    }

    const [cx, cy] = anchorCenter(anchor);
    await this.lock.scroll(ctx.sessionId, { x: cx, y: cy }, step.direction ?? 'down', step.amount ?? 3);
  }

  private async execPressKey(step: PackStep, ctx: ExecContext): Promise<void> {
    this.lock.pressKey(ctx.sessionId, step.key ?? 'Enter');
  }

  private async execWaitForState(step: PackStep, ctx: ExecContext): Promise<void> {
    const target = step.stateId ?? '';
    const timeout = step.timeoutMs ?? 10000;
    const deadline = Date.now() + timeout;

    while (Date.now() < deadline) {
      if (ctx.abortSignal.aborted) throw new Error('Aborted');
      const current = await this.stateDetector.detect(ctx.groupId, ctx.sessionId);
      if (current === target) {
        ctx.currentState = target;
        return;
      }
      await sleep(500);
    }

    throw new Error(`Timeout waiting for state "${target}"`);
  }

  private async execWaitForAnchor(step: PackStep, ctx: ExecContext): Promise<void> {
    const anchorId = step.anchorId ?? '';
    const timeout = step.timeoutMs ?? 5000;
    const deadline = Date.now() + timeout;

    const anchor = this.coordMap.getAnchor(ctx.groupId, ctx.currentState, anchorId);

    if (anchor?.type === 'DomElement') {
      while (Date.now() < deadline) {
        if (ctx.abortSignal.aborted) throw new Error('Aborted');
        const found = await this.webAdapter.evalJs<boolean>(
          ctx.sessionId,
          `!!document.querySelector(${JSON.stringify(anchor.selector)})`,
        );
        if (found) return;
        await sleep(300);
      }
      throw new Error(`Timeout waiting for DOM anchor "${anchorId}"`);
    }

    const verifyText = anchor?.ocr_hint;

    while (Date.now() < deadline) {
      if (ctx.abortSignal.aborted) throw new Error('Aborted');
      if (verifyText) {
        const allText = await this.captureOcrText(ctx.sessionId);
        if (allText.includes(verifyText)) return;
      } else {
        return;
      }
      await sleep(500);
    }

    throw new Error(`Timeout waiting for anchor "${anchorId}"`);
  }

  private async captureOcrBoxes(sessionId: string, region?: { x: number; y: number; w: number; h: number }): Promise<OcrBox[]> {
    const shot = await this.lock.captureWindow(sessionId, region ? {
      x: region.x,
      y: region.y,
      width: region.w,
      height: region.h,
    } : undefined);
    const result = await this.ocr.recognize({ image_b64: shot.pngBase64 });
    return result.boxes;
  }

  private async captureOcrText(sessionId: string, region?: { x: number; y: number; w: number; h: number }): Promise<string> {
    const boxes = await this.captureOcrBoxes(sessionId, region);
    return boxes.map((b) => b.text).join(' ');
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
    if (!step.condition) {
      await sleep(timeout);
      return;
    }
    const deadline = Date.now() + timeout;
    while (Date.now() < deadline) {
      if (ctx.abortSignal.aborted) throw new Error('Aborted');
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
    const boxes = await this.captureOcrBoxes(ctx.sessionId, step.region);
    const matches = boxes.filter((box) => box.text.includes(query));
    const match = matches[step.matchIndex ?? 0];
    if (!match) throw new Error(`OCR search did not find "${query}"`);
    if (step.variable) ctx.variables[step.variable] = match.text;
  }

  private async execOcrExtract(step: PackStep, ctx: ExecContext): Promise<void> {
    const variable = step.variable ?? step.value;
    if (!variable) throw new Error(`'ocrExtract' step "${step.id}" missing variable`);
    const text = await this.captureOcrText(ctx.sessionId, step.region);
    ctx.variables[variable] = text.trim();
  }

  private async execLoop(step: PackStep, ctx: ExecContext, depth: number): Promise<void> {
    const total = Math.max(1, step.times ?? 1);
    for (let index = 0; index < total; index += 1) {
      ctx.variables['loop.index'] = String(index);
      for (const child of step.steps ?? []) {
        await this.execute(child, ctx, depth + 1);
        if (ctx.returnValue !== undefined) return;
        if (ctx.breakRequested) {
          ctx.breakRequested = false;
          return;
        }
      }
    }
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
    const current = await this.captureScenarioContext(ctx.groupId, ctx.sessionId);
    const scenario = await this.selectScenario(atom, preferredScenarioId, ctx, current);
    const score = this.scoreScenario(scenario, current);
    ctx.onTrace?.({
      type: 'atom_selected',
      atomId: atom.id,
      scenarioId: scenario.id,
      scenarioName: scenario.name,
      score,
    });
    if (atom.rateLimit) this.rateLimiter.record(atom.id);
    const activeSteps = this.getScenarioSteps(atom, scenario);
    for (const child of activeSteps) {
      await this.execute(child, ctx, depth + 1);
      if (ctx.breakRequested || ctx.returnValue !== undefined) break;
    }
    if (scenario.expectedEndState) {
      const nextState = await this.stateDetector.detect(ctx.groupId, ctx.sessionId);
      if (nextState !== scenario.expectedEndState) {
        throw new Error(`Atom "${atom.id}" expected end state "${scenario.expectedEndState}", got "${nextState ?? ''}"`);
      }
      ctx.currentState = nextState ?? ctx.currentState;
    }
    return { scenarioId: scenario.id, scenarioName: scenario.name, score, selected: true };
  }

  async previewAtomMatches(atom: AtomDef, ctx: Pick<ExecContext, 'groupId' | 'sessionId'>): Promise<AtomMatchResult[]> {
    const current = await this.captureScenarioContext(ctx.groupId, ctx.sessionId);
    const scenarios = this.getScenarios(atom);
    const matches = scenarios
      .map((scenario) => ({
        scenarioId: scenario.id,
        scenarioName: scenario.name,
        score: this.scoreScenario(scenario, current),
      }))
      .sort((a, b) => b.score - a.score || a.scenarioId.localeCompare(b.scenarioId));
    if (matches.length > 0) matches[0]!.selected = matches[0]!.score > 0;
    return matches;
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

    let best: { scenario: AtomScenarioDef; score: number } | null = null;
    for (const scenario of scenarios) {
      const score = this.scoreScenario(scenario, current);
      if (!best || score > best.score) best = { scenario, score };
    }

    if (!best || best.score <= 0) {
      throw new Error(`No scenario matched atom "${atom.id}"`);
    }
    return best.scenario;
  }

  private async captureScenarioContext(groupId: string, sessionId: string): Promise<{
    currentState: string | null;
    currentText: string;
    currentTitle: string;
  }> {
    const [currentState, currentText] = await Promise.all([
      this.stateDetector.detect(groupId, sessionId),
      this.captureOcrText(sessionId),
    ]);
    return {
      currentState,
      currentText,
      currentTitle: this.lock.getSession(sessionId)?.label ?? '',
    };
  }

  private scoreScenario(
    scenario: AtomScenarioDef,
    current: { currentState: string | null; currentText: string; currentTitle: string },
  ): number {
    const fingerprint = scenario.fingerprint;
    if (!fingerprint) return 1;

    let score = 0;
    if (fingerprint.stateId) {
      if (current.currentState !== fingerprint.stateId) return 0;
      score += 3;
    }
    if (fingerprint.windowTitleIncludes) {
      if (!current.currentTitle.includes(fingerprint.windowTitleIncludes)) return 0;
      score += 2;
    }
    if (fingerprint.ocrKeywords?.length) {
      const matched = fingerprint.ocrKeywords.every((keyword) => current.currentText.includes(keyword));
      if (!matched) return 0;
      score += fingerprint.ocrKeywords.length;
    }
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

    const allText = await this.captureOcrText(ctx.sessionId);

    switch (cond.expect) {
      case 'contains':     return allText.includes(cond.value ?? '');
      case 'not_contains': return !allText.includes(cond.value ?? '');
      case 'equals':       return allText.trim() === (cond.value ?? '');
      default:             throw new Error(`Unknown condition expect: ${cond.expect}`);
    }
  }
}
