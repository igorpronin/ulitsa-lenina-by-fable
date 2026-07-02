/**
 * In-page API for the headless QA harness (tools/qa.mjs).
 * Everything the harness needs to pose the camera, read layout stats and
 * know the app is alive.
 */

export interface CameraPose {
  pos: readonly [number, number, number]
  target: readonly [number, number, number]
}

export interface UlitsaQA {
  ready: boolean
  seed: number
  frameCount: () => number
  setCamera: (pos: readonly [number, number, number], target: readonly [number, number, number]) => void
  /** composed views; QA screenshots each of these */
  bookmarks: Record<string, CameraPose>
  /** layout invariants for assertions */
  stats: Record<string, number>
  /** renderer load, read after at least one frame */
  renderInfo: () => { drawCalls: number; triangles: number }
  /** movement/collision regression checks (absent in ?fly mode) */
  movementSelfTest?: () => { ok: boolean; details: string[] }
  /** current camera position, for behavioral movement tests */
  cameraPos: () => [number, number, number]
}

declare global {
  interface Window {
    __ulitsa?: UlitsaQA
  }
}

export function installQAHooks(qa: UlitsaQA): void {
  window.__ulitsa = qa
}
