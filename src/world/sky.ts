import * as THREE from 'three'

/**
 * Overcast sky dome: a big inverted sphere with a view-direction gradient.
 * Zenith is a flat grey; the horizon is "weak tea with milk". A hash dither
 * kills banding on the long grey gradient. Cloud layer comes in Phase 6.
 */

const VERT = /* glsl */ `
  varying vec3 vDir;
  void main() {
    vDir = normalize(position);
    vec4 pos = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    // pin to the far plane so the dome never clips
    gl_Position = pos.xyww;
  }
`

const FRAG = /* glsl */ `
  precision highp float;
  varying vec3 vDir;
  uniform vec3 uZenith;
  uniform vec3 uHorizon;
  uniform vec3 uGroundHaze;

  // cheap screen-space hash for dither
  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453);
  }

  void main() {
    float y = vDir.y;
    vec3 col;
    if (y >= 0.0) {
      float t = pow(clamp(y, 0.0, 1.0), 0.45);
      col = mix(uHorizon, uZenith, t);
    } else {
      float t = clamp(-y * 6.0, 0.0, 1.0);
      col = mix(uHorizon, uGroundHaze, t);
    }
    // dither to prevent banding in the flat grey gradient
    col += (hash(gl_FragCoord.xy) - 0.5) * (1.5 / 255.0);
    gl_FragColor = vec4(col, 1.0);
  }
`

export class Sky {
  readonly mesh: THREE.Mesh

  constructor() {
    const geo = new THREE.SphereGeometry(900, 32, 16)
    const mat = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms: {
        uZenith: { value: new THREE.Color('#9aa0a3') },
        uHorizon: { value: new THREE.Color('#c8c2b3') },
        uGroundHaze: { value: new THREE.Color('#a29d90') },
      },
      side: THREE.BackSide,
      depthWrite: false,
    })
    this.mesh = new THREE.Mesh(geo, mat)
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = -1
  }
}
