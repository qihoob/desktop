import { Injectable } from '@nestjs/common';
import { ipcMain } from 'electron';
import { EventEmitter } from 'events';
import { PythonResidentService, type RpcResponse } from '../../toolkit/python-bridge/python-resident.service';
import { LockService } from '../window-bind/lock.service';
import { DoubleOcrService } from '../../toolkit/ocr/double-ocr.service';
import type { RecorderStatus, RecorderStep } from '@shared/anchor-studio-recorder';

interface RecorderRpcResponse extends RpcResponse {
  ok?: boolean;
  status?: RecorderStatus;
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

  constructor(
    private readonly lock: LockService,
    private readonly ocr: DoubleOcrService,
  ) {
    super();
  }

  registerIpc(): void {
    ipcMain.handle('as:recorder-status', () => this.getStatus());
    ipcMain.handle('as:recorder-start', (_evt, sessionId: string) => this.startRecording(sessionId));
    ipcMain.handle('as:recorder-stop', () => this.stopRecording());
  }

  async getStatus(): Promise<RecorderStatus> {
    const res = await this.call<RecorderRpcResponse>({ cmd: 'status' });
    if (res.error) throw new Error(res.error);
    return this.applyStatus(res.status ?? this.status);
  }

  async startRecording(sessionId: string): Promise<RecorderStatus> {
    const session = this.lock.getSession(sessionId);
    if (!session) throw new Error(`No hwnd for session ${sessionId}`);
    // windowSync.lock is async (spawns a Python child that does the first
    // SetWindowPos via stdin). If the user clicks "Start" right after lockWindow,
    // GetClientRect can still see the pre-lock 0×0 size. Poll briefly.
    const bounds = await this.waitForClientRect(sessionId, 500);
    if (bounds.width === 0 || bounds.height === 0) {
      throw new Error(
        `Target window client rect is 0×0 after 500ms — window is likely minimized or hidden (hwnd=0x${session.hwnd.toString(16)})`,
      );
    }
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
    return this.applyStatus(res.status ?? {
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
    });
  }

  async stopRecording(): Promise<RecorderStatus> {
    const res = await this.call<RecorderRpcResponse>({ cmd: 'stop' });
    if (res.error) throw new Error(res.error);
    return this.applyStatus(res.status ?? {
      ...this.status,
      state: 'idle',
      sessionId: null,
      groupId: null,
      label: null,
    });
  }

  onStatus(callback: (status: RecorderStatus) => void): () => void {
    this.events.on('status', callback);
    return () => this.events.off('status', callback);
  }

  onStep(callback: (step: RecorderStep) => void): () => void {
    this.events.on('step', callback);
    return () => this.events.off('step', callback);
  }

  protected handleMessage(message: RpcResponse): void {
    const event = typeof message['event'] === 'string' ? message['event'] : null;
    if (event === 'recorder.status') {
      const status = message['status'] as RecorderStatus | undefined;
      if (status) this.applyStatus(status);
      return;
    }
    if (event === 'recorder.step') {
      const step = message['step'] as RecorderStep | undefined;
      if (!step) return;
      this.status = { ...this.status, stepCount: Math.max(this.status.stepCount, step.seq) };
      if (step.type === 'click' && step.x !== undefined && step.y !== undefined && this.status.sessionId) {
        void this.augmentClickStep(step).then((augmented) => {
          this.events.emit('step', augmented);
          this.events.emit('status', this.status);
        });
      } else {
        this.events.emit('step', step);
        this.events.emit('status', this.status);
      }
      return;
    }
    if (event === 'recorder.error') {
      const error = String(message['error'] ?? 'unknown recorder error');
      this.applyStatus({ ...this.status, lastError: error });
    }
  }

  private async augmentClickStep(step: RecorderStep): Promise<RecorderStep> {
    const sessionId = this.status.sessionId;
    if (!sessionId || step.x === undefined || step.y === undefined) return step;

    const cx = step.x;
    const cy = step.y;

    try {
      const templateRegion = { x: Math.max(0, cx - 30), y: Math.max(0, cy - 30), width: 60, height: 60 };
      const ocrRegion     = { x: Math.max(0, cx - 100), y: Math.max(0, cy - 100), width: 200, height: 200 };

      const [templateShot, ocrShot] = await Promise.all([
        this.lock.captureWindow(sessionId, templateRegion),
        this.lock.captureWindow(sessionId, ocrRegion),
      ]);

      const imageTemplate = templateShot.pngBase64;

      const ocrResult = await this.ocr.recognize({ image_b64: ocrShot.pngBase64 });
      let ocrAnchor: { text: string; offset: [number, number] } | null = null;

      if (ocrResult.boxes.length > 0) {
        // Find the box whose center is closest to the click point (in ocrRegion coords)
        const relCx = cx - ocrRegion.x;
        const relCy = cy - ocrRegion.y;
        let minDist = Infinity;
        let closest = ocrResult.boxes[0]!;
        for (const box of ocrResult.boxes) {
          const bCx = box.box[0] + box.box[2] / 2;
          const bCy = box.box[1] + box.box[3] / 2;
          const dist = (bCx - relCx) ** 2 + (bCy - relCy) ** 2;
          if (dist < minDist) { minDist = dist; closest = box; }
        }
        const boxCenterX = ocrRegion.x + closest.box[0] + closest.box[2] / 2;
        const boxCenterY = ocrRegion.y + closest.box[1] + closest.box[3] / 2;
        ocrAnchor = { text: closest.text, offset: [cx - boxCenterX, cy - boxCenterY] };
      }

      return { ...step, imageTemplate, ocrAnchor };
    } catch {
      return step;
    }
  }

  private applyStatus(status: RecorderStatus): RecorderStatus {
    this.status = Object.freeze({ ...status });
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
