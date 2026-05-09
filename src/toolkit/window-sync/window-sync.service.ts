// @PROTECTED — DO NOT MODIFY without the user's explicit permission.
// Window-sync service: manages Python sync/guard child processes,
// sends move/owner commands, handles process lifecycle and error recovery.
import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { spawn, ChildProcess } from 'child_process';
import { dirname, join } from 'path';
import { existsSync } from 'fs';
import { PYTHON_DIR, EMBEDDED_PYTHON_EXE } from '../../main/config/paths';

const SYNC_INTERVAL_MS = 16;  // ~60 fps — sufficient for smooth window tracking without saturating the Python stdin pipe
const GUARD_INTERVAL_MS = 2000;

@Injectable()
export class WindowSyncService implements OnModuleDestroy {
  private syncWorker: ChildProcess | null = null;
  private guardWorker: ChildProcess | null = null;
  private lockSyncTimer: ReturnType<typeof setInterval> | null = null;
  private guardTimer: ReturnType<typeof setInterval> | null = null;

  // HWND values are 64-bit on x64 Windows; storing as bigint avoids the
  // silent upper-bit truncation that Number/readInt32LE would introduce.
  private lockedHwnd = 0n;
  private cachedMainHwnd = 0n;
  private shellX = 0;
  private shellY = 0;
  private shellWidth = 0;
  private shellHeight = 0;
  private xOffset = 0;
  private yOffset = 0;
  private bottomReserve = 0;
  private frameLeft = 0;
  private frameTop = 0;
  private frameRight = 0;
  private frameBottom = 0;
  private shouldBindOwner = true;
  private onGoneCallback: (() => void) | null = null;
  private onStartFailedCallback: (() => void) | null = null;

  private get pythonExe(): string {
    if (existsSync(EMBEDDED_PYTHON_EXE)) return EMBEDDED_PYTHON_EXE;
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
    return candidates.find((p) => existsSync(p)) ?? 'python';
  }

  private get syncScriptPath(): string {
    const inResources = join(PYTHON_DIR, 'window_sync_worker.py');
    if (existsSync(inResources)) return inResources;
    return join(process.cwd(), 'python', 'window_sync_worker.py');
  }

  private get guardScriptPath(): string {
    const inResources = join(PYTHON_DIR, 'window_guard_worker.py');
    if (existsSync(inResources)) return inResources;
    return join(process.cwd(), 'python', 'window_guard_worker.py');
  }

  lock(
    hwnd: bigint,
    mainHwnd: bigint,
    shellX: number,
    shellY: number,
    shellWidth: number,
    shellHeight: number,
    xOffset: number,
    yOffset: number,
    bottomReserve: number,
    frameLeft: number,
    frameTop: number,
    frameRight: number,
    frameBottom: number,
    shouldBindOwner = true,
    onGone?: () => void,
    onStartFailed?: () => void,
  ): void {
    console.log(`[WindowSync.lock] hwnd=0x${hwnd.toString(16)} main=0x${mainHwnd.toString(16)} shell=${shellX},${shellY} ${shellWidth}x${shellHeight} xOffset=${xOffset} yOffset=${yOffset} bottomReserve=${bottomReserve}`);
    this.stopAll();
    this.lockedHwnd = hwnd;
    this.cachedMainHwnd = mainHwnd;
    this.shellX = shellX;
    this.shellY = shellY;
    this.shellWidth = shellWidth;
    this.shellHeight = shellHeight;
    this.xOffset = xOffset;
    this.yOffset = yOffset;
    this.bottomReserve = bottomReserve;
    this.frameLeft = frameLeft;
    this.frameTop = frameTop;
    this.frameRight = frameRight;
    this.frameBottom = frameBottom;
    this.shouldBindOwner = shouldBindOwner;
    this.onGoneCallback = onGone ?? null;
    this.onStartFailedCallback = onStartFailed ?? null;
    this.startSyncWorker();
    this.startGuard();
  }

  unlock(hwnd: bigint): void {
    this.stopAll();
    this.lockedHwnd = 0n;
    this.cachedMainHwnd = 0n;
    this.shouldBindOwner = true;
    this.onGoneCallback = null;
    this.onStartFailedCallback = null;
    if (hwnd) {
      spawn(this.pythonExe, ['-c', [
        'import ctypes, ctypes.wintypes',
        'u = ctypes.windll.user32',
        'try:',
        '    u.SetWindowLongPtrW.restype = ctypes.c_void_p',
        '    u.SetWindowLongPtrW.argtypes = [ctypes.wintypes.HWND, ctypes.c_int, ctypes.c_void_p]',
        `    u.SetWindowLongPtrW(${hwnd}, -8, 0)`,
        'except:',
        `    u.SetWindowLongW(${hwnd}, -8, 0)`,
      ].join('\n')], { windowsHide: true });
    }
  }

  async waitForStop(timeoutMs = 150): Promise<void> {
    const syncWorker = this.syncWorker;
    const guardWorker = this.guardWorker;
    this.stopAll();
    if (!syncWorker && !guardWorker) return;
    await Promise.race([
      new Promise<void>((resolve) => {
        let pending = 0;
        const done = () => {
          pending -= 1;
          if (pending <= 0) resolve();
        };
        if (syncWorker) {
          pending += 1;
          syncWorker.once('exit', done);
        }
        if (guardWorker) {
          pending += 1;
          guardWorker.once('exit', done);
        }
        if (pending === 0) resolve();
      }),
      new Promise<void>((resolve) => setTimeout(resolve, timeoutMs)),
    ]);
  }

