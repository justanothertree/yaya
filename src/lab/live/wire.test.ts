import { describe, expect, it } from 'vitest'
import { LAB } from '../../../server/lib/labDoor.mjs'
import {
  EMPTY_OUTBOX,
  LAB_BYTES,
  OUT_HZ,
  ROOM_HZ,
  bytesOf,
  drain,
  enqueue,
  readBody,
  writeBody,
  type Body,
  type Outbox,
  type Queued,
} from './wire'

/**
 * A live table's game bodies and the rate a tab sends them at (wire.ts), asked of the relay they
 * have to fit: the byte limit and the windows are read from server/lib/labDoor.mjs here, never
 * from wire.ts, so a number typed into the module that disagrees with the relay goes red.
 *
 * ⚠️ EVERY FIELD OF EVERY FIXTURE IS AWAY FROM ITS DEFAULT (CLAUDE.md §2): rounds above 1, epochs
 * above 1, a `k` that is neither 0 nor 1, ids that differ in their first, middle and last
 * characters, and opaque payloads that are objects rather than nothing. A round trip fed zeros
 * agrees with a writer that forgets the field.
 */

const G = 'fireworks'
/** one body of every kind, nothing on a default */
const BODIES: readonly Body[] = [
  { v: 1, g: G, r: 7, t: 'ref', said: 'back', e: 3, by: 'b0b-4c2-9f1' },
  { v: 1, g: G, r: 0, t: 'away', away: true },
  { v: 1, g: G, r: 7, t: 'go', e: 2, ms: 2750 },
  { v: 1, g: G, r: 7, t: 'snap', e: 2, k: 41, s: { scores: [3, 9], left: 12 } },
  { v: 1, g: G, r: 7, t: 'in', k: 17, i: { tap: 2 } },
  { v: 1, g: G, r: 7, t: 'out', e: 4, k: 23, o: ['boom', 5] },
]
const of = (t: Body['t']) => BODIES.find((b) => b.t === t)! as Record<string, unknown>
const raw = (b: Record<string, unknown>) => JSON.stringify(b)

describe('reading a body (readBody)', () => {
  it('reads back every kind it writes, field for field', () => {
    for (const b of BODIES) {
      const d = writeBody(b)
      expect(d, b.t).not.toBeNull()
      expect(readBody(d!, G), b.t).toEqual(b)
    }
  })

  it('drops a body missing any one field, every field of every kind in turn', () => {
    let cases = 0
    for (const b of BODIES) {
      const written = JSON.parse(writeBody(b)!) as Record<string, unknown>
      /* and the writer wrote every field the body has: the reader is held to the same list */
      expect(Object.keys(written).sort(), b.t).toEqual(Object.keys(b).sort())
      for (const f of Object.keys(written)) {
        const less = { ...written }
        delete less[f]
        expect(readBody(raw(less), G), `${b.t} without ${f}`).toBeNull()
        cases++
      }
    }
    expect(cases).toBe(4 * 6 + 3 + 1 + 2 + 3 + 2 + 3)
  })

  it('writes the kind’s fields and nothing else', () => {
    const extra = { ...of('in'), secret: 'the code', d: 'x' } as unknown as Body
    expect(JSON.parse(writeBody(extra)!)).toEqual(of('in'))
  })

  /* one case per check in the reader, each failing that check alone */
  const refused: [string, string][] = [
    ['not JSON', '{"v":1,'],
    ['null', 'null'],
    ['an array', raw([of('in')] as unknown as Record<string, unknown>)],
    ['a number', '7'],
    ['v not a whole number', raw({ ...of('in'), v: 1.5 })],
    ['v a string', raw({ ...of('in'), v: '1' })],
    ['v 0', raw({ ...of('in'), v: 0 })],
    ['another toy', raw({ ...of('in'), g: 'swarm' })],
    ['r not whole', raw({ ...of('in'), r: 7.5 })],
    ['r below 0', raw({ ...of('in'), r: -1 })],
    ['r past 1e6', raw({ ...of('in'), r: 1e6 + 1 })],
    ['a kind nobody knows', raw({ ...of('in'), t: 'chat' })],
    ['ref in round 0', raw({ ...of('ref'), r: 0 })],
    ['ref said nothing it can say', raw({ ...of('ref'), said: 'shout' })],
    ['ref epoch below 0', raw({ ...of('ref'), e: -1 })],
    ['ref epoch not whole', raw({ ...of('ref'), e: 2.5 })],
    ['ref by not a string', raw({ ...of('ref'), by: 7 })],
    ['ref by past 64', raw({ ...of('ref'), by: 'x'.repeat(65) })],
    ['away in a round', raw({ ...of('away'), r: 7 })],
    ['away not a boolean', raw({ ...of('away'), away: 'yes' })],
    ['go in round 0', raw({ ...of('go'), r: 0 })],
    ['go at epoch 0', raw({ ...of('go'), e: 0 })],
    ['go counting down past a minute', raw({ ...of('go'), ms: 60_001 })],
    ['snap in round 0', raw({ ...of('snap'), r: 0 })],
    ['snap at epoch 0', raw({ ...of('snap'), e: 0 })],
    ['snap k below 0', raw({ ...of('snap'), k: -1 })],
    ['in in round 0', raw({ ...of('in'), r: 0 })],
    ['in k past 1e9', raw({ ...of('in'), k: 1e9 + 1 })],
    ['out in round 0', raw({ ...of('out'), r: 0 })],
    ['out at epoch 0', raw({ ...of('out'), e: 0 })],
    ['out k not whole', raw({ ...of('out'), k: 0.5 })],
  ]
  for (const [why, d] of refused)
    it(`drops ${why}`, () => {
      expect(readBody(d, G)).toBeNull()
    })

  it('says a later version is a later version, and reads nothing else of it', () => {
    expect(readBody(raw({ ...of('in'), v: 2 }), G)).toBe('version')
    /* whatever else a later version changed, the toy's field included */
    expect(readBody(raw({ v: 3, g: 'something new', t: 'deal' }), G)).toBe('version')
    expect(readBody(raw({ ...of('in'), v: 1.5 }), G)).toBeNull()
    expect(readBody(raw({ ...of('in'), v: '1' }), G)).toBeNull()
  })

  it('reads the claim nobody holds, which is how an arrival asks (referee.ts’s UNCLAIMED)', () => {
    const asks = { v: 1, g: G, r: 7, t: 'ref', said: 'tell', e: 0, by: '' } as const
    expect(readBody(writeBody(asks)!, G)).toEqual(asks)
  })
})

