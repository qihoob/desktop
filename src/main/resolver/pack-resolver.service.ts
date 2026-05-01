import { Injectable } from '@nestjs/common';
import { join } from 'path';
import { existsSync, readFileSync, readdirSync } from 'fs';
import { load as yamlLoad } from 'js-yaml';
import { GROUPS_DIR } from '../config/paths';
import type { AtomDef, PackDef, PackStep, StepCondition } from '@shared/anchor-studio-schema';

export type { AtomDef, PackDef, PackStep, StepCondition } from '@shared/anchor-studio-schema';

@Injectable()
export class PackResolverService {
  private packCache = new Map<string, Map<string, PackDef>>();

  private atomCache = new Map<string, Map<string, AtomDef>>();

  listGroups(): string[] {
    if (!existsSync(GROUPS_DIR)) return [];
    return readdirSync(GROUPS_DIR, { withFileTypes: true })
      .filter((e) => e.isDirectory())
      .map((e) => e.name);
  }

  resolve(groupId: string, packId: string): PackDef | null {
    return this.getAllPacks(groupId).get(packId) ?? null;
  }

  listAll(groupId: string): PackDef[] {
    return [...this.getAllPacks(groupId).values()];
  }

  resolveByTriggerState(groupId: string, stateId: string): PackDef[] {
    return this.listAll(groupId).filter((p) => p.triggerState === stateId);
  }

  resolveAtom(groupId: string, atomId: string): AtomDef | null {
    return this.getAllAtoms(groupId).get(atomId) ?? null;
  }

  listAtoms(groupId: string): AtomDef[] {
    return [...this.getAllAtoms(groupId).values()];
  }

  invalidateCache(groupId: string): void {
    this.packCache.delete(groupId);
    this.atomCache.delete(groupId);
  }

  private getAllPacks(groupId: string): Map<string, PackDef> {
    const cached = this.packCache.get(groupId);
    if (cached) return cached;

    const map = new Map<string, PackDef>();
    this.loadYamlPacks(join(GROUPS_DIR, groupId, 'packs'), map);
    this.loadJsonCollection(join(GROUPS_DIR, groupId, 'packs-v2'), map);

    this.packCache.set(groupId, map);
    return map;
  }

  private getAllAtoms(groupId: string): Map<string, AtomDef> {
    const cached = this.atomCache.get(groupId);
    if (cached) return cached;

    const map = new Map<string, AtomDef>();
    this.loadJsonCollection(join(GROUPS_DIR, groupId, 'atoms'), map);
    this.atomCache.set(groupId, map);
    return map;
  }

  private loadYamlPacks(dir: string, map: Map<string, PackDef>): void {
    if (!existsSync(dir)) return;
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (!entry.isFile() || !entry.name.endsWith('.yml')) continue;
      const pack = yamlLoad(readFileSync(join(dir, entry.name), 'utf8')) as PackDef;
      map.set(pack.id, pack);
    }
  }

  private loadJsonCollection<T extends { id: string }>(dir: string, map: Map<string, T>): void {
    if (!existsSync(dir)) return;
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (!entry.isFile() || !entry.name.endsWith('.json')) continue;
      const item = JSON.parse(readFileSync(join(dir, entry.name), 'utf8')) as T;
      map.set(item.id, item);
    }
  }
}
