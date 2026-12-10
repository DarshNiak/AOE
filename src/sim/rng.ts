// Deterministic helpers. The simulation must give identical results on every
// browser, so it only uses + - * / Math.sqrt Math.floor Math.abs (all exactly
// specified by IEEE-754) and never Math.random, Math.sin, Math.pow or Date.

/** mulberry32 step: returns [value in 0..1, next state] */
export function rngNext(state: number): [number, number] {
  let a = (state + 0x6d2b79f5) | 0;
  let t = Math.imul(a ^ (a >>> 15), 1 | a);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return [((t ^ (t >>> 14)) >>> 0) / 4294967296, a];
}

export class Rng {
  s: number;
  constructor(seed: number) { this.s = seed | 0; }
  next(): number { const [v, s] = rngNext(this.s); this.s = s; return v; }
  int(n: number): number { return Math.floor(this.next() * n); }
  range(a: number, b: number): number { return a + this.next() * (b - a); }
}

const TAU = 6.283185307179586;
/** deterministic sine (Taylor series after range reduction) */
export function dsin(x: number): number {
  x = x - Math.floor(x / TAU) * TAU; // 0..TAU
  if (x > Math.PI) x -= TAU; // -PI..PI
  if (x > Math.PI / 2) x = Math.PI - x;
  else if (x < -Math.PI / 2) x = -Math.PI - x;
  const x2 = x * x;
  return x * (1 - x2 / 6 * (1 - x2 / 20 * (1 - x2 / 42 * (1 - x2 / 72 * (1 - x2 / 110)))));
}
export function dcos(x: number): number { return dsin(x + Math.PI / 2); }

export function dist(ax: number, ay: number, bx: number, by: number): number {
  const dx = ax - bx, dy = ay - by;
  return Math.sqrt(dx * dx + dy * dy);
}

/** small deterministic hash used for checksums */
export function hashNums(h: number, v: number): number {
  h ^= (v * 1000) | 0;
  return Math.imul(h, 16777619) >>> 0;
}
