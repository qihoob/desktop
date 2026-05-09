import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { spawn, ChildProcess } from 'child_process';
import { dirname, join } from 'path';
import { existsSync } from 'fs';
import { PYTHON_DIR, EMBEDDED_PYTHON_EXE } from '../../main/config/paths';

export interface RpcRequest { id: number; [key: string]: unknown; }
export interface RpcResponse { id: number; error?: string; [key: string]: unknown; }

type Resolve = (res: RpcResponse) => void;

@Injectable()
export abstract class PythonResidentService implements OnModuleDestroy {
  protected abstract readonly scriptName: string;

  protected handleMessage(message: RpcResponse): void {
    void message; // subclasses may consume out-of-band notifications here
  }

  private proc: ChildProcess | null = null;
  private nextId = 1;
  private pending = new Map<number, Resolve>();
  private buf = '';

  private _pythonExe: string | null = null;
  private _scriptPath: string | null = null;

  // Engine status from Python's ready signal
  private engineReady = false;
  private engineError: string | null = null;
  private readyResolve: (() => void) | null = null;

  // Circuit breaker: a script that crashes within QUICK_FAIL_MS of spawn is
  // assumed broken (e.g. missing model files). After QUICK_FAIL_LIMIT such
  // crashes the service is disabled for COOLDOWN_MS so callers fail fast
  // instead of paying ~200ms-per-call to spawn a doomed Python process.
  private static readonly QUICK_FAIL_MS = 3000;
  private static readonly QUICK_FAIL_LIMIT = 2;
  private static readonly COOLDOWN_MS = 60_000;
  private startedAt = 0;
  private quickFailCount = 0;
  private disabledUntil = 0;

  protected get pythonExe(): string {
    if (!this._pythonExe) {
      if (existsSync(EMBEDDED_PYTHON_EXE)) {
        this._pythonExe = EMBEDDED_PYTHON_EXE;
      } else {
        const envExe = process.env['PYTHON_EXEC'];
        const localAppData = process.env['LOCALAPPDATA'] ?? '';
        const candidates = envExe
          ? [envExe]
          : [
              `${localAppData}\\Programs\\Python\\Python312\\python.exe`,
              `${localAppData}\\Programs\\Python\\Python311\\python.exe`,
              `${localAppData}\\Programs\\Python\\Python310\\python.exe`,
              'C:\\Python312\\python.exe',
              'C:\\Python311\\python.exe',
              'C:\\Python310\\python.exe',
            ];
        this._pythonExe = candidates.find((p) => existsSync(p)) ?? 'python';
      }
    }
    return this._pythonExe;
  }

  protected get scriptPath(): string {
    if (!this._scriptPath) {
      // Dev mode: prefer source python/ directory (cwd-based)
      const devPath = join(process.cwd(), 'python', this.scriptName);
      if (existsSync(devPath)) {
        this._scriptPath = devPath;
        return this._scriptPath;
      }

      // Packaged mode: resources path
      const packagedPath = join(PYTHON_DIR, this.scriptName);
      if (existsSync(packagedPath)) {
        this._scriptPath = packagedPath;
        return this._scriptPath;
      }

      // Fallback: derive from __dirname (out/main/.../xxx.js → project-root/python/)
      const fallbackPath = join(__dirname, '..', '..', '..', '..', 'python', this.scriptName);
      // eslint-disable-next-line no-console
      console.warn(`[${this.scriptName}] script not found in dev/packaged paths, using fallback: ${fallbackPath}`);
      this._scriptPath = fallbackPath;
    }
    return this._scriptPath;
  }

