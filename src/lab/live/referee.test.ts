import { describe, expect, it } from 'vitest'
import {
  PACE_MS,
  act,
  captainOf,
  hostOf,
  openChairs,
  present,
  receive,
  type Ask,
  type Chairs,
  type Live,
  type LiveRules,
} from './chairs'
import {
  handover,
  linkedOf,
  linksAfter,
  refereeOf,
  takes,
  type Epoch,
  type LinkFrame,
  type Links,
} from './referee'

/*
 * Who runs a round (referee.ts), asked of tables and of a relay rather than of the rule's own
 * arithmetic.
 *
 * The cast is the dev call's, with a watcher below them all: Al …0000 < Bo …0001 < Ann …0002 <
 * Cy …0003 < Dee …0004. Nobody sits in id order, so a chair-order answer cannot pass for a lowest-id
 * one, and Al is on every relay here and never seated, so a rule that reads the relay's roster
 * alone picks him.
 *
 * ⚠️ THE EXPECTATIONS ARE NAMES, OR BIGINTS. A named case says who it must be ("Ann: the lowest id
 * seated and left"), and the sweeps build every id from a BigInt and expect the smallest number,
 * which shares nothing with the string comparison the code makes (roomLowest.test.ts's method).
 */
const AL = '00000000-0000-0000-0000-000000000000'
const BO = '00000000-0000-0000-0000-000000000001'
const ANN = '00000000-0000-0000-0000-000000000002'
const CY = '00000000-0000-0000-0000-000000000003'
const DEE = '00000000-0000-0000-0000-000000000004'

const set = (...ids: string[]) => new Set(ids)
const NOBODY = set()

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
const shuffle = <T>(r: () => number, xs: readonly T[]) => {
  const out = [...xs]
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1))
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out
}

/* ── the relay's room, in memory ─────────────────────────────────────────────────────────────── */

/**
 * The relay's Lab room as its frames say it (ws-server.js, labDoor.mjs): an arrival let in hears
 * `labin {who}` naming every other socket let in, the others hear `lab-here {from, uid}`, a socket
 * going is `lab-gone {from}` to the rest, and a `lab` frame goes to everybody else let in with
 * `from` and `uid` written by the relay. One socket per link; a tab whose link drops opens another.
 * Each socket's frames arrive in the order the relay sent them, as on a WebSocket.
 */
type Frame = LinkFrame | { type: 'lab'; from: string; uid: string; d: string }

/** a browser at the table: its link, who it believes is referee, and the rule it runs */
type Tab = {
  me: string
  sock: string | null
  links: Links
  held: Epoch
  away: Set<string>
}

function relay(starters: (string | null)[]) {
  const sockets = new Map<string, { uid: string; inbox: Frame[] }>()
  const tabs = new Map<string, Tab>()
  /** every `lab` frame the relay forwarded, by sender */
  const sent: { by: string; d: Epoch }[] = []
  let next = 0
  /** the rule runs only while a round is on: before start(), a link opening is just a link */
  let started = false
  const to = (sock: string, f: Frame) => sockets.get(sock)?.inbox.push(f)

  const r = {
    tabs,
    sent,
    tab: (uid: string) => tabs.get(uid)!,
    /** a tab opens its link and is let in */
    join(uid: string) {
      const sock = `${uid.slice(-1)}-${++next}`
      const who = [...sockets].map(([from, s]) => ({ from, uid: s.uid }))
      sockets.set(sock, { uid, inbox: [{ type: 'labin', who }] })
      for (const [other] of sockets)
        if (other !== sock) to(other, { type: 'lab-here', from: sock, uid })
      const t = tabs.get(uid)
      if (t) {
        t.sock = sock
        t.links = new Map()
      } else tabs.set(uid, { me: uid, sock, links: new Map(), held: { e: 0, by: '' }, away: set() })
    },
    /** a tab's link closes (it hung up, followed the bus, or dropped) */
    leave(uid: string) {
      const t = r.tab(uid)
      if (!t.sock) return
      sockets.delete(t.sock)
      for (const [other] of sockets) to(other, { type: 'lab-gone', from: t.sock })
      t.sock = null
      t.links = new Map()
    },
    /** every tab works out the round's first referee from what its link knows: epoch 0 */
    start() {
      started = true
      for (const t of tabs.values())
        t.held = {
          e: 0,
          by: refereeOf(starters, linkedOf(t.links, t.sock ? t.me : null), t.away) ?? '',
        }
    },
    /** one frame off one tab's link, and the rule run on what it says */
    step(uid: string) {
      const t = r.tab(uid)
      const f = t.sock ? sockets.get(t.sock)?.inbox.shift() : undefined
      if (!f) return false
      if (f.type === 'lab') {
        const claim = JSON.parse(f.d) as Epoch
        if (takes(t.held, claim)) t.held = claim
        return true
      }
      t.links = linksAfter(t.links, f)
      if (!started) return true
      const mine = handover(t.me, t.held, starters, linkedOf(t.links, t.me), t.away)
      if (mine) {
        t.held = mine
        sent.push({ by: t.me, d: mine })
        for (const [other] of sockets)
          if (other !== t.sock)
            to(other, { type: 'lab', from: t.sock!, uid: t.me, d: JSON.stringify(mine) })
      }
      return true
    },
    /** every tab reads everything waiting, in `order`, round and round until nothing is */
    settle(order: string[] = [...tabs.keys()]) {
      for (let guard = 0; guard < 1000; guard++)
        if (!order.map((uid) => r.step(uid)).some(Boolean)) return
      throw new Error('the relay never went quiet')
    },
    helds: () =>
      new Set([...tabs.values()].filter((t) => t.sock).map((t) => JSON.stringify(t.held))),
  }
  return r
}

