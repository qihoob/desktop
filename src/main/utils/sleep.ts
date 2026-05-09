export function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

// Returns a random value in [min, min+extra). Used for human-simulation timing ranges.
export function randMs([min, extra]: readonly [number, number]): number {
  return min + Math.random() * extra;
}

export class AbortError extends Error {
  constructor() { super('Aborted'); this.name = 'AbortError'; }
}
