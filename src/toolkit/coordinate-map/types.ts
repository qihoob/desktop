export type AnchorType =
  | 'Point'
  | 'Area'
  | 'List'
  | 'Input'
  | 'DynamicText'
  | 'Popup'
  | 'Modal'
  | 'Stateful'
  | 'DomElement';

export interface AnchorDef {
  id: string;
  type: AnchorType;
  x?: number;
  y?: number;
  w?: number;
  h?: number;
  selector?: string; // DomElement only
  ocr_hint?: string;
  stale?: boolean;
}

export interface StateAnchors {
  [anchorId: string]: AnchorDef;
}

export interface CoordMapYaml {
  group: string;
  version: string;
  states: {
    [stateName: string]: StateAnchors;
  };
}
