// Ad-hoc screenshot tool for eyeballing the world during development.
//
//   node tools/shoot.mjs out.png "<query>" px py pz tx ty tz   (explicit pose)
//   node tools/shoot.mjs out.png "<query>" bookmark <name>     (named bookmark)
//
// Assumes dist/ is built. Writes to shots/<out.png>.

import { spawn } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { chromium } from 'playwright'

const [out, query = 'seed=1979&freeze=10', ...rest] = process.argv.slice(2)
if (!out) {
  console.error('usage: node tools/shoot.mjs out.png "seed=1979&freeze=10" px py pz tx ty tz')
  process.exit(1)
}

const PORT = 4173
const root = new URL('..', import.meta.url).pathname
const server = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort', '--host', '127.0.0.1'], {
  cwd: root,
  stdio: 'ignore',
})

async function waitForServer(url, timeoutMs = 15000) {
  const t0 = Date.now()
  while (Date.now() - t0 < timeoutMs) {
    try {
      const res = await fetch(url)
      if (res.ok) return
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 200))
  }
  throw new Error('server did not come up')
}

try {
  await waitForServer(`http://127.0.0.1:${PORT}`)
  const browser = await chromium.launch()
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 } })
  await page.goto(`http://127.0.0.1:${PORT}/?${query}`)
  await page.waitForFunction(() => window.__ulitsa?.ready === true, { timeout: 15000 })

  if (rest[0] === 'bookmark') {
    await page.evaluate((name) => {
      const b = window.__ulitsa.bookmarks[name]
      if (!b) throw new Error(`no bookmark ${name}`)
      window.__ulitsa.setCamera(b.pos, b.target)
    }, rest[1])
  } else if (rest.length >= 6) {
    const nums = rest.map(Number)
    await page.evaluate(([px, py, pz, tx, ty, tz]) => {
      window.__ulitsa.setCamera([px, py, pz], [tx, ty, tz])
    }, nums)
  }

  const f0 = await page.evaluate(() => window.__ulitsa.frameCount())
  await page.waitForFunction((f) => window.__ulitsa.frameCount() > f + 3, f0)
  mkdirSync(`${root}shots`, { recursive: true })
  // headless Chromium occasionally composites a blank canvas — a blank frame
  // compresses to a few KB, a real scene to hundreds; retry when tiny
  for (let attempt = 0; attempt < 3; attempt++) {
    const buf = await page.screenshot()
    writeFileSync(`${root}shots/${out}`, buf)
    if (buf.length > 60_000) break
    await new Promise((r) => setTimeout(r, 400))
  }
  console.log(`shots/${out}`)
  await browser.close()
} finally {
  server.kill()
}