/* ── the link's roster ───────────────────────────────────────────────────────────────────────── */

describe("who is linked: the relay's frames, by socket", () => {
  const two: Links = linksAfter(new Map(), {
    type: 'labin',
    who: [
      { from: 's1', uid: BO },
      { from: 's2', uid: ANN },
    ],
  })

  it('is everybody labin names, and me only while my own link is up', () => {
    expect(linkedOf(two, CY)).toEqual(set(BO, ANN, CY))
    expect(linkedOf(two, null)).toEqual(set(BO, ANN))
  })

  it('adds an arrival and takes away only the socket that went', () => {
    const three = linksAfter(two, { type: 'lab-here', from: 's3', uid: DEE })
    expect(linkedOf(three, null)).toEqual(set(BO, ANN, DEE))
    expect(linkedOf(linksAfter(three, { type: 'lab-gone', from: 's2' }), null)).toEqual(
      set(BO, DEE),
    )
  })

  it('keeps somebody linked while any socket of theirs is: a reload, new before old', () => {
    // Bo reloads: the relay lets his new socket in before his old one's close lands
    const both = linksAfter(two, { type: 'lab-here', from: 's9', uid: BO })
    const after = linksAfter(both, { type: 'lab-gone', from: 's1' })
    expect(linkedOf(after, null)).toEqual(set(BO, ANN))
    // the other way round he really was gone for a moment, and is back
    const gone = linksAfter(two, { type: 'lab-gone', from: 's1' })
    expect(linkedOf(gone, null)).toEqual(set(ANN))
    expect(linkedOf(linksAfter(gone, { type: 'lab-here', from: 's9', uid: BO }), null)).toEqual(
      set(BO, ANN),
    )
  })

  it('starts again from what labin says when a link opens anew', () => {
    const fresh = linksAfter(two, { type: 'labin', who: [{ from: 's7', uid: DEE }] })
    expect(linkedOf(fresh, null)).toEqual(set(DEE))
  })

  it('changes nothing for a socket it never heard of', () => {
    expect(linkedOf(linksAfter(two, { type: 'lab-gone', from: 'nobody' }), null)).toEqual(
      set(BO, ANN),
    )
  })
})

/* ── the rule ────────────────────────────────────────────────────────────────────────────────── */

describe('5.3 takes: which claim to be referee wins', () => {
  it('a higher epoch wins, whoever made it', () => {
    expect(takes({ e: 1, by: BO }, { e: 2, by: DEE })).toBe(true)
  })
  it('an equal epoch goes to the lower id, and never the other way', () => {
    expect(takes({ e: 1, by: CY }, { e: 1, by: ANN })).toBe(true)
    expect(takes({ e: 1, by: ANN }, { e: 1, by: CY })).toBe(false)
  })
  it('an older epoch is ignored, however low its id', () => {
    expect(takes({ e: 2, by: DEE }, { e: 1, by: AL })).toBe(false)
  })
  it('hearing the claim I hold again changes nothing', () => {
    expect(takes({ e: 3, by: ANN }, { e: 3, by: ANN })).toBe(false)
  })
})

