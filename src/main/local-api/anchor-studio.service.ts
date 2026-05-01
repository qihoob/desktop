import { Injectable } from '@nestjs/common';
import { ipcMain } from 'electron';
import { join } from 'path';
import { mkdirSync, readFileSync, writeFileSync, existsSync, readdirSync, unlinkSync } from 'fs';
import { load as yamlLoad, dump as yamlDump } from 'js-yaml';
import { GROUPS_DIR } from '../config/paths';
import { ScreenshotService } from '../../toolkit/screenshot/screenshot.service';
import { DoubleOcrService } from '../../toolkit/ocr/double-ocr.service';
import { WindowBindService } from '../window-bind/window-bind.service';
import { CoordinateMapService } from '../../toolkit/coordinate-map/coordinate-map.service';
import { StateDetectorService } from '../state/state-detector.service';
import { PackResolverService, type AtomDef } from '../resolver/pack-resolver.service';
import type { ScenarioFingerprint } from '@shared/anchor-studio-schema';
import { PackRunnerService } from '../pack-runtime/pack-runner.service';
import type { AtomMatchResult } from '../pack-runtime/step-executor.service';

export interface GroupMeta {
  id: string;
  displayName: string;
  type: 'native_app' | 'embedded_web';
}

@Injectable()
export class AnchorStudioService {
  private activeGroupId: string | null = null;

  constructor(
    private readonly screenshot: ScreenshotService,
    private readonly ocr: DoubleOcrService,
    private readonly windowBind: WindowBindService,
    private readonly coordMap: CoordinateMapService,
    private readonly stateDetector: StateDetectorService,
    private readonly packResolver: PackResolverService,
    private readonly packRunner: PackRunnerService,
  ) {}

  registerIpc(): void {
    ipcMain.handle('as:list-groups', () => this.listGroups());
    ipcMain.handle('as:create-group', (_, meta: GroupMeta) => {
      this.createGroup(meta);
    });
    ipcMain.handle('as:set-active-group', (_, id: string | null) => {
      this.activeGroupId = id;
    });
    ipcMain.handle('as:take-screenshot', (_, sessionId: string) => this.takeScreenshot(sessionId));
    ipcMain.handle('as:capture-fingerprint', (_, sessionId: string) => this.captureFingerprint(sessionId));
    ipcMain.handle('as:export-group-docs', (_, docs: { coordMap: unknown; statesDoc: unknown }) => {
      this.exportGroupDocs(docs);
    });
    ipcMain.handle('as:push-review', () => this.pushReview());
    ipcMain.handle('as:auto-detect', (_, imageB64: string) => this.autoDetect(imageB64));
    ipcMain.handle('as:load-group-docs', () => this.loadGroupDocs());
    ipcMain.handle('as:load-packs', () => this.loadPacks());
    ipcMain.handle('as:save-pack', (_, pack: unknown) => {
      this.savePack(pack as { id: string });
    });
    ipcMain.handle('as:delete-pack', (_, id: string) => {
      this.deletePack(id);
    });
    ipcMain.handle('as:load-atoms', () => this.loadAtoms());
    ipcMain.handle('as:save-atom', (_, atom: AtomDef) => {
      this.saveAtom(atom);
    });
    ipcMain.handle('as:delete-atom', (_, id: string) => {
      this.deleteAtom(id);
    });
    ipcMain.handle('as:match-atom', (_, sessionId: string, atomId: string) => this.matchAtom(sessionId, atomId));
    ipcMain.handle('as:run-atom', (_, sessionId: string, atomId: string, scenarioId?: string, variables?: Record<string, string>) =>
      this.runAtom(sessionId, atomId, scenarioId, variables));
    ipcMain.handle('as:run-pack', (_, sessionId: string, packId: string, variables?: Record<string, string>) => this.runPack(sessionId, packId, variables));
    ipcMain.handle('as:stop-pack', (_, sessionId: string) => {
      this.packRunner.stop(sessionId);
    });
  }

  private listGroups(): GroupMeta[] {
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
        yamlDump({ platform: meta.id, version: '1.0.0', states: {} }), 'utf8');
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
        const result = await this.screenshot.capture({ hwnd });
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

