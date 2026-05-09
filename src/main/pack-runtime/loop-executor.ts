import { createHash } from 'crypto';

/**
 * Compute an MD5 fingerprint of a screenshot PNG (base64-encoded).
 * Used to detect scroll-unchanged: if the hash before and after the loop body
 * is identical, the page did not scroll (we have reached the bottom of the list).
 * Screenshot comparison is more reliable than OCR-text comparison because it
 * catches layout changes that produce the same words (e.g. duplicate names).
 */
export function hashScreenshot(pngBase64: string): string {
  return createHash('md5').update(pngBase64).digest('hex');
}

/**
 * Build a stable, date-scoped checkpoint run ID.
 * Using the date prefix means a new day automatically creates a fresh run,
 * preventing stale checkpoints from blocking re-runs the next day.
 */
export function buildRunId(packId: string, segmentId?: string): string {
  const date = new Date().toISOString().slice(0, 10); // YYYY-MM-DD
  return segmentId ? `${packId}__${segmentId}__${date}` : `${packId}__${date}`;
}
