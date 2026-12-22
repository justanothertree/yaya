// @vitest-environment happy-dom
/**
 * The morph's export, asked without a browser: how a sheet is laid out, which frames a GIF keeps
 * and how long each is held, and what the encoder actually wrote.
 *
 * ⚠️ THE GIF IS READ BACK BY A PARSER WRITTEN HERE FROM THE GIF89a SPEC, never by gif.ts's own
 * code: a test that checks an encoder with the encoder's arithmetic agrees with it by
 * construction (CLAUDE.md §2). And the expectations are the world's — "a ping-pong of 40 frames
 * at 20 fps is 78 frame-times of 5 hundredths" — not the plan's own sums read back.
 *
 * happy-dom has no 2D canvas, so frames are drawn on `testCanvas`, which keeps real pixels but
 * draws plainly; the PNG's bytes, and what either file LOOKS like, are opened in Chromium.
 */
import { describe, expect, it, vi } from 'vitest'
import { PRESETS, pairsOf, type Drawing } from './morph'
import { FPS, FRAMES, KEYS, totalFrames, type Playback } from './morphClock'
import {
  GIF_FPS_MOST,
  GIF_HOLD_MOST,
  GIF_MOST,
  GIF_SIZE,
  SHEET_CELL,
  SLICE_MS,
  cellAt,
  fileName,
  gifDelay,
  gifOff,
  gifPlan,
  makeGif,
  makeSheet,
  sheetLayout,
  type Gif as Made,
  type Morph,
} from './morphExport'
import { keyOf } from './morphKeys'
import { DARK } from './morphPaint'
import { PALETTE } from './morphTint'
import { pixelsOf, testCanvas, type TestCanvas } from './morphTestCanvas'

/**
 * ⚠️ A LEDGER OF THE MELT FIELDS' ROWS: how many have been worked out, whoever asked. The export
 * says it hands the page back every few rows of a field; counting the pauses before the first
 * frame could not tell that from a runner that worked a whole field out and then paused thirty
 * times, or one that worked the whole field out on every slice — thirty times the work, the same
 * picture. Rows are the unit the claim is in, so rows are what is counted.
 */
const rows = vi.hoisted(() => ({ done: 0 }))
vi.mock('./morph', async (importActual) => {
  const actual = await importActual<typeof import('./morph')>()
  return {
    ...actual,
    inkField: (...args: Parameters<typeof actual.inkField>) => {
      const [, size, , from = 0, to = size] = args
      rows.done += to - from
      return actual.inkField(...args)
    },
  }
})

/* ----------------------------------------------------------------------- a GIF, by spec -- */

type Gif = {
  signature: string
  width: number
  height: number
  /** the NETSCAPE2.0 block's count: 0 is for ever, null is no block (plays once) */
  loop: number | null
  /** each graphic control extension's delay, in hundredths of a second */
  delays: number[]
  images: { x: number; y: number; w: number; h: number }[]
  /** whether the file ended with its trailer, 0x3B, exactly at its last byte */
  ended: boolean
}

/**
 * A GIF89a, read as https://www.w3.org/Graphics/GIF/spec-gif89a.txt lays it out: the header,
 * the logical screen descriptor (and a global colour table if its top bit says so), then blocks
 * until the trailer — 0x21 extensions (0xF9 graphic control, 0xFF application) and 0x2C images,
 * every one of which ends in data sub-blocks: a length byte, that many bytes, until a zero.
 */
