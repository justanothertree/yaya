import { describe, expect, it } from 'vitest'
import { freeName, packShot, PIECES, readShot, readShotFile, SHOT_FILE_BYTES } from './shot'
import {
  packForAccount,
  packKept,
  paintDrawing,
  readDrawing,
  TOOLS,
  type Drawing,
  type Stroke,
} from './strokes'
import { ACCOUNT_ITEM_BYTES, bodyBytes } from '../library/kept'
import { SHARED, WALK } from './__fixtures__/walk'

/**
 * A shot file: a drawing written out for somebody else, and read back from anybody at all.
 */
type Row = Array<number | string>
type File = { what: unknown; v: unknown; drawing: Record<string, unknown> & { s: Row[] } }

const written = (d: Drawing): string => {
  const got = packShot(d)
  if ('why' in got) throw new Error(got.why)
  return got.text
}
const opened = (text: string): Drawing => {
  const got = readShot(text)
  if ('why' in got) throw new Error(got.why)
  return got
}
const why = (text: string) => {
  const got = readShot(text)
  return 'why' in got ? got.why : null
}
/** the good file with one thing done to it */
const spoilt = (how: (f: File) => void): string => {
  const f = JSON.parse(written(WALK)) as File
  how(f)
  return JSON.stringify(f)
}

const NOT_ONE = 'That is not a shot file.'
const DAMAGED = 'That shot file is damaged, so nothing was opened.'
const TOO_BIG = 'That file is too big for a shot.'
const HEAVY = 'That shot is too heavy to open here.'
const NEWER = 'That shot was made by a newer copy of this site. Reload the page and try again.'

const line = (over: Partial<Stroke> = {}): Stroke => ({
  t: 'line',
  c: '#445566',
  a: 1,
  w: 0.01,
  p: [0.1, 0.1, 0.9, 0.9],
  ...over,
})
const of = (strokes: Stroke[]): Drawing => ({ v: 1, name: 'x', ratio: 1, bg: null, strokes })

describe('a shot file, out and in again', () => {
  it('is the same picture, and the guide layers were never in it', () => {
    const text = written(WALK)
    expect(opened(text)).toEqual(SHARED)
    for (const s of ['secret plan', '00ffcc', 'horizon']) expect(text, s).not.toContain(s)
    /* and the same again, however many hands it goes through */
    expect(written(opened(text))).toBe(text)
  })

  it('opens whatever order its keys are in: another program may have saved it', () => {
    const turned = (v: unknown): unknown =>
      Array.isArray(v)
        ? v.map(turned)
        : v && typeof v === 'object'
          ? Object.fromEntries(
              Object.entries(v)
                .reverse()
                .map(([k, x]) => [k, turned(x)]),
            )
          : v
    expect(opened(JSON.stringify(turned(JSON.parse(written(WALK))), null, 2))).toEqual(SHARED)
  })

  /** ⚠️ what this site writes, this site opens: every tool, with numbers that need rounding */
  it('is never a file its own reader would refuse', () => {
    const tools = [
      'brush',
      'eraser',
      'rect',
      'fill',
      'spray',
      'marker',
      'text',
      'drip',
      'fur',
    ] as const
    for (let seed = 1; seed <= 40; seed++) {
      let n = seed * 7919
      const rand = () => (n = (n * 48271) % 2147483647) / 2147483647
      const d = of(
        Array.from({ length: 12 }, (_, i) =>
          line({
            t: tools[(i + seed) % tools.length],
            a: rand(),
            w: rand() / 4,
            k: [0, 2, 4, 6, 8, 12][Math.floor(rand() * 6)],
            e: [0, 1, 2, 3, 5][Math.floor(rand() * 5)],
            l: Math.floor(rand() * 24),
            f: rand() < 0.3 ? undefined : Math.floor(rand() * 60),
            ...(rand() < 0.3 ? { x: ` ${seed} words \n and more ` } : {}),
            p: Array.from({ length: 6 }, () => rand() * 2.4 - 0.7),
          }),
        ),
      )
      d.ratio = 0.1 + rand() * 6
      d.holds = { '0': 2, '59': 24, '7': 9 }
      const got = packShot(d)
      expect('why' in got ? got.why : null, `seed ${seed}`).toBeNull()
    }
  })

  it('and the most the account keeps still comes to less than a shot may weigh', () => {
    /* points far apart, so each number is as long as it gets in either form */
    const p = Array.from({ length: 2000 }, (_, i) => (i % 4 < 2 ? 1.499 : -0.499))
    let d = of([])
    while (true) {
      const more = of([...d.strokes, line({ t: 'brush', p })])
      if (bodyBytes(packForAccount(more)) > ACCOUNT_ITEM_BYTES) break
      d = more
    }
    expect(bodyBytes(packForAccount(d))).toBeGreaterThan(ACCOUNT_ITEM_BYTES * 0.95)
    expect(written(d).length).toBeLessThan(SHOT_FILE_BYTES)
  })
})

