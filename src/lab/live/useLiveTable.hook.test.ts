// @vitest-environment happy-dom
/**
 * useLiveTable, mounted: whole tables played between several tabs over an in-memory call
 * (__fixtures__/partyCall.ts) and the relay double (__fixtures__/labRelay.ts, which runs the real
 * door's functions behind a stand-in WebSocket). What is asked here is what chairs.test.ts,
 * referee.test.ts and link.test.ts cannot reach on their own: that the call's table and the
 * relay's referee rules are wired to each other and to the stores the rest of the site reads.
 *
 * ⚠️ EACH TAB IS A renderHook, AND EVERY ANSWER IS FOR THE TAB WHOSE CODE IS RUNNING. The render
 * callback names its tab, and so does an effect that runs first among the tab's own, because
 * React may flush one tab's effects after another tab has rendered; a frame or a party message is
 * delivered as the tab it reaches (the doubles' `as`).
 *
 * The cast is chairs.test.ts's (liveCall.ts), ids differing in their last digit: Bo …0001 < Ann
 * …0002 < Cy …0003 < Dee …0004, so the lowest id is a watcher wherever that matters, and nobody
 * sits or opens a toy in id order.
 */
import { act, cleanup, renderHook } from '@testing-library/react'
import { useEffect } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { heldSeat } from '../social/held'
import { HELLO_RETRIES, LIVE_SENDS } from '../social/tour'
import { ANN, BO, CY, DEE, EVE, race, type Opts } from './__fixtures__/liveCall'
import { labRelay, type LabRelay } from './__fixtures__/labRelay'
import { partyCall, useHereOf, useHiddenOf, type PartyCall } from './__fixtures__/partyCall'
import { startable, type Ask } from './chairs'
import { livePlay } from './livePlay'
import { liveSeats } from './liveSeats'
import { LOST_ROUND } from './liveWords'
import {
  BACK_WAIT_MS,
  BEAT_MS,
  believeGame,
  GO_MS,
  LINK_AFTER_MS,
  OFF_CALL_GRACE_MS,
  useLiveTable,
  type LiveGame,
} from './useLiveTable'
import type { Body } from './wire'

const w = vi.hoisted(() => ({
  call: null as null | import('./__fixtures__/partyCall').PartyCall,
}))
vi.mock('../../voice/voiceSession', () => ({
  myPeerId: () => w.call!.myPeerId(),
  sendParty: (kind: string, body: unknown) => w.call!.sendParty(kind, body),
  onParty: (fn: Parameters<PartyCall['onParty']>[0]) => w.call!.onParty(fn),
  voiceSession: {
    subscribe: (fn: () => void) => w.call!.subscribe(fn),
    getState: () => w.call!.voiceState(),
  },
}))
vi.mock('../../party/party', () => ({
  party: {
    subscribe: (fn: () => void) => w.call!.subscribe(fn),
    getState: () => w.call!.partyState(),
  },
}))
vi.mock('../../party/whereEveryone', () => ({ usePartyHere: () => useHereOf(w.call!) }))
vi.mock('../social/social', () => ({
  labSocial: {
    get: () => w.call!.verdict(),
    allowed: () => w.call!.verdict().allowed,
    subscribe: (fn: () => void) => w.call!.subscribe(fn),
  },
}))
vi.mock('./away', () => ({ useAway: () => useHiddenOf(w.call!) }))
vi.mock('../social/friends', () => ({
  /* everybody on the dev call is everybody's friend */
  friendIdsNow: () => new Set([BO, ANN, CY, DEE, EVE]),
}))
vi.mock('../../finance/client', () => ({
  getSupabaseClient: () => ({ auth: { getSession: async () => ({ data: { session: null } }) } }),
}))

const NAMES: Record<string, string> = {
  [BO]: 'Bo',
  [ANN]: 'Ann',
  [CY]: 'Cy',
  [DEE]: 'Dee',
  [EVE]: 'Eve',
}
const RESULT = { won: 1, score: [7, 12] }

let relay: LabRelay
let call: PartyCall
let uninstall: () => void

beforeEach(() => {
  vi.useFakeTimers({
    toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date', 'performance'],
  })
  vi.stubEnv('VITE_WS_URL', 'ws://relay.test')
  vi.spyOn(console, 'log').mockImplementation(() => {})
  relay = labRelay({ lag: 15 })
  vi.stubGlobal('sessionStorage', tabStorage())
  uninstall = relay.install()
  call = partyCall(relay)
  w.call = call
  watchStores()
})
afterEach(() => {
  cleanup()
  uninstall()
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  vi.useRealTimers()
  heldSeat.clear('race')
  livePlay.clear('race')
  liveSeats.clear('race')
})

/**
 * sessionStorage, one per tab, as a browser keeps it: the link's record of its sockets in the last
 * minute (`live.tries.v1`) is each tab's own, and every tab is on the dev call. One shared copy
 * would count four tabs' sockets against each one's six.
 */
function tabStorage(): Storage {
  const shelves = new Map<string, Map<string, string>>()
  const shelf = () => {
    let m = shelves.get(relay.current)
    if (!m) {
      m = new Map([['dev_call', JSON.stringify({ id: 'x', name: 'x' })]])
      shelves.set(relay.current, m)
    }
    return m
  }
  return {
    getItem: (k: string) => shelf().get(k) ?? null,
    setItem: (k: string, v: string) => void shelf().set(k, String(v)),
    removeItem: (k: string) => void shelf().delete(k),
    clear: () => shelf().clear(),
    key: (i: number) => [...shelf().keys()][i] ?? null,
    get length() {
      return shelf().size
    },
  }
}

/**
 * The clock, `ms` on, in slices of SLICE_MS each inside its own act(). ⚠️ ONE act() OVER A LONG RUN
 * IS A RUN WITH NO RENDERS IN IT: React holds every update for the end of the act, so a table that
 * turned `on` at 20 ms would claim its referee at 1,500 — the first draft of this file measured
 * exactly that, a claim sent in the run's last slice. A slice is shorter than every lag here.
 */
const SLICE_MS = 10
async function run(ms: number) {
  for (let left = ms; left > 0; left -= SLICE_MS)
    await act(async () => void (await vi.advanceTimersByTimeAsync(Math.min(SLICE_MS, left))))
}

/**
 * heldSeat, livePlay and liveSeats as EACH TAB set them. The stores are one per document, and
 * every tab here shares the document, so a tab's own answer is read from what it set and cleared:
 * each call is made inside the tab's own code, whose name the doubles keep current.
 */
type Holds = { held: string | null; play: string | null; seats: string[] | null }
let ledger = new Map<string, Holds>()
function watchStores() {
  ledger = new Map()
  const at = () => {
    if (!ledger.has(relay.current))
      ledger.set(relay.current, { held: null, play: null, seats: null })
    return ledger.get(relay.current)!
  }
  const [hs, hc, ps, pc, ss, sc] = [
    heldSeat.set,
    heldSeat.clear,
    livePlay.set,
    livePlay.clear,
    liveSeats.set,
    liveSeats.clear,
  ]
  vi.spyOn(heldSeat, 'set').mockImplementation((sub) => void ((at().held = sub), hs(sub)))
  vi.spyOn(heldSeat, 'clear').mockImplementation((sub) => {
    if (at().held === sub) at().held = null
    hc(sub)
  })
  vi.spyOn(livePlay, 'set').mockImplementation((sub) => void ((at().play = sub), ps(sub)))
  vi.spyOn(livePlay, 'clear').mockImplementation((sub) => {
    if (at().play === sub) at().play = null
    pc(sub)
  })
  vi.spyOn(liveSeats, 'set').mockImplementation((sub, ids) => {
    at().seats = [...ids].sort()
    ss(sub, ids)
  })
  vi.spyOn(liveSeats, 'clear').mockImplementation((sub) => {
    at().seats = null
    sc(sub)
  })
}
const holds = (t: { owner: string }): Holds =>
  ledger.get(t.owner) ?? { held: null, play: null, seats: null }

/** advance until `f` holds, in slices; how long it took, or a throw past `max` */
async function until(f: () => boolean, max: number): Promise<number> {
  const t0 = performance.now()
  while (!f()) {
    if (performance.now() - t0 > max) throw new Error(`not within ${max} ms`)
    await run(SLICE_MS)
  }
  return performance.now() - t0
}

/** the live party messages one account put on the call, of one kind */
const liveSent = (uid: string, kind?: string, since = 0) =>
  call.sends
    .slice(since)
    .filter(
      (m) => m.uid === uid && m.kind === 'live' && (!kind || (m.body as { t: string }).t === kind),
    )

/** every body the relay delivered to a socket, read */
const deliveredTo = (sock: string | null) =>
  relay.delivered
    .filter((x) => x.to === sock && x.f.type === 'lab')
    .map((x) => ({ ...(JSON.parse(x.f.d as string) as Body), uid: x.f.uid as string }))

/** a toy's referee: counts a score up on its steps, snapshots it, and keeps what it was told */
function referee() {
  const g = {
    claims: [] as { n: number; snap: unknown }[],
    bodies: [] as { b: Body; from: string; uid: string }[],
    overs: [] as { n: number; result: unknown }[],
    score: 0,
    resume: true,
  }
  const game: LiveGame = {
    onClaim: (n, snap) => {
      g.claims.push({ n, snap })
      g.score = snap === null ? 0 : (snap as { score: number }).score
      return g.resume
    },
    onBody: (b, from, uid) => void g.bodies.push({ b, from, uid }),
    onOver: (n, result) => void g.overs.push({ n, result }),
  }
  return { g, game }
}

/** `owner`'s tab, signed in as `uid`, with the toy on screen */
function tab(owner: string, uid: string, opts: { toy?: string | null } = {}) {
  call.join(owner, uid, NAMES[uid], opts.toy === undefined ? 'race' : opts.toy)
  const ref = referee()
  /** every render's live and gateShut, in order: what a table drawn from them would have shown */
  const renders: { live: boolean; gateShut: boolean }[] = []
  const h = relay.as(owner, () =>
    renderHook(() => {
      relay.current = owner
      useEffect(() => {
        relay.current = owner
        return () => {
          relay.current = owner
        }
      })
      const v = useLiveTable(race, ref.game)
      renders.push({ live: v.live, gateShut: v.gateShut })
      return v
    }),
  )
  const t = {
    owner,
    uid,
    h,
    renders,
    g: ref.g,
    get v() {
      return h.result.current
    },
    do: (a: Ask<Opts>) => relay.as(owner, () => act(() => h.result.current.act(a))),
    /** the toy's step, on whichever tab runs it */
    step() {
      relay.as(owner, () =>
        act(() =>
          h.result.current.runStep(() => {
            t.g.score++
            h.result.current.send({ t: 'snap', s: { score: t.g.score } })
          }),
        ),
      )
    },
    input: (i: unknown) => relay.as(owner, () => act(() => h.result.current.send({ t: 'in', i }))),
    hide: (on: boolean) => relay.as(owner, () => act(() => call.set(owner, { hidden: on }))),
    unmount: () => relay.as(owner, () => h.unmount()),
    /** the socket this tab's link has in the room, as the relay names it */
    sock: () => h.result.current.link.sock,
  }
  return t
}
type Tab = ReturnType<typeof tab>

/** the round's runner steps it `k` times, a tick apart */
async function play(tabs: Tab[], k: number) {
  for (let i = 0; i < k; i++) {
    for (const t of tabs) if (t.v.runsHere) t.step()
    await run(100)
  }
}

