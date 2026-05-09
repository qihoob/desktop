import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PackResolverService } from '../resolver/pack-resolver.service';
import type { StateDetectorService } from '../state/state-detector.service';
import type { StepExecutorService } from './step-executor.service';
import type { WechatEventMonitorService } from './wechat-event-monitor.service';
import type { WindowBindService } from '../window-bind/window-bind.service';
import type { LockService } from '../window-bind/lock.service';
import type { DoubleOcrService } from '../../toolkit/ocr/double-ocr.service';
import type { SessionLogService } from '../session-log/session-log.service';
import type { NavigationRunnerService } from '../navigation/navigation-runner.service';

vi.mock('electron', () => ({ ipcMain: { handle: vi.fn() } }));
vi.mock('../../toolkit/window-finder/win32-bindings', () => ({
  IsIconic: vi.fn().mockReturnValue(false),
  IsWindowVisible: vi.fn().mockReturnValue(true),
  ShowWindow: vi.fn(),
  ClientToScreen: vi.fn().mockImplementation((_hwnd: unknown, pt: { x: number; y: number }) => { pt.x = 100; pt.y = 200; return true; }),
  SW_RESTORE: 9,
}));

import { PackRunnerService } from './pack-runner.service';

const mocks = vi.hoisted(() => ({
  resolve: vi.fn(),
  resolveAtom: vi.fn(),
  detect: vi.fn(),
  execute: vi.fn(),
  runAtom: vi.fn(),
  previewAtomMatches: vi.fn(),
  sessionsUpdate: vi.fn(),
  sessionsGet: vi.fn(),
  lockCaptureWindow: vi.fn(),
  ocrRecognize: vi.fn(),
  append: vi.fn(),
}));

function makeService(): PackRunnerService {
  return new PackRunnerService(
    { resolve: mocks.resolve, resolveAtom: mocks.resolveAtom } as unknown as PackResolverService,
    { detect: mocks.detect } as unknown as StateDetectorService,
    { execute: mocks.execute, runAtom: mocks.runAtom, previewAtomMatches: mocks.previewAtomMatches } as unknown as StepExecutorService,
    { startPackMonitor: vi.fn(), stopMonitor: vi.fn(), setVisualEngine: vi.fn() } as unknown as WechatEventMonitorService,
    { sessions: { update: mocks.sessionsUpdate, get: mocks.sessionsGet }, setActiveSession: vi.fn(), restoreAfterOverlay: vi.fn() } as unknown as WindowBindService,
    { captureWindow: mocks.lockCaptureWindow } as unknown as LockService,
    { recognize: mocks.ocrRecognize } as unknown as DoubleOcrService,
    { append: mocks.append } as unknown as SessionLogService,
    { findPath: vi.fn().mockReturnValue(null) } as unknown as NavigationRunnerService,
  );
}

describe('PackRunnerService', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.sessionsGet.mockReturnValue({ label: '会话 1', hwnd: 0x1234n });
    mocks.lockCaptureWindow.mockResolvedValue({ pngBase64: 'mock-image' });
    mocks.ocrRecognize.mockResolvedValue({ boxes: [{ text: '发送' }, { text: '输入' }, { text: '已发送' }] });
  });

  it('rejects when triggerState does not match current state', async () => {
    mocks.resolve.mockReturnValue({
      id: 'pack-1',
      name: 'Pack 1',
      triggerState: 'chat',
      steps: [],
    });
    mocks.detect.mockResolvedValue('feed');

    const service = makeService();

    await expect(service.run('session-1', 'wechat', 'pack-1')).rejects.toThrow('expected trigger state "chat", got "feed"');
    expect(mocks.execute).not.toHaveBeenCalled();
    expect(mocks.sessionsUpdate).toHaveBeenNthCalledWith(1, 'session-1', { packStatus: 'running', currentPackage: 'pack-1' });
    expect(mocks.sessionsUpdate).toHaveBeenLastCalledWith('session-1', { packStatus: 'error', currentPackage: null });
    expect(mocks.append).toHaveBeenCalledWith('session-1', expect.objectContaining({ type: 'pack_error', packId: 'pack-1' }));
  });

  it('runs steps when triggerState matches', async () => {
    mocks.resolve.mockReturnValue({
      id: 'pack-1',
      name: 'Pack 1',
      triggerState: 'chat',
      steps: [{ id: 'step-1', type: 'delay', delayMs: 0 }],
    });
    mocks.detect.mockResolvedValue('chat');
    mocks.execute.mockResolvedValue(undefined);

    const service = makeService();

    await expect(service.run('session-1', 'wechat', 'pack-1')).resolves.toEqual({});
    expect(mocks.execute).toHaveBeenCalledTimes(1);
    expect(mocks.append).toHaveBeenCalledWith('session-1', expect.objectContaining({ type: 'pack_done', packId: 'pack-1' }));
    expect(mocks.sessionsUpdate).toHaveBeenLastCalledWith('session-1', { packStatus: 'idle', currentPackage: null });
  });

  it('rejects when start fingerprint OCR does not match', async () => {
    mocks.resolve.mockReturnValue({
      id: 'pack-1',
      name: 'Pack 1',
      startFingerprint: { ocrKeywords: ['通讯录'] },
      steps: [],
    });
    mocks.detect.mockResolvedValue('chat');
    mocks.ocrRecognize.mockResolvedValue({ boxes: [{ text: '发送' }, { text: '输入' }] });

    const service = makeService();

    await expect(service.run('session-1', 'wechat', 'pack-1')).rejects.toThrow('expected OCR keywords: 通讯录');
    expect(mocks.execute).not.toHaveBeenCalled();
  });

  it('does not update session status when pausing an idle session', () => {
    const service = makeService();
    (service as unknown as { setPaused(sessionId: string, paused: boolean): void }).setPaused('session-1', true);
    expect(mocks.sessionsUpdate).not.toHaveBeenCalled();
  });

  it('stops without expectedEndState check after abort', async () => {
    mocks.resolve.mockReturnValue({
      id: 'pack-1',
      name: 'Pack 1',
      triggerState: 'chat',
      expectedEndState: 'done',
      steps: [{ id: 'step-1', type: 'delay', delayMs: 0 }],
    });
    mocks.detect.mockResolvedValue('chat');

    const service = makeService();
    mocks.execute.mockImplementation(() => {
      service.stop('session-1');
      return Promise.resolve();
    });

    await expect(service.run('session-1', 'wechat', 'pack-1')).resolves.toBeUndefined();
    expect(mocks.detect).toHaveBeenCalledTimes(1);
    expect(mocks.append).toHaveBeenCalledWith('session-1', expect.objectContaining({ type: 'pack_aborted', packId: 'pack-1' }));
    expect(mocks.sessionsUpdate).toHaveBeenLastCalledWith('session-1', { packStatus: 'idle', currentPackage: null });
  });
});
