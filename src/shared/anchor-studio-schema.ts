export interface StepRegion {
  x: number;
  y: number;
  w: number;
  h: number;
}

export type StepConditionExpect =
  | 'contains'
  | 'not_contains'
  | 'equals'
  | 'state_is'
  | 'var_equals'
  | 'var_set';

export interface StepCondition {
  expect: StepConditionExpect;
  value?: string;
  variable?: string;
}

export interface ScenarioFingerprint {
  stateId?: string;
  windowTitleIncludes?: string;
  ocrKeywords?: string[];
}

export type StepType =
  | 'click'
  | 'input'
  | 'scroll'
  | 'waitForState'
  | 'waitForAnchor'
  | 'delay'
  | 'pressKey'
  | 'if'
  | 'callAtom'
  | 'wait'
  | 'assertState'
  | 'ocrSearch'
  | 'ocrExtract'
  | 'loop'
  | 'break'
  | 'return'
  | 'setVar';

export interface PackStep {
  id: string;
  type: StepType;
  label?: string;
  anchorId?: string;
  text?: string;
  key?: string;
  clearFirst?: boolean;
  direction?: 'up' | 'down';
  amount?: number;
  stateId?: string;
  timeoutMs?: number;
  delayMs?: number;
  condition?: StepCondition;
  then?: PackStep[];
  else?: PackStep[];
  steps?: PackStep[];
  times?: number;
  atomId?: string;
  scenarioId?: string;
  variable?: string;
  value?: string;
  query?: string;
  region?: StepRegion;
  matchIndex?: number;
  pollMs?: number;
}

export interface PackDef {
  id: string;
  name: string;
  description?: string;
  schemaVersion?: string;
  triggerState?: string;
  startFingerprint?: ScenarioFingerprint;
  expectedEndState?: string;
  targetAppVersionRange?: [string, string | null];
  steps: PackStep[];
}

export type AtomSubtype = 'linear' | 'multi_scenario' | 'programmatic';

export interface RateLimit {
  minIntervalMs: number;
  maxJitterMs?: number;
  dailyCap?: number;
}

export interface AtomScenarioDef {
  id: string;
  name: string;
  fingerprint?: ScenarioFingerprint;
  expectedEndState?: string;
  steps: PackStep[];
}

export interface AtomDef {
  id: string;
  name: string;
  description?: string;
  schemaVersion?: string;
  subtype?: AtomSubtype;
  targetApp?: string;
  rateLimit?: RateLimit;
  startFingerprint?: ScenarioFingerprint;
  expectedEndState?: string;
  steps?: PackStep[];
  scenarios: AtomScenarioDef[];
}
