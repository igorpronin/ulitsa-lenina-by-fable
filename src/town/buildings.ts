import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { Rand } from '../core/rng'
import type { Lot, Rect, TownPlan } from './layout'
import { GROUND_Y } from './surfaces'
import {
  bitumenTexture,
  brickTexture,
  garageMetalTexture,
  panelTexture,
  ribbedPanelTexture,
  signTexture,
  stuccoTexture,
  zhbiTexture,
} from '../gfx/walls'
import { buildWindowsMesh, type Facing, type WindowSpot } from '../gfx/windows'
import { addMacroWear } from '../gfx/macro'

/**
 * Building generator. Consumes plan lots and produces the whole built town
 * as a handful of merged meshes (one per material bucket) + one windows mesh.
 *
 * Each archetype builder works in a local frame — building centered at the
 * origin, front facade facing -z — and an Emit helper transforms everything
 * into world space. Per-instance variation comes from per-lot forked rand
 * streams and per-vertex tint colors multiplied over near-grey textures.
 */

const FLOOR_H = 2.8

interface UvConf {
  ox: number
  oy: number
  oz: number
  ws: number
  fh: number
}

function tintGeometry(geo: THREE.BufferGeometry, color: THREE.Color): void {
  const count = geo.getAttribute('position').count
  const arr = new Float32Array(count * 3)
  for (let i = 0; i < count; i++) {
    arr[i * 3] = color.r
    arr[i * 3 + 1] = color.g
    arr[i * 3 + 2] = color.b
  }
  geo.setAttribute('color', new THREE.BufferAttribute(arr, 3))
}

/** Facade-aligned UVs: one texture tile per (ws × fh) facade cell. */
function remapWallUv(geo: THREE.BufferGeometry, conf: UvConf): void {
  const pos = geo.getAttribute('position')
  const nor = geo.getAttribute('normal')
  const uv = geo.getAttribute('uv')
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i)
    const y = pos.getY(i)
    const z = pos.getZ(i)
    const ny = nor.getY(i)
    const nx = nor.getX(i)
    if (Math.abs(ny) > 0.5) {
      uv.setXY(i, x / 2.5, z / 2.5)
    } else if (Math.abs(nx) > 0.5) {
      uv.setXY(i, (z - conf.oz) / conf.ws, (y - conf.oy) / conf.fh)
    } else {
      uv.setXY(i, (x - conf.ox) / conf.ws, (y - conf.oy) / conf.fh)
    }
  }
}

const WHITE = new THREE.Color(1, 1, 1)

class Emit {
  constructor(
    private readonly buckets: Map<string, THREE.BufferGeometry[]>,
    private readonly windows: WindowSpot[],
    private readonly matrix: THREE.Matrix4,
  ) {}

  /** Add an already-positioned world-space geometry (fences etc.). */
  pushRaw(bucket: string, geo: THREE.BufferGeometry): void {
    if (!geo.getAttribute('color')) tintGeometry(geo, WHITE)
    let arr = this.buckets.get(bucket)
    if (!arr) {
      arr = []
      this.buckets.set(bucket, arr)
    }
    arr.push(geo)
  }

  boxWorld(bucket: string, w: number, h: number, d: number, cx: number, cy: number, cz: number, tint: THREE.Color = WHITE): void {
    const geo = new THREE.BoxGeometry(w, h, d)
    geo.translate(cx, cy, cz)
    tintGeometry(geo, tint)
    this.pushRaw(bucket, geo)
  }

  private push(bucket: string, geo: THREE.BufferGeometry, tint: THREE.Color, uv?: UvConf): void {
    if (uv) remapWallUv(geo, uv)
    tintGeometry(geo, tint)
    geo.applyMatrix4(this.matrix)
    this.pushRaw(bucket, geo)
  }

  box(
    bucket: string,
    w: number,
    h: number,
    d: number,
    cx: number,
    cy: number,
    cz: number,
    tint: THREE.Color = WHITE,
    uv?: UvConf,
  ): void {
    const geo = new THREE.BoxGeometry(w, h, d)
    geo.translate(cx, cy, cz)
    this.push(bucket, geo, tint, uv ?? { ox: 0, oy: 0, oz: 0, ws: 2, fh: 2 })
  }

  cylinder(
    bucket: string,
    rTop: number,
    rBottom: number,
    h: number,
    cx: number,
    cy: number,
    cz: number,
    tint: THREE.Color = WHITE,
    segments = 10,
  ): void {
    const geo = new THREE.CylinderGeometry(rTop, rBottom, h, segments)
    geo.translate(cx, cy, cz)
    this.push(bucket, geo, tint)
  }

  /** Ground-contact shadow blob. */
  shadow(w: number, d: number, cx: number, cz: number): void {
    const geo = new THREE.PlaneGeometry(w, d)
    geo.rotateX(-Math.PI / 2)
    geo.translate(cx, 0.025, cz)
    this.push('contactShadow', geo, WHITE)
  }

  window(spot: WindowSpot): void {
    const p = new THREE.Vector3(spot.x, spot.y, spot.z).applyMatrix4(this.matrix)
    const n = facingVector(spot.facing).transformDirection(this.matrix)
    this.windows.push({ ...spot, x: p.x, y: p.y, z: p.z, facing: snapFacing(n) })
  }
}

