import { describe, it, expect } from 'vitest';
import { bezierPath } from './bezier';

describe('bezierPath', () => {
  it('returns steps + 1 points', () => {
    expect(bezierPath({ x: 0, y: 0 }, { x: 100, y: 100 }, 20)).toHaveLength(21);
  });

  it('first point is close to origin', () => {
    const path = bezierPath({ x: 0, y: 0 }, { x: 100, y: 100 }, 20);
    expect(Math.abs(path[0].x)).toBeLessThan(5);
    expect(Math.abs(path[0].y)).toBeLessThan(5);
  });

  it('last point is close to destination', () => {
    const path = bezierPath({ x: 0, y: 0 }, { x: 100, y: 100 }, 20);
    expect(Math.abs(path[20].x - 100)).toBeLessThan(5);
    expect(Math.abs(path[20].y - 100)).toBeLessThan(5);
  });

  it('returns integer coordinates', () => {
    const path = bezierPath({ x: 0, y: 0 }, { x: 300, y: 200 }, 10);
    for (const p of path) {
      expect(Number.isInteger(p.x)).toBe(true);
      expect(Number.isInteger(p.y)).toBe(true);
    }
  });

  it('handles steps=1 (only start and end)', () => {
    const path = bezierPath({ x: 0, y: 0 }, { x: 50, y: 50 }, 1);
    expect(path).toHaveLength(2);
  });
});
