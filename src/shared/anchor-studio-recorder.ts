export type RecorderState = 'idle' | 'recording';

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
}

export type RecorderStepType = 'click' | 'scroll' | 'input' | 'key';

export interface RecorderStep {
  id: string;
  seq: number;
  type: RecorderStepType;
  ts: number;
  x?: number;
  y?: number;
  button?: string;
  direction?: 'up' | 'down';
  amount?: number;
  text?: string;
  key?: string;
  imageTemplate?: string;
  ocrAnchor?: { text: string; offset: [number, number] } | null;
}
