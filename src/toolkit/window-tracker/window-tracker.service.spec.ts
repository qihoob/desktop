import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const { mockGetWindowRect } = vi.hoisted(() => ({
  mockGetWindowRect: vi.fn(),
}));

vi.mock('../window-finder/win32-bindings', () => ({ GetWindowRect: mockGetWindowRect }));

import { WindowTrackerService } from './window-tracker.service';

describe('WindowTrackerService', () => {
  let svc: WindowTrackerService;
  const hwnd = 0n;

  function setRect(left: number, top: number, right: number, bottom: number): void {
    mockGetWindowRect.mockImplementation((_h: bigint, rect: { left: number; top: number; right: number; bottom: number }) => {
      rect.left = left; rect.top = top; rect.right = right; rect.bottom = bottom;
      return true;
    });
  }

  beforeEach(() => {
    vi.useFakeTimers();
    svc = new WindowTrackerService();
    setRect(100, 50, 900, 650);
  });

  afterEach(() => {
    svc.stopAll();
    vi.useRealTimers();
  });

  it('getBounds returns null when GetWindowRect returns false', () => {
    mockGetWindowRect.mockReturnValue(false);
    expect(svc.getBounds(hwnd)).toBeNull();
  });

  it('getBounds converts RECT to WindowBounds', () => {
    const bounds = svc.getBounds(hwnd);
    expect(bounds).toEqual({ x: 100, y: 50, width: 800, height: 600 });
  });

  it('startTracking calls onChange when bounds change', () => {
    const onChange = vi.fn();
    svc.startTracking('k1', hwnd, onChange);
    vi.advanceTimersByTime(80);
    expect(onChange).toHaveBeenCalledWith({ x: 100, y: 50, width: 800, height: 600 });
  });

  it('startTracking does not call onChange when bounds are same', () => {
    const onChange = vi.fn();
    svc.startTracking('k1', hwnd, onChange);
    vi.advanceTimersByTime(80);
    vi.advanceTimersByTime(80);
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it('startTracking calls onChange again after bounds change', () => {
    const onChange = vi.fn();
    svc.startTracking('k1', hwnd, onChange);
    vi.advanceTimersByTime(80);
    setRect(200, 100, 1000, 700);
    vi.advanceTimersByTime(80);
    expect(onChange).toHaveBeenCalledTimes(2);
  });

  it('stopTracking cancels interval', () => {
    const onChange = vi.fn();
    svc.startTracking('k1', hwnd, onChange);
    svc.stopTracking('k1');
    vi.advanceTimersByTime(1000);
    expect(onChange).not.toHaveBeenCalled();
  });

  it('stopTracking is safe for unknown key', () => {
    expect(() => { svc.stopTracking('unknown'); }).not.toThrow();
  });

  it('startTracking replaces existing tracker for same key', () => {
    const cb1 = vi.fn();
    const cb2 = vi.fn();
    svc.startTracking('k1', hwnd, cb1);
    svc.startTracking('k1', hwnd, cb2);
    vi.advanceTimersByTime(80);
    expect(cb1).not.toHaveBeenCalled();
    expect(cb2).toHaveBeenCalled();
  });

  it('stopAll stops all trackers', () => {
    const cb1 = vi.fn();
    const cb2 = vi.fn();
    svc.startTracking('k1', hwnd, cb1);
    svc.startTracking('k2', hwnd, cb2);
    svc.stopAll();
    vi.advanceTimersByTime(1000);
    expect(cb1).not.toHaveBeenCalled();
    expect(cb2).not.toHaveBeenCalled();
  });

  it('returned unsubscribe function stops tracking', () => {
    const onChange = vi.fn();
    const stop = svc.startTracking('k1', hwnd, onChange);
    stop();
    vi.advanceTimersByTime(1000);
    expect(onChange).not.toHaveBeenCalled();
  });

  it('does not call onChange when bounds unavailable', () => {
    const onChange = vi.fn();
    mockGetWindowRect.mockReturnValue(false);
    svc.startTracking('k1', hwnd, onChange);
    vi.advanceTimersByTime(80);
    expect(onChange).not.toHaveBeenCalled();
  });
});
