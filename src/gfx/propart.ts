import * as THREE from 'three'
import { Rand } from '../core/rng'

/** Canvas art for props: banners, mosaics, honor board, carpets. */

function canvasOf(w: number, h: number): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('2d canvas unavailable')
  return { canvas, ctx }
}

function tex(canvas: HTMLCanvasElement): THREE.Texture {
  const t = new THREE.CanvasTexture(canvas)
  t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 4
  t.wrapS = THREE.ClampToEdgeWrapping
  t.wrapT = THREE.ClampToEdgeWrapping
  return t
}

/** Weathering pass: fade streaks + grime speckle over any art. */
function weather(ctx: CanvasRenderingContext2D, rand: Rand, w: number, h: number, strength: number): void {
  for (let i = 0; i < 30 * strength; i++) {
    const x = rand.float(0, w)
    const grad = ctx.createLinearGradient(0, 0, 0, h)
    grad.addColorStop(0, `rgba(235,230,220,${rand.float(0.04, 0.12) * strength})`)
    grad.addColorStop(1, 'rgba(235,230,220,0)')
    ctx.fillStyle = grad
    ctx.fillRect(x, 0, rand.float(2, 10), h)
  }
  for (let i = 0; i < 800 * strength; i++) {
    ctx.fillStyle = rand.chance(0.5) ? `rgba(60,55,45,${rand.float(0.05, 0.2)})` : `rgba(220,215,200,${rand.float(0.04, 0.15)})`
    ctx.fillRect(rand.float(0, w), rand.float(0, h), rand.float(1, 3), rand.float(1, 3))
  }
}

export const BANNER_TEXTS = ['СЛАВА ТРУДУ', 'МИР ТРУД МАЙ', 'СЛАВА КПСС', 'ВПЕРЁД К ПОБЕДЕ КОММУНИЗМА', 'НАРОД И ПАРТИЯ ЕДИНЫ']

/** Faded red propaganda banner with white slogan. */
export function bannerTexture(rand: Rand, text: string): { tex: THREE.Texture; aspect: number } {
  const h = 160
  const { ctx: m } = canvasOf(8, 8)
  m.font = 'bold 84px Arial, sans-serif'
  const w = Math.max(600, Math.ceil(m.measureText(text).width) + 120)
  const { canvas, ctx } = canvasOf(w, h)

  // faded soviet red, slightly blotchy
  ctx.fillStyle = '#8d3f35'
  ctx.fillRect(0, 0, w, h)
  for (let i = 0; i < 14; i++) {
    ctx.fillStyle = `rgba(${rand.chance(0.5) ? '160,90,75' : '90,40,32'},${rand.float(0.08, 0.2)})`
    ctx.beginPath()
    ctx.ellipse(rand.float(0, w), rand.float(0, h), rand.float(30, 120), rand.float(15, 60), 0, 0, Math.PI * 2)
    ctx.fill()
  }

  ctx.font = 'bold 84px Arial, sans-serif'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillStyle = 'rgba(228,220,205,0.92)'
  ctx.fillText(text, w / 2, h / 2 + 4)

  weather(ctx, rand, w, h, 1.2)
  return { tex: tex(canvas), aspect: w / h }
}

/** Stylized mosaic mural for a gable: cosmonaut/sun-rays motif in tesserae. */
export function mosaicTexture(rand: Rand): THREE.Texture {
  const S = 384
  const { canvas, ctx } = canvasOf(S, S)

  // muted sky background
  ctx.fillStyle = '#7c8a8c'
  ctx.fillRect(0, 0, S, S)

  // sun with rays, off-center top
  const sx = S * rand.float(0.3, 0.7)
  const sy = S * rand.float(0.2, 0.35)
  ctx.fillStyle = '#b3985c'
  ctx.beginPath()
  ctx.arc(sx, sy, S * 0.13, 0, Math.PI * 2)
  ctx.fill()
  ctx.strokeStyle = '#a89055'
  ctx.lineWidth = S * 0.02
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2
    ctx.beginPath()
    ctx.moveTo(sx + Math.cos(a) * S * 0.16, sy + Math.sin(a) * S * 0.16)
    ctx.lineTo(sx + Math.cos(a) * S * (0.22 + rand.float(0, 0.06)), sy + Math.sin(a) * S * (0.22 + rand.float(0, 0.06)))
    ctx.stroke()
  }

  // abstract figure (worker / cosmonaut): simple bold shapes
  ctx.fillStyle = '#6d5a4c'
  const fx = S * rand.float(0.35, 0.65)
  ctx.fillRect(fx - S * 0.06, S * 0.45, S * 0.12, S * 0.3) // torso
  ctx.beginPath()
  ctx.arc(fx, S * 0.42, S * 0.055, 0, Math.PI * 2) // head
  ctx.fill()
  // raised arm
  ctx.save()
  ctx.translate(fx, S * 0.5)
  ctx.rotate(-0.8)
  ctx.fillRect(0, -S * 0.025, S * 0.2, S * 0.05)
  ctx.restore()
  // doves
  ctx.strokeStyle = '#c8c4b2'
  ctx.lineWidth = S * 0.012
  for (let i = 0; i < 3; i++) {
    const bx = S * rand.float(0.15, 0.85)
    const by = S * rand.float(0.15, 0.4)
    ctx.beginPath()
    ctx.moveTo(bx - S * 0.03, by)
    ctx.quadraticCurveTo(bx, by - S * 0.03, bx + S * 0.01, by)
    ctx.quadraticCurveTo(bx + S * 0.04, by - S * 0.03, bx + S * 0.06, by)
    ctx.stroke()
  }
  // wheat band at the bottom
  ctx.fillStyle = '#a08d55'
  ctx.fillRect(0, S * 0.8, S, S * 0.2)
  ctx.strokeStyle = '#8a7845'
  for (let x = 0; x < S; x += S / 16) {
    ctx.beginPath()
    ctx.moveTo(x, S)
    ctx.lineTo(x + S * 0.02, S * 0.82)
    ctx.stroke()
  }

  // tesserae grid — the mosaic feel
  ctx.strokeStyle = 'rgba(40,38,34,0.25)'
  ctx.lineWidth = 1
  const cell = S / 48
  for (let x = 0; x <= S; x += cell) {
    ctx.beginPath()
    ctx.moveTo(x, 0)
    ctx.lineTo(x, S)
    ctx.stroke()
  }
  for (let y = 0; y <= S; y += cell) {
    ctx.beginPath()
    ctx.moveTo(0, y)
    ctx.lineTo(S, y)
    ctx.stroke()
  }
  // random missing/discolored tiles
  for (let i = 0; i < 160; i++) {
    const x = Math.floor(rand.float(0, 48)) * cell
    const y = Math.floor(rand.float(0, 48)) * cell
    ctx.fillStyle = rand.chance(0.4) ? 'rgba(120,115,105,0.5)' : `rgba(255,255,255,${rand.float(0.05, 0.18)})`
    ctx.fillRect(x, y, cell, cell)
  }

  weather(ctx, rand, S, S, 0.8)
  return tex(canvas)
}

