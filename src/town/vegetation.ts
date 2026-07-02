import * as THREE from 'three'
import { Rand } from '../core/rng'
import type { Rect, TownPlan } from './layout'
import { GROUND_Y, SIDEWALK_Y } from './surfaces'
import { buildBuckets, tintGeometry } from './emit'
import { Wind, addWindAttribute } from '../gfx/wind'
import { barkTexture, birchBarkTexture, grassPatchTexture, tuftTexture } from '../gfx/flora'
import { hashString } from '../core/rng'

/**
 * Stylized vegetation: poplars and birches lining the streets, unkempt
 * courtyard grass (flat patches + swaying tufts), weeds along curbs and
 * plinths, bushes. Everything wind-enabled via the shared Wind system.
 *
 * Trees are blob-foliage: noise-displaced icosahedra with per-vertex tint
 * and height-weighted sway. No two trees share a blob layout.
 */

export interface VegetationResult {
  group: THREE.Group
  colliders: Rect[]
  stats: { trees: number; tufts: number; bushes: number }
}

const POPLAR_GREENS = ['#5c6b4a', '#57654a', '#616c4c', '#525f45']
const BIRCH_GREENS = ['#67744f', '#6d7752', '#5f6e4b']
const BUSH_GREENS = ['#4f5c40', '#57624a', '#4b573f']

function overlaps(x: number, z: number, obstacles: readonly Rect[], margin: number): boolean {
  for (const o of obstacles) {
    if (x > o.x - margin && x < o.x + o.w + margin && z > o.z - margin && z < o.z + o.d + margin) return true
  }
  return false
}

/** cheap deterministic 3D hash → [-1,1] */
function hash3(x: number, y: number, z: number): number {
  const h = hashString(`${Math.round(x * 37)},${Math.round(y * 41)},${Math.round(z * 43)}`)
  return (h % 2000) / 1000 - 1
}

function makeBlob(
  r: Rand,
  cx: number,
  cy: number,
  cz: number,
  rx: number,
  ry: number,
  rz: number,
  baseColor: THREE.Color,
  windBase: number,
  windPerY: number,
  baseY: number,
): THREE.BufferGeometry {
  const geo = new THREE.IcosahedronGeometry(1, 1)
  const pos = geo.getAttribute('position')
  const colors = new Float32Array(pos.count * 3)
  const seed = r.float(0, 100)
  for (let i = 0; i < pos.count; i++) {
    const vx = pos.getX(i)
    const vy = pos.getY(i)
    const vz = pos.getZ(i)
    const n = 1 + 0.28 * hash3(vx * 3 + seed, vy * 3, vz * 3)
    pos.setXYZ(i, vx * rx * n + cx, vy * ry * n + cy, vz * rz * n + cz)
  }
  // per-vertex tint: lighter on top (sky light), noisy
  const c = new THREE.Color()
  for (let i = 0; i < pos.count; i++) {
    const vy = pos.getY(i)
    const t = THREE.MathUtils.clamp((vy - (cy - ry)) / (ry * 2), 0, 1)
    c.copy(baseColor)
      .multiplyScalar(0.75 + 0.45 * t + 0.12 * hash3(pos.getX(i) + seed, vy, pos.getZ(i)))
    colors[i * 3] = c.r
    colors[i * 3 + 1] = c.g
    colors[i * 3 + 2] = c.b
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3))
  addWindAttribute(geo, (_x, y) => windBase + Math.max(0, y - baseY) * windPerY)
  return geo
}

interface Buckets {
  map: Map<string, THREE.BufferGeometry[]>
  push(name: string, geo: THREE.BufferGeometry): void
}

function makeBuckets(): Buckets {
  const map = new Map<string, THREE.BufferGeometry[]>()
  return {
    map,
    push(name, geo) {
      let arr = map.get(name)
      if (!arr) {
        arr = []
        map.set(name, arr)
      }
      arr.push(geo)
    },
  }
}

