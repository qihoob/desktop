import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

type Rect = { left: number; top: number; right: number; bottom: number };
type Point = { x: number; y: number };
type Placement = { length?: number; flags: number; showCmd: number; ptMinPosition: Point; ptMaxPosition: Point; rcNormalPosition: Rect };

const windowPosStore = new Map<bigint, { left: number; top: number; right: number; bottom: number }>();
const { mockGetWindowRect, mockGetClientRect, mockClientToScreen, mockDwmGetWindowAttribute, mockSetWindowPos, mockShowWindow, mockIsWindow, mockIsIconic, mockGetWindowPlacement, mockSetWindowPlacement } = vi.hoisted(() => ({
  mockGetWindowRect: vi.fn((hwnd: bigint, rect: Rect) => {
    const stored = windowPosStore.get(hwnd);
    if (stored) {
      rect.left = stored.left; rect.top = stored.top;
      rect.right = stored.right; rect.bottom = stored.bottom;
    } else {
      rect.left = 200; rect.top = 150; rect.right = 1400; rect.bottom = 900;
    }
    return true;
  }),
  mockGetClientRect: vi.fn((_hwnd: bigint, rect: Rect) => {
    rect.left = 0; rect.top = 0; rect.right = 1900; rect.bottom = 1040;
    return true;
  }),
  mockClientToScreen: vi.fn((_hwnd: bigint, point: Point) => {
    point.x = 110; point.y = 60;
    return true;
  }),
  mockDwmGetWindowAttribute: vi.fn(() => -1),
  mockSetWindowPos: vi.fn((hwnd: bigint, _after: bigint | null, x: number, y: number, cx: number, cy: number) => {
    if (x !== 0 || y !== 0 || cx !== 0 || cy !== 0) {
      windowPosStore.set(hwnd, { left: x, top: y, right: x + cx, bottom: y + cy });
    }
  }),
  mockShowWindow: vi.fn(),
  mockIsWindow: vi.fn(() => true),
  mockIsIconic: vi.fn(() => false),
  mockGetWindowPlacement: vi.fn((_hwnd: bigint, placement: Placement) => {
    placement.length = 44;
    placement.flags = 0;
    placement.showCmd = 1;
    placement.ptMinPosition = { x: -1, y: -1 };
    placement.ptMaxPosition = { x: -1, y: -1 };
    placement.rcNormalPosition = { left: 200, top: 150, right: 1400, bottom: 900 };
    return true;
  }),
  mockSetWindowPlacement: vi.fn(),
}));

vi.mock('../../toolkit/window-finder/win32-bindings', () => ({
  GWL_STYLE: -16, WS_THICKFRAME: 0x40000, WS_MAXIMIZEBOX: 0x10000, WS_CAPTION: 0xC00000,
  SWP_NOSIZE: 0x0001, SWP_NOMOVE: 0x0002, SWP_NOZORDER: 0x0004,
  SWP_NOACTIVATE: 0x0010, SWP_FRAMECHANGED: 0x0020,
  SWP_SHOWWINDOW: 0x0040, SWP_HIDEWINDOW: 0x0080,
  SW_HIDE: 0, SW_SHOW: 5, SW_SHOWNOACTIVATE: 4, SW_RESTORE: 9,
  PROCESS_QUERY_LIMITED_INFORMATION: 0x1000,
  GetWindowLongW: vi.fn(() => 0xcf0000),
  SetWindowLongW: vi.fn(),
  SetWindowPos: mockSetWindowPos,
  ShowWindow: mockShowWindow,
  IsWindow: mockIsWindow,
  IsWindowVisible: vi.fn(() => true),
  IsIconic: mockIsIconic,
  GetWindowRect: mockGetWindowRect,
  GetClientRect: mockGetClientRect,
  ClientToScreen: mockClientToScreen,
  DwmGetWindowAttribute: mockDwmGetWindowAttribute,
  DWMWA_EXTENDED_FRAME_BOUNDS: 9,
  WINDOWPLACEMENT: {},
  GetWindowPlacement: mockGetWindowPlacement,
  SetWindowPlacement: mockSetWindowPlacement,
  GetWindowThreadProcessId: vi.fn(),
  OpenProcess: vi.fn(() => null),
  CloseHandle: vi.fn(),
  QueryFullProcessImageNameW: vi.fn(),
}));

