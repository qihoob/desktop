export interface Point { x: number; y: number; }

export function bezierPath(from: Point, to: Point, steps: number): Point[] {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const jitter = () => (Math.random() - 0.5) * Math.min(Math.abs(dx), Math.abs(dy)) * 0.3;
  const cx1 = from.x + dx * 0.3 + jitter();
  const cy1 = from.y + dy * 0.2 + jitter();
  const cx2 = from.x + dx * 0.7 + jitter();
  const cy2 = from.y + dy * 0.8 + jitter();

  const path: Point[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const mt = 1 - t;
    const x = mt ** 3 * from.x + 3 * mt ** 2 * t * cx1 + 3 * mt * t ** 2 * cx2 + t ** 3 * to.x;
    const y = mt ** 3 * from.y + 3 * mt ** 2 * t * cy1 + 3 * mt * t ** 2 * cy2 + t ** 3 * to.y;
    path.push({ x: Math.round(x), y: Math.round(y) });
  }
  return path;
}