/**
 * ⚠️ ONE CHANGE AT A TIME TO A FILE THAT OPENS, each of them something the ordinary reader would let
 * through with a piece missing or a number moved.
 */
describe('a shot file with something wrong with it opens nothing', () => {
  const NO_HARM = written(WALK)

  it('the control: the file these were made from opens', () => {
    expect(why(NO_HARM)).toBeNull()
    expect(why(spoilt(() => {}))).toBeNull()
  })

  const damage: Array<[string, (f: File) => void]> = [
    ['a key nobody knows, on the file', (f) => void ((f as Record<string, unknown>).note = 'hi')],
    ['a key nobody knows, on the drawing', (f) => void (f.drawing.zz = 1)],
    [
      'a key nobody knows, among the holds',
      (f) => void ((f.drawing.ho as Row & object)['x' as never] = 3 as never),
    ],
    ['a guide layer', (f) => void (f.drawing.g = (packKept(WALK) as { g?: unknown }).g)],
    ['a colour that is not one', (f) => void (f.drawing.s[1][1] = '12345')],
    ['paper that is not a colour', (f) => void (f.drawing.b = 'nope00x')],
    ['a tool nobody has', (f) => void (f.drawing.s[1][0] = 99)],
    ['a point off the page', (f) => void (f.drawing.s[1][8] = 1600)],
    ['a number written as null', (f) => void (f.drawing.s[1][9] = null as unknown as number)],
    ['half a point', (f) => void f.drawing.s[1].push(100)],
    ['a line with no points', (f) => void f.drawing.s[1].splice(8)],
    ['a layer past the last', (f) => void (f.drawing.s[1][6] = 24)],
    ['a frame past the last', (f) => void (f.drawing.s[1][7] = 60)],
    [
      'a hold longer than there is',
      (f) => void ((f.drawing.ho as Record<string, number>)['0'] = 25),
    ],
    [
      'a hold on a frame that is not there',
      (f) => void ((f.drawing.ho as Record<string, number>)['9'] = 2),
    ],
    ['a speed too fast', (f) => void (f.drawing.fp = 25)],
    ['words that are too long', (f) => void f.drawing.s[4].splice(-1, 1, 'w'.repeat(241))],
    ['words with something odd in them', (f) => void f.drawing.s[4].splice(-1, 1, 'a\u0007b')],
    ['a name that is too long', (f) => void (f.drawing.n = 'n'.repeat(61))],
    ['no name', (f) => void delete f.drawing.n],
    ['no strokes', (f) => void (f.drawing.s = [])],
    ['strokes that are not a list', (f) => void (f.drawing.s = {} as never)],
    ['a line that is not a list', (f) => void (f.drawing.s[2] = 'x' as never)],
    [
      'a line too many',
      (f) => void (f.drawing.s = Array.from({ length: 4001 }, () => f.drawing.s[1])),
    ],
    ['a point too many', (f) => void f.drawing.s[1].splice(8, Infinity, ...Array(4002).fill(100))],
    ['the account’s own form', (f) => void (f.drawing = packForAccount(SHARED) as never)],
    ['the form drafts are kept in', (f) => void (f.drawing = SHARED as never)],
    ['a drawing that is a list', (f) => void (f.drawing = [f.drawing] as never)],
    ['no drawing', (f) => void delete (f as Partial<File>).drawing],
  ]
  for (const [what, how] of damage)
    it(what, () => {
      expect(why(spoilt(how))).toBe(DAMAGED)
    })

  /** ⚠️ written as text: putting `__proto__` on an object sets something else entirely */
  it('a key that is a name JavaScript keeps for itself', () => {
    for (const key of ['__proto__', 'constructor', 'toString']) {
      const inside = NO_HARM.replace('"drawing":{', `"drawing":{"${key}":{"a":1},`)
      expect(inside).not.toBe(NO_HARM)
      expect(why(inside), key).toBe(DAMAGED)
      expect(why(NO_HARM.replace('{"what"', `{"${key}":{"a":1},"what"`)), key).toBe(DAMAGED)
      expect(why(NO_HARM.replace('"ho":{', `"ho":{"${key}":3,`)), key).toBe(DAMAGED)
    }
    expect(({} as Record<string, unknown>).a).toBeUndefined()
  })

  it('something that is not a shot at all', () => {
    for (const text of [
      '',
      'hello',
      NO_HARM.slice(0, NO_HARM.length / 2),
      `[${NO_HARM}]`,
      'null',
      '7',
      '{}',
      '['.repeat(200000),
      JSON.stringify(SHARED),
      spoilt((f) => void (f.what = 'yaya-song')),
      spoilt((f) => void (f.v = '1')),
      spoilt((f) => void (f.v = 0)),
      spoilt((f) => void (f.v = 1.5)),
    ])
      expect(why(text), text.slice(0, 40)).toBe(NOT_ONE)
  })

  it('one from a newer copy of the site says so', () => {
    expect(why(spoilt((f) => void (f.v = 2)))).toBe(NEWER)
  })

  it('one that weighs more than any shot does, before it is even read', () => {
    const fat = NO_HARM + ' '.repeat(SHOT_FILE_BYTES - NO_HARM.length)
    expect(why(fat)).toBeNull()
    expect(why(fat + ' ')).toBe(TOO_BIG)
  })

  it('and one the account could never keep', () => {
    const p = Array.from({ length: 4000 }, (_, i) => (i % 4 < 2 ? 1499 : -499))
    const f = JSON.parse(NO_HARM) as File
    delete f.drawing.ho
    f.drawing.s = Array.from({ length: 40 }, () => [0, '112233', 100, 10, 0, 0, 0, -1, ...p])
    const text = JSON.stringify(f)
    expect(text.length).toBeLessThan(SHOT_FILE_BYTES)
    expect(why(text)).toBe(TOO_BIG)
  })
})

