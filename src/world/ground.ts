import * as THREE from 'three'
import { Rand } from '../core/rng'

/**
 * Phase-1 placeholder ground: a large plane with seeded per-vertex tonal
 * variation so it reads as dirt/old asphalt rather than a flat poster color.
 * Replaced by the real street/lot surfaces in Phase 2.
 */
export function makeGround(rand: Rand): THREE.Mesh {
  const size = 800
  const segments = 96
  const geo = new THREE.PlaneGeometry(size, size, segments, segments)
  geo.rotateX(-Math.PI / 2)

  const base = new THREE.Color('#7d786c')
  const vertexCount = geo.getAttribute('position').count
  const colors = new Float32Array(vertexCount * 3)
  const c = new THREE.Color()
  for (let i = 0; i < vertexCount; i++) {
    const v = rand.gauss() * 0.045
    c.copy(base).offsetHSL(rand.gauss() * 0.004, rand.gauss() * 0.01, v)
    colors[i * 3] = c.r
    colors[i * 3 + 1] = c.g
    colors[i * 3 + 2] = c.b
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3))

  const mat = new THREE.MeshLambertMaterial({ vertexColors: true })
  const mesh = new THREE.Mesh(geo, mat)
  mesh.position.y = -0.03 // below the town surfaces
  mesh.receiveShadow = true
  return mesh
}
