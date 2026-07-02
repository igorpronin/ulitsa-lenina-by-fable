import * as THREE from 'three'
import { Rand } from '../core/rng'
import type { Rect, Road, TownPlan } from './layout'
import type { BuildingsResult } from './buildings'
import { GROUND_Y, ROAD_Y, SIDEWALK_Y } from './surfaces'
import { Emit, buildBuckets, tintGeometry, WHITE } from './emit'
import { addMacroWear } from '../gfx/macro'
import { Wind, addWindAttribute } from '../gfx/wind'
import { signTexture } from '../gfx/walls'
import { BANNER_TEXTS, bannerTexture, carpetTexture, honorBoardTexture, mosaicTexture } from '../gfx/propart'

/**
 * Street furniture and props. Same bucket/merge architecture as buildings.
 * Placement is driven by the town plan: lamps and poles follow roads, the
 * playground sits in courtyards, the statue on the square, cars at curbs.
 *
 * Wires and laundry get their wind animation in Phase 5 — geometry for them
 * is built here with a per-vertex sway attribute (aSway: amplitude) so the
 * wind shader can pick them up.
 */

export interface PropsResult {
  group: THREE.Group
  colliders: Rect[]
  stats: { types: number; count: number }
  /** points of interest for composed bookmarks */
  poi: Record<string, { x: number; z: number }>
}

// muted paint palette for metal props
const PAINT = {
  green: new THREE.Color('#5e7060'),
  cyan: new THREE.Color('#5f8285'),
  blue: new THREE.Color('#5a6b7d'),
  yellow: new THREE.Color('#a3915c'),
  red: new THREE.Color('#8d5148'),
  grey: new THREE.Color('#7e807b'),
  silver: new THREE.Color('#93989b'),
  rust: new THREE.Color('#71564a'),
}

const CONCRETE = new THREE.Color('#a5a299')
const WOOD = new THREE.Color('#8a7458')

// ---------------------------------------------------------------------------
// individual prop builders (local frame, front faces -z)
// ---------------------------------------------------------------------------

function buildLamppost(e: Emit, r: Rand): void {
  const h = r.float(7.5, 8.5)
  const lean = r.gauss() * 0.012
  const grey = CONCRETE.clone().multiplyScalar(r.float(0.85, 1.0))
  // tapered concrete pole, slight lean
  const pole = new THREE.CylinderGeometry(0.09, 0.17, h, 8)
  pole.rotateZ(lean)
  pole.translate(0, h / 2, 0)
  e.local('concrete', pole, grey)
  // arm arcs over the road (-z direction)
  e.boxTilt('paintMetal', 0.07, 0.07, 1.9, 0, h - 0.25, -0.8, 'x', -0.35, PAINT.grey)
  // lamp head
  e.box('paintMetal', 0.16, 0.12, 0.55, 0, h + 0.06, -1.72, PAINT.grey)
  e.box('lampGlass', 0.12, 0.06, 0.4, 0, h - 0.01, -1.72, WHITE)
}

function buildTelePole(e: Emit, r: Rand): { top: number } {
  const h = r.float(6.2, 7.0)
  const lean = r.gauss() * 0.02
  const wood = new THREE.Color('#6b5f4e').multiplyScalar(r.float(0.85, 1.05))
  const pole = new THREE.CylinderGeometry(0.08, 0.13, h, 7)
  pole.rotateZ(lean)
  pole.rotateX(r.gauss() * 0.015)
  pole.translate(0, h / 2, 0)
  e.local('wood', pole, wood)
  // crossarms with insulator pegs
  for (let i = 0; i < 2; i++) {
    const y = h - 0.35 - i * 0.55
    e.box('wood', 1.1, 0.07, 0.07, 0, y, 0, wood)
    e.box('paintMetal', 0.04, 0.12, 0.04, -0.45, y + 0.09, 0, WHITE)
    e.box('paintMetal', 0.04, 0.12, 0.04, 0.45, y + 0.09, 0, WHITE)
  }
  return { top: h - 0.3 }
}

function buildBench(e: Emit, r: Rand): void {
  const paint = r.chance(0.6) ? PAINT.green : PAINT.blue
  const woodTint = WOOD.clone().multiplyScalar(r.float(0.8, 1.05))
  // side frames
  e.box('paintMetal', 0.08, 0.45, 0.5, -0.75, 0.225, 0, paint)
  e.box('paintMetal', 0.08, 0.45, 0.5, 0.75, 0.225, 0, paint)
  // seat slats (one sometimes missing)
  const slats = 3
  for (let i = 0; i < slats; i++) {
    if (r.chance(0.12)) continue
    e.box('wood', 1.7, 0.045, 0.13, 0, 0.46, -0.17 + i * 0.17, woodTint.clone().multiplyScalar(r.float(0.9, 1.1)))
  }
  // backrest
  if (r.chance(0.75)) {
    e.boxTilt('paintMetal', 0.06, 0.5, 0.06, -0.75, 0.7, 0.22, 'x', 0.25, paint)
    e.boxTilt('paintMetal', 0.06, 0.5, 0.06, 0.75, 0.7, 0.22, 'x', 0.25, paint)
    for (let i = 0; i < 2; i++) {
      if (r.chance(0.15)) continue
      e.boxTilt('wood', 1.7, 0.13, 0.04, 0, 0.78 + i * 0.16, 0.26 + i * 0.04, 'x', 0.25, woodTint)
    }
  }
}

function buildUrn(e: Emit, r: Rand): void {
  const grey = CONCRETE.clone().multiplyScalar(r.float(0.75, 0.95))
  e.cylinder('concrete', 0.26, 0.2, 0.55, 0, 0.28, 0, grey, 10)
  e.cylinder('dark', 0.2, 0.16, 0.1, 0, 0.58, 0, WHITE, 10)
}