/** ⚠️ small to send and a page that never answers again: neither is a question of size */
describe('a shot that is too much work', () => {
  const file = (strokes: Stroke[], ratio = 1) => {
    const d = readDrawing({ ...of(strokes), ratio })!
    const f = JSON.parse(written(of([line()]))) as File
    f.drawing = JSON.parse(JSON.stringify(packKept(d)))
    return JSON.stringify(f)
  }
  it('is refused: three hundred fills is a lot, three hundred and one is too many', () => {
    const fills = (n: number) => Array.from({ length: n }, () => line({ t: 'fill', p: [0.5, 0.5] }))
    expect(why(file(fills(300)))).toBeNull()
    expect(why(file(fills(301)))).toBe(HEAVY)
    expect(packShot(of(fills(301)))).toEqual({ why: 'This drawing is too heavy for a shot file.' })
  })

  it('and so is a page of lines each at twelve-fold with five echoes', () => {
    const p = Array.from({ length: 200 }, (_, i) => (i % 9) / 10)
    const many = (n: number, k: number, e: number) =>
      file(Array.from({ length: n }, () => line({ t: 'brush', k, e, p })))
    expect(why(many(150, 12, 5))).toBeNull()
    expect(why(many(250, 12, 5))).toBe(HEAVY)
    expect(why(many(600, 12, 5))).toBe(HEAVY)
    /* the same lines once each are only too big, which is a different thing to be told */
    expect(why(many(600, 0, 0))).toBe(TOO_BIG)
  })

  /**
   * ⚠️ SMALL ENOUGH TO KEEP, SO NOTHING ELSE WOULD HAVE TURNED IT AWAY. The page above is refused at a
   * size the account would refuse as well, and for as long as that was the only kind of page here
   * nobody noticed that a page the account would keep was never refused at all.
   */
  it('and so are two dozen Comets at twelve-fold with five echoes, which the account would keep', () => {
    const p = Array.from(
      { length: 4000 },
      (_, i) => Math.round(500 + 400 * Math.sin(i / 40)) / 1000,
    )
    const comets = Array.from({ length: 24 }, () => line({ t: 'comet', k: 12, e: 5, p }))
    expect(bodyBytes(packForAccount(of(comets)))).toBeLessThan(ACCOUNT_ITEM_BYTES)
    expect(why(file(comets))).toBe(HEAVY)
    expect(packShot(of(comets))).toEqual({ why: 'This drawing is too heavy for a shot file.' })
    /* and a dozen of them drawn once each are a drawing like any other */
    expect(why(file(comets.slice(0, 12).map((s) => ({ ...s, k: 0, e: 0 }))))).toBeNull()
  })

  /* ⚠️ a hundred and twenty points: counted in pieces alone these were a twentieth of the limit */
  it('and so are two short Comets from edge to edge, mirrored and echoed', () => {
    const p = Array.from({ length: 60 }, (_, i) => [i % 2 ? 0.95 : 0.05, (i % 37) / 37]).flat()
    const two = (t: Stroke['t'], k: number, e: number) =>
      why(file([line({ t, k, e, p }), line({ t, k, e, p })]))
    expect(two('comet', 12, 5)).toBe(HEAVY)
    expect(two('comet', 0, 0)).toBeNull()
    /* the others cost what their points cost, wherever the points are */
    for (const [t] of TOOLS)
      if (t !== 'comet' && t !== 'fill' && t !== 'text') expect(two(t, 12, 5), t).toBeNull()
  })

  /**
   * ⚠️ TWO POINTS EACH, so by its pieces a page of these was a twelfth of the limit. What an echo's
   * trail costs is the canvas it covers, laid once and stamped for each copy.
   */
  it('and so is a page of trails from corner to corner, however few points they have', () => {
    const many = (n: number, e: number, p: number[], t: Stroke['t'] = 'crayon') =>
      why(file(Array.from({ length: n }, () => line({ t, w: 0.09, e, p }))))
    const across = [0.05, 0.05, 0.95, 0.95]
    expect(many(700, 5, across)).toBeNull()
    expect(many(1400, 5, across)).toBe(HEAVY)
    /* no trouble with no echo, nor on short marks, nor with a tool whose copies are drawn, not stamped */
    expect(many(4000, 0, across)).toBeNull()
    expect(many(4000, 5, across, 'brush')).toBeNull()
    expect(many(3000, 5, [0.5, 0.5, 0.505, 0.5])).toBeNull()
  })

  it('counted on a page of its own shape, where a wide one has room for more', () => {
    const p = [0.3, 0.3, 0.7, 0.7]
    const dabs = Array.from({ length: 2000 }, () => line({ t: 'crayon', w: 0.25, e: 5, p }))
    expect(why(file(dabs))).toBe(HEAVY)
    expect(why(file(dabs, 4))).toBeNull()
  })

  it('but three hundred echoed strokes with a big brush are a drawing like any other', () => {
    const p = Array.from({ length: 100 }, (_, i) => [
      0.05 + i / 110,
      Math.round(500 + 400 * Math.sin(i / 9)) / 1000,
    ]).flat()
    for (const t of ['brush', 'crayon', 'nib', 'spray', 'fur', 'drip'] as const)
      for (const c of ['#445566', 'rainbow'])
        expect(
          why(file(Array.from({ length: 300 }, () => line({ t, c, w: 0.1, e: 5, p })))),
          `${t} in ${c}`,
        ).toBeNull()
  })

  it('and what a point costs is what its tool really draws', () => {
    const drawn = (t: Stroke['t'], points: number, w: number) => {
      let pieces = 0
      const ctx = new Proxy({ canvas: { width: 800, height: 600 } } as Record<string, unknown>, {
        get: (on, k) =>
          k in on
            ? on[k as string]
            : () => {
                if (/^(lineTo|.*CurveTo|arc.*|ellipse|rect|.*Rect|fillText)$/.test(String(k)))
                  if (k !== 'clearRect') pieces++
                if (/Gradient$/.test(String(k))) return { addColorStop: () => {} }
                if (k === 'measureText') return { width: 10 }
              },
        set: (on, k, v) => ((on[k as string] = v), true),
      }) as unknown as CanvasRenderingContext2D
      const p = Array.from({ length: points }, (_, i) => [
        0.5 + 0.4 * Math.sin(i / 20),
        0.5 + 0.4 * Math.cos(i / 33),
      ]).flat()
      paintDrawing(ctx, of([line({ t, w, p, ...(t === 'text' ? { x: 'hi' } : {}) })]), 800, 600)
      return pieces / points
    }
    for (const [t] of TOOLS) {
      if (t === 'fill') continue
      const said = PIECES[t] ?? 1
      const most = Math.max(...[60, 2000].flatMap((n) => [0.002, 0.2].map((w) => drawn(t, n, w))))
      expect(most, `${t} draws more than it says`).toBeLessThanOrEqual(said)
      if (said > 1) expect(most, `${t} says more than it draws`).toBeGreaterThan(said / 2)
    }
  })

  it('and a page with nothing drawn on it is not a file', () => {
    expect(packShot({ ...WALK, strokes: [] })).toEqual({ why: 'There is nothing drawn to save.' })
  })
})

