import { describe, expect, it } from 'vitest'
import {
  applied,
  boardOf,
  endAfter,
  standsOn,
  followed,
  freshIds,
  isMine,
  nextId,
  stepTo,
  takenBack,
  type Board,
} from './history'
import { readLayerOp, type LayerOp } from './layerOps'
import type { Reel } from './frames'
import { frameCount, layerCount, type Drawing, type Stroke } from './strokes'

/**
 * Two people on one page, and one of them presses Undo.
 *
 * ⚠️ THE QUESTION IS ALWAYS "ARE THE TWO PAGES STILL THE SAME ONE", asked of what is on them. The
 * mistake this is here for looks right from either side: your page goes back to exactly what it was,
 * and on theirs the numbers underneath have parted, so the layer that is marked as a guide is not
 * the layer with the sketch on it.
 */

type Step = { strokes: Stroke[]; names: string[]; reel?: Reel }

/** Somebody at a page of their own, doing what the room does with each press and each message. */
class Hand {
  board: Board = {
    strokes: [],
    names: ['body'],
    hidden: [],
    layer: 0,
    guides: [],
    holds: {},
    poses: {},
    ids: freshIds(),
  }
  past: Step[] = []
  future: Step[] = []
  /** what this one says, in the order it is said */
  out: string[] = []
  private n = 0
  private readonly who: string
  constructor(who: string) {
    this.who = who
  }

  private now(): Step {
    const { strokes, names, guides = [], holds = {}, poses = {}, ids } = this.board
    return { strokes, names, reel: { guides, holds, poses, ids } }
  }
  private mark() {
    this.past = [...this.past.slice(-39), this.now()]
    this.future = []
  }
  private say(b: unknown) {
    this.out.push(JSON.stringify(b))
  }
  /** `x` is only so that a stroke is unlike every other one */
  draw(l: number, f?: number) {
    this.mark()
    const x = ++this.n / 1000
    const s: Stroke = {
      t: 'brush',
      c: '#336699',
      a: 1,
      w: 0.02,
      l,
      id: `me:${this.n}`,
      p: [x, 0.1, x, 0.2],
      ...(f === undefined ? {} : { f }),
    }
    this.board = { ...this.board, strokes: [...this.board.strokes, s] }
    this.say({ s })
  }
  press(op: LayerOp, marked = true) {
    if (marked) this.mark()
    const born = nextId()
    const from = this.board
    this.board = applied(from, op, born)
    if (!marked && this.board !== from) this.follow(op, from, born)
    this.say({ lay: op })
  }
  private follow(op: LayerOp, from: Board, born: number) {
    this.past = this.past.map((s) => followed(s, op, from, born))
    this.future = this.future.map((s) => followed(s, op, from, born))
  }
  private go(from: Step[], to: Step[]) {
    const step = from.pop()
    if (!step) return
    to.push(this.now())
    const { page, news } = stepTo(this.board, boardOf(step))
    for (const n of news) this.say('send' in n ? { s: n.send } : n)
    this.board = page
  }
  undo() {
    this.past = [...this.past]
    this.go(this.past, this.future)
  }
  redo() {
    this.future = [...this.future]
    this.go(this.future, this.past)
  }
  /** a message from `them`, whose own strokes are called after them here */
  hear(text: string, them: string) {
    const b = JSON.parse(text) as { s?: Stroke; undo?: string; lay?: unknown }
    const named = (id: string) =>
      id.startsWith('me:') ? `${them}:${id.slice(3)}` : id.replace(`${this.who}:`, 'me:')
    if (b.s) {
      const s = { ...b.s, id: named(b.s.id!) }
      this.board = { ...this.board, strokes: [...this.board.strokes, s] }
    } else if (b.undo) {
      const id = named(b.undo)
      this.board = { ...this.board, strokes: this.board.strokes.filter((k) => k.id !== id) }
      this.past = this.past.map((s) => takenBack(s, id))
      this.future = this.future.map((s) => takenBack(s, id))
    } else {
      const op = readLayerOp(b.lay)!
      const born = nextId()
      const from = this.board
      this.board = applied(from, op, born)
      if (this.board !== from) this.follow(op, from, born)
    }
  }
  /** the page as both of them would describe it, whoever drew what */
  page() {
    const { strokes, names, guides = [], holds = {} } = this.board
    return {
      strokes: strokes
        .map((s) => ({
          id: s.id!.replace('me:', `${this.who}:`),
          l: s.l ?? 0,
          f: s.f,
          ink: !guides.includes(s.l ?? 0),
        }))
        .sort((a, b) => a.id.localeCompare(b.id)),
      names,
      guides: [...guides].sort((a, b) => a - b),
      holds: Object.fromEntries(Object.entries(holds).sort()),
    }
  }
}