function readGif(bytes: Uint8Array): Gif {
  let p = 0
  const u8 = () => {
    if (p >= bytes.length) throw new Error('ran off the end of the file')
    return bytes[p++]
  }
  const u16 = () => u8() | (u8() << 8)
  const text = (n: number) => String.fromCharCode(...Array.from({ length: n }, u8))
  const subBlocks = () => {
    for (let n = u8(); n; n = u8()) p += n
  }
  const table = (packed: number) => {
    if (packed & 0x80) p += 3 * (1 << ((packed & 7) + 1))
  }

  const signature = text(6)
  const width = u16()
  const height = u16()
  const screen = u8()
  u8() // background colour index
  u8() // pixel aspect ratio
  table(screen)

  const out: Gif = { signature, width, height, loop: null, delays: [], images: [], ended: false }
  for (;;) {
    const introducer = u8()
    if (introducer === 0x3b) {
      out.ended = p === bytes.length
      return out
    }
    if (introducer === 0x2c) {
      const x = u16()
      const y = u16()
      const w = u16()
      const h = u16()
      table(u8())
      u8() // LZW minimum code size
      subBlocks()
      out.images.push({ x, y, w, h })
    } else if (introducer === 0x21) {
      const label = u8()
      if (label === 0xf9) {
        expect(u8(), 'a graphic control block is 4 bytes').toBe(4)
        u8() // disposal and flags
        out.delays.push(u16())
        u8() // transparent index
        expect(u8(), 'and ends at once').toBe(0)
      } else if (label === 0xff) {
        const id = text(u8())
        if (id === 'NETSCAPE2.0') {
          expect(u8(), 'the looping sub-block is 3 bytes').toBe(3)
          expect(u8(), 'whose first says "loop"').toBe(1)
          out.loop = u16()
        }
        subBlocks()
      } else subBlocks()
    } else throw new Error(`no GIF block starts 0x${introducer.toString(16)} (byte ${p - 1})`)
  }
}

/* ----------------------------------------------------------------------------- fixtures -- */

/* a line across and a line down: every frame between them is a different picture, so nothing in
   a file made of them is merged away as a repeat */
const across: Drawing = [
  {
    points: [
      [-0.8, 0],
      [0.8, 0],
    ],
    radius: 0.04,
  },
]
const down: Drawing = [
  {
    points: [
      [0, -0.8],
      [0, 0.8],
    ],
    radius: 0.04,
  },
]
/* a line across the lower quarter: a third drawing nothing else in a cell overlaps */
const low: Drawing = [
  {
    points: [
      [-0.8, 0.5],
      [0.8, 0.5],
    ],
    radius: 0.04,
  },
]

/** a morph through `drawings`, keyframe j in swatch `tints[j]` — Linear Glide unless `look` says
 *  otherwise, so every frame moves */
function morph(
  drawings: readonly Drawing[],
  playback: Partial<Playback>,
  tints = drawings.map((_, j) => j),
  look: Partial<Pick<Morph, 'easing' | 'style'>> = {},
): Morph {
  const keys = drawings.map((d, j) => keyOf(j, d, tints[j]))
  return {
    keys,
    pairs: pairsOf(drawings),
    playback: { keys: drawings.length, frames: 6, fps: 10, mode: 'loop', ...playback },
    easing: 'linear',
    style: 'glide',
    ...look,
  }
}

/** everything a job needs, made here: the test canvas, a pause that is a resolved promise */
const quick = { canvas: testCanvas, pause: () => Promise.resolve() }

const bytesOf = async (b: Blob | Made | null) =>
  new Uint8Array(await (b instanceof Blob ? b : b!.blob).arrayBuffer())

/** a sheet of `m`, made on test canvases, and whether a pixel of a cell — in the cell's own pixels
 *  — is inked (brighter than the stage's dark by a margin) */
async function sheetOf(m: Morph) {
  const made: TestCanvas[] = []
  let of = 0
  await makeSheet(m, {
    ...quick,
    canvas: (w, h) => {
      made.push(testCanvas(w, h))
      return made.at(-1)!
    },
    onProgress: (_, n) => (of = n),
  })
  const sheet = made[0]
  const px = pixelsOf(sheet)
  const layout = sheetLayout(totalFrames(m.playback))
  const lit = (i: number, x: number, y: number) => {
    const c = cellAt(i, layout)
    const o = ((c.y + y) * sheet.width + c.x + x) * 4
    return Math.max(px[o], px[o + 1], px[o + 2]) > 40
  }
  return { sheet, layout, lit, of }
}

/* ---------------------------------------------------------------------------- the sheet -- */

