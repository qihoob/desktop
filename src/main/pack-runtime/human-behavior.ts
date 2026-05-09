import { AbortError } from '../utils/sleep';

// Rate limits for code-pack autonomous loops.
// 30 ops/min → minimum 2 000 ms between full contact-open cycles.
const MIN_OP_INTERVAL_MS = 2_000;
const HOURLY_CAP = 1_500;
const LONG_PAUSE_EVERY = 30;
// Long pause range: min + extra (3 000 – 8 000 ms).
const LONG_PAUSE_MIN_MS = 3_000;
const LONG_PAUSE_EXTRA_MS = 5_000;
// Standard inter-op jitter on top of the minimum interval.
const STD_JITTER_MIN_MS = 320;
const STD_JITTER_EXTRA_MS = 360;  // → 320–680 ms range

/**
 * Stateful per-run rate limiter for autonomous code-pack loops.
 * Instantiate once per run; call `beforeOp()` before each contact-open cycle.
 */
export class HumanBehavior {
  private opCount = 0;
  private hourlyCount = 0;
  private hourlyResetAt: number;
  private lastOpAt = 0;

  constructor() {
    this.hourlyResetAt = Date.now() + 3_600_000;
  }

  /**
   * Enforce rate limits and add human-like delays before each operation.
   * Throws AbortError if signal fires while waiting.
   */
  async beforeOp(signal: AbortSignal): Promise<void> {
    if (signal.aborted) throw new AbortError();

    this.tickHourly();

    // Hourly cap: wait until the next reset window.
    if (this.hourlyCount >= HOURLY_CAP) {
      const waitMs = this.hourlyResetAt - Date.now();
      if (waitMs > 0) await this.pause(waitMs, signal);
      this.tickHourly();
    }

    // Long pause every N ops to break rhythm.
    if (this.opCount > 0 && this.opCount % LONG_PAUSE_EVERY === 0) {
      const ms = LONG_PAUSE_MIN_MS + Math.random() * LONG_PAUSE_EXTRA_MS;
      await this.pause(ms, signal);
    }

    // Enforce minimum interval between ops.
    const elapsed = Date.now() - this.lastOpAt;
    const minWait = MIN_OP_INTERVAL_MS - elapsed;
    if (minWait > 0) await this.pause(minWait, signal);

    // Standard random jitter: 320–680 ms.
    const jitter = STD_JITTER_MIN_MS + Math.random() * STD_JITTER_EXTRA_MS;
    await this.pause(jitter, signal);

    this.opCount++;
    this.hourlyCount++;
    this.lastOpAt = Date.now();
  }

  get totalOps(): number { return this.opCount; }

  private tickHourly(): void {
    if (Date.now() >= this.hourlyResetAt) {
      this.hourlyCount = 0;
      this.hourlyResetAt = Date.now() + 3_600_000;
    }
  }

  private pause(ms: number, signal: AbortSignal): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      if (signal.aborted) { reject(new AbortError()); return; }
      const t = setTimeout(resolve, ms);
      signal.addEventListener('abort', () => { clearTimeout(t); reject(new AbortError()); }, { once: true });
    });
  }
}
