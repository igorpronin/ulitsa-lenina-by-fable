import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { Rand } from '../core/rng'
import type { Rect, TownPlan } from './layout'
import {
  asphaltTexture,
  concreteTilesTexture,
  concretePlainTexture,
  dirtTexture,
  type TileTexture,
} from '../gfx/textures'
import { addMacroWear } from '../gfx/macro'

/**
 * Turns the TownPlan into meshes: asphalt, sidewalks, curbs, block ground,
 * the plaza, puddles and faded road markings. Everything is merged per
 * material — the whole ground is ~7 draw calls.
 *
 * Height model: roads y=0, block ground y=0.12, sidewalks y=0.15,
 * curb tops y=0.155, plaza y=0.13. The 15 cm curb is real geometry.
 */

export const ROAD_Y = 0
export const GROUND_Y = 0.12
export const SIDEWALK_Y = 0.15

function rectsGeometry(rects: readonly Rect[], y: number, uvScale: number): THREE.BufferGeometry {
  const positions = new Float32Array(rects.length * 4 * 3)
  const uvs = new Float32Array(rects.length * 4 * 2)
  const normals = new Float32Array(rects.length * 4 * 3)
  const indices = new Uint32Array(rects.length * 6)

  rects.forEach((r, i) => {
    const corners = [
      [r.x, r.z],
      [r.x + r.w, r.z],
      [r.x + r.w, r.z + r.d],
      [r.x, r.z + r.d],
    ] as const
    for (let c = 0; c < 4; c++) {
      const corner = corners[c] as readonly [number, number]
      const vi = (i * 4 + c) * 3
      positions[vi] = corner[0]
      positions[vi + 1] = y
      positions[vi + 2] = corner[1]
      normals[vi] = 0
      normals[vi + 1] = 1
      normals[vi + 2] = 0
      const ui = (i * 4 + c) * 2
      uvs[ui] = corner[0] / uvScale
      uvs[ui + 1] = corner[1] / uvScale
    }
    const base = i * 4
    const ii = i * 6
    indices[ii] = base
    indices[ii + 1] = base + 2
    indices[ii + 2] = base + 1
    indices[ii + 3] = base
    indices[ii + 4] = base + 3
    indices[ii + 5] = base + 2
  })

  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3))
  geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3))
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2))
  geo.setIndex(new THREE.BufferAttribute(indices, 1))
  return geo
}

function groundMaterial(tile: TileTexture, wear: { scale?: number; amount?: number } = {}): THREE.MeshLambertMaterial {
  const mat = new THREE.MeshLambertMaterial({ map: tile.tex })
  addMacroWear(mat, wear)
  return mat
}

/** Irregular puddle blob as a triangle fan. */
function puddleGeometry(rand: Rand, cx: number, cz: number, y: number, radius: number): THREE.BufferGeometry {
  const spokes = 14
  const rs: number[] = []
  for (let i = 0; i < spokes; i++) rs.push(radius * (0.55 + 0.45 * rand.float()))
  // smooth the ring so it reads as water, not a splat
  const smooth: number[] = []
  for (let i = 0; i < spokes; i++) {
    const a = rs[(i + spokes - 1) % spokes] ?? radius
    const b = rs[i] ?? radius
    const c = rs[(i + 1) % spokes] ?? radius
    smooth.push((a + 2 * b + c) / 4)
  }
  const positions: number[] = [cx, y, cz]
  const stretch = rand.float(1.1, 1.7) // puddles are longer than wide
  for (let i = 0; i <= spokes; i++) {
    const th = (i / spokes) * Math.PI * 2
    const r = smooth[i % spokes] ?? radius
    positions.push(cx + Math.cos(th) * r * stretch, y, cz + Math.sin(th) * r)
  }
  const indices: number[] = []
  for (let i = 1; i <= spokes; i++) indices.push(0, i + 1, i)
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(positions), 3))
  geo.setIndex(indices)
  geo.computeVertexNormals()
  return geo
}

const PUDDLE_VERT = /* glsl */ `
  #include <fog_pars_vertex>
  varying vec3 vWorldPos;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    vec4 mvPosition = viewMatrix * wp;
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }
`

const PUDDLE_FRAG = /* glsl */ `
  #include <fog_pars_fragment>
  varying vec3 vWorldPos;
  uniform vec3 uDeep;
  uniform vec3 uSkyTint;
  void main() {
    vec3 viewDir = normalize(cameraPosition - vWorldPos);
    // grazing view → mirror of the overcast sky; steep view → dark wet ground
    float fresnel = pow(1.0 - max(viewDir.y, 0.0), 3.0);
    vec3 col = mix(uDeep, uSkyTint, 0.45 + 0.55 * fresnel);
    gl_FragColor = vec4(col, 1.0);
    #include <fog_fragment>
  }
`