function pair() {
  const a = new Hand('A')
  const b = new Hand('B')
  const pass = () => {
    while (a.out.length || b.out.length) {
      for (const m of a.out.splice(0)) b.hear(m, 'A')
      for (const m of b.out.splice(0)) a.hear(m, 'B')
    }
  }
  /** does it, tells the other, and hands back what was said */
  const then = (who: Hand, what: (h: Hand) => void) => {
    what(who)
    const said = [...who.out]
    pass()
    return said
  }
  return { a, b, then }
}

describe('undo, with a friend on the page', () => {
  /* ⚠️ the one that published a sketch: nothing on either screen says it happened */
  it('leaves a guide they marked, and a hold they set, after your last step', () => {
    const { a, b, then } = pair()
    then(b, (h) => h.press({ k: 'add', name: 'sketch' }))
    then(b, (h) => h.draw(1))
    then(a, (h) => h.draw(0, 0))
    then(b, (h) => h.press({ k: 'guide', i: 1, on: true }))
    then(b, (h) => h.press({ k: 'ticks', f: 0, n: 6 }))
    const said = then(a, (h) => h.undo())
    expect(a.page().guides).toEqual([1])
    expect(b.page().guides).toEqual([1])
    expect(a.page().holds).toEqual({ '0': 6 })
    /* and nothing was said about either: only the stroke, taken back */
    expect(said).toEqual(['{"undo":"me:1"}'])
    then(a, (h) => h.redo())
    expect(a.page()).toEqual(b.page())
    expect([a.page().guides, a.page().holds]).toEqual([[1], { '0': 6 }])
  })

  it('finds the layer they marked after you have deleted one under it', () => {
    const { a, b, then } = pair()
    then(a, (h) => h.press({ k: 'add', name: 'mid' }))
    then(a, (h) => h.press({ k: 'add', name: 'sketch' }))
    then(b, (h) => h.draw(2))
    then(a, (h) => h.press({ k: 'remove', i: 0 }))
    /* it is layer 1 now, and layer 2 again when the delete is undone */
    then(b, (h) => h.press({ k: 'guide', i: 1, on: true }))
    then(a, (h) => h.undo())
    expect([a.page().names, a.page().guides]).toEqual([['body', 'mid', 'sketch'], [2]])
    expect(b.page()).toEqual(a.page())
    expect(b.page().strokes.map((s) => s.ink)).toEqual([false])
  })

  it('puts a guide layer you deleted back in the middle of theirs, before any of its lines', () => {
    const { a, b, then } = pair()
    then(a, (h) => h.press({ k: 'add', name: 'sketch' }))
    then(a, (h) => h.press({ k: 'add', name: 'top' }))
    then(a, (h) => h.press({ k: 'guide', i: 1, on: true }))
    for (let i = 0; i < 25; i++) then(a, (h) => h.draw(1))
    then(b, (h) => h.draw(2))
    then(a, (h) => h.press({ k: 'remove', i: 1 }))
    const said = then(a, (h) => h.undo())
    /* a page takes twenty messages a second, so what has to land is what is said first */
    expect(said[0]).toBe('{"lay":{"k":"open","i":1,"name":"sketch","guide":true}}')
    expect(said).toHaveLength(26)
    expect(b.page()).toEqual(a.page())
    /* their own line is still ink, and yours is still a sketch */
    expect(b.page().strokes.filter((s) => s.ink)).toEqual([
      { id: 'B:1', l: 2, f: undefined, ink: true },
    ])
  })

  it('does not send again the lines a layer moved, when only the layer moved', () => {
    const { a, b, then } = pair()
    then(a, (h) => h.press({ k: 'add', name: 'mid' }))
    for (let i = 0; i < 30; i++) then(a, (h) => h.draw(1))
    then(a, (h) => h.press({ k: 'move', i: 0, to: 1 }))
    expect(then(a, (h) => h.undo())).toEqual(['{"lay":{"k":"move","i":1,"to":0}}'])
    expect(b.page()).toEqual(a.page())
    then(a, (h) => h.press({ k: 'remove', i: 0 }))
    expect(then(a, (h) => h.undo())).toEqual(['{"lay":{"k":"open","i":0,"name":"body"}}'])
    expect(b.page()).toEqual(a.page())
  })

  it('takes a new layer off both pages, unless they have drawn on it', () => {
    const { a, b, then } = pair()
    then(a, (h) => h.press({ k: 'add', name: 'wing' }))
    then(a, (h) => h.undo())
    expect([a.page().names, b.page().names]).toEqual([['body'], ['body']])
    then(a, (h) => h.redo())
    expect([a.page().names, b.page().names]).toEqual([
      ['body', 'wing'],
      ['body', 'wing'],
    ])
    then(b, (h) => h.draw(1))
    then(a, (h) => h.undo())
    expect(b.page().strokes).toEqual([{ id: 'B:1', l: 1, f: undefined, ink: true }])
    expect(a.page().strokes).toEqual(b.page().strokes)
  })

  it('takes a frame off both reels, unless they have drawn on it', () => {
    const { a, b, then } = pair()
    then(a, (h) => h.draw(0, 0))
    then(a, (h) => h.draw(0, 1))
    then(a, (h) => h.press({ k: 'gap', f: 1, n: 4 }))
    expect(a.page().holds).toEqual({ '1': 4 })
    then(a, (h) => h.undo())
    expect(b.page()).toEqual(a.page())
    expect(b.page().strokes.map((s) => s.f)).toEqual([0, 1])

    then(a, (h) => h.redo())
    then(b, (h) => h.draw(0, 1))
    then(a, (h) => h.undo())
    expect(b.page()).toEqual(a.page())
    expect(b.page().strokes.map((s) => [s.id, s.f])).toEqual([
      ['A:1', 0],
      ['A:2', 2],
      ['B:1', 1],
    ])
  })

  /* ⚠️ Undo is the only way left to get it back: it has gone from both pages */
  it('brings back what you drew on a layer they deleted, and not what they drew', () => {
    const { a, b, then } = pair()
    then(a, (h) => h.press({ k: 'add', name: 'mine' }))
    then(a, (h) => h.draw(1))
    then(b, (h) => h.draw(1))
    then(a, (h) => h.draw(0))
    then(b, (h) => h.press({ k: 'remove', i: 1 }))
    expect(a.page().strokes.map((s) => s.id)).toEqual(['A:2'])
    then(a, (h) => h.undo())
    expect(a.page().strokes.map((s) => [s.id, s.l])).toEqual([['A:1', 1]])
    expect(b.page()).toEqual(a.page())
  })

  it('does not put back a line they took back themselves', () => {
    const { a, b, then } = pair()
    then(b, (h) => h.draw(0))
    then(a, (h) => h.draw(0))
    then(b, (h) => h.undo())
    then(a, (h) => h.undo())
    expect(a.page().strokes).toEqual([])
    expect(b.page().strokes).toEqual([])
  })

  it('pours the same layer in again when it is redone', () => {
    const { a, b, then } = pair()
    then(a, (h) => h.press({ k: 'add', name: 'top' }))
    then(a, (h) => h.draw(1))
    then(a, (h) => h.press({ k: 'merge', i: 1, into: 0 }))
    then(a, (h) => h.undo())
    expect(b.page()).toEqual(a.page())
    expect(then(a, (h) => h.redo())).toEqual(['{"lay":{"k":"merge","i":1,"into":0}}'])
    expect(b.page()).toEqual(a.page())
    /* and with a line of theirs on it by then, the layer stays, and only yours is poured */
    then(a, (h) => h.undo())
    then(b, (h) => h.draw(1))
    then(a, (h) => h.redo())
    expect(b.page()).toEqual(a.page())
    expect(b.page().strokes.map((s) => [s.id, s.l])).toEqual([
      ['A:1', 0],
      ['B:1', 1],
    ])
  })

  /* ⚠️ a cleared page has no layer in common with the one before it, so nothing is moved into place:
     the marks go as marks, onto a page with one layer, and still before anything drawn on them */
  it('marks a guide before it sends the sketch, when what is undone is a Clear', () => {
    const { a, b, then } = pair()
    then(a, (h) => h.press({ k: 'add', name: 'sketch' }))
    for (let i = 0; i < 30; i++) then(a, (h) => h.draw(i % 2))
    then(a, (h) => h.press({ k: 'guide', i: 1, on: true }))
    const before = a.page()
    const blank = (h: Hand): Board => ({
      ...h.board,
      strokes: [],
      names: [],
      guides: [],
      ids: freshIds(),
    })
    const was = a.board
    b.board = blank(b)
    const { page, news, turn, swap } = stepTo(blank(a), was)
    expect([swap, turn, news.length]).toEqual([true, [], 31])
    expect(news[0]).toEqual({ lay: { k: 'guide', i: 1, on: true } })
    a.board = page
    then(a, (h) => h.out.push(...news.map((n) => JSON.stringify('send' in n ? { s: n.send } : n))))
    expect(a.page()).toEqual(before)
    expect([b.page().strokes, b.page().guides]).toEqual([before.strokes, [1]])
  })

  it('leaves both pages as they were when there is no room for the layer to come back', () => {
    const { a, b, then } = pair()
    for (let i = 1; i < 24; i++) then(a, (h) => h.press({ k: 'add', name: `${i}` }))
    then(a, (h) => h.draw(5))
    then(a, (h) => h.press({ k: 'remove', i: 5 }))
    then(b, (h) => h.press({ k: 'add', name: 'theirs' }))
    then(b, (h) => h.draw(23))
    const said = then(a, (h) => h.undo())
    expect(said.filter((m) => m.includes('"lay"'))).toEqual([])
    expect(b.page().strokes.find((s) => s.id === 'B:1')).toMatchObject({ l: 23, ink: true })
  })
})

