import { Rand } from '../core/rng'

/**
 * Town plan generator. Pure data — no three.js in here, so it can be
 * reasoned about and tested independently of rendering.
 *
 * Convention: x runs east(+)/west(-), z runs south(+)/north(-).
 * 'ns' roads run north–south (fixed x), 'ew' roads run east–west (fixed z).
 * All rects are min-corner + size, on the ground plane.
 */

export interface Rect {
  x: number
  z: number
  w: number
  d: number
}

export type Axis = 'ns' | 'ew'
export type Side = 'n' | 's' | 'e' | 'w'

export interface Road {
  axis: Axis
  center: number
  halfWidth: number
  sidewalk: number
  isLenin: boolean
}

export type LotKind = 'building' | 'courtyard' | 'square' | 'park' | 'garages'

export interface Lot {
  rect: Rect
  /** side of the lot that faces its street */
  facing: Side
  kind: LotKind
  blockId: number
}

export interface Block {
  id: number
  /** block bounds including sidewalks (up to the curb line) */
  outer: Rect
  /** bounds inside the sidewalks */
  inner: Rect
  /** which sides touch a road */
  roadSides: Side[]
  lots: Lot[]
}

/** Curb run along a block edge: a thin, long box for the mesh builder. */
export interface CurbRun {
  x: number
  z: number
  length: number
  axis: Axis
}

export interface TownPlan {
  /** town spans [-extent, +extent] in both axes */
  extent: number
  leninAxis: Axis
  roads: Road[]
  /** non-overlapping asphalt partition: segments + intersections */
  roadRects: Rect[]
  intersectionRects: Rect[]
  sidewalkRects: Rect[]
  curbs: CurbRun[]
  blocks: Block[]
  square: Rect | null
  /** center-line rects of Lenin street segments, for road markings */
  leninRoad: Road | null
}

interface AxisStreets {
  roads: Road[]
}

function streetCoords(rand: Rand, extent: number, hasLenin: boolean): AxisStreets {
  const roads: Road[] = []
  const margin = rand.float(26, 40)
  let c = -extent + margin
  const coords: number[] = []
  while (c < extent - margin * 0.8) {
    coords.push(c)
    c += rand.float(68, 108)
  }
  // find street nearest 0 and, if this is the Lenin axis, snap it to ~0
  let nearest = 0
  for (let i = 1; i < coords.length; i++) {
    const a = coords[i] ?? 0
    const b = coords[nearest] ?? 0
    if (Math.abs(a) < Math.abs(b)) nearest = i
  }
  if (hasLenin) coords[nearest] = rand.gauss() * 4

  for (let i = 0; i < coords.length; i++) {
    const isLenin = hasLenin && i === nearest
    const narrow = !isLenin && rand.chance(0.3)
    roads.push({
      axis: 'ns',
      center: coords[i] ?? 0,
      halfWidth: isLenin ? rand.float(5.2, 6.0) : narrow ? rand.float(2.4, 2.9) : rand.float(3.2, 3.9),
      sidewalk: isLenin ? rand.float(3.2, 3.8) : narrow ? rand.float(1.8, 2.2) : rand.float(2.2, 2.8),
      isLenin,
    })
  }
  return { roads }
}

function overlap1D(aMin: number, aMax: number, bMin: number, bMax: number): boolean {
  return aMin < bMax && bMin < aMax
}

