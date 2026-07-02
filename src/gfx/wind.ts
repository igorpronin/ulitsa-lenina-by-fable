import * as THREE from 'three'

/**
 * One wind system for everything that moves: tree foliage, grass, laundry,
 * wires, swing seats. Geometry carries an `aWind` float attribute (sway
 * amplitude in meters, 0 = rigid); the injected vertex chunk displaces
 * along the prevailing wind direction with two stacked sine bands plus a
 * per-position phase so nothing moves in lockstep.
 *
 * Driven by engine time, so ?freeze pins it for deterministic QA shots.
 */

const WIND_CHUNK = /* glsl */ `
  float windPhase = dot(worldWindPos.xz, vec2(0.081, 0.063));
  float windS =
    sin(uWindTime * 1.35 + windPhase) * 0.6 +
    sin(uWindTime * 2.83 + windPhase * 1.7 + 1.3) * 0.3 +
    sin(uWindTime * 5.9 + windPhase * 3.1) * 0.1;
  transformed.xz += vec2(0.74, 0.67) * (windS * aWind);
`

export class Wind {
  readonly uTime = { value: 0 }

  update(time: number): void {
    this.uTime.value = time
  }

  /**
   * Patch a built-in material so its vertices sway by their aWind attribute.
   * Works for Mesh and Line materials alike.
   */
  enable(mat: THREE.Material): void {
    const prev = mat.onBeforeCompile
    mat.onBeforeCompile = (shader, renderer) => {
      prev?.call(mat, shader, renderer)
      shader.uniforms['uWindTime'] = this.uTime
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
           attribute float aWind;
           uniform float uWindTime;`,
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
           vec3 worldWindPos = (modelMatrix * vec4(position, 1.0)).xyz;
           ${WIND_CHUNK}`,
        )
    }
    // three caches programs by material — make the variant unique
    mat.customProgramCacheKey = () => 'wind'
  }
}

/**
 * Attach an aWind attribute computed per-vertex. Must be called on every
 * geometry that goes into a wind-enabled material's bucket (merge requires
 * matching attributes).
 */
export function addWindAttribute(
  geo: THREE.BufferGeometry,
  amp: (x: number, y: number, z: number) => number,
): void {
  const pos = geo.getAttribute('position')
  const arr = new Float32Array(pos.count)
  for (let i = 0; i < pos.count; i++) {
    arr[i] = amp(pos.getX(i), pos.getY(i), pos.getZ(i))
  }
  geo.setAttribute('aWind', new THREE.BufferAttribute(arr, 1))
}