/**
 * ⚠️ AND THEN EVERYTHING, IN AN ORDER NOBODY WOULD THINK OF. Each case above was found by reading;
 * this is for the ones that were not. What is left out is what has never been said to a friend: a
 * layer held still (`hold`) rewrites their lines, and undoing it can only say so about yours — and
 * for the same reason their lines on a layer you delete or pour do not come back to them. So each
 * hand here only deletes and pours what nobody else has drawn on.
 */
describe('the list a step hands back', () => {
  const line = (id: string): Stroke => ({
    t: 'brush',
    c: '#111111',
    a: 1,
    w: 0.02,
    p: [0, 0, 1, 1],
    id,
  })
  const board = (strokes: Stroke[], over: Partial<Board> = {}): Board => ({
    strokes,
    names: ['body'],
    hidden: [],
    layer: 0,
    guides: [],
    holds: {},
    poses: {},
    ids: freshIds(),
    ...over,
  })

  /* a starter is told that its pick was undone by which list the page has turned into */
  it('is the very one the step was made from, on the same page or another', () => {
    const was = board([line('me:1')])
    expect(stepTo(board([line('me:2')]), was).page.strokes).toBe(was.strokes)
    expect(stepTo(board([line('me:2')], { ids: was.ids }), was).page.strokes).toBe(was.strokes)
  })

  it('and a new one, with theirs on the end, when a friend has drawn since', () => {
    const was = board([line('me:1')])
    const theirs = line('pal:1')
    const { page } = stepTo(board([line('me:2'), theirs], { ids: was.ids }), was)
    expect(page.strokes).toEqual([...was.strokes, theirs])
    expect(was.strokes).toHaveLength(1)
  })
})

