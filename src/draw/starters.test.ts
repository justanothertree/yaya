import { describe, expect, it } from 'vitest'
import {
  keepFirst,
  nothingMade,
  STARTERS,
  STRIP_KEY,
  rememberStrip,
  starterNote,
  starterOn,
  starterSteps,
  stripOpen,
  type Starter,
} from './starters'
import { packDrawing, readDrawing, type Drawing, type Stroke } from './strokes'
import { GALLERY_LIMIT, artBytes } from './gallery'
import { PART_WORDS, inFrontOfOrder, partOf, rigOf } from '../pets/rig'
import { budgetFrom, budgetLine, sleeping } from '../pets/budget'
import room from '../sections/PaintRoom.tsx?raw'

/**
 * The six starter doodles, asked from the outside.
 *
 * ⚠️ NOBODY CAN SEE A DOODLE FROM A TEST, so nothing here says one is good. What can be asked is
 * everything a bad one breaks: ink off the page, a head under a body, an arm that floats, a part
 * the park would put to sleep, a width the reader would thin on the way back from ⬇ Keep. Each is
 * asked of the thing that decides it — the reader, the rig, the budget, the gallery — and never of
 * the numbers typed into starters.ts.
 *
 * ⚠️ FROZEN FOR THE WHOLE FILE. A starter is shared by every visit to the room, so anything that
 * writes to one is a bug whoever does it; frozen, that is a throw here rather than a picture that
 * is slightly different the second time it is picked.
 */
function deepFreeze<T>(v: T): T {
  if (v && typeof v === 'object' && !Object.isFrozen(v)) {
    Object.freeze(v)
    for (const k of Object.values(v)) deepFreeze(k)
  }
  return v
}
deepFreeze(STARTERS)

const minions = STARTERS.filter((s) => s.kind === 'minion')
const props = STARTERS.filter((s) => s.kind === 'scenery')
const byLabel = (label: string): Starter => {
  const s = STARTERS.find((k) => k.label === label)
  if (!s) throw new Error(`no starter called ${label}`)
  return s
}

/**
 * Which cells of a 100 × 100 page are ink: `[row][column]`, true where the cell's middle is within
 * half a line of a stroke.
 *
 * ⚠️ ITS OWN ARITHMETIC, ON PURPOSE. It shares nothing with the painter, with strokeBox or with
 * the rig's boxOf, so it cannot agree with a mistake in any of them — and it measures INK, where
 * the rig measures points. "Does the arm touch the body" is a question about ink.
 */
const N = 100
type Grid = boolean[][]
function inked(strokes: readonly Stroke[]): Grid {
  const grid: Grid = Array.from({ length: N }, () => Array<boolean>(N).fill(false))
  for (const s of strokes)
    for (let row = 0; row < N; row++)
      for (let col = 0; col < N; col++)
        if (awayFrom(s, (col + 0.5) / N, (row + 0.5) / N) <= s.w / 2) grid[row][col] = true
  return grid
}

/** How far a point is from the middle of a stroke's line, on a square page. */
function awayFrom(s: Stroke, x: number, y: number): number {
  let near = Infinity
  const last = Math.max(1, s.p.length / 2 - 1)
  for (let i = 0; i < last; i++) {
    const ax = s.p[i * 2]
    const ay = s.p[i * 2 + 1]
    const dx = (s.p[i * 2 + 2] ?? ax) - ax
    const dy = (s.p[i * 2 + 3] ?? ay) - ay
    const len2 = dx * dx + dy * dy
    const t = len2 ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / len2)) : 0
    near = Math.min(near, Math.hypot(x - (ax + dx * t), y - (ay + dy * t)))
  }
  return near
}

/** the first and last rows with ink in them — row 0 is the top of the page */
function rowsOf(grid: Grid): { top: number; bottom: number } {
  const rows = grid.flatMap((r, i) => (r.some(Boolean) ? [i] : []))
  if (!rows.length) throw new Error('nothing drawn')
  return { top: rows[0], bottom: rows[rows.length - 1] }
}