/** Ann, Cy and Dee sit; Bo, the lowest id, watches. Everybody linked and settled */
async function sat() {
  const bo = tab('bo', BO)
  const ann = tab('ann', ANN)
  const cy = tab('cy', CY)
  const dee = tab('dee', DEE)
  await run(1200)
  cy.do({ t: 'sit', chair: 2 })
  await run(1200)
  ann.do({ t: 'sit', chair: 0 })
  await run(1200)
  dee.do({ t: 'sit', chair: 3 })
  await run(LINK_AFTER_MS + 1500)
  return { bo, ann, cy, dee, all: [bo, ann, cy, dee] }
}

/** the captain starts round `n`, and the call carries it */
async function start(t: Tab, n: number) {
  t.do({ t: 'start', n })
  await run(1500)
}

describe('a whole table, over the call and the relay', () => {
  it('three starters and a lower-id watcher: sit, start, a countdown, one referee, inputs, snapshots, one result', async () => {
    const { bo, ann, cy, dee, all } = await sat()
    for (const t of all) {
      expect(t.v.table?.chairs.map((c) => c.id)).toEqual([ANN, null, CY, DEE])
      expect(t.v.link.state.k).toBe('in')
      expect([...t.v.linked].sort()).toEqual([BO, ANN, CY, DEE].sort())
    }
    /* Cy sat first, so Cy is captain, and starts */
    await start(cy, 1)
    for (const t of all) {
      expect(t.v.table?.round).toMatchObject({ n: 1, phase: 'on' })
      /* the lowest STARTER referees: Ann, never Bo, who watches */
      expect(t.v.referee).toEqual({ e: 1, by: ANN })
    }
    expect(all.filter((t) => t.v.runsHere).map((t) => t.owner)).toEqual(['ann'])
    expect(ann.g.claims).toEqual([{ n: 1, snap: null }])
    for (const t of [bo, cy, dee]) expect(t.g.claims).toEqual([])
    /* the countdown, heard by every tab */
    for (const t of all) expect(t.v.starting).toMatchObject({ ms: 3000 })
    /* inputs from starters reach the referee; snapshots reach everybody */
    cy.input({ tap: 1 })
    dee.input({ tap: 2 })
    await play(all, 5)
    expect(
      ann.g.bodies.filter((x) => x.b.t === 'in').map((x) => [x.uid, (x.b as { i: unknown }).i]),
    ).toEqual([
      [CY, { tap: 1 }],
      [DEE, { tap: 2 }],
    ])
    for (const t of [bo, cy, dee]) {
      const snaps = t.g.bodies.filter((x) => x.b.t === 'snap')
      expect(snaps.length).toBe(5)
      expect(snaps.at(-1)?.uid).toBe(ANN)
      expect((snaps.at(-1)?.b as { s: unknown }).s).toEqual({ score: 5 })
    }
    /* the referee reports, once; every tab takes the same over and tells its toy once */
    ann.do({ t: 'over', n: 1, result: RESULT })
    await run(1500)
    ann.do({ t: 'over', n: 1, result: { won: 0, score: [1, 1] } })
    await run(1500)
    for (const t of all) {
      expect(t.v.table?.round).toEqual({
        n: 1,
        phase: 'over',
        starters: [ANN, null, CY, DEE],
        result: RESULT,
      })
      expect(t.g.overs).toEqual([{ n: 1, result: RESULT }])
      expect(t.v.runsHere).toBe(false)
    }
  })
})

describe('heldSeat, livePlay and liveSeats', () => {
  it('heldSeat holds from the call’s start, livePlay from the round’s first claim; a watcher sets neither', async () => {
    const { bo, ann, cy, dee, all } = await sat()
    /* seated between rounds is not a seat in an unfinished game */
    for (const t of all) expect(holds(t)).toEqual({ held: null, play: null, seats: null })
    /* Cy's link is slow: the call's start reaches her, the referee's claim not yet */
    relay.hold(cy.sock()!, true)
    cy.do({ t: 'start', n: 1 })
    await until(() => cy.v.table?.round.phase === 'on', 500)
    expect(holds(cy)).toMatchObject({ held: 'race', play: null })
    expect(cy.v.begun).toBe(false)
    await run(500)
    expect(holds(cy)).toMatchObject({ held: 'race', play: null })
    relay.hold(cy.sock()!, false)
    await until(() => holds(cy).play === 'race', 200)
    for (const t of [ann, dee]) expect(holds(t)).toMatchObject({ held: 'race', play: 'race' })
    expect(holds(bo)).toMatchObject({ held: null, play: null })
    /* everybody at the table, the watcher too, knows who is seated, for their cursors */
    for (const t of all) expect(holds(t).seats).toEqual([ANN, CY, DEE].sort())
    /* the round ends: everything let go */
    ann.do({ t: 'over', n: 1, result: RESULT })
    await run(1500)
    for (const t of all) expect(holds(t)).toEqual({ held: null, play: null, seats: null })
  })

  it('unmounting the toy clears livePlay in the same turn', async () => {
    const { cy } = await sat()
    await start(cy, 1)
    expect(livePlay.get()).toBe('race')
    expect(heldSeat.get()).toBe('race')
    cy.unmount()
    /* read synchronously, with no timer run and nothing awaited */
    expect(holds(cy)).toEqual({ held: null, play: null, seats: null })
    expect(livePlay.get()).toBe(null)
    expect(heldSeat.get()).toBe(null)
  })

  it('a toy mounted again mid-round, with no `go` sent again: heldSeat from the host’s answer, livePlay within a round trip of its labin', async () => {
    const { ann, cy, all } = await sat()
    await start(cy, 1)
    await play(all, 3)
    const gos = relay.delivered.filter(
      (x) => x.f.type === 'lab' && (x.f.d as string).includes('"go"'),
    ).length
    cy.unmount()
    expect(holds(cy).play).toBe(null)
    const again = tab('cy', CY)
    /* the host's answer to the new hello carries the round, so heldSeat is back at once */
    const heldIn = await until(() => holds(again).held === 'race', 300)
    expect(heldIn).toBeLessThan(150)
    expect(holds(again).play).toBe(null)
    /* livePlay waits for the link: on screen 1.5 s, then the socket, the door, the labin */
    await until(() => again.v.link.state.k === 'in', LINK_AFTER_MS + 1000)
    const playIn = await until(() => holds(again).play === 'race', 300)
    expect(playIn).toBeLessThan(120)
    expect(again.v.referee).toEqual({ e: 1, by: ANN })
    expect(again.v.begun).toBe(true)
    /* no countdown was sent again: the round's `go` went once */
    expect(
      relay.delivered.filter((x) => x.f.type === 'lab' && (x.f.d as string).includes('"go"'))
        .length,
    ).toBe(gos)
    expect(again.v.starting).toBe(null)
    expect(ann.v.runsHere).toBe(true)
  })

  it('a watcher arriving mid-round holds the room’s claim within one round trip of its labin', async () => {
    const { cy, all } = await sat()
    await start(cy, 1)
    await play(all, 2)
    const eve = tab('eve', EVE)
    await until(() => eve.v.link.state.k === 'in', LINK_AFTER_MS + 3000)
    const tookMs = await until(() => eve.v.referee?.e === 1, 300)
    expect(tookMs).toBeLessThan(120)
    expect(eve.v.referee).toEqual({ e: 1, by: ANN })
    /* and it believes the referee's game from then on */
    const before = eve.g.bodies.length
    await play(all, 2)
    expect(eve.g.bodies.slice(before).filter((x) => x.b.t === 'snap').length).toBe(2)
    /* the backs it was answered with went to its account alone */
    const backs = relay.delivered.filter(
      (x) => x.f.type === 'lab' && (x.f.d as string).includes('"back"'),
    )
    expect(backs.length).toBeGreaterThan(0)
    expect(new Set(backs.map((x) => x.to))).toEqual(new Set([eve.sock()]))
  })
})

