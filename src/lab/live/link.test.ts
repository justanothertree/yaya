import { describe, expect, it } from 'vitest'
import { LAB } from '../../../server/lib/labDoor.mjs'
import linkSrc from './link.ts?raw'
import relayLinkSrc from './useRelayLink.ts?raw'
import { CONNECT_MS, DELAYS, LOST_MS, capAt, nextTry } from './backoff'
import {
  BACK_ON,
  CONNECTED,
  CONNECTING,
  DOOR_GAVE_UP,
  LOST,
  LOST_ROUND,
  REFUSED,
  UNREACHABLE,
  wakingWords,
  type Refusal,
} from './liveWords'
import {
  BUSY_TRIES,
  DOOR_SLACK_MS,
  DOOR_TRIES,
  KEEP_TRIES_MS,
  LAB_DOOR_MS,
  LINK_OFF,
  REFUSAL_POLICY,
  genOf,
  lineOf,
  linkAfter,
  linksOf,
  readTries,
  storedTries,
  wakeAt,
  wakeTry,
  type Link,
  type LinkAct,
  type LinkEvent,
} from './link'

/**
 * The game-server link as a machine (link.ts), on a fake clock: no socket, no timer. Every number
 * it must keep is read from outside it — the door's 40 s from labDoor.mjs, the minute's six and
 * the loss's minute from backoff.ts, whose own tests read the relay's gate — so a constant typed
 * into link.ts that disagrees goes red here.
 *
 * ⚠️ THE CLOCK NEVER STARTS AT ZERO, the codes are 22 characters that differ at both ends, and
 * the sockets' ids are not in the order they were opened: a machine that leaned on a default
 * reading of any of them would agree with this file by accident (CLAUDE.md §2).
 */

const T0 = 7_340_000
const CODE_A = 'a1Zb2Yc3Xd4We5Vf6Ug7Th'
const CODE_B = 'Q9wE8rT7yU6iO5pA4sD3fG'

/** a link driven by hand: its events, the clock, and every socket it opened */
class Drive {
  l: Link
  now: number
  opens: number[] = []
  acts: LinkAct[] = []
  constructor(l: Link = LINK_OFF, now = T0) {
    this.l = l
    this.now = now
  }
  do(ev: LinkEvent) {
    const r = linkAfter(this.l, ev, this.now)
    this.l = r.l
    this.acts.push(r.act)
    if (r.act.open) this.opens.push(this.now)
    return r.act
  }
  /** the clock to `t`, ticking at every moment the machine asked for on the way */
  to(t: number) {
    for (let w = wakeAt(this.l.s); w !== null && w <= t; w = wakeAt(this.l.s)) {
      this.now = Math.max(this.now, w)
      const before = this.l
      this.do({ e: 'tick' })
      if (this.l === before) break
    }
    this.now = t
    return this
  }
  after(ms: number) {
    return this.to(this.now + ms)
  }
  get gen() {
    return genOf(this.l.s)!
  }
  frame(f: unknown) {
    return this.do({ e: 'frame', gen: this.gen, f })
  }
  close() {
    return this.do({ e: 'close', gen: this.gen })
  }
  welcome(id = 'k3f9q2m8x1z7') {
    return this.frame({ type: 'welcome', id })
  }
  labin(who: { from: string; uid: string }[] = []) {
    return this.frame({ type: 'labin', who })
  }
  /** welcomed and let in */
  in(who: { from: string; uid: string }[] = []) {
    this.welcome()
    return this.labin(who)
  }
  line(roundOn = false) {
    return lineOf(this.l.s, this.now, roundOn)
  }
  get k() {
    return this.l.s.k
  }
}

/** the most sockets inside any minute (half-open, as the relay's gate counts) */
function busiest(times: readonly number[], ms = 60_000) {
  const t = [...times].sort((a, b) => a - b)
  let most = 0
  for (let i = 0, j = 0; j < t.length; j++) {
    while (t[j] - t[i] >= ms) i++
    most = Math.max(most, j - i + 1)
  }
  return most
}

