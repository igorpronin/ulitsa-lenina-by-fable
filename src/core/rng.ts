/**
 * Deterministic seeded RNG.
 *
 * Design rule: every subsystem forks its own stream via `fork(label)` instead
 * of consuming from a shared one. Adding or reordering draws in one subsystem
 * must never reshuffle another — that is what keeps ?seed=N stable as the
 * project grows.
 */

/** FNV-1a, for deriving sub-seeds from string labels. */
export function hashString(str: string): number {
  let h = 2166136261 >>> 0
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export class Rand {
  private readonly next: () => number

  constructor(readonly seed: number) {
    this.next = mulberry32(seed)
  }

  /** Uniform float in [min, max). */
  float(min = 0, max = 1): number {
    return min + (max - min) * this.next()
  }

  /** Uniform integer in [min, maxExclusive). */
  int(min: number, maxExclusive: number): number {
    return min + Math.floor(this.next() * (maxExclusive - min))
  }

  chance(p: number): boolean {
    return this.next() < p
  }

  pick<T>(arr: readonly T[]): T {
    if (arr.length === 0) throw new Error('Rand.pick on empty array')
    return arr[this.int(0, arr.length)] as T
  }

  /** Roughly gaussian (sum of 3 uniforms), mean 0, ~[-1.5, 1.5]. */
  gauss(): number {
    return this.next() + this.next() + this.next() - 1.5
  }

  /**
   * Derive an independent child stream. Does not consume from this stream,
   * so forks are order-independent.
   */
  fork(label: string): Rand {
    const mixed = (hashString(label) ^ Math.imul(this.seed + 0x9e3779b9, 0x85ebca6b)) >>> 0
    return new Rand(mixed)
  }
}
