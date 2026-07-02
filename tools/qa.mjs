// ULITSA headless QA harness.
//
// Boots the built app (vite preview) in headless Chromium, screenshots it,
// and enforces the brief's pixel rules:
//   - no crushed blacks (near-black pixel fraction)
//   - no blown highlights (near-white pixel fraction — the sky must not be pure white)
//   - muted palette (mean saturation + high-saturation fraction)
//   - same-seed determinism (two independent page loads, pixel-identical)
//
// Usage: npm run qa            (builds first)
//        node tools/qa.mjs     (assumes dist/ is fresh)

import { spawn } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { PNG } from 'pngjs'
import { chromium } from 'playwright'
import { analyze, diffCount } from './pixels.mjs'

const PORT = 4173
const BASE = `http://127.0.0.1:${PORT}`
const SHOTS = new URL('../shots/', import.meta.url).pathname
const VIEW = { width: 1600, height: 900 }

// ---------- thresholds (the brief's hard rules, in numbers) ----------
const LIMITS = {
  crushedFrac: 0.002, // ≤0.2% of pixels may be near-black
  blownFrac: 0.002, // ≤0.2% near-white
  meanSat: 0.28, // muted overall
  satHighFrac: 0.02, // ≤2% of pixels may be vivid
  minMeanLuma: 60, // not a black void
  maxMeanLuma: 205, // not a white void
}

const failures = []
const results = []

function check(name, ok, detail) {
  results.push({ name, ok, detail })
  const mark = ok ? 'PASS' : 'FAIL'
  console.log(`  [${mark}] ${name} — ${detail}`)
  if (!ok) failures.push(name)
}

function startPreview() {
  const proc = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort', '--host', '127.0.0.1'], {
    cwd: new URL('..', import.meta.url).pathname,
    stdio: 'pipe',
  })
  proc.on('error', (e) => {
    console.error('preview server failed to start:', e)
    process.exit(1)
  })
  return proc
}

async function waitForServer(url, timeoutMs = 15000) {
  const t0 = Date.now()
  while (Date.now() - t0 < timeoutMs) {
    try {
      const res = await fetch(url)
      if (res.ok) return
    } catch {
      // not up yet
    }
    await new Promise((r) => setTimeout(r, 200))
  }
  throw new Error(`server did not come up at ${url}`)
}

/** Load a page, wait until the app reports ready and has rendered frames. */
async function bootPage(browser, query) {
  const page = await browser.newPage({ viewport: VIEW })
  const errors = []
  page.on('pageerror', (e) => errors.push(String(e)))
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text())
  })
  await page.goto(`${BASE}/?${query}`, { waitUntil: 'load' })
  await page.waitForFunction(() => window.__ulitsa?.ready === true, { timeout: 15000 })
  // let it render a handful of frames so we're past any first-frame hitches
  await page.waitForFunction(() => window.__ulitsa.frameCount() > 5, { timeout: 15000 })
  return { page, errors }
}

/** Headless Chromium occasionally composites a blank canvas — detect + retry. */
function isBlank(png) {
  const n = png.width * png.height
  let min = 255
  let max = 0
  for (let i = 0; i < n; i += 97) {
    const o = i * 4
    const y = 0.2126 * png.data[o] + 0.7152 * png.data[o + 1] + 0.0722 * png.data[o + 2]
    if (y < min) min = y
    if (y > max) max = y
  }
  return max - min < 12
}

async function shoot(page, name) {
  let png
  for (let attempt = 0; attempt < 3; attempt++) {
    const buf = await page.screenshot({ type: 'png' })
    png = PNG.sync.read(buf)
    if (!isBlank(png)) {
      mkdirSync(SHOTS, { recursive: true })
      writeFileSync(`${SHOTS}${name}.png`, buf)
      return png
    }
    console.log(`  (blank canvas capture for ${name}, retrying…)`)
    await new Promise((r) => setTimeout(r, 400))
  }
  throw new Error(`screenshot ${name} kept coming back blank`)
}