describe('the visit’s first socket, while the relay wakes', () => {
  it('connects for 3 s, counts the wake from then, and gives up at 70 s, not before', () => {
    const d = new Drive()
    d.do({ e: 'want', code: CODE_A })
    expect(d.opens).toEqual([T0])
    expect(d.after(2999).line()).toEqual({ words: CONNECTING, buttons: [] })
    expect(d.after(1).line()).toEqual({ words: wakingWords(3000), buttons: [] })
    expect(d.to(T0 + 37_000).line()?.words).toBe(wakingWords(37_000))
    d.to(T0 + CONNECT_MS - 1)
    expect(d.k).toBe('opening')
    d.to(T0 + CONNECT_MS)
    expect(d.l.s).toEqual({ k: 'gave-up', why: 'unreachable' })
    expect(d.acts.at(-1)).toEqual({ close: true })
    expect(d.line()).toEqual({ words: UNREACHABLE, buttons: ['again', 'alone'] })
    expect(d.opens).toEqual([T0])
  })

  it('keeps the wake’s count through sockets that fail fast, and never says it lost anything', () => {
    for (const how of ['closed before opening', 'welcomed, then closed at the door']) {
      const d = new Drive()
      d.do({ e: 'want', code: CODE_A })
      const lines: string[] = []
      for (let i = 0; i < 40 && d.k !== 'gave-up'; i++) {
        if (d.k === 'opening') {
          d.after(150)
          if (how !== 'closed before opening') d.welcome()
          d.close()
        }
        lines.push(d.line()!.words)
        const at = wakeAt(d.l.s)
        if (at === null) break
        d.after(Math.max(0, Math.min(1500, at - d.now)))
        lines.push(d.line()!.words)
        d.to(at)
      }
      expect(d.l.s, how).toEqual({ k: 'gave-up', why: 'unreachable' })
      /* the line counted from the first socket, and nothing said LOST */
      expect(lines, how).not.toContain(LOST)
      expect(lines.some((w) => w === wakingWords(4650)) || lines.includes(CONNECTING)).toBe(true)
      /* the gap after each fast failure is the link's usual pace, from the first socket on */
      const gaps = d.opens.slice(1).map((t, i) => t - d.opens[i] - 150)
      expect(gaps.slice(0, 5), how).toEqual([...DELAYS])
      /* and it gave up at 70 s of the first socket, by the minute's six on the way */
      expect(d.now - T0, how).toBeLessThan(CONNECT_MS + 15_000)
      expect(
        d.opens.every((t) => t < T0 + CONNECT_MS),
        how,
      ).toBe(true)
      expect(busiest(d.opens)).toBeLessThanOrEqual(6)
    }
  })

  it('says the wake’s count, not "Lost", while a fast failure waits its turn', () => {
    const d = new Drive()
    d.do({ e: 'want', code: CODE_A })
    d.after(4000).close()
    expect(d.k).toBe('due')
    expect(d.line()?.words).toBe(wakingWords(4000))
    d.after(DELAYS[0])
    expect(d.k).toBe('opening')
    expect(d.line()?.words).toBe(wakingWords(5000))
  })
})

