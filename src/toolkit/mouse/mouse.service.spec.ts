import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { Display } from 'electron';
import { screen } from 'electron';
import { MouseService } from './mouse.service';
import * as windmouseModule from './windmouse';
import {
  SetCursorPos, GetCursorPos, mouse_event,
  MOUSEEVENTF_MOVE, MOUSEEVENTF_ABSOLUTE,
  MOUSEEVENTF_LEFTDOWN, MOUSEEVENTF_LEFTUP,
  MOUSEEVENTF_RIGHTDOWN, MOUSEEVENTF_RIGHTUP,
} from '../window-finder/win32-bindings';

vi.mock('electron', () => ({
  screen: {
    getPrimaryDisplay: vi.fn(),
  },
}));

vi.mock('./windmouse', () => ({
  windMousePath: vi.fn(),
}));

vi.mock('../window-finder/win32-bindings', () => ({
  SetCursorPos: vi.fn(),
  GetCursorPos: vi.fn(),
  mouse_event: vi.fn(),
  MOUSEEVENTF_MOVE: 0x0001,
  MOUSEEVENTF_ABSOLUTE: 0x8000,
  MOUSEEVENTF_LEFTDOWN: 0x0002,
  MOUSEEVENTF_LEFTUP: 0x0004,
  MOUSEEVENTF_RIGHTDOWN: 0x0008,
  MOUSEEVENTF_RIGHTUP: 0x0010,
}));

