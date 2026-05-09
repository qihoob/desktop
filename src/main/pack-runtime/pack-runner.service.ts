import { Injectable } from '@nestjs/common';
import { ipcMain, type BrowserWindow } from 'electron';
import { mkdirSync, writeFileSync } from 'fs';
import { resolve } from 'path';
import { WindowBindService } from '../window-bind/window-bind.service';
import { LockService } from '../window-bind/lock.service';
import { PackResolverService } from '../resolver/pack-resolver.service';
import { StateDetectorService } from '../state/state-detector.service';
import { SessionLogService } from '../session-log/session-log.service';
import { DoubleOcrService } from '../../toolkit/ocr/double-ocr.service';
import { StepExecutorService, type AtomMatchResult, type AtomSelectFailure, type ExecContext, type ExecTraceEvent, type ScenarioValidationResult, type TraceOverlay } from './step-executor.service';
import { WechatEventMonitorService } from './wechat-event-monitor.service';
import type { VisualEngineService } from '../../toolkit/visual-engine/visual-engine.service';
import type { ScenarioFingerprint, ControlPack, ParamDef, PackExecutionResult, ReturnDef, PackStep } from '@shared/anchor-studio-schema';
import { NavigationRunnerService } from '../navigation/navigation-runner.service';
import { CheckpointService } from './checkpoint.service';
import { humanDelay } from './human-delay';
import { sleep, AbortError } from '../utils/sleep';
import { IsIconic, IsWindowVisible, ClientToScreen } from '../../toolkit/window-finder/win32-bindings';

interface RunHandle {
  abort: AbortController;
  paused: boolean;
}

@Injectable()
export class PackRunnerService {
  private running = new Map<string, RunHandle>();
  private traceOverlay: TraceOverlay | null = null;
  private userDataDir = '';
  private shellWin: BrowserWindow | null = null;

  constructor(
    private readonly resolver: PackResolverService,
    private readonly stateDetector: StateDetectorService,
    private readonly executor: StepExecutorService,
    private readonly eventMonitor: WechatEventMonitorService,
    private readonly windowBind: WindowBindService,
    private readonly lock: LockService,
    private readonly ocr: DoubleOcrService,
    private readonly sessionLog: SessionLogService,
    private readonly navRunner: NavigationRunnerService,
    private readonly checkpoint: CheckpointService,
  ) {}

  setUserDataDir(dir: string): void {
    this.userDataDir = dir;
  }

  setShellWin(win: BrowserWindow): void {
    this.shellWin = win;
  }

  registerIpc(): void {
    ipcMain.handle('pack:run', (_, sessionId: string, groupId: string, packId: string, variables: Record<string, string> = {}) =>
      this.run(sessionId, groupId, packId, variables),
    );
    ipcMain.handle('pack:stop', (_, sessionId: string) => { this.stop(sessionId); });
    ipcMain.handle('pack:pause', (_, sessionId: string) => { this.setPaused(sessionId, true); });
    ipcMain.handle('pack:resume', (_, sessionId: string) => { this.setPaused(sessionId, false); });
    ipcMain.handle('pack:execute', (_, sessionId: string, groupId: string, packId: string, params: Record<string, string> = {}) =>
      this.executePack(sessionId, groupId, packId, params),
    );
    // Open debug folder in Explorer
    ipcMain.handle('shell:open-path', async (_, filePath: string) => {
      const { shell } = await import('electron');
      await shell.openPath(filePath);
      return { ok: true };
    });
  }

  /** Save a screenshot of the current window state to the debug directory. */
  private async saveDebugScreenshot(sessionId: string, stepId: string): Promise<string | null> {
    try {
      const shot = await this.lock.captureWindow(sessionId);
      const date = new Date().toISOString().slice(0, 10);
      const dir = resolve(this.userDataDir, 'debug', date);
      mkdirSync(dir, { recursive: true });
      const name = `${stepId}_${Date.now()}.png`;
      const filePath = resolve(dir, name);
      writeFileSync(filePath, Buffer.from(shot.pngBase64, 'base64'));
      return filePath;
    } catch {
      return null;
    }
  }


