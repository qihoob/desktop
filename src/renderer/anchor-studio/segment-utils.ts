// Shared helpers for the operation-target canvas + segment recording flows.
// PRD 14 reference: docs/wireframes/14-operation-target-recording-PRD.md
import type {
  AtomDef,
  AtomScenarioDef,
  PackDef,
  PackSegment,
  PackStep,
  RegionSignal,
  ScenarioFingerprint,
} from './types';

// PRD 14 §6.8 — confidence stars (5★ 高 / 3★ 中 / 1★ 低) computed from
// the multi-signal fingerprint score. Mapping reused from AtomLibraryTab so
// users see consistent confidence everywhere.
export function computeConfidenceScore(fingerprint?: ScenarioFingerprint | null): number {
  if (!fingerprint) return 0;
  let score = 0;
  if (fingerprint.ocrKeywords?.length) score += fingerprint.ocrKeywords.length * 2;
  for (const region of fingerprint.imageRegions ?? []) {
    if (region.ocrKeywords?.length) score += region.ocrKeywords.length * 3;
    if (region.imageTemplateB64) score += 6;
    if (region.pHash) score += 3;
    if (region.pixelSamples?.length) score += 2;
  }
  return score;
}

export function confidenceStars(score: number): number {
  if (score > 20) return 5;
  if (score > 10) return 4;
  if (score > 5) return 3;
  if (score > 2) return 2;
  return score > 0 ? 1 : 0;
}

// Render a 1-5 star compact string with grey fill for empty slots.
export function starString(stars: number): string {
  return '⭐'.repeat(stars) + '☆'.repeat(Math.max(0, 5 - stars));
}

// Backwards-compat: old packs have no `segments` field. Synthesize a single
// linear segment that wraps all existing steps so the canvas can render
// without losing data.
export function getEffectiveSegments(pack: PackDef): PackSegment[] {
  if (pack.segments && pack.segments.length > 0) return pack.segments;
  if (pack.steps.length === 0) return [];
  return [{
    id: 'legacy',
    name: '历史录制（未分组）',
    type: 'linear',
    stepIds: pack.steps.map((s) => s.id),
  }];
}

// Resolve a segment's underlying step list from the parent pack. Returns
// only steps whose IDs are listed in segment.stepIds.
export function getSegmentSteps(pack: PackDef, segment: PackSegment): PackStep[] {
  if (!segment.stepIds || segment.type === 'multi' || segment.type === 'monitor') return [];
  const stepMap = new Map(pack.steps.map((s) => [s.id, s]));
  return segment.stepIds.map((id) => stepMap.get(id)).filter((s): s is PackStep => s !== undefined);
}

// For loop segments: return the body steps inside the synthetic loop PackStep.
export function getLoopBodySteps(pack: PackDef, segment: PackSegment): PackStep[] {
  if (segment.type !== 'loop' || !segment.stepIds?.[0]) return [];
  const loopStep = pack.steps.find((s) => s.id === segment.stepIds![0]);
  return loopStep?.steps ?? [];
}

// Hidden multi_scenario atom ID for a multi segment. The leading "__auto_"
// matches PRD 14 §10's naming convention so these don't show up in the
// user-facing atom library (filtering responsibility deferred to UI).
export function autoAtomIdFor(packId: string, segmentId: string): string {
  return `__auto_${packId}_${segmentId}`;
}

export function isAutoAtomId(id: string): boolean {
  return id.startsWith('__auto_');
}

// Build a multi_scenario AtomDef from collected branch data. Each branch
// becomes one scenario; fingerprint regions come from on-screen 画框,
// steps come from the per-branch recording.
export function buildMultiScenarioAtom(args: {
  atomId: string;
  segmentName: string;
  branches: Array<{
    id: string;
    name: string;
    fingerprintRegions: RegionSignal[];
    steps: PackStep[];
    isNormalization: boolean;
  }>;
}): AtomDef {
  const hasNorm = args.branches.some((b) => b.isNormalization);
  const scenarios: AtomScenarioDef[] = args.branches.map((b) => ({
    id: b.id,
    name: b.name,
    fingerprint: b.fingerprintRegions.length
      ? { imageRegions: b.fingerprintRegions }
      : undefined,
    steps: b.steps,
    isNormalization: b.isNormalization || undefined,
  }));
  return {
    id: args.atomId,
    name: args.segmentName,
    description: `自动生成的循环分支环节：${args.segmentName}`,
    subtype: 'multi_scenario',
    scenarios,
    maxNormRounds: hasNorm ? 5 : undefined,
  };
}

// Translate PackStep type to a Chinese label for canvas/step list display.
export const STEP_TYPE_CN: Record<string, string> = {
  click: '点击', scroll: '滚动', input: '输入', pressKey: '按键',
  callAtom: '循环分支', delay: '等待', waitForState: '等待状态',
  loop: '循环', setVar: '设变量', ocrSearch: 'OCR搜索', ocrExtract: 'OCR提取',
  if: '条件', wait: '等待', assertState: '断言状态',
  findTemplate: '找模板', clickAt: '相对点击', extractContactCard: '提取名片', apiCall: 'API调用',
  break: '跳出', return: '返回', waitForAnchor: '等待锚点',
  captureScreenshot: '截图',
};

export function stepDisplayLabel(step: PackStep): string {
  if (step.type === 'apiCall') return step.url ?? step.label ?? step.id;
  if (step.type === 'extractContactCard') return `→ ${step.resultVar ?? step.variable ?? 'contacts'}`;
  if (step.type === 'findTemplate') return step.label ?? `查找模板→${step.variable ?? ''}`;
  if (step.type === 'clickAt') return step.label ?? `偏移点击(${step.offsetX ?? 0},${step.offsetY ?? 0})`;
  return step.label ?? step.text ?? step.key ?? step.anchorId ?? step.atomId ?? step.id;
}