describe('a loss', () => {
  /** let in, then lost at `lostAt`: the link's first socket long before */
  const lostAt = (d: Drive) => {
    d.do({ e: 'want', code: CODE_A })
    d.in()
    d.after(120_000).close()
    return d.now
  }

  it('says LOST, tries at 1, 2, 4, 8, 15 and 15 s, and says BACK_ON when it is back', () => {
    const d = new Drive()
    const lost = lostAt(d)
    expect(d.line()).toEqual({ words: LOST, buttons: [] })
    for (const gap of [1000, 2000, 4000, 8000]) {
      d.after(gap)
      expect(d.k).toBe('opening')
      expect(d.line()?.words).toBe(LOST)
      d.close()
    }
    d.after(15_000)
    d.welcome()
    expect(d.line()?.words).toBe(LOST)
    expect(d.labin()).toMatchObject({ said: BACK_ON })
    expect(d.k).toBe('in')
    expect(d.opens.slice(1).map((t) => t - lost)).toEqual([1000, 3000, 7000, 15_000, 30_000])
  })

  it('gives a try late in a loss only what is left of the round’s minute, opening and at the door', () => {
    for (const door of [false, true]) {
      const d = new Drive()
      const lost = lostAt(d)
      /* each try refused the moment it opens, until the one at 45 s */
      for (let i = 0; i < 5; i++) {
        d.to(wakeAt(d.l.s)!)
        d.close()
      }
      d.to(wakeAt(d.l.s)!)
      expect(d.now - lost).toBe(45_000)
      if (door) {
        d.after(5000).welcome()
        expect(d.k).toBe('door')
      }
      /* not the 70 s a first socket has, nor the door's 50 */
      expect(wakeAt(d.l.s), `door ${door}`).toBe(lost + LOST_MS)
      d.to(lost + LOST_MS - 1)
      expect(d.k).toBe(door ? 'door' : 'opening')
      d.to(lost + LOST_MS)
      expect(d.l.s, `door ${door}`).toEqual({ k: 'gave-up', why: 'lost' })
      expect(d.line(true)).toEqual({ words: LOST_ROUND, buttons: ['again'] })
      expect(d.line(false)).toEqual({ words: UNREACHABLE, buttons: ['again'] })
    }
  })

  it('comes back by itself once the round is over, through the minute’s six', () => {
    const d = new Drive()
    lostAt(d)
    for (let i = 0; i < 6; i++) {
      d.to(wakeAt(d.l.s)!)
      d.close()
    }
    expect(d.l.s).toEqual({ k: 'gave-up', why: 'lost' })
    /* the loss's six tries filled the minute: the round's end asks the same gate, and waits */
    const n = d.opens.length
    d.after(2000).do({ e: 'roundOver' })
    expect(d.opens.length).toBe(n)
    expect(d.line()).toEqual({ words: REFUSED['rate-limited'], buttons: [] })
    d.to(wakeAt(d.l.s)!)
    expect(d.opens.length).toBe(n + 1)
    expect(d.k).toBe('opening')
    expect(d.now).toBe(d.opens.at(-7)! + 60_000)
    expect(busiest(d.opens)).toBe(6)
    /* a link that gave up for any other reason waits for Try again */
    const u = new Drive()
    u.do({ e: 'want', code: CODE_A })
    u.to(T0 + CONNECT_MS)
    u.do({ e: 'roundOver' })
    expect(u.l.s).toEqual({ k: 'gave-up', why: 'unreachable' })
  })

  it('ignores a late close from the last socket while the next one opens', () => {
    const d = new Drive()
    d.do({ e: 'want', code: CODE_A })
    const old = d.gen
    d.do({ e: 'want', code: CODE_B })
    expect(d.acts.at(-1)).toMatchObject({ close: true, open: { gen: old + 1, code: CODE_B } })
    const before = d.l
    d.do({ e: 'close', gen: old })
    d.do({ e: 'frame', gen: old, f: { type: 'error', code: 'lab-full' } })
    d.do({ e: 'frame', gen: old, f: { type: 'welcome', id: 'stale1234567' } })
    expect(d.l).toBe(before)
    d.in()
    expect(d.k).toBe('in')
  })
})

