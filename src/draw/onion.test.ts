// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ghostsOf, ghostTints, paintGhosts, paperOf } from './onion'
import type { Drawing, Stroke } from './strokes'

/**
 * The frames either side of the one you are on, showing through it.
 */
describe('which frames show through', () => {
  /**
   * ⚠️ ON THE FIRST FRAME THERE IS NOTHING BEFORE IT. Held to the ends of the reel instead of
   * skipped, "two before" is the first frame twice, and a page you have just cleared looks as if
   * it still has your drawing on it.
   */
  it('on the first of three: only the second and third, and the second strongest', () => {
    const got = ghostsOf(0, 3, 2, 2)
    expect(got.map((g) => [g.frame, g.side])).toEqual([
      [2, 'after'],
      [1, 'after'],
    ])
    expect(got[1].alpha).toBeGreaterThan(got[0].alpha)
  })

  it('in the middle of a reel: as many each way as were asked for, the nearest painted last', () => {
    const got = ghostsOf(4, 9, 3, 1)
    expect(got.filter((g) => g.side === 'before').map((g) => g.frame)).toEqual([1, 2, 3])
    expect(got.filter((g) => g.side === 'after').map((g) => g.frame)).toEqual([5])
    for (const side of ['before', 'after'] as const) {
      const near = got.filter((g) => g.side === side).map((g) => g.alpha)
      expect([...near].sort((a, b) => a - b)).toEqual(near)
    }
    /* the two nearest are as strong as each other: neither way is the more important one */
    expect(got.find((g) => g.frame === 3)!.alpha).toBe(got.find((g) => g.frame === 5)!.alpha)
  })

  it('never the frame you are on, from anywhere in any reel', () => {
    for (let frames = 1; frames <= 7; frames++)
      for (let now = 0; now < frames; now++) {
        const got = ghostsOf(now, frames, 4, 4).map((g) => g.frame)
        expect(got, `${now} of ${frames}`).not.toContain(now)
        expect(new Set(got).size, `${now} of ${frames}`).toBe(got.length)
        for (const f of got) expect(f >= 0 && f < frames, `${f} of ${frames}`).toBe(true)
      }
  })

  it('and a new blank frame past the last drawn one still shows the ones before it', () => {
    /* three drawn, and you have pressed + Blank frame: you are on a fourth nothing knows about */
    expect(ghostsOf(3, 3, 2, 1).map((g) => [g.frame, g.side])).toEqual([
      [1, 'before'],
      [2, 'before'],
    ])
    expect(ghostsOf(2, 9, 0, 0)).toEqual([])
  })
})

/** The formula from WCAG 2.2, written out here rather than asked of the thing under test. */
const luminance = (rgb: number[]) => {
  const [r, g, b] = rgb.map((v) => {
    const s = v / 255
    return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4)
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
const rgbOf = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))
const hexOf = (rgb: number[]) => '#' + rgb.map((v) => v.toString(16).padStart(2, '0')).join('')
/** how the nearest ghost actually looks: its colour at the strength it is drawn, on that paper */
const seen = (tint: string, paper: string) => {
  const near = ghostsOf(1, 3, 1, 0)[0].alpha
  const under = rgbOf(paper)
  return rgbOf(tint).map((v, i) => v * near + under[i] * (1 - near))
}
const against = (tint: string, paper: string) => {
  const [a, b] = [luminance(seen(tint, paper)), luminance(rgbOf(paper))]
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)
}

describe('the two colours', () => {
  it('can be seen on light paper and on dark', () => {
    for (const paper of ['#ffffff', '#fff8dc', '#d9d9d9', '#404040', '#111111', '#000000']) {
      const t = ghostTints(paper)
      expect(against(t.before, paper), `before on ${paper}`).toBeGreaterThanOrEqual(3)
      expect(against(t.after, paper), `after on ${paper}`).toBeGreaterThanOrEqual(3)
    }
  })

  /* ⚠️ a middling paper is the weak case, and this says how weak: never invisible, never the same
     as each other */
  it('are never lost on any paper, and never the same as each other', () => {
    for (let r = 0; r <= 255; r += 51)
      for (let g = 0; g <= 255; g += 51)
        for (let b = 0; b <= 255; b += 51) {
          const paper = hexOf([r, g, b])
          const t = ghostTints(paper)
          expect(against(t.before, paper), `before on ${paper}`).toBeGreaterThanOrEqual(1.6)
          expect(against(t.after, paper), `after on ${paper}`).toBeGreaterThanOrEqual(1.6)
          const [x, y] = [seen(t.before, paper), seen(t.after, paper)]
          expect(Math.max(...x.map((v, i) => Math.abs(v - y[i]))), paper).toBeGreaterThanOrEqual(
            100,
          )
        }
  })

  it('and a paper that is not a colour counts as white', () => {
    for (const odd of ['', 'none', 'red', '#fff', 'var(--panel)'])
      expect(ghostTints(odd), odd).toEqual(ghostTints('#ffffff'))
  })
})

