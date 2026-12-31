import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { dripsFrom } from './drip'
import { NONE, RAINBOW, SYMMETRIES, TOOLS, type Stroke, type Tool } from './strokes'

/**
 * An echo's trail through the painter everything on the site draws with.
 *
 * ⚠️ HOW SOLID A COPY COMES TO, NOT HOW FAINT EACH MARK IN IT IS. The first version of this asked for
 * the second: every mark was at its share, every tool passed, and a Rainbow brush's furthest copy
 * was three quarters solid on the page where a quarter was meant, because its marks lie over each
 * other. So this adds them up, as if they all lay on one spot, which is the most they can come to.
 *
 * ⚠️ EVERY TOOL, FROM THE TABLE THAT OWNS THEM, so one added later is asked as well.
 *
 * What it cannot see is a pixel: there is no canvas here, only what one would have been told.
 */

/** a canvas transform, in setTransform's own order */
type Matrix = [number, number, number, number, number, number]
type Mark = { how: string; alpha: number; op: string; style: string; m: Matrix }
/** what is on a canvas */
type Laid = {
  canvas: { width: number; height: number }
  marks: Mark[]
  /** the corners of everything drawn, in this canvas's own pixels, thickness included */
  reach: [number, number][]
}
type Paper = Laid & {
  ctx: CanvasRenderingContext2D
  /** every picture stamped down on it, as it was then: the painter lays the next on the same canvas */
  stamped: Laid[]
}

const under = ([a, b, c, d, e, f]: Matrix, [g, h, i, j, k, l]: Matrix): Matrix => [
  a * g + c * h,
  b * g + d * h,
  a * i + c * j,
  b * i + d * j,
  a * k + c * l + e,
  b * k + d * l + f,
]

/** how solid a set of marks comes to where they all lie on one spot */
const solid = (marks: Mark[]) => 1 - marks.reduce((clear, m) => clear * (1 - m.alpha), 1)

const papers = new Map<unknown, Paper>()

