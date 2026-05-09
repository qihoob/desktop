export type {
  AtomDef,
  AtomScenarioDef,
  AtomSubtype,
  MonitorConfig,
  NormalizationConfig,
  PackDef,
  PackSegment,
  PackSegmentType,
  PackStep,
  RegionSignal,
  ScenarioFingerprint,
  StepCondition,
  StepConditionExpect,
  StepRegion,
  StepType,
} from '@shared/anchor-studio-schema';

export type AnchorType =
  | 'Point' | 'Area' | 'List' | 'Input' | 'DynamicText'
  | 'Popup' | 'Modal' | 'Stateful' | 'DomElement';

export interface Rect { x: number; y: number; w: number; h: number; }

export interface SubAnchorDef {
  relX: number;
  relY: number;
  w: number;
  h: number;
  label?: string;
}

export interface AnchorDef {
  id: string;
  type: AnchorType;
  // Point
  x?: number;
  y?: number;
  verifyText?: string;
  ocrOffset?: [number, number];
  imageTemplateB64?: string;
  /** Path to the PNG template file on disk (preferred over imageTemplateB64 for new recordings). */
  templateFile?: string;
  // Rect-based (Area / Input / DynamicText / List / Stateful)
  rect?: Rect;
  // List
  itemHeight?: number;
  scrollDirection?: 'vertical' | 'horizontal';
  itemAnchors?: Record<string, SubAnchorDef>;
  // Input
  expectedPlaceholder?: string;
  // Popup
  triggerAnchor?: string;
  appearCheck?: { ocrKeywords: string[] };
  itemPatterns?: Record<string, { keywords: string[] }>;
  // Modal
  confirmAnchor?: SubAnchorDef;
  cancelAnchor?: SubAnchorDef;
  isSystemDialog?: boolean;
  // Stateful
  onPattern?: { colorDominant?: string; ocrKeywords?: string[] };
  offPattern?: { colorDominant?: string; ocrKeywords?: string[] };
  // DomElement
  primarySelector?: string;
  fallbackSelectors?: string[];
  expectedRole?: string;
  // Runtime
  stale?: boolean;
}

export interface OcrRule {
  keywords: string[];
  region?: Rect;
  minConfidence?: number;
}

export interface StateDefinition {
  name: string;
  display?: string;
  ocrRules?: OcrRule[];
  windowTitle?: string;
  anchorVisible?: string;
}

export interface CoordMapDoc {
  platform: string;
  version: string;
  lockedSize?: { width: number; height: number };
  states: Record<string, Record<string, AnchorDef>>;
}

export interface StatesDoc {
  platform: string;
  version: string;
  states: Record<string, StateDefinition>;
}

export interface GroupMeta {
  id: string;
  displayName: string;
  type: 'native_app' | 'embedded_web';
  screenshotB64?: string;
}

export type CanvasMode = 'idle' | 'placing-point' | 'drawing-rect';

export type ActiveTab = 'annotate' | 'pack';

export type StudioTabKey = 'installed-packs' | 'recording-workbench' | 'legacy-annotate';

export interface OcrCandidate { text: string; box: [number, number, number, number]; }

export const ANCHOR_COLORS: Record<AnchorType, string> = {
  Point: '#6366F1', Area: '#10B981', List: '#F59E0B', Input: '#3B82F6',
  DynamicText: '#8B5CF6', Popup: '#EC4899', Modal: '#EF4444',
  Stateful: '#06B6D4', DomElement: '#84CC16',
};

export const ANCHOR_TAG_COLOR: Record<AnchorType, string> = {
  Point: 'purple', Area: 'green', List: 'gold', Input: 'blue',
  DynamicText: 'violet', Popup: 'magenta', Modal: 'red',
  Stateful: 'cyan', DomElement: 'lime',
};
