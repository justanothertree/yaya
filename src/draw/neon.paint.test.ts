import { afterEach, describe, expect, it, vi } from 'vitest'
import { NONE, paintStroke, type Stroke } from './strokes'

/**
 * A Neon stroke through the painter everything on the site draws with — the board, the gallery's
 * thumbnails, a profile, a minion, the park, a PNG and a GIF. neon.test.ts asks whether the light
 * fades; this asks that the painter lays that light, in the right colour and in the right order.
 */

type Laid = { style: string; width: number; alpha: number; op: string; at: string }

/** a canvas that writes down each stroke() with everything that decided how it looked */
function paper() {
  const laid: Laid[] = []
  let now = { style: '', width: 0, alpha: 1, op: 'source-over', at: '0,0' }
  const stack: (typeof now)[] = []
  const nothing = () => {}
  const ctx = {
    save: () => stack.push({ ...now }),
    restore: () => (now = stack.pop() ?? now),
    translate: (x: number, y: number) => {
      const [ox, oy] = now.at.split(',').map(Number)
      now.at = `${(ox + x).toFixed(1)},${(oy + y).toFixed(1)}`
    },
    rotate: nothing,
    scale: nothing,
    beginPath: nothing,
    moveTo: nothing,
    lineTo: nothing,
    stroke: () => laid.push({ ...now }),
    set strokeStyle(v: string) {
      now.style = v
    },
    set fillStyle(_v: string) {},
    set lineCap(_v: string) {},
    set lineJoin(_v: string) {},
    set lineWidth(v: number) {
      now.width = v
    },
    set globalAlpha(v: number) {
      now.alpha = v
    },
    set globalCompositeOperation(v: string) {
      now.op = v
    },
  }
  /** every picture stamped down, with where it was put and how strongly */
  const stamped: { from: unknown; alpha: number; op: string; box: number[]; after: number }[] = []
  Object.assign(ctx, {
    canvas: { width: 600, height: 400 },
    setTransform: nothing,
    getTransform: () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }),
    drawImage: (from: unknown, ...box: number[]) =>
      stamped.push({ from, alpha: now.alpha, op: now.op, box, after: laid.length }),
  })
  return { ctx: ctx as unknown as CanvasRenderingContext2D, laid, stamped }
}

/* a 20px brush on this page, thinner than solid, in a colour that is nobody's default */
const neon = (over: Partial<Stroke> = {}): Stroke => ({
  t: 'neon',
  c: '#aa3377',
  a: 0.8,
  w: 0.05,
  p: [0.2, 0.3, 0.5, 0.6, 0.8, 0.4],
  ...over,
})

describe('a neon stroke on the page', () => {
  it('is light in the ink you chose, with one thin white line down the middle, last', () => {
    const { ctx, laid } = paper()
    paintStroke(ctx, neon(), 600, 400)
    const core = laid.at(-1)!
    const light = laid.slice(0, -1)
    expect(light.length).toBeGreaterThan(3)
    expect(new Set(light.map((l) => l.style))).toEqual(new Set(['#aa3377']))
    expect(core.style).toBe('#ffffff')
    expect(core.alpha).toBe(0.8)
    /* thinner than any of the light, or the light would be hidden or the line lost in it */
    expect(core.width).toBeLessThan(Math.min(...light.map((l) => l.width)))
    /* and no part of the light is a band you could see the edge of: the old one was 0.176 here */
    expect(light[0].alpha).toBeLessThan(0.03)
  })

  it('rubs out softly when it is loaded with Transparent, and paints nothing', () => {
    const { ctx, laid } = paper()
    paintStroke(ctx, neon({ c: NONE }), 600, 400)
    expect(laid.length).toBeGreaterThan(4)
    expect(new Set(laid.map((l) => l.op))).toEqual(new Set(['destination-out']))
  })

  it('draws the whole of it again for each trailing copy', () => {
    const plain = paper()
    paintStroke(plain.ctx, neon(), 600, 400)
    const { ctx, laid } = paper()
    paintStroke(ctx, neon({ e: 2 }), 600, 400)
    /* how solid the rings of light come to together, at the middle where they all lie */
    const light = (set: Laid[]) =>
      1 - set.reduce((clear, l) => (l.style === '#ffffff' ? clear : clear * (1 - l.alpha)), 1)
    /* three places: two copies behind, and the stroke itself */
    const places = [...new Set(laid.map((l) => l.at))]
    expect(places).toHaveLength(3)
    places.forEach((at, i) => {
      const set = laid.filter((l) => l.at === at)
      /* ⚠️ not the same number of rings: a fainter copy's faintest are carried, not laid (neonGlow) */
      expect(light(set)).toBeCloseTo((light(plain.laid) * (i + 1)) / 3, 10)
      expect(set.filter((l) => l.style === '#ffffff')).toHaveLength(1)
    })
  })
})