describe('the door', () => {
  it('waits LAB_DOOR_MS and its slack from welcome, then takes the silence as door-unavailable', () => {
    expect(LAB_DOOR_MS).toBe(LAB.doorMs)
    const d = new Drive()
    d.do({ e: 'want', code: CODE_A })
    /* the socket took 20 s to open: the door's time starts at welcome, not at the open */
    d.after(20_000).welcome()
    expect(d.line()).toEqual({ words: CONNECTING, buttons: [] })
    const welcomed = d.now
    d.to(welcomed + LAB_DOOR_MS + DOOR_SLACK_MS - 1)
    expect(d.k).toBe('door')
    d.to(welcomed + LAB_DOOR_MS + DOOR_SLACK_MS)
    expect(d.acts.at(-1)).toMatchObject({ close: true })
    expect(d.l.s).toMatchObject({ k: 'refused', code: 'door-unavailable' })
    expect(d.line()).toEqual({ words: REFUSED['door-unavailable'], buttons: [] })
  })

  it('closes the socket at once on an error, with no close ever arriving', () => {
    const d = new Drive()
    d.do({ e: 'want', code: CODE_A })
    d.welcome()
    expect(d.frame({ type: 'error', code: 'not-friends', message: 'x' })).toEqual({ close: true })
    expect(d.l.s).toMatchObject({ k: 'refused', code: 'not-friends', retryAt: null })
    expect(d.line()).toEqual({ words: REFUSED['not-friends'], buttons: ['alone'] })
    /* and the relay's rate gate answers before any welcome */
    const r = new Drive()
    r.do({ e: 'want', code: CODE_A })
    expect(r.frame({ type: 'error', code: 'rate-limited' })).toEqual({ close: true })
    expect(r.k).toBe('refused')
  })

  it('takes no notice of the relay’s errors that keep a socket open', () => {
    const d = new Drive()
    d.do({ e: 'want', code: CODE_A })
    d.in()
    const before = d.l
    d.frame({ type: 'error', code: 'msg-too-large' })
    d.frame({ type: 'error', code: 'bad-message' })
    d.frame({ type: 'error', code: 'toString' })
    expect(d.l).toBe(before)
  })

  it('keeps the room as linksAfter builds it, and nothing once my socket closes', () => {
    const d = new Drive()
    d.do({ e: 'want', code: CODE_A })
    d.welcome('m7p2q9r4s1t8')
    const act = d.labin([
      { from: 'zz41k0a9b2c3', uid: 'ann-77d1' },
      { from: '0b7c1d2e3f4a', uid: 'bo-2e09' },
    ])
    expect(act).toMatchObject({ said: CONNECTED, room: { type: 'labin' } })
    d.frame({ type: 'lab-here', from: 'c9d8e7f6a5b4', uid: 'bo-2e09' })
    d.frame({ type: 'lab-gone', from: 'zz41k0a9b2c3' })
    expect(linksOf(d.l.s)).toEqual(
      new Map([
        ['0b7c1d2e3f4a', 'bo-2e09'],
        ['c9d8e7f6a5b4', 'bo-2e09'],
      ]),
    )
    /* who was there before me, as the labin said and less whoever has gone */
    expect(d.l.s).toMatchObject({ before: new Set(['0b7c1d2e3f4a']) })
    d.close()
    expect(linksOf(d.l.s)).toBeNull()
  })
})

