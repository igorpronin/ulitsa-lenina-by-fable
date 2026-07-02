import * as THREE from 'three'
import type { UlitsaParams } from './params'

/**
 * Owns the renderer, scene, camera and the frame loop. Systems register
 * update callbacks; the engine hands them a clamped dt and an absolute time
 * that respects ?freeze for deterministic QA screenshots.
 */
export class Engine {
  readonly renderer: THREE.WebGLRenderer
  readonly scene: THREE.Scene
  readonly camera: THREE.PerspectiveCamera

  private readonly updaters: Array<(dt: number, time: number) => void> = []
  private readonly frozen: number | null
  private elapsed = 0
  private lastNow: number | null = null
  frameCount = 0

  constructor(params: UlitsaParams) {
    this.frozen = params.freezeTime

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
      // keeps the back buffer readable so headless screenshots are reliable;
      // negligible cost on desktop GPUs
      preserveDrawingBuffer: true,
    })
    this.renderer.setSize(window.innerWidth, window.innerHeight)
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5))
    this.renderer.outputColorSpace = THREE.SRGBColorSpace
    document.body.appendChild(this.renderer.domElement)

    this.scene = new THREE.Scene()

    this.camera = new THREE.PerspectiveCamera(
      62,
      window.innerWidth / window.innerHeight,
      0.1,
      1200,
    )
    this.camera.position.set(0, 1.7, 8)

    window.addEventListener('resize', () => {
      this.camera.aspect = window.innerWidth / window.innerHeight
      this.camera.updateProjectionMatrix()
      this.renderer.setSize(window.innerWidth, window.innerHeight)
      this.onResize?.()
    })
  }

  /** Replaces the default direct render (used by the post pipeline). */
  renderFrame: ((time: number) => void) | null = null
  /** Called after the renderer resizes. */
  onResize: (() => void) | null = null

  onUpdate(fn: (dt: number, time: number) => void): void {
    this.updaters.push(fn)
  }

  /** Current world time in seconds (pinned when ?freeze is set). */
  get time(): number {
    return this.frozen ?? this.elapsed
  }

  start(): void {
    this.renderer.setAnimationLoop((now: number) => {
      const dt = this.lastNow === null ? 1 / 60 : Math.min((now - this.lastNow) / 1000, 0.1)
      this.lastNow = now
      if (this.frozen === null) this.elapsed += dt

      const t = this.time
      const step = this.frozen === null ? dt : 0
      for (const fn of this.updaters) fn(step, t)

      if (this.renderFrame) this.renderFrame(t)
      else this.renderer.render(this.scene, this.camera)
      this.frameCount++
    })
  }
}
