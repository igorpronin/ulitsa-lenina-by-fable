import * as THREE from 'three'
import { Rand } from '../core/rng'

/**
 * Optional light drizzle (?rain=1): a box of streak line-segments that
 * follows the camera; each drop wraps vertically in the shader. Subtle by
 * design — it's drizzle, not a storm.
 */

const VERT = /* glsl */ `
  attribute float aTip;
  attribute float aPhase;
  uniform float uTime;
  varying float vFade;
  void main() {
    vec3 p = position;
    float h = 24.0;
    float fall = mod(p.y - uTime * 5.2 + aPhase * h, h);
    p.y = fall + aTip * 0.42;
    // gentle wind slant
    p.x += (fall / h) * 1.4;
    vFade = smoothstep(0.0, 2.0, fall) * (1.0 - smoothstep(h - 4.0, h, fall));
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
  }
`

const FRAG = /* glsl */ `
  precision mediump float;
  varying float vFade;
  uniform vec3 uColor;
  void main() {
    gl_FragColor = vec4(uColor, 0.14 * vFade);
  }
`

export class Rain {
  readonly object: THREE.LineSegments
  private readonly uTime = { value: 0 }

  constructor(rand: Rand) {
    const drops = 900
    const positions = new Float32Array(drops * 2 * 3)
    const tips = new Float32Array(drops * 2)
    const phases = new Float32Array(drops * 2)
    for (let i = 0; i < drops; i++) {
      const x = rand.float(-22, 22)
      const y = rand.float(0, 24)
      const z = rand.float(-22, 22)
      const phase = rand.float(0, 1)
      for (let v = 0; v < 2; v++) {
        const o = (i * 2 + v) * 3
        positions[o] = x
        positions[o + 1] = y
        positions[o + 2] = z
        tips[i * 2 + v] = v
        phases[i * 2 + v] = phase
      }
    }
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3))
    geo.setAttribute('aTip', new THREE.BufferAttribute(tips, 1))
    geo.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1))
    const mat = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms: {
        uTime: this.uTime,
        uColor: { value: new THREE.Color('#8f918e') },
      },
      transparent: true,
      depthWrite: false,
    })
    this.object = new THREE.LineSegments(geo, mat)
    this.object.frustumCulled = false
  }

  update(time: number, cameraPos: THREE.Vector3): void {
    this.uTime.value = time
    // follow the camera at ground level
    this.object.position.set(cameraPos.x, 0, cameraPos.z)
  }
}