/**
 * Whether some cell is inked by both.
 *
 * ⚠️ ON IT, NOT BESIDE IT. This first counted a neighbouring cell as touching, and Star Sprite
 * passed with a head that only rested against the body at two corners. The parts move separately,
 * so a limb that meets the body edge to edge at rest comes away from it on the first bob.
 */
function overlapping(a: Grid, b: Grid): boolean {
  return a.some((cells, row) => cells.some((on, col) => on && b[row][col]))
}

/** Where the ink lands on a real page, in pixels: every point, out to half its line. */
function pxBox(strokes: readonly Stroke[], W: number, H: number) {
  const short = Math.min(W, H)
  let x0 = Infinity
  let y0 = Infinity
  let x1 = -Infinity
  let y1 = -Infinity
  for (const s of strokes) {
    const r = (s.w * short) / 2
    for (let i = 0; i + 1 < s.p.length; i += 2) {
      x0 = Math.min(x0, s.p[i] * W - r)
      x1 = Math.max(x1, s.p[i] * W + r)
      y0 = Math.min(y0, s.p[i + 1] * H - r)
      y1 = Math.max(y1, s.p[i + 1] * H + r)
    }
  }
  return { x0, y0, x1, y1, w: x1 - x0, h: y1 - y0 }
}

/** real papers: a wide screen, a phone held upright, the room's 4:3, and the board at 360 × 800 */
const PAGES: Array<[number, number]> = [
  [1600, 900],
  [900, 1600],
  [1200, 900],
  [328, 336],
]

/** the strokes on the layer a minion calls this */
const strokesOf = (art: Drawing, name: string) => {
  const i = (art.layers ?? []).indexOf(name)
  if (i < 0) throw new Error(`no layer called ${name}`)
  return art.strokes.filter((k) => (k.l ?? 0) === i)
}

describe('the starters there are', () => {
  it('three minions and three props', () => {
    expect(minions).toHaveLength(3)
    expect(props).toHaveLength(3)
    /* the strip shows them in this order: creatures first */
    expect(STARTERS.map((s) => s.kind)).toEqual([
      'minion',
      'minion',
      'minion',
      'scenery',
      'scenery',
      'scenery',
    ])
  })

  it('no two share a name, in any case — both stores replace by lower-cased name', () => {
    const names = STARTERS.map((s) => s.label.toLowerCase())
    expect(new Set(names).size).toBe(names.length)
    expect(new Set(STARTERS.map((s) => s.id)).size).toBe(STARTERS.length)
    /* and a kept copy is offered under the words on the button */
    for (const s of STARTERS) expect(s.art.name).toBe(s.label)
  })
})

describe('a starter after ⬇ Keep and a reload', () => {
  /* what a stroke is, with the reader's "absent means the bottom layer" said out loud */
  const seen = (k: Stroke) => ({ t: k.t, c: k.c, a: k.a, w: k.w, l: k.l ?? 0, p: k.p })

  for (const s of STARTERS) {
    it(`${s.label}: what the reader gives back is the starter`, () => {
      const plain = readDrawing(JSON.parse(JSON.stringify(s.art)))
      const packed = readDrawing(JSON.parse(JSON.stringify(packDrawing(s.art))))
      for (const back of [plain, packed]) {
        expect(back).not.toBeNull()
        expect(back!.strokes.map(seen)).toEqual(s.art.strokes.map(seen))
        expect(back!.layers ?? []).toEqual(s.art.layers ?? [])
        expect(back!.bg).toBeNull()
        expect(back!.ratio).toBe(1)
      }
    })

    it(`${s.label}: plain brush strokes, and nothing that costs a frame`, () => {
      for (const k of s.art.strokes) {
        expect(k.t).toBe('brush')
        expect(k.a).toBe(1)
        /* no symmetry, echo, frame, wire name or words */
        expect(
          Object.keys(k).filter((key) => !['t', 'c', 'a', 'w', 'l', 'p'].includes(key)),
        ).toEqual([])
      }
    })
  }
})