export function generateTownPlan(rand: Rand): TownPlan {
  const extent = 215
  const leninAxis: Axis = rand.chance(0.5) ? 'ns' : 'ew'

  const nsStreets = streetCoords(rand.fork('ns-streets'), extent, leninAxis === 'ns')
  const ewStreets = streetCoords(rand.fork('ew-streets'), extent, leninAxis === 'ew')
  for (const r of ewStreets.roads) r.axis = 'ew'

  const ns = nsStreets.roads
  const ew = ewStreets.roads
  const roads = [...ns, ...ew]
  const leninRoad = roads.find((r) => r.isLenin) ?? null

  // ---- asphalt partition ----
  const intersectionRects: Rect[] = []
  for (const a of ns) {
    for (const b of ew) {
      intersectionRects.push({
        x: a.center - a.halfWidth,
        z: b.center - b.halfWidth,
        w: a.halfWidth * 2,
        d: b.halfWidth * 2,
      })
    }
  }

  const roadRects: Rect[] = []
  for (const a of ns) {
    // split the full run by ew road bands
    const cuts = ew
      .map((b) => [b.center - b.halfWidth, b.center + b.halfWidth] as const)
      .sort((p, q) => p[0] - q[0])
    let z0 = -extent
    for (const [lo, hi] of cuts) {
      if (lo > z0) roadRects.push({ x: a.center - a.halfWidth, z: z0, w: a.halfWidth * 2, d: lo - z0 })
      z0 = Math.max(z0, hi)
    }
    if (z0 < extent) roadRects.push({ x: a.center - a.halfWidth, z: z0, w: a.halfWidth * 2, d: extent - z0 })
  }
  for (const b of ew) {
    const cuts = ns
      .map((a) => [a.center - a.halfWidth, a.center + a.halfWidth] as const)
      .sort((p, q) => p[0] - q[0])
    let x0 = -extent
    for (const [lo, hi] of cuts) {
      if (lo > x0) roadRects.push({ x: x0, z: b.center - b.halfWidth, w: lo - x0, d: b.halfWidth * 2 })
      x0 = Math.max(x0, hi)
    }
    if (x0 < extent) roadRects.push({ x: x0, z: b.center - b.halfWidth, w: extent - x0, d: b.halfWidth * 2 })
  }

  // ---- blocks between roads ----
  // x intervals between ns roads (and the edge margins)
  const xEdges: Array<{ lo: number; hi: number; roadLo: Road | null; roadHi: Road | null }> = []
  {
    let prev: Road | null = null
    let lo = -extent
    for (const a of ns) {
      xEdges.push({ lo, hi: a.center - a.halfWidth, roadLo: prev, roadHi: a })
      lo = a.center + a.halfWidth
      prev = a
    }
    xEdges.push({ lo, hi: extent, roadLo: prev, roadHi: null })
  }
  const zEdges: Array<{ lo: number; hi: number; roadLo: Road | null; roadHi: Road | null }> = []
  {
    let prev: Road | null = null
    let lo = -extent
    for (const b of ew) {
      zEdges.push({ lo, hi: b.center - b.halfWidth, roadLo: prev, roadHi: b })
      lo = b.center + b.halfWidth
      prev = b
    }
    zEdges.push({ lo, hi: extent, roadLo: prev, roadHi: null })
  }

  const blocks: Block[] = []
  const sidewalkRects: Rect[] = []
  const curbs: CurbRun[] = []
  let blockId = 0

  for (const xe of xEdges) {
    for (const ze of zEdges) {
      const outer: Rect = { x: xe.lo, z: ze.lo, w: xe.hi - xe.lo, d: ze.hi - ze.lo }
      if (outer.w < 18 || outer.d < 18) continue

      const swW = xe.roadLo ? xe.roadLo.sidewalk : 0 // west side
      const swE = xe.roadHi ? xe.roadHi.sidewalk : 0
      const swN = ze.roadLo ? ze.roadLo.sidewalk : 0
      const swS = ze.roadHi ? ze.roadHi.sidewalk : 0

      const inner: Rect = {
        x: outer.x + swW,
        z: outer.z + swN,
        w: outer.w - swW - swE,
        d: outer.d - swN - swS,
      }

      const roadSides: Side[] = []
      if (xe.roadLo) roadSides.push('w')
      if (xe.roadHi) roadSides.push('e')
      if (ze.roadLo) roadSides.push('n')
      if (ze.roadHi) roadSides.push('s')

      // sidewalk strips: n/s span full width; e/w fill between them
      if (swN > 0) sidewalkRects.push({ x: outer.x, z: outer.z, w: outer.w, d: swN })
      if (swS > 0) sidewalkRects.push({ x: outer.x, z: outer.z + outer.d - swS, w: outer.w, d: swS })
      if (swW > 0) sidewalkRects.push({ x: outer.x, z: outer.z + swN, w: swW, d: outer.d - swN - swS })
      if (swE > 0) sidewalkRects.push({ x: outer.x + outer.w - swE, z: outer.z + swN, w: swE, d: outer.d - swN - swS })

      // curbs along road-facing edges; e/w run full edge, n/s butt between
      const cw = 0.22
      if (swW > 0) curbs.push({ x: outer.x, z: outer.z, length: outer.d, axis: 'ns' })
      if (swE > 0) curbs.push({ x: outer.x + outer.w - cw, z: outer.z, length: outer.d, axis: 'ns' })
      if (swN > 0) curbs.push({ x: outer.x + (swW > 0 ? cw : 0), z: outer.z, length: outer.w - (swW > 0 ? cw : 0) - (swE > 0 ? cw : 0), axis: 'ew' })
      if (swS > 0) curbs.push({ x: outer.x + (swW > 0 ? cw : 0), z: outer.z + outer.d - cw, length: outer.w - (swW > 0 ? cw : 0) - (swE > 0 ? cw : 0), axis: 'ew' })

      blocks.push({ id: blockId++, outer, inner, roadSides, lots: [] })
    }
  }

  // ---- the central square on Lenin street ----
  let square: Rect | null = null
  let squareBlock: Block | null = null
  let squareSide: Side | null = null
  if (leninRoad) {
    // find the block adjacent to Lenin street whose center is nearest the town center
    let best: { b: Block; side: Side; dist: number } | null = null
    for (const b of blocks) {
      for (const side of b.roadSides) {
        const road = sideRoad(b, side, ns, ew)
        if (!road || !road.isLenin) continue
        const cx = b.outer.x + b.outer.w / 2
        const cz = b.outer.z + b.outer.d / 2
        const dist = Math.hypot(cx, cz)
        if (b.inner.w > 55 && b.inner.d > 55 && (!best || dist < best.dist)) {
          best = { b, side, dist }
        }
      }
    }
    if (best) {
      squareBlock = best.b
      squareSide = best.side
      const depth = Math.min(42, best.b.inner.d / 2 - 4, best.b.inner.w / 2 - 4)
      const inner = best.b.inner
      if (best.side === 'n' || best.side === 's') {
        const width = Math.min(64, inner.w - 20)
        const x = inner.x + (inner.w - width) / 2
        const z = best.side === 'n' ? inner.z : inner.z + inner.d - depth
        square = { x, z, w: width, d: depth }
      } else {
        const width = Math.min(64, inner.d - 20)
        const z = inner.z + (inner.d - width) / 2
        const x = best.side === 'w' ? inner.x : inner.x + inner.w - depth
        square = { x, z, w: depth, d: width }
      }
      squareBlock.lots.push({ rect: square, facing: best.side, kind: 'square', blockId: squareBlock.id })
    }
  }

  // ---- subdivide blocks into lots ----
  for (const b of blocks) {
    subdivideBlock(rand.fork(`block-${b.id}`), b, square && b === squareBlock ? { rect: square, side: squareSide as Side } : null)
  }

  return {
    extent,
    leninAxis,
    roads,
    roadRects,
    intersectionRects,
    sidewalkRects,
    curbs,
    blocks,
    square,
    leninRoad,
  }
}