  private startSyncWorker(): void {
    const scriptPath = this.syncScriptPath;
    const w = spawn(this.pythonExe, ['-u', 'window_sync_worker.py'], {
      stdio: ['pipe', 'pipe', 'pipe'],
      cwd: dirname(scriptPath),
      env: { ...process.env, PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1' },
      windowsHide: true,
    });
    this.syncWorker = w;
    let ownerAcked = false;
    const failStart = () => {
      if (this.syncWorker !== w || ownerAcked) return;
      this.onStartFailedCallback?.();
    };
    w.on('error', (err) => {
      console.error('[SyncWorker] error:', err.message);
      failStart();
    });
    w.on('exit', (code) => {
      console.warn('[SyncWorker] exited:', code);
      failStart();
      if (this.syncWorker === w) this.syncWorker = null;
    });
    w.stderr.on('data', (d: Buffer) => { console.error('[SyncWorker stderr]', d.toString().trim()); });
    w.stdout.on('data', (d: Buffer) => {
      const s = d.toString();
      if (!ownerAcked && s.includes('OK')) {
        ownerAcked = true;
        console.log('[SyncWorker] ✓ owner ack received');
      }
    });

    w.once('spawn', () => {
      if (this.syncWorker !== w) {
        console.warn('[SyncWorker] superseded before spawn, killing');
        try { w.kill(); } catch {}
        return;
      }
      if (this.shouldBindOwner) {
        console.log(`[SyncWorker] spawned pid=${w.pid}, sending owner hwnd=0x${this.lockedHwnd.toString(16)} main=0x${this.cachedMainHwnd.toString(16)}`);
        try { w.stdin.write(`owner ${this.lockedHwnd} ${this.cachedMainHwnd}\n`); }
        catch (e) {
          console.warn('[SyncWorker] owner write failed:', e);
          failStart();
        }
      } else {
        ownerAcked = true;
        console.log(`[SyncWorker] spawned pid=${w.pid}, owner bind skipped hwnd=0x${this.lockedHwnd.toString(16)}`);
      }
      this.startLockSync();
    });
  }

  private stopSyncWorker(): void {
    this.stopLockSync();
    if (this.syncWorker) {
      try { this.syncWorker.stdin!.write('quit\n'); } catch {}
      const w = this.syncWorker;
      setTimeout(() => { try { w.kill(); } catch {} }, 2000);
      this.syncWorker = null;
    }
  }

  private startGuard(): void {
    const scriptPath = this.guardScriptPath;
    const g = spawn(this.pythonExe, ['-u', 'window_guard_worker.py'], {
      stdio: ['pipe', 'pipe', 'pipe'],
      cwd: dirname(scriptPath),
      env: { ...process.env, PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1' },
      windowsHide: true,
    });
    this.guardWorker = g;
    g.on('error', (err) => { console.error('[Guard] error:', err.message); });
    g.on('exit', (code) => {
      console.warn('[Guard] exited:', code);
      if (this.guardWorker === g) this.guardWorker = null;
    });
    g.stdout.on('data', (data: Buffer) => {
      if (data.toString().includes('GONE')) {
        console.warn('[Guard] window gone!');
        this.onGoneCallback?.();
      }
    });

    g.once('spawn', () => {
      if (this.guardWorker !== g) {
        console.warn('[Guard] superseded before spawn, killing');
        try { g.kill(); } catch {}
        return;
      }
      console.log(`[Guard] spawned pid=${g.pid}, watching hwnd=0x${this.lockedHwnd.toString(16)}`);
      this.guardTimer = setInterval(() => {
        if (!this.guardWorker || !this.lockedHwnd) return;
        try { this.guardWorker.stdin!.write(`${this.lockedHwnd}\n`); } catch {}
      }, GUARD_INTERVAL_MS);
    });
  }

  private stopGuard(): void {
    if (this.guardTimer) { clearInterval(this.guardTimer); this.guardTimer = null; }
    if (this.guardWorker) {
      try { this.guardWorker.stdin!.write('quit\n'); } catch {}
      const g = this.guardWorker;
      setTimeout(() => { try { g.kill(); } catch {} }, 2000);
      this.guardWorker = null;
    }
  }

  private syncFast(): void {
    if (!this.lockedHwnd || !this.syncWorker) return;
    try {
      this.syncWorker.stdin!.write(
        `move ${this.lockedHwnd} ${this.cachedMainHwnd} ${this.shellX} ${this.shellY} ${this.shellWidth} ${this.shellHeight} ${this.xOffset} ${this.yOffset} ${this.bottomReserve} ${this.frameLeft} ${this.frameTop} ${this.frameRight} ${this.frameBottom}\n`,
      );
    } catch {}
  }

  private startLockSync(): void {
    this.stopLockSync();
    this.lockSyncTimer = setInterval(() => { this.syncFast(); }, SYNC_INTERVAL_MS);
  }

  private stopLockSync(): void {
    if (this.lockSyncTimer) { clearInterval(this.lockSyncTimer); this.lockSyncTimer = null; }
  }

  private stopAll(): void {
    this.stopGuard();
    this.stopSyncWorker(); // also calls stopLockSync
  }

  onModuleDestroy(): void {
    this.unlock(this.lockedHwnd);
  }
}