/** a canvas that writes down everything that puts paint on it */
function paper(width = 600, height = 400): Paper {
  const FRESH = {
    alpha: 1,
    op: 'source-over',
    stroke: '#000000',
    fill: '#000000',
    wide: 1,
    join: 'miter',
    m: [1, 0, 0, 1, 0, 0] as Matrix,
  }
  let now = { ...FRESH }
  let stack: (typeof now)[] = []
  let size = { width, height }
  const marks: Mark[] = []
  const reach: [number, number][] = []
  const stamped: Laid[] = []
  /* ⚠️ setting either side wipes it, even to what it was, as a real one does: the painter counts on it */
  const wipe = () => {
    now = { ...FRESH }
    stack = []
    marks.length = 0
    reach.length = 0
    stamped.length = 0
  }
  const canvas = {
    get width() {
      return size.width
    },
    set width(v) {
      size = { ...size, width: v }
      wipe()
    },
    get height() {
      return size.height
    },
    set height(v) {
      size = { ...size, height: v }
      wipe()
    },
    getContext: () => ctx,
  }
  const lay = (how: string, alpha = now.alpha, m = now.m) =>
    void marks.push({ how, alpha, op: now.op, style: /^fill/.test(how) ? now.fill : now.stroke, m })
  const touch = (x: number, y: number, rx = now.wide / 2, ry = rx) => {
    const [a, b, c, d, e, f] = now.m
    for (const u of [x - rx, x + rx])
      for (const v of [y - ry, y + ry]) reach.push([a * u + c * v + e, b * u + d * v + f])
  }
  /** the path being drawn, for the points its corners come to where the join is not a rounded one */
  let path: [number, number][] = []
  /* the two outer edges of a corner meet half a thickness out, over the sine of half the angle between
     its arms; more than ten half thicknesses out, a canvas squares it off */
  const corners = () => {
    if (now.join !== 'miter') return
    const line = path.filter(([x, y], i) => !i || x !== path[i - 1][0] || y !== path[i - 1][1])
    for (let i = 1; i + 1 < line.length; i++) {
      const [[ax, ay], [bx, by], [cx, cy]] = line.slice(i - 1, i + 2)
      const [u, v] = [Math.hypot(bx - ax, by - ay), Math.hypot(cx - bx, cy - by)]
      const [px, py] = [(bx - ax) / u - (cx - bx) / v, (by - ay) / u - (cy - by) / v]
      /* twice the cosine of half that angle, and so its sine */
      const both = Math.hypot(px, py)
      const sine = Math.sqrt(Math.max(0, 1 - (both / 2) ** 2))
      if (both > 0 && sine >= 0.1) {
        const out = now.wide / 2 / sine / both
        touch(bx + px * out, by + py * out, 0)
      }
    }
  }
  const to = (x: number, y: number) => {
    path.push([x, y])
    touch(x, y)
  }
  const own: Record<string, unknown> = {
    canvas,
    save: () => stack.push({ ...now }),
    restore: () => (now = stack.pop() ?? now),
    setTransform: (...m: Matrix) => (now.m = m),
    getTransform: () => {
      const [a, b, c, d, e, f] = now.m
      return { a, b, c, d, e, f }
    },
    translate: (x: number, y: number) => (now.m = under(now.m, [1, 0, 0, 1, x, y])),
    scale: (x: number, y: number) => (now.m = under(now.m, [x, 0, 0, y, 0, 0])),
    rotate: (r: number) =>
      (now.m = under(now.m, [Math.cos(r), Math.sin(r), -Math.sin(r), Math.cos(r), 0, 0])),
    createLinearGradient: () => ({ addColorStop: () => {} }),
    measureText: () => ({
      width: 100,
      ...(told && {
        actualBoundingBoxAscent: tall,
        actualBoundingBoxDescent: 24,
        actualBoundingBoxLeft: 0,
        actualBoundingBoxRight: 100,
      }),
    }),
    beginPath: () => (path = []),
    moveTo: to,
    lineTo: to,
    arc: (x: number, y: number, r: number) => touch(x, y, r),
    ellipse: (x: number, y: number, a: number, b: number, turn: number) =>
      touch(x, y, ...(turn ? [Math.max(a, b)] : [a + now.wide / 2, b + now.wide / 2])),
    /* a picture is as solid as what was laid on it, at the strength it is stamped with */
    drawImage: (from: unknown, x: number, y: number, w?: number, h?: number) => {
      const it = papers.get(from)!
      const { width, height } = it.canvas
      stamped.push({ canvas: { width, height }, marks: [...it.marks], reach: [...it.reach] })
      touch(x, y, 0)
      touch(x + (w ?? width), y + (h ?? height), 0)
      lay('drawImage', now.alpha * solid(it.marks), under(now.m, [1, 0, 0, 1, x, y]))
    },
  }
  for (const how of ['fill', 'fillRect', 'strokeText']) own[how] = () => lay(how)
  own.stroke = () => {
    corners()
    lay('stroke')
  }
  own.strokeRect = (x: number, y: number, w: number, h: number) => {
    touch(x, y)
    touch(x + w, y + h)
    lay('strokeRect')
  }
  own.fillText = (_: string, x: number, y: number) => {
    /* letters stand as far off their line and go as far along it as measureText says */
    touch(x, y - tall, 0)
    touch(x + 100, y + 24, 0)
    lay('fillText')
  }
  const ctx = new Proxy(own, {
    /* the pencil reads its own thickness back */
    get: (t, k) => (k === 'lineWidth' ? now.wide : (t[String(k)] ?? (() => {}))),
    set: (_, k, v) => {
      if (k === 'globalAlpha') now.alpha = v as number
      if (k === 'globalCompositeOperation') now.op = v as string
      if (k === 'strokeStyle') now.stroke = String(v)
      if (k === 'fillStyle') now.fill = String(v)
      if (k === 'lineWidth') now.wide = v as number
      if (k === 'lineJoin') now.join = v as string
      return true
    },
  }) as unknown as CanvasRenderingContext2D
  const made = { canvas, ctx, marks, reach, stamped }
  papers.set(canvas, made)
  return made
}