async function poseBookmark(page, name) {
  const ok = await page.evaluate((n) => {
    const b = window.__ulitsa?.bookmarks[n]
    if (!b) return false
    window.__ulitsa.setCamera(b.pos, b.target)
    return true
  }, name)
  if (!ok) throw new Error(`bookmark ${name} missing`)
  // let a couple of frames render with the new pose
  const f0 = await page.evaluate(() => window.__ulitsa.frameCount())
  await page.waitForFunction((f) => window.__ulitsa.frameCount() > f + 2, f0, { timeout: 5000 })
}

function checkPixelRules(label, a) {
  console.log(
    `  stats: meanLuma=${a.meanLuma.toFixed(1)} range=[${a.lumaMin.toFixed(0)},${a.lumaMax.toFixed(0)}] ` +
      `meanSat=${a.meanSat.toFixed(3)} crushed=${(a.crushedFrac * 100).toFixed(3)}% blown=${(a.blownFrac * 100).toFixed(3)}%`,
  )
  check(`${label}: no crushed blacks`, a.crushedFrac <= LIMITS.crushedFrac, `${(a.crushedFrac * 100).toFixed(3)}% ≤ ${LIMITS.crushedFrac * 100}%`)
  check(`${label}: no blown highlights`, a.blownFrac <= LIMITS.blownFrac, `${(a.blownFrac * 100).toFixed(3)}% ≤ ${LIMITS.blownFrac * 100}%`)
  check(`${label}: muted palette`, a.meanSat <= LIMITS.meanSat, `${a.meanSat.toFixed(3)} ≤ ${LIMITS.meanSat}`)
  check(`${label}: few vivid pixels`, a.satHighFrac <= LIMITS.satHighFrac, `${(a.satHighFrac * 100).toFixed(2)}% ≤ ${LIMITS.satHighFrac * 100}%`)
  check(`${label}: not a dark void`, a.meanLuma >= LIMITS.minMeanLuma, `meanLuma ${a.meanLuma.toFixed(1)} ≥ ${LIMITS.minMeanLuma}`)
  check(`${label}: not a bright void`, a.meanLuma <= LIMITS.maxMeanLuma, `meanLuma ${a.meanLuma.toFixed(1)} ≤ ${LIMITS.maxMeanLuma}`)
}