  async previewAtomMatches(sessionId: string, groupId: string, atomId: string): Promise<AtomMatchResult[]> {
    const atom = this.resolver.resolveAtom(groupId, atomId);
    if (!atom) throw new Error(`Atom not found: ${atomId}`);
    return this.executor.previewAtomMatches(atom, { groupId, sessionId });
  }

  getLastAtomFailure(): AtomSelectFailure | null { return this.executor.getLastSelectFailure(); }

  setVisualEngine(svc: VisualEngineService): void {
    this.executor.setVisualEngine(svc);
    this.eventMonitor.setVisualEngine(svc);
  }

  setExecOverlayHooks(hide: () => void, restore: () => void): void {
    this.executor.setExecOverlayHooks(hide, restore);
  }

  setTraceOverlay(overlay: TraceOverlay): void {
    this.traceOverlay = overlay;
  }

  async validateScenario(sessionId: string, groupId: string, atomId: string, scenarioId: string): Promise<ScenarioValidationResult> {
    const atom = this.resolver.resolveAtom(groupId, atomId);
    if (!atom) throw new Error(`Atom not found: ${atomId}`);
    return this.executor.validateScenario(atom, scenarioId, { groupId, sessionId });
  }

  async runAtom(sessionId: string, groupId: string, atomId: string, preferredScenarioId?: string, variables: Record<string, string> = {}, onStepTrace?: (event: ExecTraceEvent) => void, options?: { skipAnchorResolution?: boolean; trialMode?: boolean }): Promise<AtomMatchResult> {
    this.stop(sessionId);

    const atom = this.resolver.resolveAtom(groupId, atomId);
    if (!atom) throw new Error(`Atom not found: ${atomId}`);

    const abort = new AbortController();
    this.running.set(sessionId, { abort, paused: false });
    this.windowBind.sessions.update(sessionId, { packStatus: 'running', currentPackage: atomId });
    this.windowBind.restoreAfterOverlay();
    this.windowBind.setActiveSession(sessionId);
    await this.ensureWindowClickable(sessionId);

    const sessionLabel = this.windowBind.sessions.get(sessionId)?.label ?? sessionId;
    this.sessionLog.append(sessionId, {
      ts: Date.now(), type: 'atom_started',
      atomId, atomName: atom.name, sessionLabel, groupId,
    });

    try {
      const currentState = (options?.skipAnchorResolution || options?.trialMode) ? '' : (await this.stateDetector.detect(groupId, sessionId) ?? '');
      const ctx: ExecContext = {
        sessionId,
        groupId,
        currentState,
        variables,
        abortSignal: abort.signal,
        isPaused: () => this.running.get(sessionId)?.paused ?? false,
        onTrace: (event) => {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          this.sessionLog.append(sessionId, { ts: Date.now(), ...event } as any);
          onStepTrace?.(event);
        },
        skipAnchorResolution: options?.skipAnchorResolution,
        trialMode: options?.trialMode,
      };
      const result = await this.executor.runAtom(atom, preferredScenarioId, ctx);
      if (abort.signal.aborted) throw new AbortError();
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
      throw err;
    } finally {
      this.running.delete(sessionId);
    }
  }

