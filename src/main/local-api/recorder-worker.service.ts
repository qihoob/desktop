import { Injectable } from '@nestjs/common';
import { ipcMain } from 'electron';
import { EventEmitter } from 'events';
import { PythonResidentService, type RpcResponse } from '../../toolkit/python-bridge/python-resident.service';
import { LockService } from '../window-bind/lock.service';
import type { RecorderStatus, RecorderStep } from '@shared/anchor-studio-recorder';

interface RecorderRpcResponse extends RpcResponse {
  ok?: boolean;
  status?: RecorderStatus;
}

export interface BranchCompleteData {
  steps: RecorderStep[];
  branchIndex: number;
  branchTotal: number;
}

@Injectable()
export class RecorderWorkerService extends PythonResidentService {
  protected readonly scriptName = 'recorder_worker.py';

  private readonly events = new EventEmitter();
  private status: RecorderStatus = {
    state: 'idle',
    sessionId: null,
    groupId: null,
    label: null,
    stepCount: 0,
    bounds: null,
  };
  private recentStepsBuf: RecorderStep[] = [];
  private allStepsBuf: RecorderStep[] = [];

  // Multi-branch state
  private multiSessionId: string | null = null;
  private multiBranchTotal = 0;
  private currentBranchIndex = 0;

  // Conditional branch recording state
  private injectionMode: 'root' | 'if-then' | 'if-else' = 'root';
  private pendingIfCondition: { templateFile: string; imageTemplate: string } | null = null;
  private ifThenSteps: RecorderStep[] = [];
  private ifElseSteps: RecorderStep[] = [];
  private savedRootStepCount = 0;

  // PRD 14 §6.4 — segment context shown in the floating console. Set via
  // `as:recorder-set-context` before/during recording; cleared when idle.
  private segmentContext: { targetName?: string; segmentName?: string; branchLabel?: string } = {};
  private isPaused = false;

  // When true the floating overlay console is hidden (e.g. during draw-frame).
  // Clicks landing on the overlay region are discarded; when the overlay is
  // hidden those same screen coords map to the real target window and must be kept.
  private overlayHidden = false;

  setOverlayHidden(hidden: boolean): void {
    this.overlayHidden = hidden;
  }

  /** No-op kept for call-site compatibility; overlay hooks no longer needed after removing augmentClickStep. */
  setAugmentOverlayHooks(_hide: () => void, _restore: () => void): void { /* no-op */ }

  /** Check whether client-relative (cx, cy) falls inside the floating overlay. */
  private isOverlayClick(cx: number, cy: number): boolean {
    if (this.overlayHidden) return false;
    const frameW = this.status.bounds?.width ?? 0;
    if (frameW <= 0) return false;
    const W = 320, H = 200, M = 16;
    const left = frameW - W - M;
    const top = M;
    return cx >= left && cx <= left + W && cy >= top && cy <= top + H;
  }

  constructor(
    private readonly lock: LockService,
  ) {
    super();
  }

  registerIpc(): void {
    ipcMain.handle('as:recorder-status', () => this.getStatus());
    ipcMain.handle('as:recorder-start', (_evt, sessionId: string) => this.startRecording(sessionId));
    ipcMain.handle('as:recorder-stop', () => this.stopRecording());
    ipcMain.handle('as:recorder-start-multi', (_evt, sessionId: string, branchTotal: number) =>
      this.startMultiBranch(sessionId, branchTotal));
    ipcMain.handle('as:recorder-next-branch', () => this.nextBranch());
    ipcMain.handle('as:recorder-set-context', (_evt, ctx: { targetName?: string; segmentName?: string; branchLabel?: string }) => {
      this.setSegmentContext(ctx);
      return { ok: true };
    });
    ipcMain.handle('as:recorder-pause', () => this.pauseRecording());
    ipcMain.handle('as:recorder-resume', () => this.resumeRecording());
    ipcMain.handle('as:recorder-if-switch-else', () => this.switchIfToElse());
    ipcMain.handle('as:recorder-if-end', () => this.endIfBranch());
  }

  setSegmentContext(ctx: { targetName?: string; segmentName?: string; branchLabel?: string }): void {
    this.segmentContext = ctx;
    // Re-broadcast the current status with the new context so the overlay
    // UI updates immediately even if no other status fields changed.
    this.applyStatus({ ...this.status });
  }