describe('what each refusal does', () => {
  it('has a policy for every refusal liveWords can say', () => {
    const codes = Object.keys(REFUSED).sort()
    expect(codes.length).toBe(11)
    expect(Object.keys(REFUSAL_POLICY).sort()).toEqual(codes)
    for (const code of codes as Refusal[]) {
      const d = new Drive()
      d.do({ e: 'want', code: CODE_A })
      d.welcome()
      d.frame({ type: 'error', code })
      expect(d.k === 'refused' || d.k === 'gave-up', code).toBe(true)
      expect(d.line()?.words, code).toBe(REFUSED[code])
    }
  })

  it('tries door-unavailable three times at nextTry’s pace, then says so with Try again', () => {
    expect(DOOR_TRIES).toBe(3)
    const d = new Drive()
    d.do({ e: 'want', code: CODE_A })
    const start: number[] = []
    for (let i = 0; i < 6 && d.k !== 'gave-up'; i++) {
      if (d.k !== 'opening') d.to(wakeAt(d.l.s)!)
      d.after(300).welcome()
      d.after(200).frame({ type: 'error', code: 'door-unavailable' })
      start.push(d.now)
    }
    expect(d.l.s).toEqual({ k: 'gave-up', why: 'door' })
    expect(d.opens.length).toBe(DOOR_TRIES)
    expect(d.line()).toEqual({ words: DOOR_GAVE_UP, buttons: ['again'] })
    /* each retry when nextTry says, counted from the run's first refusal */
    const tries = [d.opens[0]]
    expect(d.opens[1]).toBe(nextTry(tries, start[0], start[0]))
    expect(d.opens[2]).toBe(nextTry([...tries, d.opens[1]], start[0], start[1]))
    d.do({ e: 'retry' })
    expect(d.k).toBe('opening')
  })

  it('waits the minute after rate-limited', () => {
    const d = new Drive()
    d.do({ e: 'want', code: CODE_A })
    d.after(40).frame({ type: 'error', code: 'rate-limited' })
    const refused = d.now
    d.to(refused + 59_999)
    expect(d.opens.length).toBe(1)
    expect(d.line()).toEqual({ words: REFUSED['rate-limited'], buttons: [] })
    d.to(refused + 60_000)
    expect(d.opens).toEqual([T0, refused + 60_000])
  })

  it('tries lab-busy and too-many-rooms each minute, five times, and then not by itself', () => {
    for (const code of ['lab-busy', 'too-many-rooms'] as const) {
      const d = new Drive()
      d.do({ e: 'want', code: CODE_A })
      for (let i = 0; i < 12; i++) {
        if (d.k === 'opening') {
          d.welcome()
          d.frame({ type: 'error', code })
        }
        const w = wakeAt(d.l.s)
        if (w === null) break
        d.to(w)
      }
      expect(d.opens.length, code).toBe(1 + BUSY_TRIES)
      expect(
        d.opens.slice(1).map((t, i) => t - d.opens[i]),
        code,
      ).toEqual(Array(BUSY_TRIES).fill(60_000))
      d.after(600_000)
      expect(d.opens.length, code).toBe(1 + BUSY_TRIES)
      expect(d.line()?.words).toBe(REFUSED[code])
    }
  })

  it('never tries lab-full again until the table’s code changes', () => {
    const d = new Drive()
    d.do({ e: 'want', code: CODE_A })
    d.welcome()
    d.frame({ type: 'error', code: 'lab-full' })
    d.after(3_600_000)
    d.do({ e: 'want', code: CODE_A })
    expect(d.opens.length).toBe(1)
    expect(d.line()).toEqual({ words: REFUSED['lab-full'], buttons: [] })
    d.do({ e: 'want', code: CODE_B })
    expect(d.opens.length).toBe(2)
  })

  it('offers Reload for this browser’s own mistakes and a later version, and nothing by itself', () => {
    for (const code of ['one-table', 'bad-room'] as const) {
      const d = new Drive()
      d.do({ e: 'want', code: CODE_A })
      d.frame({ type: 'error', code })
      expect(d.line(), code).toEqual({ words: REFUSED[code], buttons: ['reload'] })
      expect(wakeAt(d.l.s)).toBeNull()
    }
    const v = new Drive()
    v.do({ e: 'want', code: CODE_A })
    v.in()
    expect(v.do({ e: 'version', gen: v.gen })).toEqual({ close: true })
    expect(v.line()).toEqual({ words: REFUSED.version, buttons: ['reload'] })
    /* a version from a socket already left changes nothing */
    v.do({ e: 'retry' })
    const now = v.l
    v.do({ e: 'version', gen: v.gen - 1 })
    expect(v.l).toBe(now)
  })
})

