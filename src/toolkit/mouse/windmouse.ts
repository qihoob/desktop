/**
 * WindMouse — physics-based human-like mouse path generator.
 * Original algorithm: Ben Land (ben.land/post/2021/04/25/windmouse-human-mouse-movement)
 *
 * Physics:
 *   • Gravity: constant pull toward target, scaled by 1/distance — ensures convergence.
 *   • Wind:    random lateral perturbation ±windMag/√5 per step, decays inside targetArea.
 *   • Velocity cap: randomised in [maxStep/2, maxStep] — no perfectly-periodic speed.
 *   • Near-target deceleration: velocity capped progressively as dist → 0.
 *   • Hard-land: last point is always exactly (toX, toY) — zero snap.
 *
 * Why this beats cubic Bezier for anti-detection:
 *   • Bezier control points sit at ±14% of distance off the line (up to 70 px for 500 px
 *     moves). The curve must return from that deviation in the last 30% of travel —
 *     visible as a "snap back". WindMouse lateral drift is ≤ ~5–15 px throughout.
 *   • Bezier deviations are structurally symmetric; WindMouse is aperiodic each run.
 */

export interface WMPoint { x: number; y: number; delayMs: number; }

// ── Physics parameters ─────────────────────────────────────────────────────
const GRAVITY      = 9;   // pull magnitude toward target each iteration
const WIND         = 3;   // max random wind force added per iteration
const MAX_STEP     = 21;  // velocity magnitude cap (pixels per iteration)
const TARGET_AREA  = 15;  // radius where deceleration and wind-decay begin (px)
const MIN_WAIT_MS  = 1;   // per-point delay at max speed (ms)
const MAX_WAIT_MS  = 8;   // per-point delay when nearly stopped (ms)
const MAX_ITERS    = 8000;

const SQRT2 = Math.SQRT2;
const SQRT3 = Math.sqrt(3);
const SQRT5 = Math.sqrt(5);

export function windMousePath(
  fromX: number, fromY: number,
  toX:   number, toY:   number,
): WMPoint[] {
  const totalDist = Math.hypot(toX - fromX, toY - fromY);
  if (totalDist < 2) return [{ x: toX, y: toY, delayMs: MIN_WAIT_MS }];

  const points: WMPoint[] = [];
  let px = fromX;
  let py = fromY;
  let vx = 0, vy = 0;      // velocity
  let wx = 0, wy = 0;      // wind accumulator
  let maxStep = MAX_STEP;   // decays in near zone (original WindMouse behaviour)
  let prevSx = -99999;
  let prevSy = -99999;

  for (let iter = 0; iter < MAX_ITERS; iter++) {
    const dx   = toX - px;
    const dy   = toY - py;
    const dist = Math.hypot(dx, dy);
    if (dist < 1) break;

    const windMag = Math.min(WIND, dist);

    if (dist >= TARGET_AREA) {
      // Far zone: random wind perturbation, full speed cap.
      wx = wx / SQRT3 + (Math.random() * 2 - 1) * windMag / SQRT5;
      wy = wy / SQRT3 + (Math.random() * 2 - 1) * windMag / SQRT5;
    } else {
      // Near zone: decay wind, and halve the speed cap each step (exponential
      // deceleration). Reset cap to [3,6] once it bottoms out below 3 so the
      // cursor doesn't stall completely before reaching the target.
      wx /= SQRT2;
      wy /= SQRT2;
      if (maxStep < 3) {
        maxStep = Math.random() * 3 + 3;
      } else {
        maxStep /= SQRT2;
      }
    }

    // Apply gravity + wind.
    vx += wx + GRAVITY * dx / dist;
    vy += wy + GRAVITY * dy / dist;

    // Velocity cap (uses decaying maxStep in near zone).
    const spd = Math.hypot(vx, vy);
    if (spd > maxStep) {
      const cap = maxStep / 2 + Math.random() * maxStep / 2;
      vx = (vx / spd) * cap;
      vy = (vy / spd) * cap;
    }

    px += vx;
    py += vy;

    const sx = Math.round(px);
    const sy = Math.round(py);

    // Skip duplicate integer positions (sub-pixel move this iteration).
    if (sx === prevSx && sy === prevSy) continue;
    prevSx = sx;
    prevSy = sy;

    // Delay inversely proportional to current speed:
    // fast movement → MIN_WAIT, creeping near target → MAX_WAIT.
    const curSpd   = Math.hypot(vx, vy);
    const speedFrac = Math.min(curSpd, MAX_STEP) / MAX_STEP;
    const delayMs  = Math.max(
      MIN_WAIT_MS,
      Math.round(MAX_WAIT_MS - (MAX_WAIT_MS - MIN_WAIT_MS) * speedFrac),
    );

    points.push({ x: sx, y: sy, delayMs });
  }

  // Always end exactly on target — the final delta is < 2 px so no visible snap.
  const last = points[points.length - 1];
  if (!last || last.x !== toX || last.y !== toY) {
    points.push({ x: toX, y: toY, delayMs: MIN_WAIT_MS });
  }

  return points;
}