describe('5.4 refereeOf never returns a watcher', () => {
  it('not even one with the lowest id in the room, linked and present', () => {
    // Cy, Ann and Bo seated out of id order, a computer in the fourth chair; Al watches
    expect(refereeOf([CY, ANN, BO, null], set(AL, BO, ANN, CY), NOBODY)).toBe(BO)
  })
  it('nor anybody who is not linked, seated or not', () => {
    expect(refereeOf([CY, ANN, BO, null], set(AL, ANN, CY), NOBODY)).toBe(ANN)
    expect(refereeOf([CY, ANN, BO, null], set(AL), NOBODY)).toBeNull()
  })
})

describe('5.5 the away are skipped, and a referee back from away does not take the role back', () => {
  const seated = [DEE, BO, CY, ANN]
  const linked = set(AL, BO, ANN, CY, DEE)

  it('skips the away', () => {
    expect(refereeOf(seated, linked, set(BO))).toBe(ANN)
    expect(refereeOf(seated, linked, set(BO, ANN, AL))).toBe(CY)
  })

  it('hands over when the referee goes away, to the next, one epoch on', () => {
    const held = { e: 0, by: BO }
    expect(handover(ANN, held, seated, linked, set(BO))).toEqual({ e: 1, by: ANN })
    for (const me of [AL, BO, CY, DEE])
      expect(handover(me, held, seated, linked, set(BO))).toBeNull()
  })

  it('leaves the role with Ann when Bo comes back mid-round, on every tab, his own included', () => {
    const held = { e: 1, by: ANN }
    for (const me of [AL, BO, ANN, CY, DEE])
      expect(handover(me, held, seated, linked, NOBODY)).toBeNull()
  })

  it('never has the away referee claim it for themselves', () => {
    // Bo's own tab knows he is away; the role is not his to keep or take
    expect(handover(BO, { e: 0, by: ANN }, seated, linked, set(BO, ANN))).toBeNull()
  })
})

describe('5.6 the referee leaves: everyone agrees on the next within one message', () => {
  it('three seated and a lower-id watcher, over the relay: Ann, epoch 1, one claim', () => {
    const r = relay([CY, ANN, BO, null])
    for (const uid of [CY, AL, BO, ANN]) r.join(uid)
    r.settle()
    r.start()
    expect(r.helds()).toEqual(set(JSON.stringify({ e: 0, by: BO })))
    expect(r.sent).toEqual([])

    r.leave(BO)
    r.settle()
    // Ann: the lowest id seated and left. Al is lower and only watching
    expect(r.sent).toEqual([{ by: ANN, d: { e: 1, by: ANN } }])
    expect(r.helds()).toEqual(set(JSON.stringify({ e: 1, by: ANN })))
  })

  it('agrees whichever tab reads the news first', () => {
    for (const order of [
      [AL, ANN, CY],
      [CY, AL, ANN],
      [ANN, CY, AL],
    ]) {
      const r = relay([CY, ANN, BO, null])
      for (const uid of [CY, AL, BO, ANN]) r.join(uid)
      r.settle()
      r.start()
      r.leave(BO)
      r.settle(order)
      expect(r.sent.length).toBe(1)
      expect(r.helds()).toEqual(set(JSON.stringify({ e: 1, by: ANN })))
    }
  })
})

