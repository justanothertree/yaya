import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { applyLayerOp, type LayerOp } from '../draw/layerOps'
import { packKept, readDrawing, type Drawing, type Stroke } from '../draw/strokes'
import type { PartyEnvelope } from '../voice/voiceSession'

/**
 * Draw together between people who each have their own copy of it, and a page of their own.
 *
 * ⚠️ ONE COPY OF draw.ts PER PERSON, as two browsers have. Everything it holds — whether you are
 * sharing, what you asked for, what has half arrived — is in the module, so two people on one copy
 * would be one person talking to themselves. What is stood in for is the call and nothing else: a
 * message crosses as JSON and lands a hop later, in the order it was sent.
 *
 * ⚠️ EVERY LINE HAS ITS OWN COLOUR, so a page reads as a list of them, in the order they are on it.
 * The page here keeps the three rules PaintRoom keeps: a picture lands only where every line is one a
 * friend finished while it was on its way, a line said twice is on the page once, and a page with no
 * lines, no paper colour and no layers is nothing to send. That PaintRoom does keep them is asked in src/sections/PaintRoom.together.test.tsx.
 */

/** how long a message takes, each way */
const HOP = 40
type Art = Record<string, unknown>
type Call = {
  id: string
  name: string
  inCall: boolean
  /** pressed, and nothing crosses either way until it is joined */
  joining: boolean
  hear: Set<(m: PartyEnvelope) => void>
  changed: Set<() => void>
  sent: Art[]
}
let calls: Call[] = []
/** a message this says yes to never arrives */
let lost: (body: Art) => boolean = () => false
/** how much longer than a hop this one takes */
let late: (body: Art) => number = () => 0
/** how far into its 150 to 600 ms an answer goes: 0 is the soonest and 1 the latest */
let wait = 0.5

async function person(id: string, name: string) {
  const call: Call = {
    id,
    name,
    inCall: true,
    joining: false,
    hear: new Set(),
    changed: new Set(),
    sent: [],
  }
  calls.push(call)
  vi.resetModules()
  vi.doMock('../voice/voiceSession', () => ({
    myPeerId: () => (call.inCall ? id : null),
    sendParty(kind: string, body: unknown) {
      if (!call.inCall) return
      const text = JSON.stringify(body)
      call.sent.push(JSON.parse(text) as Art)
      if (call.joining || lost(JSON.parse(text) as Art)) return
      for (const to of calls)
        if (to !== call)
          setTimeout(
            () => {
              if (to.inCall && !to.joining)
                for (const fn of to.hear) fn({ from: id, name, kind, body: JSON.parse(text) })
            },
            HOP + late(JSON.parse(text) as Art),
          )
    },
    onParty(fn: (m: PartyEnvelope) => void) {
      call.hear.add(fn)
      return () => call.hear.delete(fn)
    },
    voiceSession: {
      getState: () => ({ inCall: call.inCall, joining: call.joining }),
      subscribe(fn: () => void) {
        call.changed.add(fn)
        return () => call.changed.delete(fn)
      },
    },
  }))
  const { drawParty } = await import('./draw')

  const ratio = 1 + calls.length / 10
  let strokes: Stroke[] = []
  let names: string[] = []
  let hidden: number[] = []
  let bg: string | null = null
  let fps = 8
  let undone: Stroke | null = null
  let landed = 0
  let framed: boolean | null = null
  const layer = (op: LayerOp) => {
    const tall = Math.max(names.length, 1, ...strokes.map((s) => (s.l ?? 0) + 1))
    const next = applyLayerOp({ strokes, names, hidden, layer: 0 }, op, tall)
    strokes = next.strokes
    names = next.names
    hidden = next.hidden
  }
  const wipe = () => {
    strokes = []
    names = []
    hidden = []
    bg = null
    fps = 8
  }
  drawParty.start()
  drawParty.setHandler((s) => {
    const again = strokes.some((k) => k.id === s.id)
    strokes = again ? strokes.map((k) => (k.id === s.id ? s : k)) : [...strokes, s]
  })
  drawParty.setUndoHandler((gone) => (strokes = strokes.filter((s) => s.id !== gone)))
  drawParty.setPaperHandler((c) => (bg = c))
  drawParty.setClearHandler(wipe)
  drawParty.setLayerHandler(layer)
  drawParty.setReelHandler((r) => (fps = r.fps))
  drawParty.setPictureHandler((pic) => {
    const d = readDrawing(pic.packed)
    if (!d || strokes.some((s) => !s.id || !pic.since.has(s.id))) return
    landed++
    framed = pic.framed
    strokes = [
      ...d.strokes.map((s, i) => (pic.ids[i] ? { ...s, id: pic.ids[i] } : s)),
      ...strokes.filter((s) => !pic.ids.includes(s.id)),
    ]
    names = d.layers ?? []
    hidden = pic.hidden
    bg = d.bg
    fps = pic.speed ?? d.fps ?? 8
  })
  drawParty.setPictureSource(() => {
    if (!strokes.length && !bg && names.length < 2 && !names[0]) return null
    /* what it is called and its shape are each person's own */
    const page: Drawing = { v: 1, name, ratio, bg, strokes }
    return {
      packed: { ...packKept(names.length ? { ...page, layers: names } : page), fp: fps },
      ids: strokes.map((s) => s.id),
      hidden,
      bg,
    }
  })

  return {
    drawParty,
    call,
    /** a finished line of your own, as PaintRoom's commit does it */
    draw(c: string, l = 0, points = 2) {
      const p = Array.from({ length: points * 2 }, (_, i) => (i % 50) / 100)
      const s: Stroke = { t: 'brush', c, a: 1, w: 0.01, l, p }
      s.id = drawParty.mark()
      strokes = [...strokes, s]
      drawParty.send(s)
    },
    undo(c: string) {
      const id = strokes.find((s) => s.c === c)!.id!
      undone = strokes.find((s) => s.id === id)!
      strokes = strokes.filter((s) => s.id !== id)
      drawParty.undo(id)
    },
    /** the last of those put back, which is the same line under the same name */
    redo() {
      strokes = [...strokes, undone!]
      drawParty.send(undone!)
    },
    clear() {
      wipe()
      drawParty.clear()
    },
    /** a reload, as far as the page goes */
    forget: wipe,
    lay(op: LayerOp) {
      layer(op)
      drawParty.layers(op)
    },
    paper(c: string | null) {
      bg = c
      drawParty.paper(c)
    },
    speed(n: number) {
      fps = n
      drawParty.reel(null, n)
    },
    /** in the call, and then joined a moment later, as a real one is */
    connecting(yes: boolean) {
      call.joining = yes
      for (const fn of call.changed) fn()
    },
    /** a drawing of your own off the shelf: no stroke of it is named or sent, as in PaintRoom */
    openOwn(c: string, at = fps) {
      fps = at
      strokes = [{ t: 'brush', c, a: 1, w: 0.01, p: [0, 0, 1, 1] }]
    },
    /** off the call, as Leave is */
    leave() {
      call.inCall = false
      for (const fn of call.changed) fn()
    },
    colours: () => strokes.map((s) => s.c),
    page: () => ({ lines: strokes.map((s) => `${s.c} on ${s.l ?? 0}`), names, hidden, bg, fps }),
    ids: () => strokes.map((s) => s.id),
    asked: () => call.sent.filter((b) => b.want === 1).length,
    /** how many times a friend's page has been put on this one */
    landed: () => landed,
    /** was the last of them told that somebody has said which frame to be on */
    framed: () => framed,
  }
}
type Person = Awaited<ReturnType<typeof person>>

const pass = (ms: number) => vi.advanceTimersByTime(ms)
/** the nth line's colour */
const nth = (n: number) => `#${(n + 1).toString(16).padStart(6, '0')}`
/** longer than anything here waits for */
const LONG = 30_000

/** a page as a friend on the old code sends it, which says nothing of who it is for or what it is */
const oldPage = (bg: string, lines: string[] = []): Art => {
  const strokes = lines.map((c): Stroke => ({ t: 'brush', c, a: 1, w: 0.01, p: [0, 0, 0.1, 0.1] }))
  const pic = JSON.stringify(packKept({ v: 1, name: 'x', ratio: 1, bg, strokes }))
  return { pic, i: 0, of: 1, ids: lines.map(() => 'me:5'), hid: [] }
}
const comes = (to: Person, body: Art, from = 'cy') => {
  for (const fn of to.call.hear) fn({ from, name: from, kind: 'art', body })
}

let ann: Person
let bo: Person

