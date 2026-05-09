import type { ElectronAPI } from '../../preload';
import type { AtomDef, CoordMapDoc, GroupMeta, PackDef, ScenarioFingerprint, StatesDoc } from './types';

export interface StudioSession {
  sessionId: string;
  label: string;
  groupId: string;
  state: string;
  packStatus?: 'idle' | 'running' | 'paused' | 'error';
  currentPackage?: string | null;
}

export interface AtomMatchResult {
  scenarioId: string;
  scenarioName: string;
  score: number;
  selected?: boolean;
}

export type RunAtomResult = AtomMatchResult;

export interface ScenarioValidationResult {
  scenarioId: string;
  scenarioName: string;
  score: number;
  stateCheck?: { expected: string; actual: string | null; matched: boolean };
  titleCheck?: { expected: string; actual: string; matched: boolean };
  topLevelKeywords: Array<{ kw: string; found: boolean }>;
  regionResults: Array<{ regionIdx: number; keywords: Array<{ kw: string; found: boolean }>; allMatched: boolean }>;
}

export interface AtomFailureContext {
  atomId: string;
  scores: AtomMatchResult[];
  screenshotB64?: string;
}

const electronAPI: ElectronAPI = window.electronAPI;

function invoke<T>(channel: string, ...args: unknown[]): Promise<T> {
  return electronAPI.invoke(channel, ...args) as Promise<T>;
}

async function invokeVoid(channel: string, ...args: unknown[]): Promise<void> {
  await electronAPI.invoke(channel, ...args);
}

export async function listStudioGroups(): Promise<GroupMeta[]> {
  return invoke<GroupMeta[]>('as:list-groups');
}

export async function createStudioGroup(meta: GroupMeta): Promise<void> {
  await invokeVoid('as:create-group', meta);
}

export async function setStudioActiveGroup(groupId: string | null): Promise<void> {
  await invokeVoid('as:set-active-group', groupId);
}

export async function listStudioSessions(): Promise<StudioSession[]> {
  return invoke<StudioSession[]>('sessions:get-all');
}

export async function takeStudioScreenshot(sessionId: string): Promise<string> {
  return invoke<string>('as:take-screenshot', sessionId);
}

export async function captureStudioFingerprint(sessionId: string): Promise<ScenarioFingerprint | null> {
  return invoke<ScenarioFingerprint | null>('as:capture-fingerprint', sessionId);
}

export function getNextSelectedSessionId(
  sessions: Array<Pick<StudioSession, 'sessionId'>>,
  preferredSessionId: string | null,
): string | null {
  if (preferredSessionId && sessions.some((session) => session.sessionId === preferredSessionId)) {
    return preferredSessionId;
  }
  return sessions[0]?.sessionId ?? null;
}

export interface GroupDocs {
  coordMap: unknown;
  statesDoc: unknown;
}

export async function loadStudioGroupDocs(): Promise<GroupDocs | null> {
  return invoke<GroupDocs | null>('as:load-group-docs');
}

export async function loadStudioPacks(): Promise<PackDef[]> {
  return invoke<PackDef[]>('as:load-packs');
}

export async function saveStudioPack(pack: PackDef): Promise<void> {
  await invokeVoid('as:save-pack', pack);
}

export async function deleteStudioPack(packId: string): Promise<void> {
  await invokeVoid('as:delete-pack', packId);
}

export async function loadStudioAtoms(): Promise<AtomDef[]> {
  return invoke<AtomDef[]>('as:load-atoms');
}

export async function saveStudioAtom(atom: AtomDef): Promise<void> {
  await invokeVoid('as:save-atom', atom);
}

export async function deleteStudioAtom(atomId: string): Promise<void> {
  await invokeVoid('as:delete-atom', atomId);
}

export async function matchStudioAtom(sessionId: string, atomId: string): Promise<AtomMatchResult[]> {
  return invoke<AtomMatchResult[]>('as:match-atom', sessionId, atomId);
}

export async function runStudioAtom(
  sessionId: string,
  atomId: string,
  scenarioId?: string,
  variables: Record<string, string> = {},
  skipAnchorResolution = false,
  trialMode = false,
): Promise<RunAtomResult> {
  return invoke<RunAtomResult>('as:run-atom', sessionId, atomId, scenarioId, variables, skipAnchorResolution, trialMode);
}

export async function runBranchTrace(sessionId: string, atomId: string, scenarioId: string): Promise<RunAtomResult> {
  return invoke<RunAtomResult>('as:run-branch-trace', sessionId, atomId, scenarioId);
}

export async function runStudioPack(sessionId: string, packId: string, variables: Record<string, string> = {}, stepTextOverrides: Record<string, string> = {}): Promise<void> {
  await invokeVoid('as:run-pack', sessionId, packId, variables, stepTextOverrides);
}

export async function stopStudioPack(sessionId: string): Promise<void> {
  await invokeVoid('as:stop-pack', sessionId);
}

export async function validateStudioScenario(
  sessionId: string,
  atomId: string,
  scenarioId: string,
): Promise<ScenarioValidationResult> {
  return invoke<ScenarioValidationResult>('as:validate-scenario', sessionId, atomId, scenarioId);
}

export async function getLastAtomFailure(): Promise<AtomFailureContext | null> {
  return invoke<AtomFailureContext | null>('as:get-last-atom-failure');
}

export async function toggleStudioPackPause(sessionId: string, paused: boolean): Promise<void> {
  await invokeVoid(paused ? 'pack:pause' : 'pack:resume', sessionId);
}

export async function exportStudioDocs(docs: { coordMap: CoordMapDoc; statesDoc: StatesDoc }): Promise<void> {
  await invokeVoid('as:export-group-docs', docs);
}

export async function pushStudioReview(): Promise<{ ok: boolean; error?: string }> {
  return invoke<{ ok: boolean; error?: string }>('as:push-review');
}