function buildKiosk(e: Emit, r: Rand, signs: SignQuad[]): void {
  const w = 2.6
  const d = 2.1
  const h = 2.55
  const paint = r.pick([PAINT.cyan, PAINT.green, PAINT.blue])
  e.box('paintMetal', w, h - 0.35, d, 0, (h - 0.35) / 2 + 0.15, 0, paint)
  e.box('concrete', w + 0.15, 0.16, d + 0.15, 0, 0.08, 0)
  // roof overhang
  e.box('dark', w + 0.3, 0.12, d + 0.3, 0, h - 0.14, 0, WHITE)
  // front window + counter
  e.quad('kioskGlass', w - 0.8, 1.0, 0, 1.45, -d / 2 - 0.01, '-z', WHITE)
  e.box('wood', w - 0.7, 0.08, 0.25, 0, 0.95, -d / 2 - 0.1, WOOD)
  const text = r.pick(['СОЮЗПЕЧАТЬ', 'МОРОЖЕНОЕ', 'ПИВО–ВОДЫ', 'ТАБАК'] as const)
  signs.push({ text, width: Math.min(w * 0.85, text.length * 0.22), x: 0, y: h - 0.32, z: -d / 2 - 0.16 })
  e.shadow(w + 1.2, d + 1.2, 0, 0)
}

function buildCar(e: Emit, r: Rand): void {
  // boxy zhiguli-esque sedan
  const tint = r.pick([
    new THREE.Color('#b8b4a4'),
    new THREE.Color('#96a0a8'),
    new THREE.Color('#6f4038'),
    new THREE.Color('#c0c0b8'),
    new THREE.Color('#5f6e5f'),
  ])
  const L = 4.1
  const W = 1.6
  // body
  e.box('carBody', W, 0.5, L, 0, 0.55, 0, tint)
  // hood + trunk taper via smaller top box (cabin)
  e.box('carBody', W - 0.15, 0.42, L * 0.45, 0, 0.98, 0.05, tint)
  // windows: dark band around cabin
  e.box('carGlass', W - 0.25, 0.3, L * 0.45 + 0.02, 0, 1.0, 0.05, WHITE)
  // wheels
  for (const dz of [-1.35, 1.3]) {
    for (const dx of [-W / 2 + 0.1, W / 2 - 0.1]) {
      const wheel = new THREE.CylinderGeometry(0.3, 0.3, 0.18, 10)
      wheel.rotateZ(Math.PI / 2)
      wheel.translate(dx, 0.3, dz)
      e.local('dark', wheel, WHITE)
    }
  }
  // bumpers
  e.box('chrome', W + 0.1, 0.09, 0.12, 0, 0.38, -L / 2 - 0.03, WHITE)
  e.box('chrome', W + 0.1, 0.09, 0.12, 0, 0.38, L / 2 + 0.03, WHITE)
  e.shadow(W + 1, L + 1, 0, 0)
}

function buildStatue(e: Emit, r: Rand): void {
  // pedestal
  const grey = new THREE.Color('#7e7c74')
  e.box('concrete', 2.2, 0.4, 2.2, 0, 0.2, 0, grey)
  e.box('concrete', 1.7, 2.4, 1.7, 0, 1.6, 0, grey.clone().multiplyScalar(0.96))
  e.box('concrete', 1.9, 0.18, 1.9, 0, 2.85, 0, grey)
  // figure in weathered silver paint: legs, torso, head, coat, raised arm
  const silver = new THREE.Color('#767c80').multiplyScalar(r.float(0.92, 1.02))
  const base = 2.94
  e.box('statue', 0.62, 1.05, 0.5, 0, base + 0.52, 0, silver) // legs/coat lower
  e.box('statue', 0.7, 0.95, 0.55, 0, base + 1.45, 0, silver) // torso/coat
  e.sphere('statue', 0.19, 0, base + 2.13, 0, silver) // head
  // raised pointing arm
  e.boxTilt('statue', 0.9, 0.16, 0.2, 0.5, base + 1.85, 0, 'z', 0.5, silver)
  // other arm holding lapel
  e.box('statue', 0.16, 0.5, 0.18, -0.32, base + 1.55, -0.12, silver)
  e.shadow(4, 4, 0, 0)
}

type ArtFn = (geo: THREE.BufferGeometry, tex: THREE.Texture) => void

function buildHonorBoard(e: Emit, rand: Rand, art: ArtFn): void {
  const { tex, aspect } = honorBoardTexture(rand.fork('honor-art'))
  const w = 4.4
  const h = w / aspect
  const boardMidY = 0.95 + h / 2
  const legTint = new THREE.Color('#8b887e')
  // legs run the full board height + frame + board
  e.box('concrete', 0.24, boardMidY + h / 2, 0.24, -w / 2 + 0.28, (boardMidY + h / 2) / 2, 0, legTint)
  e.box('concrete', 0.24, boardMidY + h / 2, 0.24, w / 2 - 0.28, (boardMidY + h / 2) / 2, 0, legTint)
  e.box('dark', w + 0.16, h + 0.16, 0.1, 0, boardMidY, 0, WHITE)
  const geo = new THREE.PlaneGeometry(w, h)
  geo.rotateY(Math.PI)
  geo.translate(0, boardMidY, -0.06)
  art(geo, tex)
  e.shadow(w + 1, 2, 0, 0)
}

function buildRocket(e: Emit, r: Rand): void {
  // the classic playground rocket: cone nose, cylinder body on legs, fins
  const bodyPaint = r.chance(0.5) ? PAINT.red : PAINT.cyan
  const worn = bodyPaint.clone().lerp(PAINT.rust, r.float(0.15, 0.4))
  e.cylinder('paintMetal', 0.55, 0.55, 2.4, 0, 2.1, 0, worn, 12)
  e.cone('paintMetal', 0.55, 1.3, 0, 3.95, 0, PAINT.silver.clone().lerp(PAINT.rust, r.float(0.1, 0.3)), 12)
  // legs
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2
    e.boxTilt('paintMetal', 0.08, 1.1, 0.08, Math.cos(a) * 0.62, 0.5, Math.sin(a) * 0.62, 'x', 0, worn)
  }
  // porthole
  e.cylinder('dark', 0.16, 0.16, 0.06, 0, 2.5, -0.53, WHITE, 10)
  e.shadow(2.6, 2.6, 0, 0)
}