describe('the minute’s six, on every path to a socket', () => {
  /** six sockets inside a minute: a link that flapped, each lost the moment it was back */
  const six = () => {
    const d = new Drive()
    d.do({ e: 'want', code: CODE_A })
    for (let i = 0; i < 5; i++) {
      d.after(500).in()
      d.after(500).close()
      d.to(wakeAt(d.l.s)!)
    }
    expect(d.opens.length).toBe(6)
    expect(d.opens.at(-1)! - d.opens[0]).toBeLessThan(60_000)
    return d
  }

  it('holds Try again until the sixth-oldest socket is a minute old, and says why meanwhile', () => {
    const d = six()
    d.welcome()
    d.frame({ type: 'error', code: 'too-many-places' })
    expect(d.line()?.buttons).toEqual(['again'])
    d.do({ e: 'retry' })
    expect(d.opens.length).toBe(6)
    expect(d.k).toBe('due')
    expect(d.line()).toEqual({ words: REFUSED['rate-limited'], buttons: [] })
    const free = d.opens[0] + 60_000
    d.to(free - 1)
    expect(d.opens.length).toBe(6)
    d.to(free)
    expect(d.opens.at(-1)).toBe(free)
    expect(d.line()?.words).toBe(CONNECTING)
  })

  it('holds a new table’s code the same way', () => {
    const d = six()
    d.do({ e: 'want', code: CODE_B })
    expect(d.acts.at(-1)).toEqual({ close: true })
    expect(d.k).toBe('due')
    d.to(d.opens[0] + 60_000)
    expect(d.opens.length).toBe(7)
    expect(busiest(d.opens)).toBe(6)
  })

  it('holds the first socket after a reload whose page opened six', () => {
    const d = six()
    /* the page goes; the next one's clock starts again from nothing, 2 s later */
    const origin = 1_765_000_000_000
    const raw = storedTries(d.l.tries, origin)
    expect(raw).not.toContain(CODE_A)
    const at = origin + d.now + 2000
    const tries = readTries(raw, at, 0)
    expect(tries.length).toBe(6)
    const r = new Drive({ ...LINK_OFF, tries }, 0)
    r.do({ e: 'want', code: CODE_A })
    expect(r.opens).toEqual([])
    expect(r.line()?.words).toBe(REFUSED['rate-limited'])
    r.to(wakeAt(r.l.s)!)
    /* the moment the first of the six is a minute old, on the old page's clock */
    expect(at + r.now).toBe(origin + d.opens[0] + 60_000)
    expect(r.opens.length).toBe(1)
  })

  it('reads back only times, from the last two minutes, and nothing it cannot read', () => {
    expect(readTries('not json', 0, 0)).toEqual([])
    expect(readTries('{"a":1}', 0, 0)).toEqual([])
    expect(readTries('[1000, "x", null, 999000, 1000001]', 0, 1_000_000)).toEqual([999_000])
    expect(readTries(null, 0, 0)).toEqual([])
    expect(KEEP_TRIES_MS).toBeGreaterThanOrEqual(CONNECT_MS + 60_000 - 60_000)
  })
})

/* ── a link's whole life ─────────────────────────────────────────────────────────────────────── */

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

const CODES: Refusal[] = Object.keys(REFUSED) as Refusal[]

/**
 * A life of `events` things a person or the relay does: sockets that hang, fail fast, are let in
 * and lost, refused with every code, silent at the door; the game server down for a while; Try
 * again pressed, the table's code changing, the round ending, and the page reloaded, with the
 * times carried through sessionStorage as useRelayLink carries them. Every socket opened is
 * recorded on one absolute clock.
 */
