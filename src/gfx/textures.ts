import * as THREE from 'three'
import { Rand } from '../core/rng'

/**
 * Procedural tileable textures, drawn on a canvas at boot. No image assets —
 * everything here is code. All generators take a seeded Rand stream so the
 * result is reproducible per seed.
 */

type Ctx = CanvasRenderingContext2D

function makeCanvas(size: number): { canvas: HTMLCanvasElement; ctx: Ctx } {
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('2d canvas unavailable')
  return { canvas, ctx }
}

/**
 * Draw `fn` nine times in a 3×3 offset grid so shapes crossing the border
 * wrap around — the standard tileability trick.
 */
function wrapped(ctx: Ctx, size: number, fn: () => void): void {
  for (let dx = -1; dx <= 1; dx++) {
    for (let dy = -1; dy <= 1; dy++) {
      ctx.save()
      ctx.translate(dx * size, dy * size)
      fn()
      ctx.restore()
    }
  }
}

function finish(canvas: HTMLCanvasElement, repeatMeters: number): TileTexture {
  const tex = new THREE.CanvasTexture(canvas)
  tex.wrapS = THREE.RepeatWrapping
  tex.wrapT = THREE.RepeatWrapping
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = 4
  return { tex, repeatMeters }
}

export interface TileTexture {
  tex: THREE.Texture
  /** how many meters one repeat of this texture covers */
  repeatMeters: number
}

/** Soft blotches of light/dark — the base mottling of any worn surface. */
function mottle(ctx: Ctx, rand: Rand, size: number, count: number, alpha: number, radius: [number, number]): void {
  for (let i = 0; i < count; i++) {
    const x = rand.float(0, size)
    const y = rand.float(0, size)
    const r = rand.float(radius[0], radius[1])
    const bright = rand.chance(0.5)
    const g = ctx.createRadialGradient(x, y, 0, x, y, r)
    const c = bright ? '255,255,255' : '0,0,0'
    g.addColorStop(0, `rgba(${c},${alpha})`)
    g.addColorStop(1, `rgba(${c},0)`)
    ctx.fillStyle = g
    wrapped(ctx, size, () => ctx.fillRect(x - r, y - r, r * 2, r * 2))
  }
}

/** Per-pixel speckle noise. */
function speckle(ctx: Ctx, rand: Rand, size: number, count: number, alpha: number): void {
  for (let i = 0; i < count; i++) {
    const x = rand.float(0, size)
    const y = rand.float(0, size)
    const bright = rand.chance(0.45)
    ctx.fillStyle = bright ? `rgba(255,255,255,${alpha * rand.float(0.4, 1)})` : `rgba(0,0,0,${alpha * rand.float(0.4, 1)})`
    ctx.fillRect(x, y, rand.chance(0.2) ? 2 : 1, 1)
  }
}

/** A wandering crack: dark polyline random-walk, sometimes branching. */
function crack(ctx: Ctx, rand: Rand, size: number, x: number, y: number, steps: number, alpha: number): void {
  ctx.strokeStyle = `rgba(12,10,8,${alpha})`
  ctx.lineWidth = rand.float(0.6, 1.6)
  let angle = rand.float(0, Math.PI * 2)
  wrapped(ctx, size, () => {
    ctx.beginPath()
    ctx.moveTo(x, y)
    let px = x
    let py = y
    for (let s = 0; s < steps; s++) {
      angle += rand.gauss() * 0.55
      const len = rand.float(3, 9)
      px += Math.cos(angle) * len
      py += Math.sin(angle) * len
      ctx.lineTo(px, py)
    }
    ctx.stroke()
  })
  if (steps > 6 && rand.chance(0.5)) {
    crack(ctx, rand, size, x + rand.gauss() * 20, y + rand.gauss() * 20, Math.floor(steps / 2), alpha * 0.8)
  }
}

/** Worn asphalt: mottled grey, aggregate speckle, cracks, tar seams, patches. */
export function asphaltTexture(rand: Rand, size = 512): TileTexture {
  const { canvas, ctx } = makeCanvas(size)
  ctx.fillStyle = '#585650'
  ctx.fillRect(0, 0, size, size)

  mottle(ctx, rand, size, 60, 0.05, [30, 120])

  // repair patches — darker rectangles, slightly rotated
  const patches = rand.int(2, 5)
  for (let i = 0; i < patches; i++) {
    const x = rand.float(0, size)
    const y = rand.float(0, size)
    const w = rand.float(40, 140)
    const h = rand.float(30, 100)
    const rot = rand.gauss() * 0.1
    ctx.save()
    ctx.globalAlpha = rand.float(0.18, 0.35)
    ctx.fillStyle = rand.chance(0.6) ? '#3e3c38' : '#67645c'
    wrapped(ctx, size, () => {
      ctx.save()
      ctx.translate(x, y)
      ctx.rotate(rot)
      ctx.fillRect(-w / 2, -h / 2, w, h)
      ctx.restore()
    })
    ctx.restore()
  }

  // cracks + wide tar seams
  const cracks = rand.int(5, 9)
  for (let i = 0; i < cracks; i++) {
    crack(ctx, rand, size, rand.float(0, size), rand.float(0, size), rand.int(8, 22), rand.float(0.25, 0.5))
  }
  for (let i = 0; i < 3; i++) {
    ctx.strokeStyle = 'rgba(20,18,16,0.5)'
    ctx.lineWidth = rand.float(2.5, 4)
    const x = rand.float(0, size)
    const y = rand.float(0, size)
    let angle = rand.float(0, Math.PI * 2)
    wrapped(ctx, size, () => {
      ctx.beginPath()
      ctx.moveTo(x, y)
      let px = x
      let py = y
      for (let s = 0; s < 6; s++) {
        angle += rand.gauss() * 0.3
        px += Math.cos(angle) * rand.float(15, 30)
        py += Math.sin(angle) * rand.float(15, 30)
        ctx.lineTo(px, py)
      }
      ctx.stroke()
    })
  }

  speckle(ctx, rand, size, 9000, 0.10)
  return finish(canvas, 7)
}