/** how tall the letters are, at the 100 px words are measured at, and whether the browser says so */
let tall = 78
let told = true

/* the painter as a browser has it, with canvases of its own to spare, or as it is without */
let paintStroke: typeof import('./strokes').paintStroke
let trailCost: typeof import('./strokes').trailCost
let spare: Paper[] = []
async function painter(document?: { createElement: () => unknown }) {
  vi.unstubAllGlobals()
  if (document) vi.stubGlobal('document', document)
  vi.resetModules()
  ;({ paintStroke, trailCost } = await import('./strokes'))
}
beforeEach(async () => {
  ;[tall, told] = [78, true]
  papers.clear()
  spare = []
  await painter({
    createElement: () => {
      const p = paper(300, 150)
      spare.push(p)
      return p.canvas
    },
  })
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.resetModules()
})

/* thinner than solid, so a fade that replaced the stroke's own opacity would not pass for one that
   multiplied it; and straight down, so the trail goes straight up */
const stroke = (t: Tool, over: Partial<Stroke> = {}): Stroke => ({
  t,
  c: '#aa3377',
  a: 0.8,
  w: 0.05,
  p: [0.5, 0.3, 0.5, 0.4, 0.5, 0.5, 0.5, 0.6, 0.5, 0.7],
  ...(t === 'text' ? { x: 'hi' } : {}),
  ...over,
})

const paint = (s: Stroke, on = paper()) => {
  paintStroke(on.ctx, s, 600, 400)
  return on.marks
}

/** the marks of a trail, one list for each copy in the order they went down, and then the stroke */
const parts = (s: Stroke) => {
  const alone = paint({ ...s, e: 0 })
  const all = paint(s)
  const copies = new Map<string, Mark[]>()
  for (const m of all.slice(0, all.length - alone.length)) {
    const at = m.m.slice(4).join()
    copies.set(at, [...(copies.get(at) ?? []), m])
  }
  return { alone, copies: [...copies.values()], last: all.slice(-alone.length) }
}

/* the bucket has no trail: it fills a region of the page, and a page is all the regions it has */
const TRAILS = TOOLS.map(([t]) => t).filter((t) => t !== 'fill')
const SHARES = [0.25, 0.5, 0.75]
/** how far the copies go from the stroke, straight up: 0.022 of the short side a step */
const STEP = 400 * 0.022

