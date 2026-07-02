import * as THREE from 'three'
import { Rand } from '../core/rng'

/**
 * Wall/roof/fence textures for the building generator, canvas-drawn at boot.
 *
 * Facade textures are designed so ONE TILE = ONE FACADE CELL (window spacing
 * × floor height). The mesh builder maps UVs as u = meters/windowSpacing,
 * v = meters/floorHeight, so panel seams land between windows and the
 * under-window stains land under windows by construction.
 *
 * In-tile window rect (must match the geometry in buildings.ts):
 * u ∈ [0.29, 0.71], v ∈ [0.32, 0.86].
 */

type Ctx = CanvasRenderingContext2D

function canvasOf(w: number, h: number): { canvas: HTMLCanvasElement; ctx: Ctx } {
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('2d canvas unavailable')
  return { canvas, ctx }
}

function tex(canvas: HTMLCanvasElement): THREE.Texture {
  const t = new THREE.CanvasTexture(canvas)
  t.wrapS = THREE.RepeatWrapping
  t.wrapT = THREE.RepeatWrapping
  t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 4
  return t
}

function mottleRect(ctx: Ctx, rand: Rand, w: number, h: number, count: number, alpha: number): void {
  for (let i = 0; i < count; i++) {
    const x = rand.float(0, w)
    const y = rand.float(0, h)
    const r = rand.float(8, 50)
    const bright = rand.chance(0.5)
    const g = ctx.createRadialGradient(x, y, 0, x, y, r)
    g.addColorStop(0, `rgba(${bright ? '255,255,255' : '0,0,0'},${alpha})`)
    g.addColorStop(1, 'rgba(0,0,0,0)')
    ctx.fillStyle = g
    ctx.fillRect(x - r, y - r, r * 2, r * 2)
  }
}

function speckleRect(ctx: Ctx, rand: Rand, w: number, h: number, count: number, alpha: number): void {
  for (let i = 0; i < count; i++) {
    ctx.fillStyle = rand.chance(0.5)
      ? `rgba(255,255,255,${alpha * rand.float(0.3, 1)})`
      : `rgba(0,0,0,${alpha * rand.float(0.3, 1)})`
    ctx.fillRect(rand.float(0, w), rand.float(0, h), 1, 1)
  }
}

/** Grimy streaks running down from a point — weather stains. */
function dripsFrom(ctx: Ctx, rand: Rand, x: number, y: number, spread: number, len: number, alpha: number): void {
  const n = rand.int(2, 6)
  for (let i = 0; i < n; i++) {
    const sx = x + rand.gauss() * spread
    const sl = len * rand.float(0.4, 1)
    const grad = ctx.createLinearGradient(0, y, 0, y + sl)
    grad.addColorStop(0, `rgba(30,28,24,${alpha})`)
    grad.addColorStop(1, 'rgba(30,28,24,0)')
    ctx.fillStyle = grad
    ctx.fillRect(sx, y, rand.float(1, 3), sl)
  }
}

/** The window hole area in tile space — shared with the geometry builder. */
export const CELL_WINDOW = { u0: 0.29, u1: 0.71, v0: 0.32, v1: 0.86 }

/**
 * Khrushchyovka-style panel: one cell per tile, seams on all edges,
 * under-window stains, corner rust drips.
 */
