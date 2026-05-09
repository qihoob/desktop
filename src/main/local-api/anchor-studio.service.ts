import { Injectable, OnModuleInit } from '@nestjs/common';
import { ipcMain, type WebContents } from 'electron';
import { join } from 'path';
import { mkdirSync, readFileSync, writeFileSync, existsSync, readdirSync, unlinkSync } from 'fs';
import { load as yamlLoad, dump as yamlDump } from 'js-yaml';
import { GROUPS_DIR } from '../config/paths';
import { DoubleOcrService } from '../../toolkit/ocr/double-ocr.service';
import { WindowBindService } from '../window-bind/window-bind.service';
import { CoordinateMapService } from '../../toolkit/coordinate-map/coordinate-map.service';
import { StateDetectorService } from '../state/state-detector.service';
import { PackResolverService, type AtomDef } from '../resolver/pack-resolver.service';
import type { ScenarioFingerprint } from '@shared/anchor-studio-schema';
import { PackRunnerService } from '../pack-runtime/pack-runner.service';
import type { AtomMatchResult, AtomSelectFailure, ExecTraceEvent, ScenarioValidationResult, TraceOverlay } from '../pack-runtime/step-executor.service';
import { VisualEngineService } from '../../toolkit/visual-engine/visual-engine.service';
import { BackendHttpService } from '../bridge/backend-http.service';

export interface GroupMeta {
  id: string;
  displayName: string;
  type: 'native_app' | 'embedded_web';
}

interface ApiGroupsRes { items: Array<{ id: string; display_name: string; type: string }> }
interface ApiDocsRes   { coord_map: unknown; states: unknown }
interface ApiItemsRes<T> { items: Array<T> }

@Injectable()
export class AnchorStudioService implements OnModuleInit {
  private activeGroupId: string | null = null;
  private lastAtomFailure: (AtomSelectFailure & { screenshotB64?: string }) | null = null;
  private traceOverlay: TraceOverlay | null = null;

  constructor(
    private readonly ocr: DoubleOcrService,
    private readonly windowBind: WindowBindService,
    private readonly coordMap: CoordinateMapService,
    private readonly stateDetector: StateDetectorService,
    private readonly packResolver: PackResolverService,
    private readonly packRunner: PackRunnerService,
    private readonly http: BackendHttpService,
    private readonly visualEngine: VisualEngineService,
  ) {}

  setTraceOverlay(ctrl: TraceOverlay): void {
    this.traceOverlay = ctrl;
  }

  onModuleInit(): void {
    this.packRunner.setVisualEngine(this.visualEngine);
    // Pre-warm visual engine + OCR so models load in background before first use
    void this.visualEngine.warmup().catch(() => {});
    void this.ocr.warmup().catch(() => { /* best-effort */ });
  }

  registerIpc(): void {
    ipcMain.handle('as:list-groups', async () => this.listGroups());
    ipcMain.handle('as:create-group', (_, meta: GroupMeta) => {
      this.createGroup(meta);
    });
    ipcMain.handle('as:set-active-group', (_, id: string | null) => {
      this.activeGroupId = id;
    });
    ipcMain.handle('as:take-screenshot', (_, sessionId: string) => this.takeScreenshot(sessionId));
    ipcMain.handle('as:capture-fingerprint', (_, sessionId: string) => this.captureFingerprint(sessionId));
    ipcMain.handle('as:export-group-docs', (_, docs: { coordMap: unknown; statesDoc: unknown }) =>
      { this.exportGroupDocs(docs); });
    ipcMain.handle('as:push-review', () => this.pushReview());
    ipcMain.handle('as:auto-detect', (_, imageB64: string) => this.autoDetect(imageB64));
    ipcMain.handle('as:load-group-docs', () => this.loadGroupDocs());
    ipcMain.handle('as:load-packs', () => this.loadPacks());
    ipcMain.handle('as:save-pack', (_, pack: unknown) =>
      { this.savePack(pack as { id: string }); });
    ipcMain.handle('as:delete-pack', (_, id: string) =>
      { this.deletePack(id); });
    ipcMain.handle('as:sync-all', () => this.syncAllToBackend());
    ipcMain.handle('as:load-atoms', () => this.loadAtoms());
    ipcMain.handle('as:save-atom', (_, atom: AtomDef) =>
      { this.saveAtom(atom); });
    ipcMain.handle('as:delete-atom', (_, id: string) =>
      { this.deleteAtom(id); });
    ipcMain.handle('as:match-atom', (_, sessionId: string, atomId: string) => this.matchAtom(sessionId, atomId));
    ipcMain.handle('as:run-atom', (_, sessionId: string, atomId: string, scenarioId?: string, variables?: Record<string, string>, skipAnchorResolution?: boolean, trialMode?: boolean) =>
      this.runAtom(sessionId, atomId, scenarioId, variables, skipAnchorResolution, trialMode));
    ipcMain.handle('as:run-branch-trace', (event, sessionId: string, atomId: string, scenarioId: string) =>
      this.runAtomTraced(event.sender, sessionId, atomId, scenarioId));
    ipcMain.handle('as:validate-scenario', (_, sessionId: string, atomId: string, scenarioId: string) =>
      this.validateScenario(sessionId, atomId, scenarioId));
    ipcMain.handle('as:get-last-atom-failure', () => this.getLastAtomFailure());
    ipcMain.handle('as:run-pack', (_, sessionId: string, packId: string, variables?: Record<string, string>, stepTextOverrides?: Record<string, string>) =>
      this.runPack(sessionId, packId, variables, stepTextOverrides).catch((err: unknown) => {
        // eslint-disable-next-line no-console
        console.error('[as:run-pack]', err instanceof Error ? err.stack ?? err.message : String(err));
        throw err;
      }),
    );
    ipcMain.handle('as:stop-pack', (_, sessionId: string) => {
      this.packRunner.stop(sessionId);
    });
  }