describe('the sheet', () => {
  it('lays any number of frames out near-square, in reading order, with no row left empty', () => {
    for (let n = 1; n <= 900; n++) {
      const l = sheetLayout(n)
      /* room for every frame, and the last row holds at least one: no blank row at the bottom */
      expect(l.columns * l.rows).toBeGreaterThanOrEqual(n)
      expect((l.rows - 1) * l.columns).toBeLessThan(n)
      /* square, or one row short of it: never a strip */
      expect(l.columns - l.rows, `n ${n}`).toBeGreaterThanOrEqual(0)
      expect(l.columns - l.rows, `n ${n}`).toBeLessThanOrEqual(1)
      expect([l.width, l.height]).toEqual([l.columns * SHEET_CELL, l.rows * SHEET_CELL])

      /* frame by frame: left to right, then down a row to the left edge — each cell inside the
         sheet, and none on top of another */
      const seen = new Set<string>()
      for (let i = 0; i < n; i++) {
        const { x, y } = cellAt(i, l)
        expect(x + SHEET_CELL).toBeLessThanOrEqual(l.width)
        expect(y + SHEET_CELL).toBeLessThanOrEqual(l.height)
        seen.add(`${x},${y}`)
        if (i === 0) expect([x, y]).toEqual([0, 0])
        else {
          const was = cellAt(i - 1, l)
          const right = y === was.y && x === was.x + SHEET_CELL
          const nextRow = x === 0 && y === was.y + SHEET_CELL
          expect(right || nextRow, `frame ${i} of ${n}`).toBe(true)
        }
      }
      expect(seen.size).toBe(n)
    }
  })

  it('is one row for the smallest morph, and one canvas iOS allows for the largest', () => {
    const fewest = sheetLayout(totalFrames({ keys: KEYS.min, frames: FRAMES.min }))
    expect([fewest.columns, fewest.rows]).toEqual([2, 1])
    /* eight drawings at 120 frames a step: 834 frames */
    const most = sheetLayout(totalFrames({ keys: KEYS.max, frames: FRAMES.max }))
    expect(most.n).toBe(834)
    expect([most.columns, most.rows]).toEqual([29, 29])
    /* iOS Safari refuses a canvas over 4096² pixels in area */
    expect(most.width * most.height).toBeLessThanOrEqual(4096 * 4096)
  })

  it('puts frame k in cell k, the first drawing first and the last last, on the stage’s dark', async () => {
    const sheets: TestCanvas[] = []
    const m = morph([across, down], { frames: 7 }, [0, 1])
    const blob = await makeSheet(m, {
      ...quick,
      canvas: (w, h) => {
        const c = testCanvas(w, h)
        sheets.push(c)
        return c
      },
    })
    expect(blob?.type).toBe('image/png')
    const sheet = sheets[0]
    expect(sheet.encoded).toEqual(['image/png'])
    /* 7 frames: 3 × 3, two cells empty */
    expect([sheet.width, sheet.height]).toEqual([3 * SHEET_CELL, 3 * SHEET_CELL])
    const px = pixelsOf(sheet)
    const colours = (i: number) => {
      const { x, y } = cellAt(i, sheetLayout(7))
      const out = new Set<string>()
      for (let j = y; j < y + SHEET_CELL; j++)
        for (let k = x; k < x + SHEET_CELL; k++) {
          const o = (j * sheet.width + k) * 4
          out.add(`${px[o]} ${px[o + 1]} ${px[o + 2]}`)
        }
      return out
    }
    const dark = '5 5 13'
    /* the swatches' own bytes, as the sheet must hold them */
    const [sky, coral] = [0, 1].map((i) => PALETTE[i].rgb.join(' '))
    /* frame 1 is drawing A, in A's Sky; frame 7 drawing B, in B's Coral; between, neither */
    expect(colours(0)).toEqual(new Set([dark, sky]))
    expect(colours(6)).toEqual(new Set([dark, coral]))
    expect(colours(3).has(sky) || colours(3).has(coral)).toBe(false)
    expect(colours(3).size).toBe(2)
    /* and the two cells past the last frame are the dark, not see-through */
    expect(colours(7)).toEqual(new Set([dark]))
    expect(colours(8)).toEqual(new Set([dark]))
    expect(DARK).toBe('#05050d')
    /* where frame 1's line lies across the middle of its cell, frame 7's runs down it */
    const at = (i: number, fx: number, fy: number) => {
      const { x, y } = cellAt(i, sheetLayout(7))
      const o =
        ((y + Math.round(fy * SHEET_CELL)) * sheet.width + x + Math.round(fx * SHEET_CELL)) * 4
      return `${px[o]} ${px[o + 1]} ${px[o + 2]}`
    }
    expect([at(0, 0.25, 0.5), at(0, 0.5, 0.25)]).toEqual([sky, dark])
    expect([at(6, 0.25, 0.5), at(6, 0.5, 0.25)]).toEqual([dark, coral])
  })

  it('holds every frame once, in a ping-pong too long for one GIF, thinned by neither', async () => {
    /* four drawings at 82 frames a step: (4 − 1)(82 − 1) + 1 = 244 frames — over the GIF's 240,
       and a ping-pong, which a GIF plays out and back. A sheet is the frames, not a performance
       of them: 244 cells, ⌈√244⌉ = 16 a row, 16 rows */
    const { sheet, of } = await sheetOf(
      morph([across, down, low, across], { frames: 82, mode: 'pingpong' }),
    )
    expect(of).toBe(244)
    expect([sheet.width, sheet.height]).toEqual([16 * SHEET_CELL, 16 * SHEET_CELL])
  })

  it('follows the easing: Overshoot carries the shape past the last drawing, as the stage does', async () => {
    /* across → down: B is a line down the middle whose ends are 0.8 from it, rows 12.8 and 115.2
       of a 128 px cell. Overshoot takes the morph 10% past B, so some frame has ink further out
       than a pixel beyond those ends; Linear never goes past them */
    const beyond = async (easing: Morph['easing']) => {
      const { layout, lit } = await sheetOf(
        morph([across, down], { frames: 24 }, [0, 1], { easing }),
      )
      let n = 0
      for (let i = 0; i < layout.n; i++)
        for (let y = 0; y < SHEET_CELL; y++) {
          if (y > 0.1 * SHEET_CELL - 1 && y < 0.9 * SHEET_CELL + 1) continue
          for (let x = 0; x < SHEET_CELL; x++) if (lit(i, x, y)) n++
        }
      return n
    }
    expect(await beyond('linear')).toBe(0)
    expect(await beyond('overshoot')).toBeGreaterThan(0)
  })

  it('draws a melt as the melt, at its own cell’s size: drawing A as thick as its pen', async () => {
    /* frame 1 of a melt is drawing A, the line across: its pen's radius is 0.04 of the square's
       half-width of 1, so it is 0.08 / 2 × 128 = 5.12 px thick, centred on the cell's middle row.
       A glide frame on this canvas is a line a pixel wide, and a field worked out at another size
       puts the line somewhere else in the cell */
    const { lit } = await sheetOf(morph([across, down], { frames: 6 }, [0, 1], { style: 'melt' }))
    const middle = SHEET_CELL / 2
    let thick = 0
    for (let y = 0; y < SHEET_CELL; y++) if (lit(0, middle, y)) thick++
    expect(thick).toBeGreaterThanOrEqual(4)
    expect(thick).toBeLessThanOrEqual(7)
    expect(lit(0, middle, middle)).toBe(true)
  })

  it('melts each step between its own two drawings: the last frame is the last drawing', async () => {
    /* across → down → low: the last cell is `low`, a line across the lower quarter (row 96 of
       128), and not `down`, whose line runs through the upper middle (column 64, row 32) */
    const m = morph([across, down, low], { frames: 4 }, [0, 1, 2], { style: 'melt' })
    const { layout, lit } = await sheetOf(m)
    const last = layout.n - 1
    expect(lit(last, SHEET_CELL / 4, (3 * SHEET_CELL) / 4)).toBe(true)
    expect(lit(last, SHEET_CELL / 2, SHEET_CELL / 4)).toBe(false)
    /* and the middle frame, B, is `down` and not `low` */
    const b = (layout.n - 1) / 2
    expect(lit(b, SHEET_CELL / 2, SHEET_CELL / 4)).toBe(true)
    expect(lit(b, SHEET_CELL / 4, (3 * SHEET_CELL) / 4)).toBe(false)
  })
})

