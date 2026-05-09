// Reads the primary display's scale factor lazily so it can be mocked in tests.
// Per-Monitor DPI V2 (SetProcessDpiAwareness(2)): GetWindowRect, GetClientRect,
// and ClientToScreen all return LOGICAL (virtual) pixels — NOT physical pixels.
// Logical-pixel values from the renderer (CSS pixels) are already in the same
// coordinate space and do NOT need scaleFactor conversion before subtraction.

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
