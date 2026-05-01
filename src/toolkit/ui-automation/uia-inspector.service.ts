import { Injectable } from '@nestjs/common';
import { execSync } from 'child_process';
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
      execSync(`${this.pythonExe} -c "import pywinauto"`, { stdio: 'ignore', timeout: 5000 });
      this.healthy = true;
    } catch {
      this.healthy = false;
    }
    return this.healthy;
  }

  get isAvailable(): boolean { return this.healthy; }

  inspect(hwnd: bigint): UiaResult {
    if (!this.healthy) return { ok: false, error: 'pywinauto unavailable' };
    const scriptPath = this.resolveScript();
    const req = JSON.stringify({ cmd: 'uia_inspect', hwnd_hex: hwnd.toString(16).padStart(16, '0') });
    try {
      const out = execSync(`${this.pythonExe} -X utf8 ${scriptPath} ${JSON.stringify(req)}`, {
        encoding: 'utf8', timeout: 10_000,
      });
      return JSON.parse(out.trim()) as UiaResult;
    } catch (e) {
      return { ok: false, error: String(e) };
    }
  }

  private resolveScript(): string {
    if (!this.cachedScriptPath) {
      const inResources = join(process.resourcesPath ?? '', 'python', 'win32_helpers.py');
      this.cachedScriptPath = existsSync(inResources)
        ? inResources
        : join(__dirname, '..', '..', '..', '..', 'python', 'win32_helpers.py');
    }
    return this.cachedScriptPath;
  }
}
