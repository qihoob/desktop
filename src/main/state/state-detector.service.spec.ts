import { describe, it, expect, vi, beforeEach } from 'vitest';

const { mockExistsSync, mockReadFileSync } = vi.hoisted(() => ({
  mockExistsSync: vi.fn(),
  mockReadFileSync: vi.fn(),
}));

vi.mock('fs', () => ({ existsSync: mockExistsSync, readFileSync: mockReadFileSync }));
vi.mock('js-yaml', () => ({ load: vi.fn((s: string) => JSON.parse(s)) }));
vi.mock('electron', () => ({}));
vi.mock('../../toolkit/window-finder/win32-bindings', () => ({
  GetWindowTextLengthW: null,
  GetWindowTextW: null,
}));

import { StateDetectorService } from './state-detector.service';

const mockScreenshot = { capture: vi.fn() };
const mockOcr = { recognize: vi.fn() };
const mockWindowBind = { sessions: { get: vi.fn() } };

function makeService() {
  return new StateDetectorService(
    mockScreenshot as any,
    mockOcr as any,
    mockWindowBind as any,
  );
}

describe('StateDetectorService', () => {
  beforeEach(() => vi.clearAllMocks());

  it('returns null when states.yml does not exist', async () => {
    mockExistsSync.mockReturnValue(false);
    const svc = makeService();
    const result = await svc.detect('wechat', 'session-1');
    expect(result).toBeNull();
  });

  it('returns matching state when OCR keywords match', async () => {
    mockExistsSync.mockReturnValue(true);
    mockReadFileSync.mockReturnValue(JSON.stringify({
      states: {
        main: { name: 'main', ocrRules: [{ keywords: ['微信'] }] },
        chat: { name: 'chat', ocrRules: [{ keywords: ['发送', '消息'] }] },
      },
    }));
    mockWindowBind.sessions.get.mockReturnValue({ hwnd: null });
    mockScreenshot.capture.mockResolvedValue({ pngBase64: 'abc' });
    mockOcr.recognize.mockResolvedValue({ boxes: [{ text: '微信', confidence: 0.9, box: [0,0,10,10] }] });

    const svc = makeService();
    const result = await svc.detect('wechat', 'session-1');
    expect(result).toBe('main');
  });

  it('skips state when not all keywords match', async () => {
    mockExistsSync.mockReturnValue(true);
    mockReadFileSync.mockReturnValue(JSON.stringify({
      states: {
        main: { name: 'main', ocrRules: [{ keywords: ['发送', '不存在'] }] },
      },
    }));
    mockWindowBind.sessions.get.mockReturnValue({ hwnd: null });
    mockScreenshot.capture.mockResolvedValue({ pngBase64: 'abc' });
    mockOcr.recognize.mockResolvedValue({ boxes: [{ text: '发送', confidence: 0.9, box: [0,0,10,10] }] });

    const svc = makeService();
    const result = await svc.detect('wechat', 'session-1');
    expect(result).toBeNull();
  });

  it('returns null when screenshot/OCR fails', async () => {
    mockExistsSync.mockReturnValue(true);
    mockReadFileSync.mockReturnValue(JSON.stringify({
      states: { main: { name: 'main', ocrRules: [{ keywords: ['微信'] }] } },
    }));
    mockWindowBind.sessions.get.mockReturnValue({ hwnd: null });
    mockScreenshot.capture.mockRejectedValue(new Error('fail'));

    const svc = makeService();
    const result = await svc.detect('wechat', 'session-1');
    expect(result).toBeNull();
  });

  it('invalidateCache clears loaded states forcing re-read', async () => {
    mockExistsSync.mockReturnValue(true);
    mockReadFileSync.mockReturnValue(JSON.stringify({ states: {} }));
    mockWindowBind.sessions.get.mockReturnValue({ hwnd: null });
    mockScreenshot.capture.mockResolvedValue({ pngBase64: 'abc' });
    mockOcr.recognize.mockResolvedValue({ boxes: [] });

    const svc = makeService();
    await svc.detect('wechat', 's1');
    svc.invalidateCache('wechat');
    await svc.detect('wechat', 's1');
    expect(mockReadFileSync).toHaveBeenCalledTimes(2);
  });

  it('caches empty result when states.yml does not exist', async () => {
    mockExistsSync.mockReturnValue(false);
    const svc = makeService();
    await svc.detect('wechat', 's1');
    await svc.detect('wechat', 's1');
    expect(mockExistsSync).toHaveBeenCalledTimes(1); // cached after first miss
  });

  it('returns fallback state (no rules) when no primary state matches — wechat main acts as catch-all', async () => {
    mockExistsSync.mockReturnValue(true);
    mockReadFileSync.mockReturnValue(JSON.stringify({
      states: {
        main: { name: 'main' },  // no ocrRules, no windowTitle — becomes fallback
        chat: { name: 'chat', ocrRules: [{ keywords: ['发送', '消息'] }] },
      },
    }));
    mockWindowBind.sessions.get.mockReturnValue({ hwnd: null });
    mockScreenshot.capture.mockResolvedValue({ pngBase64: 'abc' });
    // OCR returns text that doesn't match chat keywords → chat skipped → fallback to main
    mockOcr.recognize.mockResolvedValue({ boxes: [{ text: '微信', confidence: 0.9, box: [0, 0, 10, 10] }] });

    const svc = makeService();
    const result = await svc.detect('wechat', 'session-1');
    expect(result).toBe('main');
  });

  it('returns null when no rules match and no fallback state is defined', async () => {
    mockExistsSync.mockReturnValue(true);
    mockReadFileSync.mockReturnValue(JSON.stringify({
      states: {
        chat: { name: 'chat', ocrRules: [{ keywords: ['发送', '消息'] }] },
      },
    }));
    mockWindowBind.sessions.get.mockReturnValue({ hwnd: null });
    mockScreenshot.capture.mockResolvedValue({ pngBase64: 'abc' });
    mockOcr.recognize.mockResolvedValue({ boxes: [{ text: '微信', confidence: 0.9, box: [0, 0, 10, 10] }] });

    const svc = makeService();
    const result = await svc.detect('wechat', 'session-1');
    expect(result).toBeNull();
  });
});