describe('the file itself, before a word of it is read', () => {
  it('opens a good one', async () => {
    const got = await readShotFile(new Blob([written(WALK)], { type: 'application/json' }))
    expect(got).toEqual(opened(written(WALK)))
  })

  it('is turned away on its size alone, without being read into the page', async () => {
    let read = 0
    const film = { size: 3_000_000_000, text: () => (read++, Promise.resolve('')) }
    expect(await readShotFile(film as unknown as Blob)).toEqual({ why: TOO_BIG })
    expect(read).toBe(0)
    /* and one byte under the limit is read, so it is the limit that turned the other away */
    const near = { size: SHOT_FILE_BYTES, text: () => (read++, Promise.resolve('')) }
    expect(await readShotFile(near as unknown as Blob)).toEqual({ why: 'That is not a shot file.' })
    expect(read).toBe(1)
  })

  it('that has gone by the time it is read is one sentence and not a crash', async () => {
    const gone = { size: 90, text: () => Promise.reject(new DOMException('gone', 'NotFoundError')) }
    expect(await readShotFile(gone as unknown as Blob)).toEqual({ why: 'That is not a shot file.' })
  })
})

describe('the name it arrives under', () => {
  it('is never one of yours, whatever the capitals', () => {
    expect(freeName('walk', ['run', 'pond'])).toBe('walk')
    expect(freeName('walk', ['Walk'])).toBe('walk 2')
    expect(freeName('Walk', ['walk', 'WALK 2', 'walk 3'])).toBe('Walk 4')
  })

  it('and still fits in a name', () => {
    const long = 'a very long name for a picture of a pond with a duck on it 60'
      .padEnd(60, 'x')
      .slice(0, 60)
    const got = freeName(long, [long])
    expect(got).toMatch(/ 2$/)
    expect(got.length).toBeLessThanOrEqual(60)
  })

  /* it could come back as " 2", which the gallery keeps as "2", over a picture already called that */
  it('and a blank one is called Shot', () => {
    for (const blank of ['', '   ', '\n\t']) {
      expect(freeName(blank, ['', '2'])).toBe('Shot')
      expect(freeName(blank, ['shot', 'Shot 2'])).toBe('Shot 3')
    }
  })

  /* ⚠️ asked of readDrawing, which is what the gallery puts a name through before comparing it. A
     name it would change is one that was never checked against yours */
  it('and is the name it will be kept under, whatever it was called', () => {
    const long = 'n'.repeat(60)
    const names = ['', ' ', ' walk ', '2', long, `${long}n`, `${' '.repeat(60)}walk`, 'Untitled']
    names.push(`${'n'.repeat(57)} nn`, `${'n'.repeat(59)} n`)
    const kept = (name: string) => readDrawing({ ...WALK, name })!.name
    const mine = ['', ...names.map(kept)]
    for (const taken of [[], mine, [...mine, ...mine.map((m) => `${m} 2`)]]) {
      for (const name of names) {
        const got = freeName(name, taken)
        const said = JSON.stringify([name, taken.length, got])
        expect(got.trim(), said).toBe(got)
        expect(kept(got), said).toBe(got)
        expect(
          taken.map((t) => t.trim().toLowerCase()),
          said,
        ).not.toContain(got.toLowerCase())
      }
    }
  })
})