  async getStatus(): Promise<RecorderStatus> {
    const res = await this.call<RecorderRpcResponse>({ cmd: 'status' });
    if (res.error) throw new Error(res.error);
    return this.applyStatus(res.status ?? this.status);
  }

  async startRecording(sessionId: string): Promise<RecorderStatus> {
    const session = this.lock.getSession(sessionId);
    if (!session) throw new Error(`No hwnd for session ${sessionId}`);
    const bounds = await this.waitForClientRect(sessionId, 500);
    if (bounds.width === 0 || bounds.height === 0) {
      throw new Error(
        `Target window client rect is 0×0 after 500ms — window is likely minimized or hidden (hwnd=0x${session.hwnd.toString(16)})`,
      );
    }
    // Record DPI scale at recording time so execution can detect mismatches (PRD §8.3)
    let dpiScale: number | undefined;
    try {
      const { screen } = await import('electron');
      dpiScale = screen.getPrimaryDisplay().scaleFactor;
    } catch { /* ignore — non-critical */ }

    const frameBounds = this.lock.getWindowFrameBounds(sessionId);
    const res = await this.call<RecorderRpcResponse>({
      cmd: 'start',
      session_id: session.sessionId,
      group_id: session.groupId,
      label: session.label,
      hwnd_hex: session.hwnd.toString(16).padStart(16, '0'),
      bounds: {
        left: frameBounds.x,
        top: frameBounds.y,
        width: frameBounds.width,
        height: frameBounds.height,
      },
    });
    if (res.error) throw new Error(res.error);
    this.allStepsBuf = [];
    this.recentStepsBuf = [];
    return this.applyStatus({
      ...(res.status ?? {}),
      state: 'recording',
      sessionId: session.sessionId,
      groupId: session.groupId,
      label: session.label,
      stepCount: 0,
      bounds: {
        left: frameBounds.x,
        top: frameBounds.y,
        width: frameBounds.width,
        height: frameBounds.height,
      },
      ...(dpiScale !== undefined ? { dpiScale } : {}),
    });
  }

  async startMultiBranch(sessionId: string, branchTotal: number): Promise<RecorderStatus> {
    this.multiSessionId = sessionId;
    this.multiBranchTotal = Math.max(1, branchTotal);
    this.currentBranchIndex = 0;
    const status = await this.startRecording(sessionId);
    return this.applyStatus({
      ...status,
      mode: 'multi',
      branchIndex: 0,
      branchTotal: this.multiBranchTotal,
    });
  }

  async nextBranch(): Promise<BranchCompleteData> {
    const res = await this.call<RecorderRpcResponse>({ cmd: 'stop' });
    if (res.error) throw new Error(res.error);

    const steps = [...this.allStepsBuf];
    const branchIndex = this.currentBranchIndex;
    const branchTotal = this.multiBranchTotal;

    this.allStepsBuf = [];
    this.recentStepsBuf = [];

    this.events.emit('branch-complete', { steps, branchIndex, branchTotal });

    if (branchIndex + 1 < branchTotal && this.multiSessionId) {
      this.currentBranchIndex++;
      await this.startRecording(this.multiSessionId);
      this.applyStatus({
        ...this.status,
        mode: 'multi',
        branchIndex: this.currentBranchIndex,
        branchTotal,
      });
    } else {
      this.resetMultiBranch();
      this.applyStatus({
        ...this.status,
        state: 'idle',
        sessionId: null,
        groupId: null,
        label: null,
        mode: undefined,
        branchIndex: undefined,
        branchTotal: undefined,
      });
    }

    return { steps, branchIndex, branchTotal };
  }

  async stopRecording(): Promise<RecorderStatus> {
    const res = await this.call<RecorderRpcResponse>({ cmd: 'stop' });
    if (res.error) throw new Error(res.error);
    this.isPaused = false;
    this.allStepsBuf = [];
    this.recentStepsBuf = [];
    this.resetMultiBranch();
    this.resetIfBranch();
    return this.applyStatus(res.status ?? {
      ...this.status,
      state: 'idle',
      sessionId: null,
      groupId: null,
      label: null,
      recentSteps: [],
      mode: undefined,
      branchIndex: undefined,
      branchTotal: undefined,
    });
  }