function facingVector(f: Facing): THREE.Vector3 {
  switch (f) {
    case '+x':
      return new THREE.Vector3(1, 0, 0)
    case '-x':
      return new THREE.Vector3(-1, 0, 0)
    case '+z':
      return new THREE.Vector3(0, 0, 1)
    case '-z':
      return new THREE.Vector3(0, 0, -1)
  }
}

function snapFacing(v: THREE.Vector3): Facing {
  if (Math.abs(v.x) > Math.abs(v.z)) return v.x > 0 ? '+x' : '-x'
  return v.z > 0 ? '+z' : '-z'
}

// ---------------------------------------------------------------------------
// shared facade helpers
// ---------------------------------------------------------------------------

interface FacadeOpts {
  len: number
  depth: number
  floors: number
  fh: number
  plinth: number
  ws: number
  winW: number
  winH: number
  frameTone: number
  balconyCols: Set<number>
  staircaseCols: Set<number>
  litFraction: number
}

/** Column center x positions for a facade. */
function colXs(len: number, ws: number): { xs: number[]; ox: number } {
  const cols = Math.max(1, Math.floor((len - 0.9) / ws))
  const grid = cols * ws
  const ox = -grid / 2
  const xs: number[] = []
  for (let i = 0; i < cols; i++) xs.push(ox + (i + 0.5) * ws)
  return { xs, ox }
}

function emitFacadeWindows(e: Emit, r: Rand, o: FacadeOpts, side: '-z' | '+z'): void {
  const { xs } = colXs(o.len, o.ws)
  const z = side === '-z' ? -o.depth / 2 - 0.02 : o.depth / 2 + 0.02
  for (let c = 0; c < xs.length; c++) {
    const x = xs[c] ?? 0
    if (o.staircaseCols.has(c)) {
      // staircase windows sit between floors
      for (let f = 0; f < o.floors - 1; f++) {
        const y = o.plinth + (f + 1) * o.fh - 0.35
        e.window({ x, y, z, w: 0.95, h: 1.15, facing: side, lit: r.chance(o.litFraction * 0.5) ? 0.6 : 0, seed: r.float(0, 100), frameTone: o.frameTone })
      }
      continue
    }
    for (let f = 0; f < o.floors; f++) {
      const isBalcony = o.balconyCols.has(c) && f >= 1 && side === '-z'
      const lit = r.chance(o.litFraction) ? r.float(0.5, 0.85) : 0
      const seed = r.float(0, 100)
      const yMid = o.plinth + f * o.fh + 0.9 + o.winH / 2
      if (isBalcony) {
        // balcony door + narrower window pair
        e.window({ x: x + 0.45, y: yMid, z, w: o.winW * 0.72, h: o.winH, facing: side, lit, seed, frameTone: o.frameTone })
        e.window({ x: x - 0.55, y: o.plinth + f * o.fh + 1.075, z, w: 0.78, h: 2.05, facing: side, lit, seed: seed + 0.31, frameTone: o.frameTone })
      } else {
        e.window({ x, y: yMid, z, w: o.winW, h: o.winH, facing: side, lit, seed, frameTone: o.frameTone })
      }
    }
  }
}

function emitBalconies(e: Emit, r: Rand, o: FacadeOpts, wallTint: THREE.Color): void {
  const { xs } = colXs(o.len, o.ws)
  const zFront = -o.depth / 2
  const railTints = [new THREE.Color('#7d9694'), new THREE.Color('#8f8a76'), new THREE.Color('#7e8894'), new THREE.Color('#94867a')]
  for (const c of o.balconyCols) {
    const x = xs[c]
    if (x === undefined) continue
    const railTint = railTints[r.int(0, railTints.length)] ?? WHITE
    const glazed = r.chance(0.3)
    for (let f = 1; f < o.floors; f++) {
      const yBase = o.plinth + f * o.fh + 0.05
      const bw = 2.7
      const bd = 0.95
      const bz = zFront - bd / 2
      // slab
      e.box('balconySlab', bw, 0.12, bd, x, yBase, bz, wallTint)
      if (glazed) {
        // solid rail + glass above, up to near the ceiling
        e.box('railPanel', bw, 0.85, 0.05, x, yBase + 0.48, zFront - bd + 0.05, railTint)
        e.box('glass', bw, o.fh - 1.55, 0.03, x, yBase + 0.9 + (o.fh - 1.55) / 2, zFront - bd + 0.06)
        e.box('railPanel', 0.04, o.fh - 0.7, 0.04, x - bw / 2 + 0.02, yBase + (o.fh - 0.7) / 2, zFront - bd + 0.06, railTint)
        e.box('railPanel', 0.04, o.fh - 0.7, 0.04, x + bw / 2 - 0.02, yBase + (o.fh - 0.7) / 2, zFront - bd + 0.06, railTint)
        // side glass
        e.box('glass', 0.03, o.fh - 1.55, bd - 0.1, x - bw / 2 + 0.03, yBase + 0.9 + (o.fh - 1.55) / 2, bz, undefined)
        e.box('glass', 0.03, o.fh - 1.55, bd - 0.1, x + bw / 2 - 0.03, yBase + 0.9 + (o.fh - 1.55) / 2, bz)
        e.box('railPanel', 0.05, 0.85, bd - 0.05, x - bw / 2 + 0.03, yBase + 0.48, bz, railTint)
        e.box('railPanel', 0.05, 0.85, bd - 0.05, x + bw / 2 - 0.03, yBase + 0.48, bz, railTint)
      } else {
        // open balcony: flat-panel rail front + sides
        e.box('railPanel', bw, 0.88, 0.045, x, yBase + 0.5, zFront - bd + 0.05, railTint)
        e.box('railPanel', 0.045, 0.88, bd - 0.08, x - bw / 2 + 0.025, yBase + 0.5, bz, railTint)
        e.box('railPanel', 0.045, 0.88, bd - 0.08, x + bw / 2 - 0.025, yBase + 0.5, bz, railTint)
      }
    }
  }
}

