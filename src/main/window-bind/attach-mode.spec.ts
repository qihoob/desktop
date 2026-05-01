import { describe, it, expect, vi } from 'vitest';

// attach-mode.ts superseded by drop-zone injection in size-lock.ts
// This file now tests platform detection logic

vi.mock('../../toolkit/window-finder/win32-bindings', () => ({
  GetWindowThreadProcessId: vi.fn((hwnd: Buffer, pidBuf: number[]) => { pidBuf[0] = 9999; }),
  OpenProcess: vi.fn(() => null), // returns null → unknown group
  CloseHandle: vi.fn(),
  QueryFullProcessImageNameW: vi.fn(),
  PROCESS_QUERY_LIMITED_INFORMATION: 0x1000,
}));

import { detectGroupFromHwnd, groupIcon } from './platform-detector';

describe('detectGroupFromHwnd', () => {
  const hwnd = Buffer.from('aabb', 'hex');

  it('returns unknown when OpenProcess fails', () => {
    expect(detectGroupFromHwnd(hwnd)).toBe('unknown');
  });
});

describe('groupIcon', () => {
  it('returns correct icons for known groups', () => {
    expect(groupIcon('wechat')).toBe('💬');
    expect(groupIcon('xhs')).toBe('📕');
    expect(groupIcon('douyin')).toBe('🎵');
    expect(groupIcon('browser')).toBe('🌐');
  });

  it('returns fallback for unknown group', () => {
    expect(groupIcon('nonexistent')).toBe('🖥️');
  });
});