describe('the call side', () => {
  it('a hello the call loses is repaired by the one retry: the newcomer holds the table within 3 s', async () => {
    const bo = tab('bo', BO)
    const ann = tab('ann', ANN)
    await run(1200)
    ann.do({ t: 'sit', chair: 0 })
    await run(1200)
    /* Dee is on the call and on the toy before her table opens, so nobody sees her arrive
       again; her one hello is lost on the way */
    call.join('dee', DEE, 'Dee', 'race')
    await run(1200)
    call.drop(
      (from, _to, kind, body) =>
        from === DEE && kind === 'live' && (body as { t: string }).t === 'hello',
    )
    call.drop(
      (from, _to, kind, body) =>
        from === DEE && kind === 'live' && (body as { t: string }).t === 'hello',
    )
    const dee = tab('dee', DEE)
    const heldMs = await until(() => (dee.v.table?.seq ?? 0) > 0, 3500)
    expect(heldMs).toBeGreaterThan(2900)
    expect(dee.v.table?.code).toBe(bo.v.table?.code)
    expect(liveSent(DEE, 'hello').length).toBe(1 + HELLO_RETRIES)
    void ann
  })

  it('a move onto a live table costs at most LIVE_SENDS party messages, a hello nobody answers included; an answered one costs four', async () => {
    const bo = tab('bo', BO)
    const ann = tab('ann', ANN)
    tab('cy', CY)
    await run(1200)
    ann.do({ t: 'sit', chair: 0 })
    await run(1500)
    /* answered: Dee's hello, the host's state on her arrival, and its answer; with her `where`, 4 */
    const at = call.sends.length
    tab('dee', DEE)
    await run(4000)
    const move = call.sends.slice(at).filter((m) => m.kind === 'live')
    expect(1 + move.length).toBe(4)
    expect(move.filter((m) => m.uid === DEE).map((m) => (m.body as { t: string }).t)).toEqual([
      'hello',
    ])
    /* unanswered: the host has gone dark but is still listed (a crashed tab), so nobody answers;
       others arrive meanwhile, and the newcomer's hello still goes 1 + HELLO_RETRIES times */
    bo.unmount()
    const at2 = call.sends.length
    tab('eve', EVE)
    await run(1000)
    call.join('fay', 'ffff', 'Fay', 'race')
    await run(1500)
    call.join('gus', 'gggg', 'Gus', 'race')
    await run(20_000)
    const move2 = call.sends.slice(at2).filter((m) => m.kind === 'live')
    expect(liveSent(EVE, 'hello', at2).length).toBe(1 + HELLO_RETRIES)
    expect(1 + move2.length).toBeLessThanOrEqual(LIVE_SENDS)
  })

  /**
   * ⚠️ FOUND ON THE STUB, NOT IN THE PLAN: the host is the round's referee and the start reaches it
   * inside PACE_MS of its last state, so chairs.ts holds the state back for the pace while the
   * host's own table already reads `on`. A referee that claimed on that table counted down to
   * nobody: its `go` reached the others before the round did, was believed by no rule, and the
   * countdown showed on the host's screen alone (two tabs on the dev call, 16 Dec).
   */
  it('a start held for the pace on the host’s own tab: its referee waits until the round is told, and every tab counts down', async () => {
    const bo = tab('bo', BO)
    const ann = tab('ann', ANN)
    await run(1200)
    ann.do({ t: 'sit', chair: 0 })
    await run(1200)
    bo.do({ t: 'sit', chair: 2 })
    await run(LINK_AFTER_MS + 1500)
    for (const t of [bo, ann]) expect(t.v.link.state.k).toBe('in')
    /* Ann captains; Bo, the lowest id, hosts and is the lowest starter. A computer, then Start
       inside the second: the host's state for the start is owed, not sent */
    ann.do({ t: 'cpu', chair: 1, level: 0 })
    await run(200)
    ann.do({ t: 'start', n: 1 })
    await run(2500)
    for (const t of [bo, ann]) {
      expect(t.v.table?.round).toMatchObject({ n: 1, phase: 'on' })
      expect(t.v.referee).toEqual({ e: 1, by: BO })
      expect(t.v.starting, t.owner).toMatchObject({ ms: 3000 })
    }
    /* and the countdown starts within a round trip of the round reaching the call */
    expect(Math.abs(bo.v.starting!.at - ann.v.starting!.at)).toBeLessThan(100)
  })

  it('▶ Start pressed twice inside a second sends one start, and the lock lifts when the round lands', async () => {
    const { cy, all } = await sat()
    const at = call.sends.length
    cy.do({ t: 'start', n: 1 })
    expect(cy.v.startLocked).toBe(true)
    await run(10)
    cy.do({ t: 'start', n: 1 })
    expect(liveSent(CY, 'start', at).length).toBe(1)
    await run(1500)
    expect(cy.v.startLocked).toBe(false)
    for (const t of all) expect(t.v.table?.round).toMatchObject({ n: 1, phase: 'on' })
  })

  it('a tab whose gate was never open has no table and says nothing has closed', async () => {
    call.gate(false)
    const bo = tab('bo', BO)
    const ann = tab('ann', ANN)
    await run(1500)
    for (const t of [bo, ann]) {
      expect(t.v.live).toBe(false)
      expect(t.v.table).toBe(null)
      expect([t.owner, t.renders.filter((r) => r.gateShut).length]).toEqual([t.owner, 0])
    }
  })

  it('the gate shutting mid-round closes the link and lets go of every store, and says so', async () => {
    const { cy, all } = await sat()
    await start(cy, 1)
    const ws = relay.made.filter((x) => x.owner === 'cy').at(-1)!
    expect(ws.readyState).toBe(1)
    const from = all.map((t) => t.renders.length)
    relay.as('cy', () => call.gate(false))
    await run(50)
    for (const [i, t] of all.entries()) {
      /* ⚠️ FOUND ON THE STUB: not for one render neither live nor shut. LiveTable draws nothing
         then, so its region is unmounted and a new one mounted with GATE_CLOSED already in it,
         which a screen reader does not announce */
      const gap = t.renders.slice(from[i]).filter((r) => !r.live && !r.gateShut)
      expect([t.owner, gap.length]).toEqual([t.owner, 0])
      expect(t.v.live).toBe(false)
      expect(t.v.gateShut).toBe(true)
      expect(t.v.link.state.k).toBe('off')
      expect(holds(t)).toEqual({ held: null, play: null, seats: null })
    }
    expect(ws.readyState).toBe(3)
    expect(livePlay.get()).toBe(null)
    expect(heldSeat.get()).toBe(null)
    expect(liveSeats.get()).toBe(null)
  })

  /**
   * ⚠️ FOUND ON THE STUB: a tab that closes leaves the call (its `bye`) a moment before its socket
   * leaves the game server's room, and in that moment it was "connected to this game but isn't on
   * the call" — said aloud on every other tab, every time anybody closed a tab or left the call.
   */
  it('somebody leaving the call is not named as off it while their socket follows them out', async () => {
    const { cy, dee } = await sat()
    await start(cy, 1)
    const seen = new Set<string>()
    call.leave('dee')
    for (let i = 0; i < 100; i++) {
      for (const u of cy.v.offCall) seen.add(u)
      await run(SLICE_MS)
      if (i === 30) dee.unmount()
    }
    expect([...seen]).toEqual([])
    expect([...cy.v.linked]).not.toContain(DEE)
  })

  it('somebody who leaves my call and stays in the game server’s room is named once the grace is over', async () => {
    const { cy } = await sat()
    await start(cy, 1)
    call.set('cy', { unknown: new Set([DEE]) })
    await run(OFF_CALL_GRACE_MS - 200)
    expect(cy.v.offCall).toEqual([])
    await run(400)
    expect(cy.v.offCall).toEqual([DEE])
  })

  it('names an account in the game server’s room that is not on my call, and nobody else', async () => {
    const { cy } = await sat()
    /* Eve is in the room before Cy's roster has her; Bo is on Cy's roster but his presence on the
       toy has not reached her */
    call.join('eve', EVE, 'Eve', 'race')
    call.set('cy', { unknown: new Set([EVE]), blind: new Set([BO]) })
    tab('eve', EVE)
    await run(LINK_AFTER_MS + 2000)
    expect(cy.v.offCall).toEqual([EVE])
  })
})

/** a frame a tab's link sends as it is, past everything the hook would refuse to say */
const raw = (t: Tab, b: Body, to: string | null = null) =>
  relay.as(t.owner, () => act(() => t.v.link.send(b, to)))
const ref = (said: 'claim' | 'tell' | 'back', e: number, by: string, r = 1): Body => ({
  v: 1,
  g: 'race',
  r,
  t: 'ref',
  said,
  e,
  by,
})
/** the `ref` bodies the relay delivered to a socket, saying `said` */
const refsTo = (sock: string | null, said: string) =>
  deliveredTo(sock).filter((b) => b.t === 'ref' && b.said === said)
/** the bodies of a kind that reached a tab's toy from an account */
const heardFrom = (t: Tab, uid: string, kind?: string) =>
  t.g.bodies.filter((x) => x.uid === uid && (!kind || x.b.t === kind))

describe('what is believed', () => {
  it('a claim whose relay uid is not its `by`, and a claim by a watcher, are ignored', async () => {
    const { bo, all } = await sat()
    await start(all[2], 1)
    raw(bo, ref('claim', 5, DEE))
    await run(300)
    for (const t of all) expect(t.v.referee).toEqual({ e: 1, by: ANN })
    raw(bo, ref('claim', 6, BO))
    await run(300)
    for (const t of all) expect(t.v.referee).toEqual({ e: 1, by: ANN })
  })

  it('a tell naming a watcher, or nobody, is ignored; a tell at epoch 0 naming a starter costs no back', async () => {
    const { cy, all } = await sat()
    await start(cy, 1)
    raw(cy, ref('tell', 5, BO))
    await run(300)
    for (const t of all) expect(t.v.referee).toEqual({ e: 1, by: ANN })
    raw(cy, ref('tell', 2, ''))
    await run(300)
    for (const t of all) expect(t.v.referee).toEqual({ e: 1, by: ANN })
    const backs = refsTo(cy.sock(), 'back').length
    raw(cy, ref('tell', 0, DEE))
    await run(300)
    expect(refsTo(cy.sock(), 'back').length).toBe(backs)
    for (const t of all) expect(t.v.referee).toEqual({ e: 1, by: ANN })
  })

  it('`go`, `snap` and `out` from anybody but the claim’s holder, at its epoch, in its round on, are ignored; `in` reaches only the tab that runs, from a starter', async () => {
    const { bo, ann, cy, dee, all } = await sat()
    await start(cy, 1)
    await play(all, 2)
    /* a starter who does not hold the claim */
    raw(dee, { v: 1, g: 'race', r: 1, t: 'snap', e: 1, k: 90, s: { score: 99 } })
    raw(dee, { v: 1, g: 'race', r: 1, t: 'out', e: 1, k: 91, o: 'x' })
    raw(dee, { v: 1, g: 'race', r: 1, t: 'go', e: 1, ms: 9000 })
    /* the holder, at another epoch, and for another round */
    raw(ann, { v: 1, g: 'race', r: 1, t: 'snap', e: 2, k: 92, s: { score: 98 } })
    raw(ann, { v: 1, g: 'race', r: 2, t: 'snap', e: 1, k: 93, s: { score: 97 } })
    await run(300)
    for (const t of [bo, ann, cy]) expect(heardFrom(t, DEE)).toEqual([])
    for (const t of [bo, cy, dee]) {
      const snaps = heardFrom(t, ANN, 'snap')
      expect(snaps.length).toBe(2)
      expect(snaps.map((x) => (x.b as { s: unknown }).s)).toEqual([{ score: 1 }, { score: 2 }])
      expect(t.v.starting?.ms).toBe(3000)
    }
    /* an input from a watcher never reaches the referee's toy; one to a tab that does not run
       reaches nobody's */
    raw(bo, { v: 1, g: 'race', r: 1, t: 'in', k: 94, i: 'bo' }, ANN)
    raw(ann, { v: 1, g: 'race', r: 1, t: 'in', k: 95, i: 'ann' }, CY)
    dee.input('dee')
    await run(300)
    expect(heardFrom(ann, BO)).toEqual([])
    expect(heardFrom(cy, ANN, 'in')).toEqual([])
    expect(heardFrom(ann, DEE, 'in').map((x) => (x.b as { i: unknown }).i)).toEqual(['dee'])
    /* and after the round, the holder's own snapshot is not believed either */
    ann.do({ t: 'over', n: 1, result: RESULT })
    await run(1500)
    raw(ann, { v: 1, g: 'race', r: 1, t: 'snap', e: 1, k: 96, s: { score: 96 } })
    await run(300)
    for (const t of [bo, cy, dee]) expect(heardFrom(t, ANN, 'snap').length).toBe(2)
  })
})

describe('what is believed, before the round’s claim is mine to hold', () => {
  /* ⚠️ A CLAIM STILL HELD FOR THE ROUND BEFORE IS NOT A CLAIM TO THIS ONE. In the pace window the
     host's table reads round n `on` while settle has not started it (n > told), so what the tab
     holds is round n-1's claim; the same account at the same epoch is round n's referee only once
     this tab has started round n and heard so. Such a `go` reaches it only when another tab was
     told round n first (two hosts for a moment, chairs.ts), so this is asked of the rule itself */
  const on2 = { n: 2, phase: 'on' as const, starters: [ANN, null, CY, DEE], result: null }
  const go2 = { v: 1, g: 'race', r: 2, t: 'go', e: 1, ms: 3000 } as const
  it('a body for round n against a claim still held for round n-1, same account and epoch, is not believed', () => {
    expect(believeGame(go2, ANN, { n: 1, ep: { e: 1, by: ANN } }, on2)).toBe(false)
    /* and the same body once round n's own claim is held: believed */
    expect(believeGame(go2, ANN, { n: 2, ep: { e: 1, by: ANN } }, on2)).toBe(true)
  })
})

/** the next frame to `sock` whose body says all of `words`, dropped by the relay */
const dropTo = (sock: string | null, ...words: string[]) =>
  relay.drop(
    (to, f) => to === sock && f.type === 'lab' && words.every((x) => (f.d as string).includes(x)),
  )
/** how many `ref … tell` frames a socket has sent that the relay delivered to anybody */
const tellsFrom = (sock: string | null) =>
  relay.delivered.filter(
    (x) => x.f.type === 'lab' && x.f.from === sock && (x.f.d as string).includes('"tell"'),
  ).length