describe('a starter on the page', () => {
  for (const s of STARTERS) {
    it(`${s.label}: nothing is cut by the edge, on any paper`, () => {
      for (const [W, H] of [...PAGES, [640, 640] as [number, number]]) {
        const box = pxBox(starterOn(s, W / H).strokes, W, H)
        const spare = 0.03 * Math.min(W, H)
        expect(box.x0, `left on ${W}×${H}`).toBeGreaterThanOrEqual(spare)
        expect(box.y0, `top on ${W}×${H}`).toBeGreaterThanOrEqual(spare)
        expect(W - box.x1, `right on ${W}×${H}`).toBeGreaterThanOrEqual(spare)
        expect(H - box.y1, `bottom on ${W}×${H}`).toBeGreaterThanOrEqual(spare)
      }
    })

    it(`${s.label}: the same shape and the same line weight on every paper`, () => {
      /* as drawn: the art's own strokes on a square page, never through starterOn */
      const drawn = pxBox(s.art.strokes, 1000, 1000)
      const shape = drawn.w / drawn.h
      const weight = (s.art.strokes[0].w * 1000) / drawn.h
      for (const [W, H] of PAGES) {
        const on = starterOn(s, W / H).strokes
        const box = pxBox(on, W, H)
        expect(box.w / box.h, `shape on ${W}×${H}`).toBeCloseTo(shape, 6)
        expect((on[0].w * Math.min(W, H)) / box.h, `line on ${W}×${H}`).toBeCloseTo(weight, 6)
      }
    })

    it(`${s.label}: big enough to see, with paper left to draw on`, () => {
      const box = pxBox(s.art.strokes, 100, 100)
      /* the 36px picture on its button is the page shrunk: under half of it is a speck */
      expect(Math.max(box.w, box.h)).toBeGreaterThanOrEqual(50)
      /* and two thirds of the page is still bare, for whatever comes next */
      expect(inked(s.art.strokes).flat().filter(Boolean).length).toBeLessThan((N * N) / 3)
    })
  }

  it('a page with no shape yet is treated as square', () => {
    const s = byLabel('Neon Bot')
    for (const odd of [0, -2, Number.NaN, Number.POSITIVE_INFINITY])
      expect(starterOn(s, odd).strokes).toEqual(starterOn(s, 1).strokes)
  })

  it('never hands out the originals', () => {
    const before = JSON.stringify(STARTERS)
    for (const s of STARTERS)
      for (const ratio of [1, 16 / 9]) {
        const on = starterOn(s, ratio)
        /* what a room does to its own strokes: edits one, drops one, renames a layer */
        on.strokes[0].p[0] = 0.5
        on.strokes[0].c = '#000000'
        on.strokes.pop()
        on.layerNames.push('tail')
      }
    expect(JSON.stringify(STARTERS)).toBe(before)
  })
})

