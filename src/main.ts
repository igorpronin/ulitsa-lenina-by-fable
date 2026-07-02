import * as THREE from 'three'
import { Engine } from './core/engine'
import { readParams } from './core/params'
import { Rand } from './core/rng'
import { FlyCamera } from './controls/flycam'
import { Sky } from './world/sky'
import { makeGround } from './world/ground'
import { installQAHooks } from './qa/hooks'

function blocked(message: string): void {
  const el = document.getElementById('blocker')
  if (el) {
    el.innerHTML = message
    el.classList.add('visible')
  }
}

function supportsWebGL2(): boolean {
  try {
    const canvas = document.createElement('canvas')
    return canvas.getContext('webgl2') !== null
  } catch {
    return false
  }
}

function isMobile(): boolean {
  return /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) && !('chrome' in window && window.innerWidth > 1100)
}

function boot(): void {
  if (isMobile()) {
    blocked('УЛИЦА / ULITSA<br><br>This is a walkable town — it needs a keyboard and a mouse.<br>Please visit from a computer.')
    return
  }
  if (!supportsWebGL2()) {
    blocked('УЛИЦА / ULITSA<br><br>This browser does not support WebGL2, which this demo requires.<br>Try a current Chrome, Firefox or Safari on a desktop.')
    return
  }

  const params = readParams()
  const root = new Rand(params.seed)
  const engine = new Engine(params)

  const sky = new Sky()
  engine.scene.add(sky.mesh)

  engine.scene.add(makeGround(root.fork('ground')))

  // Overcast lighting: soft hemisphere fill + a weak, low, warm-grey sun.
  const hemi = new THREE.HemisphereLight('#c5c8c1', '#6e6a61', 2.1)
  engine.scene.add(hemi)
  const sun = new THREE.DirectionalLight('#cfc4ae', 0.6)
  sun.position.set(-40, 28, -25)
  engine.scene.add(sun)

  // Gentle distance haze — mood, not a draw-distance cover (far plane is
  // beyond the fog tail and the whole 800 m ground stays visible).
  engine.scene.fog = new THREE.Fog('#b7b1a2', 120, 750)

  const fly = new FlyCamera(engine.camera, engine.renderer.domElement)
  engine.onUpdate((dt) => fly.update(dt))

  // fade the hint after first pointer lock
  document.addEventListener('pointerlockchange', () => {
    document.getElementById('hint')?.classList.add('hidden')
  }, { once: true })

  engine.start()

  installQAHooks({
    ready: true,
    seed: params.seed,
    frameCount: () => engine.frameCount,
    setCamera: (pos, target) => fly.setPose(pos, target),
  })
}

boot()