describe('a claim and an away, said again', () => {
  it('a claim the relay drops is repaired by the holder’s re-tell within one beat, and only one tab runs', async () => {
    const { ann, cy, all } = await sat()
    dropTo(cy.sock(), '"claim"')
    await start(cy, 1)
    expect(relay.dropped.length).toBe(1)
    expect(cy.v.referee).toEqual({ e: 0, by: '' })
    expect(cy.v.begun).toBe(false)
    const ms = await until(() => cy.v.referee?.e === 1, BEAT_MS + 300)
    expect(ms).toBeGreaterThan(BEAT_MS - 2000)
    expect(cy.v.referee).toEqual({ e: 1, by: ANN })
    expect(all.filter((t) => t.v.runsHere).map((t) => t.owner)).toEqual(['ann'])
    expect(ann.g.claims.length).toBe(1)
    for (const t of all) expect(t.g.claims.length).toBe(t === ann ? 1 : 0)
  })

  it('hiding the referee’s tab hands the round over with its last snapshot; showing it again gives nothing back', async () => {
    const { bo, ann, cy, dee, all } = await sat()
    await start(cy, 1)
    await play(all, 3)
    ann.hide(true)
    await run(300)
    for (const t of all) expect(t.v.referee).toEqual({ e: 2, by: CY })
    expect(all.filter((t) => t.v.runsHere).map((t) => t.owner)).toEqual(['cy'])
    expect(cy.g.claims).toEqual([{ n: 1, snap: { score: 3 } }])
    /* the score carries on from there */
    await play(all, 2)
    for (const t of [bo, ann, dee])
      expect((heardFrom(t, CY, 'snap').at(-1)?.b as { s: unknown }).s).toEqual({ score: 5 })
    ann.hide(false)
    await run(BEAT_MS + 500)
    for (const t of all) expect(t.v.referee).toEqual({ e: 2, by: CY })
    expect(all.filter((t) => t.v.runsHere).map((t) => t.owner)).toEqual(['cy'])
    expect(ann.g.claims.length).toBe(1)
  })

  it('an away reaches a tab whose link opened after it was said: the referee leaves, and the next shown starter claims', async () => {
    const { ann, cy, dee } = await sat()
    await start(cy, 1)
    await play([ann, cy, dee], 2)
    /* Dee's toy closes; Ann hides while it is closed, and Cy takes the role */
    dee.unmount()
    await run(300)
    ann.hide(true)
    await run(300)
    expect(cy.v.referee).toEqual({ e: 2, by: CY })
    /* Dee comes back: her new link never heard Ann's away when it was said */
    const dee2 = tab('dee', DEE)
    await until(() => dee2.v.link.state.k === 'in', LINK_AFTER_MS + 3000)
    await until(() => dee2.v.referee?.e === 2, 500)
    /* and past the second a tab that has just come in waits before any handover (BACK_WAIT_MS) */
    await run(BACK_WAIT_MS)
    await play([ann, cy, dee2], 1)
    /* Cy leaves the room: Dee, knowing Ann is away, claims; Ann does not */
    cy.unmount()
    await run(400)
    expect(dee2.v.referee).toEqual({ e: 3, by: DEE })
    expect(ann.v.referee).toEqual({ e: 3, by: DEE })
    expect(dee2.v.runsHere).toBe(true)
    expect(ann.v.runsHere).toBe(false)
    expect(dee2.g.claims).toEqual([{ n: 1, snap: { score: 3 } }])
  })

  it('an away the relay drops is repaired by the next beat', async () => {
    const { ann, cy, dee, all } = await sat()
    await start(cy, 1)
    await play(all, 1)
    dropTo(cy.sock(), '"away"', 'true')
    ann.hide(true)
    await run(500)
    expect(relay.dropped.length).toBe(1)
    /* Cy never heard it, and Dee, who did, leaves the role to Cy: nobody runs */
    expect(cy.v.referee).toEqual({ e: 1, by: ANN })
    expect(dee.v.referee).toEqual({ e: 1, by: ANN })
    expect(all.filter((t) => t.v.runsHere)).toEqual([])
    const ms = await until(() => cy.v.referee?.e === 2, BEAT_MS + 300)
    expect(ms).toBeGreaterThan(BEAT_MS - 3000)
    expect(all.filter((t) => t.v.runsHere).map((t) => t.owner)).toEqual(['cy'])
  })

  it('an away the relay drops is repaired by the next arrival, long before the beat', async () => {
    const { ann, cy, dee, all } = await sat()
    await start(cy, 1)
    await play(all, 1)
    /* just after a beat, so the next is nearly 10 s off */
    const tells = tellsFrom(ann.sock())
    await until(() => tellsFrom(ann.sock()) > tells, BEAT_MS + 300)
    dropTo(cy.sock(), '"away"', 'true')
    ann.hide(true)
    await run(500)
    expect(cy.v.referee).toEqual({ e: 1, by: ANN })
    const t0 = performance.now()
    const eve = tab('eve', EVE)
    await until(() => cy.v.referee?.e === 2, LINK_AFTER_MS + 3000)
    expect(performance.now() - t0).toBeLessThan(BEAT_MS - 3000)
    await run(200)
    expect(eve.v.referee).toEqual({ e: 2, by: CY })
    expect([...all, eve].filter((t) => t.v.runsHere).map((t) => t.owner)).toEqual(['cy'])
    void dee
  })
})

/** the next socket the relay makes gets an id below `id`: nothing here may lean on "lowest" */
function nextBelow(id: string) {
  for (let k = 0; k < 10; k++) {
    if (relay.nextId() < id) return
    relay.skipIds(1)
  }
  throw new Error(`no id below ${id} in reach`)
}
const runners = (tabs: Tab[]) => tabs.filter((t) => t.v.runsHere).map((t) => t.owner)

/** sat(), and Ann's second tab, linked after her first with a LOWER socket id */
async function satTwice() {
  const s = await sat()
  nextBelow(s.ann.sock()!)
  const ann2 = tab('ann2', ANN)
  await until(() => ann2.v.link.state.k === 'in', LINK_AFTER_MS + 3000)
  await run(300)
  expect(ann2.sock()! < s.ann.sock()!).toBe(true)
  return { ...s, ann2, all: [...s.all, ann2] }
}

describe('one account, several tabs', () => {
  it('one account’s two tabs: exactly one runs the round, the OLDER socket, though its id is higher', async () => {
    const { ann, ann2, cy, all } = await satTwice()
    expect(ann2.v.table?.chairs[0].id).toBe(ANN)
    await start(cy, 1)
    for (const t of all) expect(t.v.referee).toEqual({ e: 1, by: ANN })
    expect(runners(all)).toEqual(['ann'])
    expect(ann.g.claims).toEqual([{ n: 1, snap: null }])
    expect(ann2.g.claims).toEqual([])
    await play(all, 3)
    expect(runners(all)).toEqual(['ann'])
    expect((heardFrom(cy, ANN, 'snap').at(-1)?.b as { s: unknown }).s).toEqual({ score: 3 })
  })

  it('the running tab’s sibling reloads mid-round with a lower socket id: the running tab keeps running, and the reload never claims', async () => {
    const { ann, ann2, cy, dee, bo } = await satTwice()
    await start(cy, 1)
    await play([ann, ann2, cy, dee, bo], 2)
    ann2.unmount()
    await run(300)
    nextBelow(ann.sock()!)
    const again = tab('ann2', ANN)
    await until(() => again.v.link.state.k === 'in', LINK_AFTER_MS + 3000)
    expect(again.sock()! < ann.sock()!).toBe(true)
    await run(500)
    const all = [ann, again, cy, dee, bo]
    await play(all, 3)
    expect(runners(all)).toEqual(['ann'])
    expect(again.v.referee).toEqual({ e: 1, by: ANN })
    expect(again.g.claims).toEqual([])
    expect((heardFrom(cy, ANN, 'snap').at(-1)?.b as { s: unknown }).s).toEqual({ score: 5 })
  })

  it('the running tab hides while its sibling is shown: the sibling runs from the last snapshot, the account keeps the claim, and showing again takes nothing back', async () => {
    const { ann, ann2, cy, all } = await satTwice()
    await start(cy, 1)
    await play(all, 3)
    ann.hide(true)
    await run(300)
    for (const t of all) expect(t.v.referee).toEqual({ e: 1, by: ANN })
    expect(runners(all)).toEqual(['ann2'])
    expect(ann2.g.claims).toEqual([{ n: 1, snap: { score: 3 } }])
    await play(all, 2)
    expect((heardFrom(cy, ANN, 'snap').at(-1)?.b as { s: unknown }).s).toEqual({ score: 5 })
    ann.hide(false)
    await run(BEAT_MS + 500)
    expect(runners(all)).toEqual(['ann2'])
    expect(ann.g.claims.length).toBe(1)
    for (const t of all) expect(t.v.referee).toEqual({ e: 1, by: ANN })
  })

  it('the input of the account’s tab that does not run reaches the one that does, and no other toy', async () => {
    const { ann, ann2, cy, all } = await satTwice()
    await start(cy, 1)
    await play(all, 2)
    expect(runners(all)).toEqual(['ann'])
    const unheard = relay.unheard.length
    cy.input('from cy')
    ann2.input('from ann2')
    await run(300)
    expect(heardFrom(ann, CY, 'in').map((x) => (x.b as { i: unknown }).i)).toEqual(['from cy'])
    expect(heardFrom(ann, ANN, 'in').map((x) => (x.b as { i: unknown }).i)).toEqual(['from ann2'])
    for (const t of all) if (t !== ann) expect(t.g.bodies.filter((x) => x.b.t === 'in')).toEqual([])
    expect(relay.unheard.length).toBe(unheard)
    /* and a tab of another account still addresses the referee's account alone */
    const cyIn = relay.delivered.filter(
      (x) => x.f.type === 'lab' && x.f.uid === CY && (x.f.d as string).includes('"in"'),
    )
    expect(new Set(cyIn.map((x) => x.to))).toEqual(new Set([ann.sock(), ann2.sock()]))
  })

  it('one person alone with computers on two tabs: each visible tab runs its own copy; once a watcher is let in, only the older keeps running', async () => {
    /* Bo hosts the call's table, but the game server will not have his link */
    const bo = tab('bo', BO)
    const ann = tab('ann', ANN)
    await until(
      () => bo.v.link.state.k === 'in' && ann.v.link.state.k === 'in',
      LINK_AFTER_MS + 3000,
    )
    relay.refuse(bo.sock()!, 'lab-full')
    const ann2 = tab('ann2', ANN)
    await until(() => ann2.v.link.state.k === 'in', LINK_AFTER_MS + 3000)
    await run(300)
    expect(bo.v.link.state.k).not.toBe('in')
    ann.do({ t: 'sit', chair: 0 })
    await run(1200)
    ann.do({ t: 'cpu', chair: 1, level: 1 })
    await run(1200)
    await start(ann, 1)
    expect(ann.v.table?.round).toMatchObject({
      n: 1,
      phase: 'on',
      starters: [ANN, null, null, null],
    })
    /* the relay forwards nothing between one person's tabs, so each runs its own */
    expect(runners([bo, ann, ann2])).toEqual(['ann', 'ann2'])
    expect(ann.g.claims).toEqual([{ n: 1, snap: null }])
    expect(ann2.g.claims).toEqual([{ n: 1, snap: null }])
    await play([ann, ann2], 2)
    /* a watcher is let in: only the older keeps running, and the other's copy is heard no more */
    const eve = tab('eve', EVE)
    await until(() => eve.v.link.state.k === 'in', LINK_AFTER_MS + 3000)
    await run(300)
    expect(runners([bo, ann, ann2, eve])).toEqual(['ann'])
    await play([ann, ann2, eve], 2)
    expect(heardFrom(eve, ANN, 'snap').map((x) => (x.b as { s: unknown }).s)).toEqual([
      { score: 3 },
      { score: 4 },
    ])
  })
})

/** the `lab` bodies one FakeSocket put on the wire, read */
const sentOn = (ws: { sent: { type: string; d?: unknown }[] }) =>
  ws.sent.filter((f) => f.type === 'lab').map((f) => JSON.parse(f.d as string) as Body)
const lastSocketOf = (owner: string) => relay.made.filter((x) => x.owner === owner).at(-1)!
const retry = (t: Tab) => relay.as(t.owner, () => act(() => t.v.link.retry()))