  private async tryBackend<T>(path: string, map: (res: unknown) => T | null, label: string): Promise<T | null> {
    if (!this.http.isConfigured) return null;
    try {
      return map(await this.http.get(path));
    } catch (e) {
      // eslint-disable-next-line no-console
      console.warn(`[AnchorStudio] ${label} failed, falling back to local:`, e);
      return null;
    }
  }

  private readGroupYaml(groupId: string, filename: string): string {
    try { return readFileSync(join(GROUPS_DIR, groupId, filename), 'utf8'); } catch { return ''; }
  }

  private async listGroups(): Promise<GroupMeta[]> {
    const remote = await this.tryBackend('/anchor-studio/groups', (res) => {
      const r = res as ApiGroupsRes;
      return r.items.length ? r.items.map((g) => ({ id: g.id, displayName: g.display_name, type: g.type as GroupMeta['type'] })) : null;
    }, 'list groups');
    if (remote) return remote;
    if (!existsSync(GROUPS_DIR)) return [];
    return readdirSync(GROUPS_DIR, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .flatMap((d) => {
        const metaPath = join(GROUPS_DIR, d.name, 'group.yml');
        if (!existsSync(metaPath)) return [];
        return [yamlLoad(readFileSync(metaPath, 'utf8')) as GroupMeta];
      });
  }

  private createGroup(meta: GroupMeta): void {
    const dir = join(GROUPS_DIR, meta.id);
    mkdirSync(join(dir, 'packs'), { recursive: true });
    mkdirSync(join(dir, 'packs-v2'), { recursive: true });
    mkdirSync(join(dir, 'atoms'), { recursive: true });
    writeFileSync(join(dir, 'group.yml'), yamlDump(meta), 'utf8');
    if (!existsSync(join(dir, 'coord-map.yml'))) {
      writeFileSync(join(dir, 'coord-map.yml'),
        yamlDump({ platform: meta.id, version: '1.0.0', states: {} }), 'utf8');
    }
    if (!existsSync(join(dir, 'states.yml'))) {
      writeFileSync(join(dir, 'states.yml'),
        yamlDump({ platform: meta.id, version: '1.0.0', states: { main: { name: 'main', display: '主界面' } } }), 'utf8');
    }
  }

  private async takeScreenshot(sessionId: string): Promise<string> {
    const session = this.windowBind.sessions.get(sessionId);
    const hwnd = session?.hwnd ?? undefined;
    // After lockWindow, Chromium's async layout pass can leave GetClientRect
    // at 0×0 for a few frames.  Retry briefly so screenshot_mss.py doesn't
    // fail on a zero-size monitor rect.
    const deadline = Date.now() + 500;
    let lastError: unknown;
    while (Date.now() < deadline) {
      try {
        const result = await this.visualEngine.screenshot({ hwnd });
        return result.pngBase64;
      } catch (e) {
        lastError = e;
        await new Promise((r) => setTimeout(r, 30));
      }
    }
    throw lastError;
  }

  private async autoDetect(imageB64: string): Promise<Array<{ text: string; box: number[] }>> {
    const result = await this.ocr.recognize({ image_b64: imageB64 });
    return result.boxes.map((b) => ({ text: b.text, box: b.box }));
  }

  private async captureFingerprint(sessionId: string): Promise<ScenarioFingerprint | null> {
    if (!this.activeGroupId) return null;
    const [stateId, imageB64] = await Promise.all([
      this.stateDetector.detect(this.activeGroupId, sessionId),
      this.takeScreenshot(sessionId),
    ]);
    const result = await this.ocr.recognize({ image_b64: imageB64 });
    const ocrKeywords = [...new Set(result.boxes
      .map((box) => box.text.trim())
      .filter((text) => text.length >= 2)
      .slice(0, 8))];
    if (!stateId && ocrKeywords.length === 0) return null;
    return {
      stateId: stateId ?? undefined,
      ocrKeywords: ocrKeywords.length ? ocrKeywords : undefined,
    };
  }

  private saveGroupFile(filename: string, yaml: string): void {
    const dir = this.activeGroupId ? join(GROUPS_DIR, this.activeGroupId) : process.cwd();
    if (this.activeGroupId && !existsSync(dir)) mkdirSync(dir, { recursive: true });
    const filePath = join(dir, filename);
    writeFileSync(filePath, yaml, 'utf8');
    if (!this.activeGroupId) return;
    if (filename === 'coord-map.yml') {
      try { this.coordMap.load(this.activeGroupId, filePath); } catch { /* ignore */ }
    } else if (filename === 'states.yml') {
      this.stateDetector.invalidateCache(this.activeGroupId);
    }
  }

  private exportGroupDocs(docs: { coordMap: unknown; statesDoc: unknown }): void {
    this.saveGroupFile('coord-map.yml', yamlDump(docs.coordMap, { indent: 2 }));
    this.saveGroupFile('states.yml', yamlDump(docs.statesDoc, { indent: 2 }));
    const activeGroupId = this.activeGroupId;
    if (this.http.isConfigured && activeGroupId) {
      this.http.put(`/anchor-studio/groups/${activeGroupId}/docs`, {
        coord_map: docs.coordMap, states: docs.statesDoc,
      }).catch((e: unknown) => { console.warn('[AnchorStudio] Backend save group docs failed:', e); /* eslint-disable-line no-console */ });
    }
  }

  private legacyPacksDir(): string | null {
    if (!this.activeGroupId) return null;
    return join(GROUPS_DIR, this.activeGroupId, 'packs');
  }

  private packsV2Dir(): string | null {
    if (!this.activeGroupId) return null;
    return join(GROUPS_DIR, this.activeGroupId, 'packs-v2');
  }

  private atomsDir(): string | null {
    if (!this.activeGroupId) return null;
    return join(GROUPS_DIR, this.activeGroupId, 'atoms');
  }

  private async loadGroupDocs(): Promise<{ coordMap: unknown; statesDoc: unknown } | null> {
    if (this.activeGroupId) {
      const remote = await this.tryBackend(`/anchor-studio/groups/${this.activeGroupId}/docs`, (res) => {
        const r = res as ApiDocsRes;
        return r.coord_map && r.states ? { coordMap: r.coord_map, statesDoc: r.states } : null;
      }, 'load group docs');
      if (remote) return remote;
    } else {
      return null;
    }
    const groupDir = join(GROUPS_DIR, this.activeGroupId);
    const coordMapPath = join(groupDir, 'coord-map.yml');
    const statesPath = join(groupDir, 'states.yml');
    if (!existsSync(coordMapPath) || !existsSync(statesPath)) return null;
    return {
      coordMap: yamlLoad(readFileSync(coordMapPath, 'utf8')),
      statesDoc: yamlLoad(readFileSync(statesPath, 'utf8')),
    };
  }

  private async loadPacks(): Promise<unknown[]> {
    if (!this.activeGroupId) return [];
    const remote = await this.tryBackend(`/anchor-studio/groups/${this.activeGroupId}/packs`, (res) => {
      const r = res as ApiItemsRes<{ pack_id: string; data: unknown }>;
      return r.items.map((i) => i.data);
    }, 'load packs');
    return remote ?? this.packResolver.listAll(this.activeGroupId);
  }

  private savePack(pack: { id: string }): void {
    const activeGroupId = this.activeGroupId;
    const dir = this.packsV2Dir();
    if (!dir) return;
    if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, `${pack.id}.json`), JSON.stringify({ schemaVersion: '1.0', ...pack }, null, 2), 'utf8');
    if (activeGroupId) this.packResolver.invalidateCache(activeGroupId);
    if (this.http.isConfigured && activeGroupId) {
      this.http.put(`/anchor-studio/groups/${activeGroupId}/packs/${pack.id}`, { data: pack })
        .catch((e: unknown) => { console.warn('[AnchorStudio] Backend save pack failed:', e); /* eslint-disable-line no-console */ });
    }
  }

  private deletePack(id: string): void {
    const activeGroupId = this.activeGroupId;
    const packsV2Dir = this.packsV2Dir();
    const legacyPacksDir = this.legacyPacksDir();
    const candidates = [
      packsV2Dir ? join(packsV2Dir, `${id}.json`) : null,
      legacyPacksDir ? join(legacyPacksDir, `${id}.yml`) : null,
    ].filter((filePath): filePath is string => Boolean(filePath));
    if (candidates.length === 0) return;
    for (const filePath of candidates) {
      try { unlinkSync(filePath); } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
      }
    }
    if (this.http.isConfigured && activeGroupId) {
      this.http.delete(`/anchor-studio/groups/${activeGroupId}/packs/${id}`)
        .catch((e: unknown) => { console.warn('[AnchorStudio] Backend delete pack failed:', e); /* eslint-disable-line no-console */ });
    }
    if (activeGroupId) this.packResolver.invalidateCache(activeGroupId);
  }

  private async loadAtoms(): Promise<AtomDef[]> {
    if (!this.activeGroupId) return [];
    const remote = await this.tryBackend(`/anchor-studio/groups/${this.activeGroupId}/atoms`, (res) => {
      const r = res as ApiItemsRes<{ atom_id: string; data: AtomDef }>;
      return r.items.map((i) => i.data);
    }, 'load atoms');
    return remote ?? this.packResolver.listAtoms(this.activeGroupId);
  }

  private saveAtom(atom: AtomDef): void {
    const activeGroupId = this.activeGroupId;
    const dir = this.atomsDir();
    if (!dir) return;
    if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, `${atom.id}.json`), JSON.stringify({ schemaVersion: '1.0', ...atom }, null, 2), 'utf8');
    if (activeGroupId) this.packResolver.invalidateCache(activeGroupId);
    if (this.http.isConfigured && activeGroupId) {
      this.http.put(`/anchor-studio/groups/${activeGroupId}/atoms/${atom.id}`, { data: atom })
        .catch((e: unknown) => { console.warn('[AnchorStudio] Backend save atom failed:', e); /* eslint-disable-line no-console */ });
    }
  }

  private deleteAtom(id: string): void {
    const activeGroupId = this.activeGroupId;
    const dir = this.atomsDir();
    if (!dir) return;
    try { unlinkSync(join(dir, `${id}.json`)); } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
    }
    if (this.http.isConfigured && activeGroupId) {
      this.http.delete(`/anchor-studio/groups/${activeGroupId}/atoms/${id}`)
        .catch((e: unknown) => { console.warn('[AnchorStudio] Backend delete atom failed:', e); /* eslint-disable-line no-console */ });
    }
    if (activeGroupId) this.packResolver.invalidateCache(activeGroupId);
  }

  private async matchAtom(sessionId: string, atomId: string): Promise<AtomMatchResult[]> {
    if (!this.activeGroupId) throw new Error('No active group');
    return this.packRunner.previewAtomMatches(sessionId, this.activeGroupId, atomId);
  }

  private async captureAtomFailure(sessionId: string): Promise<void> {
    const failure = this.packRunner.getLastAtomFailure();
    if (failure) {
      const session = this.windowBind.sessions.get(sessionId);
      const screenshotB64 = await this.visualEngine.screenshot({ hwnd: session?.hwnd ?? undefined })
        .then((r) => r.pngBase64).catch(() => undefined);
      this.lastAtomFailure = { ...failure, screenshotB64 };
    } else {
      this.lastAtomFailure = null;
    }
  }

  private async runAtom(
    sessionId: string,
    atomId: string,
    scenarioId?: string,
    variables: Record<string, string> = {},
    skipAnchorResolution = false,
    trialMode = false,
  ): Promise<AtomMatchResult> {
    if (!this.activeGroupId) throw new Error('No active group');
    try {
      const result = await this.packRunner.runAtom(
        sessionId, this.activeGroupId, atomId, scenarioId, variables, undefined,
        skipAnchorResolution ? { skipAnchorResolution: true } : trialMode ? { trialMode: true } : undefined,
      );
      this.lastAtomFailure = null;
      return result;
    } catch (err) {
      await this.captureAtomFailure(sessionId);
      throw err;
    }
  }

  private async runAtomTraced(sender: WebContents, sessionId: string, atomId: string, scenarioId: string): Promise<AtomMatchResult> {
    if (!this.activeGroupId) throw new Error('No active group');

    const atom = this.packResolver.resolveAtom(this.activeGroupId, atomId);
    const scenario = atom?.scenarios?.find((s) => s.id === scenarioId);
    const overlaySteps = (scenario?.steps ?? []).map((s) => ({ id: s.id, type: s.type, label: s.label ?? s.type }));

    this.traceOverlay?.open(scenario?.name ?? atomId, overlaySteps);

    const forward = (evt: ExecTraceEvent) => {
      try { sender.send('as:branch-trace-event', evt); } catch { /* renderer closed */ }
      this.traceOverlay?.send(evt);
    };
    try {
      const result = await this.packRunner.runAtom(sessionId, this.activeGroupId, atomId, scenarioId, {}, forward, { skipAnchorResolution: true });
      this.lastAtomFailure = null;
      return result;
    } catch (err) {
      await this.captureAtomFailure(sessionId);
      throw err;
    } finally {
      setTimeout(() => { this.traceOverlay?.close(); }, 3000);
    }
  }

  private async validateScenario(sessionId: string, atomId: string, scenarioId: string): Promise<ScenarioValidationResult> {
    if (!this.activeGroupId) throw new Error('No active group');
    return this.packRunner.validateScenario(sessionId, this.activeGroupId, atomId, scenarioId);
  }

  private getLastAtomFailure(): (AtomSelectFailure & { screenshotB64?: string }) | null {
    return this.lastAtomFailure;
  }

  private async runPack(sessionId: string, packId: string, variables: Record<string, string> = {}, stepTextOverrides: Record<string, string> = {}): Promise<void> {
    if (!this.activeGroupId) throw new Error('No active group');
    await this.packRunner.run(sessionId, this.activeGroupId, packId, variables, stepTextOverrides);
  }

  private async syncAllToBackend(): Promise<{ ok: boolean; synced?: number; error?: string }> {
    if (!this.activeGroupId) return { ok: false, error: 'No active group' };
    if (!this.http.isConfigured) return { ok: false, error: 'Backend not configured' };

    const groupId = this.activeGroupId;
    const groupDir = join(GROUPS_DIR, groupId);

    let groupMeta: GroupMeta | undefined;
    try { groupMeta = yamlLoad(readFileSync(join(groupDir, 'group.yml'), 'utf8')) as GroupMeta; } catch { /* ignore */ }

    const payload = {
      group: {
        id: groupId,
        displayName: groupMeta?.displayName ?? groupId,
        type: groupMeta?.type ?? 'native_app',
      },
      group_docs: {
        coord_map: this.readGroupYaml(groupId, 'coord-map.yml'),
        states: this.readGroupYaml(groupId, 'states.yml'),
      },
      packs: this.packResolver.listAll(groupId),
      atoms: this.packResolver.listAtoms(groupId),
    };

    try {
      const res = await this.http.post('/anchor-studio/sync', payload) as { synced: number };
      return { ok: true, synced: res.synced };
    } catch (err) {
      return { ok: false, error: String(err) };
    }
  }

  private async pushReview(): Promise<{ ok: boolean; error?: string }> {
    if (!this.activeGroupId) return { ok: false, error: 'No active group' };
    if (!this.http.isConfigured) return { ok: false, error: 'Backend not configured' };

    const coordMap = this.readGroupYaml(this.activeGroupId, 'coord-map.yml');
    const states = this.readGroupYaml(this.activeGroupId, 'states.yml');
    if (!coordMap || !states) return { ok: false, error: 'coord-map.yml or states.yml missing' };

    try {
      const res = await this.http.post('/coord-maps/review', {
        group_id: this.activeGroupId,
        coord_map: coordMap,
        states,
        nav: this.readGroupYaml(this.activeGroupId, 'navigation.yml'),
      });
      return (res as { ok: boolean }).ok ? { ok: true } : { ok: false, error: JSON.stringify(res) };
    } catch (err) {
      return { ok: false, error: String(err) };
    }
  }
}
