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
    const anchors = map.states[state] ?? map.states['*'];
    if (!anchors) return null;
    const anchor = anchors[anchorId];
    if (!anchor) return null;
    return anchor;
  }

  getStateAnchors(groupId: string, state: string): StateAnchors {
    const map = this.maps.get(groupId);
    if (!map) return {};
    return map.states[state] ?? map.states['*'] ?? {};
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