  async run(sessionId: string, groupId: string, packId: string, variables: Record<string, string> = {}, stepTextOverrides: Record<string, string> = {}): Promise<Record<string, string>> {
    this.stop(sessionId);

    const pack = this.resolver.resolve(groupId, packId);
    if (!pack) throw new Error(`Pack not found: ${packId}`);

    // If the first segment is a monitor trigger, hand off to WechatEventMonitorService
    // which polls in the background and runs the remaining steps each time it fires.
    const firstSegment = pack.segments?.[0];
    if (firstSegment?.type === 'monitor' && firstSegment.monitorConfig) {
      this.eventMonitor.startPackMonitor(sessionId, groupId, pack, firstSegment, variables, stepTextOverrides);
      return {};
    }

    const abort = new AbortController();
    this.running.set(sessionId, { abort, paused: false });
    this.windowBind.sessions.update(sessionId, { packStatus: 'running', currentPackage: packId });

    const sessionLabel = this.windowBind.sessions.get(sessionId)?.label ?? sessionId;
    this.sessionLog.append(sessionId, {
      ts: Date.now(), type: 'pack_started',
      packId, packName: pack.name, sessionLabel, groupId,
    });

    // Shell stays visible during execution. Clicks go directly to WeChat HWND
    // via PostMessage (no global cursor / no foreground activation), so hiding
    // the shell would only expose the locked WeChat window underneath and
    // create the illusion that WeChat was "called out".
    try {
      this.windowBind.restoreAfterOverlay();
      this.windowBind.setActiveSession(sessionId);
      await this.ensureWindowClickable(sessionId);
      await humanDelay('init');
      const currentState = await this.stateDetector.detect(groupId, sessionId) ?? '';
      if (pack.triggerState && currentState !== pack.triggerState) {
        throw new Error(`Pack "${packId}" expected trigger state "${pack.triggerState}", got "${currentState}"`);
      }
      if (pack.targetAppVersionRange) {
        // eslint-disable-next-line no-console
        console.warn(`[PackRunner] pack "${packId}" declares targetAppVersionRange ${JSON.stringify(pack.targetAppVersionRange)} — version verification not yet supported`);
      }
      // PRD §8.3: DPI mismatch warning — emit to renderer if current DPI differs from recorded DPI
      if (pack.recordedDpiScale !== undefined) {
        try {
          const { screen } = await import('electron');
          const currentDpi = screen.getPrimaryDisplay().scaleFactor;
          if (Math.abs(currentDpi - pack.recordedDpiScale) > 0.01) {
            this.shellWin?.webContents.send('pack:dpi-mismatch', {
              recorded: pack.recordedDpiScale,
              current: currentDpi,
              packName: pack.name,
            });
          }
        } catch { /* non-critical */ }
      }
      if (pack.startFingerprint) {
        await this.assertStartFingerprint(groupId, sessionId, pack.startFingerprint, currentState);
      }

      // Re-order steps to match segments logical order (stepIds order > array order).
      // This ensures multi-env segments always run before the linear steps that follow them,
      // regardless of how the backend serialised the steps array.
      const executionSteps = ((): PackStep[] => {
        if (!pack.segments?.length) return pack.steps;
        const orderedIds = pack.segments.flatMap(seg => seg.stepIds ?? []);
        if (!orderedIds.length) return pack.steps;
        const stepMap = new Map(pack.steps.map(s => [s.id, s]));
        const unordered = pack.steps.filter(s => !orderedIds.includes(s.id));
        return [
          ...orderedIds.map(id => stepMap.get(id)).filter((s): s is PackStep => !!s),
          ...unordered,
        ];
      })();

      // Open execution trace overlay
      const overlaySteps = executionSteps.map((s) => ({ id: s.id, type: s.type, label: s.label ?? s.type }));
      this.traceOverlay?.open(pack.name, overlaySteps, sessionId);
      const startedAt = Date.now();

      const ctx: ExecContext = {
        sessionId,
        groupId,
        currentState,
        variables,
        stepTextOverrides,
        abortSignal: abort.signal,
        isPaused: () => this.running.get(sessionId)?.paused ?? false,
        onTrace: (event) => {
          this.sessionLog.append(sessionId, { ts: Date.now(), ...event } as any);
          this.traceOverlay?.send(event);
        },
      };
      for (let i = 0; i < executionSteps.length; i++) {
        const step = executionSteps[i];
        if (abort.signal.aborted) break;
        await this.waitIfPaused(sessionId, abort.signal);
        // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition -- signal may be aborted during pause wait
        if (abort.signal.aborted) break;
        const caption = step.label ?? step.type;
        ctx.onTrace?.({ type: 'step_started', stepId: step.id, stepType: step.type, stepLabel: caption });

        try {
          await this.executor.execute(step, ctx);
          this.checkpoint.logStep(packId, step.id, 'success');
        } catch (stepErr) {
          if (abort.signal.aborted) throw new AbortError();
          const recovered = await this.tryNavigateAndRetry(sessionId, groupId, ctx, step);
          if (recovered) {
            this.checkpoint.logStep(packId, step.id, 'success');
          } else {
            const screenshotPath = await this.saveDebugScreenshot(sessionId, step.id) ?? undefined;
            this.checkpoint.logStep(packId, step.id, 'failed', String(stepErr), screenshotPath);
            ctx.onTrace?.({
              type: 'step_error',
              stepId: step.id, stepType: step.type, stepLabel: caption,
              error: String(stepErr),
              screenshotPath,
            });
            throw stepErr;
          }
        }
        ctx.onTrace?.({ type: 'step_done', stepId: step.id, stepType: step.type, stepLabel: caption });
        this.sessionLog.append(sessionId, {
          ts: Date.now(), type: 'step_done',
          stepId: step.id, stepType: step.type, stepLabel: step.label,
        });
        if (ctx.returnValue !== undefined) break;
        // Skip post-step delay on the last step — it has no successor to wait for.
        if (i < executionSteps.length - 1) await humanDelay(step.type);
      }
      if (abort.signal.aborted) throw new AbortError();
      if (pack.expectedEndState) {
        const finalState = await this.stateDetector.detect(groupId, sessionId);
        if (finalState !== pack.expectedEndState) {
          throw new Error(`Pack "${packId}" expected end state "${pack.expectedEndState}", got "${finalState ?? ''}"`);
        }
      }
      this.sessionLog.append(sessionId, { ts: Date.now(), type: 'pack_done', packId });
      this.windowBind.sessions.update(sessionId, { packStatus: 'idle', currentPackage: null });
      // Emit completion stats to the trace overlay (PRD §7.4)
      ctx.onTrace?.({ type: 'pack_done', totalSteps: executionSteps.length, elapsedMs: Date.now() - startedAt });
      return ctx.variables;
    } catch (err) {
      const aborted = abort.signal.aborted;
      this.sessionLog.append(sessionId, aborted
        ? { ts: Date.now(), type: 'pack_aborted', packId }
        : { ts: Date.now(), type: 'pack_error', packId, error: String(err) },
      );
      this.windowBind.sessions.update(sessionId, { packStatus: aborted ? 'idle' : 'error', currentPackage: null });
      if (!aborted) throw err;
    } finally {
      this.traceOverlay?.close();
      this.running.delete(sessionId);
    }
  }

