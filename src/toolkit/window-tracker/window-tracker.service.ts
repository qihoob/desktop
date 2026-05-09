import { Injectable, OnModuleDestroy } from '@nestjs/common';
import type { WindowBounds } from '../window-finder/types';
import { GetWindowRect } from '../window-finder/win32-bindings';

const POLL_INTERVAL_MS = 80;

@Injectable()
export class WindowTrackerService implements OnModuleDestroy {
  private timers = new Map<string, ReturnType<typeof setInterval>>();

  getBounds(hwnd: bigint): WindowBounds | null {
    if (!GetWindowRect) return null;
    const rect = { left: 0, top: 0, right: 0, bottom: 0 };
    const ok = GetWindowRect(hwnd, rect) as boolean;
    if (!ok) return null;
    return {
      x: rect.left,
      y: rect.top,
      width: rect.right - rect.left,
      height: rect.bottom - rect.top,
    };
  }

  startTracking(
    key: string,
    hwnd: bigint,
    onChange: (bounds: WindowBounds) => void,
  ): () => void {
    this.stopTracking(key);

    let last: WindowBounds | null = null;

    const timer = setInterval(() => {
      const bounds = this.getBounds(hwnd);
      if (!bounds) return;
      if (
        last &&
        last.x === bounds.x &&
        last.y === bounds.y &&
        last.width === bounds.width &&
        last.height === bounds.height
      ) {
        return;
      }
      last = bounds;
      onChange(bounds);
    }, POLL_INTERVAL_MS);

    this.timers.set(key, timer);
    return () => { this.stopTracking(key); };
  }

  stopTracking(key: string): void {
    const timer = this.timers.get(key);
    if (timer) {
      clearInterval(timer);
      this.timers.delete(key);
    }
  }

  stopAll(): void {
    for (const key of this.timers.keys()) this.stopTracking(key);
  }

  onModuleDestroy(): void {
    this.stopAll();
  }
}