describe('the relay’s limits, read from the relay', () => {
  it('writes the byte limit and the room’s window as labDoor.mjs has them', () => {
    expect(LAB_BYTES).toBe(LAB.bytes)
    expect(ROOM_HZ).toBe(LAB.roomHz)
  })

  it('measures a body in UTF-8 bytes, as the relay does, not in .length', () => {
    const body = (n: number): Body => ({
      ...(of('snap') as Body & { t: 'snap' }),
      s: '😀'.repeat(n),
    })
    const overhead = bytesOf(writeBody(body(0))!)
    /* the most emoji that fit, from the relay's limit and the body's own overhead */
    const fits = Math.floor((LAB.bytes - overhead) / 4)
    const at = writeBody(body(fits))
    expect(at).not.toBeNull()
    expect(bytesOf(at!)).toBeLessThanOrEqual(LAB.bytes)
    /* one more is over by bytes, while its .length is barely half the limit */
    expect(writeBody(body(fits + 1))).toBeNull()
    expect(JSON.stringify(body(fits + 1)).length).toBeLessThan(LAB.bytes * 0.6)
    /* and the plan's own case: 1,100 of them, 4,400 bytes in a string 2,200 long */
    expect(writeBody(body(1100))).toBeNull()
  })
})

/* ── the outbox ──────────────────────────────────────────────────────────────────────────────── */