  async executePack(sessionId: string, groupId: string, packId: string, params: Record<string, string> = {}): Promise<PackExecutionResult> {
    const startedAt = new Date().toISOString();
    try {
      const raw = this.resolver.resolve(groupId, packId);
      if (!raw) throw new Error(`Pack not found: ${packId}`);
      const pack = raw as ControlPack;

      // Validate & apply parameters
      const variables = this.resolveParams(pack.params ?? [], params);

      // Run the pack and get final variables
      const finalVars = await this.run(sessionId, groupId, packId, variables);

      // Assemble returns from final variables
      const returns: Record<string, unknown> = {};
      for (const ret of pack.returns ?? []) {
        const val = finalVars[ret.source];
        if (val !== undefined) {
          returns[ret.name] = ret.type === 'json' ? safeJsonParse(val) : val;
        }
      }

      return {
        packId,
        status: 'done',
        startedAt,
        finishedAt: new Date().toISOString(),
        returns,
      };
    } catch (err) {
      return {
        packId,
        status: err instanceof AbortError ? 'aborted' : 'failed',
        startedAt,
        finishedAt: new Date().toISOString(),
        returns: {},
        error: (err as Error).message,
      };
    }
  }

  /** Validate incoming params against ParamDef schema and return resolved variables. */
  private resolveParams(params: ParamDef[], input: Record<string, string>): Record<string, string> {
    const out: Record<string, string> = {};

    for (const def of params) {
      const raw = input[def.name];
      if (raw !== undefined && raw !== '') {
        // Type coercion
        if (def.type === 'number' && !/^\d+(\.\d+)?$/.test(raw)) {
          throw new Error(`参数 "${def.label}" 必须是数字，收到: ${raw}`);
        }
        if (def.type === 'select' && def.options?.length && !def.options.includes(raw)) {
          throw new Error(`参数 "${def.label}" 必须在 [${def.options.join(', ')}] 之中，收到: ${raw}`);
        }
        out[def.name] = raw;
      } else if (def.default !== undefined) {
        out[def.name] = def.default;
      } else if (def.required) {
        throw new Error(`缺少必填参数: ${def.label} (${def.name})`);
      }
    }

    // Pass-through: any extra params not in schema are forwarded as variables
    for (const [k, v] of Object.entries(input)) {
      if (!(k in out)) out[k] = v;
    }

    return out;
  }

