import * as THREE from 'three'
import { Engine } from './core/engine'
import { readParams } from './core/params'
import { Rand } from './core/rng'
import { FlyCamera } from './controls/flycam'
import { Walker } from './controls/walker'
import { Sky } from './world/sky'
import { makeGround } from './world/ground'
import { generateTownPlan } from './town/layout'
import { buildTownSurfaces, SIDEWALK_Y } from './town/surfaces'
import { buildBuildings } from './town/buildings'
import { buildProps } from './town/props'
import { buildVegetation } from './town/vegetation'
import { Wind } from './gfx/wind'
import { GradePass } from './gfx/post'
import { daylightAt } from './world/daylight'
import { Rain } from './world/rain'
import { buildDebugView } from './town/debugview'
import { installQAHooks, type CameraPose } from './qa/hooks'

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

/** Composed views over the generated town, used by QA and (later) the player. */
function composeBookmarks(plan: ReturnType<typeof generateTownPlan>): Record<string, CameraPose> {
  const bookmarks: Record<string, CameraPose> = {}
  const eye = 1.65

  const lenin = plan.leninRoad
  if (lenin) {
    const c = lenin.center
    const standOff = lenin.halfWidth + lenin.sidewalk * 0.55
    const sq = plan.square
    const sqMidX = sq ? sq.x + sq.w / 2 : 0
    const sqMidZ = sq ? sq.z + sq.d / 2 : 0
    if (lenin.axis === 'ns') {
      // street runs along z at x=c; stand on the east sidewalk looking north
      // along the corridor (start near the square so mid-block, not in an
      // intersection)
      const standZ = sq ? sq.z + sq.d + 14 : 60
      bookmarks['lenin'] = {
        pos: [c + standOff, eye + SIDEWALK_Y, standZ],
        target: [c + standOff * 0.25, 1.1, standZ - 130],
      }
      bookmarks['square'] = sq
        ? { pos: [sq.x + sq.w * 0.1, eye + SIDEWALK_Y, sq.z + sq.d * 0.9], target: [sqMidX + sq.w * 0.3, 0.8, sq.z] }
        : bookmarks['lenin']
    } else {
      const standX = sq ? sq.x + sq.w + 14 : 60
      bookmarks['lenin'] = {
        pos: [standX, eye + SIDEWALK_Y, c + standOff],
        target: [standX - 130, 1.1, c + standOff * 0.25],
      }
      bookmarks['square'] = sq
        ? { pos: [sq.x + sq.w * 0.9, eye + SIDEWALK_Y, sq.z + sq.d * 0.1], target: [sq.x, 0.8, sqMidZ + sq.d * 0.3] }
        : bookmarks['lenin']
    }
  }

  bookmarks['overhead'] = { pos: [0, 300, 40], target: [0, 0, 0] }

  // a courtyard among the buildings
  const courtyardLots = plan.blocks
    .flatMap((b) => b.lots)
    .filter((l) => l.kind === 'courtyard' && l.rect.w > 20 && l.rect.d > 20)
    .sort((a, b) => Math.hypot(a.rect.x, a.rect.z) - Math.hypot(b.rect.x, b.rect.z))
  const cy = courtyardLots[0]
  if (cy) {
    const cx = cy.rect.x + cy.rect.w / 2
    const cz = cy.rect.z + cy.rect.d / 2
    bookmarks['courtyard'] = {
      pos: [cx - cy.rect.w * 0.3, eye + 0.12, cz + cy.rect.d * 0.3],
      target: [cx + cy.rect.w * 0.4, 6, cz - cy.rect.d * 0.45],
    }
  }

  return bookmarks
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

  // hour → palette for everything
  const daylight = daylightAt(params.timeOfDay)
  const sunDir = new THREE.Vector3(
    Math.cos(daylight.sunAzimuth) * Math.cos(daylight.sunElevation),
    Math.sin(daylight.sunElevation),
    Math.sin(daylight.sunAzimuth) * Math.cos(daylight.sunElevation),
  )

  const sky = new Sky()
  sky.applyDaylight(daylight, sunDir)
  engine.scene.add(sky.mesh)
  engine.scene.add(makeGround(root.fork('ground')))

  // town
  const plan = generateTownPlan(root.fork('town'))
  const town = buildTownSurfaces(plan, root.fork('surfaces'), { puddleSky: daylight.skyHorizon })
  engine.scene.add(town.group)
  if (params.debug) engine.scene.add(buildDebugView(plan))

  const windowSky = daylight.skyHorizon.clone().multiplyScalar(0.72)
  const buildings = buildBuildings(plan, root.fork('buildings'), daylight.litFraction, windowSky)
  engine.scene.add(buildings.group)

  const wind = new Wind()
  engine.onUpdate((_dt, t) => wind.update(t))
  engine.onUpdate((_dt, t) => sky.update(t))

  const props = buildProps(plan, buildings, root.fork('props'), wind)
  engine.scene.add(props.group)

  const vegetation = buildVegetation(
    plan,
    [...buildings.colliders, ...props.colliders],
    root.fork('vegetation'),
    wind,
  )
  engine.scene.add(vegetation.group)

  // Overcast lighting from the daylight palette: soft hemisphere fill +
  // a weak, low sun.
  const hemi = new THREE.HemisphereLight(daylight.hemiSky, daylight.hemiGround, daylight.hemiIntensity)
  engine.scene.add(hemi)
  const sun = new THREE.DirectionalLight(daylight.sunColor, daylight.sunIntensity)
  sun.position.copy(sunDir).multiplyScalar(80)
  engine.scene.add(sun)

  // Gentle distance haze — mood, not a draw-distance cover (far plane is
  // beyond the fog tail and the whole town stays visible).
  engine.scene.fog = new THREE.Fog(daylight.fog, 120, 750)

  // the filmic grade
  const grade = new GradePass(engine.renderer)
  engine.renderFrame = (t) => grade.render(engine.renderer, engine.scene, engine.camera, t)
  engine.onResize = () => grade.resize(engine.renderer)

  // optional drizzle
  if (params.rain) {
    const rain = new Rain(root.fork('rain'))
    engine.scene.add(rain.object)
    engine.onUpdate((_dt, t) => rain.update(t, engine.camera.position))
  }

  const bookmarks = composeBookmarks(plan)
  // props points of interest → extra bookmarks
  const pg = props.poi['playground']
  if (pg) bookmarks['playground'] = { pos: [pg.x - 12, 1.9, pg.z + 9], target: [pg.x + 2, 1.2, pg.z - 2] }
  const st = props.poi['statue']
  if (st) bookmarks['statue'] = { pos: [st.x - 8, 1.75, st.z + 11], target: [st.x, 4, st.z] }
  const spawn = bookmarks['lenin'] ?? { pos: [0, 1.77, 20] as const, target: [0, 1.5, -20] as const }

  // the character: first-person walker by default, debug fly cam via ?fly=1
  let setPose: (pos: readonly [number, number, number], target: readonly [number, number, number]) => void
  let walker: Walker | null = null
  if (params.fly) {
    const fly = new FlyCamera(engine.camera, engine.renderer.domElement)
    engine.onUpdate((dt) => fly.update(dt))
    fly.setPose(spawn.pos, spawn.target)
    setPose = (p, t) => fly.setPose(p, t)
  } else {
    const colliders = [...buildings.colliders, ...props.colliders, ...vegetation.colliders]
    walker = new Walker(engine.camera, engine.renderer.domElement, plan, colliders, bookmarks, spawn)
    engine.onUpdate((dt) => walker?.update(dt))
    setPose = (p, t) => walker?.setPose(p, t)
  }

  document.addEventListener('pointerlockchange', () => {
    document.getElementById('hint')?.classList.add('hidden')
  }, { once: true })

  engine.start()

  const lotCount = plan.blocks.reduce((acc, b) => acc + b.lots.length, 0)
  installQAHooks({
    ready: true,
    seed: params.seed,
    frameCount: () => engine.frameCount,
    setCamera: (pos, target) => setPose(pos, target),
    cameraPos: () => [engine.camera.position.x, engine.camera.position.y, engine.camera.position.z],
    ...(walker ? { movementSelfTest: () => (walker as Walker).selfTest() } : {}),
    renderInfo: () => ({
      drawCalls: engine.renderer.info.render.calls,
      triangles: engine.renderer.info.render.triangles,
    }),
    bookmarks,
    stats: {
      extent: plan.extent,
      roads: plan.roads.length,
      blocks: plan.blocks.length,
      lots: lotCount,
      hasLenin: plan.leninRoad ? 1 : 0,
      hasSquare: plan.square ? 1 : 0,
      buildings: buildings.stats.buildings,
      archetypes: buildings.stats.archetypes,
      windows: buildings.stats.windows,
      propTypes: props.stats.types,
      propCount: props.stats.count,
      trees: vegetation.stats.trees,
      tufts: vegetation.stats.tufts,
      bushes: vegetation.stats.bushes,
    },
  })
}

boot()