export interface TownSurfaces {
  group: THREE.Group
}

export interface SurfaceMood {
  /** what the puddles reflect (sky horizon tone for the current hour) */
  puddleSky?: THREE.Color
}

export function buildTownSurfaces(plan: TownPlan, rand: Rand, mood: SurfaceMood = {}): TownSurfaces {
  const group = new THREE.Group()

  const texRand = rand.fork('textures')
  const asphalt = asphaltTexture(texRand.fork('asphalt'))
  const sidewalkTiles = concreteTilesTexture(texRand.fork('sidewalk'), {
    tiles: 4,
    base: '#8b8779',
    meters: 2,
  })
  const plazaTiles = concreteTilesTexture(texRand.fork('plaza'), {
    tiles: 6,
    base: '#93907f',
    meters: 6,
  })
  const dirt = dirtTexture(texRand.fork('dirt'))
  const curbTex = concretePlainTexture(texRand.fork('curb'))

  // --- asphalt ---
  const roadGeo = rectsGeometry([...plan.roadRects, ...plan.intersectionRects], ROAD_Y, asphalt.repeatMeters)
  const roadMat = groundMaterial(asphalt, { scale: 0.03, amount: 0.38 })
  group.add(new THREE.Mesh(roadGeo, roadMat))

  // --- sidewalks ---
  const swGeo = rectsGeometry(plan.sidewalkRects, SIDEWALK_Y, sidewalkTiles.repeatMeters)
  const swMat = groundMaterial(sidewalkTiles, { scale: 0.05, amount: 0.3 })
  group.add(new THREE.Mesh(swGeo, swMat))

  // --- block interior ground (packed dirt) ---
  const blockRects = plan.blocks.map((b) => b.outer)
  const dirtGeo = rectsGeometry(blockRects, GROUND_Y, dirt.repeatMeters)
  const dirtMat = groundMaterial(dirt, { scale: 0.04, amount: 0.35 })
  group.add(new THREE.Mesh(dirtGeo, dirtMat))

  // --- plaza ---
  if (plan.square) {
    const plazaGeo = rectsGeometry([plan.square], GROUND_Y + 0.012, plazaTiles.repeatMeters)
    const plazaMat = groundMaterial(plazaTiles, { scale: 0.06, amount: 0.22 })
    group.add(new THREE.Mesh(plazaGeo, plazaMat))
  }

  // --- curbs ---
  {
    const boxes: THREE.BufferGeometry[] = []
    const cw = 0.22
    for (const run of plan.curbs) {
      if (run.length < cw * 2) continue
      const w = run.axis === 'ns' ? cw : run.length
      const d = run.axis === 'ns' ? run.length : cw
      const box = new THREE.BoxGeometry(w, 0.175, d)
      box.translate(run.x + w / 2, -0.02 + 0.0875 + 0.09, run.z + d / 2) // top at 0.155
      boxes.push(box)
    }
    const merged = mergeGeometries(boxes)
    if (merged) {
      // planar-ish UVs so the concrete texture doesn't smear
      const pos = merged.getAttribute('position')
      const uv = merged.getAttribute('uv')
      for (let i = 0; i < pos.count; i++) {
        uv.setXY(i, (pos.getX(i) + pos.getZ(i)) / 2, pos.getY(i) * 2 + 0.3)
      }
      const mat = new THREE.MeshLambertMaterial({ map: curbTex.tex })
      group.add(new THREE.Mesh(merged, mat))
      for (const b of boxes) b.dispose()
    }
  }

  // --- puddles: pooled against curbs and in courtyard dips ---
  {
    const pRand = rand.fork('puddles')
    const geos: THREE.BufferGeometry[] = []
    for (const run of plan.curbs) {
      if (!pRand.chance(0.4) || run.length < 20) continue
      const n = pRand.int(1, 3)
      for (let i = 0; i < n; i++) {
        const along = pRand.float(0.15, 0.85) * run.length
        const radius = pRand.float(0.5, 1.4)
        // just off the curb, on the road
        const off = 0.35 + radius * 0.7
        const toRoad = offsetSign(run, plan)
        const cx = run.axis === 'ns' ? run.x + toRoad * off : run.x + along
        const cz = run.axis === 'ns' ? run.z + along : run.z + toRoad * off
        geos.push(puddleGeometry(pRand, cx, cz, ROAD_Y + 0.008, radius))
      }
    }
    for (const b of plan.blocks) {
      if (!pRand.chance(0.5)) continue
      const r = b.inner
      geos.push(
        puddleGeometry(
          pRand,
          pRand.float(r.x + 5, r.x + r.w - 5),
          pRand.float(r.z + 5, r.z + r.d - 5),
          GROUND_Y + 0.008,
          pRand.float(0.7, 1.8),
        ),
      )
    }
    const merged = mergeGeometries(geos)
    if (merged) {
      const mat = new THREE.ShaderMaterial({
        vertexShader: PUDDLE_VERT,
        fragmentShader: PUDDLE_FRAG,
        uniforms: THREE.UniformsUtils.merge([
          THREE.UniformsLib.fog,
          {
            uDeep: { value: new THREE.Color('#3b3d3c') },
            uSkyTint: { value: (mood.puddleSky ?? new THREE.Color('#b9b3a4')).clone() },
          },
        ]),
        fog: true,
      })
      group.add(new THREE.Mesh(merged, mat))
      for (const g of geos) g.dispose()
    }
  }

  // --- faded road markings on Lenin street ---
  if (plan.leninRoad) {
    const markGeos: THREE.BufferGeometry[] = []
    const lenin = plan.leninRoad
    const crossings = plan.roads.filter((r) => r.axis !== lenin.axis)
    const mRand = rand.fork('markings')

    // dashed center line between intersections
    const dash = 3
    const gap = 4.5
    const bands = crossings
      .map((c) => [c.center - c.halfWidth - 1, c.center + c.halfWidth + 1] as const)
      .sort((a, b) => a[0] - b[0])
    let t = -plan.extent + 4
    while (t < plan.extent - 4) {
      const inBand = bands.some(([lo, hi]) => t + dash > lo && t < hi)
      if (!inBand && mRand.chance(0.85)) {
        const rect: Rect =
          lenin.axis === 'ns'
            ? { x: lenin.center - 0.08, z: t, w: 0.16, d: dash }
            : { x: t, z: lenin.center - 0.08, w: dash, d: 0.16 }
        markGeos.push(rectsGeometry([rect], ROAD_Y + 0.006, 1))
      }
      t += dash + gap
    }

    // zebra crossings just outside each intersection
    for (const c of crossings) {
      for (const side of [-1, 1]) {
        if (!mRand.chance(0.8)) continue
        const zebraStart = c.center + side * (c.halfWidth + 1.2)
        for (let s = 0; s < 5; s++) {
          const pos = zebraStart + side * s * 0.85
          if (!mRand.chance(0.9)) continue
          const rect: Rect =
            lenin.axis === 'ns'
              ? { x: lenin.center - lenin.halfWidth + 0.4, z: pos - 0.2, w: lenin.halfWidth * 2 - 0.8, d: 0.4 }
              : { x: pos - 0.2, z: lenin.center - lenin.halfWidth + 0.4, w: 0.4, d: lenin.halfWidth * 2 - 0.8 }
          markGeos.push(rectsGeometry([rect], ROAD_Y + 0.006, 1))
        }
      }
    }

    const merged = mergeGeometries(markGeos)
    if (merged) {
      const mat = new THREE.MeshLambertMaterial({
        color: '#c9c4b2',
        transparent: true,
        opacity: 0.32,
        depthWrite: false,
      })
      group.add(new THREE.Mesh(merged, mat))
      for (const g of markGeos) g.dispose()
    }
  }

  return { group }
}

/** Which way a curb's road lies (+1/-1 along the perpendicular axis). */
function offsetSign(run: { x: number; z: number; axis: 'ns' | 'ew' }, plan: TownPlan): number {
  if (run.axis === 'ns') {
    // road is west of the curb if a ns road center is left of run.x
    const nearest = plan.roads
      .filter((r) => r.axis === 'ns')
      .reduce<{ d: number; s: number }>(
        (acc, r) => {
          const d = Math.abs(r.center - run.x)
          return d < acc.d ? { d, s: r.center < run.x ? -1 : 1 } : acc
        },
        { d: Infinity, s: -1 },
      )
    return nearest.s
  }
  const nearest = plan.roads
    .filter((r) => r.axis === 'ew')
    .reduce<{ d: number; s: number }>(
      (acc, r) => {
        const d = Math.abs(r.center - run.z)
        return d < acc.d ? { d, s: r.center < run.z ? -1 : 1 } : acc
      },
      { d: Infinity, s: -1 },
    )
  return nearest.s
}
