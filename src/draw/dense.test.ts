import { describe, expect, it } from 'vitest'
import { bodyBytes } from '../library/kept'
import { packDense, unpackDense, type DenseDrawing } from './dense'
import {
  packDrawing,
  packForAccount,
  readDrawing,
  type Drawing,
  type PackedDrawing,
  type PackedKept,
  type Stroke,
} from './strokes'

/**
 * The account's form of a drawing, asked the one thing it has to get right: THE SAME ROWS COME
 * BACK. Nothing here compares a dense body with another dense body — every expectation is the
 * plain rows packDrawing made, or the drawing readDrawing reads from them, which share none of
 * the varints, differences or base64 under test.
 *
 * ⚠️ THE FIXTURE HAS NO DEFAULT IN IT, which is the whole of its value (CLAUDE.md §2: a round
 * trip is only worth the fields the fixture fills). Every fixed column is a number that is not
 * its own default and not its neighbour's, there is a stroke of each colour kind, one with words,
 * coordinates that are negative, that repeat and that jump, and every document key packDrawing
 * knows plus one it does not.
 */
const rows = (p: { s: unknown }) => p.s as unknown[][]

const full = (): PackedDrawing =>
  ({
    v: 5,
    n: 'Clawbert',
    r: 1.5,
    b: 'Fa0012',
    l: ['body', 'arm'],
    fp: 8,
    h: { arm: 'slash' },
    ac: { 1: 'swing' },
    po: { rest: '0' },
    sp: { 1: 'spark' },
    /* a key that does not exist yet: a document is carried across whole, not field by field */
    zz: { later: [1, 2] },
    s: [
      /* tool, colour, alpha, width, segments, echoes, layer, frame, then the points */
      [2, '4a7c3f', 85, 31, 6, 3, 1, 2, 300, 310, 305, 318, 311, 329, 700, -700, -1500, 1500],
      [5, 1, 40, 12, 4, 2, 0, -1, 10, 20, 10, 20, 10, 20],
      [7, 0, 100, 250, 2, 5, 1, 0, 999, 1],
      [9, 'FFFFFF', 55, 7, 12, 1, 1, 3, 480, 520, 'hi, there: "you"'],
      /* the first colour again, so the table is used twice; and a second one with words */
      [1, '4a7c3f', 99, 1, 8, 4, 0, 1, -3, -4, 0, 0, 5, 6, 'two'],
    ],
  }) as unknown as PackedDrawing

const dense = (p: PackedDrawing) => packDense(p) as DenseDrawing
const bytesOf = (z: string) => Uint8Array.from(atob(z), (c) => c.charCodeAt(0))
const toZ = (b: Uint8Array) => btoa(String.fromCharCode(...b))