  stop(sessionId: string): void {
    this.running.get(sessionId)?.abort.abort();
    this.running.delete(sessionId);
    this.eventMonitor.stopMonitor(sessionId);
  }

  /**
   * Win32 SW_RESTORE / SW_SHOWNOACTIVATE dispatch WM_SHOWWINDOW asynchronously,
   * so ClientToScreen can briefly return the iconic offset (~ -32000) right
   * after setActiveSession. This polls until the hwnd is non-iconic AND
   * ClientToScreen produces sensible coords — otherwise the very first
   * lock.click teleports the cursor to (0,0) via MOUSEEVENTF_ABSOLUTE clamp.
   */
  private async ensureWindowClickable(sessionId: string): Promise<void> {
    const session = this.windowBind.sessions.get(sessionId);
    if (!session?.hwnd) throw new Error(`Session ${sessionId} has no hwnd`);
    const hwnd = session.hwnd;
    // Poll up to ~1.5s for the window to be clickable.
    // Do NOT call SW_RESTORE — the locked WeChat window must never be touched.
    for (let i = 0; i < 15; i++) {
      const iconic = IsIconic ? (IsIconic(hwnd) as boolean) : false;
      const visible = IsWindowVisible ? (IsWindowVisible(hwnd) as boolean) : true;
      if (iconic || !visible) {
        await sleep(100);
        continue;
      }
      const probe = { x: 1, y: 1 };
      const ok = ClientToScreen ? (ClientToScreen(hwnd, probe) as boolean) : true;
      if (ok && probe.x > -1000 && probe.y > -1000) return;
      await sleep(100);
    }
    throw new Error(`目标窗口处于最小化或隐藏状态，无法定位点击坐标。请先手动打开微信窗口再运行。`);
  }

  private async assertStartFingerprint(groupId: string, sessionId: string, fingerprint: ScenarioFingerprint, preDetectedState?: string | null): Promise<void> {
    const currentState = preDetectedState ?? await this.stateDetector.detect(groupId, sessionId);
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

  /**
   * On step failure: detect actual state, navigate back to expected state via
   * navigation.yml BFS graph, then retry the step once.  Returns true if the
   * retry succeeded, false if recovery was impossible or the retry also failed.
   */
  private async tryNavigateAndRetry(
    sessionId: string,
    groupId: string,
    ctx: ExecContext,
    step: PackStep,
  ): Promise<boolean> {
    if (!ctx.currentState) return false;
    let actualState: string | null;
    try {
      actualState = await this.stateDetector.detect(groupId, sessionId);
    } catch {
      return false;
    }
    if (!actualState || actualState === ctx.currentState) return false;

    const path = this.navRunner.findPath(groupId, actualState, ctx.currentState);
    if (!path?.steps.length) return false;

    // eslint-disable-next-line no-console
    console.log(`[PackRunner] recovery: "${actualState}" → "${ctx.currentState}" via ${path.steps.length} nav pack(s)`);
    for (const navEdge of path.steps) {
      try {
        await this.executeNavPack(sessionId, groupId, navEdge.packId, ctx.variables, ctx.abortSignal);
      } catch {
        return false;
      }
    }

    try {
      await this.executor.execute(step, ctx);
      return true;
    } catch {
      return false;
    }
  }

  /** Run a navigation pack in-process without creating a new RunHandle (avoids cancelling the parent run). */
  private async executeNavPack(
    sessionId: string,
    groupId: string,
    packId: string,
    variables: Record<string, string>,
    abortSignal: AbortSignal,
  ): Promise<void> {
    const pack = this.resolver.resolve(groupId, packId);
    if (!pack) throw new Error(`Nav pack not found: ${packId}`);
    const navCtx: ExecContext = {
      sessionId,
      groupId,
      currentState: '',
      variables,
      abortSignal,
      isPaused: () => false,
    };
    for (const navStep of pack.steps) {
      if (abortSignal.aborted) return;
      await this.executor.execute(navStep, navCtx);
      await humanDelay(navStep.type);
    }
  }

  private async waitIfPaused(sessionId: string, signal: AbortSignal): Promise<void> {
    while (this.running.get(sessionId)?.paused && !signal.aborted) {
      await sleep(200);
    }
  }

}

function safeJsonParse(val: string): unknown {
  try { return JSON.parse(val) as unknown; } catch { return val; }
}