function life(seed: number, events: number) {
  const r = rng(seed)
  let origin = 1_765_000_000_000 + Math.floor(r() * 1e9)
  let d = new Drive(LINK_OFF, Math.floor(r() * 1e6))
  const opens: number[] = []
  let code = 0
  const codeOf = () => `${'ABCDEFGHIJ'[code % 10]}${String(code).padStart(21, 'x')}`
  d.do({ e: 'want', code: codeOf() })
  /** what the relay will do to the socket now opening, and when */
  let fate: { at: number; gen: number; f: (d: Drive) => void } | null = null
  let opened = d.opens.length
  const seen = {
    retry: 0,
    code: 0,
    reload: 0,
    roundOver: 0,
    roundOverLost: 0,
    roundOverHeld: 0,
    down: 0,
  }
  /* the game server down until then: every socket fails fast, which is what makes a link give
     up mid-loss with the minute's six full */
  let downUntil = -Infinity
  const plan = () => {
    const gen = genOf(d.l.s)!
    if (d.now < downUntil) {
      fate = { at: d.now + Math.floor(r() * 500), gen, f: (d) => d.close() }
      return
    }
    const x = r()
    const soon = d.now + Math.floor(r() * 2000)
    if (x < 0.2)
      fate = null // hangs
    else if (x < 0.4) fate = { at: soon, gen, f: (d) => d.close() }
    else if (x < 0.65)
      fate = {
        at: soon,
        gen,
        f: (d) => {
          d.in()
          const until = d.now + Math.floor(r() * 30_000)
          fate = { at: until, gen, f: (d) => d.close() }
        },
      }
    else if (x < 0.9)
      fate = {
        at: soon,
        gen,
        f: (d) => {
          d.welcome()
          d.frame({ type: 'error', code: CODES[Math.floor(r() * CODES.length)] })
        },
      }
    else fate = { at: soon, gen, f: (d) => d.welcome() } // silent at the door
  }
  if (d.opens.length) plan()
  const lostMid = () => d.l.s.k === 'gave-up' && d.l.s.why === 'lost'
  /* ⚠️ AND THE ROUND'S END IS DRAWN WHERE IT DOES SOMETHING. It opens only a link given up
     mid-loss, and it was drawn after Try again's half (x < 0.15 lies inside x < 0.5), so it could
     never land there: every roundOver this sweep made was a no-op, and a path through it skipping
     the cap stayed green. So a round may end within 3 s of the link giving up mid-loss (the moment
     the minute's six is most likely full: the link gives up when no try can land in time), and
     the person's own draw offers it first there too */
  let roundEnds: number | null = null
  let wasLost = false
  /** the round ends on a link given up mid-loss: counted, and whether the minute's six was full */
  const roundOverLost = () => {
    if (capAt(d.l.tries, d.now) > d.now) seen.roundOverHeld++
    d.do({ e: 'roundOver' })
    seen.roundOver++
    seen.roundOverLost++
  }
  for (let i = 0; i < events; i++) {
    /* the person: mostly waiting, sometimes pressing or moving or reloading */
    const wait = r() < 0.7 ? Math.floor(r() * 4000) : Math.floor(r() * 40_000)
    const until = d.now + wait
    for (;;) {
      const w = wakeAt(d.l.s)
      const f = fate as { at: number; gen: number; f: (d: Drive) => void } | null
      const fAt = f && f.gen === genOf(d.l.s) ? f.at : Infinity
      const next = Math.min(w ?? Infinity, fAt, roundEnds ?? Infinity)
      if (next > until) break
      if (roundEnds !== null && roundEnds <= Math.min(w ?? Infinity, fAt)) {
        d.now = Math.max(d.now, roundEnds)
        roundEnds = null
        if (lostMid()) roundOverLost()
      } else if (f && f.gen === genOf(d.l.s) && f.at <= (w ?? Infinity)) {
        d.now = Math.max(d.now, f.at)
        fate = null
        f.f(d)
      } else d.to(Math.max(d.now, w!))
      if (lostMid() && !wasLost && r() < 0.5) roundEnds = d.now + Math.floor(r() * 3000)
      wasLost = lostMid()
      if (d.opens.length > opened) {
        for (const t of d.opens.slice(opened)) opens.push(origin + t)
        opened = d.opens.length
        plan()
      }
    }
    d.now = until
    const x = r()
    const stuck = d.k === 'gave-up' || d.k === 'refused'
    if (lostMid() && x < 0.25) roundOverLost()
    else if (stuck && x < 0.5) {
      d.do({ e: 'retry' })
      seen.retry++
    } else if (x < 0.1) {
      code++
      d.do({ e: 'want', code: codeOf() })
      seen.code++
    } else if (x < 0.15) {
      d.do({ e: 'roundOver' })
      seen.roundOver++
    } else if (x < 0.27) {
      /* a reload: the page goes, the next one's clock starts again, and the link with it */
      const raw = storedTries(d.l.tries, origin)
      const gone = d.now + Math.floor(r() * 3000)
      origin += gone
      d = new Drive({ ...LINK_OFF, tries: readTries(raw, origin, 0) }, 0)
      opened = 0
      fate = null
      roundEnds = null
      wasLost = false
      downUntil = -Infinity
      d.do({ e: 'want', code: codeOf() })
      seen.reload++
    } else if (x < 0.32) {
      /* the game server goes down for a while, taking a socket that was in with it */
      downUntil = d.now + 30_000 + Math.floor(r() * 60_000)
      if (d.k === 'in') d.close()
      seen.down++
    }
    if (d.opens.length > opened) {
      for (const t of d.opens.slice(opened)) opens.push(origin + t)
      opened = d.opens.length
      plan()
    }
  }
  return { opens, seen }
}