/* ------------------------------------------------------------------------- GIF timing -- */

describe('the GIF’s timing', () => {
  it('holds a frame a whole number of hundredths, never under two', () => {
    /* 100 / fps, to the nearest hundredth: 12 fps is 8.33, held 8 */
    expect([1, 10, 12, 24, 25, 30, 50].map(gifDelay)).toEqual([100, 10, 8, 4, 4, 3, 2])
    /* ⚠️ and where the nearest is the one ABOVE: 100 / 6 is 16.7 and 100 / 15 is 6.7. Every speed
       above has a fraction under a half or none, where rounding down agrees with rounding */
    expect([6, 15].map(gifDelay)).toEqual([17, 7])
    /* ⚠️ and above 50 fps, still 2: a browser plays a delay of 1 as 10, five times slower */
    for (let fps = GIF_FPS_MOST; fps <= FPS.max; fps++) expect(gifDelay(fps)).toBe(2)
    /* within the Speed slider's 60, rounding alone never gets below 2 (100 / 60 is 1.67); the
       floor is for the speed it does not offer yet, where rounding would say 1 */
    expect([67, 100, 240].map(gifDelay)).toEqual([2, 2, 2])
    for (let fps = FPS.min; fps <= FPS.max; fps++) {
      expect(Number.isInteger(gifDelay(fps))).toBe(true)
      expect(gifDelay(fps)).toBeGreaterThanOrEqual(2)
    }
  })

  it('is the stage’s speed exactly only where a frame is a whole number of hundredths', () => {
    /* a frame at f fps is 100 / f hundredths, so the GIF keeps time with the stage just where
       that is whole — 1, 2, 4, 5, 10, 20, 25, 50 — and is off by something everywhere else */
    for (let fps = FPS.min; fps <= GIF_FPS_MOST; fps++)
      expect(gifOff(fps) === 0, `${fps} fps`).toBe(100 % fps === 0)
    /* and by how much, in percent of the stage's lap: 3 hundredths against 2.5 at 40 fps is 20%
       longer; against 3.45 at 29 fps, 13% shorter; 8 against 8.33 at 12 fps, 4% shorter */
    expect([40, 29, 12].map(gifOff)).toEqual([20, -13, -4])
    /* what the panel's lap figure says agrees: a GIF lap over the stage's, less one */
    for (const fps of [12, 29, 40]) {
      const p = { keys: 3, frames: 24, fps, mode: 'loop' as const }
      const stage = totalFrames(p) / fps
      expect((gifPlan(p).seconds / stage - 1) * 100).toBeCloseTo(gifOff(fps), 9)
    }
  })

  it('keeps every frame of a morph that fits, each held one frame’s time, once through', () => {
    /* 24 frames at 12 fps: 24 images of 8 hundredths, 1.92 seconds */
    const p = gifPlan({ keys: 2, frames: 24, fps: 12, mode: 'loop' })
    expect(p.frames).toEqual(Array.from({ length: 24 }, (_, k) => k))
    expect(p.delays).toEqual(Array(24).fill(8))
    expect([p.kept, p.total, p.seconds]).toEqual([24, 24, 1.92])
  })

  it('goes there and back in ping-pong, neither end shown twice, the way back held as long', () => {
    const p = gifPlan({ keys: 2, frames: 4, fps: 25, mode: 'pingpong' })
    expect(p.frames).toEqual([0, 1, 2, 3, 2, 1])
    expect(p.delays).toEqual([4, 4, 4, 4, 4, 4])
    /* three drawings, 3 frames a step: out to frame 4 and back to 1, then round to 0 again */
    const q = gifPlan({ keys: 3, frames: 3, fps: 10, mode: 'pingpong' })
    expect(q.frames).toEqual([0, 1, 2, 3, 4, 3, 2, 1])
    /* the smallest there is: A, B, and round */
    expect(gifPlan({ keys: 2, frames: 2, fps: 10, mode: 'pingpong' }).frames).toEqual([0, 1])
    expect(gifPlan({ keys: 2, frames: 2, fps: 10, mode: 'loop' }).frames).toEqual([0, 1])
  })

  it('keeps every drawing when it must thin, spread evenly, and takes nothing off the lap', () => {
    let thinned = 0
    for (let keys = KEYS.min; keys <= KEYS.max; keys++)
      for (let frames = FRAMES.min; frames <= FRAMES.max; frames++)
        for (const mode of ['loop', 'pingpong'] as const) {
          const playback: Playback = { keys, frames, fps: 12, mode }
          const p = gifPlan(playback)
          const total = totalFrames(playback)
          const at = `${keys} drawings × ${frames}, ${mode}`

          /* never more images than the ceiling */
          expect(p.frames.length, at).toBeLessThanOrEqual(GIF_MOST)
          expect(p.frames.length, at).toBe(p.delays.length)
          /* every keyframe — drawing j is frame j(F − 1) — is one of them */
          for (let j = 0; j < keys; j++) expect(p.frames, at).toContain(j * (frames - 1))

          /* a lap of the morph is `total` frames once through, or out and back with neither end
             twice; the file runs exactly that many frames, each the GIF's own frame time — which
             is the stage's only where 100 / fps is whole (gifOff says how far it is off) */
          const lap = mode === 'loop' ? total : 2 * (total - 1)
          expect(
            p.delays.reduce((a, b) => a + b, 0),
            at,
          ).toBe(lap * gifDelay(12))

          /* the way out climbs to the last frame, the way back comes down without either end */
          const out = p.frames.slice(0, p.kept)
          expect(out[0]).toBe(0)
          expect(out.at(-1)).toBe(total - 1)
          for (let i = 1; i < out.length; i++) expect(out[i]).toBeGreaterThan(out[i - 1])
          if (mode === 'pingpong')
            expect(p.frames.slice(p.kept)).toEqual(out.slice(1, -1).reverse())
          else expect(p.frames).toHaveLength(p.kept)

          if (p.kept === total) {
            /* nothing to thin: every frame, each held one frame's time */
            expect(
              p.delays.every((d) => d === gifDelay(12)),
              at,
            ).toBe(true)
            continue
          }
          thinned++
          /* thinned only as far as it had to be: one more frame a step would be over the ceiling.
             ⚠️ COUNTED FROM THE PLAN'S OWN FRAMES, NOT BY gifImages, which is the sum the plan was
             thinned with — asked that, an overcount agrees with itself. One more frame in each
             step is K − 1 more images on the way out, and as many again on a ping-pong's way back */
          const more = p.frames.length + (mode === 'loop' ? 1 : 2) * (keys - 1)
          expect(more, at).toBeGreaterThan(GIF_MOST)
          /* evenly within each step: the gaps between kept frames differ by one frame at most */
          for (let s = 0; s < keys - 1; s++) {
            const inStep = out.filter((k) => k >= s * (frames - 1) && k <= (s + 1) * (frames - 1))
            const gaps = inStep.slice(1).map((k, i) => k - inStep[i])
            expect(Math.max(...gaps) - Math.min(...gaps), at).toBeLessThanOrEqual(1)
          }
        }
    /* and the sweep reached the case it is about */
    expect(thinned).toBeGreaterThan(100)
  })
})

