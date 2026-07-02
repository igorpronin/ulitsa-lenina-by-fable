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

async function shoot(page, name) {
  const buf = await page.screenshot({ type: 'png' })
  mkdirSync(SHOTS, { recursive: true })
  writeFileSync(`${SHOTS}${name}.png`, buf)
  return PNG.sync.read(buf)
}

async function main() {
  console.log('ULITSA QA — starting preview server…')
  const server = startPreview()
  try {
    await waitForServer(BASE)
    const browser = await chromium.launch()
    try {
      // ---- boot + pixel rules ----
      console.log('\nBoot & pixel rules (seed=1979, frozen time):')
      const { page, errors } = await bootPage(browser, 'seed=1979&freeze=10')
      check('no page errors', errors.length === 0, errors.length ? errors.join(' | ') : 'console clean')

      const png = await shoot(page, 'boot-seed1979')
      const a = analyze(png)
      console.log(
        `  stats: meanLuma=${a.meanLuma.toFixed(1)} range=[${a.lumaMin.toFixed(0)},${a.lumaMax.toFixed(0)}] ` +
          `meanSat=${a.meanSat.toFixed(3)} crushed=${(a.crushedFrac * 100).toFixed(3)}% blown=${(a.blownFrac * 100).toFixed(3)}%`,
      )
      check('no crushed blacks', a.crushedFrac <= LIMITS.crushedFrac, `${(a.crushedFrac * 100).toFixed(3)}% ≤ ${LIMITS.crushedFrac * 100}%`)
      check('no blown highlights', a.blownFrac <= LIMITS.blownFrac, `${(a.blownFrac * 100).toFixed(3)}% ≤ ${LIMITS.blownFrac * 100}%`)
      check('muted palette (mean sat)', a.meanSat <= LIMITS.meanSat, `${a.meanSat.toFixed(3)} ≤ ${LIMITS.meanSat}`)
      check('few vivid pixels', a.satHighFrac <= LIMITS.satHighFrac, `${(a.satHighFrac * 100).toFixed(2)}% ≤ ${LIMITS.satHighFrac * 100}%`)
      check('not a dark void', a.meanLuma >= LIMITS.minMeanLuma, `meanLuma ${a.meanLuma.toFixed(1)} ≥ ${LIMITS.minMeanLuma}`)
      check('not a bright void', a.meanLuma <= LIMITS.maxMeanLuma, `meanLuma ${a.meanLuma.toFixed(1)} ≤ ${LIMITS.maxMeanLuma}`)
      await page.close()

      // ---- same-seed determinism: fresh page, identical pixels ----
      console.log('\nDeterminism (two fresh loads of seed=1979, frozen time):')
      const { page: p2 } = await bootPage(browser, 'seed=1979&freeze=10')
      const png2 = await shoot(p2, 'boot-seed1979-run2')
      const d = diffCount(png, png2, 0)
      check('same seed → identical frame', d === 0, `${d} differing pixels`)
      await p2.close()

      // ---- different seed boots fine (visual divergence asserted from Phase 2 on) ----
      console.log('\nSecond seed boots (seed=42):')
      const { page: p3, errors: e3 } = await bootPage(browser, 'seed=42&freeze=10')
      check('seed=42 boots clean', e3.length === 0, e3.length ? e3.join(' | ') : 'console clean')
      await shoot(p3, 'boot-seed42')
      await p3.close()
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
