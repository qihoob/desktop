// Reads the primary display's scale factor lazily so it can be mocked in tests.
// On Windows, GetWindowRect after SetProcessDPIAware returns physical pixels —
// any logical-pixel constant from the renderer must be converted before use.

export function getDpiScale(): number {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { screen } = require('electron') as typeof import('electron');
    return screen.getPrimaryDisplay().scaleFactor || 1;
  } catch {
    return 1;
  }
}

export function dp(v: number, scale = getDpiScale()): number {
  return Math.round(v * scale);
}
