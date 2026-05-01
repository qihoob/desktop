import { describe, it, expect, vi, beforeEach } from 'vitest';
import { DoubleOcrService } from './double-ocr.service';
import type { OcrResult, OcrRequest } from './types';

const PADDLE_RESULT: OcrResult = {
  boxes: [{ text: 'hello', confidence: 0.9, box: [0, 0, 100, 20] }],
  engine: 'paddle',
};
const RAPID_RESULT: OcrResult = {
  boxes: [{ text: 'hello', confidence: 0.85, box: [1, 1, 100, 20] }],
  engine: 'rapid',
};

const REQ: OcrRequest = { image_b64: 'abc' };

const makeMockEngine = (result?: OcrResult, error?: string) => ({
  recognize: error
    ? vi.fn().mockRejectedValue(new Error(error))
    : vi.fn().mockResolvedValue(result),
});

describe('DoubleOcrService', () => {
  it('calls vote when both engines succeed', async () => {
    const paddle = makeMockEngine(PADDLE_RESULT);
    const rapid  = makeMockEngine(RAPID_RESULT);
    const svc = new DoubleOcrService(paddle as any, rapid as any);
    const out = await svc.recognize(REQ);
    expect(out.engine).toBe('voted');
    expect(paddle.recognize).toHaveBeenCalledWith(REQ);
    expect(rapid.recognize).toHaveBeenCalledWith(REQ);
  });

  it('returns paddle result when rapid fails', async () => {
    const paddle = makeMockEngine(PADDLE_RESULT);
    const rapid  = makeMockEngine(undefined, 'rapid failed');
    const svc = new DoubleOcrService(paddle as any, rapid as any);
    const out = await svc.recognize(REQ);
    expect(out.engine).toBe('paddle');
  });

  it('returns rapid result when paddle fails', async () => {
    const paddle = makeMockEngine(undefined, 'paddle failed');
    const rapid  = makeMockEngine(RAPID_RESULT);
    const svc = new DoubleOcrService(paddle as any, rapid as any);
    const out = await svc.recognize(REQ);
    expect(out.engine).toBe('rapid');
  });

  it('throws when both engines fail', async () => {
    const paddle = makeMockEngine(undefined, 'paddle failed');
    const rapid  = makeMockEngine(undefined, 'rapid failed');
    const svc = new DoubleOcrService(paddle as any, rapid as any);
    await expect(svc.recognize(REQ)).rejects.toThrow('Both OCR engines failed');
  });

  it('runs both engines in parallel', async () => {
    const order: string[] = [];
    const paddle = { recognize: vi.fn().mockImplementation(async () => { order.push('paddle'); return PADDLE_RESULT; }) };
    const rapid  = { recognize: vi.fn().mockImplementation(async () => { order.push('rapid');  return RAPID_RESULT;  }) };
    const svc = new DoubleOcrService(paddle as any, rapid as any);
    await svc.recognize(REQ);
    expect(order).toContain('paddle');
    expect(order).toContain('rapid');
  });
});
