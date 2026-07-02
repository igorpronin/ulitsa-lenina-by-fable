import * as THREE from 'three'
import type { TownPlan, LotKind } from './layout'

/** ?debug=1 overlay: lot outlines color-coded by kind, road centerlines. */

const KIND_COLORS: Record<LotKind, number> = {
  building: 0xd0a040,
  courtyard: 0x60a060,
  square: 0xd05050,
  park: 0x30c090,
  garages: 0x8080d0,
}

export function buildDebugView(plan: TownPlan): THREE.Group {
  const group = new THREE.Group()

  for (const block of plan.blocks) {
    for (const lot of block.lots) {
      const { x, z, w, d } = lot.rect
      const pts = [
        new THREE.Vector3(x, 0.5, z),
        new THREE.Vector3(x + w, 0.5, z),
        new THREE.Vector3(x + w, 0.5, z + d),
        new THREE.Vector3(x, 0.5, z + d),
        new THREE.Vector3(x, 0.5, z),
      ]
      const geo = new THREE.BufferGeometry().setFromPoints(pts)
      const mat = new THREE.LineBasicMaterial({ color: KIND_COLORS[lot.kind] })
      group.add(new THREE.Line(geo, mat))
    }
  }

  for (const road of plan.roads) {
    const pts =
      road.axis === 'ns'
        ? [new THREE.Vector3(road.center, 0.6, -plan.extent), new THREE.Vector3(road.center, 0.6, plan.extent)]
        : [new THREE.Vector3(-plan.extent, 0.6, road.center), new THREE.Vector3(plan.extent, 0.6, road.center)]
    const geo = new THREE.BufferGeometry().setFromPoints(pts)
    const mat = new THREE.LineBasicMaterial({ color: road.isLenin ? 0xff4040 : 0xffffff })
    group.add(new THREE.Line(geo, mat))
  }

  return group
}
