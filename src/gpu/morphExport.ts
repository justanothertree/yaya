/**
 * The morph as files: a PNG sheet of every frame, and an animated GIF of it playing. Nothing is
 * uploaded or kept — each is made in the tab and handed to the browser as a download.
 *
 * ⚠️ BOTH ARE DRAWN ON THE CPU, BY THE FILMSTRIP'S OWN `paintFrame`, NOT CAPTURED FROM THE STAGE.
 * The stage is a WebGPU canvas, and reading one back is a second path to keep honest (and on this
 * project's headless Chromium a presented WebGPU canvas loses its device outright, so that path
 * could not even be tested here). Drawn this way the export works with no WebGPU at all, every
 * frame is exactly a thumbnail of the filmstrip at a bigger size, and morphExport.test.ts can open
 * the bytes it makes. What differs from the stage is what differs from the filmstrip: Canvas 2D's
 * anti-aliasing, and the stage's look — the files are plain ink whichever look it is in
 * (morphLook.ts).
 *
 * The planning is pure — which frames, how long each is held, how the sheet is laid out — so the
 * tests can ask it for every size the controls allow; the two runners are the only part that
 * needs a canvas, and they take one from the caller when it is a test.
 */
import { inkField, type Pair, type Style, type Easing } from './morph'
import { tAt, totalFrames, type Playback } from './morphClock'
import { tintAt, type Key } from './morphKeys'
import { DARK, meltSource, paintFrame, stepFields, type FrameArt, type Fields } from './morphPaint'
import { tintCss } from './morphTint'

/* ----------------------------------------------------------------------------- the sheet -- */

/**
 * A sheet cell's side, in pixels. ⚠️ 128, AND THE REASON IS THE LARGEST SHEET: eight drawings at
 * 120 frames a step is 834 frames, 29 × 29 cells, 3,712 px a side — 13.8 million pixels, under the
 * 16.7 million (4096²) that iOS Safari allows one canvas. 160 would be 4,640 a side and 21.5
 * million, a canvas that browser refuses. Twice a thumbnail's 56 css px at 2×, so a frame on the
 * sheet is at least as sharp as it was in the strip.
 */
export const SHEET_CELL = 128

export type SheetLayout = {
  /** frames on it */
  n: number
  columns: number
  rows: number
  cell: number
  width: number
  height: number
}

/**
 * Where n frames go on a sheet, in reading order. ⚠️ NEAR-SQUARE BY CONSTRUCTION: ⌈√n⌉ columns,
 * then as many rows as that needs. Since ⌈√n⌉ ≥ √n the rows are never more than the columns, and
 * since ⌈√n⌉ − 1 < √n they are never fewer than the columns less one — so a sheet is square or a
 * row short of it, and its last row is never empty. A long strip would be the same pixels in a
 * file most image viewers open shrunk to a line.
 */
export function sheetLayout(n: number, cell = SHEET_CELL): SheetLayout {
  const count = Math.max(1, Math.floor(n))
  const columns = Math.ceil(Math.sqrt(count))
  const rows = Math.ceil(count / columns)
  return { n: count, columns, rows, cell, width: columns * cell, height: rows * cell }
}

/** the top-left corner of frame i's cell: left to right, then the next row */
export const cellAt = (i: number, l: SheetLayout) => ({
  x: (i % l.columns) * l.cell,
  y: Math.floor(i / l.columns) * l.cell,
})

/* ------------------------------------------------------------------------------- the GIF -- */

/** a GIF's side, in pixels */
export const GIF_SIZE = 240
/** the most images one GIF is made of — see `gifPlan` */
export const GIF_MOST = 240

/** the fastest a GIF plays: two hundredths of a second a frame */
export const GIF_FPS_MOST = 50

/** the longest a GIF can hold one picture: its delay is 16 bits of hundredths, 655.35 s */
export const GIF_HOLD_MOST = 0xffff

/**
 * Hundredths of a second a frame is held at `fps`. ⚠️ NEVER UNDER 2: a GIF's delay is a whole
 * number of hundredths, and browsers play 0 or 1 as 10 — five times SLOWER, not faster
 * (src/draw/export.ts makes the same call). So above 50 fps a GIF plays at 50, and the panel says
 * so. Rounded otherwise: 12 fps holds each frame 8 hundredths, which plays at 12.5 — and only
 * where 100/fps is whole (1, 2, 4, 5, 10, 20, 25 and 50 fps) is that exactly the stage's speed.
 */
export const gifDelay = (fps: number) => Math.max(2, Math.round(100 / fps))

/**
 * How far a GIF's lap sits from the stage's at `fps`, in percent of the stage's: positive is
 * slower. The rounding in `gifDelay` moves it: 4% faster at 12 fps, 20% slower at 40, 13% faster
 * at 29.
 */