  pauseRecording(): RecorderStatus {
    if (this.status.state !== 'recording') return this.status;
    this.isPaused = true;
    return this.applyStatus({ ...this.status, state: 'paused' });
  }

  resumeRecording(): RecorderStatus {
    if (this.status.state !== 'paused') return this.status;
    this.isPaused = false;
    return this.applyStatus({ ...this.status, state: 'recording' });
  }

  onStatus(callback: (status: RecorderStatus) => void): () => void {
    this.events.on('status', callback);
    return () => this.events.off('status', callback);
  }

  onStep(callback: (step: RecorderStep) => void): () => void {
    this.events.on('step', callback);
    return () => this.events.off('step', callback);
  }

  onBranchComplete(callback: (data: BranchCompleteData) => void): () => void {
    this.events.on('branch-complete', callback);
    return () => this.events.off('branch-complete', callback);
  }

  /** Inject a step — routes to the current branch buffer when in if-then/if-else mode. */
  injectStep(step: RecorderStep): void {
    if (this.injectionMode === 'if-then') {
      this.ifThenSteps.push(step);
      this.status = { ...this.status, stepCount: this.ifThenSteps.length };
      this.events.emit('status', this.status);
      return;
    }
    if (this.injectionMode === 'if-else') {
      this.ifElseSteps.push(step);
      this.status = { ...this.status, stepCount: this.ifElseSteps.length };
      this.events.emit('status', this.status);
      return;
    }
    this.allStepsBuf.push(step);
    this.recentStepsBuf = [...this.recentStepsBuf, step].slice(-5);
    this.status = {
      ...this.status,
      stepCount: Math.max(this.status.stepCount, step.seq),
      recentSteps: [...this.recentStepsBuf],
    };
    this.events.emit('step', step);
    this.events.emit('status', this.status);
  }

  /** Step count for seq assignment — returns branch step count when in branch mode. */
  get currentStepCount(): number {
    if (this.injectionMode === 'if-then') return this.ifThenSteps.length;
    if (this.injectionMode === 'if-else') return this.ifElseSteps.length;
    return this.status.stepCount;
  }

  /** Get a copy of all buffered steps (for step list viewer). */
  getAllSteps(): RecorderStep[] {
    return [...this.allStepsBuf];
  }

  /** Remove the most recently buffered step — branch-aware. */
  undoLastStep(): RecorderStep | null {
    if (this.injectionMode === 'if-then') {
      const removed = this.ifThenSteps.pop() ?? null;
      if (!removed) return null;
      this.status = { ...this.status, stepCount: this.ifThenSteps.length };
      this.events.emit('status', this.status);
      return removed;
    }
    if (this.injectionMode === 'if-else') {
      const removed = this.ifElseSteps.pop() ?? null;
      if (!removed) return null;
      this.status = { ...this.status, stepCount: this.ifElseSteps.length };
      this.events.emit('status', this.status);
      return removed;
    }
    const removed = this.allStepsBuf.pop() ?? null;
    if (!removed) return null;
    this.recentStepsBuf = this.allStepsBuf.slice(-5);
    this.status = {
      ...this.status,
      stepCount: Math.max(0, this.status.stepCount - 1),
      recentSteps: [...this.recentStepsBuf],
    };
    this.events.emit('status', this.status);
    return removed;
  }

  /** Remove the step with the given id. Returns the removed step or null if not found. */
  deleteStep(stepId: string): RecorderStep | null {
    const idx = this.allStepsBuf.findIndex((s) => s.id === stepId);
    if (idx === -1) return null;
    const [removed] = this.allStepsBuf.splice(idx, 1);
    this.recentStepsBuf = this.allStepsBuf.slice(-5);
    this.status = {
      ...this.status,
      stepCount: Math.max(0, this.status.stepCount - 1),
      recentSteps: [...this.recentStepsBuf],
    };
    this.events.emit('status', this.status);
    return removed ?? null;
  }