describe('a drawing as the account keeps it', () => {
  it('gives back the rows it was given, number for number and word for word', () => {
    const p = full()
    const d = dense(p)
    expect(d.v).toBe(6)
    expect(unpackDense(d as unknown as Record<string, unknown>)).toStrictEqual({ ...p })
  })

  it('carries a flat drawing too: its rows come back with layer 0 and no frame', () => {
    const p = full()
    const flat = {
      ...p,
      v: 4,
      s: rows(p).map((r) => [...r.slice(0, 6), ...r.slice(8)]),
    } as unknown as PackedDrawing
    const back = unpackDense(dense(flat) as unknown as Record<string, unknown>)!
    expect(back.v).toBe(5)
    expect(back.s).toStrictEqual(rows(flat).map((r) => [...r.slice(0, 6), 0, -1, ...r.slice(6)]))
  })

  /**
   * ⚠️ EVERY FIELD IN TURN. A fixture can be thorough and still hold the thing under test flat —
   * so each column, a point, a word and each document key is changed alone, and the change has
   * to come back. A form that dropped or defaulted one of them fails on that one, by name.
   */
  it('carries a change to any one field', () => {
    const change: Record<string, (p: PackedDrawing) => void> = {
      tool: (p) => void (rows(p)[0][0] = 4),
      colour: (p) => void (rows(p)[0][1] = '123abc'),
      'colour to none': (p) => void (rows(p)[0][1] = 0),
      'colour to rainbow': (p) => void (rows(p)[3][1] = 1),
      'colour case': (p) => void (rows(p)[3][1] = 'ffffff'),
      alpha: (p) => void (rows(p)[0][2] = 84),
      width: (p) => void (rows(p)[0][3] = 32),
      segments: (p) => void (rows(p)[0][4] = 8),
      echoes: (p) => void (rows(p)[0][5] = 2),
      layer: (p) => void (rows(p)[0][6] = 0),
      frame: (p) => void (rows(p)[0][7] = 5),
      'frame to every frame': (p) => void (rows(p)[0][7] = -1),
      'frame zero, which is a real frame': (p) => void (rows(p)[1][7] = 0),
      'a point': (p) => void (rows(p)[0][11] = 319),
      'the last point': (p) => void (rows(p)[0][17] = 1499),
      'a point gone': (p) => void rows(p)[1].splice(12, 2),
      'the words': (p) => void (rows(p)[3][10] = 'bye'),
      'the words gone': (p) => void rows(p)[4].pop(),
      'a stroke gone': (p) => void rows(p).splice(2, 1),
      'the order of two strokes': (p) => void rows(p).reverse(),
      name: (p) => void (p.n = 'Clawdia'),
      ratio: (p) => void (p.r = 0.75),
      background: (p) => void (p.b = 0),
      'layer names': (p) => void (p.l = ['body', 'claw']),
      'frames a second': (p) => void (p.fp = 12),
      hits: (p) => void (p.h = { arm: 'bash' }),
      acts: (p) => void (p.ac = { 1: 'wave' }),
      poses: (p) => void (p.po = { rest: '1' }),
      spells: (p) => void (p.sp = { 1: 'frost' }),
    }
    const base = JSON.stringify(full())
    for (const [what, edit] of Object.entries(change)) {
      const p = full()
      edit(p)
      expect(JSON.stringify(p), `${what}: the edit changed nothing`).not.toBe(base)
      const back = unpackDense(dense(p) as unknown as Record<string, unknown>)
      expect(back, what).toStrictEqual({ ...p })
    }
  })

  it('reads back, through readDrawing, as the very drawing the plain rows read as', () => {
    const stroke = (over: Partial<Stroke>): Stroke => ({
      t: 'brush',
      c: '#4a7c3f',
      a: 0.85,
      w: 0.031,
      p: [0.3, 0.31, 0.305, 0.318, 0.7, -0.7],
      ...over,
    })
    const flat: Drawing = {
      v: 1,
      name: 'Dawn',
      ratio: 1.5,
      bg: '#fa0012',
      strokes: [stroke({}), stroke({ c: 'rainbow', k: 6, e: 3 }), stroke({ c: 'none' })],
    }
    const layered: Drawing = {
      ...flat,
      name: 'Clawbert',
      layers: ['body', 'arm'],
      fps: 8,
      strokes: [stroke({ l: 1, f: 2 }), stroke({ l: 0, f: 0, k: 4 }), stroke({ l: 1, e: 2 })],
    }
    for (const d of [flat, layered]) {
      const plain = readDrawing(packDrawing(d))
      expect(plain, 'the fixture itself does not read').not.toBeNull()
      expect(plain!.strokes).toHaveLength(3)
      expect(readDrawing(packForAccount(d))).toStrictEqual(plain)
      /* and through JSON, which is how it actually travels */
      expect(readDrawing(JSON.parse(JSON.stringify(packForAccount(d))))).toStrictEqual(plain)
    }
  })

  /**
   * ⚠️ NOTHING, NOT NONSENSE, IN A TAB ON LAST WEEK'S BUNDLE. That reader looked for `s` or
   * `strokes`; this body has neither, so it reads nothing and adopts nothing. Had the rows been
   * rearranged under the old key instead, it would have drawn garbage and saved it back.
   */
  it('has nothing in it an older reader would take for rows', () => {
    const d = dense(full()) as unknown as Record<string, unknown>
    expect('s' in d).toBe(false)
    expect('strokes' in d).toBe(false)
    expect(typeof d.z).toBe('string')
  })
})

