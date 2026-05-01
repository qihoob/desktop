import { Injectable } from '@nestjs/common';
import { PostMessageW, VkKeyScanW, WM_KEYDOWN, WM_KEYUP, WM_CHAR } from '../window-finder/win32-bindings';

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

const VK_RETURN  = 0x0D;
const VK_BACK    = 0x08;
const VK_TAB     = 0x09;
const VK_ESCAPE  = 0x1B;
const VK_DELETE  = 0x2E;
const VK_CONTROL = 0x11;
const VK_A       = 0x41;

const NAMED_KEYS: Record<string, number> = {
  Enter: VK_RETURN, Backspace: VK_BACK, Tab: VK_TAB, Escape: VK_ESCAPE, Delete: VK_DELETE,
};

@Injectable()
export class KeyboardService {
  async typeText(hwnd: bigint, text: string, intervalMs = 50): Promise<void> {
    if (!PostMessageW || !VkKeyScanW) return;
    for (const ch of text) {
      const vk = VkKeyScanW(ch.charCodeAt(0)) & 0xFF;
      PostMessageW(hwnd, WM_KEYDOWN!, vk, 0);
      PostMessageW(hwnd, WM_CHAR!, ch.charCodeAt(0), 0);
      PostMessageW(hwnd, WM_KEYUP!, vk, 0);
      await sleep(intervalMs + Math.random() * 30);
    }
  }

  pressKey(hwnd: bigint, key: string): void {
    if (!PostMessageW) return;
    const vk = NAMED_KEYS[key] ?? key.toUpperCase().charCodeAt(0);
    PostMessageW(hwnd, WM_KEYDOWN!, vk, 0);
    PostMessageW(hwnd, WM_KEYUP!, vk, 0);
  }

  clearInput(hwnd: bigint): void {
    if (!PostMessageW) return;
    // Ctrl+A to select all, then Delete to clear
    PostMessageW(hwnd, WM_KEYDOWN!, VK_CONTROL, 0);
    PostMessageW(hwnd, WM_KEYDOWN!, VK_A, 0);
    PostMessageW(hwnd, WM_KEYUP!, VK_A, 0);
    PostMessageW(hwnd, WM_KEYUP!, VK_CONTROL, 0);
    PostMessageW(hwnd, WM_KEYDOWN!, VK_DELETE, 0);
    PostMessageW(hwnd, WM_KEYUP!, VK_DELETE, 0);
  }
}