describe('a link that goes, and a round that stops', () => {
  it('my link given up mid-round: LOST_ROUND with Try again on my tab, my seat let go, no `over`; the others play on, and Try again brings me back', async () => {
    const { bo, ann, cy, dee, all } = await sat()
    await start(cy, 1)
    await play(all, 2)
    const overs = call.sends.length
    relay.down(true)
    relay.cut(cy.sock()!)
    await until(() => cy.v.link.state.k === 'gave-up', 62_000)
    expect(cy.v.line).toEqual({ words: LOST_ROUND, buttons: ['again'] })
    expect(holds(cy)).toMatchObject({ held: null, play: null })
    /* her friends are still playing */
    expect(liveSent(CY, 'over', overs)).toEqual([])
    for (const t of all) expect(t.v.table?.round).toMatchObject({ n: 1, phase: 'on' })
    expect(runners(all)).toEqual(['ann'])
    await play(all, 2)
    for (const t of [bo, dee])
      expect((heardFrom(t, ANN, 'snap').at(-1)?.b as { s: unknown }).s).toEqual({ score: 4 })
    /* Try again: back in, as a starter who hears the claim */
    relay.down(false)
    retry(cy)
    /* the minute's six sockets were spent trying while it was down: the next waits its turn */
    await until(() => cy.v.link.state.k === 'in', 62_000)
    await until(() => holds(cy).play === 'race', 500)
    expect(holds(cy).held).toBe('race')
    expect(cy.v.referee).toEqual({ e: 1, by: ANN })
    expect(cy.v.line).toBe(null)
    expect(runners(all)).toEqual(['ann'])
    void ann
  })

  it('every starter’s link down past 60 s, then one presses Try again: it claims, has no snapshot, and the round is reported lost on every tab', async () => {
    const { bo, ann, cy, dee, all } = await sat()
    await start(cy, 1)
    relay.down(true)
    relay.kill()
    await until(() => all.every((t) => t.v.link.state.k === 'gave-up'), 62_000)
    for (const t of [ann, cy, dee])
      expect(t.v.line).toEqual({ words: LOST_ROUND, buttons: ['again'] })
    relay.down(false)
    retry(dee)
    await until(() => dee.v.table?.round.phase === 'over', 62_000)
    /* her own report of the loss lands with her link in (LiveTable keeps LOST_ROUND for it) */
    expect(dee.v.link.state.k).toBe('in')
    expect(dee.v.stopped).toBe('lost')
    expect(dee.g.claims).toEqual([])
    await run(500)
    for (const t of all) {
      expect(t.v.table?.round).toMatchObject({ n: 1, phase: 'over', result: { stopped: 'lost' } })
      expect(t.v.stopped).toBe('lost')
    }
    expect(liveSent(DEE, 'over').length).toBe(1)
    /* and the links that gave up come back by themselves: ▶ Start is the captain's again */
    await until(() => all.every((t) => t.v.link.state.k === 'in'), 70_000)
    await run(500)
    expect(startable(race, cy.v.table!, cy.v.linked)).toBe(null)
    void bo
  })

  it('a referee whose own link blips, with nobody else to take the round, goes on where it was: no second countdown, no second claim', async () => {
    const bo = tab('bo', BO)
    const ann = tab('ann', ANN)
    await until(
      () => bo.v.link.state.k === 'in' && ann.v.link.state.k === 'in',
      LINK_AFTER_MS + 3000,
    )
    relay.refuse(bo.sock()!, 'lab-full')
    ann.do({ t: 'sit', chair: 0 })
    await run(1200)
    ann.do({ t: 'cpu', chair: 1, level: 1 })
    await run(1200)
    await start(ann, 1)
    expect(ann.g.claims).toEqual([{ n: 1, snap: null }])
    const go = ann.v.starting
    relay.cut(ann.sock()!)
    await until(() => ann.v.link.state.k !== 'in', 500)
    expect(ann.v.runsHere).toBe(false)
    await until(() => ann.v.link.state.k === 'in', 10_000)
    await run(300)
    expect(ann.v.runsHere).toBe(true)
    expect(ann.g.claims).toEqual([{ n: 1, snap: null }])
    expect(ann.v.starting).toEqual(go)
    expect(sentOn(lastSocketOf('ann')).filter((b) => b.t === 'go')).toEqual([])
  })

  it('the toy’s step throws: the round is reported stopped, `broke`, once, and every tab reads it', async () => {
    const { ann, cy, all } = await sat()
    await start(cy, 1)
    await play(all, 1)
    const at = call.sends.length
    const boom = () => {
      throw new Error('a bug in the toy')
    }
    relay.as('ann', () => act(() => ann.v.runStep(boom)))
    relay.as('ann', () => act(() => ann.v.runStep(boom)))
    await run(1500)
    expect(liveSent(ANN, 'over', at).length).toBe(1)
    for (const t of all) {
      expect(t.v.stopped).toBe('broke')
      expect(t.v.table?.round).toMatchObject({ phase: 'over', result: { stopped: 'broke' } })
      expect(t.v.runsHere).toBe(false)
    }
  })

  it('a new referee resumes from the old one’s last snapshot, never another starter’s', async () => {
    const { ann, cy, dee, all } = await sat()
    await start(cy, 1)
    await play(all, 3)
    raw(dee, { v: 1, g: 'race', r: 1, t: 'snap', e: 1, k: 50, s: { score: 99 } })
    await run(200)
    ann.hide(true)
    await run(300)
    expect(cy.v.referee).toEqual({ e: 2, by: CY })
    expect(cy.g.claims).toEqual([{ n: 1, snap: { score: 3 } }])
  })

  it('a socket that closes with frames queued: the next socket sends none of them, and says the claim and its away again from its labin', async () => {
    const { cy, all } = await sat()
    await start(cy, 1)
    await play(all, 1)
    for (let i = 0; i < 40; i++) cy.input({ tap: i })
    const first = lastSocketOf('cy')
    const went = sentOn(first).filter((b) => b.t === 'in').length
    expect(went).toBeLessThan(40)
    relay.cut(cy.sock()!)
    await until(() => lastSocketOf('cy') !== first && cy.v.link.state.k === 'in', 10_000)
    await run(500)
    const next = sentOn(lastSocketOf('cy'))
    expect(next.filter((b) => b.t === 'in')).toEqual([])
    expect(next).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ t: 'ref', said: 'tell', e: 1, by: ANN }),
        expect.objectContaining({ t: 'away', away: false }),
      ]),
    )
    expect(sentOn(first).filter((b) => b.t === 'in').length).toBe(went)
  })
})

/** every `go` the relay delivered, to anybody */
const gosDelivered = () =>
  relay.delivered.filter((x) => x.f.type === 'lab' && (x.f.d as string).includes('"go"')).length

describe('a starter whose link comes back to a round already claimed', () => {
  it('the lowest starter, out of the room when the round was told, follows the referee it finds: no second claim, no second countdown', async () => {
    const { ann, cy, dee, all } = await sat()
    relay.down(true)
    relay.cut(ann.sock()!)
    await start(cy, 1)
    await play(all, 3)
    expect(ann.v.link.state.k).not.toBe('in')
    for (const t of [cy, dee]) expect(t.v.referee).toEqual({ e: 1, by: CY })
    expect(runners(all)).toEqual(['cy'])
    const gos = gosDelivered()
    const count = dee.v.starting
    relay.down(false)
    await until(() => ann.v.link.state.k === 'in', 62_000)
    await run(1500)
    await play(all, 1)
    for (const t of all) expect(t.v.referee).toEqual({ e: 1, by: CY })
    expect(runners(all)).toEqual(['cy'])
    expect(ann.g.claims).toEqual([])
    expect(gosDelivered()).toBe(gos)
    expect(dee.v.starting).toEqual(count)
    expect(heardFrom(dee, CY, 'snap').map((x) => (x.b as { s: unknown }).s)).toEqual([
      { score: 1 },
      { score: 2 },
      { score: 3 },
      { score: 4 },
    ])
    expect(heardFrom(dee, ANN, 'snap')).toEqual([])
  })

  it('a one-second blip of the lowest starter’s link as the round starts: it comes back to the referee it finds', async () => {
    const { ann, cy, dee, all } = await sat()
    relay.cut(ann.sock()!)
    cy.do({ t: 'start', n: 1 })
    await until(() => dee.v.starting !== null, 3000)
    const gos = gosDelivered()
    const count = dee.v.starting
    await until(() => ann.v.link.state.k === 'in', 10_000)
    await run(1500)
    await play(all, 2)
    for (const t of all) expect(t.v.referee).toEqual({ e: 1, by: CY })
    expect(runners(all)).toEqual(['cy'])
    expect(ann.g.claims).toEqual([])
    expect(cy.g.claims).toEqual([{ n: 1, snap: null }])
    expect(gosDelivered()).toBe(gos)
    expect(dee.v.starting).toEqual(count)
  })

  it('a starter coming back holding a referee who has gone, with a higher id holding the round on: it follows, and the score is not rewound', async () => {
    const { bo, ann, cy, dee } = await sat()
    await start(cy, 1)
    await play([bo, ann, cy, dee], 2)
    relay.down(true)
    relay.cut(cy.sock()!)
    await play([bo, ann, cy, dee], 1)
    ann.unmount()
    await run(300)
    expect(dee.v.referee).toEqual({ e: 2, by: DEE })
    expect(dee.g.claims).toEqual([{ n: 1, snap: { score: 3 } }])
    const all = [bo, cy, dee]
    await play(all, 2)
    expect(cy.v.referee).toEqual({ e: 1, by: ANN })
    relay.down(false)
    await until(() => cy.v.link.state.k === 'in', 62_000)
    await run(1500)
    await play(all, 1)
    for (const t of all) expect(t.v.referee).toEqual({ e: 2, by: DEE })
    expect(runners(all)).toEqual(['dee'])
    expect(cy.g.claims).toEqual([])
    expect(heardFrom(bo, CY, 'snap')).toEqual([])
    expect((heardFrom(bo, DEE, 'snap').at(-1)?.b as { s: unknown }).s).toEqual({ score: 6 })
  })

  it('a round told while every link was out: the first starter in claims once its wait is over, and the round counts down once', async () => {
    const { ann, cy, dee, all } = await sat()
    relay.down(true)
    relay.kill()
    await start(cy, 1)
    for (const t of all) expect(t.v.referee).toEqual({ e: 0, by: '' })
    relay.down(false)
    const starters = [ann, cy, dee]
    await until(() => starters.some((t) => t.v.link.state.k === 'in'), 62_000)
    const first = starters.find((t) => t.v.link.state.k === 'in')!
    const ms = await until(() => (first.v.referee?.e ?? 0) >= 1, BACK_WAIT_MS + 300)
    expect(ms).toBeGreaterThan(BACK_WAIT_MS - 100)
    await until(() => all.every((t) => t.v.link.state.k === 'in'), 62_000)
    await run(BACK_WAIT_MS + 500)
    const held = first.v.referee
    for (const t of all) expect(t.v.referee).toEqual(held)
    expect(runners(all).length).toBe(1)
    const gos = relay.delivered.filter(
      (x) => x.f.type === 'lab' && (x.f.d as string).includes('"go"'),
    )
    expect(new Set(gos.map((x) => `${x.f.from} ${x.f.d}`)).size).toBe(1)
    for (const t of starters) expect(t.v.starting).not.toBe(null)
    expect(starters.flatMap((t) => t.g.claims)).toEqual([{ n: 1, snap: null }])
  })

  it('the same, with every timer firing a millisecond early, as real ones do: the wait still ends at its timer, not at the next beat', async () => {
    /* ⚠️ A TIMER IS NOT A CLOCK. setTimeout(1000) measured by performance.now() came back as
       little as 999.90 ms in Chromium (1 of 400) and 999.22 ms in Node (133 of 400). A wait ended
       by a timer and then re-measured against the clock refuses its own ending, and nothing
       else was due to settle the tab */
    const fake = globalThis.setTimeout
    vi.stubGlobal('setTimeout', ((f: () => void, ms?: number, ...a: unknown[]) =>
      fake(f, Math.max(0, (ms ?? 0) - 1), ...a)) as typeof setTimeout)
    const { ann, cy, dee, all } = await sat()
    relay.down(true)
    relay.kill()
    await start(cy, 1)
    for (const t of all) expect(t.v.referee).toEqual({ e: 0, by: '' })
    relay.down(false)
    const starters = [ann, cy, dee]
    await until(() => starters.some((t) => t.v.link.state.k === 'in'), 62_000)
    const first = starters.find((t) => t.v.link.state.k === 'in')!
    const ms = await until(() => (first.v.referee?.e ?? 0) >= 1, BACK_WAIT_MS + 300)
    expect(ms).toBeGreaterThan(BACK_WAIT_MS - 100)
    await until(() => all.every((t) => t.v.link.state.k === 'in'), 62_000)
    await run(BACK_WAIT_MS + 500)
    for (const t of all) expect(t.v.referee).toEqual(first.v.referee)
    expect(runners(all).length).toBe(1)
    expect(starters.flatMap((t) => t.g.claims)).toEqual([{ n: 1, snap: null }])
  })

  it('the lowest starter reloading under a higher referee follows it: no second claim, no second countdown', async () => {
    const { ann, cy, dee, bo } = await sat()
    ann.hide(true)
    await run(300)
    await start(cy, 1)
    await play([ann, cy, dee, bo], 3)
    expect(cy.v.referee).toEqual({ e: 1, by: CY })
    const gos = gosDelivered()
    const count = dee.v.starting
    ann.unmount()
    await run(300)
    call.set('ann', { hidden: false })
    const again = tab('ann', ANN)
    await until(() => again.v.link.state.k === 'in', LINK_AFTER_MS + 3000)
    await run(1500)
    const all = [bo, again, cy, dee]
    await play(all, 1)
    for (const t of all) expect(t.v.referee).toEqual({ e: 1, by: CY })
    expect(runners(all)).toEqual(['cy'])
    expect(again.g.claims).toEqual([])
    expect(gosDelivered()).toBe(gos)
    expect(dee.v.starting).toEqual(count)
    expect((heardFrom(dee, CY, 'snap').at(-1)?.b as { s: unknown }).s).toEqual({ score: 4 })
  })
})