/**
 * ⚠️ THE BOARD'S COLOUR IS A MIX, and a mix does not come back as `rgb(…)`. Read only the ordinary
 * way, every dark theme is "not a colour", which is white, and the ghosts are dark on dark.
 */
describe('the paper, when the page has none and the board shows through', () => {
  it('is read however the browser says it', () => {
    expect(paperOf('rgb(17, 24, 39)')).toBe('#111827')
    expect(paperOf('rgba(17, 24, 39, 0.5)')).toBe('#111827')
    expect(paperOf('color(srgb 1 0.5 0)')).toBe('#ff8000')
    expect(paperOf('color(srgb 0 0.2 0.4 / 0.9)')).toBe('#003366')
    expect(paperOf('#abcdef')).toBe('#abcdef')
    for (const odd of ['', 'transparent', 'none', 'rgb(a, b, c)', 'rgb(1, 2)', 'oklch(0.5 0.1 20)'])
      expect(paperOf(odd), odd).toBe('#ffffff')
  })
})

/**
 * What ends up on the ghosts' canvas.
 *
 * ⚠️ A SHEET THAT REMEMBERS ITS MARKS, not pixels and not a list of calls: happy-dom has no canvas.
 * Each mark knows the colour it was drawn in and the colour it is now, so "the red arm shows as
 * flat orange" is a thing that can be asked.
 */
type Mark = { was: string; now: string; at: number }
class Sheet {
  width = 0
  height = 0
  marks: Mark[] = []
  ctx = this.make()
  private make() {
    const marks = () => this.marks
    const set = (m: Mark[]) => void (this.marks = m)
    const state = {
      strokeStyle: '',
      fillStyle: '',
      globalAlpha: 1,
      globalCompositeOperation: 'source-over',
    }
    const stack: Array<typeof state> = []
    const did: Record<string, unknown> = {
      clearRect: () => set([]),
      save: () => stack.push({ ...state }),
      restore: () => Object.assign(state, stack.pop()),
      stroke: () => set([...marks(), { was: state.strokeStyle, now: state.strokeStyle, at: 1 }]),
      fillRect: () => {
        if (state.globalCompositeOperation === 'source-in')
          set(marks().map((m) => ({ ...m, now: state.fillStyle })))
      },
      drawImage: (from: Sheet) =>
        set([...marks(), ...from.marks.map((m) => ({ ...m, at: m.at * state.globalAlpha }))]),
      getTransform: () => ({}),
      canvas: this,
    }
    return new Proxy(state as Record<string, unknown>, {
      get: (t, k: string) => (k in did ? did[k] : k in t ? t[k] : () => undefined),
      set: (t, k: string, v) => ((t[k] = v), true),
    }) as unknown as CanvasRenderingContext2D
  }
  getContext() {
    return this.ctx
  }
}

beforeEach(() => {
  const real = document.createElement.bind(document)
  vi.spyOn(document, 'createElement').mockImplementation(((tag: string) =>
    tag === 'canvas' ? new Sheet() : real(tag)) as typeof document.createElement)
})
afterEach(() => vi.restoreAllMocks())

const line = (c: string, over: Partial<Stroke> = {}): Stroke => ({
  t: 'line',
  c,
  a: 1,
  w: 0.02,
  p: [0.2, 0.2, 0.8, 0.8],
  ...over,
})
const walk: Drawing = {
  v: 1,
  name: 'walk',
  ratio: 1,
  bg: '#ffffff',
  strokes: [
    line('#00aa00'),
    line('#aa0000', { f: 0 }),
    line('#bb0000', { f: 1 }),
    line('#cc0000', { f: 2 }),
    line('#dd0000', { f: 3, l: 1 }),
  ],
}

describe('the ghosts, painted', () => {
  const show = (how: Partial<Parameters<typeof paintGhosts>[4]>) => {
    const page = new Sheet()
    page.width = 200
    page.height = 200
    page.marks = [{ was: 'left over', now: 'left over', at: 1 }]
    paintGhosts(page.ctx, walk, 100, 100, {
      now: 2,
      before: 2,
      after: 1,
      hidden: [],
      paper: '#ffffff',
      ...how,
    })
    return page.marks
  }
  const { before, after } = ghostTints('#ffffff')

  it('are flat colour, one for before and one for after, with the nearest on top', () => {
    const got = show({})
    expect(got.map((m) => m.was)).toEqual(['#aa0000', '#bb0000', '#dd0000'])
    expect(got.map((m) => m.now)).toEqual([before, before, after])
    expect(got[1].at).toBeGreaterThan(got[0].at)
  })

  it('never include what is on every frame, or a layer that is hidden', () => {
    expect(show({}).map((m) => m.was)).not.toContain('#00aa00')
    expect(show({ hidden: [1] }).map((m) => m.was)).toEqual(['#aa0000', '#bb0000'])
  })

  it('and what was there before is gone, even when there is nothing to show', () => {
    expect(show({ before: 0, after: 0 })).toEqual([])
    expect(show({}).map((m) => m.was)).not.toContain('left over')
  })
})