describe('MouseService', () => {
  let service: MouseService;

  beforeEach(() => {
    service = new MouseService();
    vi.clearAllMocks();
    vi.mocked(screen.getPrimaryDisplay).mockReturnValue({ // eslint-disable-line @typescript-eslint/unbound-method
      bounds: { x: 0, y: 0, width: 1920, height: 1080 },
    } as Display);
  });

  describe('moveTo', () => {
    it('generates windmouse path from current cursor position', async () => {
      const startPt = { x: 50, y: 50 };
      vi.mocked(GetCursorPos).mockReturnValue(true);
      vi.mocked(GetCursorPos).mockImplementation((pt: { x: number; y: number }) => {
        pt.x = startPt.x;
        pt.y = startPt.y;
        return true;
      });
      const pathPoints = [{ x: 50, y: 50 }, { x: 75, y: 75 }, { x: 100, y: 100 }];
      vi.mocked(windmouseModule.windMousePath).mockReturnValue(pathPoints);

      await service.moveTo(100, 100);

      expect(windmouseModule.windMousePath).toHaveBeenCalledWith(50, 50, 100, 100);
    });

    it('uses default coordinates when GetCursorPos fails', async () => {
      vi.mocked(GetCursorPos).mockReturnValue(false);
      const pathPoints = [{ x: 0, y: 0 }, { x: 50, y: 50 }, { x: 100, y: 100 }];
      vi.mocked(windmouseModule.windMousePath).mockReturnValue(pathPoints);

      await service.moveTo(100, 100);

      expect(windmouseModule.windMousePath).toHaveBeenCalledWith(0, 0, 100, 100);
    });

    it('follows windmouse path with mouse_event calls', async () => {
      const pathPoints = [
        { x: 0, y: 0 },
        { x: 50, y: 50 },
        { x: 100, y: 100 },
      ];
      vi.mocked(windmouseModule.windMousePath).mockReturnValue(pathPoints);
      vi.mocked(GetCursorPos).mockReturnValue(false);

      await service.moveTo(100, 100);

      const calls = vi.mocked(mouse_event).mock.calls;
      expect(calls.length).toBe(3); // One for each path point
      calls.forEach((call) => {
        expect(call[0]).toBe(MOUSEEVENTF_MOVE | MOUSEEVENTF_ABSOLUTE);
      });
    });

    it('converts coordinates to absolute screen space', async () => {
      const pathPoints = [{ x: 960, y: 540 }]; // Center of 1920x1080
      vi.mocked(windmouseModule.windMousePath).mockReturnValue(pathPoints);
      vi.mocked(GetCursorPos).mockReturnValue(false);

      await service.moveTo(960, 540);

      const calls = vi.mocked(mouse_event).mock.calls;
      const [, x, y] = calls[0] as [number, number, number, number, bigint];
      // Coordinates should be normalized to 0-65535 range
      expect(x).toBe(Math.round((960 / 1920) * 65535));
      expect(y).toBe(Math.round((540 / 1080) * 65535));
    });

    it('sets final cursor position', async () => {
      const pathPoints = [{ x: 50, y: 50 }, { x: 100, y: 100 }];
      vi.mocked(windmouseModule.windMousePath).mockReturnValue(pathPoints);
      vi.mocked(GetCursorPos).mockReturnValue(false);

      await service.moveTo(100, 100);

      expect(SetCursorPos).toHaveBeenCalledWith(100, 100);
    });

    it('adds random delay between path steps (2-10ms)', async () => {
      const pathPoints = Array(3).fill(null).map((_, i) => ({ x: i * 33, y: i * 33 }));
      vi.mocked(windmouseModule.windMousePath).mockReturnValue(pathPoints);
      vi.mocked(GetCursorPos).mockReturnValue(false);

      const startTime = Date.now();
      await service.moveTo(100, 100);
      const duration = Date.now() - startTime;

      // 3 points * (2-10ms) = 6-30ms minimum
      expect(duration).toBeGreaterThanOrEqual(5);
    });
  });

  describe('click', () => {
    it('jitters click coordinates (±1px)', async () => {
      vi.mocked(windmouseModule.windMousePath).mockReturnValue([]);
      vi.mocked(GetCursorPos).mockReturnValue(false);
      vi.spyOn(Math, 'random').mockReturnValue(0.5); // Deterministic for testing

      await service.click(100, 100);

      expect(windmouseModule.windMousePath).toHaveBeenCalledWith(
        expect.any(Number),
        expect.any(Number),
        expect.any(Number),
        expect.any(Number)
      );

      // Jitter range is ±1, mock=0.5 gives exact target
      const call = vi.mocked(windmouseModule.windMousePath).mock.calls[0];
      expect(Math.abs(call[2] - 100)).toBeLessThanOrEqual(2);
      expect(Math.abs(call[3] - 100)).toBeLessThanOrEqual(2);
    });

    it('moves to coordinates before clicking', async () => {
      vi.mocked(windmouseModule.windMousePath).mockReturnValue([]);
      vi.mocked(GetCursorPos).mockReturnValue(false);

      await service.click(100, 100);

      expect(windmouseModule.windMousePath).toHaveBeenCalled();
    });

    it('sends left mouse down and up events', async () => {
      vi.mocked(windmouseModule.windMousePath).mockReturnValue([]);
      vi.mocked(GetCursorPos).mockReturnValue(false);

      await service.click(100, 100);

      const calls = vi.mocked(mouse_event).mock.calls;
      const hasLeftDown = calls.some((c) => c[0] === (MOUSEEVENTF_LEFTDOWN | MOUSEEVENTF_ABSOLUTE));
      const hasLeftUp = calls.some((c) => c[0] === (MOUSEEVENTF_LEFTUP | MOUSEEVENTF_ABSOLUTE));

      expect(hasLeftDown).toBe(true);
      expect(hasLeftUp).toBe(true);
    });

    it('has delay before click and between down/up (60-180ms + 40-120ms)', async () => {
      vi.mocked(windmouseModule.windMousePath).mockReturnValue([]);
      vi.mocked(GetCursorPos).mockReturnValue(false);

      const startTime = Date.now();
      await service.click(100, 100);
      const duration = Date.now() - startTime;

      // Minimum: move delay + pre-click delay + click hold = ~2ms + 60ms + 40ms
      expect(duration).toBeGreaterThanOrEqual(80);
    });
  });

  describe('rightClick', () => {
    it('moves to coordinates before right clicking', async () => {
      vi.mocked(windmouseModule.windMousePath).mockReturnValue([]);
      vi.mocked(GetCursorPos).mockReturnValue(false);

      await service.rightClick(100, 100);

      expect(windmouseModule.windMousePath).toHaveBeenCalled();
    });

    it('sends right mouse down and up events', async () => {
      vi.mocked(windmouseModule.windMousePath).mockReturnValue([]);
      vi.mocked(GetCursorPos).mockReturnValue(false);

      await service.rightClick(100, 100);

      const calls = vi.mocked(mouse_event).mock.calls;
      const hasRightDown = calls.some((c) => c[0] === (MOUSEEVENTF_RIGHTDOWN | MOUSEEVENTF_ABSOLUTE));
      const hasRightUp = calls.some((c) => c[0] === (MOUSEEVENTF_RIGHTUP | MOUSEEVENTF_ABSOLUTE));

      expect(hasRightDown).toBe(true);
      expect(hasRightUp).toBe(true);
    });

    it('jitters coordinates like left click', async () => {
      vi.mocked(windmouseModule.windMousePath).mockReturnValue([]);
      vi.mocked(GetCursorPos).mockReturnValue(false);
      vi.spyOn(Math, 'random').mockReturnValue(0.5);

      await service.rightClick(100, 100);

      const call = vi.mocked(windmouseModule.windMousePath).mock.calls[0];
      expect(Math.abs(call[2] - 100)).toBeLessThanOrEqual(2);
      expect(Math.abs(call[3] - 100)).toBeLessThanOrEqual(2);
    });
  });
});
