import { Injectable, OnModuleInit } from '@nestjs/common';
import { createWriteStream, existsSync, mkdirSync, unlinkSync } from 'fs';
import { EventEmitter } from 'events';
import https from 'https';
import { execFile } from 'child_process';
import { promisify } from 'util';
import { PYTHON_DIR, EMBEDDED_PYTHON_EXE } from '../config/paths';

const execFileAsync = promisify(execFile);

const PYTHON_ARCHIVE_URL =
  'https://github.com/indygreg/python-build-standalone/releases/download/20250317/' +
  'cpython-3.12.9+20250317-x86_64-pc-windows-msvc-shared-install_only.tar.gz';

export type BootstrapPhase = 'checking' | 'downloading' | 'extracting' | 'ready' | 'error';

export interface BootstrapStatus {
  phase: BootstrapPhase;
  progress: number; // 0–100
  error?: string;
}

@Injectable()
export class PythonBootstrapService extends EventEmitter implements OnModuleInit {
  private _status: Readonly<BootstrapStatus> = { phase: 'checking', progress: 0 };
  private _running = false;

  get pythonExe(): string {
    if (existsSync(EMBEDDED_PYTHON_EXE)) return EMBEDDED_PYTHON_EXE;

    const envExe = process.env['PYTHON_EXEC'];
    if (envExe && existsSync(envExe)) return envExe;

    const candidates = [
      'C:\\Users\\Administrator\\AppData\\Local\\Programs\\Python\\Python312\\python.exe',
      'C:\\Users\\Administrator\\AppData\\Local\\Programs\\Python\\Python311\\python.exe',
      'C:\\Python312\\python.exe',
      'C:\\Python311\\python.exe',
    ];
    return candidates.find((p) => existsSync(p)) ?? 'python';
  }

  get status(): Readonly<BootstrapStatus> {
    return this._status;
  }

  onModuleInit(): void {
    if (existsSync(EMBEDDED_PYTHON_EXE)) {
      this.setStatus({ phase: 'ready', progress: 100 });
    } else if (this.hasFallbackPython()) {
      this.setStatus({ phase: 'ready', progress: 100 });
    } else {
      void this.runBootstrap();
    }
  }

  private hasFallbackPython(): boolean {
    const envExe = process.env['PYTHON_EXEC'];
    if (envExe && existsSync(envExe)) return true;

    // Common Windows Python locations
    const candidates = [
      'C:\\Users\\Administrator\\AppData\\Local\\Programs\\Python\\Python312\\python.exe',
      'C:\\Users\\Administrator\\AppData\\Local\\Programs\\Python\\Python311\\python.exe',
      'C:\\Python312\\python.exe',
      'C:\\Python311\\python.exe',
    ];
    return candidates.some((p) => existsSync(p));
  }

  async runBootstrap(): Promise<void> {
    if (this._running) return;
    this._running = true;

    const archivePath = `${PYTHON_DIR}/_python.tar.gz`;
    try {
      mkdirSync(PYTHON_DIR, { recursive: true });

      this.setStatus({ phase: 'downloading', progress: 0 });
      await this.download(PYTHON_ARCHIVE_URL, archivePath);

      this.setStatus({ phase: 'extracting', progress: 0 });
      await execFileAsync('tar', ['-xzf', archivePath, '--strip-components=1', '-C', PYTHON_DIR]);

      try { unlinkSync(archivePath); } catch { /* cleanup best-effort */ }

      this.setStatus({ phase: 'ready', progress: 100 });
    } catch (err) {
      try { unlinkSync(archivePath); } catch { /* ignore */ }
      this.setStatus({ phase: 'error', progress: 0, error: String(err) });
    } finally {
      this._running = false;
    }
  }

  private setStatus(status: BootstrapStatus): void {
    this._status = Object.freeze({ ...status });
    this.emit('status', this._status);
  }

  private download(url: string, dest: string): Promise<void> {
    return new Promise((resolve, reject) => {
      const file = createWriteStream(dest);
      file.on('error', reject);

      let downloaded = 0;
      let total = 0;

      const get = (targetUrl: string): void => {
        https.get(targetUrl, { headers: { 'User-Agent': 'electron' } }, (res) => {
          if (res.statusCode === 301 || res.statusCode === 302) {
            get(res.headers.location ?? targetUrl);
            return;
          }
          if (res.statusCode !== 200) {
            reject(new Error(`HTTP ${String(res.statusCode ?? "unknown")}`));
            return;
          }
          total = parseInt(res.headers['content-length'] ?? '0', 10);
          res.on('data', (chunk: Buffer) => {
            downloaded += chunk.length;
            if (total > 0) {
              this.setStatus({ phase: 'downloading', progress: Math.round((downloaded / total) * 100) });
            }
          });
          res.pipe(file);
          file.on('finish', () => { resolve(); });
          res.on('error', reject);
        }).on('error', reject);
      };

      get(url);
    });
  }
}
