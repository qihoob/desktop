import { Injectable } from '@nestjs/common';
import { ipcMain } from 'electron';
import { WindowBindService } from '../window-bind/window-bind.service';
import { LockService } from '../window-bind/lock.service';
import { PackResolverService } from '../resolver/pack-resolver.service';
import { StateDetectorService } from '../state/state-detector.service';
import { SessionLogService } from '../session-log/session-log.service';
import { DoubleOcrService } from '../../toolkit/ocr/double-ocr.service';
import { StepExecutorService, type AtomMatchResult, type ExecContext } from './step-executor.service';
import type { ScenarioFingerprint } from '@shared/anchor-studio-schema';

interface RunHandle {
  abort: AbortController;
  paused: boolean;
}

@Injectable()
export class PackRunnerService {
  private running = new Map<string, RunHandle>();

  constructor(
    private readonly resolver: PackResolverService,
    private readonly stateDetector: StateDetectorService,
    private readonly executor: StepExecutorService,
    private readonly windowBind: WindowBindService,
    private readonly lock: LockService,
    private readonly ocr: DoubleOcrService,
    private readonly sessionLog: SessionLogService,
  ) {}

  registerIpc(): void {
    ipcMain.handle('pack:run', (_, sessionId: string, groupId: string, packId: string, variables: Record<string, string> = {}) =>
      this.run(sessionId, groupId, packId, variables),
    );
    ipcMain.handle('pack:stop', (_, sessionId: string) => this.stop(sessionId));
    ipcMain.handle('pack:pause', (_, sessionId: string) => this.setPaused(sessionId, true));
    ipcMain.handle('pack:resume', (_, sessionId: string) => this.setPaused(sessionId, false));
  }

  async previewAtomMatches(sessionId: string, groupId: string, atomId: string): Promise<AtomMatchResult[]> {
    const atom = this.resolver.resolveAtom(groupId, atomId);
    if (!atom) throw new Error(`Atom not found: ${atomId}`);
    return this.executor.previewAtomMatches(atom, { groupId, sessionId });
  }

  async runAtom(sessionId: string, groupId: string, atomId: string, preferredScenarioId?: string, variables: Record<string, string> = {}): Promise<AtomMatchResult> {
    this.stop(sessionId);

    const atom = this.resolver.resolveAtom(groupId, atomId);
    if (!atom) throw new Error(`Atom not found: ${atomId}`);

    const abort = new AbortController();
    this.running.set(sessionId, { abort, paused: false });
    this.windowBind.sessions.update(sessionId, { packStatus: 'running', currentPackage: atomId });

    const sessionLabel = this.windowBind.sessions.get(sessionId)?.label ?? sessionId;
    this.sessionLog.append(sessionId, {
      ts: Date.now(), type: 'atom_started',
      atomId, atomName: atom.name, sessionLabel, groupId,
    });

    try {
      const currentState = await this.stateDetector.detect(groupId, sessionId) ?? '';
      const ctx: ExecContext = {
        sessionId,
        groupId,
        currentState,
        variables,
        abortSignal: abort.signal,
        isPaused: () => this.running.get(sessionId)?.paused ?? false,
        onTrace: (event) => {
          if (event.type === 'atom_selected') {
            this.sessionLog.append(sessionId, { ts: Date.now(), ...event });
          }
        },
      };
      const result = await this.executor.runAtom(atom, preferredScenarioId, ctx);
      if (abort.signal.aborted) throw new Error('Aborted');
      this.sessionLog.append(sessionId, {
        ts: Date.now(),
        type: 'atom_done',
        atomId,
        scenarioId: result.scenarioId,
        scenarioName: result.scenarioName,
      });
      this.windowBind.sessions.update(sessionId, { packStatus: 'idle', currentPackage: null });
      return result;
    } catch (err) {
      const aborted = abort.signal.aborted;
      this.sessionLog.append(sessionId, aborted
        ? { ts: Date.now(), type: 'atom_aborted', atomId }
        : { ts: Date.now(), type: 'atom_error', atomId, error: String(err) },
      );
      this.windowBind.sessions.update(sessionId, { packStatus: aborted ? 'idle' : 'error', currentPackage: null });
      if (!aborted) throw err;
      return Promise.reject(err);
    } finally {
      this.running.delete(sessionId);
    }
  }