function emitRoof(e: Emit, o: { len: number; depth: number; top: number }, wallTint: THREE.Color): void {
  e.box('roof', o.len + 0.15, 0.22, o.depth + 0.15, 0, o.top + 0.11, 0)
  const ph = 0.5
  const t = 0.13
  e.box('roof', o.len + 0.15, ph, t, 0, o.top + 0.22 + ph / 2, -(o.depth + 0.15) / 2 + t / 2, wallTint)
  e.box('roof', o.len + 0.15, ph, t, 0, o.top + 0.22 + ph / 2, (o.depth + 0.15) / 2 - t / 2, wallTint)
  e.box('roof', t, ph, o.depth + 0.15, -(o.len + 0.15) / 2 + t / 2, o.top + 0.22 + ph / 2, 0, wallTint)
  e.box('roof', t, ph, o.depth + 0.15, (o.len + 0.15) / 2 - t / 2, o.top + 0.22 + ph / 2, 0, wallTint)
}

function emitEntrances(e: Emit, r: Rand, o: FacadeOpts): Set<number> {
  const { xs } = colXs(o.len, o.ws)
  const staircase = new Set<number>()
  const zBack = o.depth / 2
  const count = Math.max(1, Math.round(xs.length / 3))
  for (let i = 0; i < count; i++) {
    const idx = Math.min(xs.length - 1, Math.max(0, Math.round(((i + 0.5) / count) * xs.length - 0.5)))
    staircase.add(idx)
    const x = xs[idx] ?? 0
    const doorTint = r.chance(0.5) ? new THREE.Color('#5c4d3d') : new THREE.Color('#55605b')
    e.box('door', 1.05, 2.15, 0.12, x, 1.075, zBack + 0.04, doorTint)
    // canopy + posts
    e.box('balconySlab', 1.9, 0.1, 1.25, x, 2.45, zBack + 0.55, new THREE.Color('#9a978c'))
    e.box('railPanel', 0.06, 2.4, 0.06, x - 0.85, 1.2, zBack + 1.05, new THREE.Color('#6a675e'))
    e.box('railPanel', 0.06, 2.4, 0.06, x + 0.85, 1.2, zBack + 1.05, new THREE.Color('#6a675e'))
    // steps
    e.box('plinth', 1.7, 0.14, 0.9, x, 0.07, zBack + 0.45)
    e.box('plinth', 1.7, 0.14, 0.5, x, 0.21, zBack + 0.25)
  }
  return staircase
}

// ---------------------------------------------------------------------------
// archetypes
// ---------------------------------------------------------------------------

const KHRUSH_TINTS = ['#d8d2c4', '#dbcfb2', '#c9d1c6', '#d6c6bb', '#d0d0cd']
const BREZH_TINTS = ['#d5d3ca', '#cdd3d1', '#d9d0bd', '#d3cdc4']

function buildKhrushchyovka(e: Emit, r: Rand, len: number, litFraction: number): void {
  const floors = r.pick([5, 5, 5, 4, 4, 3] as const)
  const fh = FLOOR_H
  const plinth = 0.55
  const ws = r.float(3.05, 3.35)
  const depth = r.float(11, 12)
  const H = plinth + floors * fh
  const tint = new THREE.Color(r.pick(KHRUSH_TINTS))
  const bucket = r.chance(0.6) ? 'wallPanelA' : 'wallPanelB'

  const { xs, ox } = colXs(len, ws)
  const uv: UvConf = { ox, oy: plinth, oz: -depth / 2, ws, fh }

  e.box(bucket, len, H, depth, 0, H / 2, 0, tint, uv)
  e.box('plinth', len + 0.12, plinth + 0.05, depth + 0.12, 0, (plinth + 0.05) / 2, 0)
  emitRoof(e, { len, depth, top: H }, tint)

  const staircaseCols = emitEntrances(e, r, {
    len, depth, floors, fh, plinth, ws, winW: 1.35, winH: 1.5,
    frameTone: r.float(0.45, 0.75), balconyCols: new Set(), staircaseCols: new Set(), litFraction,
  })

  const balconyCols = new Set<number>()
  for (let c = 0; c < xs.length; c++) {
    if (!staircaseCols.has(c) && r.chance(0.45)) balconyCols.add(c)
  }

  const opts: FacadeOpts = {
    len, depth, floors, fh, plinth, ws,
    winW: r.float(1.25, 1.4), winH: r.float(1.42, 1.55),
    frameTone: r.float(0.45, 0.75),
    balconyCols, staircaseCols, litFraction,
  }
  emitFacadeWindows(e, r, opts, '-z')
  emitFacadeWindows(e, r, { ...opts, balconyCols: new Set() }, '+z')
  emitBalconies(e, r, opts, tint)

  // occasionally a pair of small gable windows per floor
  if (r.chance(0.3)) {
    for (let f = 0; f < floors; f++) {
      const y = plinth + f * fh + 1.65
      e.window({ x: -len / 2 - 0.02, y, z: 0, w: 0.9, h: 1.1, facing: '-x', lit: r.chance(litFraction * 0.6) ? 0.7 : 0, seed: r.float(0, 100), frameTone: opts.frameTone })
    }
  }

  e.shadow(len + 4, depth + 4, 0, 0)
}