describe('5.7 two tabs that each believe they are referee converge on the lower id', () => {
  /**
   * Ann's link blips and Bo, the referee, leaves while it is down. Cy heard Ann's old socket go
   * and then Bo's, so by her link nobody seated is left but her: she claims epoch 1. Ann's new
   * link opens after Bo has gone (she never hears his lab-gone: her labin simply lacks him), so by
   * hers she is the lowest left: she claims epoch 1 too.
   */
  function blip(order: string[]) {
    const r = relay([CY, ANN, BO, null])
    for (const uid of [CY, AL, BO, ANN]) r.join(uid)
    r.settle()
    r.start()
    r.leave(ANN)
    r.leave(BO)
    r.join(ANN)
    r.settle(order)
    return r
  }

  it('Cy and Ann both claim, and every tab ends with Ann', () => {
    for (const order of [
      [CY, ANN, AL],
      [ANN, CY, AL],
      [AL, CY, ANN],
    ]) {
      const r = blip(order)
      expect(new Set(r.sent.map((s) => s.by))).toEqual(set(CY, ANN))
      expect(r.sent.every((s) => s.d.e === 1)).toBe(true)
      expect(r.helds()).toEqual(set(JSON.stringify({ e: 1, by: ANN })))
    }
  })
})

describe('5.8 the table host, the captain and the referee are three different people', () => {
  type Opts = { target: number }
  type Result = { winner: number }
  const stack: LiveRules<Opts> = {
    sub: 'stack',
    n: 4,
    modes: ['versus', 'together'],
    levels: ['easy', 'fair', 'hard'],
    readOpts: (x) =>
      x && typeof x === 'object' && Number.isInteger((x as Opts).target)
        ? { target: (x as Opts).target }
        : null,
    fresh: { target: 40 },
    canStart: (c) => (c.chairs.filter((ch) => ch.id !== null).length >= 2 ? null : 'Two players.'),
    takeMidRound: false,
    readResult: (x) =>
      x && typeof x === 'object' && Number.isInteger((x as Result).winner)
        ? { winner: (x as Result).winner }
        : null,
  }

  it('Al hosts and watches, Cy sat first, Bo referees, and the round Bo runs ends everywhere', () => {
    const ids = [AL, BO, ANN, CY]
    const tabs = new Map<string, Chairs<Opts>>()
    const wire: { from: string; body: Live }[] = []
    let now = 0
    const put = (id: string, s: { table: Chairs<Opts>; out: Live[] }) => {
      tabs.set(id, s.table)
      for (const body of s.out) wire.push({ from: id, body })
    }
    const flush = () => {
      for (let guard = 0; wire.length && guard < 5000; guard++) {
        const { from, body } = wire.shift()!
        for (const id of ids)
          if (id !== from) put(id, receive(stack, tabs.get(id)!, from, body, now))
      }
    }
    /** a second on, every tab sees everybody, and what is held goes out */
    const tick = () => {
      now += PACE_MS
      for (const id of ids) put(id, present(tabs.get(id)!, ids, ids, now))
      flush()
    }
    const press = (id: string, a: Ask<Opts>) => {
      put(id, act(stack, tabs.get(id)!, a, now))
      flush()
      tick()
    }

    for (const id of ids) put(id, openChairs(stack, id))
    tick()
    press(CY, { t: 'sit', chair: 0 })
    press(ANN, { t: 'sit', chair: 1 })
    press(BO, { t: 'sit', chair: 3 })
    press(CY, { t: 'start', n: 1 })

    // every tab: the round is on, and each role is its own person
    const linked = set(...ids) // everybody's link is up, Al's too: he watches the game
    const referees = new Set<string | null>()
    for (const id of ids) {
      const c = tabs.get(id)!
      expect(c.round.phase).toBe('on')
      expect(hostOf(c)).toBe(AL)
      expect(captainOf(c)).toBe(CY)
      referees.add(refereeOf(c.round.starters, linked, NOBODY))
    }
    expect(referees).toEqual(set(BO))

    // the referee's browser runs the round, and reports its end as a starter of it
    const referee = [...referees][0]!
    press(referee, { t: 'over', n: 1, result: { winner: 3 } })
    for (const id of ids) {
      const c = tabs.get(id)!
      expect(c.round).toMatchObject({ n: 1, phase: 'over', result: { winner: 3 } })
    }
  })
})

describe('5.9 a watcher following the bus elsewhere mid-round changes nothing', () => {
  it('Al goes: no handover, no claim, epoch 0 everywhere', () => {
    const r = relay([CY, ANN, BO, null])
    for (const uid of [CY, AL, BO, ANN]) r.join(uid)
    r.settle()
    r.start()
    r.leave(AL)
    r.settle()
    expect(r.sent).toEqual([])
    expect(r.helds()).toEqual(set(JSON.stringify({ e: 0, by: BO })))
  })
})