  private loadGroupDocs(): { coordMap: unknown; statesDoc: unknown } | null {
    if (!this.activeGroupId) return null;
    const groupDir = join(GROUPS_DIR, this.activeGroupId);
    const coordMapPath = join(groupDir, 'coord-map.yml');
    const statesPath = join(groupDir, 'states.yml');
    if (!existsSync(coordMapPath) || !existsSync(statesPath)) return null;
    return {
      coordMap: yamlLoad(readFileSync(coordMapPath, 'utf8')),
      statesDoc: yamlLoad(readFileSync(statesPath, 'utf8')),
    };
  }

  private loadPacks(): unknown[] {
    if (!this.activeGroupId) return [];
    return this.packResolver.listAll(this.activeGroupId);
  }

  private savePack(pack: { id: string }): void {
    const dir = this.packsV2Dir();
    if (!dir) return;
    if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, `${pack.id}.json`), JSON.stringify({ schemaVersion: '1.0', ...pack }, null, 2), 'utf8');
    if (this.activeGroupId) this.packResolver.invalidateCache(this.activeGroupId);
  }

  private deletePack(id: string): void {
    const packsV2Dir = this.packsV2Dir();
    const legacyPacksDir = this.legacyPacksDir();
    const candidates = [
      packsV2Dir ? join(packsV2Dir, `${id}.json`) : null,
      legacyPacksDir ? join(legacyPacksDir, `${id}.yml`) : null,
    ].filter((filePath): filePath is string => Boolean(filePath));
    if (candidates.length === 0) return;
    for (const filePath of candidates) {
      try {
        unlinkSync(filePath);
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
      }
    }
    if (this.activeGroupId) this.packResolver.invalidateCache(this.activeGroupId);
  }

  private loadAtoms(): AtomDef[] {
    if (!this.activeGroupId) return [];
    return this.packResolver.listAtoms(this.activeGroupId);
  }

  private saveAtom(atom: AtomDef): void {
    const dir = this.atomsDir();
    if (!dir) return;
    if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, `${atom.id}.json`), JSON.stringify({ schemaVersion: '1.0', ...atom }, null, 2), 'utf8');
    if (this.activeGroupId) this.packResolver.invalidateCache(this.activeGroupId);
  }

  private deleteAtom(id: string): void {
    const dir = this.atomsDir();
    if (!dir) return;
    try {
      unlinkSync(join(dir, `${id}.json`));
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
    }
    if (this.activeGroupId) this.packResolver.invalidateCache(this.activeGroupId);
  }

  private async matchAtom(sessionId: string, atomId: string): Promise<AtomMatchResult[]> {
    if (!this.activeGroupId) throw new Error('No active group');
    return this.packRunner.previewAtomMatches(sessionId, this.activeGroupId, atomId);
  }

  private async runAtom(
    sessionId: string,
    atomId: string,
    scenarioId?: string,
    variables: Record<string, string> = {},
  ): Promise<AtomMatchResult> {
    if (!this.activeGroupId) throw new Error('No active group');
    return this.packRunner.runAtom(sessionId, this.activeGroupId, atomId, scenarioId, variables);
  }

  private async runPack(sessionId: string, packId: string, variables: Record<string, string> = {}): Promise<void> {
    if (!this.activeGroupId) throw new Error('No active group');
    await this.packRunner.run(sessionId, this.activeGroupId, packId, variables);
  }

  private async pushReview(): Promise<{ ok: boolean; error?: string }> {
    if (!this.activeGroupId) return { ok: false, error: 'No active group' };

    const backendUrl = process.env['BACKEND_HTTP_URL'] ?? 'http://localhost:8000';
    const token = process.env['BACKEND_TOKEN'] ?? '';
    const groupDir = join(GROUPS_DIR, this.activeGroupId);

    const readYaml = (filename: string): string => {
      try { return readFileSync(join(groupDir, filename), 'utf8'); } catch { return ''; }
    };

    const coordMap = readYaml('coord-map.yml');
    const states = readYaml('states.yml');
    if (!coordMap || !states) return { ok: false, error: 'coord-map.yml or states.yml missing' };

    const url = new URL('/api/v1/coord-maps/review', backendUrl);
    const payload = JSON.stringify({
      group_id:  this.activeGroupId,
      coord_map: coordMap,
      states,
      nav:       readYaml('navigation.yml'),
    });

    try {
      const res = await fetch(url.href, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`,
        },
        body: payload,
        signal: AbortSignal.timeout(15_000),
      });
      const body = await res.text();
      return res.ok ? { ok: true } : { ok: false, error: `HTTP ${String(res.status)}: ${body}` };
    } catch (err) {
      return { ok: false, error: String(err) };
    }
  }
}
