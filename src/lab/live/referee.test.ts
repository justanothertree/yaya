import { describe, expect, it } from 'vitest'
import doorSrc from '../../../server/lib/labDoor.mjs?raw'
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
  UNCLAIMED,
  handover,
  hear,
  linkedOf,
  linksAfter,
  refereeOf,
  retell,
  startRound,
  takes,
  type Epoch,
  type LinkFrame,
  type Links,
  type Said,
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
 * going is `lab-gone {from}` to the rest, and a `lab` frame goes to everybody else let in, or with
 * `to` to that account's sockets only (readLab), with `from` and `uid` written by the relay. One
 * socket per link; a tab whose link drops opens another, and what was still on its way to the old
 * one is lost, as on a socket that closed. Each socket's frames arrive in the order the relay sent
 * them, as on a WebSocket.
 *
 * ⚠️ THE ROUND'S START REACHES EACH TAB ON ITS OWN, because it comes over the call and not over
 * this relay: `start(uid)` starts one tab, and a claim can be read before it. Started together,
 * the double could never ask what a tab does with a claim that beat its own start there.
 */
type Frame = LinkFrame | { type: 'lab'; from: string; uid: string; d: string }

/** a browser at the table: its link, the claim it holds, the rule it runs, and its round */
type Tab = {
  me: string
  sock: string | null
  /** what its own link knows of the room: null from the socket opening until its labin is read */
  links: Links
  held: Epoch
  away: Set<string>
  started: boolean
}

/** one `lab` frame a tab sent: what it said, how, and to whom ('room', or an account) */
type Spoken = { by: string; said: Said; to: string; d: Epoch }

