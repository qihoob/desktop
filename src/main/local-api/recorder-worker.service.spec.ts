import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { LockService } from '../window-bind/lock.service';

import { RecorderWorkerService } from './recorder-worker.service';

const mockCall = vi.fn();

const mockCaptureWindow = vi.fn().mockResolvedValue({ pngBase64: 'aGVsbG8=' });

function makeService(): RecorderWorkerService {
  const svc = new RecorderWorkerService(
    {
      getSession: vi.fn((sessionId: string) => sessionId === 's1' ? {
        sessionId: 's1',
        hwnd: 0xaabbn,
        label: '微信',
        groupId: 'wechat',
      } : null),
      getClientRect: vi.fn(() => ({ x: 0, y: 0, width: 800, height: 600 })),
      windowToScreen: vi.fn(() => ({ x: 100, y: 200 })),
      getWindowFrameBounds: vi.fn(() => ({ x: 90, y: 180, width: 820, height: 640 })),
      captureWindow: mockCaptureWindow,
    } as unknown as LockService,
  );
  vi.spyOn(svc, 'call').mockImplementation(mockCall);
  return svc;
}

describe('RecorderWorkerService', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('startRecording sends start command with hwnd and bounds', async () => {
    mockCall.mockResolvedValue({
      id: 1,
      status: {
        state: 'recording',
        sessionId: 's1',
        groupId: 'wechat',
        label: '微信',
        stepCount: 0,
        bounds: { left: 90, top: 180, width: 820, height: 640 },
      },
    });
    const svc = makeService();

    const status = await svc.startRecording('s1');

    expect(status.state).toBe('recording');
    expect(mockCall).toHaveBeenCalledWith(expect.objectContaining({
      cmd: 'start',
      session_id: 's1',
      group_id: 'wechat',
      hwnd_hex: '000000000000aabb',
      bounds: { left: 90, top: 180, width: 820, height: 640 },
    }));
  });

  it('handleMessage emits key step and updates step count (non-click steps pass through)', () => {
    const svc = makeService();
    const onStep = vi.fn();
    const onStatus = vi.fn();
    svc.onStep(onStep);
    svc.onStatus(onStatus);

    svc['handleMessage']({
      id: 0,
      event: 'recorder.step',
      step: { id: 'step_1', seq: 3, type: 'key', ts: 1, key: 'Enter' },
    });

    expect(onStep).toHaveBeenCalledWith(expect.objectContaining({ seq: 3, type: 'key' }));
    expect(onStatus).toHaveBeenCalledWith(expect.objectContaining({ stepCount: 3 }));
  });

  it('handleMessage suppresses click steps from pynput (semi-auto mode: clicks come from explicit buttons)', async () => {
    const svc = makeService();
    svc['status'] = { ...svc['status'], sessionId: 's1', state: 'recording' };

    const onStep = vi.fn();
    svc.onStep(onStep);

    svc['handleMessage']({
      id: 0,
      event: 'recorder.step',
      step: { id: 'step_2', seq: 1, type: 'click', ts: 2, x: 50, y: 60 },
    });

    await new Promise((r) => setTimeout(r, 0));

    // Click steps from pynput are suppressed; use [🎯 点这里] button + injectStep() instead
    expect(onStep).not.toHaveBeenCalled();
  });
});
