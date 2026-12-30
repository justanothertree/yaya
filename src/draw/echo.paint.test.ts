import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { TOOLS, type Stroke, type Tool } from './strokes'

/**
 * An echo's trail through the painter everything on the site draws with.
 *
 * ⚠️ EVERY TOOL, FROM THE TABLE THAT OWNS THEM, so one added later is asked as well. The fade was
 * lost because a tool sets its own strength as it draws, and each of them does that its own way.
 */

type Mark = { how: string; alpha: number; op: string; at: string }

/** a canvas that writes down everything that puts paint on it: how strongly, and how far over */
function paper() {
  const marks: Mark[] = []
  let now = { alpha: 1, op: 'source-over', x: 0, y: 0 }
  const stack: (typeof now)[] = []
  const on = (how: string) => () =>
    void marks.push({
      how,
      alpha: now.alpha,
      op: now.op,
      at: `${now.x.toFixed(3)},${now.y.toFixed(3)}`,
    })
  const own: Record<string, unknown> = {
    save: () => stack.push({ ...now }),
    restore: () => (now = stack.pop() ?? now),
    translate: (x: number, y: number) => {
      now.x += x
      now.y += y
    },
    createLinearGradient: () => ({ addColorStop: () => {} }),
    measureText: () => ({ width: 100 }),
  }
  for (const how of [
    'stroke',
    'strokeRect',
    'fill',
    'fillRect',
    'fillText',
    'strokeText',
    'drawImage',
  ])
    own[how] = on(how)
  const ctx = new Proxy(own, {
    get: (t, k) => t[String(k)] ?? (() => {}),
    set: (_, k, v) => {
      if (k === 'globalAlpha') now.alpha = v as number
      if (k === 'globalCompositeOperation') now.op = v as string
      return true
    },
  })
  return { ctx: ctx as unknown as CanvasRenderingContext2D, marks }
}

/* ⚠️ THE PAINTER AS A BROWSER HAS IT, with a small canvas to lay Neon's light on: its trail is that
   one picture stamped again, which is a different line of code from every other tool's */
let paintStroke: typeof import('./strokes').paintStroke
beforeAll(async () => {
  vi.stubGlobal('document', {
    createElement: () => ({ width: 0, height: 0, getContext: () => paper().ctx }),
  })
  vi.resetModules()
  paintStroke = (await import('./strokes')).paintStroke
})
afterAll(() => {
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
  p: [0.5, 0.3, 0.5, 0.5, 0.5, 0.7],
  ...(t === 'text' ? { x: 'hi' } : {}),
  ...over,
})

const paint = (s: Stroke) => {
  const { ctx, marks } = paper()
  paintStroke(ctx, s, 600, 400)
  return marks
}

/** the marks in the order they went down, one list for each place they were put */
const byPlace = (marks: Mark[]) => {
  const places = new Map<string, Mark[]>()
  for (const m of marks) places.set(m.at, [...(places.get(m.at) ?? []), m])
  return places
}

/* the bucket has no trail: it fills a region of the page, and a page is all the regions it has */
const TRAILS = TOOLS.map(([t]) => t).filter((t) => t !== 'fill')

describe('an echo', () => {
  it.each(TRAILS)('of a %s fades away behind it, furthest faintest', (t) => {
    const plain = paint(stroke(t))
    expect(plain.length).toBeGreaterThan(0)
    const places = byPlace(paint(stroke(t, { e: 3 })))
    /* three copies, a quarter, a half and three quarters of the way to the stroke itself, and laid
       in that order so the freshest is on top */
    expect(places.size).toBe(4)
    const strengths = [0.25, 0.5, 0.75, 1]
    ;[...places.values()].forEach((copy, n) => {
      expect(copy.map((m) => m.how)).toEqual(plain.map((m) => m.how))
      copy.forEach((m, i) => expect(m.alpha).toBeCloseTo(plain[i].alpha * strengths[n], 10))
    })
    /* the last of them is the stroke, where it was drawn */
    expect([...places.keys()].at(-1)).toBe(plain[0].at)
  })

  it('of a rubbing-out takes less away the further back it is', () => {
    const marks = paint(stroke('eraser', { a: 1, e: 1 }))
    expect(marks.map((m) => [m.op, m.alpha])).toEqual([
      ['destination-out', 0.5],
      ['destination-out', 1],
    ])
  })

  it('fades every petal of a mandala with it', () => {
    const marks = paint(stroke('brush', { e: 1, k: 6 }))
    expect(marks.map((m) => Number(m.alpha.toFixed(3)))).toEqual([
      ...Array<number>(6).fill(0.4),
      ...Array<number>(6).fill(0.8),
    ])
  })

  it('leaves the stroke it was given alone', () => {
    const s = stroke('neon', { e: 5 })
    const was = structuredClone(s)
    paint(s)
    expect(s).toEqual(was)
  })
})
