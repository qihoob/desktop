import { Injectable } from '@nestjs/common';
import koffi from 'koffi';
import type { WindowInfo } from './types';
import {
  IsWindowVisible,
  GetWindowTextLengthW,
  GetWindowTextW,
  GetClassNameW,
  GetWindowThreadProcessId,
  EnumWindowsCb,
  EnumWindows,
  GetAncestor,
  GetWindowRect,
  GA_ROOTOWNER,
} from './win32-bindings';

@Injectable()
export class WindowFinderService {
  findAll(): WindowInfo[] {
    if (!EnumWindows) return [];

    const found = new Map<string, WindowInfo>();

    const callback = koffi.register((hwnd: unknown) => {
      const raw = koffi.address(hwnd);
      const info = this.getLockCandidateInfo(raw);
      if (info) {
        const groupKey = this.toCanonicalHwnd(raw).toString(16).padStart(16, '0');
        found.set(groupKey, this.chooseListedTarget(found.get(groupKey), info));
      }
      return true;
    }, koffi.pointer(EnumWindowsCb));

    try {
      EnumWindows(callback, 0);
    } finally {
      koffi.unregister(callback);
    }
    return [...found.values()];
  }

  findByTitle(title: string): WindowInfo | null {
    return this.findAll().find((w) => w.title.includes(title)) ?? null;
  }

  findWechat(): WindowInfo | null {
    return this.findAll().find((w) => w.title.includes('微信') || w.title.includes('WeChat')) ?? null;
  }

  canonicalizeHwnd(hwnd: bigint): bigint {
    return this.getLockCandidate(hwnd).hwnd;
  }

  private getLockCandidateInfo(hwnd: bigint): WindowInfo | null {
    const candidate = this.getLockCandidate(hwnd);
    return this.isUsableLockTarget(candidate.info) ? candidate.info : null;
  }

  private getLockCandidate(hwnd: bigint): { hwnd: bigint; info: WindowInfo | null } {
    const rawInfo = this.getWindowInfo(hwnd);
    const canonicalHwnd = this.toCanonicalHwnd(hwnd);
    if (canonicalHwnd === hwnd) {
      return { hwnd, info: rawInfo };
    }

    const canonicalInfo = this.getWindowInfo(canonicalHwnd);
    if (this.isPreferredLockTarget(canonicalInfo, rawInfo)) {
      return { hwnd: canonicalHwnd, info: canonicalInfo };
    }

    return { hwnd, info: rawInfo };
  }

  private toCanonicalHwnd(hwnd: bigint): bigint {
    if (!GetAncestor || !hwnd) return hwnd;
    const root = koffi.address(GetAncestor(hwnd, GA_ROOTOWNER) as object);
    return root || hwnd;
  }

  private isPreferredLockTarget(candidate: WindowInfo | null, fallback: WindowInfo | null): boolean {
    if (!this.isUsableLockTarget(candidate)) return false;
    if (!this.isUsableLockTarget(fallback)) return true;
    return this.getWindowRank(candidate as WindowInfo) > this.getWindowRank(fallback as WindowInfo);
  }

  private chooseListedTarget(current: WindowInfo | undefined, next: WindowInfo): WindowInfo {
    if (!current) return next;
    return this.getWindowRank(next) > this.getWindowRank(current) ? next : current;
  }

  private isUsableLockTarget(info: WindowInfo | null): boolean {
    if (!info || info.title.length === 0) return false;
    // Exclude transient popups (JumpList, tooltip, UWP CoreWindow shells).
    // WeChat 4.x's taskbar JumpList ("微信 的跳转列表") is enumerated as a
    // top-level window with class Windows.UI.Core.CoreWindow at ~384×165 px;
    // locking it gives a tiny popup as the "session" instead of the app.
    if (info.className === 'Windows.UI.Core.CoreWindow') return false;
    if (info.className === 'tooltips_class32') return false;
    if (/跳转列表|Jump\s*List/i.test(info.title)) return false;
    // Allow hidden windows: WeChat etc. minimize to tray (IsWindowVisible=false)
    // but the user still wants to lock them. lockWindow's recoverZeroSizeWindow
    // will pull the window back to a default size when locked.
    return true;
  }

  private hasNonZeroBounds(hwnd: bigint): boolean {
    if (!GetWindowRect) return true;
    const rect = { left: 0, top: 0, right: 0, bottom: 0 };
    if (!(GetWindowRect(hwnd, rect) as boolean)) return false;
    return rect.right > rect.left && rect.bottom > rect.top;
  }

  private getWindowInfo(hwnd: bigint): WindowInfo | null {
    if (!IsWindowVisible || !GetWindowTextLengthW || !GetWindowTextW || !GetWindowThreadProcessId) {
      return null;
    }
    const visible = IsWindowVisible(hwnd) as boolean;
    const len = GetWindowTextLengthW(hwnd) as number;
    if (len <= 0) return null;

    const buf = Buffer.alloc((len + 1) * 2);
    GetWindowTextW(hwnd, buf, len + 1);
    const title = buf.toString('utf16le').replace(/\0/g, '');

    const clsBuf = Buffer.alloc(512);
    const className = GetClassNameW
      ? (GetClassNameW(hwnd, clsBuf, 256) as number) > 0
        ? clsBuf.toString('utf16le').replace(/\0/g, '')
        : ''
      : '';

    const pidBuf = [0];
    GetWindowThreadProcessId(hwnd, pidBuf);
    const pid = pidBuf[0];

    return { hwnd, title, className, pid, visible };
  }

  private getWindowRank(info: WindowInfo): number {
    let score = 0;
    if (this.hasNonZeroBounds(info.hwnd)) score += 100;
    if (info.className === 'Chrome_WidgetWin_1') score += 50;
    if (info.className.includes('RenderWidgetHost')) score -= 50;
    score += Math.min(info.title.length, 32);
    return score;
  }
}
