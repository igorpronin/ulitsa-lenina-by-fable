import * as THREE from 'three'
import type { Rect, TownPlan } from '../town/layout'
import { GROUND_Y, ROAD_Y, SIDEWALK_Y } from '../town/surfaces'
import type { CameraPose } from '../qa/hooks'

/**
 * First-person walker. Chosen over third-person: this world is about being
 * inside the mood, and a procedural-only project has no business faking a
 * believable human from primitives at screen center.
 *
 * - capsule (r=0.35) vs AABB colliders on a spatial hash, two-pass push-out
 * - ground height from the town plan (roads 0 / dirt 0.12 / sidewalk 0.15),
 *   15 cm curbs are climbable steps, vertical motion is spring-damped
 * - head-bob driven by distance walked, not time — stops when you stop
 * - number keys jump to composed bookmarks; G toggles a guided walk
 */

const EYE = 1.62
const RADIUS = 0.35
const WALK_SPEED = 2.0
const BRISK_SPEED = 3.6
const STEP_MAX = 0.28

interface Cell {
  rects: Rect[]
}

class ColliderGrid {
  private readonly cells = new Map<string, Cell>()
  private readonly size = 8

  constructor(colliders: readonly Rect[]) {
    for (const r of colliders) {
      const x0 = Math.floor(r.x / this.size)
      const x1 = Math.floor((r.x + r.w) / this.size)
      const z0 = Math.floor(r.z / this.size)
      const z1 = Math.floor((r.z + r.d) / this.size)
      for (let cx = x0; cx <= x1; cx++) {
        for (let cz = z0; cz <= z1; cz++) {
          const key = `${cx},${cz}`
          let cell = this.cells.get(key)
          if (!cell) {
            cell = { rects: [] }
            this.cells.set(key, cell)
          }
          cell.rects.push(r)
        }
      }
    }
  }

  nearby(x: number, z: number): readonly Rect[] {
    const cx = Math.floor(x / this.size)
    const cz = Math.floor(z / this.size)
    const out: Rect[] = []
    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        const cell = this.cells.get(`${cx + dx},${cz + dz}`)
        if (cell) out.push(...cell.rects)
      }
    }
    return out
  }
}

export class Walker {
  /** feet position */
  private readonly pos = new THREE.Vector3()
  private yaw = 0
  private pitch = 0
  private readonly keys = new Set<string>()
  private readonly grid: ColliderGrid
  private bobPhase = 0
  private bobAmount = 0
  private vertical: number // smoothed eye Y
  private guided = false
  private guidedT = 0
  private cameraDetached = false

  constructor(
    private readonly camera: THREE.PerspectiveCamera,
    domElement: HTMLElement,
    private readonly plan: TownPlan,
    colliders: readonly Rect[],
    private readonly bookmarks: Record<string, CameraPose>,
    spawn: CameraPose,
  ) {
    this.grid = new ColliderGrid(colliders)
    this.pos.set(spawn.pos[0], 0, spawn.pos[2])
    this.pos.y = this.groundAt(this.pos.x, this.pos.z)
    this.vertical = this.pos.y + EYE
    const dir = new THREE.Vector3(...spawn.target).sub(new THREE.Vector3(...spawn.pos))
    this.yaw = Math.atan2(-dir.x, -dir.z)
    this.pitch = 0

    domElement.addEventListener('click', () => {
      if (document.pointerLockElement !== domElement) domElement.requestPointerLock()
    })
    document.addEventListener('mousemove', (e) => {
      if (document.pointerLockElement !== domElement) return
      this.yaw -= e.movementX * 0.0021
      this.pitch -= e.movementY * 0.0021
      this.pitch = Math.max(-1.48, Math.min(1.48, this.pitch))
      this.cameraDetached = false
      this.guided = false
    })
    document.addEventListener('keydown', (e) => {
      this.keys.add(e.code)
      if (e.code === 'KeyG') {
        this.guided = !this.guided
        this.guidedT = 0
      }
      // bookmark teleports
      const idx = ['Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5', 'Digit6'].indexOf(e.code)
      if (idx >= 0) {
        const names = Object.keys(this.bookmarks)
        const name = names[idx]
        if (name) {
          const b = this.bookmarks[name]
          if (b) this.teleport(b)
        }
      }
      if (['KeyW', 'KeyA', 'KeyS', 'KeyD'].includes(e.code)) {
        this.guided = false
        this.cameraDetached = false
      }
    })
    document.addEventListener('keyup', (e) => this.keys.delete(e.code))
    window.addEventListener('blur', () => this.keys.clear())
  }

  /** QA hook: place the camera exactly (detaches walking until next input). */
  setPose(pos: readonly [number, number, number], target: readonly [number, number, number]): void {
    this.cameraDetached = true
    this.camera.position.set(pos[0], pos[1], pos[2])
    const dir = new THREE.Vector3(target[0], target[1], target[2]).sub(this.camera.position)
    const yaw = Math.atan2(-dir.x, -dir.z)
    const pitch = Math.atan2(dir.y, Math.hypot(dir.x, dir.z))
    this.camera.quaternion.setFromEuler(new THREE.Euler(pitch, yaw, 0, 'YXZ'))
    // keep the walker underneath so movement resumes sensibly
    this.pos.set(pos[0], this.groundAt(pos[0], pos[2]), pos[2])
    this.vertical = pos[1]
    this.yaw = yaw
    this.pitch = pitch
  }