describe('any two people, any presses', () => {
  /* the same runs every time: a run that fails is a run somebody can go back to */
  const rolls = (seed: number) => () => {
    seed = (seed * 1103515245 + 12345) % 2147483648
    return seed / 2147483648
  }
  const press = (h: Hand, roll: () => number): string => {
    const { board } = h
    const layers = layerCount({ strokes: board.strokes, layers: board.names } as Drawing)
    const frames = frameCount({ strokes: board.strokes } as Drawing)
    const some = (n: number) => Math.floor(roll() * n)
    const l = some(layers)
    const f = some(Math.max(frames, 1))
    const theirs = (on: (s: Stroke) => boolean) => board.strokes.some((s) => on(s) && !isMine(s))
    const what = some(20)
    if (what < 6) {
      const on = roll() < 0.3 ? undefined : some(Math.min(frames + 1, 8))
      h.draw(l, on)
      return `draw ${l} ${on}`
    }
    const op: LayerOp | null =
      what === 6 && layers < 7
        ? { k: 'add', name: 'abcdefgh'[some(8)] }
        : what === 7 && layers > 1
          ? { k: 'move', i: l, to: (l + 1) % layers }
          : what === 8 && layers > 1 && !theirs((s) => (s.l ?? 0) === l)
            ? { k: 'remove', i: l }
            : what === 9 && layers > 1 && !theirs((s) => (s.l ?? 0) === l)
              ? { k: 'merge', i: l, into: (l + 1) % layers }
              : what === 10 && frames && frames < 9
                ? { k: 'gap', f, ...(roll() < 0.5 ? { n: 3 } : {}) }
                : what === 11 && frames && !theirs((s) => s.f === f)
                  ? { k: 'unframe', f }
                  : what === 12 || what === 13
                    ? { k: 'guide', i: l, on: !(board.guides ?? []).includes(l) }
                    : what === 14 && frames
                      ? { k: 'ticks', f, n: 1 + some(5) }
                      : null
    if (op) {
      h.press(op)
      return JSON.stringify(op)
    }
    if (what % 3) h.undo()
    else h.redo()
    return what % 3 ? 'undo' : 'redo'
  }

  it('are looking at the same page, with the same layers left out of it', () => {
    let steps = 0
    for (let run = 0; run < 300; run++) {
      const { a, b, then } = pair()
      const roll = rolls(run * 7919 + 13)
      const did: string[] = []
      for (let i = 0; i < 40; i++) {
        const who = roll() < 0.5 ? a : b
        then(who, (h) => did.push(`${who === a ? 'A' : 'B'} ${press(h, roll)}`))
        steps++
        const [x, y] = [a.page(), b.page()]
        if (JSON.stringify(x) !== JSON.stringify(y))
          expect({ run, did, page: x }).toEqual({ run, did, page: y })
      }
    }
    expect(steps).toBe(12000)
  })
})