/** Concrete paving tiles (sidewalk / plaza), with per-tile tone, cracks, chips. */
export function concreteTilesTexture(
  rand: Rand,
  opts: { tiles: number; base: string; meters: number },
  size = 512,
): TileTexture {
  const { canvas, ctx } = makeCanvas(size)
  const t = size / opts.tiles

  ctx.fillStyle = opts.base
  ctx.fillRect(0, 0, size, size)

  // per-tile tonal variation
  for (let i = 0; i < opts.tiles; i++) {
    for (let j = 0; j < opts.tiles; j++) {
      const v = rand.gauss() * 0.06
      ctx.fillStyle = v > 0 ? `rgba(255,255,255,${v})` : `rgba(0,0,0,${-v})`
      ctx.fillRect(i * t, j * t, t, t)
      // the odd strongly-stained tile
      if (rand.chance(0.08)) {
        ctx.fillStyle = `rgba(30,28,22,${rand.float(0.08, 0.2)})`
        ctx.fillRect(i * t, j * t, t, t)
      }
    }
  }

  mottle(ctx, rand, size, 40, 0.04, [20, 90])

  // grout lines — jittered so they don't read as vector-perfect
  ctx.strokeStyle = 'rgba(25,22,18,0.55)'
  for (let i = 0; i <= opts.tiles; i++) {
    ctx.lineWidth = rand.float(1, 2)
    ctx.beginPath()
    ctx.moveTo(i * t + rand.gauss(), 0)
    ctx.lineTo(i * t + rand.gauss(), size)
    ctx.stroke()
    ctx.beginPath()
    ctx.moveTo(0, i * t + rand.gauss())
    ctx.lineTo(size, i * t + rand.gauss())
    ctx.stroke()
  }

  // chips at some tile corners
  for (let i = 0; i < 30; i++) {
    const cx = rand.int(0, opts.tiles + 1) * t
    const cy = rand.int(0, opts.tiles + 1) * t
    ctx.fillStyle = 'rgba(25,22,18,0.35)'
    wrapped(ctx, size, () => {
      ctx.beginPath()
      ctx.moveTo(cx, cy)
      ctx.lineTo(cx + rand.float(-8, 8), cy + rand.float(-8, 8))
      ctx.lineTo(cx + rand.float(-8, 8), cy + rand.float(-8, 8))
      ctx.closePath()
      ctx.fill()
    })
  }

  const cracks = rand.int(3, 6)
  for (let i = 0; i < cracks; i++) {
    crack(ctx, rand, size, rand.float(0, size), rand.float(0, size), rand.int(5, 12), rand.float(0.2, 0.4))
  }

  speckle(ctx, rand, size, 6000, 0.07)
  return finish(canvas, opts.meters)
}

/** Packed dirt / scruffy courtyard ground. Real grass arrives in Phase 5. */
export function dirtTexture(rand: Rand, size = 512): TileTexture {
  const { canvas, ctx } = makeCanvas(size)
  ctx.fillStyle = '#645c4d'
  ctx.fillRect(0, 0, size, size)

  mottle(ctx, rand, size, 90, 0.06, [20, 110])

  // dull green-grey scruff patches (dead grass)
  for (let i = 0; i < 40; i++) {
    const x = rand.float(0, size)
    const y = rand.float(0, size)
    const r = rand.float(15, 70)
    const g = ctx.createRadialGradient(x, y, 0, x, y, r)
    g.addColorStop(0, `rgba(96,102,72,${rand.float(0.1, 0.28)})`)
    g.addColorStop(1, 'rgba(96,102,72,0)')
    ctx.fillStyle = g
    wrapped(ctx, size, () => ctx.fillRect(x - r, y - r, r * 2, r * 2))
  }

  // trodden bare patches
  for (let i = 0; i < 14; i++) {
    const x = rand.float(0, size)
    const y = rand.float(0, size)
    const r = rand.float(10, 40)
    const g = ctx.createRadialGradient(x, y, 0, x, y, r)
    g.addColorStop(0, `rgba(88,80,66,${rand.float(0.15, 0.3)})`)
    g.addColorStop(1, 'rgba(88,80,66,0)')
    ctx.fillStyle = g
    wrapped(ctx, size, () => ctx.fillRect(x - r, y - r, r * 2, r * 2))
  }

  speckle(ctx, rand, size, 11000, 0.09)
  return finish(canvas, 9)
}

/** Plain weathered concrete (curbs, foundations). */
export function concretePlainTexture(rand: Rand, size = 256): TileTexture {
  const { canvas, ctx } = makeCanvas(size)
  ctx.fillStyle = '#8b887e'
  ctx.fillRect(0, 0, size, size)
  mottle(ctx, rand, size, 40, 0.06, [10, 60])
  // vertical grime streaks
  for (let i = 0; i < 25; i++) {
    const x = rand.float(0, size)
    const w = rand.float(2, 9)
    ctx.fillStyle = `rgba(40,38,32,${rand.float(0.03, 0.1)})`
    wrapped(ctx, size, () => ctx.fillRect(x, 0, w, size))
  }
  speckle(ctx, rand, size, 3000, 0.08)
  return finish(canvas, 2)
}