function relay(starters: (string | null)[]) {
  const sockets = new Map<string, { uid: string; inbox: Frame[] }>()
  const tabs = new Map<string, Tab>()
  /** every `lab` frame any tab sent, in order */
  const spoken: Spoken[] = []
  /** tells a back taught: a claim that reached one tab alone, passed on to the room */
  let taught = 0
  /** starts that landed on a tab let in whose labin it had not read, and claims made there */
  let doorStarts = 0
  let doorClaims = 0
  let next = 0
  const to = (sock: string, f: Frame) => sockets.get(sock)?.inbox.push(f)
  /** let in by the relay, its labin still unread: the room has said nothing to it yet */
  const atDoor = (t: Tab) => t.sock !== null && sockets.get(t.sock)?.inbox[0]?.type === 'labin'
  /** a `lab` frame from `t`'s socket, to the room or (`uid`) to one account's sockets */
  const say = (t: Tab, said: Said, d: Epoch, uid?: string) => {
    // a closed socket sends nothing: a rule that speaks with no link is wrong, never delivered
    if (t.sock === null) throw new Error(`${t.me.slice(-1)} spoke with no link`)
    if (said === 'claim' && atDoor(t)) doorClaims++
    spoken.push({ by: t.me, said, to: uid ?? 'room', d })
    for (const [other, s] of sockets)
      if (other !== t.sock && (uid === undefined || s.uid === uid))
        to(other, { type: 'lab', from: t.sock, uid: t.me, d: JSON.stringify({ ...d, said }) })
  }

  const r = {
    tabs,
    spoken,
    /** every claim to the role, in order: who made it and what it was */
    claims: () => spoken.filter((s) => s.said === 'claim').map(({ by, d }) => ({ by, d })),
    taught: () => taught,
    doorStarts: () => doorStarts,
    doorClaims: () => doorClaims,
    /** whose link is up now, as the relay sees it */
    linkedNow: () => new Set([...sockets.values()].map((s) => s.uid)),
    /** some tabs read a few frames each, in a random order: links that lag one another */
    some(rnd: () => number) {
      for (let i = Math.floor(rnd() * 6); i > 0; i--) {
        const ids = [...tabs.keys()]
        const uid = ids[Math.floor(rnd() * ids.length)]
        for (let j = Math.floor(rnd() * 3); j >= 0; j--) r.step(uid)
      }
    },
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
        t.links = null
      } else
        tabs.set(uid, {
          me: uid,
          sock,
          links: null,
          held: UNCLAIMED,
          away: set(),
          started: false,
        })
    },
    /** a tab's link closes (it hung up, followed the bus, or dropped) */
    leave(uid: string) {
      const t = r.tab(uid)
      if (!t.sock) return
      sockets.delete(t.sock)
      for (const [other] of sockets) to(other, { type: 'lab-gone', from: t.sock })
      t.sock = null
      t.links = null
    },
    /**
     * The round's start lands on a tab (`uid`), or on every tab not yet started: each works out
     * from what its own link knows, and what it has heard already, whether the role is its to claim
     */
    start(uid?: string) {
      for (const t of tabs.values()) {
        if (t.started || (uid !== undefined && t.me !== uid)) continue
        t.started = true
        if (atDoor(t)) doorStarts++
        const s = startRound(t.me, t.held, starters, linkedOf(t.links, t.me), t.away)
        t.held = s.held
        if (s.claim) say(t, 'claim', s.claim)
      }
    },
    /** one frame off one tab's link, and the rule run on what it says */
    step(uid: string) {
      const t = r.tab(uid)
      const f = t.sock ? sockets.get(t.sock)?.inbox.shift() : undefined
      if (!f) return false
      if (f.type === 'lab') {
        const { said, ...inc } = JSON.parse(f.d) as Epoch & { said: Said }
        const h = hear(t.held, inc, said)
        t.held = h.held
        if (h.say === 'back') say(t, 'back', t.held, f.uid)
        else if (h.say === 'tell') {
          taught++
          say(t, 'tell', t.held)
        }
      } else {
        t.links = linksAfter(t.links, f)
        const tell = retell(t.held, f)
        if (tell) say(t, 'tell', tell)
      }
      // and once my round is on, after anything that changes what I know, whether the role is mine
      if (!t.started) return true
      const mine = handover(t.me, t.held, starters, linkedOf(t.links, t.me), t.away)
      if (mine) {
        t.held = mine
        say(t, 'claim', mine)
      }
      return true
    },
    /** every tab reads everything waiting, in `order`, round and round until nothing is */
    settle(order: string[] = [...tabs.keys()]) {
      for (let guard = 0; guard < 1000; guard++)
        if (!order.map((uid) => r.step(uid)).some(Boolean)) return
      throw new Error('the relay never went quiet')
    },
    /** the claims held by every tab whose link is up */
    helds: () =>
      new Set([...tabs.values()].filter((t) => t.sock).map((t) => JSON.stringify(t.held))),
  }
  return r
}

/* ── the link's roster ───────────────────────────────────────────────────────────────────────── */