async function main() {
  console.log('ULITSA QA — starting preview server…')
  const server = startPreview()
  try {
    await waitForServer(BASE)
    const browser = await chromium.launch()
    try {
      // ---- boot + layout invariants + pixel rules per bookmark ----
      console.log('\nBoot (seed=1979, frozen time):')
      const { page, errors } = await bootPage(browser, 'seed=1979&freeze=10')
      check('no page errors', errors.length === 0, errors.length ? errors.join(' | ') : 'console clean')

      const stats = await page.evaluate(() => window.__ulitsa.stats)
      console.log('  layout stats:', JSON.stringify(stats))
      const rinfo = await page.evaluate(() => window.__ulitsa.renderInfo())
      console.log('  render load:', JSON.stringify(rinfo))

      const move = await page.evaluate(() => window.__ulitsa.movementSelfTest?.() ?? null)
      if (move) {
        check('movement self-test', move.ok, move.details.join('; '))
      } else {
        check('movement self-test', false, 'movementSelfTest hook missing')
      }
      check('draw calls sane', rinfo.drawCalls <= 120, `${rinfo.drawCalls} calls (≤120)`)
      check('triangles sane', rinfo.triangles <= 2_500_000, `${rinfo.triangles} tris (≤2.5M)`)
      check('town extent ≥ 300 m', stats.extent * 2 >= 300, `${stats.extent * 2} m`)
      check('has Lenin street', stats.hasLenin === 1, `hasLenin=${stats.hasLenin}`)
      check('has central square', stats.hasSquare === 1, `hasSquare=${stats.hasSquare}`)
      check('enough roads', stats.roads >= 6, `${stats.roads} roads`)
      check('enough lots', stats.lots >= 40, `${stats.lots} lots`)
      check('enough buildings', stats.buildings >= 25, `${stats.buildings} buildings`)
      check('≥6 archetypes', stats.archetypes >= 6, `${stats.archetypes} archetypes`)
      check('windows exist', stats.windows >= 1500, `${stats.windows} windows`)
      check('≥15 prop types', stats.propTypes >= 15, `${stats.propTypes} prop types`)
      check('props placed', stats.propCount >= 120, `${stats.propCount} props`)
      check('trees planted', stats.trees >= 80, `${stats.trees} trees`)
      check('grass grows', stats.tufts >= 800, `${stats.tufts} tufts`)

      const shotsByBookmark = {}
      for (const bm of ['lenin', 'square', 'statue', 'playground', 'courtyard', 'overhead']) {
        console.log(`\nBookmark "${bm}" (seed=1979):`)
        await poseBookmark(page, bm)
        const png = await shoot(page, `bm-${bm}-seed1979`)
        shotsByBookmark[bm] = png
        checkPixelRules(bm, analyze(png))
      }
      await page.close()

      // ---- same-seed determinism: fresh page, identical pixels ----
      console.log('\nDeterminism (two fresh loads of seed=1979, frozen time):')
      const { page: p2 } = await bootPage(browser, 'seed=1979&freeze=10')
      await poseBookmark(p2, 'lenin')
      const pngB = await shoot(p2, 'bm-lenin-seed1979-run2')
      const d = diffCount(shotsByBookmark['lenin'], pngB, 0)
      check('same seed → identical frame', d === 0, `${d} differing pixels`)
      await p2.close()

      // ---- different seed → different town ----
      console.log('\nSeed divergence (seed=42):')
      const { page: p3, errors: e3 } = await bootPage(browser, 'seed=42&freeze=10')
      check('seed=42 boots clean', e3.length === 0, e3.length ? e3.join(' | ') : 'console clean')
      await poseBookmark(p3, 'overhead')
      const png42 = await shoot(p3, 'bm-overhead-seed42')
      const totalPx = png42.width * png42.height
      const dd = diffCount(shotsByBookmark['overhead'], png42, 8)
      check('different seed → different town', dd / totalPx > 0.05, `${((dd / totalPx) * 100).toFixed(1)}% pixels differ (need >5%)`)
      await p3.close()

      // ---- wind: with time running, consecutive frames must differ ----
      console.log('\nWind motion (no freeze):')
      const { page: p4 } = await bootPage(browser, 'seed=1979')
      await poseBookmark(p4, 'lenin')
      const w1 = await shoot(p4, 'wind-a')
      await p4.waitForTimeout(700)
      const w2 = await shoot(p4, 'wind-b')
      const wd = diffCount(w1, w2, 4)
      check('wind moves the world', wd > totalPx * 0.001, `${((wd / totalPx) * 100).toFixed(2)}% pixels moved (need >0.1%)`)

      // ---- behavioral walk test: move, and never clip through the statue ----
      console.log('\nWalking (keyboard-driven, toward the statue):')
      const statue = await p4.evaluate(() => window.__ulitsa.bookmarks['statue'] ?? null)
      if (statue) {
        await poseBookmark(p4, 'statue')
        const start = await p4.evaluate(() => window.__ulitsa.cameraPos())
        await p4.keyboard.down('w')
        let minDistToStatue = Infinity
        for (let i = 0; i < 30; i++) {
          await p4.waitForTimeout(300)
          const pos = await p4.evaluate(() => window.__ulitsa.cameraPos())
          const d = Math.hypot(pos[0] - statue.target[0], pos[2] - statue.target[2])
          if (d < minDistToStatue) minDistToStatue = d
        }
        await p4.keyboard.up('w')
        const end = await p4.evaluate(() => window.__ulitsa.cameraPos())
        const moved = Math.hypot(end[0] - start[0], end[2] - start[2])
        check('walking moves the player', moved > 3, `moved ${moved.toFixed(1)} m in 9 s`)
        check('no clipping through solids', minDistToStatue > 1.0, `closest approach to statue center ${minDistToStatue.toFixed(2)} m (must stay >1.0)`)
        check('player stays grounded', end[1] > 1.2 && end[1] < 2.4, `eye at ${end[1].toFixed(2)} m`)
      } else {
        check('walking moves the player', false, 'statue bookmark missing')
      }
      await p4.close()
    } finally {
      await browser.close()
    }
  } finally {
    server.kill()
  }

  writeFileSync(`${SHOTS}qa-report.json`, JSON.stringify({ when: new Date().toISOString(), results }, null, 2))

  console.log(failures.length === 0 ? '\nQA: all checks passed.' : `\nQA: ${failures.length} FAILED: ${failures.join(', ')}`)
  process.exit(failures.length === 0 ? 0 : 1)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