/** Honor board: red header + grid of faded portrait photos. */
export function honorBoardTexture(rand: Rand): { tex: THREE.Texture; aspect: number } {
  const w = 512
  const h = 256
  const { canvas, ctx } = canvasOf(w, h)

  ctx.fillStyle = '#b8b4a6' // board background
  ctx.fillRect(0, 0, w, h)

  // header band
  ctx.fillStyle = '#8d3f35'
  ctx.fillRect(0, 0, w, 56)
  ctx.font = 'bold 34px Arial, sans-serif'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillStyle = 'rgba(228,220,205,0.95)'
  ctx.fillText('ДОСКА ПОЧЁТА', w / 2, 30)

  // portraits: rows of faded grey photos
  const cols = 6
  const rows = 2
  const pw = 54
  const ph = 68
  const gapX = (w - cols * pw) / (cols + 1)
  const gapY = (h - 66 - rows * ph) / (rows + 1)
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const x = gapX + c * (pw + gapX)
      const y = 60 + gapY + r * (ph + gapY)
      ctx.fillStyle = '#dedbd0'
      ctx.fillRect(x - 3, y - 3, pw + 6, ph + 6)
      const shade = rand.float(0.55, 0.75)
      ctx.fillStyle = `rgba(${Math.floor(120 * shade)},${Math.floor(118 * shade)},${Math.floor(112 * shade)},1)`
      ctx.fillRect(x, y, pw, ph)
      // face blob + shoulders — unreadable portrait
      ctx.fillStyle = `rgba(196,180,160,${rand.float(0.5, 0.8)})`
      ctx.beginPath()
      ctx.arc(x + pw / 2, y + ph * 0.38, pw * 0.22, 0, Math.PI * 2)
      ctx.fill()
      ctx.beginPath()
      ctx.ellipse(x + pw / 2, y + ph * 0.85, pw * 0.34, ph * 0.22, 0, 0, Math.PI * 2)
      ctx.fill()
      // one or two photos missing
      if (rand.chance(0.12)) {
        ctx.fillStyle = '#c9c5b8'
        ctx.fillRect(x, y, pw, ph)
      }
    }
  }

  weather(ctx, rand, w, h, 0.7)
  return { tex: tex(canvas), aspect: w / h }
}

/** Worn carpet pattern for the courtyard beating racks. */
export function carpetTexture(rand: Rand): THREE.Texture {
  const w = 128
  const h = 96
  const { canvas, ctx } = canvasOf(w, h)
  const base = rand.pick(['#6d4a42', '#5b4a52', '#615043'])
  ctx.fillStyle = base
  ctx.fillRect(0, 0, w, h)
  // border + diamond motif
  ctx.strokeStyle = 'rgba(200,185,150,0.5)'
  ctx.lineWidth = 3
  ctx.strokeRect(6, 6, w - 12, h - 12)
  for (let x = 20; x < w - 12; x += 24) {
    ctx.beginPath()
    ctx.moveTo(x, h / 2 - 14)
    ctx.lineTo(x + 12, h / 2)
    ctx.lineTo(x, h / 2 + 14)
    ctx.lineTo(x - 12, h / 2)
    ctx.closePath()
    ctx.stroke()
  }
  weather(ctx, rand, w, h, 0.5)
  return tex(canvas)
}
