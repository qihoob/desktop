export type RecorderState = 'idle' | 'recording' | 'paused';

export interface RecorderBounds {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface RecorderStatus {
  state: RecorderState;
  sessionId: string | null;
  groupId: string | null;
  label: string | null;
  stepCount: number;
  bounds: RecorderBounds | null;
  lastError?: string;
  recentSteps?: RecorderStep[];
  mode?: 'single' | 'multi';
  branchIndex?: number;
  branchTotal?: number;
  // PRD 14 §6.4 / §7.2 — surface segment context to the floating console so
  // users see "正在录：环节 N · 第 M 种" without leaving the target window.
  // Populated by the renderer via `as:recorder-set-context` before/during
  // a recording session.
  targetName?: string;     // operation target (PackDef.name) being authored
  segmentName?: string;    // current segment name
  branchLabel?: string;    // current branch name (multi only)
  /** DPI scale factor at the time recording started (PRD §8.3). E.g. 2.25 for 225%. */
  dpiScale?: number;
  /** Branch recording mode: 'if-then' or 'if-else' when inside a conditional branch. */
  injectionMode?: 'root' | 'if-then' | 'if-else';
}

export type RecorderStepType = 'click' | 'scroll' | 'input' | 'key' | 'captureScreenshot' | 'if';

export interface RecorderStep {
  id: string;
  seq: number;
  type: RecorderStepType;
  ts: number;
  x?: number;
  y?: number;
  button?: string;
  count?: number;
  direction?: 'up' | 'down';
  amount?: number;
  text?: string;
  key?: string;
  clearFirst?: boolean;
  /** Legacy base64 template (old auto-augment path). Prefer templateFile for new recordings. */
  imageTemplate?: string;
  /** Absolute path to the saved PNG template file (new explicit recording path). */
  templateFile?: string;
  ocrAnchor?: { text: string; offset: [number, number] } | null;
  /** For ocrSearch steps: the text to find and click */
  searchText?: string;
  /** captureScreenshot / ocrExtract fields */
  variable?: string;
  regionW?: number;
  regionH?: number;
  /** Condition template for 'if' steps */
  conditionTemplateFile?: string;
  conditionImageTemplate?: string;
  /** Sub-steps for 'if' branches */
  then?: RecorderStep[];
  else?: RecorderStep[];
}