describe("who is linked: the relay's frames, by socket", () => {
  /* Cy's link, in a room where Bo and Ann already are */
  const two: Links = linksAfter(null, {
    type: 'labin',
    who: [
      { from: 's1', uid: BO },
      { from: 's2', uid: ANN },
    ],
  })

  it('is everybody labin names, and me, from my own labin on', () => {
    expect(linkedOf(two, CY)).toEqual(set(BO, ANN, CY))
  })

  it('is nobody, me included, before my labin: a socket let in knows nothing of the room', () => {
    expect(linkedOf(null, CY)).toEqual(NOBODY)
    // and the room says nothing else to a link before its labin: whatever came would be news
    // about a room it is not in, so it stays out
    expect(linksAfter(null, { type: 'lab-here', from: 's3', uid: DEE })).toBeNull()
    expect(linksAfter(null, { type: 'lab-gone', from: 's1' })).toBeNull()
  })

  it('adds an arrival and takes away only the socket that went', () => {
    const three = linksAfter(two, { type: 'lab-here', from: 's3', uid: DEE })
    expect(linkedOf(three, CY)).toEqual(set(BO, ANN, DEE, CY))
    expect(linkedOf(linksAfter(three, { type: 'lab-gone', from: 's2' }), CY)).toEqual(
      set(BO, DEE, CY),
    )
  })

  it('keeps somebody linked while any socket of theirs is: a reload, new before old', () => {
    // Bo reloads: the relay lets his new socket in before his old one's close lands
    const both = linksAfter(two, { type: 'lab-here', from: 's9', uid: BO })
    const after = linksAfter(both, { type: 'lab-gone', from: 's1' })
    expect(linkedOf(after, CY)).toEqual(set(BO, ANN, CY))
    // the other way round he really was gone for a moment, and is back
    const gone = linksAfter(two, { type: 'lab-gone', from: 's1' })
    expect(linkedOf(gone, CY)).toEqual(set(ANN, CY))
    expect(linkedOf(linksAfter(gone, { type: 'lab-here', from: 's9', uid: BO }), CY)).toEqual(
      set(BO, ANN, CY),
    )
  })

  it('starts again from what labin says when a link opens anew', () => {
    const fresh = linksAfter(two, { type: 'labin', who: [{ from: 's7', uid: DEE }] })
    expect(linkedOf(fresh, CY)).toEqual(set(DEE, CY))
  })

  it('changes nothing for a socket it never heard of', () => {
    expect(linkedOf(linksAfter(two, { type: 'lab-gone', from: 'nobody' }), CY)).toEqual(
      set(BO, ANN, CY),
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
    const held = { e: 1, by: BO }
    expect(handover(ANN, held, seated, linked, set(BO))).toEqual({ e: 2, by: ANN })
    for (const me of [AL, BO, CY, DEE])
      expect(handover(me, held, seated, linked, set(BO))).toBeNull()
  })

  it('leaves the role with Ann when Bo comes back mid-round, on every tab, his own included', () => {
    const held = { e: 2, by: ANN }
    for (const me of [AL, BO, ANN, CY, DEE])
      expect(handover(me, held, seated, linked, NOBODY)).toBeNull()
  })

  it('never has the away referee claim it for themselves', () => {
    // Bo's own tab knows he is away; the role is not his to keep or take
    expect(handover(BO, { e: 2, by: ANN }, seated, linked, set(BO, ANN))).toBeNull()
  })
})

describe('5.6 the referee leaves: everyone agrees on the next within one message', () => {
  it('three seated and a lower-id watcher, over the relay: Ann, one epoch on, one message', () => {
    const r = relay([CY, ANN, BO, null])
    for (const uid of [CY, AL, BO, ANN]) r.join(uid)
    r.settle()
    r.start()
    r.settle()
    // Bo, the lowest id seated, claimed the round's first epoch; Al is lower and only watching
    expect(r.claims()).toEqual([{ by: BO, d: { e: 1, by: BO } }])
    expect(r.helds()).toEqual(set(JSON.stringify({ e: 1, by: BO })))

    const before = r.spoken.length
    r.leave(BO)
    r.settle()
    // Ann: the lowest id seated and left, one epoch on, and the only frame anybody sent
    expect(r.spoken.slice(before)).toEqual([
      { by: ANN, said: 'claim', to: 'room', d: { e: 2, by: ANN } },
    ])
    expect(r.helds()).toEqual(set(JSON.stringify({ e: 2, by: ANN })))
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
      r.settle()
      r.leave(BO)
      r.settle(order)
      expect(r.claims().map((s) => s.by)).toEqual([BO, ANN])
      expect(r.helds()).toEqual(set(JSON.stringify({ e: 2, by: ANN })))
    }
  })
})

