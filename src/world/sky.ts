import * as THREE from 'three'
import type { DaylightState } from './daylight'

/**
 * Overcast sky dome: view-direction gradient + two layers of drifting FBM
 * clouds + a dim smudge where the sun hides behind the deck. Hash dither
 * kills banding on the long grey gradients.
 */

const VERT = /* glsl */ `
  varying vec3 vDir;
  void main() {
    vDir = normalize(position);
    vec4 pos = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    gl_Position = pos.xyww;
  }
`

const FRAG = /* glsl */ `
  precision highp float;
  varying vec3 vDir;
  uniform vec3 uZenith;
  uniform vec3 uHorizon;
  uniform vec3 uGroundHaze;
  uniform vec3 uSunDir;
  uniform float uSunGlow;
  uniform float uTime;

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453);
  }
  float vnoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
      mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
      u.y);
  }
  float fbm(vec2 p) {
    float v = 0.0;
    float a = 0.55;
    for (int i = 0; i < 4; i++) {
      v += a * vnoise(p);
      p = p * 2.13 + vec2(17.3, 9.1);
      a *= 0.5;
    }
    return v;
  }

  void main() {
    float y = vDir.y;
    vec3 col;
    if (y >= 0.0) {
      float t = pow(clamp(y, 0.0, 1.0), 0.45);
      col = mix(uHorizon, uZenith, t);

      // project view ray onto two cloud planes; nearer the horizon the
      // clouds squash together, which sells the overcast deck
      float denom = max(y, 0.045);
      vec2 p1 = vDir.xz / denom;
      vec2 p2 = vDir.xz / denom;

      float c1 = fbm(p1 * 0.6 + vec2(uTime * 0.006, uTime * 0.0022));
      float c2 = fbm(p2 * 1.7 + vec2(-uTime * 0.0085, uTime * 0.004) + 31.7);

      // cloud deck: darker bases and lighter tears
      float deck = c1 * 0.7 + c2 * 0.3;
      float horizonFade = smoothstep(0.0, 0.15, y);
      vec3 dark = col * 0.80;
      vec3 light = col * 1.115 + vec3(0.016, 0.013, 0.008);
      col = mix(col, mix(dark, light, smoothstep(0.30, 0.80, deck)), 0.9 * horizonFade);

      // the sun as a bright smudge behind the deck
      float sunAmount = pow(max(dot(vDir, uSunDir), 0.0), 18.0);
      float thin = smoothstep(0.45, 0.8, deck); // shine through thinner cloud
      col += uSunGlow * sunAmount * (0.10 + 0.22 * thin) * vec3(1.0, 0.93, 0.8);
    } else {
      float t = clamp(-y * 6.0, 0.0, 1.0);
      col = mix(uHorizon, uGroundHaze, t);
    }
    col += (hash(gl_FragCoord.xy) - 0.5) * (1.5 / 255.0);
    gl_FragColor = vec4(col, 1.0);
  }
`

export class Sky {
  readonly mesh: THREE.Mesh
  private readonly uniforms: Record<string, THREE.IUniform>

  constructor() {
    const geo = new THREE.SphereGeometry(900, 32, 16)
    this.uniforms = {
      uZenith: { value: new THREE.Color('#9aa0a3') },
      uHorizon: { value: new THREE.Color('#c8c2b3') },
      uGroundHaze: { value: new THREE.Color('#a29d90') },
      uSunDir: { value: new THREE.Vector3(0.4, 0.25, -0.88).normalize() },
      uSunGlow: { value: 0.55 },
      uTime: { value: 0 },
    }
    const mat = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms: this.uniforms,
      side: THREE.BackSide,
      depthWrite: false,
    })
    this.mesh = new THREE.Mesh(geo, mat)
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = -1
  }

  applyDaylight(d: DaylightState, sunDir: THREE.Vector3): void {
    ;(this.uniforms['uZenith'] as THREE.IUniform<THREE.Color>).value.copy(d.skyZenith)
    ;(this.uniforms['uHorizon'] as THREE.IUniform<THREE.Color>).value.copy(d.skyHorizon)
    ;(this.uniforms['uGroundHaze'] as THREE.IUniform<THREE.Color>).value.copy(d.skyHaze)
    ;(this.uniforms['uSunDir'] as THREE.IUniform<THREE.Vector3>).value.copy(sunDir)
    ;(this.uniforms['uSunGlow'] as THREE.IUniform<number>).value = d.sunGlow
  }

  update(time: number): void {
    ;(this.uniforms['uTime'] as THREE.IUniform<number>).value = time
  }
}