/** the `ref … claim` frames a socket sent that the relay delivered to anybody */
const claimsFrom = (sock: string | null) =>
  relay.delivered.filter(
    (x) => x.f.type === 'lab' && x.f.from === sock && (x.f.d as string).includes('"claim"'),
  ).length

/**
 * Dee's call is slow: what the call delivers to her waits until let go, so the round's start lands
 * on her tab after the referee's claim to it has come over the relay. Cy starts round 1; Ann, the
 * lowest starter, claims it. Returns once that claim has reached Dee, with her start still held.
 */
async function claimBeforeStart() {
  const s = await sat()
  const { ann, cy, dee } = s
  act(() => call.hold('dee', true))
  cy.do({ t: 'start', n: 1 })
  await until(() => ann.v.referee?.e === 1, 3000)
  await run(100)
  expect(refsTo(dee.sock(), 'claim').map((b) => b.t === 'ref' && [b.r, b.e, b.by])).toEqual([
    [1, 1, ANN],
  ])
  expect(dee.v.table?.round.n).toBe(0)
  return s
}
/** let Dee's call go: the start lands */
const startLands = () => relay.as('dee', () => act(() => call.hold('dee', false)))
/** where a tab's table and its referee stand, so one failure message names both */
const where = (t: Tab) => ({ round: t.v.table?.round, referee: t.v.referee })

describe('a claim that reaches a tab before the round it claims', () => {
  it('the start lands after the referee’s claim: the tab holds that claim at once, plays, and never claims', async () => {
    const { ann, dee, all } = await claimBeforeStart()
    expect(holds(dee).play).toBe(null)
    startLands()
    /* within the slice the start lands in: no round trip, and far from the beat that would
       otherwise be the first thing to tell her (BEAT_MS) */
    const took = await until(() => dee.v.referee?.e === 1, 100)
    expect(took).toBeLessThanOrEqual(SLICE_MS)
    expect(dee.v.table?.round).toMatchObject({ n: 1, phase: 'on' })
    expect(dee.v.referee).toEqual({ e: 1, by: ANN })
    expect(dee.v.begun).toBe(true)
    expect(holds(dee).play).toBe('race')
    await play(all, 2)
    expect(heardFrom(dee, ANN, 'snap').map((x) => (x.b as { s: unknown }).s)).toEqual([
      { score: 1 },
      { score: 2 },
    ])
    expect(claimsFrom(dee.sock())).toBe(0)
    expect(dee.g.claims).toEqual([])
    expect(runners(all)).toEqual(['ann'])
    expect(ann.v.runsHere).toBe(true)
  })

  it('before the start, a claim whose relay uid is not its `by`, or naming nobody, is not kept', async () => {
    const { bo, dee } = await claimBeforeStart()
    /* Bo, a watcher, says a claim for Cy at a higher epoch; and a tell naming nobody, higher still.
       Kept, either would replace Ann's claim in what Dee has heard */
    raw(bo, ref('claim', 2, CY))
    raw(bo, ref('tell', 3, ''))
    await run(100)
    expect(refsTo(dee.sock(), 'claim').length).toBe(2)
    expect(refsTo(dee.sock(), 'tell').length).toBeGreaterThan(0)
    startLands()
    await run(50)
    expect(dee.v.referee).toEqual({ e: 1, by: ANN })
    expect(claimsFrom(dee.sock())).toBe(0)
  })

  it('before the start, a claim by somebody the round does not seat is never taken', async () => {
    const { bo, dee, all } = await claimBeforeStart()
    raw(bo, ref('claim', 2, BO))
    await run(100)
    startLands()
    await run(50)
    /* not only "not Bo": it once passed while Dee held nobody's claim, {0, ''}, and followed
       nobody until the referee's beat */
    expect(dee.v.referee).toEqual({ e: 1, by: ANN })
    await play(all, 2)
    expect(dee.v.referee).toEqual({ e: 1, by: ANN })
    expect(heardFrom(dee, ANN, 'snap').length).toBe(2)
    for (const t of all) expect(t.v.runsHere).toBe(t.owner === 'ann')
  })

  it('before the start, a watcher’s own claim at e=1, with a lower id than the referee’s, is never chosen over hers', async () => {
    const { bo, dee, all } = await claimBeforeStart()
    /* Bo's own word, so the relay's stamp is its `by`; and his id is below Ann's, so at one epoch
       `takes` prefers his claim to hers */
    raw(bo, ref('claim', 1, BO))
    await run(100)
    startLands()
    await run(50)
    await play(all, 3)
    expect(where(dee)).toMatchObject({ referee: { e: 1, by: ANN } })
    expect(heardFrom(dee, ANN, 'snap').length).toBe(3)
  })

  it('a claim to a round after the next is not kept for it', async () => {
    const { ann, cy, all } = await sat()
    /* between rounds (n 0), Cy claims round 2 */
    raw(cy, ref('claim', 4, CY, 2))
    await run(100)
    await start(cy, 1)
    await play(all, 1)
    ann.do({ t: 'over', n: 1, result: RESULT })
    await run(1500)
    await start(cy, 2)
    await play(all, 1)
    for (const t of all) {
      expect(t.v.table?.round).toMatchObject({ n: 2, phase: 'on' })
      expect(t.v.referee).toEqual({ e: 1, by: ANN })
    }
    expect(runners(all)).toEqual(['ann'])
  })
})

/**
 * Evan's audit, catch 1 (docs/2026-11-23-lab-live-tables.md, step 6): before a tab has started a
 * round it keeps the claims to it that it hears, and it kept any `tell` or `back` too, from any
 * account, naming anybody at any epoch. Honest clients never send these; a friend's modified
 * client can, and the relay never reads `d`. One forged frame either blinded the tab until the
 * referee's beat or ended the round as lost on every tab, at e=1 as well as e=5.
 */
