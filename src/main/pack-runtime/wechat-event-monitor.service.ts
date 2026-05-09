import { Injectable } from '@nestjs/common';
import { LockService } from '../window-bind/lock.service';
import { WindowBindService } from '../window-bind/window-bind.service';
import { StepExecutorService, type ExecContext } from './step-executor.service';
import { SessionLogService } from '../session-log/session-log.service';
import { StateDetectorService } from '../state/state-detector.service';
import { DoubleOcrService } from '../../toolkit/ocr/double-ocr.service';
import type { MonitorConfig, PackDef, PackSegment, PackStep } from '@shared/anchor-studio-schema';
import type { VisualEngineService } from '../../toolkit/visual-engine/visual-engine.service';
import { humanDelay } from './human-delay';

// PRD 14 v2 §九.4 — WechatEventMonitor
// Runs per-session background polling for monitor-trigger segments.
// When trigger fires, executes the remaining pack steps in a FIFO queue
// so concurrent triggers are handled one by one without blocking the UI.

interface MonitorEntry {
  packId: string;
  packName: string;
  groupId: string;
  stepsAfterMonitor: PackStep[];
  baseVars: Record<string, string>;
  stepTextOverrides: Record<string, string>;
  config: MonitorConfig;
  timer: ReturnType<typeof setInterval>;
  abort: AbortController;
  queue: number;
  processing: boolean;
}

@Injectable()
export class WechatEventMonitorService {
  private readonly entries = new Map<string, MonitorEntry>();
  private visualEngine: VisualEngineService | null = null;

  constructor(
    private readonly lock: LockService,
    private readonly windowBind: WindowBindService,
    private readonly executor: StepExecutorService,
    private readonly sessionLog: SessionLogService,
    private readonly stateDetector: StateDetectorService,
    private readonly ocr: DoubleOcrService,
  ) {}

  setVisualEngine(svc: VisualEngineService): void {
    this.visualEngine = svc;
  }

  isMonitoring(sessionId: string): boolean {
    return this.entries.has(sessionId);
  }

  /**
   * Start background monitoring for a pack whose first segment is 'monitor' type.
   * Returns immediately; pack execution happens each time the trigger fires.
   */
  startPackMonitor(
    sessionId: string,
    groupId: string,
    pack: PackDef,
    monitorSegment: PackSegment,
    variables: Record<string, string>,
    stepTextOverrides: Record<string, string>,
  ): void {
    this.stopMonitor(sessionId);

    const config = monitorSegment.monitorConfig;
    if (!config) return;

    const monitorStepIds = new Set(monitorSegment.stepIds ?? []);
    const stepsAfterMonitor = pack.steps.filter((s) => !monitorStepIds.has(s.id));
    const intervalMs = Math.max(2000, config.intervalMs ?? 3000);
    const abort = new AbortController();

    const entry: MonitorEntry = {
      packId: pack.id,
      packName: pack.name,
      groupId,
      stepsAfterMonitor,
      baseVars: { ...variables },
      stepTextOverrides,
      config,
      timer: setInterval(() => { void this.poll(sessionId); }, intervalMs),
      abort,
      queue: 0,
      processing: false,
    };

    this.entries.set(sessionId, entry);

    const sessionLabel = this.windowBind.sessions.get(sessionId)?.label ?? sessionId;
    this.windowBind.sessions.update(sessionId, { packStatus: 'running', currentPackage: pack.id });
    this.sessionLog.append(sessionId, {
      ts: Date.now(), type: 'pack_started',
      packId: pack.id, packName: pack.name, sessionLabel, groupId,
    });
  }

  stopMonitor(sessionId: string): void {
    const entry = this.entries.get(sessionId);
    if (!entry) return;
    clearInterval(entry.timer);
    entry.abort.abort();
    this.entries.delete(sessionId);
    this.windowBind.sessions.update(sessionId, { packStatus: 'idle', currentPackage: null });
  }

