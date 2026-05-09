import type { PackDef, PackStep } from './types';

function collectTexts(steps: PackStep[], out: string[]): void {
  for (const s of steps) {
    if (s.text) out.push(s.text);
    if (s.then) collectTexts(s.then, out);
    if (s.else) collectTexts(s.else, out);
    if (s.steps) collectTexts(s.steps, out);
  }
}

/**
 * Scan all step `text` fields for `{varName}` placeholders and return the unique
 * variable names. Used by the Run dialog to render one input per variable.
 */
export function extractPackVariables(pack: PackDef): string[] {
  const texts: string[] = [];
  collectTexts(pack.steps, texts);
  const vars = new Set<string>();
  for (const t of texts) {
    for (const m of t.matchAll(/\{([\w.一-龥]+)\}/g)) {
      vars.add(m[1]);
    }
  }
  return [...vars];
}