function buildBrezhnevka(e: Emit, r: Rand, len: number, litFraction: number): void {
  const floors = r.pick([9, 9, 8, 7] as const)
  const fh = FLOOR_H
  const plinth = 0.85
  const ws = r.float(3.15, 3.45)
  const depth = r.float(12, 13.5)
  const H = plinth + floors * fh
  const tint = new THREE.Color(r.pick(BREZH_TINTS))

  const { xs, ox } = colXs(len, ws)
  const uv: UvConf = { ox, oy: plinth, oz: -depth / 2, ws, fh }

  e.box('wallRibbed', len, H, depth, 0, H / 2, 0, tint, uv)
  e.box('plinth', len + 0.12, plinth + 0.05, depth + 0.12, 0, (plinth + 0.05) / 2, 0)
  emitRoof(e, { len, depth, top: H }, tint)
  // elevator machine room + vents
  e.box('roof', 3.2, 2.3, 2.6, r.float(-len / 4, len / 4), H + 0.22 + 1.15, 0, tint)

  const staircaseCols = emitEntrances(e, r, {
    len, depth, floors, fh, plinth, ws, winW: 1.35, winH: 1.5,
    frameTone: 0.55, balconyCols: new Set(), staircaseCols: new Set(), litFraction,
  })

  const balconyCols = new Set<number>()
  for (let c = 0; c < xs.length; c++) {
    if (!staircaseCols.has(c) && r.chance(0.55)) balconyCols.add(c)
  }

  const opts: FacadeOpts = {
    len, depth, floors, fh, plinth, ws,
    winW: r.float(1.3, 1.45), winH: r.float(1.45, 1.55),
    frameTone: r.float(0.4, 0.65),
    balconyCols, staircaseCols, litFraction,
  }
  emitFacadeWindows(e, r, opts, '-z')
  emitFacadeWindows(e, r, { ...opts, balconyCols: new Set() }, '+z')
  emitBalconies(e, r, opts, tint)
  e.shadow(len + 5, depth + 5, 0, 0)
}

function buildAdmin(e: Emit, r: Rand, len: number, litFraction: number): void {
  const floors = r.pick([2, 3] as const)
  const fh = 3.6
  const plinth = 0.7
  const ws = r.float(3.6, 4.0)
  const depth = 13
  const H = plinth + floors * fh
  const tint = new THREE.Color(r.chance(0.6) ? '#c9b284' : '#cec6a6') // faded ochre / pale stone
  const white = new THREE.Color('#e2ddd0')

  const { ox } = colXs(len, ws)
  const uv: UvConf = { ox, oy: plinth, oz: -depth / 2, ws, fh }

  e.box('wallStucco', len, H, depth, 0, H / 2, 0, tint, uv)
  e.box('plinth', len + 0.14, plinth + 0.05, depth + 0.14, 0, (plinth + 0.05) / 2, 0)
  emitRoof(e, { len, depth, top: H }, tint)

  const opts: FacadeOpts = {
    len, depth, floors, fh, plinth, ws,
    winW: 1.5, winH: 2.2,
    frameTone: 0.92,
    balconyCols: new Set(), staircaseCols: new Set(), litFraction: litFraction * 1.6,
  }
  emitFacadeWindows(e, r, opts, '-z')
  emitFacadeWindows(e, r, opts, '+z')

  // portico: columns + entablature + steps + doors
  const zFront = -depth / 2
  const cols = r.pick([4, 6] as const)
  const porticoW = Math.min(len * 0.55, cols * 2.6)
  const colH = H - 1.1
  for (let i = 0; i < cols; i++) {
    const x = -porticoW / 2 + (i + 0.5) * (porticoW / cols)
    e.cylinder('column', 0.32, 0.38, colH, x, plinth + colH / 2, zFront - 2.2, white, 12)
  }
  e.box('column', porticoW + 1.2, 0.85, 3.2, 0, plinth + colH + 0.42, zFront - 1.3, white)
  // steps up to the door
  e.box('plinth', porticoW + 1.6, 0.5, 4.2, 0, 0.25, zFront - 1.6)
  e.box('plinth', porticoW + 0.8, 0.3, 3.4, 0, 0.55, zFront - 1.2)
  // double doors
  const doorTint = new THREE.Color('#514536')
  e.box('door', 1.1, 2.6, 0.12, -0.6, plinth + 1.3 + 0.2, zFront + 0.04, doorTint)
  e.box('door', 1.1, 2.6, 0.12, 0.6, plinth + 1.3 + 0.2, zFront + 0.04, doorTint)
  // flagpole on the roof
  e.cylinder('railPanel', 0.035, 0.05, 5, 0, H + 2.7, 0, new THREE.Color('#8a8a84'), 6)

  e.shadow(len + 5, depth + 7, 0, -1)
}