describe('a minion starter, asked of the rig', () => {
  for (const s of minions) {
    const art = s.art
    const rig = rigOf(art)

    it(`${s.label}: a leg, a body, an arm and a head, each on its own layer`, () => {
      expect(rig.map((p) => p.kind)).toEqual(['leg', 'body', 'arm', 'head'])
      /* every layer has ink, or the rig would have skipped it */
      expect(rig.map((p) => p.layer)).toEqual([0, 1, 2, 3])
    })

    it(`${s.label}: its layers are called what the guide's own buttons would call them`, () => {
      for (const p of rig) {
        expect(partOf(p.name)).toBe(p.kind)
        if (p.kind !== 'body') expect(PART_WORDS).toContain(p.name)
      }
    })

    it(`${s.label}: nothing is painted in front of what it sits behind`, () => {
      expect(inFrontOfOrder(art)).toEqual([])
    })

    it(`${s.label}: a new minion's allowance covers it, with room for one more part`, () => {
      const budget = budgetFrom(rig, 0)
      expect(sleeping(budget)).toEqual([])
      /* the sentence the Minions room says about it */
      expect(budgetLine(budget)).toMatch(/Room for 1 more\./)
    })

    it(`${s.label}: the head is above the body and the legs are under everything`, () => {
      const body = rowsOf(inked(strokesOf(art, 'body')))
      const head = rowsOf(inked(strokesOf(art, 'head')))
      const leg = rowsOf(inked(strokesOf(art, 'leg')))
      const arm = rowsOf(inked(strokesOf(art, 'arm')))
      /* a head whose lowest ink is past the middle of the body is a face on a belly */
      expect(head.bottom).toBeLessThan((body.top + body.bottom) / 2)
      expect(head.top).toBeLessThan(body.top)
      for (const other of [body, head, arm]) expect(leg.bottom).toBeGreaterThan(other.bottom)
    })

    it(`${s.label}: legs hang from the hip and the head nods from the neck`, () => {
      const ys = (name: string) =>
        strokesOf(art, name).flatMap((k) => k.p.filter((_, i) => i % 2 === 1))
      const leg = rig.find((p) => p.kind === 'leg')!
      const head = rig.find((p) => p.kind === 'head')!
      /* the pivot is the highest point of the legs, and the lowest point of the head */
      expect(leg.py).toBe(Math.min(...ys('leg')))
      expect(head.py).toBe(Math.max(...ys('head')))
    })

    it(`${s.label}: no limb floats — every stroke of a part reaches the body's ink`, () => {
      for (const name of ['leg', 'arm', 'head']) {
        /* ⚠️ STROKE BY STROKE, NOT PART BY PART. Both arms are one part, so "the arms' ink meets the
           body's" stayed true with one of them hanging in empty paper. A stroke is held if it is on
           the body, or on a stroke of its own part that is: an eye is on the face, and the face is
           on the neck */
        let held = [inked(strokesOf(art, 'body'))]
        let loose = strokesOf(art, name).map((k) => inked([k]))
        while (held.length) {
          const caught = loose.filter((g) => held.some((h) => overlapping(g, h)))
          loose = loose.filter((g) => !caught.includes(g))
          held = caught
        }
        expect(loose.length, `${name} strokes that touch nothing`).toBe(0)
      }
    })

    it(`${s.label}: every leg and arm starts inside the body, so swinging opens no gap`, () => {
      const body = strokesOf(art, 'body')
      for (const name of ['leg', 'arm'])
        for (const k of strokesOf(art, name))
          expect(
            body.some((b) => awayFrom(b, k.p[0], k.p[1]) <= b.w / 2),
            `the ${name} that starts at ${k.p[0]}, ${k.p[1]}`,
          ).toBe(true)
    })
  }
})

describe('a prop starter', () => {
  for (const s of props) {
    it(`${s.label}: one flat picture, with no layer name for the rig to read`, () => {
      expect('layers' in s.art).toBe(false)
      expect(s.art.strokes.filter((k) => 'l' in k)).toEqual([])
      /* the small flat form on disk, not the layered one */
      expect(packDrawing(s.art).v).toBe(4)
      /* and as a creature it is a body and nothing else: no part of a tree flaps */
      expect(rigOf(s.art).map((p) => p.kind)).toEqual(['body'])
    })
  }
})

describe('how much room a starter takes', () => {
  for (const s of STARTERS) {
    it(`${s.label}: under a twentieth of what one picture may be`, () => {
      expect(artBytes(s.art)).toBeLessThan(GALLERY_LIMIT.one / 20)
    })
  }
})