export const gifOff = (fps: number) => gifDelay(fps) * fps - 100

/** how far (`gifOff`) a GIF's speed may sit from the stage's before the panel says so */
export const GIF_OFF_MOST = 5

/** images a GIF of `keys` drawings at `per` frames a step is made of: once through for a loop,
 *  and for a ping-pong out and back with neither end twice (the clock's ring, morphClock.ts) */
export function gifImages(keys: number, per: number, mode: Playback['mode']): number {
  const span = (keys - 1) * (per - 1)
  return mode === 'loop' ? span + 1 : 2 * span
}

export type GifPlan = {
  /** the morph's frames, in the order the file shows them — a ping-pong's way back included */
  frames: number[]
  /** how long each is held, in hundredths of a second */
  delays: number[]
  /** different frames of the morph it shows, and how many the morph has */
  kept: number
  total: number
  /** frames kept in each step: the playback's own, unless there were too many */
  per: number
  /** hundredths of a second one frame of the morph takes */
  delay: number
  /** one lap of the file, in seconds */
  seconds: number
}

/**
 * Which frames a GIF of this playback shows, in order, and for how long each.
 *
 * ⚠️ AT MOST `most` IMAGES, AND THE REASON IS MEMORY. GifEncoder (src/draw/gif.ts) keeps every
 * frame as two bytes a pixel until `finish`, and `finish` then works through all of them in one
 * call the page cannot interrupt. Eight drawings at 120 frames a step, ping-pong, would be 1,666
 * images: 192 MB of keys at 240 px before a byte is written. So a morph with more frames than
 * that keeps fewer of them — never silently: the panel says how many before anything is made.
 *
 * ⚠️ THINNED PER STEP, SO EVERY DRAWING IS STILL IN IT. Taking every n-th frame of the whole
 * morph lands on a keyframe only where n divides the step: at 120 frames a step (119 between
 * drawings) every 4th frame would skip all seven of them but A. Instead each step keeps `per`
 * frames spread evenly across it, its two ends always — keyframe j is frame j(F − 1) and is
 * kept for every K, F and ceiling (morphExport.test.ts sweeps them all).
 *
 * ⚠️ AND A KEPT FRAME IS HELD UNTIL THE NEXT ONE WOULD BE SHOWN, so thinning takes nothing off the
 * lap: each image's place on the clock's ring (morphClock.ts — a loop is frames 0 to N − 1, a
 * ping-pong 0 up to N − 1 and back down to 1), and its hold the distance to the next place, times
 * a frame's delay. That lap is the stage's only as far as `delay` allows — whole hundredths, so
 * exactly the stage's only where 100/fps is whole; the panel says when it is more than
 * GIF_OFF_MOST off (gifOff). Kept frames are real frames of the morph, never a blend of two, so
 * the GIF and the filmstrip show the same pictures.
 */
export function gifPlan(p: Playback, most = GIF_MOST): GifPlan {
  const total = totalFrames(p)
  const delay = gifDelay(p.fps)
  let per = p.frames
  while (per > 2 && gifImages(p.keys, per, p.mode) > most) per--

  const span = p.frames - 1
  const kept: number[] = [0]
  for (let s = 0; s < p.keys - 1; s++)
    for (let i = 1; i < per; i++) kept.push(s * span + Math.round((i * span) / (per - 1)))

  /* places on the ring: the way out, then — for a ping-pong — back down, neither end again */
  const lap = p.mode === 'loop' ? total : 2 * (total - 1)
  const back = p.mode === 'loop' ? [] : kept.slice(1, -1).reverse()
  const frames = [...kept, ...back]
  const places = [...kept, ...back.map((k) => lap - k)]
  const delays = places.map((q, i) => ((places[i + 1] ?? lap) - q) * delay)
  return {
    frames,
    delays,
    kept: kept.length,
    total,
    per,
    delay,
    seconds: (lap * delay) / 100,
  }
}

/* ------------------------------------------------------------------------------ the files -- */

/** "morph-3keys-47f-glide.gif": what is in it, so two exports of one morph can be told apart */
export function fileName(
  kind: 'sheet' | 'gif',
  keys: number,
  frames: number,
  style: Style,
  mode: Playback['mode'],
): string {
  const base = `morph-${keys}keys-${frames}f-${style}`
  return kind === 'sheet'
    ? `${base}-sheet.png`
    : `${base}${mode === 'pingpong' ? '-pingpong' : ''}.gif`
}

/** everything a frame of the morph is made from, as it stood when the export was asked for */
export type Morph = {
  keys: readonly Key[]
  pairs: readonly Pair[]
  playback: Playback
  easing: Easing
  style: Style
}

