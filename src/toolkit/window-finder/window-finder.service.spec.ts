import { describe, it, expect, vi, beforeEach } from 'vitest';

type RectLike = { left: number; top: number; right: number; bottom: number };

const mockEnumWindows = vi.hoisted(() => vi.fn());
const mockGetAncestor = vi.hoisted(() => vi.fn());
const mockGetWindowRect = vi.hoisted(() => vi.fn((_hwnd: bigint, rect: RectLike) => {
  rect.left = 100;
  rect.top = 100;
  rect.right = 1100;
  rect.bottom = 800;
  return true;
}));
const mockIsWindowVisible = vi.hoisted(() => vi.fn(() => true));
const mockGetWindowTextLengthW = vi.hoisted(() => vi.fn(() => 6));
const mockGetWindowTextW = vi.hoisted(() => vi.fn((hwnd: bigint, buf: Buffer) => {
  const title = hwnd === 0x2222n ? 'Chrome' : 'Ignored';
  buf.write(title + '\0', 'utf16le');
  return title.length;
}));
const mockGetClassNameW = vi.hoisted(() => vi.fn((hwnd: bigint, buf: Buffer) => {
  const cls = hwnd === 0x2222n ? 'Chrome_WidgetWin_1' : 'Chrome_RenderWidgetHostHWND';
  buf.write(cls + '\0', 'utf16le');
  return cls.length;
}));
const mockGetWindowThreadProcessId = vi.hoisted(() => vi.fn((_hwnd: bigint, pidBuf: number[]) => {
  pidBuf[0] = 1234;
}));

vi.mock('koffi', () => ({
  default: {
    register: (fn: unknown): unknown => fn,
    unregister: vi.fn(),
    pointer: vi.fn((v: unknown): unknown => v),
    address: vi.fn((value: unknown) => typeof value === 'bigint' ? value : BigInt(value as number)),
  },
}));

vi.mock('./win32-bindings', () => ({
  IsWindowVisible: mockIsWindowVisible,
  GetWindowTextLengthW: mockGetWindowTextLengthW,
  GetWindowTextW: mockGetWindowTextW,
  GetClassNameW: mockGetClassNameW,
  GetWindowThreadProcessId: mockGetWindowThreadProcessId,
  GetWindowRect: mockGetWindowRect,
  EnumWindowsCb: {},
  EnumWindows: mockEnumWindows,
  GetAncestor: mockGetAncestor,
  GA_ROOTOWNER: 3,
}));

import { WindowFinderService } from './window-finder.service';

describe('WindowFinderService', () => {
  let svc: WindowFinderService;

  beforeEach(() => {
    vi.clearAllMocks();
    svc = new WindowFinderService();
    mockGetAncestor.mockImplementation((hwnd: bigint) => hwnd === 0x1111n ? 0x2222n : hwnd);
    mockGetWindowRect.mockImplementation((_hwnd: bigint, rect: RectLike) => {
      rect.left = 100;
      rect.top = 100;
      rect.right = 1100;
      rect.bottom = 800;
      return true;
    });
    mockEnumWindows.mockImplementation((cb: (hwnd: bigint) => boolean) => {
      cb(0x1111n);
      cb(0x2222n);
      return true;
    });
  });

  it('dedupes windows by canonical root-owner hwnd', () => {
    const list = svc.findAll();

    expect(list).toHaveLength(1);
    expect(list[0]?.hwnd).toBe(0x2222n);
    expect(list[0]?.title).toBe('Chrome');
  });

  it('canonicalizeHwnd returns root-owner hwnd', () => {
    expect(svc.canonicalizeHwnd(0x1111n)).toBe(0x2222n);
  });

  it('keeps raw hwnd when root-owner has zero-size bounds', () => {
    mockGetWindowRect.mockImplementation((hwnd: bigint, rect: RectLike) => {
      if (hwnd === 0x2222n) {
        rect.left = 0;
        rect.top = 0;
        rect.right = 0;
        rect.bottom = 0;
        return true;
      }
      rect.left = 100;
      rect.top = 100;
      rect.right = 1100;
      rect.bottom = 800;
      return true;
    });

    const list = svc.findAll();

    expect(list).toHaveLength(1);
    expect(list[0]?.hwnd).toBe(0x1111n);
    expect(svc.canonicalizeHwnd(0x1111n)).toBe(0x1111n);
  });

  it('lists zero-size visible titled windows', () => {
    mockGetAncestor.mockImplementation((hwnd: bigint) => hwnd);
    mockGetWindowRect.mockImplementation((_hwnd: bigint, rect: RectLike) => {
      rect.left = 0;
      rect.top = 0;
      rect.right = 0;
      rect.bottom = 0;
      return true;
    });
    mockEnumWindows.mockImplementation((cb: (hwnd: bigint) => boolean) => {
      cb(0x2222n);
      return true;
    });

    const list = svc.findAll();

    expect(list).toHaveLength(1);
    expect(list[0]?.hwnd).toBe(0x2222n);
  });

  it('prefers chrome top-level window over render host sibling', () => {
    mockGetAncestor.mockImplementation(() => 0x2222n);
    mockGetWindowRect.mockImplementation((hwnd: bigint, rect: RectLike) => {
      if (hwnd === 0x1111n) {
        rect.left = 200;
        rect.top = 150;
        rect.right = 500;
        rect.bottom = 350;
        return true;
      }
      rect.left = 100;
      rect.top = 100;
      rect.right = 1500;
      rect.bottom = 900;
      return true;
    });
    mockEnumWindows.mockImplementation((cb: (hwnd: bigint) => boolean) => {
      cb(0x1111n);
      cb(0x2222n);
      return true;
    });

    const list = svc.findAll();

    expect(list).toHaveLength(1);
    expect(list[0]?.hwnd).toBe(0x2222n);
  });
});