describe('a starter picked under the minion guide', () => {
  /* what the page holds afterwards, as the room would keep it */
  const page = (s: Starter, guideOpen: boolean): Drawing => {
    const on = starterOn(s, 4 / 3, guideOpen)
    return {
      ...s.art,
      layers: on.layerNames.length ? on.layerNames : undefined,
      strokes: on.strokes,
    }
  }

  it('a prop becomes the body, and the guide moves on', () => {
    const tree = byLabel('Crystal Tree')
    const on = starterOn(tree, 4 / 3, true)
    expect(on.guide).toBe(true)
    expect(on.layerNames).toEqual(['body'])
    expect(rigOf(page(tree, true)).map((p) => [p.name, p.kind])).toEqual([['body', 'body']])
  })

  it('a prop picked with the guide shut opens nothing and names nothing', () => {
    const on = starterOn(byLabel('Park Lantern'), 4 / 3, false)
    expect(on.guide).toBe(false)
    expect(on.layerNames).toEqual([])
    expect(on.layer).toBe(0)
  })

  it('a minion opens the guide either way, and the next stroke goes on its head', () => {
    for (const s of minions)
      for (const guideOpen of [false, true]) {
        const on = starterOn(s, 4 / 3, guideOpen)
        expect(on.guide).toBe(true)
        expect(on.layerNames).toEqual(['leg', 'body', 'arm', 'head'])
        const active = rigOf(page(s, guideOpen)).find((p) => p.layer === on.layer)
        expect(active?.kind).toBe('head')
      }
  })

  it('nothing on the page is painted over the next stroke, whichever was picked', () => {
    /* ⚠️ it went on the body once, under the arms and the head: a hat showed while it was being
       drawn and was gone when the pointer lifted */
    for (const s of STARTERS)
      for (const guideOpen of [false, true]) {
        const on = starterOn(s, 4 / 3, guideOpen)
        const layers = on.strokes.map((k) => k.l ?? 0)
        expect(Math.max(...layers), s.label).toBe(on.layer)
      }
  })
})

describe('the line under the doodles', () => {
  it('to somebody who cannot walk in, it never points at the park', () => {
    const line = starterSteps(false)
    expect(line).not.toMatch(/park/i)
    expect(line).not.toMatch(/walk in/i)
    expect(line).toBe('Draw a minion. Save it. Play it in Games.')
  })

  it('to somebody who can, it is the three steps', () => {
    expect(starterSteps(true)).toBe('Draw a minion. Draw it a park. Walk in together.')
  })
})

describe('what the room says once a starter is on the page', () => {
  /* a button's label is a line of its own in the room's markup */
  const isALabel = (words: string) =>
    new RegExp(`^\\s*${words.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*$`, 'm').test(room)

  it('a minion: names it, and points at a button the guide really has', () => {
    const note = starterNote(byLabel('Sprout Frog'))
    expect(note).toBe(
      '“Sprout Frog” is on the page, a layer for each part. You are drawing on its head. ▶ Walk it around is in the guide.',
    )
    expect(isALabel('▶ Walk it around')).toBe(true)
  })

  it('a minion: the part it says you are drawing on is the one you are', () => {
    for (const s of minions) {
      const on = starterOn(s, 1)
      expect(starterNote(s)).toContain(`You are drawing on its ${on.layerNames[on.layer]}.`)
    }
  })

  it('a prop: names it, and points at the button that keeps it', () => {
    const note = starterNote(byLabel('Glow Shroom'))
    expect(note).toBe('“Glow Shroom” is on the page. Draw on it, then ⬇ Keep.')
    expect(isALabel('⬇ Keep')).toBe(true)
  })
})