  protected handleMessage(message: RpcResponse): void {
    const event = typeof message['event'] === 'string' ? message['event'] : null;
    if (event === 'recorder.status') {
      const status = message['status'] as RecorderStatus | undefined;
      if (status) this.applyStatus(status);
      return;
    }
    if (event === 'recorder.step') {
      // PRD §4.3 — semi-auto recording: every step must be triggered by an
      // explicit overlay button press (injected via injectStep). All raw
      // pynput-captured events (clicks, scrolls, keys) are discarded here.
      // "不自动截图，不自动猜测，用户每按一个按钮对应一个步骤"
      return;
    }
    if (event === 'recorder.error') {
      const error = message['error'] ?? 'unknown recorder error';
      this.applyStatus({ ...this.status, lastError: error });
    }
  }

  private resetMultiBranch(): void {
    this.multiSessionId = null;
    this.multiBranchTotal = 0;
    this.currentBranchIndex = 0;
  }

  beginIfBranch(condition: { templateFile: string; imageTemplate: string }): void {
    this.savedRootStepCount = this.status.stepCount;
    this.pendingIfCondition = condition;
    this.ifThenSteps = [];
    this.ifElseSteps = [];
    this.injectionMode = 'if-then';
    this.applyStatus({ ...this.status, injectionMode: 'if-then', stepCount: 0 });
  }

  switchIfToElse(): RecorderStatus {
    if (this.injectionMode !== 'if-then') return this.status;
    this.injectionMode = 'if-else';
    return this.applyStatus({ ...this.status, injectionMode: 'if-else', stepCount: 0 });
  }

  endIfBranch(): RecorderStatus {
    if (this.injectionMode === 'root' || !this.pendingIfCondition) return this.status;
    const condition = this.pendingIfCondition;
    const thenSteps = [...this.ifThenSteps];
    const elseSteps = [...this.ifElseSteps];
    this.resetIfBranch();
    const seq = this.allStepsBuf.length + 1;
    const ifStep: RecorderStep = {
      id: `if_${Date.now()}`,
      seq,
      type: 'if',
      ts: Date.now(),
      conditionTemplateFile: condition.templateFile,
      conditionImageTemplate: condition.imageTemplate,
      then: thenSteps,
      else: elseSteps,
    };
    this.allStepsBuf.push(ifStep);
    this.recentStepsBuf = [...this.recentStepsBuf, ifStep].slice(-5);
    this.events.emit('step', ifStep);
    return this.applyStatus({
      ...this.status,
      injectionMode: 'root',
      stepCount: this.allStepsBuf.length,
      recentSteps: [...this.recentStepsBuf],
    });
  }

  private resetIfBranch(): void {
    this.injectionMode = 'root';
    this.pendingIfCondition = null;
    this.ifThenSteps = [];
    this.ifElseSteps = [];
  }

  private applyStatus(status: RecorderStatus): RecorderStatus {
    // Auto-merge segment context onto every emitted status so the overlay
    // doesn't have to track it separately. Preserve injectionMode from
    // current status when the incoming status (e.g. from Python) doesn't set it.
    const merged: RecorderStatus = {
      ...status,
      injectionMode: status.injectionMode ?? this.injectionMode,
      targetName: this.segmentContext.targetName,
      segmentName: this.segmentContext.segmentName,
      branchLabel: this.segmentContext.branchLabel,
    };
    // Clear context only on the recording → idle transition (so a future
    // session starts without stale labels). Do NOT clear when applyStatus
    // is called from setSegmentContext while already idle — that would
    // immediately wipe the context the renderer just set before starting.
    const prevState = this.status.state;
    if (prevState === 'recording' && merged.state === 'idle') {
      this.segmentContext = {};
      merged.targetName = undefined;
      merged.segmentName = undefined;
      merged.branchLabel = undefined;
    }
    this.status = Object.freeze(merged);
    this.events.emit('status', this.status);
    return this.status;
  }

  private async waitForClientRect(sessionId: string, timeoutMs: number): Promise<{ width: number; height: number }> {
    const deadline = Date.now() + timeoutMs;
    let bounds = this.lock.getClientRect(sessionId);
    while ((bounds.width === 0 || bounds.height === 0) && Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 30));
      bounds = this.lock.getClientRect(sessionId);
    }
    return bounds;
  }
}
