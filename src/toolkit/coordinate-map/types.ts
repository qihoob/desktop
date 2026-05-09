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

/**
 * Anchor definition stored in coord-map.yml.
 *
 * COORDINATE SYSTEM: x, y (and w, h) are **frame-relative** — measured from
 * the top-left corner of GetWindowRect() at recording time.  They must be
 * converted to client-relative with lock.frameToClient() before being passed
 * to any Win32 / visual-engine API that expects client-area coordinates.
 *
 * The recorder (recorder_worker.py → to_relative) uses GetWindowRect bounds
 * as the origin, so saved coordinates include the non-client area offset
 * (title bar + borders).  lock.frameToClient() subtracts those insets.
 */
export interface AnchorDef {
  id: string;
  type: AnchorType;
  /** Frame-relative X offset from GetWindowRect origin. */
  x?: number;
  /** Frame-relative Y offset from GetWindowRect origin. */
  y?: number;
  w?: number;
  h?: number;
  selector?: string; // DomElement only
  ocr_hint?: string;
  verifyText?: string;
  /** [dx, dy] from OCR text-box center to the actual click target. */
  ocrOffset?: [number, number];
  imageTemplateB64?: string;
  /** Absolute path to the PNG template file saved at recording time (preferred over imageTemplateB64). */
  templateFile?: string;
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