describe('5.7 two tabs that each believe they are referee converge on the lower id', () => {
  /**
   * Mid-round, Ann's link blips and Bo, the referee, leaves while it is down. Cy heard Ann's old
   * socket go and then Bo's, so by her link nobody seated is left but her: she claims epoch 2.
   * Ann's new link opens after Bo has gone (she never hears his lab-gone: her labin simply lacks
   * him), so by hers she is the lowest left: she claims epoch 2 too.
   */
  function blip(order: string[]) {
    const r = relay([CY, ANN, BO, null])
    for (const uid of [CY, AL, BO, ANN]) r.join(uid)
    r.settle()
    r.start()
    r.settle()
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
      const after = r.claims().slice(1)
      expect(new Set(after.map((s) => s.by))).toEqual(set(CY, ANN))
      expect(after.every((s) => s.d.e === 2)).toBe(true)
      expect(r.helds()).toEqual(set(JSON.stringify({ e: 2, by: ANN })))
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
  it('Al goes: no handover, nothing said, epoch 1 everywhere', () => {
    const r = relay([CY, ANN, BO, null])
    for (const uid of [CY, AL, BO, ANN]) r.join(uid)
    r.settle()
    r.start()
    r.settle()
    const before = r.spoken.length
    r.leave(AL)
    r.settle()
    expect(r.spoken.slice(before)).toEqual([])
    expect(r.claims()).toEqual([{ by: BO, d: { e: 1, by: BO } }])
    expect(r.helds()).toEqual(set(JSON.stringify({ e: 1, by: BO })))
  })
})

describe("a round's first referee is a claim, so links that disagree at the start still agree", () => {
  /*
   * The start comes over the call and the links over the relay, so a tab can start a round before
   * its link has heard everybody arrive or leave. Worked out silently from each tab's own link, the
   * first referee was two people for the whole round: nobody's handover fires while the one each
   * tab holds is still there.
   */
  it('the role is unclaimed until the referee claims epoch 1, and only the referee claims', () => {
    const r = relay([CY, ANN, BO, null])
    for (const uid of [CY, AL, BO, ANN]) r.join(uid)
    r.settle()
    r.start()
    // before the claim is read, every other tab holds it unclaimed: never a guess of its own
    for (const uid of [AL, ANN, CY]) expect(r.tab(uid).held).toEqual(UNCLAIMED)
    r.settle()
    expect(r.claims()).toEqual([{ by: BO, d: { e: 1, by: BO } }])
    expect(r.helds()).toEqual(set(JSON.stringify({ e: 1, by: BO })))
  })

  it("Cy has not heard Bo arrive when the round starts: Bo, on every tab, Cy's included", () => {
    const r = relay([CY, ANN, BO, null])
    for (const uid of [CY, AL, ANN]) r.join(uid)
    r.settle()
    r.join(BO)
    r.settle([AL, ANN, BO]) // Cy's lab-here for Bo is still on its way
    r.start()
    r.settle()
    expect(r.claims()).toEqual([{ by: BO, d: { e: 1, by: BO } }])
    expect(r.helds()).toEqual(set(JSON.stringify({ e: 1, by: BO })))
  })

  it('Ann has not heard Bo arrive: both claim, and every tab ends with Bo, the lower', () => {
    const r = relay([CY, ANN, BO, null])
    for (const uid of [CY, AL, ANN]) r.join(uid)
    r.settle()
    r.join(BO)
    r.settle([AL, CY, BO])
    r.start()
    r.settle()
    expect(new Set(r.claims().map((s) => s.by))).toEqual(set(ANN, BO))
    expect(r.helds()).toEqual(set(JSON.stringify({ e: 1, by: BO })))
  })

  it("Cy has not heard Bo leave: Ann, though by Cy's link Bo is the referee", () => {
    const r = relay([CY, ANN, BO, null])
    for (const uid of [CY, AL, BO, ANN]) r.join(uid)
    r.settle()
    r.leave(BO)
    r.settle([AL, ANN]) // Cy's lab-gone for Bo is still on its way
    r.start()
    r.settle()
    expect(r.claims()).toEqual([{ by: ANN, d: { e: 1, by: ANN } }])
    expect(r.helds()).toEqual(set(JSON.stringify({ e: 1, by: ANN })))
  })

  it("Bo's claim reaches the others before the call's start does: they keep it", () => {
    const r = relay([CY, ANN, BO, null])
    for (const uid of [CY, AL, BO, ANN]) r.join(uid)
    r.settle()
    r.start(BO) // Bo's call hears the start first, and the relay is quicker than the call
    r.settle()
    for (const uid of [AL, ANN, CY]) expect(r.tab(uid).held).toEqual({ e: 1, by: BO })
    for (const uid of [CY, ANN, AL]) r.start(uid)
    r.settle()
    expect(r.claims()).toEqual([{ by: BO, d: { e: 1, by: BO } }])
    expect(r.helds()).toEqual(set(JSON.stringify({ e: 1, by: BO })))
  })

  /*
   * ⚠️ A SOCKET THE RELAY HAS LET IN KNOWS NOBODY UNTIL ITS LABIN COMES, ITSELF INCLUDED. Counted
   * as linked there, a tab is the only starter linked by its own link, finds whoever holds the
   * role gone, and claims it: the relay double did exactly that for a start that landed between
   * a socket opening and its labin, and the role left a referee who never went.
   */
  it("Cy's link reopens and the start lands before its labin: Bo, who never left, keeps it", () => {
    const r = relay([CY, ANN, BO, null])
    for (const uid of [CY, AL, BO, ANN]) r.join(uid)
    r.settle()
    r.start(BO)
    r.settle()
    for (const uid of [AL, ANN, CY]) expect(r.tab(uid).held).toEqual({ e: 1, by: BO })
    r.leave(CY)
    r.join(CY) // let in again, and its labin is still on its way
    r.start(CY)
    r.settle()
    for (const uid of [ANN, AL]) r.start(uid)
    r.settle()
    expect(r.claims()).toEqual([{ by: BO, d: { e: 1, by: BO } }])
    expect(r.helds()).toEqual(set(JSON.stringify({ e: 1, by: BO })))
  })

  it("Cy's first link is let in as the round starts: only Bo claims, and Cy follows him", () => {
    const r = relay([CY, ANN, BO, null])
    for (const uid of [AL, BO, ANN]) r.join(uid)
    r.settle()
    r.join(CY) // its labin unread when the start lands on every tab
    r.start()
    r.settle()
    expect(r.claims()).toEqual([{ by: BO, d: { e: 1, by: BO } }])
    expect(r.helds()).toEqual(set(JSON.stringify({ e: 1, by: BO })))
  })
})

describe('an arrival tells the room what it holds, and whoever holds newer says it back', () => {
  /*
   * A claim goes to the sockets in the room when it is made, and a tab whose link was down then
   * never hears it. Nothing in its own link would correct it: the referee it holds is gone, and
   * the one who took over is not it. And the other way, a tab that claimed while the room was
   * elsewhere holds a claim the room never heard. So a tab whose link opens tells the room what it
   * holds (`retell`), anybody holding newer says theirs back (`hear`), and both sides end with the
   * higher.
   */
  function midRound() {
    const r = relay([CY, ANN, BO, null])
    for (const uid of [CY, AL, BO, ANN]) r.join(uid)
    r.settle()
    r.start()
    r.settle()
    return r
  }

  it('Cy blips while Bo leaves and Ann takes over: back, Cy follows Ann', () => {
    const r = midRound()
    r.leave(CY)
    r.leave(BO)
    r.settle()
    expect(r.claims().at(-1)).toEqual({ by: ANN, d: { e: 2, by: ANN } })
    r.join(CY)
    r.settle()
    expect(r.spoken).toContainEqual({ by: CY, said: 'tell', to: 'room', d: { e: 1, by: BO } })
    expect(r.spoken).toContainEqual({ by: ANN, said: 'back', to: CY, d: { e: 2, by: ANN } })
    expect(r.claims()).toHaveLength(2)
    expect(r.helds()).toEqual(set(JSON.stringify({ e: 2, by: ANN })))
  })

  it('the referee blips and Ann takes over: back, Bo stops refereeing and claims nothing', () => {
    const r = midRound()
    r.leave(BO) // the old socket's close lands before the new one opens
    r.settle()
    r.join(BO)
    r.settle()
    expect(r.claims().map((s) => s.by)).toEqual([BO, ANN])
    // Bo's own tab too: it held {1, Bo}, and by its own link the role was still his
    expect(r.tab(BO).held).toEqual({ e: 2, by: ANN })
    expect(r.helds()).toEqual(set(JSON.stringify({ e: 2, by: ANN })))
  })

  it('Cy claimed alone while the others were away from the room: back, the room follows Cy', () => {
    const r = midRound()
    for (const uid of [ANN, AL, BO]) r.leave(uid)
    r.settle()
    expect(r.claims().at(-1)).toEqual({ by: CY, d: { e: 2, by: CY } }) // heard by nobody
    r.leave(CY)
    for (const uid of [BO, ANN, AL]) r.join(uid)
    r.settle()
    // the room is back on Bo's old claim, his link up: by every tab there, he is the referee
    expect(r.helds()).toEqual(set(JSON.stringify({ e: 1, by: BO })))
    r.join(CY)
    r.settle()
    expect(r.spoken).toContainEqual({ by: CY, said: 'tell', to: 'room', d: { e: 2, by: CY } })
    expect(r.helds()).toEqual(set(JSON.stringify({ e: 2, by: CY })))
  })

  it('a watcher who has heard nothing asks, and is told', () => {
    const r = midRound()
    r.join(DEE)
    r.settle()
    // Dee's tell was the round unclaimed; everybody holding Bo's claim said it back
    expect(r.spoken).toContainEqual({ by: DEE, said: 'tell', to: 'room', d: UNCLAIMED })
    expect(
      r.spoken
        .filter((s) => s.said === 'back' && s.to === DEE)
        .map((s) => s.by)
        .sort(),
    ).toEqual([AL, BO, ANN, CY].sort())
    expect(r.helds()).toEqual(set(JSON.stringify({ e: 1, by: BO })))
  })

  it("Ann missed the first claim, and only a watcher holds it: told, Ann takes over its holder's role", () => {
    const r = relay([CY, ANN, BO, null])
    for (const uid of [CY, AL, BO, ANN]) r.join(uid)
    r.settle()
    r.start() // Bo claims epoch 1
    r.leave(ANN) // before Ann has read it
    r.settle()
    for (const uid of [CY, BO]) r.leave(uid)
    r.settle()
    // Al watches alone, holding Bo's claim, with nobody seated to pass it to
    expect(r.tab(AL).held).toEqual({ e: 1, by: BO })
    r.join(ANN)
    r.settle()
    // by Ann's own link the round was unclaimed, so she claimed epoch 1, which loses to Bo's; told
    // Bo's back by Al, she takes it over one epoch on
    expect(r.claims().map((s) => s.d)).toEqual([
      { e: 1, by: BO },
      { e: 1, by: ANN },
      { e: 2, by: ANN },
    ])
    expect(r.helds()).toEqual(set(JSON.stringify({ e: 2, by: ANN })))
  })

  it('a claim told back to me alone I tell the room, where somebody may be as far behind', () => {
    /*
     * Ann referees, Cy's link is down holding Bo's old claim, and Dee arrives having heard
     * nothing. Cy comes back and tells the room Bo's claim; Dee, holding nothing yet, takes it and
     * has nothing to say back. Ann says hers back to Dee and leaves before she reads Cy's tell, so
     * Ann's claim reached Dee alone. Kept to herself, Cy would claim epoch 2 when Ann goes, it
     * would lose to Ann's at Dee, and the two would follow different referees for the round.
     */
    const r = midRound()
    r.leave(CY)
    r.leave(AL)
    r.leave(BO)
    r.settle()
    expect(r.helds()).toEqual(set(JSON.stringify({ e: 2, by: ANN })))
    r.join(DEE)
    r.step(DEE) // labin: Dee tells the room the round unclaimed
    r.join(CY)
    r.step(CY) // labin: Cy tells the room Bo's old claim, and Ann is linked, so she claims nothing
    r.step(ANN) // Dee arrives
    r.step(ANN) // Dee's tell: Ann says hers back, to Dee alone
    r.leave(ANN) // with Cy's arrival and tell still unread
    r.settle()
    expect(r.spoken).toContainEqual({ by: ANN, said: 'back', to: DEE, d: { e: 2, by: ANN } })
    expect(r.spoken).toContainEqual({ by: DEE, said: 'tell', to: 'room', d: { e: 2, by: ANN } })
    // Cy, the only one seated left, took it over from Ann's claim, and Dee follows her
    expect(r.claims().at(-1)).toEqual({ by: CY, d: { e: 3, by: CY } })
    expect(r.helds()).toEqual(set(JSON.stringify({ e: 3, by: CY })))
  })

  it('tells the room on its own labin only, the round unclaimed included', () => {
    const held = { e: 2, by: ANN }
    expect(retell(held, { type: 'labin', who: [] })).toEqual(held)
    expect(retell(UNCLAIMED, { type: 'labin', who: [] })).toEqual(UNCLAIMED)
    expect(retell(held, { type: 'lab-here', from: 's9', uid: CY })).toBeNull()
    expect(retell(held, { type: 'lab-gone', from: 's9' })).toBeNull()
  })

  it('says back only to an older tell, tells the room only what a back taught it', () => {
    const mine = { e: 2, by: ANN }
    const older = { e: 1, by: BO }
    const newer = { e: 3, by: CY }
    expect(hear(mine, older, 'tell')).toEqual({ held: mine, say: 'back' })
    expect(hear(mine, UNCLAIMED, 'tell')).toEqual({ held: mine, say: 'back' })
    expect(hear(mine, mine, 'tell')).toEqual({ held: mine, say: null })
    expect(hear(UNCLAIMED, UNCLAIMED, 'tell')).toEqual({ held: UNCLAIMED, say: null })
    // a claim is never answered, and a back never answers a back
    expect(hear(mine, older, 'claim')).toEqual({ held: mine, say: null })
    expect(hear(mine, older, 'back')).toEqual({ held: mine, say: null })
    // what wins is held, and told on only when it came back to me alone
    expect(hear(mine, newer, 'claim')).toEqual({ held: newer, say: null })
    expect(hear(mine, newer, 'tell')).toEqual({ held: newer, say: null })
    expect(hear(mine, newer, 'back')).toEqual({ held: newer, say: 'tell' })
  })
})

describe("what the room hears about an arrival, in a room the door's size", () => {
  /*
   * Every socket in a Lab room is somebody's, and the door lets in eight (labDoor.mjs's LAB, read
   * below), however many are on the call. So an arrival costs the room its own tell, a back from
   * each other tab holding newer, and its tell of what it was told: at most 1 + 7 + 1. A tab that
   * blips holding what the room holds costs one frame, its tell, and nothing else.
   */
  const ROOM = (() => {
    const m = /\n {2}vouched: (\d+),\n/.exec(doorSrc)
    if (!m) throw new Error('labDoor.mjs no longer says vouched that way')
    return Number(m[1])
  })()
  const people = Array.from({ length: ROOM }, (_, i) => `00000000-0000-0000-0000-00000000001${i}`)

  function full() {
    const r = relay(people.slice(3, 7).reverse()) // four seated, three lower ids watching
    for (const uid of people.slice(0, ROOM - 1)) r.join(uid)
    r.settle()
    r.start()
    r.settle()
    return r
  }

  it(`is ${ROOM} sockets`, () => {
    expect(ROOM).toBe(8)
  })

  it('a blip of a tab holding the round costs one frame', () => {
    const r = full()
    const before = r.spoken.length
    r.leave(people[2])
    r.join(people[2])
    r.settle()
    expect(r.spoken.slice(before).map((s) => s.said)).toEqual(['tell'])
  })

  it(`a watcher arriving having heard nothing costs at most 1 + ${ROOM - 1} + 1`, () => {
    const r = full()
    const before = r.spoken.length
    r.join(people[ROOM - 1])
    r.settle()
    const said = r.spoken.slice(before).map((s) => s.said)
    expect(said.length).toBeLessThanOrEqual(1 + (ROOM - 1) + 1)
    expect(said.filter((s) => s === 'back')).toHaveLength(ROOM - 1)
    expect(said.filter((s) => s === 'claim')).toEqual([])
    expect(r.helds().size).toBe(1)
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

describe('the referee, swept over a relay where links come and go mid-round', () => {
  /*
   * People join in any order and each link reads at its own pace; some leave before the round,
   * the call's start lands on each tab at its own moment among the relay's frames, and links drop
   * and come back throughout, the referee's included. A chair is sometimes a computer. When
   * everything has been read, every tab whose link is up holds one claim, and it names a starter
   * whose link is up. Judged only where somebody seated is linked: with nobody, there is nobody
   * to referee.
   */
  const same = (a: Set<string>, b: Set<string>) =>
    a.size === b.size && [...a].every((x) => b.has(x))

  function sweep(seed: number, cast: string[], histories: number) {
    const rnd = rng(seed)
    const n = { judged: 0, lagged: 0, early: 0, backs: 0, taught: 0, claims: 0, door: 0, blind: 0 }
    const split: string[] = []
    for (let k = 0; k < histories; k++) {
      const people = shuffle(rnd, cast)
      const starters = shuffle(
        rnd,
        people.slice(0, 4).map((id) => (rnd() < 0.15 ? null : id)),
      )
      const r = relay(starters)
      for (const uid of people) {
        r.join(uid)
        r.some(rnd)
      }
      const flip = (uid: string) => (r.tab(uid).sock ? r.leave(uid) : r.join(uid))
      for (let ev = Math.floor(rnd() * 3); ev > 0; ev--) {
        flip(people[Math.floor(rnd() * people.length)])
        r.some(rnd)
      }
      const now = r.linkedNow()
      if ([...r.tabs.values()].some((t) => t.sock && !same(linkedOf(t.links, t.me), now)))
        n.lagged++
      // the start reaches one tab, then the others one by one while links drop and come back
      const order = shuffle(rnd, people)
      let i = 0
      r.start(order[i++])
      for (let ev = Math.floor(rnd() * 8); ev > 0; ev--) {
        if (i < order.length && rnd() < 0.6) {
          if (r.tab(order[i]).held !== UNCLAIMED) n.early++
          r.start(order[i++])
        }
        r.some(rnd)
        flip(people[Math.floor(rnd() * people.length)])
        r.some(rnd)
      }
      while (i < order.length) {
        r.some(rnd)
        if (r.tab(order[i]).held !== UNCLAIMED) n.early++
        r.start(order[i++])
      }
      r.settle(shuffle(rnd, people))
      n.backs += r.spoken.filter((x) => x.said === 'back').length
      n.claims += r.claims().length
      n.taught += r.taught()
      n.door += r.doorStarts()
      n.blind += r.doorClaims()
      const linked = r.linkedNow()
      const can = starters.filter((id): id is string => id !== null && linked.has(id))
      if (can.length === 0) continue
      n.judged++
      const helds = r.helds()
      const one = helds.size === 1 ? (JSON.parse([...helds][0]) as Epoch).by : null
      if (one === null || !can.includes(one)) split.push(`history ${k}: ${[...helds].join(' ')}`)
    }
    return { n, split }
  }

  it('five people, any four seated, over 3000 histories', () => {
    const { n, split } = sweep(29, [AL, BO, ANN, CY, DEE], 3000)
    expect(split.length, split[0]).toBe(0)
    // and nobody claimed from a link the room had not yet spoken to, though starts landed there
    expect(n.blind).toBe(0)
    expect(n.door).toBeGreaterThan(3000 / 4)
    // the sweep reached what it is for: starts on lagging links, claims read before a tab's own
    // start, backs, tells a back taught, and most histories left somebody seated to referee
    expect(n.judged).toBeGreaterThan(3000 / 2)
    expect(n.lagged).toBeGreaterThan(3000 / 4)
    expect(n.early).toBeGreaterThan(3000 / 4)
    expect(n.backs).toBeGreaterThan(3000)
    expect(n.taught).toBeGreaterThan(3000 / 10)
    expect(n.claims).toBeGreaterThan(3000)
  })

  it("eight people, the door's room full, any four seated, over 1500 histories", () => {
    const eight = Array.from({ length: 8 }, (_, i) => `00000000-0000-0000-0000-00000000002${i}`)
    const { n, split } = sweep(31, eight, 1500)
    expect(split.length, split[0]).toBe(0)
    expect(n.blind).toBe(0)
    expect(n.door).toBeGreaterThan(1500 / 4)
    expect(n.judged).toBeGreaterThan(1500 / 2)
    expect(n.early).toBeGreaterThan(1500 / 4)
    expect(n.taught).toBeGreaterThan(1500 / 20)
  })
})
