import * as THREE from 'three'

/**
 * Free-fly debug camera: pointer-lock look, WASD move, Q/E down/up,
 * Shift for speed. Replaced by the grounded walker in Phase 7 (this stays
 * as a debug mode).
 */
export class FlyCamera {
  private yaw: number
  private pitch = 0
  private readonly keys = new Set<string>()
  private readonly velocity = new THREE.Vector3()

  constructor(
    private readonly camera: THREE.PerspectiveCamera,
    domElement: HTMLElement,
  ) {
    const euler = new THREE.Euler().setFromQuaternion(camera.quaternion, 'YXZ')
    this.yaw = euler.y
    this.pitch = euler.x

    domElement.addEventListener('click', () => {
      if (document.pointerLockElement !== domElement) domElement.requestPointerLock()
    })

    document.addEventListener('mousemove', (e) => {
      if (document.pointerLockElement !== domElement) return
      this.yaw -= e.movementX * 0.0022
      this.pitch -= e.movementY * 0.0022
      this.pitch = Math.max(-1.52, Math.min(1.52, this.pitch))
    })

    document.addEventListener('keydown', (e) => this.keys.add(e.code))
    document.addEventListener('keyup', (e) => this.keys.delete(e.code))
    window.addEventListener('blur', () => this.keys.clear())
  }

  update(dt: number): void {
    this.camera.quaternion.setFromEuler(new THREE.Euler(this.pitch, this.yaw, 0, 'YXZ'))

    const speed = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') ? 28 : 7
    const wish = new THREE.Vector3()
    if (this.keys.has('KeyW')) wish.z -= 1
    if (this.keys.has('KeyS')) wish.z += 1
    if (this.keys.has('KeyA')) wish.x -= 1
    if (this.keys.has('KeyD')) wish.x += 1
    if (wish.lengthSq() > 0) wish.normalize().applyQuaternion(this.camera.quaternion)
    if (this.keys.has('KeyE')) wish.y += 1
    if (this.keys.has('KeyQ')) wish.y -= 1

    const accel = 10
    this.velocity.lerp(wish.multiplyScalar(speed), Math.min(1, accel * dt))
    this.camera.position.addScaledVector(this.velocity, dt)
    if (this.camera.position.y < 0.4) this.camera.position.y = 0.4
  }

  /** For QA: place the camera exactly (position + look-at). */
  setPose(pos: readonly [number, number, number], target: readonly [number, number, number]): void {
    this.camera.position.set(pos[0], pos[1], pos[2])
    const dir = new THREE.Vector3(target[0], target[1], target[2]).sub(this.camera.position)
    this.yaw = Math.atan2(-dir.x, -dir.z)
    this.pitch = Math.atan2(dir.y, Math.hypot(dir.x, dir.z))
    this.velocity.set(0, 0, 0)
    this.camera.quaternion.setFromEuler(new THREE.Euler(this.pitch, this.yaw, 0, 'YXZ'))
  }
}