describe('where there is a canvas to lay the light on first', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.resetModules()
  })

  /** the painter as a browser has it, the small canvas it lays the light on, and the one an echo's
   *  trail is laid on, which it only asks for when there is one */
  async function painter() {
    const small = paper()
    const trail = paper()
    const canvases = [small, trail].map((p) => ({ width: 0, height: 0, getContext: () => p.ctx }))
    let asked = 0
    vi.stubGlobal('document', { createElement: () => canvases[asked++] })
    vi.resetModules()
    const { paintStroke: paint } = await import('./strokes')
    return { paint, small, trail, canvas: canvases[0] }
  }

  it('lays it there once, and stamps it under the white line', async () => {
    const { paint, small, canvas } = await painter()
    const { ctx, laid, stamped } = paper()
    paint(ctx, neon(), 600, 400)
    expect(small.laid.length).toBeGreaterThan(3)
    expect(new Set(small.laid.map((l) => l.style))).toEqual(new Set(['#aa3377']))
    /* nothing but the white line is drawn on the page itself, and it goes down second */
    expect(laid.map((l) => l.style)).toEqual(['#ffffff'])
    expect(stamped).toHaveLength(1)
    expect(stamped[0]).toMatchObject({ from: canvas, after: 0, op: 'source-over' })
    /* the light carries the stroke's opacity already: fading the stamp too would take it twice */
    expect(stamped[0].alpha).toBe(1)
    /* round the mark: it runs 120 to 480 across and 120 to 240 down, with thirty pixels of light
       round that and a clear pixel or two of the small picture's own past it */
    const [x, y, w, h] = stamped[0].box
    for (const [got, light] of [
      [90 - x, 'left'],
      [90 - y, 'top'],
      [x + w - 510, 'right'],
      [y + h - 270, 'bottom'],
    ] as const) {
      expect(got, light).toBeGreaterThan(1)
      expect(got, light).toBeLessThan(4)
    }
  })

  it('does not lay it again for a mirror or a trailing copy, which are drawn every frame', async () => {
    const plain = await painter()
    plain.paint(paper().ctx, neon({ w: 0.18 }), 600, 400)
    const { paint, small, trail } = await painter()
    const { ctx, laid, stamped } = paper()
    paint(ctx, neon({ w: 0.18, k: 12, e: 5 }), 600, 400)
    expect(small.laid).toHaveLength(plain.small.laid.length)
    /* twelve petals once for the whole trail, which is stamped five times, and twelve for the stroke */
    expect([trail.stamped, trail.laid].map((l) => l.length)).toEqual([12, 12])
    expect(stamped).toHaveLength(5 + 12)
    expect(laid).toHaveLength(12)
  })

  it('takes paint away through the same picture when it is loaded with Transparent', async () => {
    const { paint, small } = await painter()
    const { ctx, stamped } = paper()
    paint(ctx, neon({ c: NONE }), 600, 400)
    expect(stamped.map((s) => s.op)).toEqual(['destination-out'])
    /* laid as paint, or there would be nothing in the picture to take away with */
    expect(new Set(small.laid.map((l) => l.op))).toEqual(new Set(['source-over']))
    /* and in a colour: 'none' is not one, and a canvas given it keeps whatever it had before */
    expect(new Set(small.laid.map((l) => l.style))).toEqual(new Set(['#000000']))
  })

  it('draws straight onto the page when the browser has no canvas to spare', async () => {
    vi.stubGlobal('document', { createElement: () => ({ getContext: () => null }) })
    vi.resetModules()
    const { paintStroke: paint } = await import('./strokes')
    const { ctx, laid, stamped } = paper()
    paint(ctx, neon(), 600, 400)
    expect(stamped).toHaveLength(0)
    expect(laid.length).toBeGreaterThan(4)
  })
})