function sideRoad(b: Block, side: Side, ns: Road[], ew: Road[]): Road | null {
  const eps = 0.5
  if (side === 'w') return ns.find((r) => Math.abs(r.center + r.halfWidth - b.outer.x) < eps) ?? null
  if (side === 'e') return ns.find((r) => Math.abs(r.center - r.halfWidth - (b.outer.x + b.outer.w)) < eps) ?? null
  if (side === 'n') return ew.find((r) => Math.abs(r.center + r.halfWidth - b.outer.z) < eps) ?? null
  return ew.find((r) => Math.abs(r.center - r.halfWidth - (b.outer.z + b.outer.d)) < eps) ?? null
}

function rectsIntersect(a: Rect, b: Rect, margin = 0): boolean {
  return (
    overlap1D(a.x - margin, a.x + a.w + margin, b.x, b.x + b.w) &&
    overlap1D(a.z - margin, a.z + a.d + margin, b.z, b.z + b.d)
  )
}

/**
 * Fill a block with building lots along its road faces, leaving the middle
 * as courtyard. Whole-block park chance; garages face chance on minor roads.
 */
function subdivideBlock(rand: Rand, b: Block, reserved: { rect: Rect; side: Side } | null): void {
  const inner = b.inner
  if (inner.w < 24 || inner.d < 24) return

  // occasional whole-block park
  if (!reserved && rand.chance(0.07)) {
    b.lots.push({ rect: inner, facing: b.roadSides[0] ?? 'n', kind: 'park', blockId: b.id })
    return
  }

  const lotDepth = (avail: number): number => Math.min(rand.float(15, 19), avail / 2 - 3)

  const placed: Rect[] = reserved ? [reserved.rect] : []
  const dN = b.roadSides.includes('n') ? lotDepth(inner.d) : 0
  const dS = b.roadSides.includes('s') ? lotDepth(inner.d) : 0
  const dW = b.roadSides.includes('w') ? lotDepth(inner.w) : 0
  const dE = b.roadSides.includes('e') ? lotDepth(inner.w) : 0

  const addRow = (side: Side, depth: number): void => {
    if (depth < 10) return
    const horizontal = side === 'n' || side === 's'
    const runStart = horizontal ? inner.x : inner.z
    const runLen = horizontal ? inner.w : inner.d
    const garagesRow = rand.chance(0.12)
    let pos = runStart
    while (runLen - (pos - runStart) > 13) {
      const remaining = runLen - (pos - runStart)
      let w = rand.float(17, 32)
      if (remaining - w < 15) w = remaining
      const rect: Rect =
        side === 'n'
          ? { x: pos, z: inner.z, w, d: depth }
          : side === 's'
            ? { x: pos, z: inner.z + inner.d - depth, w, d: depth }
            : side === 'w'
              ? { x: inner.x, z: pos, w: depth, d: w }
              : { x: inner.x + inner.w - depth, z: pos, w: depth, d: w }
      pos += w
      if (placed.some((p) => rectsIntersect(rect, p, 1.5))) continue
      placed.push(rect)
      b.lots.push({
        rect,
        facing: side,
        kind: garagesRow ? 'garages' : 'building',
        blockId: b.id,
      })
    }
  }

  addRow('n', dN)
  addRow('s', dS)
  addRow('w', dW)
  addRow('e', dE)

  // courtyard = middle leftover
  const cy: Rect = {
    x: inner.x + Math.max(dW, 0),
    z: inner.z + Math.max(dN, 0),
    w: inner.w - Math.max(dW, 0) - Math.max(dE, 0),
    d: inner.d - Math.max(dN, 0) - Math.max(dS, 0),
  }
  if (cy.w > 8 && cy.d > 8) {
    b.lots.push({ rect: cy, facing: b.roadSides[0] ?? 'n', kind: 'courtyard', blockId: b.id })
  }
}
