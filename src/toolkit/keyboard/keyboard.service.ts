import { Injectable } from '@nestjs/common';
import { clipboard } from 'electron';
import { PostMessageW, VkKeyScanW, WM_KEYDOWN, WM_KEYUP, WM_CHAR, GetWindowThreadProcessId } from '../window-finder/win32-bindings';
import { keybdEvent, KEYEVENTF_KEYUP, AttachThreadInput, GetCurrentThreadId } from './keybd-event';

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

// Gaussian random (Box-Muller) — more human-like interval distribution than uniform.
function gaussMs(mean: number, std: number): number {
  const u = 1 - Math.random();
  const v = Math.random();
  const z = Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  return Math.max(5, Math.round(mean + z * std));
}

const VK_RETURN  = 0x0D;
const VK_BACK    = 0x08;
const VK_TAB     = 0x09;
const VK_ESCAPE  = 0x1B;
const VK_DELETE  = 0x2E;
const VK_CONTROL = 0x11;
const VK_A       = 0x41;
const VK_V       = 0x56;

const NAMED_KEYS: Record<string, number> = {
  Enter: VK_RETURN, Backspace: VK_BACK, Tab: VK_TAB, Escape: VK_ESCAPE, Delete: VK_DELETE,
};

@Injectable()
export class KeyboardService {
  async pasteText(_hwnd: bigint, text: string): Promise<void> {
    const prev = clipboard.readText();
    try {
      clipboard.writeText(text);
      // Wait for clipboard to be ready before sending keys — Gaussian ~80ms.
      await sleep(gaussMs(80, 20));
      if (keybdEvent) {
        // Hardware-level Ctrl+V: targets the focused window via the hardware input queue.
        // Caller must ensure WeChat's thread is attached (see attachToHwnd) so the
        // focus set by the prior click is visible to this thread's input queue.
        keybdEvent(VK_CONTROL, 0, 0, 0);
        await sleep(gaussMs(22, 8));   // Ctrl held before V
        keybdEvent(VK_V, 0, 0, 0);
        await sleep(gaussMs(45, 12));  // V hold duration
        keybdEvent(VK_V, 0, KEYEVENTF_KEYUP, 0);
        await sleep(gaussMs(22, 8));   // V up before Ctrl release
        keybdEvent(VK_CONTROL, 0, KEYEVENTF_KEYUP, 0);
      } else if (PostMessageW) {
        PostMessageW(_hwnd, WM_KEYDOWN, VK_CONTROL, 0);
        await sleep(gaussMs(22, 8));
        PostMessageW(_hwnd, WM_KEYDOWN, VK_V, 0);
        await sleep(gaussMs(45, 12));
        PostMessageW(_hwnd, WM_KEYUP, VK_V, 0);
        await sleep(gaussMs(22, 8));
        PostMessageW(_hwnd, WM_KEYUP, VK_CONTROL, 0);
      }
      // Post-paste settle time before next action — Gaussian ~130ms.
      await sleep(gaussMs(130, 35));
    } finally {
      clipboard.writeText(prev);
    }
  }

  /**
   * Bridge the calling thread's input queue with the target window's owning
   * thread so cross-process focus (set by mouse_event clicks on an embedded
   * WeChat) is visible when hardware key injection routes to the focused
   * control. Returns a detach function — call it once paste/keys are done.
   * No-op (returns identity) when bindings are unavailable or the target
   * already lives in the current thread.
   */
  attachToHwnd(hwnd: bigint): () => void {
    if (!GetWindowThreadProcessId || !GetCurrentThreadId || !AttachThreadInput) {
      return () => {};
    }
    const pidBuf = [0];
    const targetTid = GetWindowThreadProcessId(hwnd, pidBuf) as number;
    const myTid = GetCurrentThreadId();
    if (targetTid <= 0 || targetTid === myTid) return () => {};
    const ok = AttachThreadInput(myTid, targetTid, true) as boolean;
    if (!ok) return () => {};
    return () => {
      try { AttachThreadInput(myTid, targetTid, false); } catch { /* best-effort */ }
    };
  }

  async typeText(hwnd: bigint, text: string, intervalMs = 50): Promise<void> {
    if (!PostMessageW || !VkKeyScanW) return;
    for (const ch of text) {
      const vk = VkKeyScanW(ch.charCodeAt(0)) & 0xFF;
      PostMessageW(hwnd, WM_KEYDOWN, vk, 0);
      PostMessageW(hwnd, WM_CHAR, ch.charCodeAt(0), 0);
      PostMessageW(hwnd, WM_KEYUP, vk, 0);
      await sleep(intervalMs + Math.random() * 30);
    }
  }

  pressKey(hwnd: bigint, key: string): void {
    if (!PostMessageW) return;
    // Handle Ctrl+X combos (e.g. "Ctrl+A", "Ctrl+C").
    const ctrlMatch = /^Ctrl\+(.+)$/i.exec(key);
    if (ctrlMatch) {
      const baseVk = NAMED_KEYS[ctrlMatch[1]] ?? ctrlMatch[1].toUpperCase().charCodeAt(0);
      PostMessageW(hwnd, WM_KEYDOWN, VK_CONTROL, 0);
      PostMessageW(hwnd, WM_KEYDOWN, baseVk, 0);
      PostMessageW(hwnd, WM_KEYUP, baseVk, 0);
      PostMessageW(hwnd, WM_KEYUP, VK_CONTROL, 0);
      return;
    }
    const vk = NAMED_KEYS[key] ?? key.toUpperCase().charCodeAt(0);
    PostMessageW(hwnd, WM_KEYDOWN, vk, 0);
    PostMessageW(hwnd, WM_KEYUP, vk, 0);
  }

  clearInput(hwnd: bigint): void {
    if (!PostMessageW) return;
    PostMessageW(hwnd, WM_KEYDOWN, VK_CONTROL, 0);
    PostMessageW(hwnd, WM_KEYDOWN, VK_A, 0);
    PostMessageW(hwnd, WM_KEYUP, VK_A, 0);
    PostMessageW(hwnd, WM_KEYUP, VK_CONTROL, 0);
    PostMessageW(hwnd, WM_KEYDOWN, VK_DELETE, 0);
    PostMessageW(hwnd, WM_KEYUP, VK_DELETE, 0);
  }
}
