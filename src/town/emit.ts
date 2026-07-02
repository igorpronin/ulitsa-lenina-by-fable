import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import type { Facing, WindowSpot } from '../gfx/windows'

/**
 * Shared geometry-emission helpers for the building and prop generators.
 * Builders work in a local frame (front facing -z), Emit transforms into
 * world space and buckets geometry per material for merging.
 */

export interface UvConf {
  ox: number
  oy: number
  oz: number
  ws: number
  fh: number
}

export const WHITE = new THREE.Color(1, 1, 1)

export function tintGeometry(geo: THREE.BufferGeometry, color: THREE.Color): void {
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
export function remapWallUv(geo: THREE.BufferGeometry, conf: UvConf): void {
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

export class Emit {
  constructor(
    private readonly buckets: Map<string, THREE.BufferGeometry[]>,
    private readonly windows: WindowSpot[],
    private matrix: THREE.Matrix4,
  ) {}

  /** Re-point this emitter at a new local→world transform. */
  setMatrix(m: THREE.Matrix4): void {
    this.matrix = m
  }

  /** Add an already-positioned world-space geometry. */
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

  /** Add a local-frame geometry: tint, transform, bucket. */
  local(bucket: string, geo: THREE.BufferGeometry, tint: THREE.Color = WHITE, uv?: UvConf): void {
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
    this.local(bucket, geo, tint, uv ?? { ox: 0, oy: 0, oz: 0, ws: 2, fh: 2 })
  }

  /** Box rotated around Y before placement (angled props). */
  boxRot(
    bucket: string,
    w: number,
    h: number,
    d: number,
    cx: number,
    cy: number,
    cz: number,
    yaw: number,
    tint: THREE.Color = WHITE,
  ): void {
    const geo = new THREE.BoxGeometry(w, h, d)
    geo.rotateY(yaw)
    geo.translate(cx, cy, cz)
    this.local(bucket, geo, tint)
  }

  /** Box tilted around X or Z (leaning poles, arms). */
  boxTilt(
    bucket: string,
    w: number,
    h: number,
    d: number,
    cx: number,
    cy: number,
    cz: number,
    axis: 'x' | 'z',
    angle: number,
    tint: THREE.Color = WHITE,
  ): void {
    const geo = new THREE.BoxGeometry(w, h, d)
    if (axis === 'x') geo.rotateX(angle)
    else geo.rotateZ(angle)
    geo.translate(cx, cy, cz)
    this.local(bucket, geo, tint)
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
    this.local(bucket, geo, tint)
  }

  sphere(bucket: string, r: number, cx: number, cy: number, cz: number, tint: THREE.Color = WHITE, segments = 8): void {
    const geo = new THREE.SphereGeometry(r, segments, Math.max(4, Math.floor(segments * 0.75)))
    geo.translate(cx, cy, cz)
    this.local(bucket, geo, tint)
  }

  cone(bucket: string, r: number, h: number, cx: number, cy: number, cz: number, tint: THREE.Color = WHITE, segments = 10): void {
    const geo = new THREE.ConeGeometry(r, h, segments)
    geo.translate(cx, cy, cz)
    this.local(bucket, geo, tint)
  }

  /** Single quad in the local XZ or XY plane. */
  quad(
    bucket: string,
    w: number,
    h: number,
    cx: number,
    cy: number,
    cz: number,
    facing: Facing | 'up',
    tint: THREE.Color = WHITE,
  ): void {
    const geo = new THREE.PlaneGeometry(w, h)
    switch (facing) {
      case 'up':
        geo.rotateX(-Math.PI / 2)
        break
      case '+x':
        geo.rotateY(Math.PI / 2)
        break
      case '-x':
        geo.rotateY(-Math.PI / 2)
        break
      case '+z':
        break
      case '-z':
        geo.rotateY(Math.PI)
        break
    }
    geo.translate(cx, cy, cz)
    this.local(bucket, geo, tint)
  }

  /** Ground-contact shadow blob. */
  shadow(w: number, d: number, cx: number, cz: number): void {
    const geo = new THREE.PlaneGeometry(w, d)
    geo.rotateX(-Math.PI / 2)
    geo.translate(cx, 0.025, cz)
    this.local('contactShadow', geo, WHITE)
  }

  window(spot: WindowSpot): void {
    const p = new THREE.Vector3(spot.x, spot.y, spot.z).applyMatrix4(this.matrix)
    const n = facingVector(spot.facing).transformDirection(this.matrix)
    this.windows.push({ ...spot, x: p.x, y: p.y, z: p.z, facing: snapFacing(n) })
  }

  worldPoint(x: number, y: number, z: number): THREE.Vector3 {
    return new THREE.Vector3(x, y, z).applyMatrix4(this.matrix)
  }
}

export function facingVector(f: Facing): THREE.Vector3 {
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

export function snapFacing(v: THREE.Vector3): Facing {
  if (Math.abs(v.x) > Math.abs(v.z)) return v.x > 0 ? '+x' : '-x'
  return v.z > 0 ? '+z' : '-z'
}

/** Merge buckets into meshes with the given material table. */
export function buildBuckets(
  buckets: Map<string, THREE.BufferGeometry[]>,
  materials: Record<string, THREE.Material>,
  group: THREE.Group,
): void {
  for (const [name, geoms] of buckets) {
    const mat = materials[name]
    if (!mat) {
      console.warn(`no material for bucket ${name}`)
      continue
    }
    const merged = mergeBufferGeometriesSafe(geoms)
    if (!merged) continue
    for (const g of geoms) g.dispose()
    const mesh = new THREE.Mesh(merged, mat)
    if (name === 'contactShadow') mesh.renderOrder = 2
    group.add(mesh)
  }
}

function mergeBufferGeometriesSafe(geoms: THREE.BufferGeometry[]): THREE.BufferGeometry | null {
  if (geoms.length === 0) return null
  return mergeGeometries(geoms)
}
