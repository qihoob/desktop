import { Injectable } from '@nestjs/common';
import { join } from 'path';
import { existsSync, readFileSync } from 'fs';
import { load as yamlLoad } from 'js-yaml';
import { GROUPS_DIR } from '../config/paths';

interface NavEdge {
  from: string;
  to: string;
  packId: string;
}

interface NavDoc {
  edges: NavEdge[];
}

export interface NavPath {
  steps: Array<{ from: string; to: string; packId: string }>;
}

@Injectable()
export class NavigationRunnerService {
  private graphCache = new Map<string, NavEdge[]>();

  /**
   * Find shortest path from `from` to `to` using BFS on the state graph.
   * Returns null if no path exists.
   */
  findPath(groupId: string, from: string, to: string): NavPath | null {
    if (from === to) return { steps: [] };

    const edges = this.loadEdges(groupId);
    const adjacency = new Map<string, NavEdge[]>();
    for (const edge of edges) {
      if (!adjacency.has(edge.from)) adjacency.set(edge.from, []);
      (adjacency.get(edge.from) as NavEdge[]).push(edge);
    }

    // BFS
    const visited = new Set<string>([from]);
    const queue: Array<{ state: string; path: NavEdge[] }> = [{ state: from, path: [] }];

    while (queue.length) {
      // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
      const { state, path } = queue.shift()!; // safe: checked queue.length above
      for (const edge of adjacency.get(state) ?? []) {
        if (visited.has(edge.to)) continue;
        const newPath = [...path, edge];
        if (edge.to === to) return { steps: newPath };
        visited.add(edge.to);
        queue.push({ state: edge.to, path: newPath });
      }
    }

    return null;
  }

  invalidateCache(groupId: string): void {
    this.graphCache.delete(groupId);
  }

  private loadEdges(groupId: string): NavEdge[] {
    const cached = this.graphCache.get(groupId);
    if (cached) return cached;

    const path = join(GROUPS_DIR, groupId, 'navigation.yml');
    if (!existsSync(path)) {
      this.graphCache.set(groupId, []);
      return [];
    }

    const doc = yamlLoad(readFileSync(path, 'utf8')) as NavDoc;
    const edges = doc.edges;
    this.graphCache.set(groupId, edges);
    return edges;
  }
}
