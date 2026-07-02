// Pixel-level analysis helpers for the QA harness. Operates on raw RGBA
// buffers from pngjs.

/** Rec. 709 luma, 0..255. */
export function luma(r, g, b) {
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

/** HSV-style saturation, 0..1. */
export function saturation(r, g, b) {
  const max = Math.max(r, g, b)
  if (max === 0) return 0
  return (max - Math.min(r, g, b)) / max
}

/**
 * One pass over the image; returns the stats every check needs.
 */
export function analyze(png) {
  const { width, height, data } = png
  const n = width * height
  let crushed = 0 // luma < 8   (near-pure black)
  let blown = 0 // luma > 250 (near-pure white)
  let satSum = 0
  let satHigh = 0 // saturation > 0.5 — screams "cheerful"
  let lumaSum = 0
  let lumaMin = 255
  let lumaMax = 0

  for (let i = 0; i < n; i++) {
    const o = i * 4
    const r = data[o]
    const g = data[o + 1]
    const b = data[o + 2]
    const y = luma(r, g, b)
    const s = saturation(r, g, b)
    lumaSum += y
    satSum += s
    if (y < 8) crushed++
    if (y > 250) blown++
    // "vivid" = saturated AND bright enough to read as colorful;
    // dark muted browns (door wood etc.) rank high on (max-min)/max
    // but are not perceptually cheerful
    if (s > 0.5 && y > 70) satHigh++
    if (y < lumaMin) lumaMin = y
    if (y > lumaMax) lumaMax = y
  }

  return {
    width,
    height,
    pixels: n,
    crushedFrac: crushed / n,
    blownFrac: blown / n,
    meanLuma: lumaSum / n,
    lumaMin,
    lumaMax,
    meanSat: satSum / n,
    satHighFrac: satHigh / n,
  }
}

/** Count of pixels whose max RGB channel delta exceeds `tol`. */
export function diffCount(pngA, pngB, tol = 0) {
  if (pngA.width !== pngB.width || pngA.height !== pngB.height) return Infinity
  const n = pngA.width * pngA.height
  const a = pngA.data
  const b = pngB.data
  let diff = 0
  for (let i = 0; i < n; i++) {
    const o = i * 4
    const d = Math.max(
      Math.abs(a[o] - b[o]),
      Math.abs(a[o + 1] - b[o + 1]),
      Math.abs(a[o + 2] - b[o + 2]),
    )
    if (d > tol) diff++
  }
  return diff
}