describe('before a tab starts a round, a frame about it is kept only from its claimant', () => {
  for (const said of ['tell', 'back'] as const)
    it(`a ${said} from somebody else naming the referee at a higher epoch: the tab follows the referee’s own claim and hears its game`, async () => {
      const { bo, dee, all } = await claimBeforeStart()
      raw(bo, ref(said, 5, ANN), DEE)
      await run(100)
      expect(refsTo(dee.sock(), said).some((b) => b.t === 'ref' && b.e === 5)).toBe(true)
      startLands()
      await run(50)
      await play(all, 3)
      expect(runners(all)).toEqual(['ann'])
      expect(where(dee)).toMatchObject({ referee: { e: 1, by: ANN } })
      expect(heardFrom(dee, ANN, 'snap').length).toBe(3)
    })

  it('a tell from somebody else naming the round’s first referee at e=2, reaching her before her own start: she claims e=1 and the round plays', async () => {
    const { bo, ann, cy, dee, all } = await sat()
    act(() => call.hold('ann', true))
    cy.do({ t: 'start', n: 1 })
    await until(() => [bo, cy, dee].every((t) => t.v.table?.round.phase === 'on'), 3000)
    await run(100)
    expect(ann.v.table?.round.n).toBe(0)
    /* nobody claims: Ann is the lowest starter linked and shown, and her round has not begun */
    for (const t of [bo, cy, dee]) expect(t.v.referee).toEqual({ e: 0, by: '' })
    raw(bo, ref('tell', 2, ANN), ANN)
    await run(100)
    relay.as('ann', () => act(() => call.hold('ann', false)))
    await run(2500)
    for (const t of all) expect(where(t), t.owner).toMatchObject({ round: { n: 1, phase: 'on' } })
    expect(ann.v.referee).toEqual({ e: 1, by: ANN })
    expect(ann.g.claims).toEqual([{ n: 1, snap: null }])
  })

  /* the epoch is not what poisons: a forged tell naming a starter who is away makes the first
     referee start from it and hand over one epoch on, with no snapshot */
  for (const e of [1, 5])
    it(`a tell from somebody else at e=${e} naming a starter who is away, reaching the first referee before her start: she claims e=1 and the round plays`, async () => {
      const { bo, ann, cy, dee, all } = await sat()
      dee.hide(true)
      await run(300)
      act(() => call.hold('ann', true))
      cy.do({ t: 'start', n: 1 })
      await until(() => [bo, cy, dee].every((t) => t.v.table?.round.phase === 'on'), 3000)
      await run(100)
      expect(ann.v.table?.round.n).toBe(0)
      raw(bo, ref('tell', e, DEE), ANN)
      await run(100)
      expect(refsTo(ann.sock(), 'tell').some((b) => b.t === 'ref' && b.by === DEE)).toBe(true)
      relay.as('ann', () => act(() => call.hold('ann', false)))
      await run(2500)
      for (const t of all) expect(where(t), t.owner).toMatchObject({ round: { n: 1, phase: 'on' } })
      expect(ann.v.referee).toEqual({ e: 1, by: ANN })
      expect(ann.g.claims).toEqual([{ n: 1, snap: null }])
      expect(runners(all)).toEqual(['ann'])
    })

  /* the gate's other arm: the host's own table reads the round `on` while it is held for the pace
     (chairs.ts's `told`), and a frame about it then is kept the same way */
  it('the same in the pace window: a tell from somebody else naming the host-referee at e=2 while its own start is held: it claims e=1 and every tab counts down', async () => {
    const bo = tab('bo', BO)
    const ann = tab('ann', ANN)
    await run(1200)
    ann.do({ t: 'sit', chair: 0 })
    await run(1200)
    bo.do({ t: 'sit', chair: 2 })
    await run(LINK_AFTER_MS + 1500)
    ann.do({ t: 'cpu', chair: 1, level: 0 })
    await run(200)
    ann.do({ t: 'start', n: 1 })
    await until(() => bo.v.table?.round.phase === 'on', 500)
    /* Bo hosts: his own table reads round 1 on, not yet told */
    expect(bo.v.table!.told).toBe(0)
    raw(ann, ref('tell', 2, BO), BO)
    await run(60)
    expect(refsTo(bo.sock(), 'tell').some((b) => b.t === 'ref' && b.e === 2)).toBe(true)
    /* it landed inside the window, so through that arm and not the next round's */
    expect(bo.v.table!.told).toBe(0)
    await run(2500)
    for (const t of [bo, ann]) {
      expect(where(t), t.owner).toMatchObject({
        round: { n: 1, phase: 'on' },
        referee: { e: 1, by: BO },
      })
      expect(t.v.starting, t.owner).toMatchObject({ ms: GO_MS })
    }
  })

  /* and the gate has no epoch test: a handover claim at e=2 is its claimant's own word, and a tab
     whose start is slow must keep it, or it claims e=2 itself with a lower id and no snapshot */
  it('a handover claim at e=2, its claimant’s own word, reaching a slow tab before its start: kept, and the tab follows it', async () => {
    const { ann, cy, dee, all } = await sat()
    act(() => call.hold('cy', true))
    cy.do({ t: 'start', n: 1 })
    await until(() => ann.v.runsHere && ann.v.referee?.e === 1, 3000)
    await run(100)
    expect(cy.v.table?.round.n).toBe(0)
    await play(all, 3)
    /* Cy's tab goes to the background, then Ann's: Dee, the one starter shown, takes the role at
       e=2 from Ann's last snapshot while Cy's start is still on its way */
    cy.hide(true)
    await run(300)
    ann.hide(true)
    await run(300)
    expect(dee.v.referee).toEqual({ e: 2, by: DEE })
    expect(refsTo(cy.sock(), 'claim').map((b) => b.t === 'ref' && [b.e, b.by])).toEqual([
      [1, ANN],
      [2, DEE],
    ])
    cy.hide(false)
    await run(300)
    relay.as('cy', () => act(() => call.hold('cy', false)))
    await run(100)
    await play(all, 3)
    await run(1500)
    for (const t of all) expect(where(t), t.owner).toMatchObject({ round: { n: 1, phase: 'on' } })
    expect(cy.v.referee).toEqual({ e: 2, by: DEE })
    expect(runners(all)).toEqual(['dee'])
    expect(heardFrom(cy, DEE, 'snap').length).toBeGreaterThan(0)
  })

  /* ⚠️ THE CHOICE AT THE START IS `takes`, NOT THE ORDER THE CLAIMS CAME IN. Every claim above
     reaches the slow tab in the order `takes` would rank it, so "the last starter heard wins"
     passed them all. Here the role leaves Ann and comes back: Ann is heard first and last, and the
     map keeps her where she was first heard, behind Cy */
  it('the role leaves a claimant and comes back before a slow tab’s start: it starts holding the newest claim, not the last claimant heard of', async () => {
    const { ann, cy, dee, all } = await claimBeforeStart()
    await play(all, 2)
    ann.hide(true)
    await run(300)
    expect(cy.v.referee).toEqual({ e: 2, by: CY })
    await play(all, 2)
    cy.hide(true)
    await run(300)
    ann.hide(false)
    await run(300)
    expect(ann.v.referee).toEqual({ e: 3, by: ANN })
    expect(refsTo(dee.sock(), 'claim').map((b) => b.t === 'ref' && [b.e, b.by])).toEqual([
      [1, ANN],
      [2, CY],
      [3, ANN],
    ])
    startLands()
    await run(50)
    expect(dee.v.referee).toEqual({ e: 3, by: ANN })
    await play(all, 2)
    expect(runners(all)).toEqual(['ann'])
    expect(heardFrom(dee, ANN, 'snap').length).toBe(2)
  })
})

/** every `snap` the relay delivered, to anybody */
const snapsDelivered = () =>
  relay.delivered.filter((x) => x.f.type === 'lab' && (x.f.d as string).includes('"snap"')).length
/** the running tab's game moves on WITHOUT a snapshot: it takes a point and says so with `out` */
const moveOn = (t: Tab, score: number) =>
  relay.as(t.owner, () =>
    act(() =>
      t.v.runStep(() => {
        t.g.score = score
        t.v.send({ t: 'out', o: { score } })
      }),
    ),
  )
/** each tab's stopped, named, so a failure says whose */
const stoppedOf = (tabs: Tab[]) => tabs.map((t) => [t.owner, t.v.stopped])
/**
 * Ann on two tabs, the second linked after the first with a LOWER socket id, at a table of Ann and
 * a computer; Bo, who hosts the call's table, watches, and is the only other account in the room.
 * `alone`: the game server will not have Bo's link, so nobody else's account is in the room
 */
async function annWithCpu({ alone = false } = {}) {
  const bo = tab('bo', BO)
  const ann = tab('ann', ANN)
  await until(() => bo.v.link.state.k === 'in' && ann.v.link.state.k === 'in', LINK_AFTER_MS + 3000)
  if (alone) relay.refuse(bo.sock()!, 'lab-full')
  nextBelow(ann.sock()!)
  const ann2 = tab('ann2', ANN)
  await until(() => ann2.v.link.state.k === 'in', LINK_AFTER_MS + 3000)
  await run(300)
  ann.do({ t: 'sit', chair: 0 })
  await run(1200)
  ann.do({ t: 'cpu', chair: 1, level: 1 })
  await run(1200)
  return { bo, ann, ann2, all: [bo, ann, ann2] }
}

/**
 * Evan's audit, catch 2: a change of runner inside one account claims nothing, so the epoch stays
 * at 1, and with no snapshot heard yet the tab taking over read that as the round's first run. The
 * toy started again from nothing in the middle of play, with nothing reported or said; a tab that
 * never believed the `go` sent a second one as well. Another account taking over at the same
 * moment claims e=2, and the round is reported lost.
 */