/* ── swept ───────────────────────────────────────────────────────────────────────────────────── */

/** ids from numbers that differ in the first digit, the last, the middle, and use the letters */
const N: bigint[] = [
  0x9f00_0000_0000_0000_0000_0000_0000_0001n,
  0x0000_0000_0000_0000_0000_0000_0000_000an,
  0x0000_0000_0000_0000_0000_0000_0000_00a0n,
  0x3c41_77e2_0b6d_4a1f_9e2c_5d80_17f3_aa42n,
  0x3c41_77e2_0b6d_4a1f_9e2c_5d80_17f3_aa41n,
  0xffff_ffff_ffff_ffff_ffff_ffff_ffff_fffen,
  0x0001_0000_0000_0000_0000_0000_0000_0000n,
  0x0000_0000_0000_f000_0000_0000_0000_0000n,
]
const uuid = (n: bigint) => {
  const h = n.toString(16).padStart(32, '0')
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`
}
const ID = N.map(uuid)
const NUM = new Map(ID.map((id, i) => [id, N[i]]))
const smallest = (ids: string[]) =>
  ids.length === 0 ? null : ids.reduce((a, b) => (NUM.get(b)! < NUM.get(a)! ? b : a))

describe('refereeOf, swept over random tables', () => {
  const TABLES = 20_000
  it(`is the smallest seated, linked, present id, and never a watcher or the away, over ${TABLES}`, () => {
    const r = rng(7)
    let watchersBelow = 0
    let nobody = 0
    for (let k = 0; k < TABLES; k++) {
      const people = shuffle(r, ID)
      const n = r() < 0.5 ? 2 : 4
      const starters = people.slice(0, n).map((id) => (r() < 0.2 ? null : id))
      const seated = starters.filter((id): id is string => id !== null)
      const watchers = people.slice(n, n + Math.floor(r() * 3))
      const linked = new Set(
        shuffle(r, [...seated, ...watchers, ...people.slice(n + 3)]).filter(() => r() < 0.8),
      )
      const away = new Set(people.filter(() => r() < 0.25))
      const got = refereeOf(shuffle(r, starters), linked, away)
      const want = smallest(seated.filter((id) => linked.has(id) && !away.has(id)))
      expect(got, `table ${k}`).toBe(want)
      if (got !== null) {
        expect(seated).toContain(got)
        expect(linked.has(got) && !away.has(got)).toBe(true)
      } else nobody++
      if (smallest([...linked]) !== smallest(seated.filter((id) => linked.has(id)))) watchersBelow++
    }
    // the sweep reached the case it is for: a linked watcher below every seated person
    expect(watchersBelow).toBeGreaterThan(TABLES / 10)
    expect(nobody).toBeGreaterThan(0)
  })
})

describe('takes, swept: tabs hearing the same claims in any order hold the same one', () => {
  const ROUNDS = 5000
  it(`converges on the highest epoch, then the smallest id, over ${ROUNDS} rounds`, () => {
    const r = rng(11)
    let ties = 0
    for (let k = 0; k < ROUNDS; k++) {
      const start: Epoch = { e: 0, by: ID[Math.floor(r() * ID.length)] }
      const claims: Epoch[] = Array.from({ length: 1 + Math.floor(r() * 6) }, () => ({
        e: Math.floor(r() * 3),
        by: ID[Math.floor(r() * ID.length)],
      }))
      const all = [start, ...claims]
      const top = Math.max(...all.map((c) => c.e))
      const want = { e: top, by: smallest(all.filter((c) => c.e === top).map((c) => c.by))! }
      if (all.filter((c) => c.e === top).length > 1) ties++
      const tabs = 2 + Math.floor(r() * 4)
      for (let t = 0; t < tabs; t++) {
        // a tab starts from the round's first referee, or from a claim it made itself
        let held = t === 0 || r() < 0.5 ? start : claims[Math.floor(r() * claims.length)]
        // and hears every claim, some twice, in its own order
        const heard = shuffle(r, [...all, ...all.filter(() => r() < 0.3)])
        for (const c of heard) if (takes(held, c)) held = c
        expect(held, `round ${k}, tab ${t}`).toEqual(want)
      }
    }
    expect(ties).toBeGreaterThan(ROUNDS / 4)
  })
})
