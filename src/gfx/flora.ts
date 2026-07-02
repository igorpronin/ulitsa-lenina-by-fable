import * as THREE from 'three'
import { Rand } from '../core/rng'

/** Vegetation textures: bark, grass tufts, grass patches. Canvas at boot. */

function canvasOf(w: number, h: number): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('2d canvas unavailable')
  return { canvas, ctx }
}

function tex(canvas: HTMLCanvasElement, repeat = true): THREE.Texture {
  const t = new THREE.CanvasTexture(canvas)
  if (repeat) {
    t.wrapS = THREE.RepeatWrapping
    t.wrapT = THREE.RepeatWrapping
  }
  t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 4
  return t
}

/** Birch bark: dusty white with dark horizontal lenticels. */
export function birchBarkTexture(rand: Rand): THREE.Texture {
  const S = 128
  const { canvas, ctx } = canvasOf(S, S)
  ctx.fillStyle = '#c9c6bb'
  ctx.fillRect(0, 0, S, S)
  for (let i = 0; i < 26; i++) {
    ctx.fillStyle = `rgba(40,38,34,${rand.float(0.35, 0.75)})`
    const w = rand.float(6, 26)
    ctx.fillRect(rand.float(0, S), rand.float(0, S), w, rand.float(2, 5))
  }
  // grey smudges
  for (let i = 0; i < 12; i++) {
    ctx.fillStyle = `rgba(110,108,100,${rand.float(0.1, 0.25)})`
    ctx.fillRect(rand.float(0, S), rand.float(0, S), rand.float(10, 40), rand.float(6, 18))
  }
  return tex(canvas)
}

/** Generic grey-brown bark with vertical furrows (poplar etc.). */
export function barkTexture(rand: Rand): THREE.Texture {
  const S = 128
  const { canvas, ctx } = canvasOf(S, S)
  ctx.fillStyle = '#6b6357'
  ctx.fillRect(0, 0, S, S)
  for (let x = 0; x < S; x += rand.float(4, 9)) {
    ctx.fillStyle = rand.chance(0.5) ? `rgba(30,26,22,${rand.float(0.2, 0.45)})` : `rgba(150,142,128,${rand.float(0.1, 0.25)})`
    const w = rand.float(1.5, 4)
    ctx.fillRect(x, 0, w, S)
  }
  for (let i = 0; i < 300; i++) {
    ctx.fillStyle = rand.chance(0.5) ? 'rgba(20,18,15,0.2)' : 'rgba(160,150,135,0.15)'
    ctx.fillRect(rand.float(0, S), rand.float(0, S), 2, rand.float(2, 8))
  }
  return tex(canvas)
}

/** Grass tuft silhouette — a fan of blade strokes on alpha. */
export function tuftTexture(rand: Rand, opts: { dry: boolean }): THREE.Texture {
  const S = 128
  const { canvas, ctx } = canvasOf(S, S)
  ctx.clearRect(0, 0, S, S)
  const blades = rand.int(9, 15)
  for (let i = 0; i < blades; i++) {
    const baseX = S / 2 + rand.gauss() * S * 0.1
    const lean = rand.gauss() * 0.55
    const len = S * rand.float(0.5, 0.95)
    const g = opts.dry
      ? `rgba(${140 + rand.int(-20, 20)},${125 + rand.int(-15, 15)},${70 + rand.int(-15, 15)},`
      : `rgba(${95 + rand.int(-25, 20)},${110 + rand.int(-20, 20)},${60 + rand.int(-15, 15)},`
    ctx.strokeStyle = `${g}${rand.float(0.75, 1)})`
    ctx.lineWidth = rand.float(2, 4)
    ctx.beginPath()
    ctx.moveTo(baseX, S)
    ctx.quadraticCurveTo(baseX + lean * S * 0.25, S - len * 0.6, baseX + lean * S * 0.55, S - len)
    ctx.stroke()
  }
  const t = tex(canvas, false)
  return t
}

/** Mottled scruffy grass ground patch. */
export function grassPatchTexture(rand: Rand): THREE.Texture {
  const S = 256
  const { canvas, ctx } = canvasOf(S, S)
  ctx.fillStyle = '#5f6647'
  ctx.fillRect(0, 0, S, S)
  for (let i = 0; i < 70; i++) {
    const x = rand.float(0, S)
    const y = rand.float(0, S)
    const r = rand.float(8, 45)
    const g = ctx.createRadialGradient(x, y, 0, x, y, r)
    const c = rand.chance(0.4) ? '90,88,60' : rand.chance(0.5) ? '70,80,50' : '105,95,65'
    g.addColorStop(0, `rgba(${c},${rand.float(0.15, 0.4)})`)
    g.addColorStop(1, `rgba(${c},0)`)
    ctx.fillStyle = g
    ctx.fillRect(x - r, y - r, r * 2, r * 2)
  }
  // fine blade noise
  for (let i = 0; i < 4000; i++) {
    ctx.fillStyle = rand.chance(0.5) ? 'rgba(40,48,28,0.25)' : 'rgba(130,130,90,0.2)'
    ctx.fillRect(rand.float(0, S), rand.float(0, S), 1, rand.float(1, 3))
  }
  return tex(canvas)
}
