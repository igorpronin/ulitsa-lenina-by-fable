/**
 * In-page API for the headless QA harness (tools/qa.mjs).
 * Everything the harness needs to pose the camera and know the app is alive.
 */

export interface UlitsaQA {
  ready: boolean
  seed: number
  frameCount: () => number
  setCamera: (
    pos: readonly [number, number, number],
    target: readonly [number, number, number],
  ) => void
}

declare global {
  interface Window {
    __ulitsa?: UlitsaQA
  }
}

export function installQAHooks(qa: UlitsaQA): void {
  window.__ulitsa = qa
}
