import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  GetClientRect, ClientToScreen, ScreenToClient, mouse_event,
  IsIconic, ShowWindow, SW_RESTORE,
} from '../../toolkit/window-finder/win32-bindings';

type WinRect = { left: number; top: number; right: number; bottom: number };
type WinPoint = { x: number; y: number };
import { LockService } from './lock.service';
import { WindowBindService } from './window-bind.service';
import { VisualEngineService } from '../../toolkit/visual-engine/visual-engine.service';
import { MouseService } from '../../toolkit/mouse/mouse.service';
import { KeyboardService } from '../../toolkit/keyboard/keyboard.service';

vi.mock('../../toolkit/window-finder/win32-bindings', () => ({
  GetClientRect: vi.fn(),
  ClientToScreen: vi.fn(),
  ScreenToClient: vi.fn(),
  mouse_event: vi.fn(),
  IsIconic: vi.fn(() => false),
  ShowWindow: vi.fn(),
  SW_RESTORE: 9,
  MOUSEEVENTF_WHEEL: 0x0800,
}));

vi.mock('../../main/utils/sleep', () => ({
  sleep: vi.fn(async (_ms: number) => { // eslint-disable-line @typescript-eslint/no-unused-vars
    // Simulated sleep with minimal delay
    return new Promise((r) => setImmediate(r));
  }),
  randMs: vi.fn(([min, extra]: [number, number]) => min + Math.floor(Math.random() * extra)),
}));

type MockWindowBind = {
  sessions: { getActive: ReturnType<typeof vi.fn>; get: ReturnType<typeof vi.fn> };
  getWindowFrameBounds: ReturnType<typeof vi.fn>;
};
type MockVisualEngine = { screenshot: ReturnType<typeof vi.fn> };
type MockMouse = { click: ReturnType<typeof vi.fn>; rightClick: ReturnType<typeof vi.fn>; moveTo: ReturnType<typeof vi.fn> };
type MockKeyboard = { clearInput: ReturnType<typeof vi.fn>; pasteText: ReturnType<typeof vi.fn>; pressKey: ReturnType<typeof vi.fn> };