export type Job = {
  /** aborting it stops the export at its next pause, and it resolves null */
  signal?: AbortSignal
  /** how much is done, of how much: frames painted (and, for Melt, slices of its fields' rows
   *  worked out first) — `done === of` means only the encoding is left */
  onProgress?: (done: number, of: number) => void
  /** a fresh canvas: the document's, unless a test hands one in */
  canvas?: (w: number, h: number) => HTMLCanvasElement
  /** hand the main thread back for a moment: a macrotask, unless a test hands one in */
  pause?: () => Promise<void>
  now?: () => number
}

/** the slice of main-thread time worked through before the page gets it back */
export const SLICE_MS = 12

/** thrown inside a runner when its job is aborted, and turned into null at the top */
const STOPPED = Symbol('stopped')

const canvasOf = (w: number, h: number) => {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  return c
}
const macrotask = () => new Promise<void>((done) => setTimeout(done, 0))

/**
 * ⚠️ TIME-SLICED, NOT EVERY n FRAMES: a melt frame at 240 px costs several times a glide frame,
 * and a count tuned for one is a freeze or a crawl for the other. Work runs until SLICE_MS has
 * passed, then the page gets a macrotask's turn — to paint the progress, take a click on Cancel,
 * scroll — and the abort is checked on the way back.
 */
function slicer(job: Job) {
  const now = job.now ?? (() => performance.now())
  const pause = job.pause ?? macrotask
  let since = now()
  return async () => {
    if (job.signal?.aborted) throw STOPPED
    if (now() - since < SLICE_MS) return
    await pause()
    since = now()
    if (job.signal?.aborted) throw STOPPED
  }
}

/** a 2D context to draw frames on and read them back from. ⚠️ willReadFrequently keeps it in
 *  memory rather than on the GPU, so a GPU reset mid-export (the stage's, say) cannot blank it,
 *  and getImageData does not wait on a GPU readback every frame */
function context(c: HTMLCanvasElement): CanvasRenderingContext2D {
  const ctx = c.getContext('2d', { willReadFrequently: true })
  if (!ctx) throw new Error('this browser would not lend it a 2D canvas')
  return ctx
}

/** frame k of the morph, as paintFrame takes it */
function artAt(m: Morph, k: number, fields: readonly (Fields | null)[] | null): FrameArt {
  const { step, t } = tAt(k, m.playback, m.easing)
  return {
    pair: m.pairs[step],
    t,
    style: m.style,
    fields: fields?.[step] ?? null,
    colour: tintCss(tintAt(m.keys, m.pairs, step, t)),
  }
}

/** rows of a melt field worked out between asking whether the page should have a turn */
const FIELD_ROWS = 8

/** Melt's fields at `size`, a slice of rows at a time, each slice counted — null for Glide */
async function fieldsAt(
  m: Morph,
  size: number,
  tick: () => Promise<void>,
  done: () => void,
): Promise<(Fields | null)[] | null> {
  if (m.style !== 'melt') return null
  const own: (Float32Array | null)[] = []
  for (let j = 0; j < m.keys.length; j++) {
    const src = meltSource(m.pairs, j)
    if (src) {
      const field = new Float32Array(size * size)
      /* a few rows at a time: one whole field at the GIF's size is a block the page would feel */
      for (let row = 0; row < size; row += FIELD_ROWS) {
        inkField(src, size, field, row, Math.min(size, row + FIELD_ROWS))
        done()
        await tick()
      }
      own.push(field)
    } else own.push(null)
  }
  return stepFields(own, m.pairs)
}

/**
 * How much work an export is, in the units onProgress counts: a frame painted, and a slice of a
 * melt field's rows. ⚠️ A FIELD IS COUNTED BY ITS SLICES, NOT AS ONE: a 240² field is thirty
 * slices, and a frame painted from it a few milliseconds. Counted one apiece, eight fields against
 * 239 frames were 3% of the count and three quarters of the time — measured in Chromium on 22 Dec
 * 2026, a Melt GIF of the largest morph said "0%" for 2.1 s of its 2.8, then counted from 10% to
 * 90% in under half a second. A slice and a frame are still not the same time each, but neither
 * is long, so the words move through the whole run. An empty pad has no field and counts nothing.
 */
const fieldWork = (m: Morph, size: number) =>
  m.style === 'melt'
    ? m.keys.filter((_, j) => meltSource(m.pairs, j)).length * Math.ceil(size / FIELD_ROWS)
    : 0

