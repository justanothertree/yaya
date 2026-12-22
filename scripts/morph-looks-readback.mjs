// The Morph's stage looks, read back from the GPU: the check to run before changing anything in
// src/gpu/morph.wgsl that makes a look what it is (OPEN-DECISIONS 38h, 38l).
//
// Why it exists: what makes each look itself lives only in WGSL, and vitest cannot run WGSL.
// morph.test.ts pins the lines as text and morphLook.test.ts asks a CPU copy of Liquid's pool,
// but a review on 22 Dec 2026 changed the shader seven ways - Clean given Soft's glow, Neon's
// white taken away, a loop's join left to swell, a stroke's start no longer carried on, and more -
// and every test stayed green each time while the stage drew something else. Read back, each one
// was plain: a lone Clean line 14 px thick to 16, Neon's near-white pixels 6,227 to 0, 384 px of
// lump on the opening square, a line's left end 13 px short.
//
// It needs Playwright (preinstalled in the cloud sessions, not a dependency of this repository)
// and a dev server, on localhost because WebGPU exists only on a secure origin:
//   npx vite --port 5336 --strictPort
//   node scripts/morph-looks-readback.mjs http://localhost:5336/
// It prints one JSON object - every figure, then each claim with what it expects and whether it
// held - and exits 1 if any claim failed. Run it before a change and after: Soft's two md5s are the
// stage the room opens on, and must not move unless that is the change.
//
// ⚠️ THE STAGE IS NEVER PRESENTED. This headless SwiftShader destroys the GPU device the moment a
// WebGPU canvas presents, so the init script below hands the canvas a texture of its own from
// getCurrentTexture and reads that back with copyTextureToBuffer. SwiftShader is one adapter:
// another GPU may differ in the last bit, so a figure here is this machine's, and the claims are
// written with a pixel to spare.
/* the functions passed to page.evaluate and addInitScript run in the page, where these exist */
/* global window, document, HTMLInputElement */
/* global GPUCanvasContext, GPUTextureUsage, GPUBufferUsage, GPUMapMode */
import { createRequire } from 'node:module'
import crypto from 'node:crypto'
const require = createRequire(import.meta.url)
const { chromium } = require('playwright')

const base = process.argv[2] || 'http://localhost:5336/'
/* the stage forced to this square, so a drawing unit is 0.9 · SIDE / 2 pixels (fitSquare) */
const SIDE = 400
const PX = (0.9 * SIDE) / 2
/* the room's default brush, Medium (morph.ts BRUSHES), and the opening square's half-side */
const PEN = 0.04
const SQUARE = 0.6

function readback() {
  if (!('GPUCanvasContext' in window)) return
  const C = GPUCanvasContext.prototype
  const configure = C.configure
  const held = new WeakMap()
  window.__ctx = []
  C.configure = function (cfg) {
    held.set(this, { cfg, t: null })
    window.__ctx.push(this)
    return configure.call(this, cfg)
  }
  C.getCurrentTexture = function () {
    const s = held.get(this)
    const c = this.canvas
    if (!s.t || s.t.width !== c.width || s.t.height !== c.height) {
      s.t?.destroy()
      s.t = s.cfg.device.createTexture({
        label: 'probe screen',
        size: [c.width, c.height],
        format: s.cfg.format,
        usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC,
      })
    }
    return s.t
  }
  /* the last frame as RGBA rows, whatever the canvas's own format */
  window.__read = async () => {
    const s = held.get(window.__ctx.at(-1))
    const { t, cfg } = s
    const w = t.width
    const h = t.height
    const row = Math.ceil((w * 4) / 256) * 256
    const buf = cfg.device.createBuffer({
      size: row * h,
      usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
    })
    const enc = cfg.device.createCommandEncoder()
    enc.copyTextureToBuffer({ texture: t }, { buffer: buf, bytesPerRow: row }, [w, h])
    cfg.device.queue.submit([enc.finish()])
    await buf.mapAsync(GPUMapMode.READ)
    const src = new Uint8Array(buf.getMappedRange())
    const out = new Uint8Array(w * h * 4)
    const bgra = cfg.format.startsWith('bgra')
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const i = y * row + x * 4
        const o = (y * w + x) * 4
        out[o] = src[i + (bgra ? 2 : 0)]
        out[o + 1] = src[i + 1]
        out[o + 2] = src[i + (bgra ? 0 : 2)]
        out[o + 3] = src[i + 3]
      }
    buf.unmap()
    buf.destroy()
    return { w, h, data: out }
  }
}

