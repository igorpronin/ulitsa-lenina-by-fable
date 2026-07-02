/** URL parameters. Everything that affects generation or mood lives here. */

export interface UlitsaParams {
  /** World seed. Same seed → same town, always. */
  readonly seed: number
  /** Time of day in hours [0, 24). Default: grey afternoon. */
  readonly timeOfDay: number
  /**
   * When set, the animation clock is pinned to this value (seconds) and never
   * advances. Used by the QA harness for deterministic screenshots.
   */
  readonly freezeTime: number | null
  /** ?debug=1 — lot outlines, road centerlines. */
  readonly debug: boolean
  /** ?rain=1 — light drizzle. */
  readonly rain: boolean
  /** ?fly=1 — debug free-fly camera instead of the walker. */
  readonly fly: boolean
}

export function readParams(search: string = window.location.search): UlitsaParams {
  const q = new URLSearchParams(search)

  const seedRaw = q.get('seed')
  let seed = 1979
  if (seedRaw !== null) {
    const n = Number(seedRaw)
    seed = Number.isFinite(n) ? Math.floor(n) >>> 0 : 1979
  }

  const tRaw = q.get('T')
  let timeOfDay = 15.5
  if (tRaw !== null) {
    const n = Number(tRaw)
    if (Number.isFinite(n)) timeOfDay = ((n % 24) + 24) % 24
  }

  const freezeRaw = q.get('freeze')
  let freezeTime: number | null = null
  if (freezeRaw !== null) {
    const n = Number(freezeRaw)
    freezeTime = Number.isFinite(n) ? n : 0
  }

  const debug = q.get('debug') === '1'
  const rain = q.get('rain') === '1'
  const fly = q.get('fly') === '1'

  return { seed, timeOfDay, freezeTime, debug, rain, fly }
}