vi.mock('./platform-detector', () => ({
  detectGroupFromHwnd: vi.fn(() => 'unknown'),
  groupIcon: vi.fn(() => '🖥️'),
}));

import { WindowBindService } from './window-bind.service';
import type { BrowserWindow } from 'electron';
import type { WindowFinderService } from '../../toolkit/window-finder/window-finder.service';
import type { WindowSyncService } from '../../toolkit/window-sync/window-sync.service';

function makeFinder(result: ReturnType<WindowFinderService['findWechat']> = null) {
  return {
    findAll: vi.fn(() => []),
    findByTitle: vi.fn(() => null),
    findWechat: vi.fn(() => result),
  } as unknown as WindowFinderService;
}

function makeSync(): WindowSyncService {
  return { lock: vi.fn(), unlock: vi.fn(), waitForStop: vi.fn(() => Promise.resolve()), syncPosition: vi.fn() } as unknown as WindowSyncService;
}

function getLockCallbacks(sync: WindowSyncService) {
  const calls = (sync.lock as ReturnType<typeof vi.fn>).mock.calls;
  const last = calls[calls.length - 1];
  return {
    onGone: last[14] as (() => void) | undefined,
    onStartFailed: last[15] as (() => void) | undefined,
  };
}

const FAKE_HWND_BUF = Buffer.alloc(8);
FAKE_HWND_BUF.writeBigUInt64LE(0x1234n, 0);

function makeShellWin(x = 100, y = 50, w = 1920, h = 1080) {
  return {
    getPosition: vi.fn(() => [x, y]),
    getSize: vi.fn(() => [w, h]),
    getBounds: vi.fn(() => ({ x, y, width: w, height: h })),
    getNativeWindowHandle: vi.fn(() => FAKE_HWND_BUF),
    on: vi.fn(),
    once: vi.fn(),
    off: vi.fn(),
    isDestroyed: vi.fn(() => false),
  } as unknown as BrowserWindow;
}

