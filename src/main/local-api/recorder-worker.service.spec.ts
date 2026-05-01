import { describe, it, expect, vi, beforeEach } from 'vitest';

import { RecorderWorkerService } from './recorder-worker.service';

const mockCall = vi.fn();

const mockCaptureWindow = vi.fn().mockResolvedValue({ pngBase64: 'aGVsbG8=' });
const mockOcrRecognize = vi.fn().mockResolvedValue({ boxes: [], engine: 'rapid' });

function makeService() {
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
    } as any,
    { recognize: mockOcrRecognize } as any,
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

  it('handleMessage emits recorder step and updates step count (no active session → synchronous)', () => {
    const svc = makeService();
    const onStep = vi.fn();
    const onStatus = vi.fn();
    svc.onStep(onStep);
    svc.onStatus(onStatus);

    svc['handleMessage']({
      event: 'recorder.step',
      step: { id: 'step_1', seq: 3, type: 'click', ts: 1, x: 10, y: 20 },
    } as any);

    expect(onStep).toHaveBeenCalledWith(expect.objectContaining({ seq: 3, type: 'click' }));
    expect(onStatus).toHaveBeenCalledWith(expect.objectContaining({ stepCount: 3 }));
  });

  it('handleMessage augments click step with imageTemplate and ocrAnchor when session is active', async () => {
    mockOcrRecognize.mockResolvedValue({
      boxes: [{ text: '确认', confidence: 0.98, box: [5, 5, 40, 20] }],
      engine: 'rapid',
    });
    const svc = makeService();
    // Simulate an active recording session by patching internal status
    svc['status'] = { ...svc['status'], sessionId: 's1', state: 'recording' };

    const onStep = vi.fn();
    svc.onStep(onStep);

    svc['handleMessage']({
      event: 'recorder.step',
      step: { id: 'step_2', seq: 1, type: 'click', ts: 2, x: 50, y: 60 },
    } as any);

    // Wait for async augmentation to complete
    await new Promise((r) => setTimeout(r, 0));

    expect(onStep).toHaveBeenCalledWith(expect.objectContaining({
      seq: 1,
      type: 'click',
      imageTemplate: 'aGVsbG8=',
    }));
    expect(onStep.mock.calls[0]![0].ocrAnchor).not.toBeUndefined();
  });
});