export function panelTexture(rand: Rand, base: string, size = 256): THREE.Texture {
  const { canvas, ctx } = canvasOf(size, size)
  ctx.fillStyle = base
  ctx.fillRect(0, 0, size, size)
  mottleRect(ctx, rand, size, size, 30, 0.09)

  // NOTE canvas y is top-down; tile v is bottom-up. Window bottom in canvas y:
  const wy1 = (1 - CELL_WINDOW.v0) * size
  const wx0 = CELL_WINDOW.u0 * size
  const wx1 = CELL_WINDOW.u1 * size

  // under-window stain drips
  dripsFrom(ctx, rand, (wx0 + wx1) / 2, wy1, (wx1 - wx0) * 0.3, size * 0.2, 0.2)
  dripsFrom(ctx, rand, wx0 + 2, wy1, 2, size * 0.16, 0.24)
  dripsFrom(ctx, rand, wx1 - 2, wy1, 2, size * 0.16, 0.24)
  // sill shadow line
  ctx.fillStyle = 'rgba(25,22,18,0.35)'
  ctx.fillRect(wx0 - 3, wy1, wx1 - wx0 + 6, 3)

  // panel seams at tile edges (wide enough to survive mipmapping)
  ctx.fillStyle = 'rgba(20,18,15,0.65)'
  ctx.fillRect(0, 0, size, 3)
  ctx.fillRect(0, size - 3, size, 3)
  ctx.fillRect(0, 0, 3, size)
  ctx.fillRect(size - 3, 0, 3, size)
  // light concrete edge below the horizontal seam
  ctx.fillStyle = 'rgba(255,255,255,0.10)'
  ctx.fillRect(0, 3, size, 2)
  // seam weathering
  dripsFrom(ctx, rand, rand.float(0.1, 0.9) * size, 3, size * 0.3, size * 0.25, 0.12)

  speckleRect(ctx, rand, size, size, 2500, 0.06)
  return tex(canvas)
}

/** Brezhnevka panel: vertical ribbing, lighter concrete. */
export function ribbedPanelTexture(rand: Rand, base: string, size = 256): THREE.Texture {
  const { canvas, ctx } = canvasOf(size, size)
  ctx.fillStyle = base
  ctx.fillRect(0, 0, size, size)
  mottleRect(ctx, rand, size, size, 22, 0.045)

  // vertical ribs
  for (let x = 0; x < size; x += size / 16) {
    ctx.fillStyle = 'rgba(255,255,255,0.05)'
    ctx.fillRect(x, 0, 3, size)
    ctx.fillStyle = 'rgba(20,18,15,0.10)'
    ctx.fillRect(x + 3, 0, 2, size)
  }

  const wy1 = (1 - CELL_WINDOW.v0) * size
  const wx0 = CELL_WINDOW.u0 * size
  const wx1 = CELL_WINDOW.u1 * size
  dripsFrom(ctx, rand, (wx0 + wx1) / 2, wy1, (wx1 - wx0) * 0.3, size * 0.16, 0.16)

  ctx.fillStyle = 'rgba(20,18,15,0.6)'
  ctx.fillRect(0, 0, size, 3)
  ctx.fillRect(0, size - 3, size, 3)
  speckleRect(ctx, rand, size, size, 2000, 0.05)
  return tex(canvas)
}

/** Smooth stucco with plaster patches and cracks (admin, old houses). */
export function stuccoTexture(rand: Rand, base: string, size = 256): THREE.Texture {
  const { canvas, ctx } = canvasOf(size, size)
  ctx.fillStyle = base
  ctx.fillRect(0, 0, size, size)
  mottleRect(ctx, rand, size, size, 40, 0.06)

  // flaked plaster patches — slightly different tone
  for (let i = 0; i < 6; i++) {
    ctx.fillStyle = `rgba(${rand.chance(0.5) ? '225,220,205' : '120,110,95'},${rand.float(0.06, 0.16)})`
    const x = rand.float(0, size)
    const y = rand.float(0, size)
    ctx.beginPath()
    ctx.ellipse(x, y, rand.float(15, 55), rand.float(10, 40), rand.float(0, 3), 0, Math.PI * 2)
    ctx.fill()
  }

  // hairline cracks
  for (let i = 0; i < 5; i++) {
    ctx.strokeStyle = `rgba(40,35,28,${rand.float(0.15, 0.3)})`
    ctx.lineWidth = 0.8
    ctx.beginPath()
    let px = rand.float(0, size)
    let py = rand.float(0, size)
    ctx.moveTo(px, py)
    let ang = rand.float(0, Math.PI * 2)
    for (let s = 0; s < 8; s++) {
      ang += rand.gauss() * 0.5
      px += Math.cos(ang) * rand.float(4, 12)
      py += Math.sin(ang) * rand.float(4, 12)
      ctx.lineTo(px, py)
    }
    ctx.stroke()
  }

  dripsFrom(ctx, rand, rand.float(0, size), 0, size * 0.4, size * 0.35, 0.08)
  speckleRect(ctx, rand, size, size, 1500, 0.05)
  return tex(canvas)
}