  private async poll(sessionId: string): Promise<void> {
    const entry = this.entries.get(sessionId);
    if (!entry || entry.processing) return;
    try {
      if (await this.checkTrigger(sessionId, entry.config)) {
        entry.queue += 1;
        void this.drainQueue(sessionId);
      }
    } catch {
      // polling is best-effort
    }
  }

  private async drainQueue(sessionId: string): Promise<void> {
    const entry = this.entries.get(sessionId);
    if (!entry || entry.processing || entry.queue === 0) return;

    entry.processing = true;
    entry.queue -= 1;

    try {
      const currentState = await this.stateDetector.detect(entry.groupId, sessionId) ?? '';
      const ctx: ExecContext = {
        sessionId,
        groupId: entry.groupId,
        currentState,
        variables: { ...entry.baseVars },
        stepTextOverrides: entry.stepTextOverrides,
        abortSignal: entry.abort.signal,
        isPaused: () => false,
        onTrace: (event) => {
          this.sessionLog.append(sessionId, { ts: Date.now(), ...event } as any);
        },
      };

      for (const step of entry.stepsAfterMonitor) {
        if (entry.abort.signal.aborted) break;
        const caption = step.label ?? step.type;
        ctx.onTrace?.({ type: 'step_started', stepId: step.id, stepType: step.type, stepLabel: caption });
        try {
          await this.executor.execute(step, ctx);
        } catch (err) {
          ctx.onTrace?.({ type: 'step_error', stepId: step.id, stepType: step.type, stepLabel: caption, error: String(err) });
          throw err;
        }
        ctx.onTrace?.({ type: 'step_done', stepId: step.id, stepType: step.type, stepLabel: caption });
        this.sessionLog.append(sessionId, {
          ts: Date.now(), type: 'step_done',
          stepId: step.id, stepType: step.type, stepLabel: step.label,
        });
        if (ctx.returnValue !== undefined) break;
        await humanDelay(step.type);
      }

      this.sessionLog.append(sessionId, { ts: Date.now(), type: 'pack_done', packId: entry.packId });
    } catch (err) {
      if (!entry.abort.signal.aborted) {
        this.sessionLog.append(sessionId, {
          ts: Date.now(), type: 'pack_error', packId: entry.packId, error: String(err),
        });
      }
    } finally {
      const current = this.entries.get(sessionId);
      if (current) {
        current.processing = false;
        if (current.queue > 0) void this.drainQueue(sessionId);
      }
    }
  }

  private async checkTrigger(sessionId: string, config: MonitorConfig): Promise<boolean> {
    if (config.type === 'new_friend') {
      if (config.templateB64) {
        return (await this.executor.resolveTemplatePoint(sessionId, config.templateB64)) !== null;
      }
      // Fallback: OCR scan for the WeChat new-friend badge text
      const text = await this.captureOcrText(sessionId);
      return text.includes('新的朋友') || text.includes('新朋友');
    }

    if (config.type === 'bubble' || config.type === 'image') {
      if (!config.templateB64) return false;
      return (await this.executor.resolveTemplatePoint(sessionId, config.templateB64)) !== null;
    }

    if (config.type === 'text') {
      if (!config.text) return false;
      return (await this.captureOcrText(sessionId)).includes(config.text);
    }

    return false;
  }

  private async captureOcrText(sessionId: string): Promise<string> {
    try {
      if (this.visualEngine) {
        const session = this.lock.getSession(sessionId);
        if (session) {
          const result = await this.visualEngine.captureOcr({ hwnd: session.hwnd });
          return result.boxes.map((b) => b.text).join(' ');
        }
      }
      const shot = await this.lock.captureWindow(sessionId);
      const result = await this.ocr.recognize({ image_b64: shot.pngBase64 });
      return result.boxes.map((b) => b.text).join(' ');
    } catch {
      return '';
    }
  }
}