/** a seeded generator (mulberry32), so a failing case can be run again */
function rng(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/**
 * The most sends inside any window the relay would count as one second: it keeps a send while
 * `now - t < 1000` (labDoor.mjs's `rate`), so two sends exactly 1000 ms apart are never together
 */
function busiest(times: readonly number[]) {
  const t = [...times].sort((a, b) => a - b)
  let most = 0
  for (let i = 0, j = 0; j < t.length; j++) {
    while (t[j] - t[i] >= 1000) i++
    most = Math.max(most, j - i + 1)
  }
  return most
}

const game = (key: string, d = key): Queued => ({ key, ctl: false, to: null, d })
const ctl = (key: string, d = key): Queued => ({ key, ctl: true, to: null, d })

/**
 * One tab's outbox played against a clock: `feed(t)` says what is queued at each millisecond the
 * test chooses, and the outbox is drained then and whenever it asked to be. Returns every send's
 * time and what it sent.
 */
function play(feed: Map<number, Queued[]>, until: number) {
  let o: Outbox = EMPTY_OUTBOX
  let wake: number | null = null
  const sent: { at: number; q: Queued }[] = []
  for (let t = 0; t <= until; t++) {
    const add = feed.get(t)
    if (!add && wake !== t) continue
    for (const q of add ?? []) o = enqueue(o, q)
    const d = drain(o, t)
    o = d.o
    for (const q of d.send) sent.push({ at: t, q })
    wake = d.nextAt
  }
  return { sent, left: o.queue.length }
}

describe('the outbox: what a tab sends, and when', () => {
  it('never sends more than OUT_HZ in any relay second, over 10,000 random enqueues, and reaches it', () => {
    const r = rng(0x6a3e)
    const feed = new Map<number, Queued[]>()
    let n = 0
    let t = 0
    while (n < 10_000) {
      /* bursts and lulls: most gaps are short, some are seconds long */
      t += r() < 0.9 ? Math.floor(r() * 30) : Math.floor(r() * 3000)
      const burst = 1 + Math.floor(r() * 6)
      const q = feed.get(t) ?? []
      for (let i = 0; i < burst && n < 10_000; i++, n++)
        q.push(r() < 0.15 ? ctl(`c${n}`) : game(r() < 0.5 ? `in${n}` : `k${n % 5}`))
      feed.set(t, q)
    }
    const { sent } = play(feed, t + 60_000)
    const times = sent.map((s) => s.at)
    expect(busiest(times)).toBeLessThanOrEqual(OUT_HZ)
    /* the sweep reached the cap, rather than a pace nothing ever needed to hold back */
    expect(busiest(times)).toBe(OUT_HZ)
    expect(sent.length).toBeGreaterThan(5000)
  })

  it('sends a claim queued behind thirty game frames first', () => {
    let o: Outbox = EMPTY_OUTBOX
    for (let i = 0; i < 30; i++) o = enqueue(o, game(`in${i}`))
    o = enqueue(o, ctl('ref', 'the claim'))
    const d = drain(o, 5000)
    expect(d.send[0].d).toBe('the claim')
    expect(d.send.length).toBe(OUT_HZ)
    /* and the rest go a second later, in the order they were queued */
    expect(d.nextAt).toBe(6000)
    const later = drain(d.o, 6000)
    expect(later.send.map((q) => q.d)).toEqual(Array.from({ length: 11 }, (_, i) => `in${19 + i}`))
    expect(later.nextAt).toBeNull()
  })

  it('sends only the later of two game frames with one key, in the first one’s place', () => {
    let o: Outbox = EMPTY_OUTBOX
    o = enqueue(o, game('snap', 'old snapshot'))
    o = enqueue(o, game('in1', 'an input'))
    o = enqueue(o, game('snap', 'new snapshot'))
    expect(drain(o, 0).send.map((q) => q.d)).toEqual(['new snapshot', 'an input'])
  })

  it('keeps two control frames with one key: each is said', () => {
    let o: Outbox = EMPTY_OUTBOX
    o = enqueue(o, ctl('away', 'hidden'))
    o = enqueue(o, ctl('away', 'shown'))
    expect(drain(o, 0).send.map((q) => q.d)).toEqual(['hidden', 'shown'])
  })

  /**
   * Every tab at a table flooding its outbox — far more than it can send — with a tell each
   * second as well, merged as the relay hears them: the expectation is the relay's windows,
   * read from labDoor.mjs, never OUT_HZ times anything
   */
  const flood = (tabs: number) => {
    const all: number[] = []
    for (let tab = 0; tab < tabs; tab++) {
      const feed = new Map<number, Queued[]>()
      for (let t = 0; t < 10_000; t += 10) feed.set(t, [game(`in${tab}-${t}`)])
      for (let t = 0; t < 10_000; t += 1000) feed.get(t)!.push(ctl(`tell${t}`))
      all.push(...play(feed, 10_000).sent.map((s) => s.at))
    }
    return busiest(all)
  }

  it('four seated tabs flooding stay inside the relay’s window for a room', () => {
    expect(flood(4)).toBeLessThanOrEqual(LAB.roomHz)
    /* with room to spare for watchers' tells: a fifth of the window */
    expect(LAB.roomHz - flood(4)).toBeGreaterThanOrEqual(LAB.roomHz / 5)
  })

  it('one account’s two tabs flooding stay inside its window, and one tab inside a socket’s', () => {
    expect(flood(2)).toBeLessThanOrEqual(LAB.personHz)
    expect(flood(1)).toBeLessThanOrEqual(LAB.socketHz)
  })
})