/** Old red-brown brick courses. */
export function brickTexture(rand: Rand, size = 256): THREE.Texture {
  const { canvas, ctx } = canvasOf(size, size)
  ctx.fillStyle = '#7a5648'
  ctx.fillRect(0, 0, size, size)

  const rows = 20
  const rh = size / rows
  for (let r = 0; r < rows; r++) {
    const offset = r % 2 === 0 ? 0 : rh * 1.1
    for (let x = -rh * 2.2; x < size + rh; x += rh * 2.2) {
      const shade = rand.gauss() * 0.09
      ctx.fillStyle = `rgba(${shade > 0 ? '255,235,220' : '30,20,15'},${Math.abs(shade)})`
      ctx.fillRect(x + offset, r * rh, rh * 2.05, rh * 0.88)
    }
  }
  // mortar lines
  ctx.fillStyle = 'rgba(180,172,155,0.35)'
  for (let r = 0; r <= rows; r++) ctx.fillRect(0, r * rh - 1, size, 1.5)

  mottleRect(ctx, rand, size, size, 30, 0.06)
  dripsFrom(ctx, rand, rand.float(0, size), 0, size * 0.4, size * 0.3, 0.09)
  speckleRect(ctx, rand, size, size, 2500, 0.07)
  return tex(canvas)
}

/** Flat roof bitumen: near-black, patched, streaked. */
export function bitumenTexture(rand: Rand, size = 256): THREE.Texture {
  const { canvas, ctx } = canvasOf(size, size)
  ctx.fillStyle = '#3d3a35'
  ctx.fillRect(0, 0, size, size)
  mottleRect(ctx, rand, size, size, 40, 0.07)
  // roll seams
  for (let y = 0; y < size; y += size / 4) {
    ctx.fillStyle = 'rgba(15,13,11,0.4)'
    ctx.fillRect(0, y, size, 2)
  }
  for (let i = 0; i < 5; i++) {
    ctx.fillStyle = `rgba(${rand.chance(0.5) ? '90,85,75' : '20,18,15'},${rand.float(0.15, 0.3)})`
    ctx.fillRect(rand.float(0, size), rand.float(0, size), rand.float(20, 70), rand.float(15, 50))
  }
  speckleRect(ctx, rand, size, size, 3000, 0.08)
  return tex(canvas)
}

/** ЖБИ fence slab — the iconic PO-2 diamond relief. One tile = one 2.5×2 m panel. */
export function zhbiTexture(rand: Rand, size = 256): THREE.Texture {
  const { canvas, ctx } = canvasOf(size, size)
  ctx.fillStyle = '#8f8c82'
  ctx.fillRect(0, 0, size, size)
  mottleRect(ctx, rand, size, size, 20, 0.05)

  // diamond grid relief: dark lower-right edges, light upper-left
  const n = 5
  const cell = size / n
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      const cx = i * cell + cell / 2
      const cy = j * cell + cell / 2
      const r = cell * 0.46
      // shadowed edges
      ctx.strokeStyle = 'rgba(30,28,24,0.4)'
      ctx.lineWidth = 3
      ctx.beginPath()
      ctx.moveTo(cx, cy - r)
      ctx.lineTo(cx + r, cy)
      ctx.lineTo(cx, cy + r)
      ctx.stroke()
      ctx.strokeStyle = 'rgba(235,232,222,0.35)'
      ctx.beginPath()
      ctx.moveTo(cx, cy + r)
      ctx.lineTo(cx - r, cy)
      ctx.lineTo(cx, cy - r)
      ctx.stroke()
      // inner face slightly darker
      ctx.fillStyle = `rgba(60,57,50,${rand.float(0.05, 0.14)})`
      ctx.beginPath()
      ctx.moveTo(cx, cy - r * 0.72)
      ctx.lineTo(cx + r * 0.72, cy)
      ctx.lineTo(cx, cy + r * 0.72)
      ctx.lineTo(cx - r * 0.72, cy)
      ctx.closePath()
      ctx.fill()
    }
  }

  // frame edges
  ctx.strokeStyle = 'rgba(30,28,24,0.5)'
  ctx.lineWidth = 4
  ctx.strokeRect(1, 1, size - 2, size - 2)
  dripsFrom(ctx, rand, rand.float(0, size), 0, size * 0.3, size * 0.25, 0.1)
  speckleRect(ctx, rand, size, size, 1800, 0.06)
  return tex(canvas)
}

