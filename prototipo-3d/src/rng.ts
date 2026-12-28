// Adapted from ChainSkins/cs2-3d-viewer (src/lib/data/rng.ts), MIT License,
// Copyright (c) 2026 ChainSkins. See ../LICENSE-cs2-3d-viewer.txt.

export type RandomFloat = (low: number, high: number) => number;

/** Source's CUniformRandomStream, in float32 as the game runs it. */
export function valveRandom(seed: number): RandomFloat {
  const size = 32;
  const max = 2147483647;
  const divisor = 1 + Math.trunc((max - 1) / size);
  const table = new Array<number>(size).fill(0);
  let state = -Math.abs(seed);
  let last = 0;
  const step = () => {
    const k = Math.trunc(state / 127773);
    state = 16807 * (state - k * 127773) - 2836 * k;
    if (state < 0) {
      state += max;
    }
  };
  const next = () => {
    if (state <= 0 || last === 0) {
      state = Math.max(1, -state);
      for (let j = size + 7; j >= 0; j--) {
        step();
        if (j < size) {
          table[j] = state;
        }
      }
      last = table[0];
    }
    step();
    const j = Math.trunc(last / divisor);
    last = table[j];
    table[j] = state;
    return last;
  };
  const f = Math.fround;
  return (low, high) =>
    f(f(Math.min(f(next() / max), 1 - 1.2e-7) * f(f(high) - f(low))) + f(low));
}