/** A PNG of every frame of the morph, in reading order — or null if it was stopped. */
export async function makeSheet(m: Morph, job: Job = {}): Promise<Blob | null> {
  const make = job.canvas ?? canvasOf
  const total = totalFrames(m.playback)
  const layout = sheetLayout(total)
  try {
    const sheet = make(layout.width, layout.height)
    const sctx = context(sheet)
    const cell = make(layout.cell, layout.cell)
    const cctx = context(cell)
    const tick = slicer(job)
    const of = fieldWork(m, layout.cell) + total
    let done = 0
    const step = () => job.onProgress?.(++done, of)

    const fields = await fieldsAt(m, layout.cell, tick, step)
    /* the stage's dark behind everything, so the cells past the last frame are not see-through */
    sctx.fillStyle = DARK
    sctx.fillRect(0, 0, layout.width, layout.height)
    for (let k = 0; k < total; k++) {
      paintFrame(cctx, layout.cell, artAt(m, k, fields))
      const { x, y } = cellAt(k, layout)
      sctx.drawImage(cell, x, y)
      step()
      await tick()
    }
    const blob = await new Promise<Blob | null>((done) => sheet.toBlob(done, 'image/png'))
    if (job.signal?.aborted) return null
    if (!blob) throw new Error('the browser could not encode a sheet this big')
    return blob
  } catch (e) {
    if (e === STOPPED) return null
    throw e
  }
}

/** An animated GIF of the morph playing, looping for ever — or null if it was stopped. `plan` is
 *  the playback's own (gifPlan); a test hands in one thinned to a smaller ceiling. */
/** a GIF, and the hundredths of its lap the format could not hold (see `makeGif`) */
export type Gif = { blob: Blob; short: number }

export async function makeGif(
  m: Morph,
  job: Job = {},
  plan: GifPlan = gifPlan(m.playback),
): Promise<Gif | null> {
  const make = job.canvas ?? canvasOf
  try {
    /* ⚠️ FETCHED WHEN ASKED FOR: the encoder is the paint room's (src/draw/gif.ts), and the Lab
       has no reason to load it for everyone who opens the morph and never exports */
    const { GifEncoder } = await import('../draw/gif')
    const c = make(GIF_SIZE, GIF_SIZE)
    const ctx = context(c)
    const tick = slicer(job)
    const of = fieldWork(m, GIF_SIZE) + plan.frames.length
    let done = 0
    const step = () => job.onProgress?.(++done, of)

    const fields = await fieldsAt(m, GIF_SIZE, tick, step)
    const enc = new GifEncoder(GIF_SIZE, GIF_SIZE)
    /* ⚠️ A STILL STRETCH CAN OUTLAST WHAT A GIF CAN SAY. GifEncoder folds a picture identical to
       the last into it, adding their delays, and writes the sum in 16 bits — so one drawing and
       seven empty pads at 1 fps made 725 s of dark, 72,500 hundredths, which wrapped round and
       played as 69.6 s: the room said a 13 min 54 s lap and the file ran 2 min 59 s (measured in
       Chromium, 22 Dec 2026). Only the pixels know whether a picture folds, and only once it is
       in. So where folding could pass the limit, it goes in held for nothing first — `count`
       then says whether it folded — and again, folding now for certain, held for what still
       fits. What does not is counted, and the room says so. Every other picture goes in once,
       so a file that never comes near the limit is byte for byte what it was. */
    let held = 0
    let short = 0
    for (let i = 0; i < plan.frames.length; i++) {
      paintFrame(ctx, GIF_SIZE, artAt(m, plan.frames[i], fields))
      const rgba = ctx.getImageData(0, 0, GIF_SIZE, GIF_SIZE).data
      const want = plan.delays[i]
      const was = enc.count
      if (held + want <= GIF_HOLD_MOST) {
        enc.add(rgba, want)
        held = enc.count === was ? held + want : want
      } else {
        enc.add(rgba, 0)
        const folded = enc.count === was
        const give = Math.min(want, folded ? GIF_HOLD_MOST - held : GIF_HOLD_MOST)
        enc.add(rgba, give)
        held = folded ? held + give : give
        short += want - give
      }
      step()
      await tick()
    }
    /* one turn for the page to say "finishing" before the one call it cannot interrupt */
    await (job.pause ?? macrotask)()
    if (job.signal?.aborted) return null
    const bytes = enc.finish(0)
    if (!bytes.length) throw new Error('there were no frames to put in it')
    return { blob: new Blob([bytes], { type: 'image/gif' }), short }
  } catch (e) {
    if (e === STOPPED) return null
    throw e
  }
}

/**
 * Hand a file to the browser. ⚠️ The object URL holds the whole file until it is let go of, and
 * is revoked on a timer rather than at once: revoking in the same tick can beat the download
 * starting in some browsers (src/draw/export.ts, and the account backup, make the same call).
 */
export function save(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

/** bytes, for a line of copy that has to fit on a phone */
export const sizeLabel = (n: number) =>
  n < 1024 * 1024
    ? `${Math.max(1, Math.round(n / 1024))} KB`
    : `${(n / (1024 * 1024)).toFixed(1)} MB`