describe('WindowBindService', () => {
  let finder: WindowFinderService;
  let sync: WindowSyncService;
  let svc: WindowBindService;
  const hwnd = 0xaabbn;
  const hwnd2 = 0xccddn;

  beforeEach(() => {
    windowPosStore.clear();
    mockGetWindowRect.mockImplementation((_hwnd: bigint, rect: Rect) => {
      const stored = windowPosStore.get(_hwnd);
      if (stored) {
        rect.left = stored.left; rect.top = stored.top;
        rect.right = stored.right; rect.bottom = stored.bottom;
      } else {
        rect.left = 200; rect.top = 150; rect.right = 1400; rect.bottom = 900;
      }
      return true;
    });
    mockGetClientRect.mockImplementation((_hwnd: bigint, rect: Rect) => {
      rect.left = 0; rect.top = 0; rect.right = 1900; rect.bottom = 1040;
      return true;
    });
    mockClientToScreen.mockImplementation((_hwnd: bigint, point: Point) => {
      point.x = 110; point.y = 60;
      return true;
    });
    mockDwmGetWindowAttribute.mockImplementation(() => -1);
    mockIsWindow.mockReturnValue(true);
    mockIsIconic.mockReturnValue(false);
    mockGetWindowPlacement.mockImplementation((_hwnd: bigint, placement: Placement) => {
      placement.length = 44;
      placement.flags = 0;
      placement.showCmd = 1;
      placement.ptMinPosition = { x: -1, y: -1 };
      placement.ptMaxPosition = { x: -1, y: -1 };
      placement.rcNormalPosition = { left: 200, top: 150, right: 1400, bottom: 900 };
      return true;
    });
    finder = makeFinder();
    sync = makeSync();
    svc = new WindowBindService(finder, sync);
    vi.useFakeTimers();
  });

  afterEach(() => {
    svc.onModuleDestroy();
    vi.useRealTimers();
  });

  it('lockWindow adds session as active', () => {
    svc.setControlWindow(makeShellWin());
    const id = svc.lockWindow(hwnd, 'Test', 'g1');
    const s = svc.sessions.get(id);
    expect(s?.state).toBe('active');
    expect(s?.groupId).toBe('g1');
    expect(s?.label).toBe('Test');
  });

  it('lockWindow parks previously active session', () => {
    svc.setControlWindow(makeShellWin());
    const id1 = svc.lockWindow(hwnd, 'S1', 'g1');
    svc.lockWindow(hwnd2, 'S2', 'g2');
    expect(svc.sessions.get(id1)?.state).toBe('parked');
  });

  it('setActiveSession shows new session and parks old', () => {
    svc.setControlWindow(makeShellWin());
    const id1 = svc.lockWindow(hwnd, 'S1', 'g1');
    const id2 = svc.lockWindow(hwnd2, 'S2', 'g2');
    // id2 is now active, id1 is parked
    svc.setActiveSession(id1);
    expect(svc.sessions.get(id1)?.state).toBe('active');
    expect(svc.sessions.get(id2)?.state).toBe('parked');
  });

  it('hides browser sessions same as other sessions when parking', () => {
    svc.setControlWindow(makeShellWin());
    const id1 = svc.lockWindow(hwnd, '微信', 'wechat');
    const id2 = svc.lockWindow(hwnd2, 'Chrome', 'browser');
    mockSetWindowPos.mockClear();
    mockShowWindow.mockClear();

    svc.setActiveSession(id1);

    expect(svc.sessions.get(id1)?.state).toBe('active');
    expect(svc.sessions.get(id2)?.state).toBe('parked');
    expect(mockShowWindow).toHaveBeenCalledWith(hwnd2, 0);
  });

  it('hides non-browser sessions when parking them', () => {
    svc.setControlWindow(makeShellWin());
    const id1 = svc.lockWindow(hwnd, 'S1', 'wechat');
    const id2 = svc.lockWindow(hwnd2, 'S2', 'xhs');
    mockShowWindow.mockClear();

    svc.setActiveSession(id1);

    expect(svc.sessions.get(id2)?.state).toBe('parked');
    expect(mockShowWindow).toHaveBeenCalledWith(hwnd2, 0);
  });

  it('hides active browser for overlays same as non-browser', () => {
    svc.setControlWindow(makeShellWin());
    const id = svc.lockWindow(hwnd, 'Chrome', 'browser');
    mockSetWindowPos.mockClear();
    mockShowWindow.mockClear();

    svc.hideActiveForOverlay();

    expect(svc.sessions.get(id)?.state).toBe('active');
    expect(mockShowWindow).toHaveBeenCalledWith(hwnd, 0);
  });

  it('hides active non-browser sessions for overlays', () => {
    svc.setControlWindow(makeShellWin());
    const id = svc.lockWindow(hwnd, '微信', 'wechat');
    mockShowWindow.mockClear();

    svc.hideActiveForOverlay();

    expect(svc.sessions.get(id)?.state).toBe('active');
    expect(mockShowWindow).toHaveBeenCalledWith(hwnd, 0);
  });

  it('destroySession removes session', async () => {
    svc.setControlWindow(makeShellWin());
    const id = svc.lockWindow(hwnd, 'S1', 'g1');
    await svc.destroySession(id);
    expect(svc.sessions.get(id)).toBeUndefined();
  });

  it('findAndBindWechat returns null when wechat not found', () => {
    svc.setControlWindow(makeShellWin());
    expect(svc.findAndBindWechat()).toBeNull();
  });

  it('keeps drag lock disabled', () => {
    svc.startDragLock(FAKE_HWND_BUF, vi.fn());

    expect(svc['dragDetector']).toBeNull();
    expect(svc.sessions.getAll()).toHaveLength(0);
  });

  it('findAndBindWechat locks wechat when found', () => {
    (finder.findWechat as ReturnType<typeof vi.fn>).mockReturnValue({
      hwnd, title: '微信', className: 'WeChatMainWndForPC', pid: 1234, visible: true,
    });
    svc.setControlWindow(makeShellWin());
    const id = svc.findAndBindWechat();
    expect(id).not.toBeNull();
    expect(svc.sessions.get(id as string)?.groupId).toBe('wechat');
  });

  it('health check marks session lost when IsWindow returns false', () => {
    mockIsWindow.mockReturnValue(false);
    svc.setControlWindow(makeShellWin());
    const id = svc.lockWindow(hwnd, 'S1', 'g1');
    vi.advanceTimersByTime(1100);
    expect(svc.sessions.get(id)?.state).toBe('lost');
    mockIsWindow.mockReturnValue(true);
  });

  it('destroySession restores original placement without lockedBounds override', async () => {
    svc.setControlWindow(makeShellWin());
    const id = svc.lockWindow(hwnd, 'S1', 'g1');

    await svc.destroySession(id);

    // eslint-disable-next-line @typescript-eslint/unbound-method
    expect(sync.waitForStop).toHaveBeenCalled();
    expect(mockSetWindowPlacement).toHaveBeenCalledWith(hwnd, expect.objectContaining({
      showCmd: 1,
      rcNormalPosition: { left: 200, top: 150, right: 1400, bottom: 900 },
    }));
  });

  it('lockWindow stores originalBounds from GetWindowRect', () => {
    svc.setControlWindow(makeShellWin());
    const id = svc.lockWindow(hwnd, 'S1', 'g1');
    const s = svc.sessions.get(id);
    expect(s?.originalBounds).toEqual({ x: 200, y: 150, width: 1200, height: 750 });
    expect(s?.lockedBounds).toEqual({ x: 490, y: 100, width: 1520, height: 972 });
  });

  it('does not keep zero-size originalBounds', () => {
    mockGetWindowRect.mockImplementation((targetHwnd: bigint, rect: Rect) => {
      if (targetHwnd === hwnd) {
        rect.left = 0; rect.top = 0; rect.right = 0; rect.bottom = 0;
        return true;
      }
      rect.left = 200; rect.top = 150; rect.right = 1400; rect.bottom = 900;
      return true;
    });
    svc.setControlWindow(makeShellWin());

    const id = svc.lockWindow(hwnd, 'S1', 'g1');

    expect(svc.sessions.get(id)?.originalBounds).toEqual({ x: 100, y: 100, width: 1000, height: 760 });
  });

  it('recovers zero-size target windows before locking', () => {
    mockGetWindowRect.mockImplementation((targetHwnd: bigint, rect: Rect) => {
      const stored = windowPosStore.get(targetHwnd);
      if (stored) {
        rect.left = stored.left; rect.top = stored.top;
        rect.right = stored.right; rect.bottom = stored.bottom;
        return true;
      }
      if (targetHwnd === hwnd) {
        rect.left = 380; rect.top = 40; rect.right = 380; rect.bottom = 40;
        return true;
      }
      rect.left = 200; rect.top = 150; rect.right = 1400; rect.bottom = 900;
      return true;
    });
    svc.setControlWindow(makeShellWin());

    const id = svc.lockWindow(hwnd, 'S1', 'g1');

    expect(mockSetWindowPos).toHaveBeenCalledWith(hwnd, null, 100, 100, 1000, 760, 0x0010 | 0x0004 | 0x0040);
    expect(svc.sessions.get(id)?.originalBounds).toEqual({ x: 100, y: 100, width: 1000, height: 760 });
    expect(svc.sessions.get(id)?.lockedBounds).toEqual({ x: 490, y: 100, width: 1520, height: 972 });
  });

  it('falls back to shell bounds when client bounds are suspiciously small', () => {
    mockGetClientRect.mockImplementation((_hwnd: bigint, rect: Rect) => {
      rect.left = 0; rect.top = 0; rect.right = 500; rect.bottom = 200;
      return true;
    });
    svc.setControlWindow(makeShellWin(100, 50, 1920, 1080));

    svc.lockWindow(hwnd, 'S1', 'g1');

    // eslint-disable-next-line @typescript-eslint/unbound-method
    expect(sync.lock).toHaveBeenCalledWith(
      hwnd,
      0x1234n,
      100,
      50,
      1920,
      1080,
      380,
      40,
      28,
      0,
      0,
      0,
      0,
      true,
      expect.any(Function),
      expect.any(Function),
    );
  });

  it('does not start sync when shell bounds are invalid', () => {
    mockGetClientRect.mockImplementation((_hwnd: bigint, rect: Rect) => {
      rect.left = 0; rect.top = 0; rect.right = 0; rect.bottom = 0;
      return true;
    });
    svc.setControlWindow(makeShellWin(0, 0, 0, 0));

    svc.lockWindow(hwnd, 'S1', 'g1');

    // eslint-disable-next-line @typescript-eslint/unbound-method
    expect(sync.lock).not.toHaveBeenCalled();
  });

  it('rolls back session when sync worker start fails', () => {
    svc.setControlWindow(makeShellWin());
    const id = svc.lockWindow(hwnd, 'S1', 'g1');
    mockShowWindow.mockClear();

    const { onStartFailed } = getLockCallbacks(sync);
    onStartFailed?.();

    // eslint-disable-next-line @typescript-eslint/unbound-method
    expect(sync.unlock).toHaveBeenCalledWith(hwnd);
    expect(svc.sessions.get(id)).toBeUndefined();
    expect(mockSetWindowPlacement).toHaveBeenCalledWith(hwnd, expect.objectContaining({
      showCmd: 1,
      rcNormalPosition: { left: 200, top: 150, right: 1400, bottom: 900 },
    }));
    expect(mockShowWindow).not.toHaveBeenCalled();
  });

  it('restores locked windows on module destroy', () => {
    svc.setControlWindow(makeShellWin());
    svc.lockWindow(hwnd, 'S1', 'g1');

    svc.onModuleDestroy();

    // eslint-disable-next-line @typescript-eslint/unbound-method
    expect(sync.unlock).toHaveBeenCalledWith(hwnd);
    expect(mockSetWindowPlacement).toHaveBeenCalledWith(hwnd, expect.objectContaining({
      showCmd: 1,
      rcNormalPosition: { left: 200, top: 150, right: 1400, bottom: 900 },
    }));
  });

  it('passes shell bounds and offsets to window sync lock', () => {
    svc.setControlWindow(makeShellWin(100, 50, 1920, 1080));

    svc.lockWindow(hwnd, 'S1', 'g1');

    // eslint-disable-next-line @typescript-eslint/unbound-method
    expect(sync.lock).toHaveBeenCalledWith(
      hwnd,
      0x1234n,
      110,
      60,
      1900,
      1040,
      380,
      40,
      28,
      0,
      0,
      0,
      0,
      true,
      expect.any(Function),
      expect.any(Function),
    );
  });

  it('restores placement when available', async () => {
    svc.setControlWindow(makeShellWin());
    const id = svc.lockWindow(hwnd, 'S1', 'g1');

    await svc.destroySession(id);

    // eslint-disable-next-line @typescript-eslint/unbound-method
    expect(sync.waitForStop).toHaveBeenCalled();
    expect(mockSetWindowPlacement).toHaveBeenCalledWith(hwnd, expect.objectContaining({
      showCmd: 1,
      rcNormalPosition: { left: 200, top: 150, right: 1400, bottom: 900 },
    }));
  });

  it('uses original bounds when placement is invalid during restore', async () => {
    mockGetWindowPlacement.mockImplementation((_hwnd: bigint, placement: Placement) => {
      placement.length = 44;
      placement.flags = 0;
      placement.showCmd = 0;
      placement.ptMinPosition = { x: -1, y: -1 };
      placement.ptMaxPosition = { x: -1, y: -1 };
      placement.rcNormalPosition = { left: 0, top: 0, right: 0, bottom: 0 };
      return true;
    });
    svc.setControlWindow(makeShellWin());
    const id = svc.lockWindow(hwnd, 'S1', 'g1');
    mockSetWindowPlacement.mockClear();
    mockSetWindowPos.mockClear();

    await svc.destroySession(id);

    expect(mockSetWindowPlacement).not.toHaveBeenCalled();
    expect(mockSetWindowPos).toHaveBeenCalledWith(hwnd, null, 200, 150, 1200, 750, 0x0010 | 0x0004);
  });

  it('binds owner for browser sessions same as other groups', () => {
    svc.setControlWindow(makeShellWin());

    svc.lockWindow(hwnd, 'Chrome', 'browser');

    // eslint-disable-next-line @typescript-eslint/unbound-method
    expect(sync.lock).toHaveBeenCalledWith(
      hwnd,
      0x1234n,
      110,
      60,
      1900,
      1040,
      380,
      40,
      28,
      0,
      0,
      0,
      0,
      true,
      expect.any(Function),
      expect.any(Function),
    );
  });

  it('captures frame insets before size lock strips them', () => {
    mockGetWindowRect.mockImplementation((targetHwnd: bigint, rect: Rect) => {
      if (targetHwnd === hwnd) {
        rect.left = 200; rect.top = 150; rect.right = 1400; rect.bottom = 900;
        return true;
      }
      rect.left = 200; rect.top = 150; rect.right = 1400; rect.bottom = 900;
      return true;
    });
    mockClientToScreen.mockImplementation((targetHwnd: bigint, point: Point) => {
      if (targetHwnd === hwnd) {
        point.x = 212; point.y = 180;
        return true;
      }
      point.x = 110; point.y = 60;
      return true;
    });
    mockGetClientRect.mockImplementation((targetHwnd: bigint, rect: Rect) => {
      if (targetHwnd === hwnd) {
        rect.left = 0; rect.top = 0; rect.right = 1176; rect.bottom = 690;
        return true;
      }
      rect.left = 0; rect.top = 0; rect.right = 1900; rect.bottom = 1040;
      return true;
    });
    svc.setControlWindow(makeShellWin());

    const id = svc.lockWindow(hwnd, 'S1', 'g1');

    expect(svc.sessions.get(id)?.originalFrameInsets).toEqual({ left: 12, top: 30, right: 12, bottom: 30 });
    // eslint-disable-next-line @typescript-eslint/unbound-method
    expect(sync.lock).toHaveBeenCalledWith(
      hwnd,
      0x1234n,
      110,
      60,
      1900,
      1040,
      380,
      40,
      28,
      12,
      30,
      12,
      30,
      true,
      expect.any(Function),
      expect.any(Function),
    );
  });

  it('uses DWM visual insets for lock geometry when available', () => {
    mockGetWindowRect.mockImplementation((targetHwnd: bigint, rect: Rect) => {
      if (targetHwnd === hwnd) {
        rect.left = 200; rect.top = 150; rect.right = 1400; rect.bottom = 900;
        return true;
      }
      rect.left = 100; rect.top = 50; rect.right = 2020; rect.bottom = 1130;
      return true;
    });
    mockClientToScreen.mockImplementation((targetHwnd: bigint, point: Point) => {
      if (targetHwnd === hwnd) {
        point.x = 212; point.y = 180;
        return true;
      }
      point.x = 110; point.y = 60;
      return true;
    });
    mockGetClientRect.mockImplementation((targetHwnd: bigint, rect: Rect) => {
      if (targetHwnd === hwnd) {
        rect.left = 0; rect.top = 0; rect.right = 1176; rect.bottom = 690;
        return true;
      }
      rect.left = 0; rect.top = 0; rect.right = 1900; rect.bottom = 1040;
      return true;
    });
    mockDwmGetWindowAttribute.mockImplementation((targetHwnd: bigint, _attr: number, rect: Rect) => {
      if (targetHwnd === hwnd) {
        rect.left = 208; rect.top = 158; rect.right = 1392; rect.bottom = 892;
        return 0;
      }
      return -1;
    });
    svc.setControlWindow(makeShellWin());

    const id = svc.lockWindow(hwnd, 'S1', 'g1');

    expect(svc.sessions.get(id)?.originalFrameInsets).toEqual({ left: 12, top: 30, right: 12, bottom: 30 });
    // eslint-disable-next-line @typescript-eslint/unbound-method
    expect(sync.lock).toHaveBeenCalledWith(
      hwnd,
      0x1234n,
      110,
      60,
      1900,
      1040,
      380,
      40,
      28,
      8,
      8,
      8,
      8,
      true,
      expect.any(Function),
      expect.any(Function),
    );
  });

  it('falls back to client frame insets when DWM visual bounds are invalid', () => {
    mockGetWindowRect.mockImplementation((targetHwnd: bigint, rect: Rect) => {
      if (targetHwnd === hwnd) {
        rect.left = 200; rect.top = 150; rect.right = 1400; rect.bottom = 900;
        return true;
      }
      rect.left = 100; rect.top = 50; rect.right = 2020; rect.bottom = 1130;
      return true;
    });
    mockClientToScreen.mockImplementation((targetHwnd: bigint, point: Point) => {
      if (targetHwnd === hwnd) {
        point.x = 212; point.y = 180;
        return true;
      }
      point.x = 110; point.y = 60;
      return true;
    });
    mockGetClientRect.mockImplementation((targetHwnd: bigint, rect: Rect) => {
      if (targetHwnd === hwnd) {
        rect.left = 0; rect.top = 0; rect.right = 1176; rect.bottom = 690;
        return true;
      }
      rect.left = 0; rect.top = 0; rect.right = 1900; rect.bottom = 1040;
      return true;
    });
    mockDwmGetWindowAttribute.mockImplementation((targetHwnd: bigint, _attr: number, rect: Rect) => {
      if (targetHwnd === hwnd) {
        rect.left = 0; rect.top = 0; rect.right = 0; rect.bottom = 0;
        return 0;
      }
      return -1;
    });
    svc.setControlWindow(makeShellWin());

    svc.lockWindow(hwnd, 'S1', 'g1');

    // eslint-disable-next-line @typescript-eslint/unbound-method
    expect(sync.lock).toHaveBeenCalledWith(
      hwnd,
      0x1234n,
      110,
      60,
      1900,
      1040,
      380,
      40,
      28,
      12,
      30,
      12,
      30,
      true,
      expect.any(Function),
      expect.any(Function),
    );
  });

  it('does not force shownoactivate after restoring placement', async () => {
    svc.setControlWindow(makeShellWin());
    const id = svc.lockWindow(hwnd, 'S1', 'g1');
    mockShowWindow.mockClear();
    mockSetWindowPlacement.mockClear();

    await svc.destroySession(id);

    expect(mockSetWindowPlacement).toHaveBeenCalledTimes(1);
    expect(mockShowWindow).not.toHaveBeenCalled();
  });

  it('onModuleDestroy clears health timer', () => {
    svc.setControlWindow(makeShellWin());
    svc.lockWindow(hwnd, 'S1', 'g1');
    expect(() => { svc.onModuleDestroy(); }).not.toThrow();
  });
});
