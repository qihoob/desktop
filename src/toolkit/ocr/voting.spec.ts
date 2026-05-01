import { describe, it, expect } from 'vitest';
import { vote } from './voting';
import type { OcrResult } from './types';

const box = (x: number, y: number, w = 100, h = 20): [number, number, number, number] => [x, y, w, h];

function result(boxes: OcrResult['boxes'], engine: OcrResult['engine'] = 'paddle'): OcrResult {
  return { boxes, engine };
}

describe('vote', () => {
  it('agrees when both engines detect same box', () => {
    const paddle = result([{ text: 'hello', confidence: 0.9, box: box(0, 0) }]);
    const rapid  = result([{ text: 'hello', confidence: 0.8, box: box(2, 1) }], 'rapid');
    const out = vote(paddle, rapid);
    expect(out.boxes).toHaveLength(1);
    expect(out.boxes[0].text).toBe('hello');
    expect(out.boxes[0].confidence).toBeCloseTo(0.85);
    expect(out.engine).toBe('voted');
  });

  it('prefers higher-confidence text when engines disagree on text', () => {
    const paddle = result([{ text: 'hello', confidence: 0.95, box: box(0, 0) }]);
    const rapid  = result([{ text: 'helo',  confidence: 0.6,  box: box(1, 1) }], 'rapid');
    const out = vote(paddle, rapid);
    expect(out.boxes[0].text).toBe('hello');
  });

  it('uses rapid text when rapid has higher confidence', () => {
    const paddle = result([{ text: 'helo',  confidence: 0.6, box: box(0, 0) }]);
    const rapid  = result([{ text: 'hello', confidence: 0.9, box: box(1, 1) }], 'rapid');
    const out = vote(paddle, rapid);
    expect(out.boxes[0].text).toBe('hello');
  });

  it('includes solo paddle box above 0.7 when rapid has no match', () => {
    const paddle = result([{ text: 'solo', confidence: 0.8, box: box(0, 0) }]);
    const rapid  = result([{ text: 'other', confidence: 0.9, box: box(500, 500) }], 'rapid');
    const out = vote(paddle, rapid);
    const texts = out.boxes.map((b) => b.text);
    expect(texts).toContain('solo');
  });

  it('drops solo paddle box below 0.7 when rapid has no match', () => {
    const paddle = result([{ text: 'weak', confidence: 0.65, box: box(0, 0) }]);
    const rapid  = result([{ text: 'other', confidence: 0.9, box: box(500, 500) }], 'rapid');
    const out = vote(paddle, rapid);
    expect(out.boxes.map((b) => b.text)).not.toContain('weak');
  });

  it('includes solo rapid box above 0.7 not matched by paddle', () => {
    const paddle = result([]);
    const rapid  = result([{ text: 'solo', confidence: 0.75, box: box(0, 0) }], 'rapid');
    const out = vote(paddle, rapid);
    expect(out.boxes.map((b) => b.text)).toContain('solo');
  });

  it('drops paddle boxes with confidence below MIN_CONFIDENCE (0.4)', () => {
    const paddle = result([{ text: 'noise', confidence: 0.3, box: box(0, 0) }]);
    const rapid  = result([], 'rapid');
    expect(vote(paddle, rapid).boxes).toHaveLength(0);
  });

  it('returns empty when both engines return empty', () => {
    expect(vote(result([]), result([], 'rapid')).boxes).toHaveLength(0);
  });

  it('handles two non-overlapping boxes from each engine independently', () => {
    const paddle = result([
      { text: 'A', confidence: 0.9, box: box(0,   0) },
      { text: 'B', confidence: 0.8, box: box(200, 0) },
    ]);
    const rapid = result([
      { text: 'A', confidence: 0.85, box: box(1, 1) },
      { text: 'B', confidence: 0.75, box: box(201, 1) },
    ], 'rapid');
    const out = vote(paddle, rapid);
    expect(out.boxes).toHaveLength(2);
  });
});