function buildCarousel(e: Emit, r: Rand): void {
  const paint = r.pick([PAINT.yellow, PAINT.cyan, PAINT.red]).clone().lerp(PAINT.rust, r.float(0.1, 0.35))
  e.cylinder('paintMetal', 0.06, 0.08, 0.9, 0, 0.45, 0, paint, 8)
  const platform = new THREE.CylinderGeometry(1.05, 1.05, 0.06, 16)
  platform.translate(0, 0.35, 0)
  e.local('wood', platform, WOOD.clone().multiplyScalar(r.float(0.85, 1.0)))
  // handle bars
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + r.float(0, 0.5)
    e.boxRot('paintMetal', 0.05, 0.55, 0.05, Math.cos(a) * 0.75, 0.65, Math.sin(a) * 0.75, a, paint)
    e.boxRot('paintMetal', 0.6, 0.05, 0.05, Math.cos(a) * 0.75, 0.93, Math.sin(a) * 0.75, a + Math.PI / 2, paint)
  }
  e.shadow(2.4, 2.4, 0, 0)
}

function buildSwing(e: Emit, r: Rand): void {
  const paint = r.pick([PAINT.cyan, PAINT.green, PAINT.yellow]).clone().lerp(PAINT.rust, r.float(0.05, 0.3))
  // A-frames
  for (const sx of [-0.95, 0.95]) {
    e.boxTilt('paintMetal', 0.06, 2.2, 0.06, sx, 1.05, -0.4, 'x', 0.32, paint)
    e.boxTilt('paintMetal', 0.06, 2.2, 0.06, sx, 1.05, 0.4, 'x', -0.32, paint)
  }
  e.box('paintMetal', 2.1, 0.07, 0.07, 0, 2.05, 0, paint)
  // hanging seat (sway target in phase 5)
  e.box('swingChain', 0.03, 1.5, 0.03, -0.3, 1.28, 0, WHITE)
  e.box('swingChain', 0.03, 1.5, 0.03, 0.3, 1.28, 0, WHITE)
  e.box('swingSeat', 0.7, 0.05, 0.25, 0, 0.52, 0, WOOD)
  e.shadow(2.6, 1.6, 0, 0)
}

function buildSandbox(e: Emit, r: Rand): void {
  const wood = WOOD.clone().multiplyScalar(r.float(0.85, 1.05))
  const s = 1.5
  e.box('wood', s * 2, 0.22, 0.16, 0, 0.11, -s, wood)
  e.box('wood', s * 2, 0.22, 0.16, 0, 0.11, s, wood)
  e.box('wood', 0.16, 0.22, s * 2, -s, 0.11, 0, wood)
  e.box('wood', 0.16, 0.22, s * 2, s, 0.11, 0, wood)
  // sand
  e.box('sand', s * 2 - 0.2, 0.1, s * 2 - 0.2, 0, 0.06, 0, WHITE)
  // mushroom shade
  const paint = r.pick([PAINT.red, PAINT.cyan])
  e.cylinder('paintMetal', 0.07, 0.09, 1.9, 0, 0.95, 0, paint, 8)
  e.cone('paintMetal', 1.1, 0.55, 0, 2.1, 0, paint.clone().lerp(PAINT.rust, 0.2), 12)
  e.shadow(3.4, 3.4, 0, 0)
}

function buildCarpetRack(e: Emit, r: Rand, art: ArtFn, withCarpet: boolean): void {
  const paint = PAINT.grey.clone().lerp(PAINT.rust, r.float(0.2, 0.5))
  e.box('paintMetal', 0.07, 1.6, 0.07, -1.1, 0.8, 0, paint)
  e.box('paintMetal', 0.07, 1.6, 0.07, 1.1, 0.8, 0, paint)
  e.box('paintMetal', 2.3, 0.07, 0.07, 0, 1.55, 0, paint)
  if (withCarpet) {
    const tex = carpetTexture(r.fork('carpet-art'))
    const geo = new THREE.PlaneGeometry(1.3, 1.0)
    geo.translate(r.float(-0.4, 0.4), 1.02, 0.02)
    art(geo, tex)
  }
  e.shadow(2.6, 1, 0, 0)
}

function buildBusStop(e: Emit, r: Rand): void {
  const paint = r.chance(0.6) ? PAINT.cyan : PAINT.green
  const w = 4.2
  const d = 1.9
  // concrete back wall + sides
  e.box('concrete', w, 2.3, 0.12, 0, 1.15, d / 2 - 0.06, CONCRETE.clone().multiplyScalar(0.92))
  e.box('concrete', 0.12, 2.3, d * 0.55, -w / 2 + 0.06, 1.15, d / 2 - d * 0.28, CONCRETE.clone().multiplyScalar(0.88))
  e.box('concrete', 0.12, 2.3, d * 0.55, w / 2 - 0.06, 1.15, d / 2 - d * 0.28, CONCRETE.clone().multiplyScalar(0.88))
  // canopy, slightly tilted
  e.boxTilt('paintMetal', w + 0.5, 0.09, d + 0.6, 0, 2.42, -0.1, 'x', 0.04, paint)
  // posts at the front
  e.box('paintMetal', 0.08, 2.35, 0.08, -w / 2 + 0.2, 1.18, -d / 2 + 0.1, paint)
  e.box('paintMetal', 0.08, 2.35, 0.08, w / 2 - 0.2, 1.18, -d / 2 + 0.1, paint)
  // bench inside
  e.box('wood', w - 1.2, 0.06, 0.35, 0, 0.48, d / 2 - 0.45, WOOD)
  e.box('concrete', 0.3, 0.45, 0.3, -(w - 1.4) / 2, 0.24, d / 2 - 0.45)
  e.box('concrete', 0.3, 0.45, 0.3, (w - 1.4) / 2, 0.24, d / 2 - 0.45)
  // route sign on a pole
  e.box('paintMetal', 0.05, 2.6, 0.05, -w / 2 - 0.7, 1.3, -d / 2, PAINT.grey)
  e.box('signPlate', 0.45, 0.35, 0.03, -w / 2 - 0.7, 2.35, -d / 2, WHITE)
  e.shadow(w + 1.5, d + 1.5, 0, 0)
}