const SHOP_SIGNS = ['ГАСТРОНОМ', 'ПРОДУКТЫ', 'УНИВЕРМАГ', 'КНИГИ', 'АПТЕКА', 'ПОЧТА', 'КУЛИНАРИЯ']

function buildShop(e: Emit, r: Rand, len: number, litFraction: number, signQuads: SignRequest[]): void {
  const h = r.float(4.0, 4.6)
  const depth = r.float(9, 11)
  const tint = new THREE.Color(r.chance(0.5) ? '#d3ccb8' : '#ccd0c6')
  const uv: UvConf = { ox: 0, oy: 0, oz: -depth / 2, ws: 3.2, fh: h }

  e.box('wallStucco', len, h, depth, 0, h / 2, 0, tint, uv)
  e.box('plinth', len + 0.12, 0.45, depth + 0.12, 0, 0.22, 0)
  emitRoof(e, { len, depth, top: h }, tint)

  // display windows across the front
  const zFront = -depth / 2 - 0.02
  const n = Math.max(2, Math.floor((len - 2.5) / 3.0))
  const grid = len - 2.4
  const doorSlot = Math.floor(n / 2)
  for (let i = 0; i < n; i++) {
    const x = -grid / 2 + ((i + 0.5) / n) * grid
    if (i === doorSlot) {
      e.box('door', 1.5, 2.5, 0.12, x, 1.25, zFront + 0.02, new THREE.Color('#524a3e'))
      e.window({ x, y: 3.15, z: zFront, w: 1.5, h: 0.75, facing: '-z', lit: 0, seed: r.float(0, 100), frameTone: 0.7 })
      continue
    }
    e.window({
      x, y: 1.15 + 1.05, z: zFront, w: grid / n - 0.55, h: 2.1, facing: '-z',
      lit: r.chance(litFraction * 2) ? 0.5 : 0, seed: r.float(0, 100), frameTone: 0.7,
    })
  }

  // sign band above the windows
  const text = r.pick(SHOP_SIGNS)
  e.box('signBand', len * 0.98, 0.95, 0.18, 0, h - 0.62, zFront - 0.05, new THREE.Color('#443f38'))
  signQuads.push({ text, width: Math.min(len * 0.8, text.length * 0.72), cx: 0, cy: h - 0.62, cz: zFront - 0.16 })

  // back door
  e.box('door', 1.2, 2.2, 0.12, r.float(-len / 4, len / 4), 1.1, depth / 2 + 0.04, new THREE.Color('#55503f'))
  e.shadow(len + 4, depth + 4, 0, 0)
}

function buildBrickHouse(e: Emit, r: Rand, len: number, litFraction: number): void {
  const floors = 2
  const fh = 3.15
  const plinth = 0.6
  const ws = r.float(3.3, 3.6)
  const depth = r.float(10, 11.5)
  const H = plinth + floors * fh
  const tint = new THREE.Color(r.chance(0.7) ? '#d8cdc2' : '#cfd2c9')

  const { ox } = colXs(len, ws)
  const uv: UvConf = { ox, oy: plinth, oz: -depth / 2, ws, fh }
  e.box('wallBrick', len, H, depth, 0, H / 2, 0, tint, uv)
  e.box('plinth', len + 0.12, plinth + 0.05, depth + 0.12, 0, (plinth + 0.05) / 2, 0)
  emitRoof(e, { len, depth, top: H }, tint)
  if (r.chance(0.6)) e.box('wallBrick', 0.8, 1.3, 0.8, r.float(-len / 3, len / 3), H + 0.8, r.float(-depth / 4, depth / 4), tint, uv)

  const opts: FacadeOpts = {
    len, depth, floors, fh, plinth, ws,
    winW: 1.25, winH: 1.85,
    frameTone: r.float(0.6, 0.85),
    balconyCols: new Set(), staircaseCols: new Set(), litFraction,
  }
  emitFacadeWindows(e, r, opts, '-z')
  emitFacadeWindows(e, r, opts, '+z')
  // door on the front for these small houses
  e.box('door', 1.1, 2.2, 0.12, 0, 1.1 + plinth * 0.5, -depth / 2 - 0.02, new THREE.Color('#4e4337'))
  e.shadow(len + 4, depth + 4, 0, 0)
}

const GARAGE_TINTS = ['#77816d', '#6d7a80', '#8a8578', '#84756a', '#7d7d78', '#6f6f66']