  private teleport(b: CameraPose): void {
    this.cameraDetached = false
    this.guided = false
    this.pos.set(b.pos[0], 0, b.pos[2])
    this.pos.y = this.groundAt(b.pos[0], b.pos[2])
    this.vertical = this.pos.y + EYE
    const dir = new THREE.Vector3(...b.target).sub(new THREE.Vector3(...b.pos))
    this.yaw = Math.atan2(-dir.x, -dir.z)
    this.pitch = Math.atan2(dir.y, Math.hypot(dir.x, dir.z)) * 0.5
  }

  /** Terrain height lookup from the plan partition. */
  groundAt(x: number, z: number): number {
    const inRect = (r: Rect): boolean => x >= r.x && x <= r.x + r.w && z >= r.z && z <= r.z + r.d
    for (const r of this.plan.sidewalkRects) if (inRect(r)) return SIDEWALK_Y
    if (this.plan.square && inRect(this.plan.square)) return GROUND_Y + 0.012
    for (const b of this.plan.blocks) if (inRect(b.outer)) return GROUND_Y
    for (const r of this.plan.roadRects) if (inRect(r)) return ROAD_Y
    for (const r of this.plan.intersectionRects) if (inRect(r)) return ROAD_Y
    return -0.03 // surrounding field
  }

  /** Push a circle out of nearby AABBs, two passes for corner cases. */
  private collide(x: number, z: number): { x: number; z: number } {
    let px = x
    let pz = z
    for (let pass = 0; pass < 2; pass++) {
      for (const r of this.grid.nearby(px, pz)) {
        const cx = Math.max(r.x, Math.min(px, r.x + r.w))
        const cz = Math.max(r.z, Math.min(pz, r.z + r.d))
        const dx = px - cx
        const dz = pz - cz
        const d2 = dx * dx + dz * dz
        if (d2 >= RADIUS * RADIUS) continue
        if (d2 > 1e-9) {
          const d = Math.sqrt(d2)
          px = cx + (dx / d) * RADIUS
          pz = cz + (dz / d) * RADIUS
        } else {
          // center inside the box: push out the nearest face
          const left = px - r.x
          const right = r.x + r.w - px
          const near = pz - r.z
          const far = r.z + r.d - pz
          const m = Math.min(left, right, near, far)
          if (m === left) px = r.x - RADIUS
          else if (m === right) px = r.x + r.w + RADIUS
          else if (m === near) pz = r.z - RADIUS
          else pz = r.z + r.d + RADIUS
        }
      }
    }
    return { x: px, z: pz }
  }

  update(dt: number): void {
    if (this.cameraDetached) return
    if (dt <= 0) {
      this.apply(0)
      return
    }

    let moveX = 0
    let moveZ = 0
    if (this.guided) {
      this.updateGuided(dt)
      return
    }

    const brisk = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight')
    const speed = brisk ? BRISK_SPEED : WALK_SPEED
    const wish = new THREE.Vector2()
    if (this.keys.has('KeyW')) wish.y -= 1
    if (this.keys.has('KeyS')) wish.y += 1
    if (this.keys.has('KeyA')) wish.x -= 1
    if (this.keys.has('KeyD')) wish.x += 1
    if (wish.lengthSq() > 0) {
      wish.normalize()
      const sin = Math.sin(this.yaw)
      const cos = Math.cos(this.yaw)
      // forward = (-sin, -cos), right = (cos, -sin); wish.y is -1 for W
      moveX = (wish.x * cos + wish.y * sin) * speed * dt
      moveZ = (-wish.x * sin + wish.y * cos) * speed * dt
    }

    this.step(moveX, moveZ, dt)
    this.apply(dt)
  }

  private step(moveX: number, moveZ: number, dt: number): void {
    const targetX = this.pos.x + moveX
    const targetZ = this.pos.z + moveZ

    // reject steps that are too tall (walls of height difference)
    const groundHere = this.groundAt(this.pos.x, this.pos.z)
    const groundThere = this.groundAt(targetX, targetZ)
    let nx = targetX
    let nz = targetZ
    if (groundThere - groundHere > STEP_MAX) {
      nx = this.pos.x
      nz = this.pos.z
    }

    const resolved = this.collide(nx, nz)
    // world bounds
    const lim = this.plan.extent + 60
    this.pos.x = Math.max(-lim, Math.min(lim, resolved.x))
    this.pos.z = Math.max(-lim, Math.min(lim, resolved.z))
    this.pos.y = this.groundAt(this.pos.x, this.pos.z)

    // head-bob from actual distance moved
    const moved = Math.hypot(this.pos.x - (targetX - moveX), this.pos.z - (targetZ - moveZ))
    const speedNow = dt > 0 ? moved / dt : 0
    this.bobPhase += moved * 0.55 * Math.PI
    const targetBob = speedNow > 0.3 ? Math.min(1, speedNow / WALK_SPEED) : 0
    this.bobAmount += (targetBob - this.bobAmount) * Math.min(1, dt * 6)
  }