function buildPigeon(e: Emit, r: Rand, x: number, y: number, z: number): void {
  const grey = new THREE.Color(r.chance(0.7) ? '#7b7d80' : '#8d8a84').multiplyScalar(r.float(0.85, 1.05))
  const yaw = r.float(0, Math.PI * 2)
  const body = new THREE.SphereGeometry(0.09, 7, 5)
  body.scale(1, 0.85, 1.35)
  body.rotateY(yaw)
  body.translate(x, y + 0.1, z)
  e.local('pigeon', body, grey)
  const head = new THREE.SphereGeometry(0.045, 6, 4)
  head.translate(x + Math.sin(yaw) * -0.13, y + 0.19, z + Math.cos(yaw) * -0.13)
  e.local('pigeon', head, grey.clone().multiplyScalar(0.9))
  const tail = new THREE.BoxGeometry(0.07, 0.02, 0.12)
  tail.rotateY(yaw)
  tail.translate(x + Math.sin(yaw) * 0.14, y + 0.09, z + Math.cos(yaw) * 0.14)
  e.local('pigeon', tail, grey.clone().multiplyScalar(0.8))
}

interface SignQuad {
  text: string
  width: number
  x: number
  y: number
  z: number
}

// ---------------------------------------------------------------------------
// wires: catenary line segments with sway attribute for Phase 5 wind
// ---------------------------------------------------------------------------

class WireBuilder {
  positions: number[] = []
  sway: number[] = []

  addWire(a: THREE.Vector3, b: THREE.Vector3, sag: number, swayAmp: number): void {
    const SEG = 8
    let prev: THREE.Vector3 | null = null
    for (let i = 0; i <= SEG; i++) {
      const t = i / SEG
      const p = a.clone().lerp(b, t)
      p.y -= sag * 4 * t * (1 - t)
      if (prev) {
        this.positions.push(prev.x, prev.y, prev.z, p.x, p.y, p.z)
        // ~5–12 cm sway at mid-span, pinned at the poles
        const sPrev = Math.sin(((i - 1) / SEG) * Math.PI) * swayAmp * 0.1
        const sCur = Math.sin(t * Math.PI) * swayAmp * 0.1
        this.sway.push(sPrev, sCur)
      }
      prev = p
    }
  }

  build(wind: Wind): THREE.LineSegments | null {
    if (this.positions.length === 0) return null
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.positions), 3))
    geo.setAttribute('aWind', new THREE.BufferAttribute(new Float32Array(this.sway), 1))
    const mat = new THREE.LineBasicMaterial({ color: '#33312d' })
    wind.enable(mat)
    return new THREE.LineSegments(geo, mat)
  }
}

// ---------------------------------------------------------------------------
// placement
// ---------------------------------------------------------------------------

function roadCrossBands(plan: TownPlan, road: Road): Array<[number, number]> {
  return plan.roads
    .filter((r) => r.axis !== road.axis)
    .map((r) => [r.center - r.halfWidth - 2.5, r.center + r.halfWidth + 2.5])
}

function inBands(t: number, bands: Array<[number, number]>): boolean {
  return bands.some(([lo, hi]) => t > lo && t < hi)
}

/** Matrix for a prop standing at (x,z) with its -z face toward `yaw` direction. */
function poseAt(x: number, y: number, z: number, yaw: number): THREE.Matrix4 {
  return new THREE.Matrix4().makeTranslation(x, y, z).multiply(new THREE.Matrix4().makeRotationY(yaw))
}