/** Rusty painted sheet metal for garages. Near-grey; tinted per instance. */
export function garageMetalTexture(rand: Rand, size = 256): THREE.Texture {
  const { canvas, ctx } = canvasOf(size, size)
  ctx.fillStyle = '#8d8d88'
  ctx.fillRect(0, 0, size, size)
  mottleRect(ctx, rand, size, size, 24, 0.06)

  // horizontal sheet ribs
  for (let y = 0; y < size; y += size / 6) {
    ctx.fillStyle = 'rgba(255,255,255,0.06)'
    ctx.fillRect(0, y, size, 2)
    ctx.fillStyle = 'rgba(20,18,15,0.15)'
    ctx.fillRect(0, y + 2, size, 2)
  }

  // rust blooms, heavier low
  for (let i = 0; i < 26; i++) {
    const y = size - Math.abs(rand.gauss()) * size * 0.6
    const x = rand.float(0, size)
    const r = rand.float(3, 16)
    const g = ctx.createRadialGradient(x, y, 0, x, y, r)
    g.addColorStop(0, `rgba(112,62,32,${rand.float(0.15, 0.4)})`)
    g.addColorStop(1, 'rgba(112,62,32,0)')
    ctx.fillStyle = g
    ctx.fillRect(x - r, y - r, r * 2, r * 2)
  }
  dripsFrom(ctx, rand, rand.float(0, size), rand.float(0, size * 0.4), size * 0.2, size * 0.3, 0.12)
  speckleRect(ctx, rand, size, size, 2200, 0.07)
  return tex(canvas)
}

/**
 * A signboard with Cyrillic lettering, slightly worn. Transparent background;
 * mounted on a band box by the mesh builder. Returns texture + aspect.
 */
export function signTexture(rand: Rand, text: string, opts: { color?: string } = {}): { tex: THREE.Texture; aspect: number } {
  const h = 96
  const pad = 24
  const { ctx: measure } = canvasOf(8, 8)
  measure.font = `bold 64px 'Arial', sans-serif`
  const wText = measure.measureText(text.split('').join(' ')) // thin spacing
  const w = Math.ceil(wText.width * 1.15) + pad * 2

  const { canvas, ctx } = canvasOf(w, h)
  ctx.clearRect(0, 0, w, h)
  ctx.font = `bold 64px 'Arial', sans-serif`
  ctx.textBaseline = 'middle'
  const color = opts.color ?? '#ddd6c2'

  // individual letters with slight jitter — mounted-letter look
  let x = pad
  for (const ch of text) {
    const jy = rand.gauss() * 1.6
    const fade = rand.float(0.72, 0.98)
    ctx.save()
    ctx.globalAlpha = fade
    ctx.fillStyle = color
    // drop shadow first
    ctx.fillStyle = 'rgba(20,18,14,0.45)'
    ctx.fillText(ch, x + 2.5, h / 2 + jy + 2.5)
    ctx.fillStyle = color
    ctx.fillText(ch, x, h / 2 + jy)
    ctx.restore()
    x += ctx.measureText(ch).width * 1.12
  }

  const t = new THREE.CanvasTexture(canvas)
  t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 4
  return { tex: t, aspect: w / h }
}