  private updateGuided(dt: number): void {
    // slow stroll along Lenin street sidewalk, gaze drifting
    const lenin = this.plan.leninRoad
    if (!lenin) {
      this.guided = false
      return
    }
    this.guidedT += dt
    const range = this.plan.extent * 0.72
    const period = (range * 2) / 1.25 // out and back at 1.25 m/s
    const ph = (this.guidedT / period) % 2
    const along = (ph < 1 ? ph : 2 - ph) * range * 2 - range
    const off = lenin.halfWidth + lenin.sidewalk * 0.55
    const tx = lenin.axis === 'ns' ? lenin.center + off : along
    const tz = lenin.axis === 'ns' ? along : lenin.center + off

    // ease toward the path (also handles the moment G is pressed)
    this.pos.x += (tx - this.pos.x) * Math.min(1, dt * 1.5)
    this.pos.z += (tz - this.pos.z) * Math.min(1, dt * 1.5)
    this.pos.y = this.groundAt(this.pos.x, this.pos.z)

    const dirSign = ph < 1 ? -1 : 1
    const baseYaw = lenin.axis === 'ns' ? (dirSign > 0 ? 0 : Math.PI) : dirSign > 0 ? Math.PI / 2 : -Math.PI / 2
    const wander = Math.sin(this.guidedT * 0.21) * 0.5 + Math.sin(this.guidedT * 0.073) * 0.3
    const targetYaw = baseYaw + wander
    let dy = targetYaw - this.yaw
    while (dy > Math.PI) dy -= Math.PI * 2
    while (dy < -Math.PI) dy += Math.PI * 2
    this.yaw += dy * Math.min(1, dt * 0.8)
    this.pitch += (Math.sin(this.guidedT * 0.13) * 0.06 - this.pitch) * Math.min(1, dt * 0.5)

    this.bobPhase += 1.25 * dt * 0.55 * Math.PI
    this.bobAmount += (0.62 - this.bobAmount) * Math.min(1, dt * 2)
    this.apply(dt)
  }

  private apply(dt: number): void {
    // spring the vertical toward ground+eye so curbs feel like steps
    const targetY = this.pos.y + EYE
    const k = dt > 0 ? Math.min(1, dt * 10) : 1
    this.vertical += (targetY - this.vertical) * k

    const bobY = Math.abs(Math.sin(this.bobPhase)) * 0.042 * this.bobAmount
    const bobRoll = Math.sin(this.bobPhase) * 0.006 * this.bobAmount
    const bobSway = Math.sin(this.bobPhase) * 0.02 * this.bobAmount

    const right = new THREE.Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw))
    this.camera.position.set(this.pos.x, this.vertical + bobY, this.pos.z).addScaledVector(right, bobSway)
    this.camera.quaternion.setFromEuler(new THREE.Euler(this.pitch, this.yaw, bobRoll, 'YXZ'))
  }

  /** In-page regression checks for the QA harness. */
  selfTest(): { ok: boolean; details: string[] } {
    const details: string[] = []
    let ok = true

    // ground heights: road center vs sidewalk
    const lenin = this.plan.leninRoad
    if (lenin) {
      const rx = lenin.axis === 'ns' ? lenin.center : 0
      const rz = lenin.axis === 'ns' ? 0 : lenin.center
      const road = this.groundAt(rx, rz)
      if (Math.abs(road - ROAD_Y) > 1e-6) {
        ok = false
        details.push(`road height ${road} ≠ ${ROAD_Y}`)
      } else details.push('road height ok')
    }
    const sw = this.plan.sidewalkRects[0]
    if (sw) {
      const h = this.groundAt(sw.x + sw.w / 2, sw.z + sw.d / 2)
      if (Math.abs(h - SIDEWALK_Y) > 1e-6) {
        ok = false
        details.push(`sidewalk height ${h} ≠ ${SIDEWALK_Y}`)
      } else details.push('sidewalk height ok')
    }

    // collision: a point at a collider center must be pushed out
    const sample = this.grid.nearby(this.pos.x, this.pos.z)[0]
    const any = sample ?? null
    if (any) {
      const inside = this.collide(any.x + any.w / 2, any.z + any.d / 2)
      const still =
        inside.x > any.x + 0.01 && inside.x < any.x + any.w - 0.01 && inside.z > any.z + 0.01 && inside.z < any.z + any.d - 0.01
      if (still) {
        ok = false
        details.push('collision failed to push out of AABB')
      } else details.push('collision push-out ok')
    } else {
      details.push('no collider near spawn (skipped push-out test)')
    }

    return { ok, details }
  }
}