function buildGarageRow(e: Emit, r: Rand, len: number): void {
  const unitW = 3.4
  const depth = 5.8
  const count = Math.max(2, Math.floor(len / unitW))
  const rowW = count * unitW
  for (let i = 0; i < count; i++) {
    const x = -rowW / 2 + (i + 0.5) * unitW
    const h = 2.35 + r.gauss() * 0.06
    const tint = new THREE.Color(r.pick(GARAGE_TINTS))
    e.box('garage', unitW - 0.12, h, depth, x, h / 2, 0, tint)
    // lid with a small overhang
    e.box('garage', unitW - 0.02, 0.09, depth + 0.25, x, h + 0.045, 0, tint.clone().multiplyScalar(0.85))
    // door: slightly recessed, darker
    e.box('garageDoor', unitW - 0.75, h - 0.5, 0.06, x, (h - 0.3) / 2, -depth / 2 - 0.01, tint.clone().multiplyScalar(0.8))
  }
  e.shadow(rowW + 3, depth + 3, 0, 0)
}

// ---------------------------------------------------------------------------
// fences
// ---------------------------------------------------------------------------

function emitZhbiRun(e: Emit, r: Rand, from: [number, number], to: [number, number]): void {
  const dx = to[0] - from[0]
  const dz = to[1] - from[1]
  const length = Math.hypot(dx, dz)
  const panelW = 2.5
  const n = Math.floor(length / panelW)
  if (n < 1) return
  const ux = dx / length
  const uz = dz / length
  for (let i = 0; i < n; i++) {
    const cx = from[0] + ux * (i + 0.5) * panelW
    const cz = from[1] + uz * (i + 0.5) * panelW
    const lean = r.gauss() * 0.012
    const geoTint = new THREE.Color('#d8d5cb').multiplyScalar(r.float(0.9, 1.05))
    const geo = new THREE.BoxGeometry(panelW - 0.06, 2.0, 0.11)
    geo.rotateZ(lean)
    geo.rotateY(Math.atan2(-uz, ux) + (r.gauss() * 0.5 * Math.PI) / 180)
    geo.translate(cx, 1.05, cz)
    tintGeometry(geo, geoTint)
    e.pushRaw('zhbi', geo)
    // post
    e.boxWorld('plinth', 0.22, 2.25, 0.22, from[0] + ux * i * panelW, 1.1, from[1] + uz * i * panelW)
  }
  e.boxWorld('plinth', 0.22, 2.25, 0.22, from[0] + ux * n * panelW, 1.1, from[1] + uz * n * panelW)
}

interface SignRequest {
  text: string
  width: number
  cx: number
  cy: number
  cz: number
}

// ---------------------------------------------------------------------------
// orchestration
// ---------------------------------------------------------------------------

export interface BuildingsResult {
  group: THREE.Group
  colliders: Rect[]
  stats: { buildings: number; archetypes: number; windows: number }
}

interface Placement {
  lot: Lot
  kind: 'khrushchyovka' | 'brezhnevka' | 'admin' | 'shop' | 'brick' | 'garages'
}

function lotFaceLength(lot: Lot): number {
  return lot.facing === 'n' || lot.facing === 's' ? lot.rect.w : lot.rect.d
}