function addTree(
  b: Buckets,
  r: Rand,
  kind: 'poplar' | 'birch',
  x: number,
  z: number,
  y: number,
): void {
  if (kind === 'poplar') {
    const h = r.float(11, 16)
    const trunkH = h * r.float(0.28, 0.38)
    const lean = r.gauss() * 0.015
    const trunk = new THREE.CylinderGeometry(0.16, 0.3, trunkH + 1, 7)
    trunk.rotateZ(lean)
    trunk.rotateY(r.float(0, 6))
    trunk.translate(x, y + trunkH / 2, z)
    tintGeometry(trunk, new THREE.Color('#ffffff'))
    b.push('bark', trunk)

    const green = new THREE.Color(r.pick(POPLAR_GREENS)).multiplyScalar(r.float(0.9, 1.1))
    const blobs = r.int(3, 6)
    const crownH = h - trunkH
    for (let i = 0; i < blobs; i++) {
      const t = i / (blobs - 1 || 1)
      const cy = y + trunkH + crownH * (0.12 + 0.76 * t)
      const rr = (1 - Math.abs(t - 0.42) * 0.9) * r.float(1.3, 1.9)
      b.push(
        'foliage',
        makeBlob(r, x + r.gauss() * 0.3 + lean * (cy - y) * 2, cy, z + r.gauss() * 0.3, rr, crownH / blobs * r.float(0.8, 1.15), rr, green, 0.04, 0.022, y),
      )
    }
  } else {
    const h = r.float(7, 10.5)
    const trunkH = h * r.float(0.45, 0.55)
    const lean = r.gauss() * 0.03
    const trunk = new THREE.CylinderGeometry(0.09, 0.16, trunkH + 0.8, 7)
    trunk.rotateZ(lean)
    trunk.rotateX(r.gauss() * 0.02)
    trunk.translate(x, y + trunkH / 2, z)
    tintGeometry(trunk, new THREE.Color('#ffffff'))
    b.push('birchBark', trunk)

    const green = new THREE.Color(r.pick(BIRCH_GREENS)).multiplyScalar(r.float(0.9, 1.08))
    const blobs = r.int(2, 4)
    for (let i = 0; i < blobs; i++) {
      const cy = y + trunkH + (h - trunkH) * r.float(0.2, 0.85)
      const rr = r.float(1.1, 1.9)
      b.push(
        'foliage',
        makeBlob(r, x + lean * (cy - y) * 3 + r.gauss() * 0.5, cy, z + r.gauss() * 0.5, rr, rr * r.float(0.55, 0.75), rr, green, 0.06, 0.03, y),
      )
    }
  }
}

function addBush(b: Buckets, r: Rand, x: number, z: number, y: number): void {
  const green = new THREE.Color(r.pick(BUSH_GREENS)).multiplyScalar(r.float(0.85, 1.1))
  const n = r.int(1, 3)
  for (let i = 0; i < n; i++) {
    const rr = r.float(0.55, 1.2)
    b.push(
      'foliage',
      makeBlob(r, x + r.gauss() * 0.4, y + rr * 0.55, z + r.gauss() * 0.4, rr, rr * 0.7, rr, green, 0.03, 0.05, y),
    )
  }
}

function addTuft(b: Buckets, r: Rand, bucket: string, x: number, z: number, y: number, size: number): void {
  const h = size
  const w = size * r.float(1.1, 1.6)
  const yaw = r.float(0, Math.PI)
  const tint = new THREE.Color('#ffffff').multiplyScalar(r.float(0.8, 1.1))
  for (let i = 0; i < 2; i++) {
    const geo = new THREE.PlaneGeometry(w, h)
    geo.translate(0, h / 2 - 0.02, 0)
    geo.rotateY(yaw + (i * Math.PI) / 2)
    geo.translate(x, y, z)
    tintGeometry(geo, tint)
    addWindAttribute(geo, (_x, yy) => Math.max(0, yy - y) * 0.16)
    b.push(bucket, geo)
  }
}