describe('remembering that the strip was hidden', () => {
  /** a store that is only a map, so nothing here touches a real one */
  const fake = (start: Record<string, string> = {}) => {
    const held = { ...start }
    return {
      held,
      getItem: (k: string) => held[k] ?? null,
      setItem: (k: string, v: string) => {
        held[k] = v
      },
    }
  }
  const broken = {
    getItem: (): string | null => {
      throw new Error('storage is blocked')
    },
    setItem: (): void => {
      throw new Error('storage is full')
    },
  }

  it('is open on a first visit, with no storage, and with storage that throws', () => {
    expect(stripOpen(fake())).toBe(true)
    expect(stripOpen(null)).toBe(true)
    expect(stripOpen(broken)).toBe(true)
  })

  it('stays shut once hidden, and opens again once asked for', () => {
    const store = fake({ unrelated: 'kept' })
    rememberStrip(store, false)
    expect(store.held[STRIP_KEY]).toBe('shut')
    expect(stripOpen(store)).toBe(false)
    rememberStrip(store, true)
    expect(store.held[STRIP_KEY]).toBe('open')
    expect(stripOpen(store)).toBe(true)
    expect(store.held.unrelated).toBe('kept')
  })

  it('a store that refuses the write loses the memory, not the press', () => {
    expect(() => rememberStrip(broken, false)).not.toThrow()
    expect(() => rememberStrip(null, false)).not.toThrow()
  })
})

describe('an empty page', () => {
  const page = (over: Partial<Parameters<typeof nothingMade>[0]> = {}) =>
    nothingMade({ strokes: 0, paper: null, reel: 1, holds: {}, guides: [], posed: false, ...over })

  it('is one frame with nothing chosen for it', () => {
    expect(page()).toBe(true)
  })

  it.each([
    ['a stroke', { strokes: 1 }],
    ['a paper colour', { paper: '#111111' }],
    ['a second frame', { reel: 2 }],
    ['a held first frame', { holds: { '0': 3 } }],
    ['a guide layer', { guides: [0] }],
    ['a pose', { posed: true }],
  ])('is not one with %s', (_, over) => {
    expect(page(over)).toBe(false)
  })

  it('is still one when all that is left is the hold of a frame that went', () => {
    expect(page({ holds: { '1': 3 } })).toBe(true)
  })
})

describe('what a pick keeps of the frames', () => {
  it('is what the first one was given, and nothing of one that went', () => {
    expect(keepFirst({ '0': 3, '1': 5 })).toEqual({ '0': 3 })
    expect(keepFirst({ '0': 'down', '2': 'hit' })).toEqual({ '0': 'down' })
    expect(keepFirst({ '1': 5 })).toEqual({})
    expect(keepFirst({})).toEqual({})
  })
})

/**
 * The authoring eye: each doodle as rows of letters, for redrawing one without a browser.
 *
 * ⚠️ SKIPPED, BECAUSE A PICTURE ACCEPTED BY EYE IS NOT A TEST. Change `it.skip` to `it`, run
 * `npx vitest run src/draw/starters.test.ts -t "prints the six" --silent=false`, read the
 * terminal, and put the skip back. The flag matters: vitest keeps a passing test's output to
 * itself, so without it this prints nothing at all. A minion prints its layers as l, B, a and H
 * (the topmost wins a cell, as it does on the page); a prop prints as #. Every other row is left
 * out because a terminal's letters are twice as tall as they are wide.
 */
describe('looking at them', () => {
  it.skip('prints the six', () => {
    for (const s of STARTERS) {
      const layers = s.art.layers
        ? s.art.layers.map((name) => inked(strokesOf(s.art, name)))
        : [inked(s.art.strokes)]
      const marks = s.art.layers ? ['l', 'B', 'a', 'H'] : ['#']
      const lines: string[] = []
      for (let row = 0; row < N; row += 2) {
        let line = ''
        for (let col = 0; col < N; col++) {
          let mark = '.'
          layers.forEach((g, i) => {
            if (g[row][col]) mark = marks[i]
          })
          line += mark
        }
        lines.push(line)
      }
      console.log(`\n${s.label}\n${lines.join('\n')}`)
    }
  })
})
