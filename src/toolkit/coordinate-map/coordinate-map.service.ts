import { Injectable } from '@nestjs/common';
import { readFileSync } from 'fs';
import { load as yamlLoad } from 'js-yaml';
import type { AnchorDef, CoordMapYaml, StateAnchors } from './types';

@Injectable()
export class CoordinateMapService {
  private maps = new Map<string, CoordMapYaml>();

  load(groupId: string, yamlPath: string): void {
    const raw = readFileSync(yamlPath, 'utf8');
    const data = yamlLoad(raw) as CoordMapYaml;
    this.maps.set(groupId, data);
  }

  getAnchor(groupId: string, state: string, anchorId: string): AnchorDef | null {
    const map = this.maps.get(groupId);
    if (!map) return null;
    const anchors = (map.states[state] ?? map.states['*']) as StateAnchors | undefined;
    const anchor = anchors?.[anchorId] as AnchorDef | undefined;
    if (anchor) return anchor;
    // Fallback: search all states — allows recorded steps to be found even when
    // state detection returns an empty/different value than the state they were saved under.
    for (const stateAnchors of Object.values(map.states)) {
      const found = (stateAnchors as StateAnchors)[anchorId] as AnchorDef | undefined;
      if (found) return found;
    }
    return null;
  }

  getStateAnchors(groupId: string, state: string): StateAnchors {
    const map = this.maps.get(groupId);
    if (!map) return {};
    const anchors = (map.states[state] ?? map.states['*']) as StateAnchors | undefined;
    return anchors ?? {};
  }

  markStale(groupId: string, state: string, anchorId: string): void {
    const map = this.maps.get(groupId);
    if (!map?.states[state]?.[anchorId]) return;
    map.states[state][anchorId].stale = true;
  }

  getVersion(groupId: string): string | null {
    return this.maps.get(groupId)?.version ?? null;
  }
}
