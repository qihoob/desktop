import { describe, it, expect, vi, beforeEach } from 'vitest';
import { clipboard } from 'electron';
import { PostMessageW, VkKeyScanW } from '../window-finder/win32-bindings';
import { KeyboardService } from './keyboard.service';

vi.mock('electron', () => ({
  clipboard: {
    readText: vi.fn(),
    writeText: vi.fn(),
  },
}));

vi.mock('../window-finder/win32-bindings', () => ({
  PostMessageW: vi.fn(),
  VkKeyScanW: vi.fn(),
  WM_KEYDOWN: 0x0100,
  WM_KEYUP: 0x0101,
  WM_CHAR: 0x0102,
}));

describe('KeyboardService', () => {
  let service: KeyboardService;
  const hwnd = BigInt('0x12345678');

  beforeEach(() => {
    service = new KeyboardService();
    vi.clearAllMocks();
  });

  describe('pasteText', () => {
    it('preserves clipboard after paste', async () => {
      vi.mocked(clipboard.readText).mockReturnValue('original'); // eslint-disable-line @typescript-eslint/unbound-method
      await service.pasteText(hwnd, 'new');
      expect(clipboard.writeText).toHaveBeenLastCalledWith('original'); // eslint-disable-line @typescript-eslint/unbound-method
    });

    it('sends Ctrl+V sequence', async () => {
      vi.mocked(clipboard.readText).mockReturnValue('orig'); // eslint-disable-line @typescript-eslint/unbound-method
      await service.pasteText(hwnd, 'text');
      const calls = vi.mocked(PostMessageW).mock.calls;
      expect(calls.some((c) => c[2] === 0x11)).toBe(true); // VK_CONTROL
    });
  });

  describe('typeText', () => {
    it('types characters', async () => {
      vi.mocked(VkKeyScanW).mockReturnValue(0x41);
      await service.typeText(hwnd, 'A');
      expect(PostMessageW).toHaveBeenCalled();
    });
  });

  describe('pressKey', () => {
    it('presses Enter key', () => {
      service.pressKey(hwnd, 'Enter');
      const calls = vi.mocked(PostMessageW).mock.calls;
      expect(calls.some((c) => c[2] === 0x0D)).toBe(true);
    });
  });

  describe('clearInput', () => {
    it('clears input field', () => {
      service.clearInput(hwnd);
      expect(PostMessageW).toHaveBeenCalled();
    });
  });
});