describe('how far the reel runs', () => {
  it('is one more for a frame put in and one less for one taken out, and only before the end', () => {
    expect(endAfter(3, { k: 'gap', f: 1 })).toBe(4)
    expect(endAfter(3, { k: 'unframe', f: 2 })).toBe(2)
    /* nothing blank was being kept, or the frame is past what was */
    expect(endAfter(0, { k: 'gap', f: 0 })).toBe(0)
    expect(endAfter(3, { k: 'gap', f: 3 })).toBe(3)
    expect(endAfter(3, { k: 'unframe', f: 3 })).toBe(3)
    expect(endAfter(3, { k: 'ticks', f: 1, n: 5 })).toBe(3)
  })
})

describe('the frame you are on after a step', () => {
  it('is the one before the one that went, and otherwise the one you were on', () => {
    const gone = { k: 'unframe', f: 2 } as const
    expect([0, 1, 2, 3, 4].map((at) => standsOn(at, [gone]))).toEqual([0, 1, 1, 2, 3])
    expect(standsOn(0, [{ k: 'unframe', f: 0 }])).toBe(0)
    /* two of them, from the end back, which is the order a step says them in */
    expect(
      standsOn(3, [
        { k: 'unframe', f: 3 },
        { k: 'unframe', f: 1 },
      ]),
    ).toBe(1)
  })

  it('is the one that came back, when one did', () => {
    expect([0, 2, 5].map((at) => standsOn(at, [{ k: 'gap', f: 2 }]))).toEqual([2, 2, 2])
  })

  it('and nothing else moves you', () => {
    const rest = [
      { k: 'ticks', f: 0, n: 4 },
      { k: 'remove', i: 0 },
      { k: 'open', i: 0 },
    ] as const
    expect(standsOn(3, [...rest])).toBe(3)
  })
})
