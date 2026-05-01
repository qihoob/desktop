import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('electron', () => ({ ipcMain: { handle: vi.fn() } }));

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

function makeService() {
  return new PackRunnerService(
    { resolve: mocks.resolve, resolveAtom: mocks.resolveAtom } as any,
    { detect: mocks.detect } as any,
    { execute: mocks.execute, runAtom: mocks.runAtom, previewAtomMatches: mocks.previewAtomMatches } as any,
    { sessions: { update: mocks.sessionsUpdate, get: mocks.sessionsGet } } as any,
    { captureWindow: mocks.lockCaptureWindow } as any,
    { recognize: mocks.ocrRecognize } as any,
    { append: mocks.append } as any,
  );
}

describe('PackRunnerService', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.sessionsGet.mockReturnValue({ label: '会话 1' });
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

    await expect(service.run('session-1', 'wechat', 'pack-1')).resolves.toBeUndefined();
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
    (service as any).setPaused('session-1', true);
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
    mocks.execute.mockImplementation(async () => {
      service.stop('session-1');
    });

    await expect(service.run('session-1', 'wechat', 'pack-1')).resolves.toBeUndefined();
    expect(mocks.detect).toHaveBeenCalledTimes(1);
    expect(mocks.append).toHaveBeenCalledWith('session-1', expect.objectContaining({ type: 'pack_aborted', packId: 'pack-1' }));
    expect(mocks.sessionsUpdate).toHaveBeenLastCalledWith('session-1', { packStatus: 'idle', currentPackage: null });
  });
});