const browser = await chromium.launch({ args: ['--enable-unsafe-webgpu'] })
const ctx = await browser.newContext({
  viewport: { width: 1440, height: 1000 },
  deviceScaleFactor: 1,
  reducedMotion: 'reduce',
})
const page = await ctx.newPage()
await page.addInitScript(readback)
await page.goto(`${base}#lab?demo=morph`)
await page.waitForFunction(
  () =>
    document.querySelector('.lab-canvas') &&
    !document.querySelector('.lab-veil') &&
    window.__ctx?.length,
  null,
  { timeout: 60000 },
)
await page.addStyleTag({
  content: `.lab-canvas { width: ${SIDE}px !important; height: ${SIDE}px !important; }`,
})
await page.click('button:has-text("Pause")', { timeout: 1000 }).catch(() => {})
await page.waitForTimeout(400)

const settle = () => page.waitForTimeout(250)
const look = async (name) => {
  await page.click(`.morph-looks button:has-text("${name}")`)
  await settle()
}
const style = async (name) => {
  await page.click(`[aria-label="Style"] button:has-text("${name}")`)
  await settle()
}

/** the stage now: its md5, and the figures every claim below is made of */
const measure = () =>
  page.evaluate(
    async ({ PX, PEN, SQUARE }) => {
      const { w, h, data } = await window.__read()
      const G = (x, y) => data[(y * w + x) * 4 + 1]
      const lit = (x, y) => G(x, y) > 60
      const X = (u) => Math.round(w / 2 + u * PX)
      const Y = (v) => Math.round(h / 2 + v * PX)
      let all = 0
      let white = 0
      let outside = 0
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) {
          const i = (y * w + x) * 4
          if (data[i] > 220 && data[i + 1] > 220 && data[i + 2] > 220) white++
          if (!lit(x, y)) continue
          all++
          /* how far this pixel is from the opening square's own line, in drawing units */
          const u = Math.abs((x + 0.5 - w / 2) / PX)
          const v = Math.abs((y + 0.5 - h / 2) / PX)
          const off =
            Math.max(u, v) <= SQUARE
              ? SQUARE - Math.max(u, v)
              : Math.hypot(Math.max(u - SQUARE, 0), Math.max(v - SQUARE, 0))
          if (off > PEN + 1.5 / PX) outside++
        }
      /* separate lit runs down a column, between two heights */
      const runs = (u, v0, v1) => {
        let n = 0
        let was = false
        for (let y = Y(v0); y <= Y(v1); y++) {
          const now = lit(X(u), y)
          if (now && !was) n++
          was = now
        }
        return n
      }
      /* the long line across the middle: its thickness down the centre, and where it starts */
      let top = -1
      let bottom = -1
      for (let y = Y(0); y <= Y(0.4); y++)
        if (lit(X(0), y)) {
          if (top < 0) top = y
          bottom = y
        }
      let start = -1
      for (let x = 0; x < w && top >= 0; x++)
        if (lit(x, Math.round((top + bottom) / 2))) {
          start = x
          break
        }
      let bytes = ''
      for (let i = 0; i < data.length; i += 8192)
        bytes += String.fromCharCode(...data.subarray(i, i + 8192))
      return {
        b64: btoa(bytes),
        lit: all,
        white,
        outside,
        pairs: { onePen: runs(-0.5, -0.75, -0.35), twoPens: runs(0.5, -0.75, -0.3) },
        thick: top < 0 ? 0 : bottom - top + 1,
        start,
      }
    },
    { PX, PEN, SQUARE },
  )
const md5 = (b64) => crypto.createHash('md5').update(Buffer.from(b64, 'base64')).digest('hex')

const scrub = async (value) => {
  await page.evaluate((value) => {
    const s = document.querySelector('input[aria-label="Scrub through the morph"]')
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(s, value)
    s.dispatchEvent(new Event('input', { bubbles: true }))
  }, String(value))
  await settle()
}

