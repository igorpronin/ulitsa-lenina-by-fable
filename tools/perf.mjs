// Rough frame-time probe. Headless Chromium on macOS runs ANGLE Metal when
// launched with GPU enabled; numbers are indicative, the real test is hardware.
import { spawn } from 'node:child_process'
import { chromium } from 'playwright'

const root = new URL('..', import.meta.url).pathname
const server = spawn('npx', ['vite', 'preview', '--port', '4173', '--strictPort', '--host', '127.0.0.1'], { cwd: root, stdio: 'ignore' })
await new Promise((r) => setTimeout(r, 2000))

for (const gpu of [true, false]) {
  const browser = await chromium.launch({
    args: gpu ? ['--use-angle=metal', '--enable-gpu'] : [],
  })
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } })
  await page.goto('http://127.0.0.1:4173/?seed=1979')
  await page.waitForFunction(() => window.__ulitsa?.ready === true, { timeout: 20000 })
  await page.waitForFunction(() => window.__ulitsa.frameCount() > 30)
  const stats = await page.evaluate(
    () =>
      new Promise((resolve) => {
        const deltas = []
        let last = performance.now()
        const tick = () => {
          const now = performance.now()
          deltas.push(now - last)
          last = now
          if (deltas.length < 240) requestAnimationFrame(tick)
          else {
            deltas.sort((a, b) => a - b)
            resolve({
              median: deltas[120],
              p95: deltas[228],
              fps: 1000 / (deltas.reduce((s, d) => s + d, 0) / deltas.length),
            })
          }
        }
        requestAnimationFrame(tick)
      }),
  )
  console.log(gpu ? 'GPU (ANGLE Metal):' : 'Software:', `median ${stats.median.toFixed(1)} ms, p95 ${stats.p95.toFixed(1)} ms, avg ${stats.fps.toFixed(0)} fps`)
  await browser.close()
}
server.kill()