describe('a body the account sent back that does not add up', () => {
  const good = () => dense(full()) as unknown as Record<string, unknown>

  it('reads as nothing rather than as part of a picture', () => {
    const cut = (by: number) => toZ(bytesOf(good().z as string).slice(0, -by))
    const bad: Record<string, Record<string, unknown>> = {
      'not base64': { ...good(), z: '!!not base64!!' },
      'a number, not a string': { ...good(), z: 5 },
      'one byte short': { ...good(), z: cut(1) },
      'cut off inside a stroke': { ...good(), z: cut(9) },
      'no colours': { ...good(), c: undefined },
      'one colour short': { ...good(), c: ['4a7c3f'] },
      'a colour that is not text': { ...good(), c: ['4a7c3f', 7] },
      'no words': { ...good(), x: undefined },
      'one word short': { ...good(), x: ['hi, there: "you"'] },
      'a number that never ends': { ...good(), z: toZ(new Uint8Array(12).fill(255)) },
      'a count past the end': {
        ...good(),
        z: toZ(Uint8Array.from([0, 0, 1, 1, 0, 0, 0, 0, 200, 1, 2])),
      },
      /* seventeen billion points, claimed in five bytes: refused at the first that is not there */
      'a count nothing could hold': {
        ...good(),
        z: toZ(Uint8Array.from([0, 0, 1, 1, 0, 0, 0, 0, 255, 255, 255, 255, 127, 2, 4])),
      },
    }
    for (const [what, body] of Object.entries(bad)) {
      expect(unpackDense(body), what).toBeNull()
      expect(readDrawing(body), what).toBeNull()
    }
    /* the control: the same body untouched does read */
    expect(readDrawing(good())).not.toBeNull()
  })
})

/**
 * The guide layers, written in a string of their own beside the picture's.
 *
 * ⚠️ TWO STRINGS, TWO LISTS OF COLOURS, TWO LISTS OF WORDS, all with the same names one level
 * apart. The picture here has words and colours of its own so that reading the wrong list would
 * put the sketch's into it.
 */
describe('a drawing with guide layers, as the account keeps it', () => {
  const kept = () =>
    ({
      ...full(),
      g: {
        a: [2, 5],
        n: ['sketch', ''],
        s: [
          [11, '00ffcc', 40, 4, 0, 0, 2, 1, 200, 200, 300, 700],
          [2, 1, 70, 9, 2, 1, 5, -1, 5, 5, 900, 5],
          [18, 'FFFFFF', 60, 11, 4, 3, 5, 0, 100, 900, 'secret plan'],
        ],
      },
    }) as unknown as PackedKept
  const good = () => packDense(kept()) as unknown as Record<string, unknown>
  const guideOf = () => good().g as Record<string, unknown>

  it('gives back both, row for row, and neither’s words in the other', () => {
    expect(good().v).toBe(6)
    expect(unpackDense(good())).toStrictEqual(kept())
    expect(good().x).not.toContain('secret plan')
    /* a guide with nothing drawn on it yet is still a guide */
    const bare = { ...kept(), g: { a: [2], s: [] } }
    const body = packDense(bare) as unknown as Record<string, unknown>
    expect(unpackDense(body)).toStrictEqual(bare)
  })

  it('reads as nothing when the guide is cut anywhere at all', () => {
    const bytes = bytesOf(guideOf().z as string)
    expect(bytes.length).toBeGreaterThan(30)
    for (let n = 0; n < bytes.length; n++) {
      const body = { ...good(), g: { ...guideOf(), z: toZ(bytes.slice(0, n)) } }
      expect(unpackDense(body), `${n} of ${bytes.length} bytes`).toBeNull()
    }
    for (const g of [null, 5, [], {}, { ...guideOf(), c: undefined }, { ...guideOf(), x: [] }])
      expect(unpackDense({ ...good(), g }), JSON.stringify(g)).toBeNull()
  })

  it('and one this form cannot write exactly sends the whole thing as it came', () => {
    const p = kept()
    ;(p.g!.s as unknown[][])[0][9] = 200.5
    expect(packDense(p)).toBe(p)
  })
})