export function buildVegetation(
  plan: TownPlan,
  obstacles: readonly Rect[],
  rand: Rand,
  wind: Wind,
): VegetationResult {
  const b = makeBuckets()
  const group = new THREE.Group()
  const colliders: Rect[] = []
  let trees = 0
  let tufts = 0
  let bushes = 0

  const treeAt = (r: Rand, kind: 'poplar' | 'birch', x: number, z: number): void => {
    addTree(b, r, kind, x, z, GROUND_Y)
    colliders.push({ x: x - 0.3, z: z - 0.3, w: 0.6, d: 0.6 })
    trees++
  }

  // --- street trees on the strip between sidewalk and building line ---
  const stRand = rand.fork('street-trees')
  for (const road of plan.roads) {
    const r = stRand.fork(`r-${road.axis}-${Math.round(road.center)}`)
    const crossBands = plan.roads
      .filter((c) => c.axis !== road.axis)
      .map((c) => [c.center - c.halfWidth - 4, c.center + c.halfWidth + 4] as const)
    for (const side of [-1, 1]) {
      const off = (road.halfWidth + road.sidewalk + 1.5) * side
      let t = -plan.extent + r.float(5, 15)
      while (t < plan.extent - 5) {
        const spacing = road.isLenin ? r.float(9, 13) : r.float(11, 17)
        t += spacing
        if (crossBands.some(([lo, hi]) => t > lo && t < hi)) continue
        if (r.chance(0.25)) continue
        const x = road.axis === 'ns' ? road.center + off : t
        const z = road.axis === 'ns' ? t : road.center + off
        if (Math.abs(x) > plan.extent - 3 || Math.abs(z) > plan.extent - 3) continue
        if (overlaps(x, z, obstacles, 1.2)) continue
        const kind = road.isLenin ? (r.chance(0.85) ? 'poplar' : 'birch') : r.chance(0.5) ? 'poplar' : 'birch'
        treeAt(r, kind, x, z)
      }
    }
  }

  // --- courtyard & park greenery ---
  const cyRand = rand.fork('courtyard-veg')
  for (const blk of plan.blocks) {
    for (const lot of blk.lots) {
      if (lot.kind !== 'courtyard' && lot.kind !== 'park') continue
      const r = cyRand.fork(`lot-${blk.id}-${Math.round(lot.rect.x)}`)
      const rect = lot.rect
      const area = rect.w * rect.d
      const isPark = lot.kind === 'park'

      // trees
      const nTrees = isPark ? Math.floor(area / 55) : Math.min(6, Math.floor(area / 160))
      for (let i = 0; i < nTrees; i++) {
        const x = rect.x + r.float(2, rect.w - 2)
        const z = rect.z + r.float(2, rect.d - 2)
        if (overlaps(x, z, obstacles, 1.5)) continue
        treeAt(r, r.chance(isPark ? 0.45 : 0.35) ? 'poplar' : 'birch', x, z)
      }

      // flat grass patches
      const patches = Math.max(1, Math.floor(area / (isPark ? 250 : 450)))
      for (let i = 0; i < patches; i++) {
        const px = rect.x + r.float(4, rect.w - 4)
        const pz = rect.z + r.float(4, rect.d - 4)
        const rad = r.float(3, Math.min(9, rect.w / 3))
        const spokes = 12
        const pts: number[] = [px, GROUND_Y + 0.005, pz]
        for (let s = 0; s <= spokes; s++) {
          const a = (s / spokes) * Math.PI * 2
          const rr = rad * (0.6 + 0.4 * Math.abs(hash3(px + Math.cos(a) * 3, s, pz + Math.sin(a) * 3)))
          pts.push(px + Math.cos(a) * rr * r.float(0.9, 1.1), GROUND_Y + 0.005, pz + Math.sin(a) * rr)
        }
        const geo = new THREE.BufferGeometry()
        geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pts), 3))
        const idx: number[] = []
        for (let s = 1; s <= spokes; s++) idx.push(0, s + 1, s)
        geo.setIndex(idx)
        geo.computeVertexNormals()
        // planar UVs
        const posA = geo.getAttribute('position')
        const uvs = new Float32Array(posA.count * 2)
        for (let v = 0; v < posA.count; v++) {
          uvs[v * 2] = posA.getX(v) / 6
          uvs[v * 2 + 1] = posA.getZ(v) / 6
        }
        geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2))
        tintGeometry(geo, new THREE.Color('#ffffff').multiplyScalar(r.float(0.85, 1.05)))
        b.push('grassPatch', geo)
      }

      // swaying tufts
      const nTufts = Math.floor(area / (isPark ? 10 : 16))
      for (let i = 0; i < nTufts; i++) {
        const x = rect.x + r.float(1, rect.w - 1)
        const z = rect.z + r.float(1, rect.d - 1)
        if (overlaps(x, z, obstacles, 0.3)) continue
        addTuft(b, r, r.chance(0.3) ? 'tuftDry' : 'tuftGreen', x, z, GROUND_Y, r.float(0.22, 0.5))
        tufts++
      }

      // bushes along lot edges
      const nBush = isPark ? Math.floor(area / 200) : r.int(0, 3)
      for (let i = 0; i < nBush; i++) {
        const edge = r.int(0, 4)
        const x = edge < 2 ? rect.x + r.float(1, rect.w - 1) : edge === 2 ? rect.x + 1.2 : rect.x + rect.w - 1.2
        const z = edge === 0 ? rect.z + 1.2 : edge === 1 ? rect.z + rect.d - 1.2 : rect.z + r.float(1, rect.d - 1)
        if (overlaps(x, z, obstacles, 0.8)) continue
        addBush(b, r, x, z, GROUND_Y)
        bushes++
      }
    }
  }

  // --- weeds along curbs (through the pavement cracks) ---
  const weedRand = rand.fork('weeds')
  for (const run of plan.curbs) {
    const r = weedRand.fork(`c-${Math.round(run.x)}-${Math.round(run.z)}`)
    let t = r.float(1, 4)
    while (t < run.length - 1) {
      if (r.chance(0.4)) {
        const inset = 0.35
        const x = run.axis === 'ns' ? run.x + inset : run.x + t
        const z = run.axis === 'ns' ? run.z + t : run.z + inset
        addTuft(b, r, 'tuftDry', x + r.gauss() * 0.1, z + r.gauss() * 0.1, SIDEWALK_Y, r.float(0.1, 0.24))
        tufts++
      }
      t += r.float(2.5, 7)
    }
  }

  // --- weeds against building plinths ---
  {
    const r = weedRand.fork('plinths')
    for (const o of obstacles) {
      if (o.w < 8 || !r.chance(0.5)) continue
      const n = Math.floor(o.w / 6)
      for (let i = 0; i < n; i++) {
        const x = o.x + r.float(0.5, o.w - 0.5)
        const z = r.chance(0.5) ? o.z - 0.35 : o.z + o.d + 0.35
        addTuft(b, r, r.chance(0.6) ? 'tuftDry' : 'tuftGreen', x, z, GROUND_Y, r.float(0.15, 0.3))
        tufts++
      }
    }
  }

  // --- materials ---
  const texRand = rand.fork('flora-tex')
  const foliageMat = new THREE.MeshLambertMaterial({ vertexColors: true })
  const tuftGreenMat = new THREE.MeshLambertMaterial({
    map: tuftTexture(texRand.fork('green'), { dry: false }),
    vertexColors: true,
    transparent: true,
    alphaTest: 0.35,
    side: THREE.DoubleSide,
  })
  const tuftDryMat = new THREE.MeshLambertMaterial({
    map: tuftTexture(texRand.fork('dry'), { dry: true }),
    vertexColors: true,
    transparent: true,
    alphaTest: 0.35,
    side: THREE.DoubleSide,
  })
  wind.enable(foliageMat)
  wind.enable(tuftGreenMat)
  wind.enable(tuftDryMat)

  const materials: Record<string, THREE.Material> = {
    foliage: foliageMat,
    tuftGreen: tuftGreenMat,
    tuftDry: tuftDryMat,
    bark: new THREE.MeshLambertMaterial({ map: barkTexture(texRand.fork('bark')), vertexColors: true }),
    birchBark: new THREE.MeshLambertMaterial({ map: birchBarkTexture(texRand.fork('birch')), vertexColors: true }),
    grassPatch: new THREE.MeshLambertMaterial({ map: grassPatchTexture(texRand.fork('patch')), vertexColors: true }),
  }
  buildBuckets(b.map, materials, group)

  return { group, colliders, stats: { trees, tufts, bushes } }
}
