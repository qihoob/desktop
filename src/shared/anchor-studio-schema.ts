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
  | 'var_set'
  | 'template_found'
  | 'template_not_found'
  | 'scroll_unchanged';

export interface StepCondition {
  expect: StepConditionExpect;
  value?: string;
  variable?: string;
  /** Base64 PNG used by template_found / template_not_found conditions */
  templateB64?: string;
  /** OCR text extracted from the condition template at record time.
   *  When the visual engine's NCC score is too low for template_found,
   *  this text is used for a Level-2 OCR coordinate search fallback. */
  ocrText?: string;
}

export interface RegionSignal {
  rect: { x: number; y: number; w: number; h: number };
  /** Window-client-relative rect (screen coords converted via ClientToScreen origin) */
  windowRect?: { x: number; y: number; w: number; h: number };
  ocrKeywords?: string[];
  imageTemplateB64?: string;
  pixelSamples?: Array<{ rx: number; ry: number; color: string }>;
  pHash?: string;
}

export interface ScenarioFingerprint {
  stateId?: string;
  windowTitleIncludes?: string;
  ocrKeywords?: string[];
  imageRegions?: RegionSignal[];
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
  | 'setVar'
  | 'findTemplate'
  | 'clickAt'
  | 'extractContactCard'
  | 'apiCall'
  | 'captureScreenshot'
  // P3: checkpoint steps — mark/check/clear per-item progress for long-running loops
  | 'checkpointCheck'
  | 'checkpointMark'
  | 'checkpointClear';

export interface PackStep {
  id: string;
  type: StepType;
  label?: string;
  anchorId?: string;
  text?: string;
  key?: string;
  button?: 'right';
  count?: number;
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
  // findTemplate / clickAt
  templateB64?: string;
  fromVar?: string;
  offsetX?: number;
  offsetY?: number;
  // extractContactCard / apiCall / loop
  resultVar?: string;
  until?: StepConditionExpect;
  maxIterations?: number;
  // apiCall
  url?: string;
  method?: string;
  bodyVar?: string;
  // P3: checkpoint — run ID and item key support {variable} interpolation
  checkpointId?: string;
  checkpointKey?: string;
}

// PRD 14 v2: 四种环节类型
// - linear:  单状态，固定步骤序列
// - multi:   多状态，按屏幕状态选分支（含可选归一化）
// - loop:    循环采集，重复执行直到退出条件
// - monitor: 监控触发，等待触发条件后继续
export type PackSegmentType = 'linear' | 'multi' | 'loop' | 'monitor';

/** 归一化配置：执行多状态分支前先把 UI 调到确定状态 */
export interface NormalizationConfig {
  templateB64: string;   // 要反复查找的图像模板
  offsetX: number;       // 找到模板后点击的 x 偏移
  offsetY: number;       // 找到模板后点击的 y 偏移
  findLabel?: string;    // 可读标签
  maxRounds?: number;    // 安全上限，默认 5
}

/** 监控触发配置 */
export interface MonitorConfig {
  type: 'new_friend' | 'bubble' | 'text' | 'image';
  intervalMs?: number;         // 轮询间隔，默认 3000
  text?: string;               // type='text' 时要检测的文字
  templateB64?: string;        // type='image'/'bubble'/'new_friend' 时的模板
}

export interface PackSegment {
  id: string;
  name: string;
  type: PackSegmentType;
  // type='linear' | 'loop': 指向 PackDef.steps 里属于本段的 step.id
  stepIds?: string[];
  // type='multi': 指向自动生成的 multi_scenario AtomDef.id
  atomId?: string;
  // type='multi' 可选：归一化配置
  normalizationConfig?: NormalizationConfig;
  // type='loop': 循环采集配置
  loopUntil?: 'scroll_unchanged' | 'manual' | 'max_iterations';
  loopMaxIterations?: number;
  loopResultVar?: string;
  loopExtractType?: 'contact_card' | 'ocr' | 'none';
  // type='monitor': 监控触发配置
  monitorConfig?: MonitorConfig;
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
  /** DPI scale factor at recording time (PRD §8.3). E.g. 2.25 for 225%. */
  recordedDpiScale?: number;
  steps: PackStep[];
  segments?: PackSegment[];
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
  /** true = 执行完循环回来继续识别（归一化分支）；absent/false = 执行完退出，继续下一步（终点分支） */
  isNormalization?: boolean;
}

// ── Control pack parameterization ──

export type ParamType = 'text' | 'number' | 'select' | 'image';

export interface ParamDef {
  name: string;
  type: ParamType;
  label: string;
  required: boolean;
  default?: string;
  options?: string[];
  description?: string;
}

export interface ReturnDef {
  name: string;
  type: 'text' | 'image' | 'json';
  label: string;
  source: string;         // variable name in ctx.variables
  description?: string;
}

export interface ControlPack extends PackDef {
  /** Display category: "messaging" | "data_collection" | "navigation" | "custom" */
  category?: string;
  /** Target platform: "wechat" | "wecom" | "xhs" | "douyin" */
  platform?: string;
  /** Input parameter schema */
  params: ParamDef[];
  /** Output value definitions */
  returns: ReturnDef[];
}

// ── Pack execution result ──

export interface PackExecutionResult {
  packId: string;
  status: 'done' | 'failed' | 'aborted';
  startedAt: string;
  finishedAt: string;
  returns: Record<string, unknown>;
  error?: string;
  logs?: Array<{ stepId: string; type: string; detail: string; at: string }>;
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
  /** Max loop iterations when normalization branches exist; default 5 */
  maxNormRounds?: number;
}