/**
 * ⚠️ TOTAL, AND NEVER A DIFFERENT PICTURE. packDrawing does not clamp, so a row can hold a
 * fraction or a NaN; rounding it here would save something nobody drew. Anything this form
 * cannot write exactly is handed back as it came — the very same object — and goes up as rows.
 */
describe('rows the account form cannot write exactly', () => {
  it('are handed back untouched', () => {
    const odd: Record<string, (p: PackedDrawing) => void> = {
      'a fraction': (p) => void (rows(p)[0][9] = 310.5),
      'not a number': (p) => void (rows(p)[0][9] = NaN),
      'a number too far out': (p) => void (rows(p)[0][9] = 2 ** 29),
      'and too far the other way': (p) => void (rows(p)[0][9] = -(2 ** 29)),
      'a colour that is a number': (p) => void (rows(p)[0][1] = 2),
      'a tool below zero': (p) => void (rows(p)[0][0] = -1),
      'a frame below every frame': (p) => void (rows(p)[0][7] = -2),
      'text among the points': (p) => void (rows(p)[0][9] = 'x'),
    }
    for (const [what, edit] of Object.entries(odd)) {
      const p = full()
      edit(p)
      expect(packDense(p), what).toBe(p)
    }
    /* the largest it does take, each way, comes back exact */
    const p = full()
    rows(p)[0][8] = 2 ** 29 - 1
    rows(p)[0][10] = -(2 ** 29 - 1)
    expect(unpackDense(dense(p) as unknown as Record<string, unknown>)).toStrictEqual({ ...p })
  })
})

/**
 * What it is for. Measured in the account's own unit (kept.ts bodyBytes, which a real Postgres
 * checks), against the rows the account used to be sent.
 */
describe('how much smaller the account form is', () => {
  const drawn = (
    strokes: number,
    points: number,
    step: (i: number, j: number) => number,
  ): Drawing => ({
    v: 1,
    name: 'Mural',
    ratio: 1,
    bg: null,
    strokes: Array.from({ length: strokes }, (_, i) => {
      let x = 0.5
      const p: number[] = []
      for (let j = 0; j < points; j++) {
        x = Math.min(1, Math.max(0, x + step(i, j)))
        p.push(+x.toFixed(4))
      }
      return { t: 'brush' as const, c: '#4a7c3f', a: 1, w: 0.03, p }
    }),
  })

  it('is well under half for a line somebody drew, where each point is near the last', () => {
    const line = drawn(120, 300, (i, j) => Math.sin(i * 7 + j * 0.9) * 0.008)
    const was = bodyBytes(packDrawing(line))
    const is = bodyBytes(packForAccount(line))
    expect(was, 'the fixture is not a big picture').toBeGreaterThan(131072)
    expect(is / was).toBeLessThan(0.4)
    expect(readDrawing(packForAccount(line))).toStrictEqual(readDrawing(packDrawing(line)))
  })

  it('and still under two thirds when every point is somewhere else entirely', () => {
    const noise = drawn(200, 200, (i, j) => Math.sin(i * 3 + j * 1.7) * 0.9)
    const was = bodyBytes(packDrawing(noise))
    const is = bodyBytes(packForAccount(noise))
    expect(is / was).toBeLessThan(0.66)
    /* 40,000 numbers is past one chunk of the base64 writer, which is the other reason for this */
    expect(readDrawing(packForAccount(noise))).toStrictEqual(readDrawing(packDrawing(noise)))
  })
})