describe('a link’s whole life, swept', () => {
  it('never opens a seventh socket in any minute, through presses, new codes and reloads', () => {
    let most = 0
    let sockets = 0
    const seen = {
      retry: 0,
      code: 0,
      reload: 0,
      roundOver: 0,
      roundOverLost: 0,
      roundOverHeld: 0,
      down: 0,
    }
    for (let seed = 1; seed <= 60; seed++) {
      const l = life(seed, 400)
      const b = busiest(l.opens)
      expect(b, `seed ${seed}`).toBeLessThanOrEqual(6)
      most = Math.max(most, b)
      sockets += l.opens.length
      for (const k of Object.keys(seen) as (keyof typeof seen)[]) seen[k] += l.seen[k]
      /* every life presses, moves and reloads enough to count */
      expect(l.seen.retry, `seed ${seed}`).toBeGreaterThanOrEqual(20)
      expect(l.seen.code, `seed ${seed}`).toBeGreaterThanOrEqual(10)
      expect(l.seen.reload, `seed ${seed}`).toBeGreaterThanOrEqual(10)
    }
    /* and the round's end landed where it does something, on a link given up mid-loss: 83 times
       over the sixty lives, 12 of them with the minute's six full, where only the cap stands
       between it and a seventh socket. Asked of the total, since most lives give up mid-loss once
       or not at all */
    expect(seen.roundOverLost).toBeGreaterThanOrEqual(60)
    expect(seen.roundOverHeld).toBeGreaterThanOrEqual(8)
    /* and the sweep reached the cap, rather than a pace nothing ever needed to hold back */
    expect(most).toBe(6)
    expect(sockets).toBeGreaterThan(60 * 50)
  })

  it('wakeTry over LOST_MS is nextTry, on every call a sweep makes', () => {
    const r = rng(0x77a1)
    let calls = 0
    let nulls = 0
    for (let n = 0; n < 4000; n++) {
      const base = Math.floor(r() * 1e6)
      const tries = Array.from(
        { length: Math.floor(r() * 9) },
        () => base + Math.floor(r() * 90_000),
      )
      const since = base + Math.floor(r() * 90_000)
      const now = since + Math.floor(r() * 70_000)
      const a = wakeTry(tries, since, now, LOST_MS)
      expect(a).toBe(nextTry(tries, since, now))
      calls++
      if (a === null) nulls++
    }
    expect(calls).toBe(4000)
    expect(nulls).toBeGreaterThan(100)
    expect(nulls).toBeLessThan(3900)
  })
})

describe('no seq is read as a clock', () => {
  /* a tripwire only: an alias evades it, and the rule itself is kept by review (the doc, step 6) */
  it('finds no `.seq` in the link or its wiring', () => {
    expect(linkSrc).not.toMatch(/\.seq\b/)
    expect(relayLinkSrc).not.toMatch(/\.seq\b/)
    expect(linkSrc.length).toBeGreaterThan(5000)
    expect(relayLinkSrc.length).toBeGreaterThan(1000)
  })
})