export function buildProps(plan: TownPlan, buildings: BuildingsResult, rand: Rand, wind: Wind): PropsResult {
  const buckets = new Map<string, THREE.BufferGeometry[]>()
  const group = new THREE.Group()
  const colliders: Rect[] = []
  const wires = new WireBuilder()
  const signQuadsWorld: Array<SignQuad & { matrix: THREE.Matrix4 }> = []
  const types = new Set<string>()
  let count = 0
  const poi: Record<string, { x: number; z: number }> = {}

  const e = new Emit(buckets, [], new THREE.Matrix4())
  let lastMatrix = new THREE.Matrix4()

  const use = (type: string, x: number, y: number, z: number, yaw: number): Emit => {
    types.add(type)
    count++
    lastMatrix = poseAt(x, y, z, yaw)
    e.setMatrix(lastMatrix)
    return e
  }
  /** Textured art quad in the current prop's local frame → straight into the group. */
  const art: ArtFn = (geo, tex) => {
    geo.applyMatrix4(lastMatrix)
    group.add(new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ map: tex, side: THREE.DoubleSide })))
  }
  const collide = (x: number, z: number, w: number, d: number): void => {
    colliders.push({ x: x - w / 2, z: z - d / 2, w, d })
  }

  // --- along-road furniture: lampposts one/both sides, tel poles opposite ---
  const roadRand = rand.fork('roadprops')
  for (const road of plan.roads) {
    const bands = roadCrossBands(plan, road)
    const r = roadRand.fork(`road-${road.axis}-${Math.round(road.center)}`)
    const lampSpacing = road.isLenin ? 26 : 34
    const lampSides = road.isLenin ? [-1, 1] : [r.chance(0.5) ? -1 : 1]
    const poleSide = -(lampSides[0] ?? 1)

    for (const side of lampSides) {
      let t = -plan.extent + r.float(6, 14)
      while (t < plan.extent - 6) {
        if (!inBands(t, bands)) {
          const off = (road.halfWidth + 0.55) * side
          const x = road.axis === 'ns' ? road.center + off : t
          const z = road.axis === 'ns' ? t : road.center + off
          // arm must reach over the road: -z faces the road
          const yaw = road.axis === 'ns' ? (side > 0 ? Math.PI / 2 : -Math.PI / 2) : side > 0 ? 0 : Math.PI
          buildLamppost(use('lamppost', x, SIDEWALK_Y, z, yaw), r)
          collide(x, z, 0.4, 0.4)
        }
        t += lampSpacing + r.float(-4, 4)
      }
    }

    // telephone poles with sagging wires (skip lenin — it gets lamps both sides)
    if (!road.isLenin && r.chance(0.75)) {
      const tops: THREE.Vector3[] = []
      let t = -plan.extent + r.float(10, 20)
      while (t < plan.extent - 8) {
        if (!inBands(t, bands)) {
          const off = (road.halfWidth + road.sidewalk - 0.4) * poleSide
          const x = road.axis === 'ns' ? road.center + off : t
          const z = road.axis === 'ns' ? t : road.center + off
          const yaw = road.axis === 'ns' ? Math.PI / 2 : 0
          const { top } = buildTelePole(use('telepole', x, SIDEWALK_Y, z, yaw), r)
          tops.push(new THREE.Vector3(x, SIDEWALK_Y + top, z))
          collide(x, z, 0.35, 0.35)
        }
        t += 33 + r.float(-5, 5)
      }
      // wires between consecutive poles (2 strands)
      for (let i = 1; i < tops.length; i++) {
        const a = tops[i - 1]
        const b = tops[i]
        if (!a || !b) continue
        if (a.distanceTo(b) > 60) continue // don't span across intersections weirdly
        for (const dy of [0, -0.55]) {
          const aa = a.clone()
          aa.y += dy
          const bb = b.clone()
          bb.y += dy
          const lateral = r.float(-0.3, 0.3)
          if (road.axis === 'ns') {
            aa.x += lateral
            bb.x += lateral
          } else {
            aa.z += lateral
          }
          wires.addWire(aa, bb, r.float(0.4, 0.8), r.float(0.5, 1))
        }
      }
      types.add('wires')
    }
  }

  // --- the square: statue, honor board, benches, urns, kiosk, pigeons ---
  const sqRand = rand.fork('square')
  if (plan.square && plan.leninRoad) {
    const sq = plan.square
    const cx = sq.x + sq.w / 2
    const cz = sq.z + sq.d / 2
    const lenin = plan.leninRoad
    // statue near the street edge of the square, facing the street
    let statueYaw = 0
    let sx = cx
    let sz = cz
    if (lenin.axis === 'ew') {
      const streetIsNorth = Math.abs(sq.z - (lenin.center + lenin.halfWidth + lenin.sidewalk)) < 4
      statueYaw = streetIsNorth ? 0 : Math.PI
      sz = streetIsNorth ? sq.z + sq.d * 0.3 : sq.z + sq.d * 0.7
    } else {
      const streetIsWest = Math.abs(sq.x - (lenin.center + lenin.halfWidth + lenin.sidewalk)) < 4
      statueYaw = streetIsWest ? Math.PI / 2 : -Math.PI / 2
      sx = streetIsWest ? sq.x + sq.w * 0.3 : sq.x + sq.w * 0.7
    }
    buildStatue(use('statue', sx, GROUND_Y + 0.012, sz, statueYaw), sqRand)
    collide(sx, sz, 2.6, 2.6)
    poi['statue'] = { x: sx, z: sz }

    // honor board along the back edge
    const backYaw = statueYaw + Math.PI
    const bx = lenin.axis === 'ew' ? cx + sq.w * 0.22 : statueYaw === Math.PI / 2 ? sq.x + sq.w * 0.85 : sq.x + sq.w * 0.15
    const bz = lenin.axis === 'ew' ? (statueYaw === 0 ? sq.z + sq.d * 0.88 : sq.z + sq.d * 0.12) : cz + sq.d * 0.22
    buildHonorBoard(use('honorboard', bx, GROUND_Y + 0.012, bz, backYaw), sqRand, art)
    collide(bx, bz, 5.4, 0.8)

    // benches + urns around the square
    for (let i = 0; i < 4; i++) {
      const along = (i / 3 - 0.5) * (lenin.axis === 'ew' ? sq.w : sq.d) * 0.75
      const bxx = lenin.axis === 'ew' ? cx + along : sx + (statueYaw === Math.PI / 2 ? 6 : -6)
      const bzz = lenin.axis === 'ew' ? sz + (statueYaw === 0 ? 9 : -9) : cz + along
      buildBench(use('bench', bxx, GROUND_Y + 0.012, bzz, statueYaw + Math.PI), sqRand)
      collide(bxx, bzz, 1.9, 0.8)
      if (sqRand.chance(0.6)) {
        buildUrn(use('urn', bxx + 1.4, GROUND_Y + 0.012, bzz, 0), sqRand)
      }
    }

    // kiosk at a corner
    const kx = sq.x + (sqRand.chance(0.5) ? 2.5 : sq.w - 2.5)
    const kz = statueYaw === 0 ? sq.z + sq.d - 2.5 : sq.z + 2.5
    const kioskSigns: SignQuad[] = []
    buildKiosk(use('kiosk', kx, GROUND_Y + 0.012, kz, statueYaw + Math.PI), sqRand, kioskSigns)
    for (const s of kioskSigns) signQuadsWorld.push({ ...s, matrix: lastMatrix.clone() })
    collide(kx, kz, 3, 2.6)

    // pigeons pecking around the statue
    const pe = use('pigeons', 0, 0, 0, 0)
    for (let i = 0; i < sqRand.int(5, 10); i++) {
      buildPigeon(pe, sqRand, sx + sqRand.gauss() * 4, GROUND_Y + 0.012, sz + 2 + sqRand.gauss() * 3)
    }
  }

  // --- bus stops on lenin street ---
  const busRand = rand.fork('busstops')
  if (plan.leninRoad) {
    const lenin = plan.leninRoad
    const bands = roadCrossBands(plan, lenin)
    const stops: number[] = []
    let t = -plan.extent * 0.55
    while (t < plan.extent * 0.6 && stops.length < 2) {
      if (!inBands(t, bands) && !inBands(t + 5, bands) && !inBands(t - 5, bands)) {
        stops.push(t)
        t += 90
      } else t += 7
    }
    stops.forEach((tt, i) => {
      const side = i % 2 === 0 ? 1 : -1
      const off = (lenin.halfWidth + lenin.sidewalk * 0.6) * side
      const x = lenin.axis === 'ns' ? lenin.center + off : tt
      const z = lenin.axis === 'ns' ? tt : lenin.center + off
      const yaw = lenin.axis === 'ns' ? (side > 0 ? Math.PI / 2 : -Math.PI / 2) : side > 0 ? 0 : Math.PI
      buildBusStop(use('busstop', x, SIDEWALK_Y, z, yaw), busRand)
      collide(x, z, lenin.axis === 'ns' ? 2.2 : 4.6, lenin.axis === 'ns' ? 4.6 : 2.2)
      if (i === 0) poi['busstop'] = { x, z }
    })
  }

  // --- courtyards: playground, benches, carpet racks, laundry ---
  const cyRand = rand.fork('courtyards')
  let playgroundDone = false
  for (const b of plan.blocks) {
    for (const lot of b.lots) {
      if (lot.kind !== 'courtyard') continue
      const r = cyRand.fork(`cy-${b.id}`)
      const rect = lot.rect
      if (rect.w < 18 || rect.d < 18) continue
      const cx = rect.x + rect.w / 2
      const cz = rect.z + rect.d / 2

      // playground cluster in the 1-2 biggest courtyards
      if (!playgroundDone || (rect.w > 30 && rect.d > 30 && r.chance(0.35))) {
        const py = GROUND_Y + 0.012
        buildRocket(use('rocket', cx - 4, py, cz - 2, r.float(0, 6.28)), r)
        collide(cx - 4, cz - 2, 1.8, 1.8)
        buildCarousel(use('carousel', cx + 3, py, cz + 3, r.float(0, 6.28)), r)
        collide(cx + 3, cz + 3, 2.4, 2.4)
        buildSwing(use('swing', cx + 4.5, py, cz - 3.5, r.float(-0.3, 0.3)), r)
        collide(cx + 4.5, cz - 3.5, 2.4, 1.2)
        buildSandbox(use('sandbox', cx - 1, py, cz + 5, r.float(-0.2, 0.2)), r)
        collide(cx - 1, cz + 5, 3.2, 3.2)
        if (!playgroundDone) poi['playground'] = { x: cx, z: cz }
        playgroundDone = true
      } else {
        // regular courtyard: benches, carpet rack, laundry lines
        if (r.chance(0.7)) {
          const bx = rect.x + r.float(4, rect.w - 4)
          const bz = rect.z + r.float(3, 6)
          buildBench(use('bench', bx, GROUND_Y + 0.012, bz, r.float(0, 6.28)), r)
          collide(bx, bz, 1.9, 0.8)
        }
        if (r.chance(0.5)) {
          const rx = rect.x + r.float(5, rect.w - 5)
          const rz = rect.z + rect.d - r.float(3, 7)
          buildCarpetRack(use('carpetrack', rx, GROUND_Y + 0.012, rz, r.float(0, 6.28)), r, art, r.chance(0.45))
          collide(rx, rz, 2.4, 0.5)
        }
        if (r.chance(0.55)) {
          // laundry: two T-poles + lines + cloth
          const lx = rect.x + r.float(6, rect.w - 6)
          const lz = rect.z + r.float(8, rect.d - 8)
          const yaw = r.chance(0.5) ? 0 : Math.PI / 2
          const dx = yaw === 0 ? 4.5 : 0
          const dz = yaw === 0 ? 0 : 4.5
          for (const s of [-1, 1]) {
            const px = lx + dx * s * 0.5
            const pz = lz + dz * s * 0.5
            const pe2 = use('laundry', px, GROUND_Y + 0.012, pz, yaw)
            pe2.box('paintMetal', 0.06, 2.2, 0.06, 0, 1.1, 0, PAINT.grey.clone().lerp(PAINT.rust, r.float(0.1, 0.4)))
            pe2.box('paintMetal', 1.1, 0.06, 0.06, 0, 2.15, 0, PAINT.grey)
          }
          // lines + cloth
          const a = new THREE.Vector3(lx - dx / 2, GROUND_Y + 2.12, lz - dz / 2)
          const bb = new THREE.Vector3(lx + dx / 2, GROUND_Y + 2.12, lz + dz / 2)
          for (const lat of [-0.4, 0.4]) {
            const aa = a.clone()
            const bbb = bb.clone()
            if (yaw === 0) {
              aa.z += lat
              bbb.z += lat
            } else {
              aa.x += lat
              bbb.x += lat
            }
            wires.addWire(aa, bbb, 0.18, 1.2)
          }
          // cloth quads on the near line
          const clothColors = ['#b9b6ab', '#9aa7ac', '#b3a08f', '#a8b0a0']
          const ce = use('laundrycloth', 0, 0, 0, 0)
          const n = r.int(2, 5)
          for (let i = 0; i < n; i++) {
            const t2 = (i + 0.7) / (n + 0.7)
            const px = lx - dx / 2 + dx * t2
            const pz = lz - dz / 2 + dz * t2
            const cw = r.float(0.5, 1.0)
            const ch = r.float(0.7, 1.1)
            const geo = new THREE.PlaneGeometry(cw, ch, 1, 3)
            geo.rotateY(yaw === 0 ? 0 : Math.PI / 2)
            geo.translate(px + (yaw === 0 ? 0 : -0.4), GROUND_Y + 2.0 - ch / 2 - 0.15 * Math.sin(t2 * Math.PI), pz + (yaw === 0 ? -0.4 : 0))
            tintGeometry(geo, new THREE.Color(r.pick(clothColors)).multiplyScalar(r.float(0.9, 1.05)))
            ce.pushRaw('cloth', geo)
          }
        }
        // urn near an entrance-ish spot
        if (r.chance(0.4)) {
          buildUrn(use('urn', rect.x + r.float(3, rect.w - 3), GROUND_Y + 0.012, rect.z + r.float(2, 4), 0), r)
        }
      }
    }
  }

  // --- lone parked cars at curbs ---
  const carRand = rand.fork('cars')
  {
    const minor = plan.roads.filter((r0) => !r0.isLenin)
    const nCars = carRand.int(2, 4)
    for (let i = 0; i < nCars && minor.length > 0; i++) {
      const road = minor[carRand.int(0, minor.length)]
      if (!road) continue
      const bands = roadCrossBands(plan, road)
      let t = carRand.float(-plan.extent * 0.7, plan.extent * 0.7)
      if (inBands(t, bands)) t += 12
      const side = carRand.chance(0.5) ? 1 : -1
      const off = (road.halfWidth - 1.1) * side
      const x = road.axis === 'ns' ? road.center + off : t
      const z = road.axis === 'ns' ? t : road.center + off
      const yaw = (road.axis === 'ns' ? 0 : Math.PI / 2) + (carRand.chance(0.5) ? Math.PI : 0)
      buildCar(use('car', x, ROAD_Y, z, yaw), carRand)
      collide(x, z, road.axis === 'ns' ? 1.8 : 4.3, road.axis === 'ns' ? 4.3 : 1.8)
    }
  }

  // --- pipe fences along lenin sidewalk edges near the square ---
  const pfRand = rand.fork('pipefence')
  if (plan.leninRoad && plan.square) {
    const lenin = plan.leninRoad
    const sq = plan.square
    const runLen = 30
    const start = lenin.axis === 'ew' ? sq.x : sq.z
    const yb = GROUND_Y + 0.012
    for (let seg = 0; seg < 2; seg++) {
      const base = start + seg * (runLen + 14)
      const paint = PAINT.green.clone().lerp(PAINT.rust, pfRand.float(0.1, 0.35))
      const fe = use('pipefence', 0, 0, 0, 0)
      for (let d = 0; d < runLen; d += 1.6) {
        const along = base + d
        const off = lenin.halfWidth + lenin.sidewalk + 0.3
        const x = lenin.axis === 'ew' ? along : lenin.center + off
        const z = lenin.axis === 'ew' ? lenin.center + off : along
        fe.boxWorld('paintMetal', 0.05, 0.55, 0.05, x, yb + 0.27, z, paint)
      }
      // rails
      const off = lenin.halfWidth + lenin.sidewalk + 0.3
      const x0 = lenin.axis === 'ew' ? base : lenin.center + off
      const z0 = lenin.axis === 'ew' ? lenin.center + off : base
      for (const ry of [0.5, 0.28]) {
        fe.boxWorld(
          'paintMetal',
          lenin.axis === 'ew' ? runLen : 0.04,
          0.05,
          lenin.axis === 'ew' ? 0.04 : runLen,
          lenin.axis === 'ew' ? x0 + runLen / 2 : x0,
          yb + ry,
          lenin.axis === 'ew' ? z0 : z0 + runLen / 2,
          paint,
        )
      }
    }
  }

  // --- manhole covers ---
  const mhRand = rand.fork('manholes')
  {
    const me = use('manhole', 0, 0, 0, 0)
    for (const road of plan.roads) {
      let t = -plan.extent + mhRand.float(10, 30)
      while (t < plan.extent - 10) {
        if (mhRand.chance(0.55)) {
          const off = mhRand.float(-road.halfWidth * 0.5, road.halfWidth * 0.5)
          const x = road.axis === 'ns' ? road.center + off : t
          const z = road.axis === 'ns' ? t : road.center + off
          const disc = new THREE.CylinderGeometry(0.35, 0.35, 0.025, 12)
          disc.translate(x, ROAD_Y + 0.012, z)
          tintGeometry(disc, new THREE.Color('#4c4a44').multiplyScalar(mhRand.float(0.85, 1.1)))
          me.pushRaw('dark', disc)
        }
        t += mhRand.float(25, 55)
      }
    }
  }

  // --- banners & mosaic on blank gables ---
  const gRand = rand.fork('gableart')
  {
    const candidates = buildings.gables
      .filter((g) => g.width > 8 && g.height > 10)
      .sort((a, b) => Math.hypot(a.x, a.z) - Math.hypot(b.x, b.z))
    let banners = 0
    let mosaics = 0
    for (const g of candidates) {
      if (banners >= 2 && mosaics >= 1) break
      const wantMosaic = g.height > 20 && mosaics < 1
      if (!wantMosaic && banners >= 2) continue
      if (!gRand.chance(0.6)) continue
      const nx = g.nx
      const nz = g.nz
      const outX = g.x + nx * 0.15
      const outZ = g.z + nz * 0.15
      if (wantMosaic) {
        const size = Math.min(g.width - 1.5, g.height * 0.55)
        const geo = new THREE.PlaneGeometry(size, size * 1.15)
        orientToNormal(geo, nx, nz)
        geo.translate(outX, g.y + g.height * 0.55, outZ)
        const mat = new THREE.MeshLambertMaterial({ map: mosaicTexture(gRand.fork('mosaic')) })
        group.add(new THREE.Mesh(geo, mat))
        types.add('mosaic')
        count++
        mosaics++
      } else {
        const text = gRand.pick(BANNER_TEXTS)
        const { tex, aspect } = bannerTexture(gRand.fork(`banner${banners}`), text)
        const w = Math.min(g.width - 1, 9)
        const geo = new THREE.PlaneGeometry(w, w / aspect)
        orientToNormal(geo, nx, nz)
        geo.translate(outX, g.y + g.height * 0.62, outZ)
        const mat = new THREE.MeshLambertMaterial({ map: tex })
        group.add(new THREE.Mesh(geo, mat))
        types.add('banner')
        count++
        banners++
      }
    }
  }

  // --- benches + urns near shop entrances were skipped; pigeons on wires instead ---
  // (a few pigeons perched on the first wire runs)

  // --- wind attributes for cloth and swing seats (whole bucket must match) ---
  for (const geo of buckets.get('cloth') ?? []) {
    addWindAttribute(geo, (_x, y) => Math.min(0.3, Math.max(0, GROUND_Y + 2.05 - y) * 0.22) + 0.03)
  }
  for (const name of ['swingChain', 'swingSeat']) {
    for (const geo of buckets.get(name) ?? []) {
      addWindAttribute(geo, (_x, y) => Math.min(0.12, Math.max(0, GROUND_Y + 2.2 - y) * 0.045))
    }
  }

  // --- merge ---
  const clothMat = new THREE.MeshLambertMaterial({ color: '#ffffff', vertexColors: true, side: THREE.DoubleSide })
  const swingChainMat = new THREE.MeshLambertMaterial({ color: '#6f6f68', vertexColors: true })
  const swingSeatMat = new THREE.MeshLambertMaterial({ color: '#ffffff', vertexColors: true })
  wind.enable(clothMat)
  wind.enable(swingChainMat)
  wind.enable(swingSeatMat)

  const materials: Record<string, THREE.Material> = {
    cloth: clothMat,
    swingChain: swingChainMat,
    swingSeat: swingSeatMat,
    concrete: withWear(new THREE.MeshLambertMaterial({ color: '#ffffff', vertexColors: true })),
    paintMetal: new THREE.MeshLambertMaterial({ color: '#ffffff', vertexColors: true }),
    wood: new THREE.MeshLambertMaterial({ color: '#ffffff', vertexColors: true }),
    dark: new THREE.MeshLambertMaterial({ color: '#3a3835', vertexColors: true }),
    chrome: new THREE.MeshLambertMaterial({ color: '#a8aaa8', vertexColors: true }),
    carBody: new THREE.MeshLambertMaterial({ color: '#ffffff', vertexColors: true }),
    carGlass: new THREE.MeshLambertMaterial({ color: '#2e3336', vertexColors: true }),
    kioskGlass: new THREE.MeshLambertMaterial({ color: '#454e50', vertexColors: true }),
    lampGlass: new THREE.MeshLambertMaterial({ color: '#c8c4b0', vertexColors: true }),
    statue: new THREE.MeshLambertMaterial({ color: '#ffffff', vertexColors: true }),
    pigeon: new THREE.MeshLambertMaterial({ color: '#ffffff', vertexColors: true }),
    sand: new THREE.MeshLambertMaterial({ color: '#9c9077', vertexColors: true }),
    signPlate: new THREE.MeshLambertMaterial({ color: '#c9c4b2', vertexColors: true }),
    contactShadow: new THREE.MeshBasicMaterial({
      map: contactShadowTex(),
      transparent: true,
      depthWrite: false,
      color: '#000000',
    }),
  }
  buildBuckets(buckets, materials, group)

  const wireMesh = wires.build(wind)
  if (wireMesh) group.add(wireMesh)

  // kiosk signs
  const signRand = rand.fork('signs')
  for (const s of signQuadsWorld) {
    const { tex, aspect } = signTexture(signRand.fork(s.text), s.text, { color: '#d8d2be' })
    const h = s.width / aspect
    const geo = new THREE.PlaneGeometry(s.width, Math.max(h, 0.28))
    geo.rotateY(Math.PI)
    geo.translate(s.x, s.y, s.z)
    geo.applyMatrix4(s.matrix)
    const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, side: THREE.DoubleSide })
    group.add(new THREE.Mesh(geo, mat))
  }

  return { group, colliders, stats: { types: types.size, count }, poi }
}

function orientToNormal(geo: THREE.BufferGeometry, nx: number, nz: number): void {
  // PlaneGeometry faces +z by default
  if (nz > 0.5) return
  if (nz < -0.5) geo.rotateY(Math.PI)
  else if (nx > 0.5) geo.rotateY(Math.PI / 2)
  else geo.rotateY(-Math.PI / 2)
}

function withWear(mat: THREE.Material): THREE.Material {
  addMacroWear(mat, { scale: 0.4, amount: 0.25 })
  return mat
}

let shadowTex: THREE.Texture | null = null
function contactShadowTex(): THREE.Texture {
  if (shadowTex) return shadowTex
  const canvas = document.createElement('canvas')
  canvas.width = 64
  canvas.height = 64
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('2d canvas unavailable')
  const g = ctx.createRadialGradient(32, 32, 4, 32, 32, 32)
  g.addColorStop(0, 'rgba(255,255,255,0.38)')
  g.addColorStop(0.7, 'rgba(255,255,255,0.2)')
  g.addColorStop(1, 'rgba(255,255,255,0)')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, 64, 64)
  shadowTex = new THREE.CanvasTexture(canvas)
  return shadowTex
}