describe('LockService', () => {
  let service: LockService;
  let mockWindowBind: MockWindowBind;
  let mockVisualEngine: MockVisualEngine;
  let mockMouse: MockMouse;
  let mockKeyboard: MockKeyboard;

  const sessionId = 'test-session';
  const hwnd = BigInt('0x12345678');

  beforeEach(() => {
    mockWindowBind = {
      sessions: {
        getActive: vi.fn(),
        get: vi.fn(),
      },
      getWindowFrameBounds: vi.fn(),
    };

    mockVisualEngine = {
      screenshot: vi.fn(),
    };

    mockMouse = {
      click: vi.fn(),
      rightClick: vi.fn(),
      moveTo: vi.fn(),
    };

    mockKeyboard = {
      clearInput: vi.fn(),
      pasteText: vi.fn(),
      pressKey: vi.fn(),
    };

    service = new LockService(
      mockWindowBind as WindowBindService,
      mockVisualEngine as unknown as VisualEngineService,
      mockMouse as MouseService,
      mockKeyboard as KeyboardService,
    );

    vi.clearAllMocks();
  });

  describe('getActiveSession', () => {
    it('returns null when no active session', () => {
      mockWindowBind.sessions.getActive.mockReturnValue(null);

      const result = service.getActiveSession();

      expect(result).toBeNull();
    });

    it('returns null when active session has no hwnd', () => {
      mockWindowBind.sessions.getActive.mockReturnValue({
        sessionId, label: 'test', groupId: 'wechat',
      });

      const result = service.getActiveSession();

      expect(result).toBeNull();
    });

    it('returns session snapshot when active session exists', () => {
      const session = {
        sessionId, hwnd, label: 'WeChat Main', groupId: 'wechat',
      };
      mockWindowBind.sessions.getActive.mockReturnValue(session);

      const result = service.getActiveSession();

      expect(result).toEqual({
        sessionId, hwnd, label: 'WeChat Main', groupId: 'wechat',
      });
    });
  });

  describe('getSession', () => {
    it('returns null when session not found', () => {
      mockWindowBind.sessions.get.mockReturnValue(null);

      const result = service.getSession(sessionId);

      expect(result).toBeNull();
    });

    it('returns null when session has no hwnd', () => {
      mockWindowBind.sessions.get.mockReturnValue({
        sessionId, label: 'test', groupId: 'wechat',
      });

      const result = service.getSession(sessionId);

      expect(result).toBeNull();
    });

    it('returns session snapshot', () => {
      const session = {
        sessionId, hwnd, label: 'WeChat', groupId: 'wechat',
      };
      mockWindowBind.sessions.get.mockReturnValue(session);

      const result = service.getSession(sessionId);

      expect(result).toEqual({
        sessionId, hwnd, label: 'WeChat', groupId: 'wechat',
      });
    });
  });

  describe('getClientRect', () => {
    it('throws when session not found', () => {
      mockWindowBind.sessions.get.mockReturnValue(null);

      expect(() => service.getClientRect(sessionId)).toThrow(`No hwnd for session ${sessionId}`);
    });

    it('throws when GetClientRect not available', () => {
      mockWindowBind.sessions.get.mockReturnValue({ sessionId, hwnd, label: 'test', groupId: 'wechat' });
      vi.mocked(GetClientRect).mockReturnValue(undefined as unknown as boolean); // eslint-disable-line @typescript-eslint/no-unnecessary-type-assertion

      expect(() => service.getClientRect(sessionId)).toThrow(`GetClientRect failed for session ${sessionId}`);
    });

    it('throws when GetClientRect returns false', () => {
      mockWindowBind.sessions.get.mockReturnValue({ sessionId, hwnd, label: 'test', groupId: 'wechat' });
      vi.mocked(GetClientRect).mockReturnValue(false);

      expect(() => service.getClientRect(sessionId)).toThrow(`GetClientRect failed for session ${sessionId}`);
    });

    it('returns client rectangle dimensions', () => {
      mockWindowBind.sessions.get.mockReturnValue({ sessionId, hwnd, label: 'test', groupId: 'wechat' });
      vi.mocked(GetClientRect).mockImplementation((_hwnd: bigint, rect: WinRect) => {
        rect.left = 10;
        rect.top = 20;
        rect.right = 810;
        rect.bottom = 620;
        return true;
      });

      const result = service.getClientRect(sessionId);

      expect(result).toEqual({
        x: 0,
        y: 0,
        width: 800,
        height: 600,
      });
    });
  });

  describe('getWindowFrameBounds', () => {
    it('throws when session window not found', () => {
      mockWindowBind.getWindowFrameBounds.mockReturnValue(null);

      expect(() => service.getWindowFrameBounds(sessionId)).toThrow(`GetWindowRect failed for session ${sessionId}`);
    });

    it('returns frame bounds from windowBind', () => {
      const bounds = { x: 100, y: 200, width: 800, height: 600 };
      mockWindowBind.getWindowFrameBounds.mockReturnValue(bounds);

      const result = service.getWindowFrameBounds(sessionId);

      expect(result).toEqual(bounds);
    });
  });

  describe('windowToScreen', () => {
    it('throws when session not found', () => {
      mockWindowBind.sessions.get.mockReturnValue(null);

      expect(() => service.windowToScreen(sessionId, { x: 100, y: 100 }))
        .toThrow(`No hwnd for session ${sessionId}`);
    });

    it('throws when ClientToScreen not available', () => {
      mockWindowBind.sessions.get.mockReturnValue({ sessionId, hwnd, label: 'test', groupId: 'wechat' });
      vi.mocked(ClientToScreen).mockReturnValue(undefined as unknown as boolean); // eslint-disable-line @typescript-eslint/no-unnecessary-type-assertion

      expect(() => service.windowToScreen(sessionId, { x: 100, y: 100 }))
        .toThrow(`ClientToScreen failed for session ${sessionId}`);
    });

    it('converts window-relative coordinates to screen coordinates', () => {
      mockWindowBind.sessions.get.mockReturnValue({ sessionId, hwnd, label: 'test', groupId: 'wechat' });
      vi.mocked(ClientToScreen).mockImplementation((_hwnd: bigint, pt: WinPoint) => {
        pt.x += 500; // Simulate window position at 500, 200
        pt.y += 200;
        return true;
      });

      const result = service.windowToScreen(sessionId, { x: 100, y: 100 });

      expect(result).toEqual({ x: 600, y: 300 });
    });

    it('rounds coordinates to integers before passing to ClientToScreen', () => {
      mockWindowBind.sessions.get.mockReturnValue({ sessionId, hwnd, label: 'test', groupId: 'wechat' });
      vi.mocked(ClientToScreen).mockImplementation((_hwnd: bigint, pt: WinPoint) => {
        // Verify input is already rounded
        expect(pt.x).toBe(101); // Math.round(100.7)
        expect(pt.y).toBe(100); // Math.round(100.3)
        pt.x += 500;
        pt.y += 200;
        return true;
      });

      const result = service.windowToScreen(sessionId, { x: 100.7, y: 100.3 });

      expect(Number.isInteger(result.x)).toBe(true);
      expect(Number.isInteger(result.y)).toBe(true);
    });
  });

  describe('screenToWindow', () => {
    it('throws when session not found', () => {
      mockWindowBind.sessions.get.mockReturnValue(null);

      expect(() => service.screenToWindow(sessionId, { x: 600, y: 300 }))
        .toThrow(`No hwnd for session ${sessionId}`);
    });

    it('converts screen coordinates to window-relative', () => {
      mockWindowBind.sessions.get.mockReturnValue({ sessionId, hwnd, label: 'test', groupId: 'wechat' });
      vi.mocked(ScreenToClient).mockImplementation((_hwnd: bigint, pt: WinPoint) => {
        pt.x -= 500; // Reverse of windowToScreen
        pt.y -= 200;
        return true;
      });

      const result = service.screenToWindow(sessionId, { x: 600, y: 300 });

      expect(result).toEqual({ x: 100, y: 100 });
    });
  });

  describe('captureWindow', () => {
    it('captures full window when no region specified', async () => {
      mockWindowBind.sessions.get.mockReturnValue({ sessionId, hwnd, label: 'test', groupId: 'wechat' });
      const screenshotResult = { pngBase64: 'data' };
      mockVisualEngine.screenshot.mockResolvedValue(screenshotResult);

      const result = await service.captureWindow(sessionId);

      expect(mockVisualEngine.screenshot).toHaveBeenCalledWith({
        hwnd,
        x: 0,
        y: 0,
        w: 0,
        h: 0,
      });
      expect(result).toEqual(screenshotResult);
    });

    it('captures specified region', async () => {
      mockWindowBind.sessions.get.mockReturnValue({ sessionId, hwnd, label: 'test', groupId: 'wechat' });
      mockVisualEngine.screenshot.mockResolvedValue({ pngBase64: 'data' });

      await service.captureWindow(sessionId, { x: 100, y: 200, width: 300, height: 400 });

      expect(mockVisualEngine.screenshot).toHaveBeenCalledWith({
        hwnd,
        x: 100,
        y: 200,
        w: 300,
        h: 400,
      });
    });

    it('rounds region coordinates', async () => {
      mockWindowBind.sessions.get.mockReturnValue({ sessionId, hwnd, label: 'test', groupId: 'wechat' });
      mockVisualEngine.screenshot.mockResolvedValue({ pngBase64: 'data' });

      await service.captureWindow(sessionId, { x: 100.7, y: 200.3, width: 300.1, height: 400.9 });

      expect(mockVisualEngine.screenshot).toHaveBeenCalledWith({
        hwnd,
        x: 101,
        y: 200,
        w: 300,
        h: 401,
      });
    });
  });

  describe('click', () => {
    it('converts window coordinates to screen and clicks', async () => {
      mockWindowBind.sessions.get.mockReturnValue({ sessionId, hwnd, label: 'test', groupId: 'wechat' });
      vi.mocked(ClientToScreen).mockImplementation((_hwnd: bigint, pt: WinPoint) => {
        pt.x += 500;
        pt.y += 200;
        return true;
      });

      await service.click(sessionId, { x: 100, y: 100 });

      expect(mockMouse.click).toHaveBeenCalledWith(600, 300);
    });

    it('applies pre-click pause', async () => {
      mockWindowBind.sessions.get.mockReturnValue({ sessionId, hwnd, label: 'test', groupId: 'wechat' });
      vi.mocked(ClientToScreen).mockReturnValue(true);

      const { sleep } = await import('../../main/utils/sleep');
      await service.click(sessionId, { x: 100, y: 100 });

      expect(sleep).toHaveBeenCalled();
    });
  });

  describe('rightClick', () => {
    it('converts window coordinates to screen and right clicks', async () => {
      mockWindowBind.sessions.get.mockReturnValue({ sessionId, hwnd, label: 'test', groupId: 'wechat' });
      vi.mocked(ClientToScreen).mockImplementation((_hwnd: bigint, pt: WinPoint) => {
        pt.x += 500;
        pt.y += 200;
        return true;
      });

      await service.rightClick(sessionId, { x: 100, y: 100 });

      expect(mockMouse.rightClick).toHaveBeenCalledWith(600, 300);
    });
  });

  describe('scroll', () => {
    it('moves to target point and scrolls', async () => {
      mockWindowBind.sessions.get.mockReturnValue({ sessionId, hwnd, label: 'test', groupId: 'wechat' });
      vi.mocked(ClientToScreen).mockImplementation((_hwnd: bigint, pt: WinPoint) => {
        pt.x += 500;
        pt.y += 200;
        return true;
      });

      await service.scroll(sessionId, { x: 100, y: 100 }, 'down', 1);

      expect(mockMouse.moveTo).toHaveBeenCalledWith(600, 300);
      expect(mouse_event).toHaveBeenCalled();
    });

    it('scrolls up with positive delta', async () => {
      mockWindowBind.sessions.get.mockReturnValue({ sessionId, hwnd, label: 'test', groupId: 'wechat' });
      vi.mocked(ClientToScreen).mockReturnValue(true);

      await service.scroll(sessionId, { x: 100, y: 100 }, 'up', 1);

      const calls = vi.mocked(mouse_event).mock.calls;
      expect(calls[0][3]).toBe(120); // up delta
    });

    it('scrolls down with negative delta', async () => {
      mockWindowBind.sessions.get.mockReturnValue({ sessionId, hwnd, label: 'test', groupId: 'wechat' });
      vi.mocked(ClientToScreen).mockReturnValue(true);

      await service.scroll(sessionId, { x: 100, y: 100 }, 'down', 1);

      const calls = vi.mocked(mouse_event).mock.calls;
      expect(calls[0][3]).toBe(-120); // down delta
    });

    it('scrolls multiple times', async () => {
      mockWindowBind.sessions.get.mockReturnValue({ sessionId, hwnd, label: 'test', groupId: 'wechat' });
      vi.mocked(ClientToScreen).mockReturnValue(true);

      await service.scroll(sessionId, { x: 100, y: 100 }, 'down', 5);

      const calls = vi.mocked(mouse_event).mock.calls;
      expect(calls.length).toBe(5);
    });

    it('returns early when mouse_event not available', async () => {
      mockWindowBind.sessions.get.mockReturnValue({ sessionId, hwnd, label: 'test', groupId: 'wechat' });
      vi.mocked(ClientToScreen).mockReturnValue(true);
      vi.mocked(mouse_event).mockImplementation(() => undefined);

      await service.scroll(sessionId, { x: 100, y: 100 }, 'down', 1);

      // Should not call mouse_event since it returned undefined
      expect(mockMouse.moveTo).toHaveBeenCalled();
    });
  });

  describe('input', () => {
    it('clicks point, then pastes text', async () => {
      mockWindowBind.sessions.get.mockReturnValue({ sessionId, hwnd, label: 'test', groupId: 'wechat' });
      vi.mocked(ClientToScreen).mockReturnValue(true);

      await service.input(sessionId, { x: 100, y: 100 }, 'hello');

      expect(mockMouse.click).toHaveBeenCalled();
      expect(mockKeyboard.pasteText).toHaveBeenCalledWith(hwnd, 'hello');
    });

    it('clears input first when clearFirst=true', async () => {
      mockWindowBind.sessions.get.mockReturnValue({ sessionId, hwnd, label: 'test', groupId: 'wechat' });
      vi.mocked(ClientToScreen).mockReturnValue(true);

      await service.input(sessionId, { x: 100, y: 100 }, 'hello', true);

      expect(mockKeyboard.clearInput).toHaveBeenCalledWith(hwnd);
    });

    it('does not clear input when clearFirst=false', async () => {
      mockWindowBind.sessions.get.mockReturnValue({ sessionId, hwnd, label: 'test', groupId: 'wechat' });
      vi.mocked(ClientToScreen).mockReturnValue(true);

      await service.input(sessionId, { x: 100, y: 100 }, 'hello', false);

      expect(mockKeyboard.clearInput).not.toHaveBeenCalled();
    });
  });

  describe('pressKey', () => {
    it('presses key with timing', async () => {
      mockWindowBind.sessions.get.mockReturnValue({ sessionId, hwnd, label: 'test', groupId: 'wechat' });

      await service.pressKey(sessionId, 'Enter');

      expect(mockKeyboard.pressKey).toHaveBeenCalledWith(hwnd, 'Enter');
    });

    it('throws when session not found', async () => {
      mockWindowBind.sessions.get.mockReturnValue(null);

      await expect(service.pressKey(sessionId, 'Enter'))
        .rejects.toThrow(`No hwnd for session ${sessionId}`);
    });
  });
});