export function buildBuildings(plan: TownPlan, rand: Rand, litFraction: number): BuildingsResult {
  const buckets = new Map<string, THREE.BufferGeometry[]>()
  const windows: WindowSpot[] = []
  const colliders: Rect[] = []
  const signRequests: Array<SignRequest & { matrix: THREE.Matrix4 }> = []

  // --- decide placements ---
  const placements: Placement[] = []
  let adminPlaced = false
  let shopBudget = 3

  // sort lots: lenin-facing near square first, so the admin lands across the square
  const buildingLots: Lot[] = []
  for (const b of plan.blocks) for (const lot of b.lots) if (lot.kind === 'building' || lot.kind === 'garages') buildingLots.push(lot)

  const lenin = plan.leninRoad
  const sq = plan.square
  const lotDist = (lot: Lot): number => {
    const cx = lot.rect.x + lot.rect.w / 2
    const cz = lot.rect.z + lot.rect.d / 2
    if (!sq) return Math.hypot(cx, cz)
    return Math.hypot(cx - (sq.x + sq.w / 2), cz - (sq.z + sq.d / 2))
  }
  const facesLenin = (lot: Lot): boolean => {
    if (!lenin) return false
    const r = lot.rect
    const facesEwRoad = lot.facing === 'n' || lot.facing === 's'
    if ((lenin.axis === 'ew') !== facesEwRoad) return false
    const edge = lot.facing === 'n' ? r.z : lot.facing === 's' ? r.z + r.d : lot.facing === 'w' ? r.x : r.x + r.w
    // lot street edge sits at lenin.center ± (halfWidth + sidewalk) when facing it
    return Math.abs(Math.abs(edge - lenin.center) - (lenin.halfWidth + lenin.sidewalk)) < 3
  }

  buildingLots.sort((a, b) => lotDist(a) - lotDist(b))

  for (const lot of buildingLots) {
    const r = rand.fork(`assign-${lot.blockId}-${Math.round(lot.rect.x)}-${Math.round(lot.rect.z)}`)
    const face = lotFaceLength(lot)
    if (lot.kind === 'garages') {
      placements.push({ lot, kind: 'garages' })
      continue
    }
    const onLenin = facesLenin(lot)
    if (!adminPlaced && onLenin && face >= 24 && lotDist(lot) < 90) {
      placements.push({ lot, kind: 'admin' })
      adminPlaced = true
      continue
    }
    if (shopBudget > 0 && onLenin && face >= 16 && r.chance(0.3)) {
      placements.push({ lot, kind: 'shop' })
      shopBudget--
      continue
    }
    if (r.chance(0.06)) continue // the occasional empty lot
    if (onLenin && face >= 26 && r.chance(0.4)) {
      placements.push({ lot, kind: 'brezhnevka' })
    } else if (face < 21 && r.chance(0.45)) {
      const brick = r.chance(0.55) || shopBudget <= 0
      placements.push({ lot, kind: brick ? 'brick' : 'shop' })
      if (!brick) shopBudget--
    } else if (face >= 40 && r.chance(0.18)) {
      placements.push({ lot, kind: 'brezhnevka' })
    } else {
      placements.push({ lot, kind: 'khrushchyovka' })
    }
  }

  // --- build each placement in its local frame ---
  const kindsSeen = new Set<string>()
  let buildingCount = 0

  for (const p of placements) {
    const r = rand.fork(`bld-${p.lot.blockId}-${Math.round(p.lot.rect.x)}-${Math.round(p.lot.rect.z)}`)
    const face = lotFaceLength(p.lot)
    const depthAvail = p.lot.facing === 'n' || p.lot.facing === 's' ? p.lot.rect.d : p.lot.rect.w

    const maxLen = face - 1.6
    let len = maxLen
    let depth = 12
    let setback = r.float(1, 3)

    switch (p.kind) {
      case 'khrushchyovka':
        len = Math.min(maxLen, r.float(24, 42))
        depth = 11.5
        break
      case 'brezhnevka':
        len = Math.min(maxLen, r.float(26, 44))
        depth = 13
        break
      case 'admin':
        len = Math.min(maxLen, 30)
        depth = 13
        setback = 4.5
        break
      case 'shop':
        len = Math.min(maxLen, r.float(14, 22))
        depth = 10
        setback = r.float(0.5, 1.5)
        break
      case 'brick':
        len = Math.min(maxLen, r.float(12, 18))
        depth = 10.5
        break
      case 'garages':
        len = maxLen
        depth = 5.8
        setback = Math.max(1, depthAvail - 7)
        break
    }
    if (len < 10 && p.kind !== 'garages') continue
    if (depth > depthAvail - 1) depth = depthAvail - 1
    if (depth < 8 && p.kind !== 'garages') continue

    // world transform
    const rect = p.lot.rect
    let yaw = 0
    let cx = 0
    let cz = 0
    switch (p.lot.facing) {
      case 'n':
        yaw = 0
        cx = rect.x + rect.w / 2
        cz = rect.z + setback + depth / 2
        break
      case 's':
        yaw = Math.PI
        cx = rect.x + rect.w / 2
        cz = rect.z + rect.d - setback - depth / 2
        break
      case 'w':
        yaw = Math.PI / 2
        cx = rect.x + setback + depth / 2
        cz = rect.z + rect.d / 2
        break
      case 'e':
        yaw = -Math.PI / 2
        cx = rect.x + rect.w - setback - depth / 2
        cz = rect.z + rect.d / 2
        break
    }
    const matrix = new THREE.Matrix4().makeTranslation(cx, GROUND_Y, cz).multiply(new THREE.Matrix4().makeRotationY(yaw))
    const e = new Emit(buckets, windows, matrix)

    const signs: SignRequest[] = []
    switch (p.kind) {
      case 'khrushchyovka':
        buildKhrushchyovka(e, r, len, litFraction)
        break
      case 'brezhnevka':
        buildBrezhnevka(e, r, len, litFraction)
        break
      case 'admin':
        buildAdmin(e, r, len, litFraction)
        break
      case 'shop':
        buildShop(e, r, len, litFraction, signs)
        break
      case 'brick':
        buildBrickHouse(e, r, len, litFraction)
        break
      case 'garages':
        buildGarageRow(e, r, len)
        break
    }
    for (const s of signs) signRequests.push({ ...s, matrix })

    kindsSeen.add(p.kind)
    buildingCount++

    // collider (axis-aligned; yaw is a multiple of 90°)
    const horiz = p.lot.facing === 'n' || p.lot.facing === 's'
    const fw = horiz ? len : depth
    const fd = horiz ? depth : len
    colliders.push({ x: cx - fw / 2, z: cz - fd / 2, w: fw, d: fd })
  }

  // --- fences: around garages lots and some parks/courtyards ---
  {
    const fr = rand.fork('fences')
    const eWorld = new Emit(buckets, windows, new THREE.Matrix4())
    for (const b of plan.blocks) {
      for (const lot of b.lots) {
        if (lot.kind === 'garages' && fr.chance(0.8)) {
          const r0 = lot.rect
          // fence the three non-street sides
          const runs: Array<[[number, number], [number, number]]> = []
          if (lot.facing !== 'n') runs.push([[r0.x, r0.z], [r0.x + r0.w, r0.z]])
          if (lot.facing !== 's') runs.push([[r0.x, r0.z + r0.d], [r0.x + r0.w, r0.z + r0.d]])
          if (lot.facing !== 'w') runs.push([[r0.x, r0.z], [r0.x, r0.z + r0.d]])
          if (lot.facing !== 'e') runs.push([[r0.x + r0.w, r0.z], [r0.x + r0.w, r0.z + r0.d]])
          for (const [a, bb] of runs) emitZhbiRun(eWorld, fr, a, bb)
        }
        if (lot.kind === 'park' && fr.chance(0.5)) {
          const r0 = lot.rect
          emitZhbiRun(eWorld, fr, [r0.x, r0.z], [r0.x + r0.w, r0.z])
        }
      }
    }
  }

  // --- materials + merge ---
  const texRand = rand.fork('walltex')
  const group = new THREE.Group()

  const materials: Record<string, THREE.Material> = {
    wallPanelA: wallMat(panelTexture(texRand.fork('panelA'), '#a49e92')),
    wallPanelB: wallMat(panelTexture(texRand.fork('panelB'), '#9aa09b')),
    wallRibbed: wallMat(ribbedPanelTexture(texRand.fork('ribbed'), '#a8a59b')),
    wallStucco: wallMat(stuccoTexture(texRand.fork('stucco'), '#b3ac9b')),
    wallBrick: wallMat(brickTexture(texRand.fork('brick'))),
    plinth: new THREE.MeshLambertMaterial({ color: '#6a675f', vertexColors: true }),
    roof: new THREE.MeshLambertMaterial({ map: bitumenTexture(texRand.fork('bitumen')), vertexColors: true }),
    balconySlab: new THREE.MeshLambertMaterial({ color: '#a8a49a', vertexColors: true }),
    railPanel: new THREE.MeshLambertMaterial({ color: '#ffffff', vertexColors: true }),
    glass: new THREE.MeshLambertMaterial({ color: '#9fb0b4', transparent: true, opacity: 0.38, depthWrite: false }),
    door: new THREE.MeshLambertMaterial({ color: '#ffffff', vertexColors: true }),
    column: new THREE.MeshLambertMaterial({ color: '#ffffff', vertexColors: true }),
    signBand: new THREE.MeshLambertMaterial({ color: '#ffffff', vertexColors: true }),
    garage: new THREE.MeshLambertMaterial({ map: garageMetalTexture(texRand.fork('garage')), vertexColors: true }),
    garageDoor: new THREE.MeshLambertMaterial({ color: '#ffffff', vertexColors: true }),
    zhbi: new THREE.MeshLambertMaterial({ map: zhbiTexture(texRand.fork('zhbi')), vertexColors: true }),
    contactShadow: new THREE.MeshBasicMaterial({
      map: contactShadowTexture(),
      transparent: true,
      depthWrite: false,
      color: '#000000',
    }),
  }
  addMacroWear(materials['wallPanelA'] as THREE.Material, { scale: 0.09, amount: 0.22 })
  addMacroWear(materials['wallPanelB'] as THREE.Material, { scale: 0.09, amount: 0.22 })
  addMacroWear(materials['wallRibbed'] as THREE.Material, { scale: 0.09, amount: 0.2 })
  addMacroWear(materials['wallStucco'] as THREE.Material, { scale: 0.11, amount: 0.26 })

  for (const [name, geoms] of buckets) {
    const merged = mergeGeometries(geoms)
    if (!merged) continue
    for (const g of geoms) g.dispose()
    const mat = materials[name]
    if (!mat) continue
    const mesh = new THREE.Mesh(merged, mat)
    if (name === 'contactShadow') mesh.renderOrder = 2
    group.add(mesh)
  }

  // windows
  if (windows.length > 0) group.add(buildWindowsMesh(windows))

  // signs — one quad per sign text instance
  const signRand = rand.fork('signs')
  for (const s of signRequests) {
    const { tex, aspect } = signTexture(signRand.fork(s.text + s.cx), s.text)
    const h = s.width / aspect
    const geo = new THREE.PlaneGeometry(s.width, h)
    geo.rotateY(Math.PI) // face -z in local frame
    geo.translate(s.cx, s.cy, s.cz)
    geo.applyMatrix4(s.matrix)
    const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, side: THREE.DoubleSide })
    group.add(new THREE.Mesh(geo, mat))
  }

  return {
    group,
    colliders,
    stats: { buildings: buildingCount, archetypes: kindsSeen.size + 1 /* + zhbi fences */, windows: windows.length },
  }
}

function wallMat(map: THREE.Texture): THREE.MeshLambertMaterial {
  return new THREE.MeshLambertMaterial({ map, vertexColors: true })
}

let cachedShadowTex: THREE.Texture | null = null
function contactShadowTexture(): THREE.Texture {
  if (cachedShadowTex) return cachedShadowTex
  const canvas = document.createElement('canvas')
  canvas.width = 128
  canvas.height = 128
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('2d canvas unavailable')
  const g = ctx.createRadialGradient(64, 64, 10, 64, 64, 64)
  g.addColorStop(0, 'rgba(255,255,255,0.42)')
  g.addColorStop(0.7, 'rgba(255,255,255,0.25)')
  g.addColorStop(1, 'rgba(255,255,255,0)')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, 128, 128)
  cachedShadowTex = new THREE.CanvasTexture(canvas)
  return cachedShadowTex
}