  async run(sessionId: string, groupId: string, packId: string, variables: Record<string, string> = {}): Promise<void> {
    this.stop(sessionId);

    const pack = this.resolver.resolve(groupId, packId);
    if (!pack) throw new Error(`Pack not found: ${packId}`);

    const abort = new AbortController();
    this.running.set(sessionId, { abort, paused: false });
    this.windowBind.sessions.update(sessionId, { packStatus: 'running', currentPackage: packId });

    const sessionLabel = this.windowBind.sessions.get(sessionId)?.label ?? sessionId;
    this.sessionLog.append(sessionId, {
      ts: Date.now(), type: 'pack_started',
      packId, packName: pack.name, sessionLabel, groupId,
    });

    try {
      const currentState = await this.stateDetector.detect(groupId, sessionId) ?? '';
      if (pack.triggerState && currentState !== pack.triggerState) {
        throw new Error(`Pack "${packId}" expected trigger state "${pack.triggerState}", got "${currentState}"`);
      }
      if (pack.targetAppVersionRange) {
        // eslint-disable-next-line no-console
        console.warn(`[PackRunner] pack "${packId}" declares targetAppVersionRange ${JSON.stringify(pack.targetAppVersionRange)} — version verification not yet supported`);
      }
      if (pack.startFingerprint) {
        await this.assertStartFingerprint(groupId, sessionId, pack.startFingerprint);
      }
      const ctx: ExecContext = {
        sessionId,
        groupId,
        currentState,
        variables,
        abortSignal: abort.signal,
        isPaused: () => this.running.get(sessionId)?.paused ?? false,
      };
      for (const step of pack.steps) {
        if (abort.signal.aborted) break;
        await this.waitIfPaused(sessionId, abort.signal);
        if (abort.signal.aborted) break;
        await this.executor.execute(step, ctx);
        this.sessionLog.append(sessionId, {
          ts: Date.now(), type: 'step_done',
          stepId: step.id, stepType: step.type, stepLabel: step.label,
        });
        if (ctx.returnValue !== undefined) break;
      }
      if (abort.signal.aborted) throw new Error('Aborted');
      if (pack.expectedEndState) {
        const finalState = await this.stateDetector.detect(groupId, sessionId);
        if (finalState !== pack.expectedEndState) {
          throw new Error(`Pack "${packId}" expected end state "${pack.expectedEndState}", got "${finalState ?? ''}"`);
        }
      }
      this.sessionLog.append(sessionId, { ts: Date.now(), type: 'pack_done', packId });
      this.windowBind.sessions.update(sessionId, { packStatus: 'idle', currentPackage: null });
    } catch (err) {
      const aborted = abort.signal.aborted;
      this.sessionLog.append(sessionId, aborted
        ? { ts: Date.now(), type: 'pack_aborted', packId }
        : { ts: Date.now(), type: 'pack_error', packId, error: String(err) },
      );
      this.windowBind.sessions.update(sessionId, { packStatus: aborted ? 'idle' : 'error', currentPackage: null });
      if (!aborted) throw err;
    } finally {
      this.running.delete(sessionId);
    }
  }

  stop(sessionId: string): void {
    this.running.get(sessionId)?.abort.abort();
    this.running.delete(sessionId);
  }

  private async assertStartFingerprint(groupId: string, sessionId: string, fingerprint: ScenarioFingerprint): Promise<void> {
    const currentState = await this.stateDetector.detect(groupId, sessionId);
    if (fingerprint.stateId && currentState !== fingerprint.stateId) {
      throw new Error(`Pack start fingerprint expected state "${fingerprint.stateId}", got "${currentState ?? ''}"`);
    }

    if (fingerprint.ocrKeywords?.length) {
      const shot = await this.lock.captureWindow(sessionId);
      const result = await this.ocr.recognize({ image_b64: shot.pngBase64 });
      const text = result.boxes.map((box) => box.text).join(' ');
      const matched = fingerprint.ocrKeywords.every((keyword) => text.includes(keyword));
      if (!matched) {
        throw new Error(`Pack start fingerprint expected OCR keywords: ${fingerprint.ocrKeywords.join(', ')}`);
      }
    }
  }

  private setPaused(sessionId: string, paused: boolean): void {
    const handle = this.running.get(sessionId);
    if (!handle) return;
    handle.paused = paused;
    const packStatus = paused ? 'paused' : 'running';
    this.windowBind.sessions.update(sessionId, { packStatus });
  }

  private async waitIfPaused(sessionId: string, signal: AbortSignal): Promise<void> {
    while (this.running.get(sessionId)?.paused && !signal.aborted) {
      await new Promise((r) => setTimeout(r, 200));
    }
  }
}