describe('a game moving inside one account after its countdown, before any snapshot', () => {
  it('the running tab hides: its sibling is never handed a first claim, and the round is reported lost, as when another account takes over', async () => {
    const { ann, ann2, cy, all } = await satTwice()
    await start(cy, 1)
    await run(GO_MS)
    cy.input({ tap: 1 })
    await run(100)
    moveOn(ann, 5)
    await run(300)
    expect(snapsDelivered()).toBe(0)
    const gos = gosDelivered()
    ann.hide(true)
    await run(1500)
    expect(ann2.g.claims).not.toContainEqual({ n: 1, snap: null })
    expect(ann2.g.claims).toEqual([])
    expect(gosDelivered()).toBe(gos)
    expect(stoppedOf(all)).toEqual(all.map((t) => [t.owner, 'lost']))
  })

  it('the running tab closes: the same', async () => {
    const { bo, ann, ann2, cy, dee } = await satTwice()
    await start(cy, 1)
    await run(GO_MS)
    moveOn(ann, 5)
    await run(300)
    expect(snapsDelivered()).toBe(0)
    const gos = gosDelivered()
    call.leave('ann')
    ann.unmount()
    await run(1500)
    const left = [bo, ann2, cy, dee]
    expect(ann2.g.claims).toEqual([])
    expect(gosDelivered()).toBe(gos)
    expect(stoppedOf(left)).toEqual(left.map((t) => [t.owner, 'lost']))
  })

  it('a sibling whose call delivered the start after the relay delivered the go: no second countdown, no first claim, and the round is reported lost', async () => {
    const { ann, ann2, cy, dee, all } = await satTwice()
    act(() => call.hold('ann2', true))
    cy.do({ t: 'start', n: 1 })
    await until(() => ann.v.starting !== null, 3000)
    await run(100)
    /* the go reached the sibling's socket while its round was not yet on, so nothing believed it */
    expect(ann2.v.table?.round.n).toBe(0)
    expect(deliveredTo(ann2.sock()).some((b) => b.t === 'go')).toBe(true)
    relay.as('ann2', () => act(() => call.hold('ann2', false)))
    await run(100)
    expect(ann2.v.table?.round).toMatchObject({ n: 1, phase: 'on' })
    expect(ann2.v.starting).toBe(null)
    expect(runners(all)).toEqual(['ann'])
    await run(GO_MS)
    moveOn(ann, 5)
    await run(300)
    expect(snapsDelivered()).toBe(0)
    const gos = gosDelivered()
    const deeGo = dee.v.starting
    ann.hide(true)
    await run(1500)
    expect(ann2.g.claims).not.toContainEqual({ n: 1, snap: null })
    expect(gosDelivered()).toBe(gos)
    expect(dee.v.starting).toEqual(deeGo)
    expect(stoppedOf(all)).toEqual(all.map((t) => [t.owner, 'lost']))
  })

  /* the only test that catches a rule too broad: counting any believed `go` as begun passes
     everything else here */
  it('during the countdown the sibling starts fresh under the same go, with no second countdown', async () => {
    const { ann, ann2, cy, dee, all } = await satTwice()
    await start(cy, 1)
    expect(ann2.v.starting!.at + ann2.v.starting!.ms - performance.now()).toBeGreaterThan(500)
    const gos = gosDelivered()
    const deeGo = dee.v.starting
    ann.hide(true)
    await run(300)
    expect(runners(all)).toEqual(['ann2'])
    expect(ann2.g.claims).toEqual([{ n: 1, snap: null }])
    expect(gosDelivered()).toBe(gos)
    expect(dee.v.starting).toEqual(deeGo)
    expect(stoppedOf(all)).toEqual(all.map((t) => [t.owner, null]))
  })

  /* ⚠️ AND THE LINE BETWEEN THEM, AT ITS EDGE. The tests either side take over 1.4 s inside the
     countdown and 1.9 s past it, so a boundary off by a grace period, or read from another clock,
     passed them both (measured: 1.5 s late, and 1.5 s early). Each of these hides the running tab
     a few slices from the end of the countdown its sibling believed, and says which side the
     takeover landed on before saying what it did */
  async function hideNearTheEnd(off: number) {
    const s = await satTwice()
    await start(s.cy, 1)
    const go = s.ann2.v.starting!
    const end = go.at + go.ms
    await run(end + off - performance.now())
    const gos = gosDelivered()
    s.ann.hide(true)
    await until(() => s.ann2.v.runsHere, 500)
    const tookAt = performance.now() - end
    await run(300)
    return { ...s, tookAt, gos }
  }

  it('the running tab hides 60 ms before its sibling’s countdown ends: the sibling starts fresh under the same go', async () => {
    const { ann2, all, tookAt, gos } = await hideNearTheEnd(-60)
    expect(tookAt).toBeLessThan(0)
    expect(ann2.g.claims).toEqual([{ n: 1, snap: null }])
    expect(gosDelivered()).toBe(gos)
    expect(stoppedOf(all)).toEqual(all.map((t) => [t.owner, null]))
  })

  it('the running tab hides 30 ms after its sibling’s countdown ends: no first claim, and the round is reported lost', async () => {
    const { ann2, all, tookAt, gos } = await hideNearTheEnd(30)
    expect(tookAt).toBeGreaterThan(0)
    expect(ann2.g.claims).toEqual([])
    expect(gosDelivered()).toBe(gos)
    expect(stoppedOf(all)).toEqual(all.map((t) => [t.owner, 'lost']))
  })

  it('another account taking over at the same moment: its toy is handed no claim, and the round is reported lost', async () => {
    const { ann, cy, all } = await sat()
    await start(cy, 1)
    await run(GO_MS)
    moveOn(ann, 5)
    await run(300)
    ann.hide(true)
    await run(1500)
    expect(cy.g.claims).toEqual([])
    expect(stoppedOf(all)).toEqual(all.map((t) => [t.owner, 'lost']))
  })

  it('one tab hidden and shown again after its countdown, nobody able to take over: it goes on where it was, with no second claim and nothing reported', async () => {
    const { ann, cy, dee, all } = await sat()
    await start(cy, 1)
    await run(GO_MS)
    moveOn(ann, 5)
    await run(300)
    cy.hide(true)
    dee.hide(true)
    await run(300)
    const gos = gosDelivered()
    ann.hide(true)
    await run(300)
    expect(runners(all)).toEqual([])
    ann.hide(false)
    await run(300)
    expect(ann.g.claims).toEqual([{ n: 1, snap: null }])
    expect(ann.g.score).toBe(5)
    expect(runners(all)).toEqual(['ann'])
    expect(gosDelivered()).toBe(gos)
    expect(stoppedOf(all)).toEqual(all.map((t) => [t.owner, null]))
    /* and the game carries on from there */
    ann.step()
    await run(100)
    expect((heardFrom(cy, ANN, 'snap').at(-1)?.b as { s: unknown }).s).toEqual({ score: 6 })
  })

  /* ⚠️ A PAUSED GAME IS THE GAME ONLY UNTIL THE GAME GOES ON WITHOUT IT. What lets go of it is the
     claim changing (`!ours`, and the epoch in the pause's key: either is enough) and another
     snapshot heard. Before a hide paused anything none of it carried weight, and with all of it
     taken away every other test here stayed green. The first of these fails only with all of it
     gone, since any one lets go there; the second fails without the snapshot's alone */
  it('a runner that hid with nobody of its account to take over, while another account played the round on and handed it back: it resumes from the latest snapshot, never its own paused copy', async () => {
    const { ann, cy, dee, all } = await sat()
    await start(cy, 1)
    await play(all, 3)
    dee.hide(true)
    await run(300)
    ann.hide(true)
    await run(300)
    expect(cy.v.referee).toEqual({ e: 2, by: CY })
    expect(cy.g.claims).toEqual([{ n: 1, snap: { score: 3 } }])
    await play(all, 2)
    cy.hide(true)
    await run(300)
    ann.hide(false)
    await run(500)
    expect(ann.v.referee).toEqual({ e: 3, by: ANN })
    expect(runners(all)).toEqual(['ann'])
    expect(ann.g.claims).toEqual([
      { n: 1, snap: null },
      { n: 1, snap: { score: 5 } },
    ])
  })

  /* the snapshot on its own: a new tab of the account, opened while the runner was hidden, plays
     on under the same claim. ⚠️ Once the first tab is shown again both run (OPEN-DECISIONS 35e),
     which this does not assert; what it asserts is that the first goes on from the newer game */
  it('a runner that hid with nobody to take over, while a newer tab of its account played on and snapshotted: shown again, it resumes from that snapshot, never its own paused copy', async () => {
    const { bo, ann, cy, dee } = await sat()
    await start(cy, 1)
    await run(GO_MS)
    moveOn(ann, 5)
    await run(300)
    cy.hide(true)
    dee.hide(true)
    await run(300)
    ann.hide(true)
    await run(300)
    const ann2 = tab('ann2', ANN)
    await until(() => ann2.v.link.state.k === 'in', LINK_AFTER_MS + 3000)
    await run(BACK_WAIT_MS + 300)
    expect(runners([bo, ann, cy, dee, ann2])).toEqual(['ann2'])
    ann2.step()
    await run(200)
    expect(heardFrom(bo, ANN, 'snap').map((x) => (x.b as { s: unknown }).s)).toEqual([{ score: 1 }])
    ann.hide(false)
    await run(500)
    expect(ann.g.claims).toEqual([
      { n: 1, snap: null },
      { n: 1, snap: { score: 1 } },
    ])
    expect(ann.g.score).toBe(1)
  })

  it('a tab that hid while its sibling took the game over never goes on with its own copy when it runs again', async () => {
    const { ann, ann2, cy, all } = await satTwice()
    await start(cy, 1)
    /* the running tab hides in the countdown: its sibling starts fresh under the same go */
    ann.hide(true)
    await run(300)
    expect(runners(all)).toEqual(['ann2'])
    expect(ann2.g.claims).toEqual([{ n: 1, snap: null }])
    await run(GO_MS)
    moveOn(ann2, 7)
    await run(300)
    expect(snapsDelivered()).toBe(0)
    /* shown again, the first tab follows; then the sibling hides, and the first runs again */
    ann.hide(false)
    await run(300)
    expect(runners(all)).toEqual(['ann2'])
    ann2.hide(true)
    await run(1500)
    /* its own copy stopped in the countdown and is not the game: with no snapshot, it is lost */
    expect(ann.g.claims).toEqual([{ n: 1, snap: null }])
    expect(stoppedOf(all)).toEqual(all.map((t) => [t.owner, 'lost']))
  })

  it('a referee whose link blips while its sibling takes the game over: back in the room it follows, and running again it resumes from the last snapshot, not its own copy', async () => {
    const { ann, ann2, cy, all } = await satTwice()
    await start(cy, 1)
    await run(GO_MS)
    await play(all, 2)
    relay.cut(ann.sock()!)
    await until(() => runners(all).includes('ann2'), 2000)
    expect(ann2.g.claims).toEqual([{ n: 1, snap: { score: 2 } }])
    moveOn(ann2, 9)
    await until(() => ann.v.link.state.k === 'in', 10_000)
    await run(BACK_WAIT_MS + 300)
    expect(runners(all)).toEqual(['ann2'])
    ann2.hide(true)
    await run(300)
    expect(runners(all)).toEqual(['ann'])
    /* the game left this tab, so it comes back through the toy's onClaim like any move */
    expect(ann.g.claims).toEqual([
      { n: 1, snap: null },
      { n: 1, snap: { score: 2 } },
    ])
  })

  /* ⚠️ AND A SIBLING THAT ONLY LOOKS UP IS NOT ONE THAT TOOK THE GAME: back in the room, every away
     is forgotten until it is said again, so the hidden sibling reads as up for a round trip and
     is followed. That follow once let go of the game paused here, and when the sibling's away
     came back this tab ran again as if the game had moved: lost with no snapshot, rewound to
     the last one with some */
  for (const snaps of [0, 2])
    it(`a referee whose link blips while its only sibling is hidden, with ${snaps} snapshots sent: back in, it goes on where it was, neither lost nor rewound`, async () => {
      const { bo, ann, ann2, all } = await annWithCpu()
      await start(ann, 1)
      await run(GO_MS)
      await play(all, snaps)
      moveOn(ann, 5)
      await run(300)
      ann2.hide(true)
      await run(300)
      const gos = gosDelivered()
      relay.cut(ann.sock()!)
      await until(() => ann.v.link.state.k !== 'in', 500)
      await until(() => ann.v.link.state.k === 'in', 10_000)
      await run(BACK_WAIT_MS + 300)
      expect(stoppedOf(all)).toEqual(all.map((t) => [t.owner, null]))
      expect(runners(all)).toEqual(['ann'])
      expect(ann.g.claims).toEqual([{ n: 1, snap: null }])
      expect(ann.g.score).toBe(5)
      expect(gosDelivered()).toBe(gos)
      /* and the game carries on from there */
      ann.step()
      await run(100)
      expect((heardFrom(bo, ANN, 'snap').at(-1)?.b as { s: unknown }).s).toEqual({ score: 6 })
    })

  /* ⚠️ WITH NOBODY ELSE IN THE ROOM NOTHING CROSSES BETWEEN ONE PERSON'S TABS, so a tab that starts
     running then is starting a copy of its own, never taking a game over: the "one person alone"
     test above. Counted as a move, it reported lost the round the other tab was still playing */
  it('the only other account’s link blips: alone, the sibling runs a copy of its own, nothing is reported, and once they are back only the older runs', async () => {
    const { bo, ann, ann2, all } = await annWithCpu()
    await start(ann, 1)
    expect(runners(all)).toEqual(['ann'])
    await run(GO_MS)
    moveOn(ann, 5)
    await run(300)
    expect(snapsDelivered()).toBe(0)
    const gos = gosDelivered()
    relay.cut(bo.sock()!)
    await until(() => bo.v.link.state.k !== 'in', 500)
    await run(100)
    expect(stoppedOf(all)).toEqual(all.map((t) => [t.owner, null]))
    expect(runners(all)).toEqual(['ann', 'ann2'])
    expect(ann2.g.claims).toEqual([{ n: 1, snap: null }])
    await until(() => bo.v.link.state.k === 'in', 10_000)
    await run(BACK_WAIT_MS + 300)
    expect(runners(all)).toEqual(['ann'])
    expect(ann.g.claims).toEqual([{ n: 1, snap: null }])
    expect(ann.g.score).toBe(5)
    expect(stoppedOf(all)).toEqual(all.map((t) => [t.owner, null]))
    expect(gosDelivered()).toBe(gos)
  })

  it('the only other account closes its toy: each of the account’s tabs runs a copy of its own, and nothing is reported', async () => {
    const { bo, ann, ann2 } = await annWithCpu()
    await start(ann, 1)
    await run(GO_MS)
    moveOn(ann, 5)
    await run(300)
    expect(snapsDelivered()).toBe(0)
    const gos = gosDelivered()
    call.set('bo', { toy: null })
    bo.unmount()
    await run(1500)
    const left = [ann, ann2]
    expect(stoppedOf(left)).toEqual(left.map((t) => [t.owner, null]))
    expect(runners(left)).toEqual(['ann', 'ann2'])
    expect(ann.g.claims).toEqual([{ n: 1, snap: null }])
    expect(ann.g.score).toBe(5)
    expect(ann2.g.claims).toEqual([{ n: 1, snap: null }])
    expect(gosDelivered()).toBe(gos)
  })

  /* and a hide there hands nothing to the other tab, which cannot hear the game: the hidden one
     keeps its copy paused. Handed over, it came back as a move and the round was reported lost */
  it('one person alone on two tabs, one hidden and shown again after the countdown: it goes on where it was, and the other’s copy is untouched', async () => {
    const { ann, ann2 } = await annWithCpu({ alone: true })
    const both = [ann, ann2]
    await start(ann, 1)
    expect(runners(both)).toEqual(['ann', 'ann2'])
    await run(GO_MS)
    moveOn(ann, 5)
    moveOn(ann2, 3)
    await run(300)
    ann.hide(true)
    await run(300)
    expect(runners(both)).toEqual(['ann2'])
    ann.hide(false)
    await run(300)
    expect(stoppedOf(both)).toEqual(both.map((t) => [t.owner, null]))
    expect(runners(both)).toEqual(['ann', 'ann2'])
    expect(ann.g.claims).toEqual([{ n: 1, snap: null }])
    expect(ann.g.score).toBe(5)
    expect(ann2.g.claims).toEqual([{ n: 1, snap: null }])
    expect(ann2.g.score).toBe(3)
  })
})