beforeEach(async () => {
  vi.useFakeTimers()
  vi.spyOn(Math, 'random').mockImplementation(() => wait)
  calls = []
  lost = () => false
  late = () => 0
  wait = 0.5
  ann = await person('ann', 'Ann')
  bo = await person('bo', 'Bo')
})
afterEach(() => {
  for (const c of calls) {
    c.inCall = false
    for (const fn of c.changed) fn()
  }
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('turning Draw together on', () => {
  it('asks for the picture a friend already has, and it lands with its names', () => {
    ann.drawParty.setOn(true)
    ann.draw(nth(0))
    ann.lay({ k: 'add', name: 'hat' })
    ann.draw(nth(1), 1)
    ann.lay({ k: 'hide', i: 1, on: true })
    ann.paper('#abcdef')
    pass(1000)

    bo.drawParty.setOn(true)
    expect(bo.asked()).toBe(1)
    pass(1000)
    expect(bo.page()).toEqual(ann.page())
    expect(bo.page()).toMatchObject({ names: ['', 'hat'], hidden: [1], bg: '#abcdef' })
    expect(bo.asked()).toBe(1)

    /* ⚠️ by the names Ann calls them: without those, what she does to a line that was there
       before Bo came does nothing on Bo's page */
    expect(bo.ids()).toEqual(ann.ids().map((id) => id!.replace('me:', 'ann:')))
    ann.undo(nth(0))
    pass(HOP)
    expect(bo.colours()).toEqual([nth(1)])
  })

  it('carries a hidden layer however far up it is', () => {
    ann.drawParty.setOn(true)
    ann.draw(nth(0), 14)
    ann.lay({ k: 'hide', i: 14, on: true })
    pass(1000)
    bo.drawParty.setOn(true)
    pass(1000)
    expect(bo.page().hidden).toEqual([14])
  })

  it('asks for nothing with a line or a paper colour on the page, and keeps what is there', () => {
    ann.drawParty.setOn(true)
    ann.draw(nth(0))
    pass(1000)
    bo.draw(nth(9))
    bo.drawParty.setOn(true)
    pass(LONG)
    expect(bo.asked()).toBe(0)
    expect(bo.colours()).toEqual([nth(9)])

    bo.drawParty.setOn(false)
    bo.clear()
    bo.paper('#123456')
    bo.drawParty.setOn(true)
    pass(LONG)
    expect(bo.asked()).toBe(0)
    expect(bo.page()).toMatchObject({ lines: [], bg: '#123456' })
  })

  it('asks eight times when nobody has anything, then stops', () => {
    bo.drawParty.setOn(true)
    pass(LONG)
    expect(bo.asked()).toBe(8)
    /* and once it is on, turning it on again is nothing */
    bo.drawParty.setOn(true)
    pass(LONG)
    expect(bo.asked()).toBe(8)
  })

  it('refuses a picture it did not ask for', () => {
    ann.drawParty.setOn(true)
    bo.drawParty.setOn(true)
    pass(LONG)
    const pic = JSON.stringify({
      v: 4,
      n: 'x',
      r: 1,
      b: 0,
      s: [[0, 'aaaaaa', 100, 10, 0, 0, 1, 1]],
    })
    for (const fn of bo.call.hear)
      fn({ from: 'ann', name: 'Ann', kind: 'art', body: { pic, i: 0, of: 1, ids: [], hid: [] } })
    expect(bo.colours()).toEqual([])
  })

  it('turned off halfway through a big picture leaves the page alone, and on again gets it', () => {
    for (let n = 0; n < 300; n++) ann.draw(nth(n), 0, 60)
    ann.drawParty.setOn(true)
    let chunk = 0
    lost = (b) => typeof b.pic === 'string' && chunk++ > 0
    bo.drawParty.setOn(true)
    pass(1000)
    expect(chunk).toBeGreaterThan(1)
    expect(bo.colours()).toEqual([])
    bo.drawParty.setOn(false)
    pass(1000)
    expect(bo.colours()).toEqual([])

    lost = () => false
    bo.drawParty.setOn(true)
    pass(1000)
    expect(bo.colours()).toEqual(ann.colours())
  })
})

/**
 * ⚠️ A FRIEND DOES NOT STOP DRAWING WHILE THEIR PICTURE IS ON ITS WAY. The first line they finished
 * in that time landed on the blank page, which was then not blank, so the picture was refused: one
 * line, and no drawing.
 */
describe('a friend who is drawing while the picture is on its way', () => {
  it.each([0, 0.5, 0.999])('ends with the whole picture, answered at %s of the wait', (at) => {
    wait = at
    ann.drawParty.setOn(true)
    for (let n = 0; n < 5; n++) ann.draw(nth(n))
    pass(1000)
    bo.drawParty.setOn(true)
    for (let n = 5; n < 45; n++) {
      pass(70)
      ann.draw(nth(n))
    }
    pass(HOP)
    expect(ann.colours()).toHaveLength(45)
    expect(bo.colours()).toEqual(ann.colours())
    expect(bo.ids()).toEqual(ann.ids().map((id) => id!.replace('me:', 'ann:')))
  })

  it('and with the one line finished at any moment of it', () => {
    ann.drawParty.setOn(true)
    ann.draw(nth(0))
    pass(1000)
    for (let t = 0; t <= 800; t += 20) {
      bo.drawParty.setOn(true)
      pass(t)
      ann.draw(nth(100 + t))
      pass(LONG)
      expect(bo.colours(), `${t} ms in`).toEqual(ann.colours())
      bo.drawParty.setOn(false)
      bo.clear()
    }
  })

  it('has what they took back, cleared, moved and repainted in that time as they have it', () => {
    const did: Record<string, () => void> = {
      'an old line taken back': () => ann.undo(nth(0)),
      'a new line taken back': () => (ann.draw(nth(7)), ann.undo(nth(7))),
      'an old line taken back and put back': () => (ann.undo(nth(1)), ann.redo()),
      'a new line taken back and put back': () => (ann.draw(nth(7)), ann.undo(nth(7)), ann.redo()),
      'a line, a clear, a line': () => (ann.draw(nth(7)), ann.clear(), ann.draw(nth(8))),
      'a line, and its layer deleted': () => (ann.draw(nth(7), 1), ann.lay({ k: 'remove', i: 1 })),
      'two layers swapped': () => (ann.draw(nth(7)), ann.lay({ k: 'move', i: 0, to: 1 })),
      'a layer added': () => (ann.draw(nth(7)), ann.lay({ k: 'add', name: 'new' })),
      'a new paper': () => (ann.draw(nth(7)), ann.paper('#00ff00')),
    }
    for (const [what, act] of Object.entries(did))
      for (let t = 0; t <= 600; t += 60) {
        ann.drawParty.setOn(true)
        ann.clear()
        ann.draw(nth(0))
        ann.draw(nth(1), 1)
        pass(2000)
        bo.drawParty.setOn(true)
        pass(t)
        act()
        pass(LONG)
        expect(bo.page(), `${what}, ${t} ms in`).toEqual(ann.page())
        bo.drawParty.setOn(false)
        bo.clear()
      }
  })

  it('has what you changed yourself in that time as they have it', () => {
    const did: Record<string, () => void> = {
      'a line of yours taken back': () => (bo.draw(nth(7)), bo.undo(nth(7))),
      'a new layer': () => bo.lay({ k: 'add', name: 'wing' }),
      'a paper': () => bo.paper('#123456'),
      'a clear': () => bo.clear(),
    }
    for (const [what, act] of Object.entries(did))
      for (let t = 0; t <= 600; t += 20) {
        ann.drawParty.setOn(true)
        ann.clear()
        ann.draw(nth(0))
        ann.lay({ k: 'add', name: 'hat' })
        pass(2000)
        bo.drawParty.setOn(true)
        pass(t)
        act()
        pass(LONG)
        expect(bo.page(), `${what}, ${t} ms in`).toEqual(ann.page())
        bo.drawParty.setOn(false)
        bo.clear()
      }
  })

  it('comes when you draw a line in that time and take it back, however long you kept it', () => {
    for (const kept of [50, 400, 1600, 5000])
      for (let t = 0; t <= 600; t += 60) {
        ann.drawParty.setOn(true)
        ann.draw(nth(0))
        pass(2000)
        bo.drawParty.setOn(true)
        pass(t)
        bo.draw(nth(7))
        pass(kept)
        expect(bo.colours().at(-1)).toBe(nth(7))
        ann.draw(nth(8))
        bo.undo(nth(7))
        pass(LONG)
        expect(bo.page(), `${t} ms in, for ${kept}`).toEqual(ann.page())
        for (const p of [ann, bo]) p.drawParty.setOn(false)
        for (const p of [ann, bo]) p.clear()
        pass(1000)
      }
  })

  it('has what a third person changed just before, though the one who answers had not heard', async () => {
    const cy = await person('cy', 'Cy')
    const did: Record<string, () => void> = {
      'a new layer': () => cy.lay({ k: 'add', name: 'wing' }),
      'a line taken back': () => cy.undo(nth(1)),
      'a paper': () => cy.paper('#123456'),
      'a clear, and a line': () => (cy.clear(), cy.draw(nth(2))),
    }
    /* Ann answers sooner than Cy every time, and once they both do in the same instant */
    for (const first of [0.1, 0.5])
      for (const [what, act] of Object.entries(did))
        for (let t = 0; t <= 600; t += 20) {
          let k = 0
          vi.spyOn(Math, 'random').mockImplementation(() => [first, 0.5][k++ % 2])
          ann.drawParty.setOn(true)
          cy.drawParty.setOn(true)
          ann.draw(nth(0))
          cy.draw(nth(1))
          pass(2000)
          k = 0
          bo.drawParty.setOn(true)
          pass(t)
          act()
          pass(LONG)
          expect(bo.page(), `${what}, ${t} ms in`).toEqual(ann.page())
          for (const p of [ann, bo, cy]) p.drawParty.setOn(false)
          for (const p of [ann, bo, cy]) p.clear()
          pass(1000)
        }
  })

  /**
   * ⚠️ THE SECOND ANSWER TO AN ASK THAT WAS GIVEN UP ON. Ann and Cy can both answer, and far enough away
   * that neither hears the other in time. Ann's answer is let go because Bo picked a paper, and Cy's,
   * which has not heard of it either, lands just after Bo has asked again.
   */
  it('and is not put back by the other answer to an ask it has given up on', async () => {
    const cy = await person('cy', 'Cy')
    late = () => 160
    for (let t = 340; t <= 700; t += 10) {
      let k = 0
      vi.spyOn(Math, 'random').mockImplementation(() => [0, 0.4][k++ % 2])
      ann.drawParty.setOn(true)
      cy.drawParty.setOn(true)
      ann.draw(nth(0))
      pass(4000)
      k = 0
      bo.drawParty.setOn(true)
      pass(t)
      bo.paper('#123456')
      pass(LONG)
      for (const p of [ann, bo, cy])
        expect(p.page(), `${t} ms in`).toMatchObject({ lines: [`${nth(0)} on 0`], bg: '#123456' })
      for (const p of [ann, bo, cy]) p.drawParty.setOn(false)
      for (const p of [ann, bo, cy]) p.clear()
      pass(2000)
    }
  })

  /**
   * ⚠️ SOMEBODY ELSE'S ANSWER, sent before yours was heard. It was taken for an old friend's, which says
   * nobody's name, and the last line anybody had finished before you came was never on your page.
   */
  it('and is not the answer to somebody else, however long after the ask it comes', () => {
    bo.drawParty.setOn(true)
    pass(400)
    const d: Drawing = { v: 1, name: 'x', ratio: 1, bg: null, strokes: [] }
    const art = (c: string, q?: unknown) => {
      const strokes: Stroke[] = [{ t: 'brush', c, a: 1, w: 0.01, p: [0, 0, 1, 1] }]
      const body = {
        pic: JSON.stringify(packKept({ ...d, strokes })),
        i: 0,
        of: 1,
        ids: ['me:1'],
        hid: [],
        q,
      }
      for (const fn of bo.call.hear) fn({ from: 'cy', name: 'Cy', kind: 'art', body })
    }
    const last = bo.call.sent.filter((b) => b.want === 1).at(-1)!.q as number
    for (const q of [{ dee: last }, {}, { bo: last - 1 }, { bo: `${last}` }, [last]]) art(nth(1), q)
    expect(bo.colours()).toEqual([])
    art(nth(2), { dee: 1, bo: last })
    expect(bo.colours()).toEqual([nth(2)])
  })

  /* the clock is what asks are numbered by, and a computer may put it right at any moment */
  it('and comes when the clock has gone back while a line of yours was there', () => {
    ann.drawParty.setOn(true)
    ann.draw(nth(0))
    pass(1000)
    bo.draw(nth(1))
    bo.drawParty.setOn(true)
    pass(200)
    vi.setSystemTime(Date.now() - 86_400_000)
    bo.undo(nth(1))
    pass(LONG)
    expect(bo.colours()).toEqual([nth(0)])
  })

  /* two people arrive at once, and one answer does for both, whatever their clocks say */
  it('and one answer does for two who ask together', async () => {
    const cy = await person('cy', 'Cy')
    ann.drawParty.setOn(true)
    ann.draw(nth(0))
    pass(1000)
    bo.drawParty.setOn(true)
    pass(20)
    vi.setSystemTime(Date.now() - 86_400_000)
    cy.drawParty.setOn(true)
    pass(LONG)
    for (const p of [bo, cy]) {
      expect(p.colours()).toEqual([nth(0)])
      expect(p.asked()).toBe(1)
    }
    expect(ann.call.sent.filter((b) => 'pic' in b)).toHaveLength(1)
  })

  it('and asks no more than once when it is the one who answers who changed it', () => {
    ann.drawParty.setOn(true)
    ann.draw(nth(0))
    pass(1000)
    bo.drawParty.setOn(true)
    pass(200)
    ann.paper('#123456')
    ann.undo(nth(0))
    ann.redo()
    pass(LONG)
    expect(bo.page()).toEqual(ann.page())
    expect(bo.asked()).toBe(1)
  })

  it('and still gets it from two people who never stop changing things', async () => {
    const cy = await person('cy', 'Cy')
    ann.drawParty.setOn(true)
    cy.drawParty.setOn(true)
    ann.draw(nth(0))
    pass(1000)
    bo.drawParty.setOn(true)
    for (let n = 0; n < 50; n++) {
      pass(50)
      ann.paper(nth(100 + n))
      cy.paper(nth(200 + n))
    }
    expect(bo.colours()).toEqual([nth(0)])
    expect(bo.asked()).toBeLessThan(7)
  })

  it('is answered once, when two people could, and never with half of each', async () => {
    const cy = await person('cy', 'Cy')
    /* the same size on the wire, and not the same picture */
    for (let n = 0; n < 300; n++) {
      ann.draw(nth(n), 0, 60)
      cy.draw(nth(5000 + n), 0, 60)
    }
    ann.drawParty.setOn(true)
    cy.drawParty.setOn(true)
    pass(1000)
    const sent = (p: Person) => p.call.sent.filter((b) => 'pic' in b).length
    /* one of them well before the other */
    const waits = [0.1, 0.9]
    vi.spyOn(Math, 'random').mockImplementation(() => waits[0])
    bo.drawParty.setOn(true)
    pass(HOP - 1)
    let k = 0
    vi.spyOn(Math, 'random').mockImplementation(() => waits[k++ % 2])
    pass(2000)
    expect([sent(ann) > 0, sent(cy) > 0]).toEqual([true, false])
    expect(bo.colours()).toEqual(ann.colours())
    /* and both in the same instant, which neither can hear in time */
    bo.drawParty.setOn(false)
    bo.clear()
    vi.spyOn(Math, 'random').mockImplementation(() => 0.5)
    late = (b) => (typeof b.pic === 'string' ? Number(b.i) * 10 : 0)
    pass(1000)
    bo.drawParty.setOn(true)
    pass(2000)
    expect(sent(cy)).toBeGreaterThan(1)
    expect(bo.colours()).toEqual(ann.colours())
  })

  it('and not with the second half of one that was on its way to somebody else', async () => {
    const cy = await person('cy', 'Cy')
    for (let n = 0; n < 300; n++) ann.draw(nth(n), 0, 60)
    ann.drawParty.setOn(true)
    late = (b) => (typeof b.pic === 'string' ? Number(b.i) * 100 : 0)
    pass(1000)
    cy.drawParty.setOn(true)
    pass(HOP + 375 + HOP + 50)
    /* the first piece has gone by, and Ann takes a line back before she answers Bo */
    bo.drawParty.setOn(true)
    pass(200)
    ann.undo(nth(0))
    pass(LONG)
    for (const p of [bo, cy]) expect(p.colours()).toEqual(ann.colours())
  })

  it('has everybody’s lines once each, with three people drawing', async () => {
    const cy = await person('cy', 'Cy')
    for (const at of [0, 0.5, 0.999]) {
      wait = at
      ann.drawParty.setOn(true)
      cy.drawParty.setOn(true)
      ann.draw(nth(0))
      cy.draw(nth(1))
      cy.draw(nth(2))
      pass(2000)
      bo.drawParty.setOn(true)
      for (let n = 10; n < 40; n++) {
        pass(35)
        ;(n % 2 ? ann : cy).draw(nth(n))
        /* one that was there before Bo came, and one from a moment ago */
        if (n === 20) cy.undo(nth(1))
        if (n === 22) cy.undo(nth(22))
      }
      pass(LONG)
      expect(ann.colours()).toHaveLength(31)
      expect([...bo.colours()].sort()).toEqual([...ann.colours()].sort())
      expect(new Set(bo.ids()).size).toBe(31)
      for (const p of [ann, bo, cy]) p.drawParty.setOn(false)
      for (const p of [ann, bo, cy]) p.clear()
      pass(1000)
    }
  })

  it('does not bring back what one of them drew before another of them cleared the page', async () => {
    const cy = await person('cy', 'Cy')
    ann.drawParty.setOn(true)
    cy.drawParty.setOn(true)
    ann.draw(nth(0))
    pass(1000)
    bo.drawParty.setOn(true)
    pass(50)
    cy.draw(nth(1))
    pass(50)
    ann.clear()
    ann.draw(nth(2))
    pass(LONG)
    expect(cy.colours()).toEqual([nth(2)])
    expect(bo.colours()).toEqual([nth(2)])
  })

  it('gets the drawing from the one who has it, not from somebody still waiting for it', async () => {
    const cy = await person('cy', 'Cy')
    ann.drawParty.setOn(true)
    ann.draw(nth(0))
    pass(1000)
    /* Cy's answers are lost, so Cy is left with the one line Ann finishes next, and still asking */
    lost = (b) => typeof b.pic === 'string'
    cy.drawParty.setOn(true)
    pass(100)
    ann.draw(nth(1))
    pass(HOP)
    expect(cy.colours()).toEqual([nth(1)])
    const before = cy.call.sent.length
    bo.drawParty.setOn(true)
    pass(700)
    expect(cy.call.sent.slice(before).filter((b) => 'pic' in b)).toEqual([])
    lost = () => false
    pass(LONG)
    for (const p of [bo, cy]) expect(p.colours()).toEqual(ann.colours())
  })

  it('shows the lines as they come when no picture does', () => {
    lost = (b) => typeof b.pic === 'string'
    ann.drawParty.setOn(true)
    ann.draw(nth(0))
    pass(1000)
    bo.drawParty.setOn(true)
    pass(200)
    ann.draw(nth(1))
    ann.clear()
    ann.draw(nth(2))
    ann.lay({ k: 'add' })
    ann.draw(nth(3), 1)
    ann.lay({ k: 'move', i: 0, to: 1 })
    pass(3000)
    expect(bo.page()).toEqual(ann.page())
  })

  it('and when a picture starts to arrive and never finishes, and stops asking for it', () => {
    for (let n = 0; n < 300; n++) ann.draw(nth(n), 0, 60)
    ann.drawParty.setOn(true)
    lost = (b) => typeof b.pic === 'string' && b.i === 1
    bo.drawParty.setOn(true)
    for (let n = 500; n < 510; n++) {
      pass(100)
      ann.draw(nth(n))
    }
    pass(60_000)
    expect(bo.colours()).toEqual(ann.colours().slice(-10))
    const asked = bo.asked()
    expect(asked).toBeLessThan(10)
    pass(60_000)
    expect(bo.asked()).toBe(asked)
  })

  it('but has all of it when a piece is lost on the way, or they come slowly', () => {
    for (let n = 0; n < 600; n++) ann.draw(nth(n), 0, 60)
    ann.drawParty.setOn(true)
    for (const gone of [0, 1, 2]) {
      let once = true
      lost = (b) => typeof b.pic === 'string' && b.i === gone && once && !(once = false)
      bo.drawParty.setOn(true)
      pass(15_000)
      expect(once).toBe(false)
      expect(bo.colours(), `piece ${gone} lost`).toEqual(ann.colours())
      bo.drawParty.setOn(false)
      bo.clear()
    }
    /* the last of these is longer after the ask than an ask is good for */
    lost = () => false
    late = (b) => (typeof b.pic === 'string' ? Number(b.i) * 4500 : 0)
    bo.drawParty.setOn(true)
    pass(40_000)
    const pieces = ann.call.sent.filter((b) => 'pic' in b).map((b) => Number(b.of))
    expect(Math.max(...pieces) * 4500).toBeGreaterThan(12_000)
    expect(bo.colours()).toEqual(ann.colours())
  })

  /* somebody else asks, so a friend answers again, while a piece of the first answer is missing */
  it('and never two answers put together', async () => {
    const cy = await person('cy', 'Cy')
    for (let n = 0; n < 600; n++) ann.draw(nth(n), 0, 60)
    ann.drawParty.setOn(true)
    pass(1000)
    let once = true
    lost = (b) => typeof b.pic === 'string' && b.i === 1 && once && !(once = false)
    bo.drawParty.setOn(true)
    pass(900)
    expect(once).toBe(false)
    lost = () => false
    ann.undo(nth(5))
    ann.draw(nth(900))
    pass(100)
    cy.drawParty.setOn(true)
    pass(LONG)
    const hers = ann.ids().map((id) => id!.replace('me:', 'ann:'))
    for (const p of [bo, cy]) {
      expect(p.colours()).toEqual(ann.colours())
      expect(p.ids()).toEqual(hers)
    }
  })

  it('and a paper they put down while nothing has answered is not taken for yours', () => {
    lost = (b) => typeof b.pic === 'string'
    ann.drawParty.setOn(true)
    ann.draw(nth(0))
    pass(1000)
    bo.drawParty.setOn(true)
    pass(1000)
    ann.paper('#00ff00')
    pass(100)
    expect(bo.page()).toMatchObject({ lines: [], bg: '#00ff00' })
    lost = () => false
    pass(LONG)
    expect(bo.page()).toEqual(ann.page())
  })

  it('shows a first line, layer and paper at once when both pages started blank', () => {
    ann.drawParty.setOn(true)
    bo.drawParty.setOn(true)
    for (const t of [200, 1700, 3000]) {
      pass(t)
      ann.lay({ k: 'add', name: `at ${t}` })
      ann.paper(nth(t + 1))
      ann.draw(nth(t))
      pass(HOP)
      expect(bo.page()).toEqual(ann.page())
    }
    pass(LONG)
    expect(bo.page()).toEqual(ann.page())
  })

  it('and both adding layers to it end with them in one order', () => {
    for (const gap of [50, 500, 1500]) {
      ann.drawParty.setOn(true)
      bo.drawParty.setOn(true)
      pass(100)
      ann.lay({ k: 'add', name: 'body' })
      pass(gap)
      bo.lay({ k: 'add', name: 'wing' })
      pass(LONG)
      expect(bo.page().names, `${gap} ms apart`).toEqual(ann.page().names)
      for (const p of [ann, bo]) p.drawParty.setOn(false)
      for (const p of [ann, bo]) p.clear()
    }
  })
})

describe('a page that is yours stays yours', () => {
  /** Bo waiting for a picture that is lost, with two lines Ann has finished since */
  const waiting = () => {
    lost = (b) => typeof b.pic === 'string'
    ann.drawParty.setOn(true)
    ann.draw(nth(0))
    pass(1000)
    bo.drawParty.setOn(true)
    pass(100)
    ann.draw(nth(1))
    ann.draw(nth(2))
    pass(HOP)
    expect(bo.colours()).toEqual([nth(1), nth(2)])
  }

  it('when you draw on it before the picture comes, and nothing more is asked for', () => {
    waiting()
    lost = () => false
    bo.draw(nth(50))
    const asked = bo.asked()
    pass(LONG)
    expect(bo.colours()).toEqual([nth(1), nth(2), nth(50)])
    expect(bo.asked()).toBe(asked)
  })

  it('when you open a drawing of your own on it', () => {
    waiting()
    lost = () => false
    bo.openOwn(nth(60))
    ann.draw(nth(3))
    pass(LONG)
    expect(bo.colours()).toEqual([nth(60), nth(3)])
  })

  it('and lines from an earlier time together are yours to bring, not a page still waiting', () => {
    waiting()
    lost = () => false
    bo.drawParty.setOn(false)
    const asked = bo.asked()
    bo.drawParty.setOn(true)
    pass(LONG)
    expect(bo.asked()).toBe(asked)
    expect(bo.colours()).toEqual([nth(1), nth(2)])
  })

  it('and your own lines come back from a friend as yours, and the next one is called something else', async () => {
    ann.drawParty.setOn(true)
    bo.drawParty.setOn(true)
    pass(100)
    bo.draw(nth(1))
    bo.draw(nth(2))
    pass(100)
    ann.draw(nth(3))
    pass(1000)
    /* Bo's tab is reloaded: a blank page, and a module that remembers nothing */
    bo.leave()
    wait = 0.7
    const again = await person('bo', 'Bo')
    again.drawParty.setOn(true)
    pass(2000)
    expect(again.ids()).toEqual([...bo.ids().slice(0, 2), ann.ids()[2]!.replace('me:', 'ann:')])
    /* Ann can recolour one of them there */
    ann.lay({ k: 'style', ids: [ann.ids()[1]!], c: '#ffffff' })
    pass(HOP)
    expect(again.colours()).toEqual([nth(1), '#ffffff', nth(3)])
    again.draw(nth(4))
    pass(HOP)
    again.undo(nth(4))
    pass(HOP)
    expect(ann.colours()).toEqual([nth(1), '#ffffff', nth(3)])
    expect(again.colours()).toEqual(ann.colours())
  })

  /* ⚠️ on a real call Bo is called what Bo was called before the reload, so a line numbered from one
     again had the name of an old one, and taking it back took that off both pages for good */
  it('and a line drawn and taken back at once after a reload is that line and not an old one', async () => {
    ann.drawParty.setOn(true)
    bo.drawParty.setOn(true)
    pass(100)
    bo.draw(nth(1))
    bo.draw(nth(2))
    /* long enough for Ann to have been sent them as a drawing too */
    pass(4000)
    bo.leave()
    wait = 0.7
    const again = await person('bo', 'Bo')
    again.drawParty.setOn(true)
    again.draw(nth(3))
    pass(50)
    again.undo(nth(3))
    pass(LONG)
    expect(ann.colours()).toEqual([nth(1), nth(2)])
    expect(again.colours()).toEqual(ann.colours())
  })

  it('and junk where the names and hidden layers should be is not', () => {
    bo.drawParty.setOn(true)
    pass(200)
    const ids = [7, null, 'x'.repeat(99), {}]
    const strokes = ids.map(
      (_, n): Stroke => ({ t: 'brush', c: nth(n), a: 1, w: 0.01, p: [0, 0, 1, 1] }),
    )
    const pic = JSON.stringify(packKept({ v: 1, name: 'x', ratio: 1, bg: null, strokes }))
    const body = { pic, i: 0, of: 1, ids, hid: [3, 3, -1, 99, 'a', 3], q: 'bo' }
    for (const fn of bo.call.hear) fn({ from: 'ann', name: 'Ann', kind: 'art', body })
    expect(bo.colours()).toHaveLength(4)
    expect(bo.ids().some((id) => id!.startsWith('me:') || id!.length > 60)).toBe(false)
    expect(bo.page().hidden).toEqual([3])
  })

  /* ⚠️ only a number can be sent. Called by anything else, every one of them went out as line 0, and
     each took the place of the one before it on the other page */
  it('and lines that had no name are theirs to take back after a reload', async () => {
    ann.openOwn(nth(70))
    ann.drawParty.setOn(true)
    ann.draw(nth(71))
    pass(1000)
    bo.drawParty.setOn(true)
    pass(1000)
    expect(bo.colours()).toEqual([nth(70), nth(71)])
    ann.leave()
    wait = 0.7
    const again = await person('ann', 'Ann')
    again.drawParty.setOn(true)
    pass(2000)
    expect(again.colours()).toEqual([nth(70), nth(71)])
    expect(again.ids().map((id) => id!.replace('me:', 'ann:'))).toEqual(bo.ids())
    again.undo(nth(70))
    pass(HOP)
    expect(bo.colours()).toEqual([nth(71)])
    again.redo()
    pass(HOP)
    expect(bo.ids()).toEqual(again.ids().map((id) => id!.replace('me:', 'ann:')))
  })

  it('and a line out of a friend’s gallery arrives as theirs, though it has no name there', () => {
    ann.openOwn(nth(70))
    ann.drawParty.setOn(true)
    ann.draw(nth(71))
    pass(1000)
    bo.drawParty.setOn(true)
    pass(1000)
    expect(bo.colours()).toEqual([nth(70), nth(71)])
    expect(bo.ids().every((id) => id?.startsWith('ann:'))).toBe(true)
  })
})

/**
 * ⚠️ AN ORDINARY START TO A CALL. Nobody has a drawing yet. Ann turns it on and picks a paper, or sets
 * out her layers, and Bo turns it on after that and draws the first line. He never heard of what she set
 * up, and his page was the one with something to send: hers went, and nothing said so.
 */
describe('a page set up before anybody else is there', () => {
  /* when Ann sets it up, when Bo turns it on, and when he draws, in seconds after she turned it on */
  const TIMES = [
    [0.1, 0.3, 0.5],
    [0.5, 1, 1.4],
    [2, 3, 4],
    [2, 5, 8],
    [1, 1.5, 8.5],
    [6, 8, 9.5],
    [6, 10, 13],
  ]
  const start = (set: () => void, [at, joins, draws]: number[]) => {
    ann.drawParty.setOn(true)
    pass(at * 1000)
    set()
    pass((joins - at) * 1000)
    bo.drawParty.setOn(true)
    pass((draws - joins) * 1000)
    bo.draw(nth(1))
    pass(LONG)
  }

  it.each(TIMES)('keeps its paper: set at %s, joined at %s, drawn on at %s', (...times) => {
    start(() => ann.paper('#abcdef'), times)
    expect(ann.page()).toMatchObject({ bg: '#abcdef', lines: [`${nth(1)} on 0`] })
  })

  it.each(TIMES)('keeps its layers: set at %s, joined at %s, drawn on at %s', (...times) => {
    start(() => {
      ann.lay({ k: 'name', i: 0, name: 'body' })
      ann.lay({ k: 'add', name: 'hat' })
    }, times)
    expect(ann.page()).toMatchObject({ names: ['body', 'hat'], lines: [`${nth(1)} on 0`] })
  })

  it('and when somebody heard the last of what was done to it and not the first', () => {
    ann.drawParty.setOn(true)
    pass(500)
    ann.lay({ k: 'add', name: 'hat' })
    pass(500)
    bo.drawParty.setOn(true)
    pass(100)
    ann.paper('#abcdef')
    pass(100)
    bo.draw(nth(1))
    pass(LONG)
    expect(ann.page()).toMatchObject({
      bg: '#abcdef',
      names: ['', 'hat'],
      lines: [`${nth(1)} on 0`],
    })
  })

  /* ⚠️ but it is not a drawing, and does not keep one away. Choosing a paper, or only trying a layer and
     taking it back, left you with a blank page for good while your friend looked at their drawing */
  it.each([
    ['a paper', () => ann.paper('#abcdef')],
    ['a paper and then none', () => (ann.paper('#abcdef'), ann.paper(null))],
    ['a layer', () => ann.lay({ k: 'add', name: 'hat' })],
    [
      'a layer and then not',
      () => (ann.lay({ k: 'add', name: 'hat' }), ann.lay({ k: 'remove', i: 1 })),
    ],
    [
      'a layer switched off and on',
      () => (ann.lay({ k: 'hide', i: 0, on: true }), ann.lay({ k: 'hide', i: 0, on: false })),
    ],
  ])('gives way to the drawing a friend brings: %s', (_what, set) => {
    ann.drawParty.setOn(true)
    pass(1000)
    set()
    pass(2000)
    bo.openOwn(nth(1))
    bo.drawParty.setOn(true)
    pass(1000)
    bo.draw(nth(2))
    pass(LONG)
    expect(ann.page()).toEqual(bo.page())
    expect(ann.colours()).toEqual([nth(1), nth(2)])
  })

  /* the one they were sent counts like the one they brought */
  it('and to one a friend has only just been sent', async () => {
    const dee = await person('dee', 'Dee')
    dee.openOwn(nth(1))
    ann.drawParty.setOn(true)
    pass(100)
    ann.paper('#abcdef')
    pass(3500)
    bo.drawParty.setOn(true)
    pass(1000)
    /* nor did Bo ever get Ann's, which goes as far back */
    lost = (body) => 'w' in body
    /* Ann has just asked and Bo has not */
    dee.drawParty.setOn(true)
    pass(1100)
    dee.leave()
    expect([ann.colours(), bo.colours()]).toEqual([[], [nth(1)]])
    pass(LONG)
    expect(ann.colours()).toEqual([nth(1)])
  })

  /* ⚠️ a page with a paper on it and no line was the answer, and ended the asking */
  it('and what was sent of it to somebody does not keep a drawing from them', async () => {
    const dee = await person('dee', 'Dee')
    ann.drawParty.setOn(true)
    pass(500)
    ann.paper('#abcdef')
    pass(500)
    bo.drawParty.setOn(true)
    pass(3000)
    expect(bo.page().bg).toBe('#abcdef')
    dee.openOwn(nth(1))
    dee.drawParty.setOn(true)
    pass(LONG)
    expect(bo.page()).toEqual(dee.page())
    expect(ann.page()).toEqual(dee.page())
  })

  /* ⚠️ with a line of the drawing's on it, it looked like the drawing */
  it('nor does it with a line on it that was finished since', async () => {
    const dee = await person('dee', 'Dee')
    dee.openOwn(nth(1))
    ann.drawParty.setOn(true)
    pass(1000)
    ann.paper('#abcdef')
    pass(4000)
    bo.drawParty.setOn(true)
    pass(150)
    dee.drawParty.setOn(true)
    pass(50)
    dee.draw(nth(2))
    pass(LONG)
    expect(dee.colours()).toEqual([nth(1), nth(2)])
    expect(bo.page()).toEqual(dee.page())
    expect(ann.page()).toEqual(dee.page())
  })

  /* ⚠️ a reload in the first second or two. What you had drawn was on your friend's page and nowhere else, and
     as they were waiting themselves they did not send it */
  it('and your own lines come back from a friend who is still waiting', () => {
    ann.drawParty.setOn(true)
    bo.drawParty.setOn(true)
    pass(200)
    bo.draw(nth(1))
    bo.draw(nth(2))
    /* before she asks again, which he would answer */
    pass(1000)
    bo.drawParty.setOn(false)
    bo.forget()
    pass(1000)
    bo.drawParty.setOn(true)
    pass(LONG)
    expect(bo.colours()).toEqual([nth(1), nth(2)])
    expect(bo.ids().every((id) => id?.startsWith('me:'))).toBe(true)
  })

  it('and a line of your own is yours, whatever a friend has called by its name', async () => {
    const dee = await person('dee', 'Dee')
    bo.drawParty.setOn(true)
    pass(300)
    const next = Number(bo.drawParty.mark().slice(3)) + 1
    const pic = JSON.stringify(packKept({ v: 1, name: 'x', ratio: 1, bg: null, strokes: [] }))
    const q = { bo: bo.call.sent.find((b) => b.want === 1)!.q }
    const body = { pic, i: 0, of: 1, ids: [`bo:${next}`], hid: [], q, w: 1 }
    for (const fn of bo.call.hear) fn({ from: 'dee', name: 'Dee', kind: 'art', body })
    bo.draw(nth(1))
    dee.openOwn(nth(2))
    dee.drawParty.setOn(true)
    pass(LONG)
    expect(bo.colours()).toEqual([nth(1)])
  })

  it('and comes after a line of your own that you took back', () => {
    ann.drawParty.setOn(true)
    pass(500)
    ann.paper('#abcdef')
    pass(500)
    bo.drawParty.setOn(true)
    pass(1000)
    bo.draw(nth(1))
    pass(1000)
    expect(bo.page()).toMatchObject({ bg: null, lines: [`${nth(1)} on 0`] })
    bo.undo(nth(1))
    pass(LONG)
    expect(bo.page()).toMatchObject({ bg: '#abcdef', lines: [] })
  })

  /* ⚠️ if it gets there first, the friend with the drawing must not take it that somebody has answered */
  it('nor does it stop the friend who has the drawing from sending it', async () => {
    const dee = await person('dee', 'Dee')
    wait = 1
    ann.drawParty.setOn(true)
    pass(500)
    ann.paper('#abcdef')
    pass(500)
    bo.drawParty.setOn(true)
    pass(1200)
    dee.openOwn(nth(1))
    dee.drawParty.setOn(true)
    /* the answer to the one ask she has heard, and not to the next */
    pass(1000)
    expect(bo.colours()).toEqual([nth(1)])
  })

  it('nor does one from somebody who has given up waiting', async () => {
    const dee = await person('dee', 'Dee')
    ann.drawParty.setOn(true)
    pass(500)
    ann.paper('#abcdef')
    pass(LONG)
    bo.drawParty.setOn(true)
    pass(2000)
    expect(bo.page().bg).toBe('#abcdef')
    dee.openOwn(nth(1))
    dee.drawParty.setOn(true)
    pass(LONG)
    expect(bo.page()).toEqual(dee.page())
  })

  /* ⚠️ Cy heard the paper, so he had something to send: Bo's own page, as it was a moment ago. After three
     that were out of date the fourth was taken all the same, and the name Bo had just given was gone */
  it.each([900, 1100, 1300, 1500, 1700])(
    'and does not come back to whoever set it up, with a change every %s ms',
    (every) => {
      late = () => 50
      ann.drawParty.setOn(true)
      bo.drawParty.setOn(true)
      pass(1000)
      bo.paper('#abcdef')
      const names = ['']
      for (const name of ['wing', 'head', 'tail', 'arm', 'leg', 'fin', 'ear', 'eye']) {
        pass(every)
        expect(bo.page().names.slice(0, names.length)).toEqual(names.length > 1 ? names : [])
        bo.lay({ k: 'add', name })
        names.push(name)
      }
      pass(LONG)
      expect(bo.page()).toMatchObject({ bg: '#abcdef', names })
      expect(ann.page()).toEqual(bo.page())
    },
  )

  /* ⚠️ the first to get there was the only one taken, and it was the one with nothing on it but a paper */
  it.each([
    ['a paper', 'first', (p: Person) => p.paper('#123456')],
    ['a paper', 'last', (p: Person) => p.paper('#123456')],
    ['a layer', 'first', (p: Person) => p.lay({ k: 'add', name: 'tail' })],
    ['a layer', 'last', (p: Person) => p.lay({ k: 'add', name: 'tail' })],
  ])('and the fullest stays, when one with only %s comes %s', async (_what, when, sets) => {
    const dee = await person('dee', 'Dee')
    bo.drawParty.setOn(true)
    pass(500)
    bo.lay({ k: 'add', name: 'body' })
    bo.lay({ k: 'add', name: 'wing' })
    bo.paper('#abcdef')
    pass(500)
    late = (body) => {
      if (typeof body.pic !== 'string') return 0
      return body.pic.includes('wing') === (when === 'first') ? 400 : 0
    }
    dee.drawParty.setOn(true)
    pass(50)
    sets(dee)
    pass(150)
    ann.drawParty.setOn(true)
    pass(LONG)
    expect(bo.page().names.slice(0, 3)).toEqual(['', 'body', 'wing'])
    expect(ann.page()).toEqual(bo.page())
    expect(ann.landed()).toBe(when === 'first' ? 2 : 1)
  })

  /* and it is as old as it was for whoever gets it next, when the one who made it has gone */
  it.each(['first', 'last'])(
    'also from a friend it was sent to, when that comes %s',
    async (when) => {
      const dee = await person('dee', 'Dee')
      const cy = await person('cy', 'Cy')
      bo.drawParty.setOn(true)
      pass(500)
      bo.lay({ k: 'add', name: 'wing' })
      bo.paper('#abcdef')
      pass(500)
      late = (body) =>
        typeof body.pic === 'string' && body.q && 'dee' in (body.q as Art) ? 1e6 : 0
      ann.drawParty.setOn(true)
      pass(2500)
      expect(ann.page()).toEqual(bo.page())
      bo.leave()
      dee.drawParty.setOn(true)
      pass(100)
      dee.paper('#123456')
      late = (body) => {
        if (typeof body.pic !== 'string') return 0
        return body.pic.includes('wing') === (when === 'last') ? 400 : 0
      }
      pass(100)
      cy.drawParty.setOn(true)
      pass(LONG)
      expect(cy.page()).toMatchObject({ bg: '#123456', names: ['', 'wing'] })
    },
  )

  /* ⚠️ with two people and one paper they sent each other fourteen pictures, and with six people fifty */
  it.each([
    ['paper', (p: Person) => p.paper('#abcdef')],
    ['layer', (p: Person) => p.lay({ k: 'add', name: 'wing' })],
  ])('and a %s that everybody was there for is not sent to anybody', async (_what, sets) => {
    const dee = await person('dee', 'Dee')
    const all = [ann, bo, dee]
    /* Dee has been there so long that she is not waiting any more */
    dee.drawParty.setOn(true)
    pass(LONG)
    ann.drawParty.setOn(true)
    bo.drawParty.setOn(true)
    pass(200)
    sets(ann)
    pass(LONG)
    for (const p of all) expect(p.page()).toEqual(ann.page())
    for (const p of all) expect(p.call.sent.filter((b) => 'pic' in b)).toEqual([])
  })

  it('and one that comes again sooner is not put on again', () => {
    ann.drawParty.setOn(true)
    pass(500)
    ann.paper('#abcdef')
    pass(500)
    let slow = 400
    late = (body) => (typeof body.pic === 'string' ? (slow -= 50) : 0)
    bo.drawParty.setOn(true)
    pass(LONG)
    expect(bo.page().bg).toBe('#abcdef')
    expect(bo.landed()).toBe(1)
  })

  /* ⚠️ a line that was there first and was taken back left her page beginning with the paper, which he had
     heard. Nobody sent the other anything, and two papers that had crossed stayed as they were */
  it.each([200, 700, 1200])('and a line taken back still began the page, %i ms in', (after) => {
    ann.drawParty.setOn(true)
    pass(300)
    ann.draw(nth(1))
    pass(300)
    bo.drawParty.setOn(true)
    pass(100)
    ann.undo(nth(1))
    pass(after)
    ann.paper('#abcdef')
    bo.paper('#123456')
    pass(LONG)
    expect(bo.page()).toEqual(ann.page())
  })

  it('and layers that were there before it was turned on go with it', () => {
    bo.drawParty.setOn(true)
    pass(1000)
    ann.lay({ k: 'add', name: 'wing' })
    ann.drawParty.setOn(true)
    pass(100)
    ann.paper('#abcdef')
    pass(LONG)
    expect(bo.page()).toMatchObject({ bg: '#abcdef', names: ['', 'wing'] })
    expect(ann.page()).toEqual(bo.page())
  })

  it('and of two who each had layers, the first to come keeps them', () => {
    ann.lay({ k: 'add', name: 'wing' })
    bo.lay({ k: 'add', name: 'tail' })
    /* ⚠️ what Ann sends is slow, and each took the other's */
    late = (body) => (String(body.pic).includes('wing') ? 400 : 0)
    ann.drawParty.setOn(true)
    pass(1400)
    bo.drawParty.setOn(true)
    pass(LONG)
    expect(ann.page().names).toEqual(['', 'wing'])
    expect(bo.page().names).toEqual(['', 'wing'])
  })

  it('and a drawing of your own that you open then is sent, however new it is', () => {
    bo.drawParty.setOn(true)
    pass(300)
    ann.drawParty.setOn(true)
    pass(300)
    ann.paper('#abcdef')
    pass(300)
    ann.openOwn(nth(1))
    pass(LONG)
    expect(bo.colours()).toEqual([nth(1)])
  })

  it('nor does one from somebody who came later keep your own lines from coming back', async () => {
    const dee = await person('dee', 'Dee')
    bo.drawParty.setOn(true)
    pass(300)
    ann.drawParty.setOn(true)
    ann.draw(nth(1))
    pass(200)
    ann.drawParty.setOn(false)
    ann.forget()
    ann.drawParty.setOn(true)
    dee.drawParty.setOn(true)
    pass(100)
    dee.paper('#abcdef')
    late = (body) => (Array.isArray(body.ids) && body.ids.length ? 300 : 0)
    pass(LONG)
    expect(ann.colours()).toEqual([nth(1)])
  })

  it('and one that cannot be read does not make your paper yours to keep', () => {
    bo.drawParty.setOn(true)
    pass(300)
    bo.paper('#abcdef')
    pass(1500)
    const q = { bo: bo.call.sent.filter((b) => b.want === 1).at(-1)!.q }
    const body = { pic: '{"v":', i: 0, of: 1, ids: [], hid: [], q, w: 1 }
    for (const fn of bo.call.hear) fn({ from: 'ann', name: 'Ann', kind: 'art', body })
    ann.openOwn(nth(1))
    ann.drawParty.setOn(true)
    pass(LONG)
    expect(bo.colours()).toEqual([nth(1)])
  })

  /* ⚠️ a friend whose tab is from before this says nothing of what they send: a paper, and it was the end
     of the asking. They number nothing either, so it is for anybody */
  it.each([
    ['a paper is not the drawing', []],
    ['a line is', [nth(5)]],
  ])('and from a friend on the old code, %s', (_what, lines) => {
    bo.drawParty.setOn(true)
    pass(300)
    comes(bo, oldPage('#123456', lines))
    expect(bo.page().bg).toBe('#123456')
    ann.openOwn(nth(1))
    ann.drawParty.setOn(true)
    pass(LONG)
    expect(bo.colours()).toEqual(lines.length ? lines : [nth(1)])
  })

  /* ⚠️ they answer no ask in particular, so every answer after the first was out of date for good */
  it('and still, when you did something of your own just before it came', () => {
    bo.drawParty.setOn(true)
    pass(50)
    bo.lay({ k: 'add', name: 'mine' })
    for (let t = 0; t < 8; t++) {
      pass(300)
      comes(bo, oldPage('#123456'))
      pass(1200)
    }
    expect(bo.page().bg).toBe('#123456')
  })

  /* and they take any page for the drawing, so they are not sent one with nothing to see on it */
  it.each([
    ['a layer, which is nothing to them', 0],
    ['a paper', 1],
  ])('and when it is a friend on the old code who asks, and there is only %s', (_what, paper) => {
    ann.drawParty.setOn(true)
    pass(100)
    if (paper) ann.paper('#abcdef')
    else ann.lay({ k: 'add', name: 'wing' })
    pass(100)
    /* and somebody who has heard all of it asks as well */
    for (const fn of ann.call.hear) {
      fn({ from: 'cy', name: 'Cy', kind: 'art', body: { want: 1, q: 5, on: 1e6 } })
      fn({ from: 'dee', name: 'Dee', kind: 'art', body: { want: 1 } })
    }
    pass(LONG)
    expect(ann.call.sent.filter((b) => 'pic' in b)).toHaveLength(paper)
  })

  /* ⚠️ it was the same page but for these, so it was not put on, and the next line was on a layer one of
     them could see and the other could not */
  it.each([
    ['a layer switched off', (p: Person) => p.lay({ k: 'hide', i: 0, on: true })],
    ['another speed', (p: Person) => p.speed(12)],
  ])('and %s is a difference too', (_what, sets) => {
    ann.drawParty.setOn(true)
    pass(300)
    sets(ann)
    pass(300)
    bo.drawParty.setOn(true)
    pass(1000)
    ann.paper('#abcdef')
    pass(LONG)
    expect(ann.page()).not.toMatchObject({ hidden: [], fps: 8 })
    expect(bo.page()).toEqual(ann.page())
  })

  it('and a speed you were told of is passed on like your own', async () => {
    const cy = await person('cy', 'Cy')
    ann.drawParty.setOn(true)
    bo.drawParty.setOn(true)
    pass(300)
    ann.speed(12)
    pass(300)
    ann.leave()
    cy.drawParty.setOn(true)
    pass(1000)
    bo.paper('#abcdef')
    pass(LONG)
    expect(cy.page()).toEqual(bo.page())
    expect(cy.page().fps).toBe(12)
  })

  /* ⚠️ each was out of date by the time it came, and the eight asks ran out */
  it.each([
    ['still waiting', 300],
    ['there a long time', LONG],
  ])('and to somebody who is busy for longer than it asks, from one %s', (_who, before) => {
    bo.drawParty.setOn(true)
    pass(300)
    bo.lay({ k: 'add', name: 'body' })
    bo.lay({ k: 'add', name: 'wing' })
    bo.paper('#abcdef')
    pass(before)
    ann.drawParty.setOn(true)
    pass(200)
    for (let n = 0; n < 140; n++) {
      ann.paper(nth(n + 100))
      pass(100)
    }
    pass(LONG)
    expect(ann.page().names).toEqual(['', 'body', 'wing'])
    expect(ann.page()).toEqual(bo.page())
  })

  /* the one with the drawing is further away than the one with a few layers, and each is turned away */
  it('and that does not keep the drawing from them, if it is slow', async () => {
    const dee = await person('dee', 'Dee')
    dee.drawParty.setOn(true)
    dee.lay({ k: 'add', name: 'wing' })
    /* long enough that she has given up asking, or Ann's would go to her first */
    pass(LONG)
    ann.openOwn(nth(1))
    ann.drawParty.setOn(true)
    pass(300)
    late = (body) => (typeof body.pic === 'string' && !('w' in body) ? 1500 : 0)
    bo.drawParty.setOn(true)
    pass(200)
    for (let n = 0; n < 120; n++) {
      bo.paper(nth(n + 100))
      pass(100)
    }
    expect(bo.colours()).toEqual([nth(1)])
  })

  /* ⚠️ it had heard nothing until then, and said it had heard all there was since it was pressed */
  it.each([300, 1000, 2000])('and what was done before the call was joined, %i ms on', (after) => {
    bo.drawParty.setOn(true)
    pass(3000)
    ann.connecting(true)
    ann.drawParty.setOn(true)
    pass(after / 2)
    bo.paper('#abcdef')
    pass(after / 2)
    ann.connecting(false)
    pass(LONG)
    expect(ann.page().bg).toBe('#abcdef')
  })

  it.each([
    ['drew', () => ann.draw(nth(1))],
    ['opened', () => ann.openOwn(nth(1))],
  ])('and a drawing you %s before is all of it, whenever the call is joined', (_what, make) => {
    bo.drawParty.setOn(true)
    pass(300)
    bo.paper('#abcdef')
    make()
    ann.connecting(true)
    ann.drawParty.setOn(true)
    pass(1000)
    ann.connecting(false)
    pass(LONG)
    expect(bo.page()).toEqual(ann.page())
    expect(bo.colours()).toEqual([nth(1)])
  })

  /* ⚠️ whoever was given it came after the other had set something up, and said nothing */
  it('and is passed on by whoever has it, when the one who made it has gone', async () => {
    const cy = await person('cy', 'Cy')
    ann.drawParty.setOn(true)
    pass(500)
    ann.paper('#abcdef')
    ann.lay({ k: 'add', name: 'body' })
    pass(2000)
    cy.drawParty.setOn(true)
    pass(300)
    cy.lay({ k: 'add', name: 'mine' })
    pass(200)
    bo.drawParty.setOn(true)
    for (let t = 0; t < 4000 && !bo.page().bg; t += 50) pass(50)
    ann.leave()
    expect([bo.page().bg, cy.page().bg]).toEqual(['#abcdef', null])
    pass(LONG)
    expect(cy.page()).toEqual(bo.page())
    expect(cy.page().names).toEqual(['', 'body', 'mine'])
  })

  /* ⚠️ a page somebody brought is as old as can be, and whoever was given it counted as having been there
     for ever. So it was sent on, over what had been set up before they came, and that was on no page */
  it.each([
    ['layers', false],
    ['layers and a paper', true],
  ])('but one that was brought is not passed on over %s', async (_what, paper) => {
    const cy = await person('cy', 'Cy')
    ann.drawParty.setOn(true)
    pass(500)
    ann.lay({ k: 'add', name: 'body' })
    ann.lay({ k: 'add', name: 'wing' })
    if (paper) ann.paper('#112233')
    pass(1000)
    bo.paper('#ffeecc')
    bo.drawParty.setOn(true)
    pass(1500)
    cy.drawParty.setOn(true)
    pass(3000)
    expect(cy.page().bg).toBe('#ffeecc')
    cy.draw(nth(1))
    pass(LONG)
    expect(ann.page().names).toEqual(['', 'body', 'wing'])
    expect(ann.page().bg).toBe(paper ? '#112233' : null)
  })

  /* ⚠️ and whoever was there before had heard all of it, and passed on a page that had not */
  it.each([
    ['before', 0],
    ['just after', 1000],
  ])('nor by somebody who came %s, and had heard what was set up', async (_when, at) => {
    const cy = await person('cy', 'Cy')
    bo.paper('#ffeecc')
    if (!at) cy.drawParty.setOn(true)
    pass(300)
    ann.drawParty.setOn(true)
    pass(500)
    ann.lay({ k: 'add', name: 'body' })
    ann.lay({ k: 'add', name: 'wing' })
    pass(at)
    if (at) cy.drawParty.setOn(true)
    pass(2000)
    bo.drawParty.setOn(true)
    pass(LONG)
    expect(cy.page().bg).toBe('#ffeecc')
    expect(ann.page().names).toEqual(['', 'body', 'wing'])
  })

  /* ⚠️ nor by way of a drawing. Whoever was sent one counted as having been there for ever, and a friend
     who draws as soon as they come has one with nobody's paper on it */
  it.each([
    ['a line', 300, [1], 2],
    ['a line', 1000, [1], 2],
    ['what comes in pieces', 300, [1, 2, 3, 4, 5, 6], 1900],
  ])('nor by a friend who draws %s at once (after %i)', async (_what, ms, lines, points) => {
    const cy = await person('cy', 'Cy')
    cy.drawParty.setOn(true)
    pass(500)
    cy.lay({ k: 'add', name: 'wing' })
    cy.paper('#112233')
    pass(2000)
    ann.drawParty.setOn(true)
    pass(ms)
    bo.drawParty.setOn(true)
    pass(20)
    for (const n of lines) bo.draw(nth(n), 0, points)
    pass(LONG)
    const pieces = bo.call.sent.filter((b) => 'pic' in b).map((b) => Number(b.of))
    expect(Math.max(...pieces) > 1).toBe(lines.length > 1)
    expect(cy.page().names).toEqual(['', 'wing'])
    expect(cy.page().bg).toBe('#112233')
    for (const p of [ann, bo, cy]) expect(p.colours()).toEqual(lines.map(nth))
  })

  /* ⚠️ nobody is told of a drawing that is opened. Whoever did that had come after the layer, so they kept
     quiet about it, and so did the one they had sent it to */
  it.each([
    ['whoever opened it', false, null],
    ['whoever opened it, who brought a paper', false, '#abcdef'],
    ['a third person, when they have gone', true, null],
  ])('but a drawing opened since does come, from %s', async (_who, third, paper) => {
    const cy = await person('cy', 'Cy')
    bo.drawParty.setOn(true)
    pass(300)
    bo.lay({ k: 'add', name: 'wing' })
    pass(700)
    if (paper) ann.paper(paper)
    if (third) {
      bo.call.joining = true
      cy.drawParty.setOn(true)
    }
    ann.drawParty.setOn(true)
    pass(100)
    ann.openOwn(nth(1))
    pass(third ? 2500 : LONG)
    if (third) ann.leave()
    bo.call.joining = false
    pass(LONG)
    expect(bo.colours()).toEqual([nth(1)])
  })

  /* ⚠️ a drawing goes over what was set up, and from a friend on the old code it is on no other page */
  it('but a drawing from a friend on the old code is, when they have gone', async () => {
    const cy = await person('cy', 'Cy')
    cy.drawParty.setOn(true)
    pass(200)
    cy.lay({ k: 'add', name: 'wing' })
    pass(200)
    bo.drawParty.setOn(true)
    pass(300)
    comes(bo, oldPage('#123456', [nth(1)]), 'dee')
    pass(LONG)
    expect(cy.colours()).toEqual([nth(1)])
  })

  /* ⚠️ a page that was a drawing is as old as the drawing, whatever you picked as it came */
  it('and so is what is left of a drawing, to somebody who was cut off as it was sent', async () => {
    const cy = await person('cy', 'Cy')
    ann.draw(nth(1))
    ann.lay({ k: 'add', name: 'wing' })
    ann.drawParty.setOn(true)
    pass(LONG)
    cy.drawParty.setOn(true)
    cy.call.joining = true
    pass(300)
    bo.drawParty.setOn(true)
    pass(30)
    bo.paper('#abcdef')
    for (let t = 0; t < 5000 && !bo.colours().length; t += 10) pass(10)
    ann.undo(nth(1))
    pass(100)
    ann.leave()
    expect([bo.colours(), bo.page().names]).toEqual([[], ['', 'wing']])
    cy.call.joining = false
    pass(LONG)
    expect(cy.page().names).toEqual(['', 'wing'])
  })

  /* and a friend on the old code does not say how long they have been there */
  it('nor when it came from a friend on the old code', () => {
    bo.drawParty.setOn(true)
    pass(300)
    ann.drawParty.setOn(true)
    pass(300)
    ann.lay({ k: 'add', name: 'wing' })
    /* the first is from before the layer, as far as anybody can tell */
    for (const ms of [300, 1400]) {
      pass(ms)
      comes(bo, oldPage('#123456'))
    }
    pass(LONG)
    expect(bo.page().bg).toBe('#123456')
    expect(ann.page().names).toEqual(['', 'wing'])
  })

  /* ⚠️ whoever had been given it had everything since it came, and kept quiet all the same */
  it('but it is, to somebody who came after it, when the one who brought it has gone', async () => {
    const cy = await person('cy', 'Cy')
    cy.paper('#ffeecc')
    cy.drawParty.setOn(true)
    pass(3000)
    ann.drawParty.setOn(true)
    pass(60)
    ann.lay({ k: 'add', name: 'wing' })
    pass(400)
    bo.drawParty.setOn(true)
    pass(900)
    cy.leave()
    pass(LONG)
    expect(bo.page().bg).toBe('#ffeecc')
    expect(ann.page().bg).toBe('#ffeecc')
  })

  /* ⚠️ each page of theirs moved on which ask counts as the first, and the drawing was for the one before.
     It was sent whole over and over, and came when you stopped */
  it('and a friend on the old code does not hold up the drawing of one who is further away', () => {
    late = (body) => {
      if (body.want === 1) setTimeout(() => comes(bo, oldPage('#123456')), 250)
      return 'pic' in body ? 300 : 0
    }
    ann.openOwn(nth(1))
    ann.drawParty.setOn(true)
    pass(300)
    bo.drawParty.setOn(true)
    for (let n = 0; n < 40; n++) {
      bo.paper(nth(n + 100))
      pass(200)
    }
    expect(bo.colours()).toEqual([nth(1)])
    expect(ann.call.sent.filter((b) => 'pic' in b).length).toBeLessThan(6)
  })

  it('nor does a friend who only has a paper hold up the drawing of one on the old code', () => {
    wait = 0
    ann.drawParty.setOn(true)
    ann.paper('#abcdef')
    pass(LONG)
    late = (body) => {
      if (body.want === 1) setTimeout(() => comes(bo, oldPage('#123456', [nth(1)])), 300)
      return 0
    }
    bo.drawParty.setOn(true)
    for (let n = 0; n < 40; n++) {
      bo.paper(nth(n + 100))
      pass(200)
    }
    expect(bo.colours()).toEqual([nth(1)])
  })

  it('and somebody busy for longer than it asks still gets the page of a friend on the old code', () => {
    late = (body) => {
      if (body.want === 1) setTimeout(() => comes(bo, oldPage('#123456')), 250)
      return 0
    }
    bo.drawParty.setOn(true)
    for (let n = 0; n < 80; n++) {
      bo.paper(nth(n + 100))
      pass(200)
    }
    pass(LONG)
    expect(bo.page().bg).toBe('#123456')
  })

  /* it gets there just after the next time of asking, every time */
  it('and a friend on the old code may take longer than it is between two asks', () => {
    let first = true
    late = (body) => {
      if (body.want !== 1) return 0
      /* the one that is let go is the quick one */
      if (first) setTimeout(() => comes(bo, oldPage('#123456')), 250)
      else setTimeout(() => comes(bo, oldPage('#654321', [nth(1)])), 1600)
      first = false
      return 0
    }
    bo.drawParty.setOn(true)
    pass(100)
    bo.paper('#abcdef')
    pass(5000)
    expect(bo.colours()).toEqual([nth(1)])
  })

  it('and what one on the old code sent before you asked is not taken for an answer', () => {
    bo.drawParty.setOn(true)
    pass(50)
    comes(bo, oldPage('#123456', [nth(1)]))
    expect(bo.colours()).toEqual([])
    pass(50)
    bo.paper('#abcdef')
    pass(150)
    comes(bo, oldPage('#123456'))
    /* the next ask is there, and this is not for it: it has not heard of your paper */
    pass(1300)
    expect(bo.asked()).toBe(2)
    comes(bo, oldPage('#654321'))
    comes(bo, oldPage('#654321'), 'dee')
    expect(bo.page().bg).toBe('#abcdef')
    /* nor the next time you are together */
    bo.forget()
    bo.drawParty.setOn(false)
    pass(300)
    bo.drawParty.setOn(true)
    pass(50)
    comes(bo, oldPage('#123456', [nth(1)]))
    expect(bo.colours()).toEqual([])
  })

  /* ⚠️ a speed counted as something the drawing had not heard of, so it was let go and sent again. A line of
     your own in that second, and it never came. The first step to a frame was a speed too */
  it.each([
    ['the speed', 9, 15],
    ['the frame', 0, 8],
  ])('and a friend who changes %s does not hold up the drawing', async (_what, from, fps) => {
    const cy = await person('cy', 'Cy')
    cy.drawParty.setOn(true)
    pass(300)
    ann.openOwn(nth(1))
    ann.drawParty.setOn(true)
    pass(LONG)
    ann.call.sent.length = 0
    /* and the drawing is from before all of it */
    late = (body) => ('pic' in body ? 400 : 0)
    bo.drawParty.setOn(true)
    for (let n = 0; n < 7; n++) {
      pass(100)
      cy.drawParty.reel(n % 4, from ? from + n : 8)
    }
    pass(1000)
    expect(bo.colours()).toEqual([nth(1)])
    expect(bo.page().fps).toBe(fps)
    expect(ann.call.sent.filter((b) => 'pic' in b)).toHaveLength(1)
  })

  /* ⚠️ opening Frames says 8, and that was put on the animation a friend brought after it, on your page and
     then on theirs at your next frame */
  it.each([
    ['an animation', () => ann.openOwn(nth(1), 12)],
    ['a paper and a speed', () => (ann.speed(12), ann.paper('#abcdef'))],
  ])('and %s comes with the speed it has, and not with one said before', async (_what, bring) => {
    const cy = await person('cy', 'Cy')
    bring()
    bo.drawParty.setOn(true)
    cy.drawParty.setOn(true)
    pass(500)
    bo.speed(8)
    pass(100)
    cy.speed(9)
    pass(1000)
    ann.drawParty.setOn(true)
    pass(LONG)
    expect([bo.page().fps, cy.page().fps, ann.page().fps]).toEqual([12, 12, 12])
  })

  /* whoever was there to hear it is on that frame, and anybody else begins at the first */
  it('and the room is told whether somebody said which frame to be on since', () => {
    ann.paper('#abcdef')
    ann.drawParty.setOn(true)
    pass(LONG)
    bo.drawParty.setOn(true)
    pass(50)
    bo.speed(8)
    for (let t = 0; t < 5000 && !bo.landed(); t += 10) pass(10)
    expect(bo.framed()).toBe(true)
    ann.openOwn(nth(1))
    bo.forget()
    bo.drawParty.setOn(false)
    pass(300)
    bo.drawParty.setOn(true)
    pass(LONG)
    expect([bo.colours(), bo.framed()]).toEqual([[nth(1)], false])
  })

  it('nor with one of a friend’s from before the page was cleared', async () => {
    const cy = await person('cy', 'Cy')
    cy.drawParty.setOn(true)
    ann.drawParty.setOn(true)
    pass(300)
    ann.draw(nth(0))
    pass(LONG)
    wait = 1
    bo.drawParty.setOn(true)
    pass(100)
    cy.speed(13)
    pass(100)
    ann.clear()
    ann.draw(nth(1))
    pass(900)
    expect(bo.asked()).toBe(1)
    expect([bo.page().fps, ann.page().fps]).toEqual([8, 8])
    expect(bo.colours()).toEqual([nth(1)])
  })

  /* ⚠️ twenty messages a second are heard from one person, so the last you hear of a drag is not its end */
  it('nor with one that the friend who sends it has said', () => {
    ann.openOwn(nth(1))
    ann.drawParty.setOn(true)
    pass(LONG)
    bo.drawParty.setOn(true)
    pass(50)
    for (let n = 0; n < 30; n++) ann.speed(n < 29 ? 20 : 10)
    pass(LONG)
    expect([bo.page().fps, ann.page().fps]).toEqual([10, 10])
  })

  it('nor is one on the old code given a speed it may have had since', () => {
    bo.drawParty.setOn(true)
    pass(50)
    bo.speed(13)
    pass(1600)
    comes(bo, oldPage('#123456'))
    expect([bo.page().bg, bo.page().fps]).toEqual(['#123456', 8])
    bo.speed(13)
    pass(200)
    comes(bo, oldPage('#123456', [nth(1)]))
    expect([bo.colours(), bo.page().fps]).toEqual([[nth(1)], 8])
  })

  it('and a page that is the same but for a speed said since is not put on again', () => {
    ann.drawParty.setOn(true)
    pass(300)
    ann.paper('#abcdef')
    pass(300)
    const sends = () => ann.call.sent.filter((b) => 'pic' in b).length
    /* slower than the next, which looks the older of the two for it */
    late = (body) => ('pic' in body && sends() === 1 ? 100 : 0)
    bo.drawParty.setOn(true)
    for (let t = 0; t < 5000 && !sends(); t++) pass(1)
    /* and it does not take the speed with it that was said as it was on its way */
    bo.speed(13)
    pass(200)
    expect([bo.page().bg, bo.page().fps, bo.landed()]).toEqual(['#abcdef', 13, 1])
    for (let t = 0; t < 5000 && sends() < 2; t++) pass(1)
    bo.speed(14)
    pass(200)
    expect([bo.page().fps, bo.landed()]).toEqual([14, 1])
    bo.speed(13)
    pass(LONG)
    expect([bo.page().fps, bo.landed()]).toEqual([13, 1])
  })

  /* ⚠️ they still take a page for a while after the last ask, and there was no next one for it to be for */
  it('and one that was out of date after the last ask is asked for again', () => {
    bo.drawParty.setOn(true)
    pass(5000)
    bo.paper('#abcdef')
    pass(7300)
    expect(bo.asked()).toBe(8)
    comes(bo, oldPage('#123456'))
    expect(bo.asked()).toBe(9)
    pass(300)
    comes(bo, oldPage('#123456'))
    expect(bo.page().bg).toBe('#123456')
  })

  it('and so is one that says which ask it is for', () => {
    ann.drawParty.setOn(true)
    ann.lay({ k: 'add', name: 'wing' })
    pass(LONG)
    late = (body) => ('pic' in body ? 1400 : 0)
    lost = (body) => 'pic' in body && ann.call.sent.filter((b) => 'pic' in b).length < 8
    bo.drawParty.setOn(true)
    pass(11_000)
    bo.paper('#abcdef')
    pass(LONG)
    expect(bo.page().names).toEqual(['', 'wing'])
  })

  it('and one friend on the old code does not hold up the drawing of another', () => {
    late = (body) => {
      if (body.want !== 1) return 0
      setTimeout(() => comes(bo, oldPage('#123456')), 200)
      setTimeout(() => comes(bo, oldPage('#654321', [nth(1)]), 'dee'), 400)
      return 0
    }
    bo.drawParty.setOn(true)
    for (let n = 0; n < 25; n++) {
      bo.paper(nth(n + 100))
      pass(200)
    }
    expect(bo.colours()).toEqual([nth(1)])
  })

  it('and somebody who set nothing up gets a paper that was there before', () => {
    bo.connecting(true)
    bo.drawParty.setOn(true)
    pass(500)
    bo.connecting(false)
    pass(500)
    ann.paper('#abcdef')
    ann.drawParty.setOn(true)
    pass(LONG)
    expect(bo.page().bg).toBe('#abcdef')
  })

  /* ⚠️ how long they had been there began when the call was joined, and what they had set up did not */
  it('and somebody with a layer gets a line that was drawn while their call was joined', () => {
    bo.lay({ k: 'add', name: 'mine' })
    bo.connecting(true)
    bo.drawParty.setOn(true)
    pass(1000)
    ann.drawParty.setOn(true)
    pass(300)
    ann.draw(nth(1))
    pass(1200)
    bo.connecting(false)
    pass(LONG)
    expect(bo.colours()).toEqual([nth(1)])
  })

  it('and two with a layer each, whose calls are joined together, end with one page', () => {
    for (const [p, name] of [
      [ann, 'wing'],
      [bo, 'tail'],
    ] as const) {
      p.lay({ k: 'add', name })
      p.connecting(true)
      p.drawParty.setOn(true)
      pass(400)
    }
    pass(600)
    ann.connecting(false)
    pass(400)
    bo.connecting(false)
    pass(LONG)
    expect(ann.page()).toEqual(bo.page())
  })

  /* ⚠️ their page, as it was a moment ago, went over it: it got there quicker than the last, so it was the
     older of the two */
  it.each(['you', 'a friend'])('and a speed %s chose since stays', (who) => {
    ann.drawParty.setOn(true)
    pass(300)
    ann.paper('#abcdef')
    pass(300)
    const sends = () => ann.call.sent.filter((b) => 'pic' in b).length
    /* the first is slower than the rest */
    late = (body) => ('pic' in body && sends() === 1 ? 100 : 0)
    bo.drawParty.setOn(true)
    for (let t = 0; t < 5000 && sends() < 2; t++) pass(1)
    expect([sends(), bo.page().bg]).toEqual([2, '#abcdef'])
    /* her second is on its way, and is from before this */
    if (who === 'you') bo.speed(13)
    else for (const p of [bo, ann]) comes(p, { reel: { f: null, fps: 13 } })
    pass(LONG)
    expect([bo.page().fps, ann.page().fps]).toEqual([13, 13])
  })

  /* ⚠️ the last speed said was kept from the time before, so choosing it again was no change */
  it('and so does one you had chosen the last time you were together', () => {
    ann.drawParty.setOn(true)
    bo.drawParty.setOn(true)
    pass(300)
    bo.speed(13)
    pass(LONG)
    for (const p of [ann, bo]) {
      p.drawParty.setOn(false)
      p.speed(8)
    }
    pass(300)
    ann.drawParty.setOn(true)
    pass(300)
    ann.paper('#abcdef')
    pass(300)
    ann.call.sent.length = 0
    const sends = () => ann.call.sent.filter((b) => 'pic' in b).length
    late = (body) => ('pic' in body && sends() === 1 ? 100 : 0)
    bo.drawParty.setOn(true)
    for (let t = 0; t < 5000 && sends() < 2; t++) pass(1)
    expect([sends(), bo.page().fps]).toEqual([2, 8])
    bo.speed(13)
    pass(LONG)
    expect([bo.page().fps, ann.page().fps]).toEqual([13, 13])
  })

  it('and how long ago it was does not go by the clock on the wall', () => {
    ann.drawParty.setOn(true)
    pass(1000)
    ann.draw(nth(1))
    pass(1000)
    vi.setSystemTime(Date.now() - 3_600_000)
    bo.drawParty.setOn(true)
    bo.paper('#abcdef')
    pass(LONG)
    expect(bo.colours()).toEqual([nth(1)])
  })

  it('and is put on their page once, and never over what they have done since', () => {
    ann.drawParty.setOn(true)
    pass(500)
    ann.paper('#abcdef')
    pass(500)
    bo.drawParty.setOn(true)
    pass(LONG)
    expect(bo.asked()).toBeGreaterThan(3)
    expect(bo.landed()).toBe(1)
    /* nor Ann's own page on hers, which is what Bo has to answer her with */
    expect(ann.landed()).toBe(0)
  })

  it('nor is it taken from before a paper of their own', () => {
    ann.drawParty.setOn(true)
    pass(500)
    ann.paper('#abcdef')
    pass(500)
    bo.drawParty.setOn(true)
    /* it leaves 1375 ms after the ask gets there, and this crosses it */
    pass(1400)
    bo.paper('#00ff00')
    pass(LONG)
    expect(bo.page().bg).toBe('#00ff00')
    expect(ann.page().bg).toBe('#00ff00')
  })

  /* ⚠️ THE PAPER PAD SAYS A COLOUR FOR EVERY MOVE OF THE HAND, and only twenty a second are heard. The
     count of them was then wrong, and somebody with a wrong count was not answered again */
  it('and a drag over the colours does not keep the drawing away', () => {
    bo.openOwn(nth(1))
    bo.drawParty.setOn(true)
    pass(1000)
    late = (b) => (typeof b.pic === 'string' ? 2500 : 0)
    ann.drawParty.setOn(true)
    for (let n = 0; n < 45; n++) {
      ann.paper(nth(100 + n))
      pass(33)
    }
    pass(LONG)
    expect(ann.colours()).toEqual([nth(1)])
  })

  /* ⚠️ they ask every second and a half, and each ask began the wait again: one longer than that never ended */
  it('and is sent however often they ask', () => {
    wait = 1
    ann.drawParty.setOn(true)
    pass(500)
    ann.paper('#abcdef')
    pass(500)
    bo.drawParty.setOn(true)
    pass(2000)
    expect(bo.page().bg).toBe('#abcdef')
  })

  it('and its paper is there for whoever comes next, whenever that is', () => {
    for (const at of [0.2, 1, 3, 9, 11, 12, 16, 23]) {
      ann.drawParty.setOn(true)
      pass(100)
      ann.paper('#abcdef')
      pass(at * 1000 - 100)
      bo.drawParty.setOn(true)
      pass(2500)
      expect(bo.page().bg, `${at} s after`).toBe('#abcdef')
      pass(LONG)
      for (const p of [ann, bo]) p.drawParty.setOn(false)
      for (const p of [ann, bo]) p.clear()
      pass(2000)
    }
  })

  it('and what somebody heard the last time does not count', () => {
    const twice = (c: string) => {
      ann.drawParty.setOn(true)
      pass(100)
      ann.paper(c)
      ann.lay({ k: 'add', name: 'hat' })
      pass(500)
    }
    bo.drawParty.setOn(true)
    twice('#123456')
    for (const p of [ann, bo]) p.drawParty.setOn(false)
    for (const p of [ann, bo]) p.clear()
    twice('#abcdef')
    bo.drawParty.setOn(true)
    pass(300)
    bo.draw(nth(1))
    pass(LONG)
    expect(ann.page()).toMatchObject({ bg: '#abcdef', names: ['', 'hat'] })
  })

  it('and what you set up the last time does not keep a friend’s lines from you', () => {
    ann.drawParty.setOn(true)
    ann.paper('#abcdef')
    ann.drawParty.setOn(false)
    ann.clear()
    pass(5000)
    bo.drawParty.setOn(true)
    bo.draw(nth(1))
    pass(1000)
    ann.drawParty.setOn(true)
    pass(LONG)
    expect(ann.colours()).toEqual([nth(1)])
  })

  /* the control: somebody who did hear it has a drawing for you, with your paper on it */
  it('and a drawing still comes from a friend who was there when it was done', () => {
    bo.draw(nth(1))
    bo.drawParty.setOn(true)
    pass(1000)
    ann.drawParty.setOn(true)
    pass(50)
    ann.paper('#abcdef')
    ann.lay({ k: 'add', name: 'hat' })
    pass(LONG)
    expect(ann.page()).toEqual(bo.page())
    expect(ann.page()).toMatchObject({ bg: '#abcdef', lines: [`${nth(1)} on 0`] })
  })

  /* ⚠️ last, because what somebody has who is still waiting may be a few lines and not the drawing */
  it('and somebody with the drawing goes before somebody who is waiting for it', async () => {
    const cy = await person('cy', 'Cy')
    cy.draw(nth(0))
    cy.drawParty.setOn(true)
    pass(1000)
    /* the drawing never gets to Ann, and she has one line of it and a paper */
    lost = (b) => typeof b.pic === 'string'
    ann.drawParty.setOn(true)
    pass(100)
    cy.draw(nth(1))
    ann.paper('#abcdef')
    pass(2000)
    expect(ann.colours()).toEqual([nth(1)])
    lost = () => false
    bo.drawParty.setOn(true)
    pass(1000)
    expect(bo.page()).toMatchObject({ lines: [`${nth(0)} on 0`, `${nth(1)} on 0`], bg: '#abcdef' })
  })
})
