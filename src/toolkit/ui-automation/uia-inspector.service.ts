import { Injectable } from '@nestjs/common';
import { execFileSync, execFile } from 'child_process';
import { join } from 'path';
import { existsSync } from 'fs';

export interface UiaElement {
  title: string;
  ctrl_type: string;
}

export interface UiaResult {
  ok: boolean;
  children?: UiaElement[];
  error?: string;
}

@Injectable()
export class UiaInspectorService {
  private healthy = false;
  private pythonExe = 'python';
  private cachedScriptPath: string | null = null;

  selfTest(): boolean {
    try {
      execFileSync(this.pythonExe, ['-c', 'import pywinauto'], { stdio: 'ignore', timeout: 5000 });
      this.healthy = true;
    } catch {
      this.healthy = false;
    }
    return this.healthy;
  }

  get isAvailable(): boolean { return this.healthy; }

  async inspect(hwnd: bigint): Promise<UiaResult> {
    if (!this.healthy) return { ok: false, error: 'pywinauto unavailable' };
    const scriptPath = this.resolveScript();
    const req = JSON.stringify({ cmd: 'uia_inspect', hwnd_hex: hwnd.toString(16).padStart(16, '0') });
    return new Promise((resolve) => {
      execFile(this.pythonExe, ['-X', 'utf8', scriptPath, req], {
        encoding: 'utf8', timeout: 10_000,
      }, (err, stdout) => {
        if (err) { resolve({ ok: false, error: err.message }); return; }
        try {
          resolve(JSON.parse(stdout.trim()) as UiaResult);
        } catch (e) {
          resolve({ ok: false, error: `parse error: ${String(e)}` });
        }
      });
    });
  }

  private resolveScript(): string {
    if (!this.cachedScriptPath) {
      const inResources = join(process.resourcesPath, 'python', 'win32_helpers.py');
      this.cachedScriptPath = existsSync(inResources)
        ? inResources
        : join(__dirname, '..', '..', '..', '..', 'python', 'win32_helpers.py');
    }
    return this.cachedScriptPath;
  }
}