  protected start(): void {
    if (this.proc) return;
    // Pass the script via cwd + bare filename (instead of an absolute argv path)
    // because Electron Main's spawn drops Chinese segments from the path
    // when combined with `-X utf8` on Windows. PYTHONUTF8 in env replaces -X utf8.
    this.startedAt = Date.now();
    this.engineReady = false;
    this.engineError = null;
    this.proc = spawn(this.pythonExe, [this.scriptName], {
      stdio: ['pipe', 'pipe', 'pipe'],
      cwd: dirname(this.scriptPath),
      env: { ...process.env, PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1' },
      windowsHide: true,
    });

    // Prevent "write after EOF" EPIPE from becoming an uncaughtException when
    // the process exits while a write is in flight.
    (this.proc.stdin as NodeJS.WritableStream).on('error', () => {});

    (this.proc.stdout as NodeJS.ReadableStream).on('data', (chunk: Buffer) => {
      this.buf += chunk.toString('utf8');
      let nl: number;
      while ((nl = this.buf.indexOf('\n')) !== -1) {
        const line = this.buf.slice(0, nl).trim();
        this.buf = this.buf.slice(nl + 1);
        if (!line) continue;
        try {
          const res = JSON.parse(line) as RpcResponse;
          // Handle the ready signal from Python (first message after spawn)
          if ((res as Record<string, unknown>).ready === true) {
            this.engineReady = true;
            this.engineError = typeof (res as Record<string, unknown>).error === 'string'
              ? (res as Record<string, unknown>).error as string
              : null;
            if (this.engineError) {
              // eslint-disable-next-line no-console
              console.warn(`[${this.scriptName}] engine loaded with error: ${this.engineError}`);
            }
            this.readyResolve?.();
            this.readyResolve = null;
            continue;
          }
          this.handleMessage(res);
          if (typeof res.id === 'number') {
            this.pending.get(res.id)?.(res);
            this.pending.delete(res.id);
          }
        } catch { console.warn(`[${this.scriptName}] JSON parse failed on line: ${line.slice(0, 120)}`); } // eslint-disable-line no-console
      }
    });

    (this.proc.stderr as NodeJS.ReadableStream).on('data', (chunk: Buffer) => {
      // eslint-disable-next-line no-console
      console.error(`[${this.scriptName}] stderr:`, chunk.toString('utf8').trim());
    });

    this.proc.on('exit', (code) => {
      const ranFor = Date.now() - this.startedAt;
      // eslint-disable-next-line no-console
      console.warn(`[${this.scriptName}] exited with code`, code, `after ${String(ranFor)}ms`);
      this.proc = null;
      this.engineReady = false;
      if (code !== 0 && ranFor < PythonResidentService.QUICK_FAIL_MS) {
        this.quickFailCount += 1;
        if (this.quickFailCount >= PythonResidentService.QUICK_FAIL_LIMIT) {
          this.disabledUntil = Date.now() + PythonResidentService.COOLDOWN_MS;
          // eslint-disable-next-line no-console
          console.error(`[${this.scriptName}] disabled for ${String(PythonResidentService.COOLDOWN_MS / 1000)}s after ${String(this.quickFailCount)} quick crashes`);
          this.quickFailCount = 0;
        }
      } else {
        this.quickFailCount = 0;
      }
      for (const resolve of this.pending.values()) {
        resolve({ id: -1, error: 'process exited' });
      }
      this.pending.clear();
    });
  }

  /** Start the Python process and wait for its ready signal (up to 60s for model download). */
  async warmup(): Promise<void> {
    if (this.engineReady) return;
    if (!this.proc) this.start();
    if (this.engineReady) return;
    // Wait for the ready signal
    await new Promise<void>((resolve) => {
      this.readyResolve = resolve;
      // Safety timeout: if Python never sends ready, resolve anyway after 60s
      setTimeout(() => {
        if (this.readyResolve) {
          this.readyResolve = null;
          resolve();
        }
      }, 60_000);
    });
  }

  get isReady(): boolean {
    return this.engineReady && !this.engineError;
  }

  call<T extends RpcResponse>(req: Omit<RpcRequest, 'id'>): Promise<T> {
    if (this.disabledUntil > Date.now()) {
      const remaining = Math.ceil((this.disabledUntil - Date.now()) / 1000);
      return Promise.reject(new Error(`${this.scriptName} disabled (cooldown ${String(remaining)}s)`));
    }
    // If engine reports not-ok from ready signal, fail fast without spawning
    if (this.engineError && !this.engineReady) {
      return Promise.reject(new Error(`${this.scriptName}: ${this.engineError}`));
    }
    if (!this.proc) this.start();
    const proc = this.proc as ChildProcess;
    const id = this.nextId++;
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`python rpc timeout: ${JSON.stringify(req)}`));
      }, 30_000);

      this.pending.set(id, (res) => {
        clearTimeout(timer);
        if (typeof res.error !== 'string') this.quickFailCount = 0;
        resolve(res as T);
      });

      (proc.stdin as NodeJS.WritableStream).write(JSON.stringify({ ...req, id }) + '\n');
    });
  }

  onModuleDestroy(): void {
    this.proc?.kill();
    this.proc = null;
  }
}