/* ---------------------------------------------------------------------------- the files -- */

describe('the files', () => {
  it('names a file for what is in it', () => {
    expect(fileName('gif', 3, 47, 'glide', 'loop')).toBe('morph-3keys-47f-glide.gif')
    expect(fileName('gif', 8, 120, 'melt', 'pingpong')).toBe('morph-8keys-120f-melt-pingpong.gif')
    expect(fileName('sheet', 2, 24, 'melt', 'pingpong')).toBe('morph-2keys-24f-melt-sheet.png')
  })

  it('writes a GIF89a that loops for ever, an image and a delay for every frame', async () => {
    /* six frames at 10 fps: six images, each held a tenth of a second */
    const made: TestCanvas[] = []
    const bytes = await bytesOf(
      await makeGif(morph([across, down], { frames: 6, fps: 10 }), {
        ...quick,
        canvas: (w, h) => {
          made.push(testCanvas(w, h))
          return made.at(-1)!
        },
      }),
    )
    const gif = readGif(bytes)
    expect(gif.signature).toBe('GIF89a')
    expect([gif.width, gif.height]).toEqual([GIF_SIZE, GIF_SIZE])
    expect(gif.loop).toBe(0)
    expect(gif.images).toHaveLength(6)
    expect(gif.delays).toEqual([10, 10, 10, 10, 10, 10])
    expect(gif.ended).toBe(true)
    /* the first image is the whole picture; every one inside the screen */
    expect(gif.images[0]).toEqual({ x: 0, y: 0, w: GIF_SIZE, h: GIF_SIZE })
    for (const r of gif.images) {
      expect(r.x + r.w).toBeLessThanOrEqual(GIF_SIZE)
      expect(r.y + r.h).toBeLessThanOrEqual(GIF_SIZE)
    }
    /* ⚠️ AND A FRAME FILLS THE GIF: the container's numbers say nothing about where a frame was
       drawn. The last painted is B, the line down the middle, in B's Coral — column 120 of 240,
       and 0.6 of the way down from the middle is row 0.8 × 240 = 192 — on the stage's dark */
    const px = pixelsOf(made.find((c) => c.width === GIF_SIZE)!)
    const at = (x: number, y: number) => {
      const o = (y * GIF_SIZE + x) * 4
      return `${px[o]} ${px[o + 1]} ${px[o + 2]}`
    }
    expect(at(GIF_SIZE / 2, Math.round(0.8 * GIF_SIZE))).toBe(PALETTE[1].rgb.join(' '))
    expect(at(0, 0)).toBe('5 5 13')
  })

  it('writes a ping-pong through three drawings out and back, at its speed', async () => {
    /* 5 frames a step, three drawings: 9 frames, out and back is 16 images; 25 fps is 4 cs */
    const m = morph([across, down, PRESETS.square], { frames: 5, fps: 25, mode: 'pingpong' })
    const gif = readGif(await bytesOf(await makeGif(m, quick)))
    expect(gif.images).toHaveLength(16)
    expect(gif.delays).toEqual(Array(16).fill(4))
    expect(gif.loop).toBe(0)
  })

  it('writes a thinned file with each kept frame held until the next, running as long', async () => {
    const m = morph([across, down], { frames: 40, fps: 20, mode: 'pingpong' })
    /* a ceiling of 20 images: 11 frames of the 40 kept, out and back */
    const plan = gifPlan(m.playback, 20)
    expect(plan.kept).toBe(11)
    const gif = readGif(await bytesOf(await makeGif(m, quick, plan)))
    expect(gif.images).toHaveLength(20)
    /* a ping-pong of 40 frames at 20 fps is 78 frame-times of 5 hundredths: 3.9 seconds */
    expect(gif.delays.reduce((a, b) => a + b, 0)).toBe(78 * 5)
    expect(gif.delays).toEqual(plan.delays)
    /* each a whole number of frames, and longer than one frame's time: these are held */
    for (const d of gif.delays) {
      expect(d % 5).toBe(0)
      expect(d).toBeGreaterThan(5)
    }
  })

  it('holds a still stretch as long as a GIF can, and counts what it could not hold', async () => {
    /* one drawing, then seven empty pads at the slowest speed and the most frames: six steps
       between empty pads are all the stage's dark, 6 × 119 frames of a second each — 714 s of
       one picture, where a GIF's delay is 16 bits of hundredths and holds 655.35 s at most */
    const empty: Drawing = []
    const m = morph([across, empty, empty, empty, empty, empty, empty, empty], {
      frames: FRAMES.max,
      fps: FPS.min,
    })
    expect(FPS.min).toBe(1)
    const lap = totalFrames(m.playback) * 100
    const made = await makeGif(m, quick)
    const gif = readGif(await bytesOf(made))
    /* nothing wrapped round: the longest hold is the format's own limit, and the lap is whole
       but for what did not fit, which the room is told */
    expect(Math.max(...gif.delays)).toBe(GIF_HOLD_MOST)
    expect(made!.short).toBeGreaterThanOrEqual(714 * 100 - GIF_HOLD_MOST)
    expect(gif.delays.reduce((a, b) => a + b, 0) + made!.short).toBe(lap)
    /* and a morph that never comes near it loses nothing */
    expect((await makeGif(morph([across, down], { fps: FPS.min }), quick))!.short).toBe(0)
  })

  it('stops when its job is aborted, and makes nothing', async () => {
    for (const make of [makeGif, makeSheet]) {
      const job = new AbortController()
      let reached = 0
      const out = await make(morph([across, down], { frames: 30 }), {
        ...quick,
        signal: job.signal,
        onProgress: (done) => {
          reached = done
          if (done === 3) job.abort()
        },
      })
      expect(out).toBeNull()
      expect(reached).toBe(3)
    }
  })

  it('hands the page back whenever it has worked for a slice, and says how far it has got', async () => {
    let clock = 0
    const pauses: number[] = []
    const progress: number[] = []
    const blob = await makeGif(morph([across, down], { frames: 30 }), {
      canvas: testCanvas,
      /* every look at the clock finds 5 ms gone: a frame costs a few ms in a browser */
      now: () => (clock += 5),
      pause: async () => {
        pauses.push(clock)
      },
      onProgress: (done, of) => {
        expect(of).toBe(30)
        progress.push(done)
      },
    })
    expect(blob).not.toBeNull()
    expect(progress).toEqual(Array.from({ length: 30 }, (_, i) => i + 1))
    /* a turn for the page at least every slice, and never twice in one */
    expect(pauses.length).toBeGreaterThanOrEqual(10)
    for (let i = 1; i < pauses.length - 1; i++) {
      expect(pauses[i] - pauses[i - 1]).toBeGreaterThanOrEqual(SLICE_MS)
      expect(pauses[i] - pauses[i - 1]).toBeLessThanOrEqual(SLICE_MS + 10)
    }
  })

  it('says how far it has got while it works the fields out, not only once each is done', async () => {
    rows.done = 0
    const told: { done: number; of: number; rows: number }[] = []
    /* two drawn pads and an empty one between: two fields of GIF_SIZE rows, none for the empty
       pad, then the frames — (3 − 1)(3 − 1) + 1 = 5 of them */
    const m = morph([across, [], down], { frames: 3 }, [0, 1, 2], { style: 'melt' })
    await makeGif(m, {
      ...quick,
      onProgress: (done, of) => told.push({ done, of, rows: rows.done }),
    })
    expect(rows.done).toBe(2 * GIF_SIZE)
    /* counted to the end, once each, with the end where it says */
    expect(told.map((p) => p.done)).toEqual(told.map((_, i) => i + 1))
    for (const p of told) expect(p.of).toBe(told.length)
    /* ⚠️ AND THE WORDS MOVE WHILE A FIELD IS WORKED OUT: never more than a few rows without one.
       Counted a field apiece, the first word came only once 240 rows were done — at the largest
       morph, "0%" for three quarters of the run */
    const fields = told.slice(0, -5)
    expect(fields[0].rows).toBeLessThanOrEqual(8)
    const gaps = fields.slice(1).map((p, i) => p.rows - fields[i].rows)
    expect(Math.max(...gaps)).toBeLessThanOrEqual(8)
    expect(fields.at(-1)!.rows).toBe(2 * GIF_SIZE)
  })

  it('works a melt field out a few rows at a time, handing the page back between', async () => {
    let clock = 0
    const seen: number[] = []
    rows.done = 0
    const m = morph([across, down], { frames: 3 }, [0, 1], { style: 'melt' })
    await makeGif(m, {
      canvas: testCanvas,
      /* a slice gone at every look, so every chance to pause is taken */
      now: () => (clock += SLICE_MS + 1),
      pause: async () => {
        seen.push(rows.done)
      },
    })
    /* two drawings' fields, GIF_SIZE rows each, worked out once — not once per slice */
    expect(rows.done).toBe(2 * GIF_SIZE)
    /* the page has a turn before one field is whole, and never waits more than a few rows: one
       field at the GIF's size is a block of about a tenth of a second */
    expect(seen[0]).toBeLessThan(GIF_SIZE)
    const gaps = seen.slice(1).map((r, i) => r - seen[i])
    expect(Math.max(...gaps)).toBeLessThanOrEqual(8)
  })
})