describe('an echo', () => {
  for (const [called, c] of [
    ['a colour', '#aa3377'],
    ['Rainbow', RAINBOW],
    ['Transparent', NONE],
  ])
    for (const k of [0, 6])
      it.each(TRAILS)(
        `of a %s in ${called}${k ? ', mirrored six times,' : ''} comes to a quarter, a half and three quarters`,
        (t) => {
          const { alone, copies, last } = parts(stroke(t, { c, k, e: 3 }))
          expect(alone.length).toBeGreaterThan(0)
          expect(copies).toHaveLength(3)
          copies.forEach((copy, n) =>
            expect(solid(copy), `copy ${n}`).toBeCloseTo(solid(alone) * SHARES[n], 10),
          )
          /* and the stroke itself goes down last, exactly as it does with no trail */
          expect(last).toEqual(alone)
        },
      )

  it.each([
    ['one mark drawn again', 'brush'],
    ['a picture stamped', 'comet'],
  ] as const)('goes back the way the line came, furthest first, as %s', (_, t) => {
    const { copies } = parts(stroke(t, { e: 3 }))
    const at = copies.map((copy) => copy[0].m.slice(4))
    expect(at.map(([x]) => x - at[0][0])).toEqual([0, 0, 0])
    /* to the pixel: a stamp goes a whole number of them */
    at.forEach(([, y], n) => expect(Math.abs(y - at[0][1] - STEP * n)).toBeLessThanOrEqual(1))
  })

  it('takes paint away when the stroke does, and is laid as paint so there is something to stamp', () => {
    for (const s of [stroke('eraser', { k: 6, e: 2 }), stroke('comet', { c: NONE, e: 2 })]) {
      const { copies, last } = parts(s)
      const page = paper()
      paint(s, page)
      expect(copies.flat().map((m) => [m.how, m.op])).toEqual([
        ['drawImage', 'destination-out'],
        ['drawImage', 'destination-out'],
      ])
      expect(new Set(last.map((m) => m.op))).toEqual(new Set(['destination-out']))
      const laid = page.stamped[0].marks
      expect(new Set(laid.map((m) => m.op))).toEqual(new Set(['source-over']))
      /* in a colour: 'none' is not one, and a canvas given it keeps whatever it had before */
      expect(new Set(laid.map((m) => m.style))).toEqual(new Set(['#000000']))
    }
    /* and paint goes on as paint */
    expect(parts(stroke('comet', { e: 1 })).copies.flat()[0].op).toBe('source-over')
  })

  it('is laid once, however many copies there are', () => {
    const once = paint(stroke('comet', { k: 6 })).length
    paint(stroke('comet', { k: 6, e: 5 }))
    expect(spare).toHaveLength(1)
    expect(spare[0].marks).toHaveLength(once)
  })

  it('needs no canvas for a stroke with no trail, nor for one single mark, nor a petal of one alone', () => {
    const page = paper()
    paint(stroke('comet'), page)
    for (const t of ['brush', 'marker', 'text'] as const) paint(stroke(t, { e: 5 }), page)
    /* a Rainbow one is still one mark where it is one run of colour from end to end */
    for (const t of ['marker', 'pencil', 'star', 'text'] as const)
      paint(stroke(t, { c: RAINBOW, e: 5 }), page)
    paint(stroke('line', { c: RAINBOW, e: 5, p: [0.2, 0.2, 0.7, 0.6] }), page)
    paint(stroke('brush', { w: 0.01, k: 6, e: 1, p: mark(0.85, 0.6) }), page)
    expect(page.stamped).toHaveLength(0)
    /* and in the middle, where its petals lie over each other, it does */
    paint(stroke('brush', { w: 0.01, k: 6, e: 1, p: mark(0.5, 0.52) }), page)
    expect(page.stamped).toHaveLength(1)
  })

  it('is as sharp as the stroke on a sharp screen, and lands on whole pixels of it', () => {
    const page = paper(1200, 800)
    page.ctx.setTransform(2, 0, 0, 2, 0, 0)
    paint(stroke('comet', { e: 3 }), page)
    const laid = page.stamped[0]
    for (const m of laid.marks) expect(m.m.slice(0, 4)).toEqual([2, 0, 0, 2])
    const stamps = page.marks.filter((m) => m.how === 'drawImage')
    expect(stamps).toHaveLength(3)
    stamps.forEach(({ m }, n) => {
      /* stamped pixel for pixel: not through the page's own doubling a second time */
      expect(m.slice(0, 4)).toEqual([1, 0, 0, 1])
      expect(m.slice(4).every(Number.isInteger)).toBe(true)
      /* and where the stroke's own ink was, twice the steps further up */
      const [, , , , x, y] = laid.marks[0].m
      expect(m[4] + x).toBe(0)
      expect(m[5] + y).toBe(-Math.round(2 * STEP * (3 - n)))
    })
  })

  it.each([
    ['right', 0, 1],
    ['left', 0, -1],
    ['bottom', 1, 1],
    ['top', 1, -1],
  ] as const)('brings on what was off the %s of the page in the stroke', (_, axis, way) => {
    /* wholly past that edge and drawn away from the page, so the trail comes back over it */
    const off = (...far: number[]) =>
      far.flatMap((d) => {
        const at = 0.5 + way * (0.5 + d)
        return axis ? [0.5, at] : [at, 0.5]
      })
    const size = [600, 400][axis]
    for (const e of [1, 5]) {
      const page = paper()
      paint(stroke('comet', { w: 0.01, p: off(0.02, 0.05, 0.2), e }), page)
      const stamp = page.marks[0]
      expect(stamp.how).toBe('drawImage')
      const { canvas, marks } = page.stamped[0]
      const long = [canvas.width, canvas.height][axis]
      /* the canvas goes as far off the page as the furthest copy comes back, and no further */
      const first = -marks[0].m[4 + axis]
      const back = Math.round(STEP * e)
      if (way > 0) expect(first + long).toBe(size + back)
      else expect(first).toBe(-back)
      /* and so it lands with its own edge on the page's */
      expect(stamp.m[4 + axis] + (way > 0 ? long : 0)).toBe(way > 0 ? size : 0)
    }
    /* and one no copy of which gets there is not laid at all */
    const page = paper()
    paint(stroke('comet', { w: 0.01, p: off(0.4, 0.45), e: 1 }), page)
    expect(page.stamped).toHaveLength(0)
  })

  /**
   * ⚠️ TOO LITTLE ROOM CUTS THE INK AND TOO MUCH IS SLOW, so it is asked both ways: nothing over the
   * edge, and at its furthest within a brush width of it. A tool that throws further one day
   * fails the first, and a number in the painter's table that is made too small does as well.
   */
  it.each(TRAILS)('of a %s has room for all the ink it throws, and little more', (t) => {
    let least = Infinity
    for (const w of [0.0015, 0.02])
      for (let n = 0; n < 240; n++) {
        /* one point to another at every angle, for the tools that take two and for what sticks out
           past the end of a line; and for the ones that follow a line, there and back across a big
           page as well, so every hair, run and spark has a side to stick out of */
        const a = (n / 24) * Math.PI * 2
        const two = ['line', 'rect', 'ellipse', 'star', 'arrow', 'triangle', 'text'].includes(t)
        /* from somewhere new each time: how a hair or a run comes out is worked out from where it is.
           And with its middle on the page's, so that both petals are on the one canvas: a single mark
           has none when it is alone */
        const at = 0.45 + n / 2400
        const [dx, dy] = [0.15 * Math.cos(a), 0.15 * Math.sin(a)]
        const p =
          two || n % 8
            ? [0.5 - dx, at - dy, 0.5 + dx, at + dy]
            : Array.from({ length: 30 + n * 2 }, (_, i) => [
                0.5 + 0.1 * Math.sin(a + i / 5),
                0.5 + 0.1 * Math.cos(n + i / 7),
              ]).flat()
        const page = paper(6000, 6000)
        page.ctx.setTransform(1, 0, 0, 1, 1500, 1500)
        paintStroke(page.ctx, stroke(t, { w, p, k: 2, e: 1 }), 3000, 3000)
        const { canvas, reach } = page.stamped[0]
        const { width, height } = canvas
        /* the whole mark, and not cut to the page: there is a page to spare all round it here */
        expect(Math.max(width, height)).toBeLessThan(6000)
        expect(reach.length).toBeGreaterThan(0)
        const spare = Math.min(...reach.map(([x, y]) => Math.min(x, y, width - x, height - y)))
        expect(spare).toBeGreaterThan(0)
        least = Math.min(least, spare / (w * 3000))
      }
    /* a retired tool nobody measured, and letters, which go by their own size: see below */
    if (t !== 'ember' && t !== 'text') expect(least).toBeLessThan(1)
  })

  /** the room round one petal of a stroke, on each side of its ink: left, top, right and bottom */
  const spareRound = (s: Stroke) => {
    const page = paper(6000, 6000)
    page.ctx.setTransform(1, 0, 0, 1, 1500, 1500)
    paintStroke(page.ctx, s, 3000, 3000)
    const { canvas, reach } = page.stamped[0]
    const [xs, ys] = [reach.map(([x]) => x), reach.map(([, y]) => y)]
    return [
      Math.min(...xs),
      Math.min(...ys),
      canvas.width - Math.max(...xs),
      canvas.height - Math.max(...ys),
    ].map((v) => v / (s.w * 3000))
  }

  /**
   * ⚠️ A FLAT PEN COMES TO A POINT AT A CORNER, and how long a one is worked out from the corner. Room for
   * the longest there can be, round every Marker line, made a page of short ones six times slower.
   */
  it('has room for the sharpest corner a Marker line has, and no more', () => {
    for (let n = 1; n < 180; n++) {
      const turn = (n / 180) * Math.PI
      /* pointing every way, with its middle on the page's: see above */
      const from = n * 0.7
      const [ax, ay] = [0.04 * Math.cos(from), 0.04 * Math.sin(from)]
      const [bx, by] = [0.04 * Math.cos(from + turn), 0.04 * Math.sin(from + turn)]
      const bend = [0.5 - ax, 0.5 - ay, 0.5, 0.5, 0.5 + bx, 0.5 + by]
      /* the same corner with its point put down twice, which is no corner of its own */
      const twice = [...bend.slice(0, 4), ...bend.slice(2)]
      const alike = [bend, twice].map((p) =>
        spareRound(stroke('marker', { w: 0.01, p, k: 2, e: 1 })),
      )
      expect(alike[1]).toEqual(alike[0])
      expect(Math.min(...alike[0]), `turning ${n} degrees`).toBeGreaterThan(0)
      /* a gentle one needs no more than a straight line does */
      if (n < 90) expect(Math.min(...alike[0])).toBeLessThan(1.3)
    }
  })

  /**
   * ⚠️ WORDS ARE AS BIG AS THE LINE THEY WERE DRAGGED ALONG, WHATEVER THE PEN. Their room went by the pen:
   * a thin one cut the top off a stack of accents, and a thick one laid most of a page for "hello".
   */
  it('has room for the tallest letter there is in some words, whatever the pen, and no more', () => {
    for (tall of [78, 130, 400])
      for (const w of [0.0015, 0.03])
        for (const turn of [0, 1, 2.5, 4]) {
          const [dx, dy] = [0.02 * Math.cos(turn), 0.02 * Math.sin(turn)]
          const p = [0.5 - dx, 0.5 - dy, 0.5 + dx, 0.5 + dy]
          const [least] = spareRound(stroke('text', { w, p, k: 2, e: 1 })).sort((a, b) => a - b)
          const px = least * w * 3000
          expect(px, `${tall} tall, pen ${w}, turned ${turn}`).toBeGreaterThan(0)
          /* half the pen, a few pixels, and half again of how far these letters stand out: a slanted
             word has room on all four sides for what sticks out of one. They are drawn 1.2 times up */
          expect(px).toBeLessThan((w * 3000) / 2 + 12 + (tall - 78) * 1.2 * 0.5)
        }
    /* a browser that will not say how tall they are gets room for an ordinary accent */
    ;[tall, told] = [130, false]
    const p = [0.48, 0.5, 0.52, 0.5]
    expect(Math.min(...spareRound(stroke('text', { w: 0.0015, p, k: 2, e: 1 })))).toBeGreaterThan(0)
  })

  it('has room for a run of ink under a Drip, and not over it nor beside it', () => {
    let runs = 0
    for (let n = 0; n < 60; n++) {
      const p = Array.from({ length: 20 }, (_, i) => [0.4 + i / 100, 0.4 + n / 700]).flat()
      const [left, top, right, bottom] = spareRound(stroke('drip', { w: 0.02, p, e: 1 }))
      for (const side of [left, top, right, bottom]) {
        expect(side).toBeGreaterThan(0)
        expect(side).toBeLessThan(1)
      }
      if (dripsFrom(p, 0.02).length) runs++
    }
    expect(runs).toBeGreaterThan(10)
  })

  /** one petal's worth of points, a little way along from a place on the page */
  const mark = (x: number, y: number) => [x, y, x + 0.02, y + 0.01, x + 0.03, y + 0.03]
  const near = (a: number[], b: number[]) => a.every((v, i) => Math.abs(v - b[i]) < 1e-6)

  it.each(SYMMETRIES.filter((k) => k))('puts every petal of %d in every copy of it, once', (k) => {
    /* out at the edge, where they are apart, and in the middle, where they are on top of each other */
    for (const at of [mark(0.85, 0.6), mark(0.5, 0.52)])
      for (const m of [
        [1, 0, 0, 1, 1000, 1000],
        [1.2, 0.9, -0.9, 1.2, 1500, 1000],
      ] as Matrix[]) {
        const s = stroke('crayon', { w: 0.01, k, e: 3, p: at })
        const wall = () => {
          const page = paper(4000, 4000)
          page.ctx.setTransform(...m)
          return page
        }
        const alone = paint({ ...s, e: 0 }, wall())
        const page = wall()
        paint(s, page)
        /* each with all its ink on the canvas it was laid on */
        for (const { canvas, reach } of page.stamped)
          for (const [x, y] of reach) {
            expect(Math.min(x, y)).toBeGreaterThan(0)
            expect(x).toBeLessThan(canvas.width)
            expect(y).toBeLessThan(canvas.height)
          }
        const stamps = page.marks.filter((q) => q.how === 'drawImage')
        for (let i = 1; i <= 3; i++) {
          const [dx, dy] = [-0.03 * 600, -0.03 * 400].map(
            (d) => (d / Math.hypot(18, 12)) * STEP * i,
          )
          const [over, down] = [m[0] * dx + m[2] * dy, m[1] * dx + m[3] * dy].map(Math.round)
          /* where each mark in this copy ended up: its place on its canvas, and where that went */
          const landed = stamps.flatMap(({ m: put, alpha }, n) =>
            Math.abs(alpha - (1 - i / 4) * solid(page.stamped[n].marks)) < 1e-9
              ? page.stamped[n].marks.map((q) => under(put, q.m))
              : [],
          )
          expect(landed).toHaveLength(alone.length)
          for (const q of alone) {
            const [a, b, c, d, e, f] = q.m
            const want = [a, b, c, d, e + over, f + down]
            expect(landed.filter((got) => near(got, want))).toHaveLength(
              alone.filter((o) => near(o.m, q.m)).length,
            )
          }
        }
      }
  })

  it('has a canvas for each lot of petals, whose trails never meet', () => {
    let apart = 0
    let together = 0
    for (const k of SYMMETRIES.filter((n) => n))
      for (let n = 0; n < 40; n++) {
        const page = paper()
        const at = mark(0.5 + 0.4 * Math.sin(n), 0.5 + 0.4 * Math.cos(n * 1.7))
        paint(stroke('crayon', { w: 0.01, k, e: 5, p: at }), page)
        /* five stamps of one, and then five of the next */
        const lots = page.stamped.length / 5
        if (lots > 1) apart++
        if (lots < k) together++
        const boxes = page.marks.slice(0, page.stamped.length).map(({ m }, i) => {
          const { width, height } = page.stamped[i].canvas
          return { lot: Math.floor(i / 5), x: m[4], y: m[5], x1: m[4] + width, y1: m[5] + height }
        })
        for (const a of boxes)
          for (const b of boxes)
            if (a.lot < b.lot) {
              const clear = a.x >= b.x1 || b.x >= a.x1 || a.y >= b.y1 || b.y >= a.y1
              expect(clear, `mirrored ${k} times, mark ${n}`).toBe(true)
            }
      }
    expect(apart).toBeGreaterThan(20)
    expect(together).toBeGreaterThan(20)
  })

  it('is laid on no more canvas than its petals need', () => {
    const page = paper()
    paint(stroke('crayon', { w: 0.01, k: 6, e: 1, p: mark(0.85, 0.6) }), page)
    const laid = page.stamped.reduce((sum, { canvas: c }) => sum + c.width * c.height, 0)
    expect(page.stamped).toHaveLength(6)
    /* one round all six would be most of the page */
    expect(laid).toBeLessThan(600 * 400 * 0.08)
  })

  /* what a shot file may ask for is counted from this, and nothing else says it is right */
  it('costs what a shot file is told it does', () => {
    /* where its petals are apart, and where they are on top of each other */
    for (const t of TOOLS.map(([id]) => id))
      for (const c of ['#aa3377', RAINBOW, NONE])
        for (const k of [0, 6])
          for (const e of [0, 1, 5])
            for (const p of [mark(0.8, 0.3), mark(0.5, 0.52)]) {
              const s = stroke(t, { c, k, e, w: 0.01, p })
              const told = trailCost(s, 600, 400)
              if (t === 'fill' || !e) {
                expect(told).toEqual({ laid: 0, area: 0 })
                continue
              }
              const page = paper()
              paint(s, page)
              const petal = paint({ ...s, k: 0, e: 0 }).length
              const petals = Math.max(1, k)
              /* the last ones down are the stroke's own, and Neon's light is a picture as well */
              const trail = page.marks.slice(0, page.marks.length - petal * petals)
              const lights = t === 'neon' ? petals : 0
              const stamps = page.stamped.slice(0, page.stamped.length - lights)
              const sum = (each: (l: Laid) => number) =>
                stamps.reduce((all, l) => all + each(l), 0) / e
              const laid = trail.length - stamps.length + sum((l) => l.marks.length)
              const what = `${t} ${c} ${k} ${e} ${p[0]}`
              expect(told.laid, what).toBe(laid / petal)
              const area = sum((l) => l.canvas.width * l.canvas.height) / (600 * 400)
              expect(told.area, what).toBeCloseTo(area, 10)
            }
  })

  it('leaves the stroke it was given alone', () => {
    for (const t of ['brush', 'neon'] as const) {
      const s = stroke(t, { e: 5 })
      const was = structuredClone(s)
      paint(s)
      expect(s).toEqual(was)
    }
  })
})

