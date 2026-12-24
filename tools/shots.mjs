import puppeteer from 'puppeteer-core'
import fs from 'node:fs'

const base = process.env.BASE_URL || 'http://127.0.0.1:4180/'
const outDir = process.env.OUT || '/workspace/martian-film-notes/shots'
const times = (process.env.TIMES || '6,30,55,80,100,119,135,150,175,215,250,280,310,345,375,415,450,480,530,548,580,592').split(',').map(Number)
fs.mkdirSync(outDir, { recursive: true })
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', protocolTimeout: 600000, args: ['--no-sandbox', '--disable-dev-shm-usage', '--use-gl=angle', '--use-angle=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader'] })
const page = await browser.newPage()
await page.setViewport({ width: 960, height: 540, deviceScaleFactor: 1 })
const errors = []
page.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') errors.push(m.type() + ': ' + m.text()) })
page.on('pageerror', e => errors.push('pageerror: ' + (e.stack || e.message)))
await page.goto(base + '?capture=1&q=' + (process.env.Q || 'high'), { waitUntil: 'load', timeout: 120000 })
await page.waitForFunction(() => window.__film && window.__film.ready, { timeout: 180000 })
const info = await page.evaluate(() => ({ duration: window.__film.duration }))
const stats = []
for (const t of times) {
  const t0 = Date.now()
  await page.evaluate(t => { window.__film.seek(t); window.__film.renderFrame(); window.__film.renderFrame() }, t)
  const file = `${outDir}/t${String(t).padStart(3, '0')}.png`
  await page.screenshot({ path: file })
  const lum = await page.evaluate(() => {
    const c = document.querySelector('canvas'); const g = document.createElement('canvas'); g.width = 64; g.height = 36
    const x = g.getContext('2d'); x.drawImage(c, 0, 0, 64, 36); const d = x.getImageData(0, 0, 64, 36).data
    let s = 0; for (let i = 0; i < d.length; i += 4) s += d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11; return s / (d.length / 4)
  })
  stats.push({ t, ms: Date.now() - t0, lum: Math.round(lum) })
}
console.log(JSON.stringify({ info, stats, errors: errors.slice(0, 30) }, null, 1))
await browser.close()
