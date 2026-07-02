// Print in-page QA data (bookmarks, stats) for a given query string.
import { spawn } from 'node:child_process'
import { chromium } from 'playwright'

const query = process.argv[2] ?? 'seed=1979&freeze=10'
const root = new URL('..', import.meta.url).pathname
const server = spawn('npx', ['vite', 'preview', '--port', '4173', '--strictPort', '--host', '127.0.0.1'], { cwd: root, stdio: 'ignore' })
await new Promise((r) => setTimeout(r, 2000))
const browser = await chromium.launch()
const page = await browser.newPage()
await page.goto(`http://127.0.0.1:4173/?${query}`)
await page.waitForFunction(() => window.__ulitsa?.ready === true, { timeout: 15000 })
const data = await page.evaluate(() => ({ stats: window.__ulitsa.stats, bookmarks: window.__ulitsa.bookmarks }))
console.log(JSON.stringify(data, null, 1))
await browser.close()
server.kill()