/**
 * ⚠️ THE WEAKER PROMISE, SAID AS ONE. With nowhere to lay the copy, each mark in it is drawn at its
 * share, and a tool that lays its marks over each other comes out stronger than that.
 */
describe('an echo where there is no canvas to spare', () => {
  it.each([
    ['no page at all', undefined],
    ['a page that will not give one', { createElement: () => ({ getContext: () => null }) }],
  ])('draws every mark of the copy at its share: %s', async (_, document) => {
    await painter(document)
    for (const t of TRAILS) {
      /* Neon's own are not counted out one for one: neon.paint.test.ts has them */
      if (t === 'neon') continue
      const { alone, copies, last } = parts(stroke(t, { e: 3 }))
      expect(copies, t).toHaveLength(3)
      copies.forEach((copy, n) => {
        expect(copy.map((m) => m.how)).toEqual(alone.map((m) => m.how))
        copy.forEach((m, i) => expect(m.alpha).toBeCloseTo(alone[i].alpha * SHARES[n], 10))
      })
      expect(last).toEqual(alone)
    }
  })

  it('and fades Neon with the rest when there is one for its light and none for the trail', async () => {
    let asked = 0
    await painter({ createElement: () => (asked++ ? { getContext: () => null } : paper().canvas) })
    const { alone, copies } = parts(stroke('neon', { e: 3 }))
    expect(alone[0].how).toBe('drawImage')
    expect(copies).toHaveLength(3)
    expect(solid(copies[0])).toBeLessThan(solid(alone) / 2)
  })
})