/* the stage as the room opens, in Soft: the bytes a change to any look must leave alone */
const R = { stage: `${SIDE}x${SIDE}`, soft: {}, square: {}, lines: {} }
R.soft.glide = md5((await measure()).b64)
await style('Melt')
R.soft.melt = md5((await measure()).b64)
await style('Glide')

/* the opening Square at its own first frame, a closed loop, in each look */
await scrub(0)
for (const name of ['Soft', 'Clean', 'Neon', 'Liquid']) {
  await look(name)
  const { lit, white, outside } = await measure()
  R.square[name] = { lit, white, outside }
}

/* pairs of lines a pen apart and two pens apart, and a long line alone, on Shape A */
for (const k of ['A', 'B']) await page.click(`button[aria-label="Clear Shape ${k}"]`)
const pad = await page.$('.morph-pad canvas[aria-label^="Shape A"]')
await pad.scrollIntoViewIfNeeded()
const box = await pad.boundingBox()
const at = (x, y) => [box.x + ((x + 1) / 2) * box.width, box.y + ((y + 1) / 2) * box.height]
const line = async (x0, y0, x1, y1) => {
  await page.mouse.move(...at(x0, y0))
  await page.mouse.down()
  await page.mouse.move(...at(x1, y1), { steps: 12 })
  await page.mouse.up()
  await page.waitForTimeout(120)
}
/* centres three pens apart leave a pen of dark between the ink; four pens apart leave two */
await line(-0.8, -0.6, -0.2, -0.6)
await line(-0.8, -0.6 + 3 * PEN, -0.2, -0.6 + 3 * PEN)
await line(0.2, -0.6, 0.8, -0.6)
await line(0.2, -0.6 + 4 * PEN, 0.8, -0.6 + 4 * PEN)
await line(-0.8, 0.2, 0.8, 0.2)
await scrub(0)
for (const name of ['Soft', 'Clean', 'Liquid']) {
  await look(name)
  const { pairs, thick, start } = await measure()
  R.lines[name] = { ...pairs, thick, start }
}
await browser.close()

/* each claim from what the look is said to be, with a pixel to spare. ⚠️ A CLOSED LOOP HAS NO
   LUMP: Liquid's square may put ink past its pen's band only where its four inner corners round
   off - 86 pixels on 22 Dec 2026 - where a join carried on past itself put 279 there */
const ink = 2 * PEN * PX
const { Clean, Liquid, Soft } = R.lines
const near = (a, b) => Math.abs(a - b) <= 1
R.claims = {
  'Clean is as thick as its ink, nothing past it': [
    Clean.thick,
    `${ink} ± 1`,
    near(Clean.thick, ink),
  ],
  'Soft glows past its ink': [Soft.thick, `> ${Clean.thick}`, Soft.thick > Clean.thick],
  'Clean never runs two strokes together': [Clean.onePen, 2, Clean.onePen === 2],
  'a lone Liquid stroke is as wide as Clean’s': [
    Liquid.thick,
    `${Clean.thick} ± 1`,
    near(Liquid.thick, Clean.thick),
  ],
  'a Liquid stroke starts where Clean’s does': [
    Liquid.start,
    `${Clean.start} ± 1`,
    near(Liquid.start, Clean.start),
  ],
  'Liquid merges strokes a pen apart': [Liquid.onePen, 1, Liquid.onePen === 1],
  'Liquid keeps strokes two pens apart': [Liquid.twoPens, 2, Liquid.twoPens === 2],
  'Neon has a near-white core': [
    R.square.Neon.white,
    `> ${R.square.Clean.lit / 4}`,
    R.square.Neon.white > R.square.Clean.lit / 4,
  ],
  'Clean has no white': [R.square.Clean.white, 0, R.square.Clean.white === 0],
  'Liquid’s square has no lump at its join': [
    R.square.Liquid.outside,
    '< 150',
    R.square.Liquid.outside < 150,
  ],
}
const failed = Object.entries(R.claims).filter(([, [, , ok]]) => !ok)
console.log(JSON.stringify(R, null, 1))
console.log(failed.length ? `FAILED: ${failed.map(([k]) => k).join('; ')}` : 'every claim held')
process.exit(failed.length ? 1 : 0)
