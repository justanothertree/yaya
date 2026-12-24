// @vitest-environment happy-dom
/**
 * useBus, mounted: the hook's own wiring — its clock, its presses and its cleanup — which
 * bus.test.ts cannot reach, because bus.test.ts asks bus.ts and busWords.ts and never the hook that
 * joins them to the call. Each case here is a fix that once lived in that wiring with nothing able
 * to go red (docs/2026-11-22-lab-tour.md, "Review of step 6": the Start wake, a yes reading the
 * page at the press, Catch up reading an older offer).
 *
 * ⚠️ ONLY THE TRANSPORT IS FAKED. The party channel (voiceSession's sendParty and onParty) is a
 * wire in this file; everything the hook decides with is the real bus.ts and busWords.ts, and every
 * friend on the call is a page of its own driven by the same bus.ts functions bus.test.ts's
 * party() drives — paced through its own Outbox, as a real useBus is — so the hook is answered by
 * the rules, never by a script. Every message crosses as JSON and is read back by readBus.
 *
 * ⚠️ NOTHING HERE RE-RENDERS THE HOOK UNLESS THE CALL CHANGES. A render computes `canStart`
 * afresh, so a harness that re-rendered on every step would show Start on time whether or not the
 * hook's own clock woke for it — which is exactly the bug the first case is for.
 *
 * ⚠️ AND NO PART OF THE CALL SITS ON A DEFAULT IT NEVER LEAVES. The first version did: friends
 * always arrived in the same instant as Bo, Bo never hosted, his tab was always visible, he never
 * followed anybody, his gate never shut and every message was well-formed bus.ts output — and 12
 * of 37 mutations of the hook's wiring stayed green behind those (CLAUDE.md §2, "a fixture
 * sitting on DEFAULTS"). Each is varied by a case below, named for the wiring it holds.
 */
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { PartyEnvelope } from '../../voice/voiceSession'
import {
  KNOBS,
  ask,
  consentAfter,
  holds,
  hopPlan,
  landedAt,
  listen,
  outbox,
  readBus,
  receive,
  rideStep,
  startTour,
  tick,
  wireOf,
  windowGone,
  type Answer,
  type Bus,
  type Consent,
  type Ctx,
  type Faces,
  type Msg,
  type Out,
  type Outbox,
  type Press,
} from './bus'
import { GATE_SHUT, followEndedWords, missedWords, type BusButton } from './busWords'
import { busNow } from './busNow'
import { heldSeat } from './held'
import { useBus, type BusInputs } from './useBus'
import { LIVE_IN_CODE, SHARED_IN_CODE } from './__fixtures__/sharedInCode'

/* the party channel: what the hook sends, and who listens */
const air = vi.hoisted(() => ({
  me: 'bo',
  listeners: new Set<(m: PartyEnvelope) => void>(),
  wire: [] as { from: string; kind: string; body: unknown }[],
  sent: [] as { kind: string; body: unknown }[],
  /** what a listener threw: dispatchParty swallows it, so it is kept here and fails the case */
  swallowed: [] as unknown[],
}))
vi.mock('../../voice/voiceSession', () => ({
  onParty(fn: (m: PartyEnvelope) => void) {
    air.listeners.add(fn)
    return () => {
      air.listeners.delete(fn)
    }
  },
  sendParty(kind: string, body: unknown) {
    const copy = JSON.parse(JSON.stringify(body)) as unknown
    air.sent.push({ kind, body: copy })
    air.wire.push({ from: air.me, kind, body: copy })
  },
}))
/* the toys' names are a lazy chunk; the hook falls back to the Lab's own list, as at first */
vi.mock('./where', () => ({ useToyNames: () => null }))
/* the real readBus, counted: how many bodies the hook read, which its sender gate bounds */
vi.mock('./bus', async (load) => {
  const actual = await load<typeof import('./bus')>()
  return { ...actual, readBus: vi.fn(actual.readBus) }
})

/**
 * One message off the party to Bo's listeners, as voiceSession's dispatchParty hands it: never his
 * own, and each listener isolated from the others. ⚠️ A THROW IS SWALLOWED THERE, so the hook is
 * left exactly where production would leave it — mid-message, its clock maybe never re-armed —
 * and the throw itself is kept and fails the case (afterEach), never lost.
 */
function dispatch(env: PartyEnvelope) {
  if (env.from === air.me) return
  act(() => {
    for (const fn of air.listeners)
      try {
        fn(env)
      } catch (e) {
        air.swallowed.push(e)
      }
  })
}

const ME = air.me
const HOME = 'paint'
const START = 'sand'
const TOYS = new Map(
  ['sand', 'paint', 'fourrow', 'swarm', 'aurora', 'tides', 'boids', 'orbit'].map((id) => [
    id,
    id[0].toUpperCase() + id.slice(1),
  ]),
)
const NAMES: Record<string, string> = { ann: 'Ann', bo: 'Bo', cy: 'Cy', dee: 'Dee' }

/** a friend's page: the same rules, its own consent and hops, as bus.test.ts's party() keeps */
type Friend = {
  id: string
  bus: Bus
  sub: string
  consent: Consent
  moved: Set<string>
  planned: Set<string>
  hop: { at: number; key: string; toy: string; n: number } | null
  box: Outbox
}

const now = () => performance.now()

/** Bo's tab hidden or shown, as the browser says it: the hook reads it, and so does his `where` */
const tab = (state: 'hidden' | 'visible') => {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state })
  act(() => void document.dispatchEvent(new Event('visibilitychange')))
}

/**
 * The hook on Bo's page, and friends on the call beside it. `run` moves the clock in steps, as the
 * world does: the hook's own timers fire inside act, every friend ticks, the wire drains to
 * everybody but its sender, friends hop. `lead` is how long the friends were on the Lab before Bo's
 * Lab mounted — the usual order, since somebody is always first.
 */
function call(friendIds: string[], over: Partial<BusInputs> = {}, opt: { lead?: number } = {}) {
  const friends = new Map<string, Friend>()
  const everyone = new Set([ME, ...friendIds])
  const { current: home, following: leader, ...rest } = over
  let current = home ?? HOME
  /* GpuLab's follow: TourStrip's endFollow is Follow's stop, which ends it (onFollow(null)) */
  let following = leader ?? null
  let patch: Partial<BusInputs> = rest
  let arrived = false
  const shows: string[] = []
  const goes: string[] = []
  /** both, in the order they happened: the toy on screen after them is the last */
  const moves: string[] = []
  const said: string[] = []
  /** every follow the hook ended, in its words */
  const ended: string[] = []
  const inputs = (): BusInputs => ({
    inCall: true,
    room: 'room1',
    onLabPage: true,
    gateOpen: true,
    sharing: true,
    me: ME,
    lab: [...friends.values()].map((f) => ({
      id: f.id,
      name: NAMES[f.id],
      route: 'lab',
      sub: f.sub,
      at: now(),
    })),
    roster: friendIds.map((id) => ({ id, name: NAMES[id] })),
    toys: TOYS,
    rollable: [...TOYS.keys()],
    kindOf: () => undefined,
    filter: 'all',
    name: (id) => NAMES[id] ?? null,
    leaderName: 'your friend',
    /* GpuLab's show and pick change the toy on screen; the harness does that between steps */
    show: (toy) => void (shows.push(toy), moves.push(toy)),
    onGo: (toy) => void (goes.push(toy), moves.push(toy)),
    endFollow: (words) => {
      ended.push(words)
      said.push(words)
      following = null
    },
    say: (text) => said.push(text),
    ...patch,
    current,
    following,
  })
  for (const id of friendIds)
    friends.set(id, {
      id,
      bus: listen(id, now()),
      sub: START,
      consent: null,
      moved: new Set(),
      planned: new Set(),
      hop: null,
      box: outbox(KNOBS),
    })
  /* ⚠️ BO AS THE OTHERS SEE HIM: on the Lab and live only while his own `where` names his toy —
     arrived, his gate open (gate.ts's labWhere names no toy behind a shut one), sharing, his tab
     visible (a hidden tab sends `gone`). The friends are always on the Lab and live. */
  const boLive = () => {
    const i = inputs()
    return (
      arrived &&
      i.inCall &&
      i.onLabPage &&
      i.gateOpen &&
      i.sharing &&
      document.visibilityState === 'visible' &&
      !!current
    )
  }
  const ctx = (): Ctx => {
    const present: ReadonlySet<string> = boLive() ? everyone : new Set(friendIds)
    return {
      now: now(),
      present,
      roster: everyone,
      meLive: true,
      subOf: (x) => (!present.has(x) ? null : x === ME ? current : (friends.get(x)?.sub ?? null)),
      people: everyone.size,
      k: KNOBS,
    }
  }
  const plan = (f: Friend) => {
    const n = f.bus.stops.length
    const key = `${f.bus.tour}:${n}`
    if (!n || f.planned.has(key)) return
    f.planned.add(key)
    const p = hopPlan(f.bus, now(), f.consent, everyone.size, f.moved)
    if (p?.do === 'hop') f.hop = { at: p.at, key, toy: f.bus.stops[n - 1].toy, n }
  }
  const apply = (f: Friend, s: { bus: Bus; out: Out[] }) => {
    const prev = f.bus
    f.bus = s.bus
    if (prev !== f.bus && windowGone(prev, f.bus, f.consent)) f.consent = null
    for (const o of s.out) f.box.push(o)
    plan(f)
  }

  /** what every friend's Outbox lets go now, onto the wire: a state as its sender sees who is here */
  const pump = () => {
    for (const f of friends.values())
      for (const o of f.box.take(now())) {
        const m = o.t === 'state' ? wireOf(f.bus, ctx().present, now()) : o
        air.wire.push({ from: f.id, kind: 'bus', body: JSON.parse(JSON.stringify(m)) })
      }
  }
  /** deliver everything on the wire to everybody but its sender, until it is quiet */
  const flush = () => {
    for (let guard = 0; guard < 1000; guard++) {
      pump()
      const e = air.wire.shift()
      if (!e) return
      const m = readBus(e.body)
      if (!m) throw new Error(`readBus refused ${JSON.stringify(e.body)}`)
      for (const f of friends.values())
        if (f.id !== e.from) apply(f, receive(f.bus, ctx(), e.from, m))
      dispatch({ from: e.from, name: NAMES[e.from], kind: e.kind, body: e.body })
    }
    throw new Error('the wire never went quiet')
  }
  const tickFriends = () => {
    for (const f of friends.values()) apply(f, tick(f.bus, ctx()))
  }
  /* the friends' first `lead` ms on the Lab, before Bo's mounts: nobody to answer their hellos */
  for (const end = now() + (opt.lead ?? 0); now() < end; ) {
    vi.advanceTimersByTime(Math.min(100, end - now()))
    tickFriends()
    flush()
  }

  arrived = true
  const hook = renderHook((p: BusInputs) => useBus(p), { initialProps: inputs() })
  const t0 = now()
  const rerender = () => hook.rerender(inputs())
  /** a friend's hops that are due, each against its own consent (rideStep) */
  const hops = () => {
    let moved = false
    for (const f of friends.values()) {
      const h = f.hop
      if (!h || now() < h.at) continue
      f.hop = null
      const r = rideStep({
        consent: f.consent,
        tour: f.bus.tour,
        n: h.n,
        toy: h.toy,
        myToy: f.sub,
        openable: true,
        gateOpen: true,
        sharing: true,
        visible: true,
        onLab: true,
        heldSeat: null,
        inMatch: false,
        moved: f.moved,
      })
      if (r.do !== 'go') continue
      f.sub = r.toy
      f.moved.add(h.key)
      moved = true
    }
    if (moved) rerender()
  }
  /** Bo's own moves: GpuLab's show and pick put the toy on screen, which the next render reads */
  const land = () => {
    const last = moves[moves.length - 1]
    if (last && last !== current) {
      current = last
      rerender()
    }
  }
  const run = (ms: number, step = 100) => {
    const end = now() + ms
    while (now() < end) {
      const by = Math.min(step, end - now())
      act(() => vi.advanceTimersByTime(by))
      tickFriends()
      flush()
      hops()
      flush()
      land()
    }
  }
  const runUntil = (done: () => boolean, max = 120_000) => {
    const end = now() + max
    while (!done() && now() < end) run(100)
    if (!done()) throw new Error('never happened')
  }
  /** a button pressed on a friend's page: its consent first, then the press (party().press) */
  const press = (id: string, p: Press) => {
    const f = friends.get(id)!
    f.consent = consentAfter(f.consent, f.bus, ctx(), p, null)
    apply(f, ask(f.bus, ctx(), p))
    flush()
  }
  const answer = (id: string, on: boolean) => {
    const b = friends.get(id)!.bus
    const a: Answer =
      b.phase === 'ready'
        ? { t: 'ready', on, n: b.stops.length + 1, toy: b.toy! }
        : { t: 'ready', on, n: b.stops.length, toy: b.stops[b.stops.length - 1].toy }
    press(id, a)
  }
  const start = (id: string) => {
    const f = friends.get(id)!
    apply(f, startTour(f.bus, ctx(), 'tour0001'))
    flush()
  }
  /** the guide rolls these faces once the roll opens, picks `toy` once the faces are back, and
      the window is open on every page, Bo's included */
  const rollAndPick = (faces: Faces, toy: string) => {
    const host = friends.get(friendIds[0])!
    runUntil(() => holds(host.bus) && host.bus.phase === 'pick' && now() >= host.bus.openAt)
    const guide = friends.get(host.bus.riders[host.bus.guide].id)!
    press(guide.id, { t: 'roll', faces })
    runUntil(() => guide.bus.phase === 'choose')
    press(guide.id, { t: 'pick', toy })
    runUntil(
      () =>
        [...friends.values()].every((f) => f.bus.phase === 'ready') &&
        hook.result.current.model?.view.bus.phase === 'ready',
    )
  }
  return {
    hook,
    t0,
    friends,
    shows,
    goes,
    said,
    ended,
    /** a change on Bo's page that is not a toy: his gate, his sharing, whom he follows */
    set(next: Partial<BusInputs>) {
      patch = { ...patch, ...next }
      rerender()
    },
    run,
    runUntil,
    flush,
    press,
    answer,
    start,
    rollAndPick,
    host: () => friends.get(friendIds[0])!.bus,
    /** every button the hook draws now, in the panel's line and the line above the toy */
    buttons: (): BusButton[] => {
      const m = hook.result.current.model
      return m ? [...m.line.buttons, ...(m.above?.buttons ?? [])] : []
    },
  }
}

/** the bus messages Bo's page sent, as they went out */
const sentBus = () => air.sent.filter((s) => s.kind === 'bus').map((s) => s.body as Msg)

/** a press on Bo's own page, as BusPanel and TourStrip make it */
const press = (net: ReturnType<typeof call>, btn: BusButton) =>
  act(() => net.hook.result.current.act(btn))
/** Ann starts a tour and Cy is on the call; Ann rolls and picks Swarm, and Cy says yes */
const toSwarm = (net: ReturnType<typeof call>) => {
  net.run(KNOBS.START_MS + 200)
  net.start('ann')
  net.rollAndPick(['fourrow', 'swarm', 'aurora'], 'swarm')
  net.answer('cy', true)
  net.run(200)
  expect(net.hook.result.current.model?.view.bus.phase).toBe('ready')
}
/** the Take me there Bo is looking at */
const take = (net: ReturnType<typeof call>) => {
  const b = net.buttons().find((x) => x.act === 'take')
  expect(b).toBeDefined()
  return b!
}

/*
 * React DOM puts one `selectionchange` listener on the document with the first root it makes in a
 * document, and never takes it off, by design. Without this, an unmount count reads it as a leak
 * whenever the unmount case is the first to mount in its file (`-t`, or a shuffled order), and
 * passes in file order only because an earlier case paid it. Paying it here, before anything
 * counts, keeps the count about the hook.
 */
beforeAll(() => {
  renderHook(() => null).unmount()
})
beforeEach(() => {
  vi.useFakeTimers()
  air.listeners.clear()
  air.wire.length = 0
  air.sent.length = 0
  air.swallowed.length = 0
})
afterEach(() => {
  cleanup()
  const seat = heldSeat.get()
  if (seat) heldSeat.clear(seat)
  Reflect.deleteProperty(document, 'visibilityState')
  vi.restoreAllMocks()
  vi.useRealTimers()
  /* last, so a failure here never leaves a hook mounted for the next case */
  expect(air.swallowed).toEqual([])
})

describe('useBus: the clock is armed for every moment the bus names (wakesOf)', () => {
  it('two friends on the Lab and no tour: Start comes at 3.5 s and not before', () => {
    /* bus.ts: having asked anybody else here, Start waits START_MS — 3.5 s — from listening. The
       friend asks too and nobody answers; nothing re-renders the hook but its own clock and the
       friend's two hellos (at 0 and 3 s). The start-and-age branch (16560dca) slept through 3.5 s
       and only the dev call caught it: neither of two tabs offered Start in 12 s. */
    const net = call(['ann'])
    expect(net.hook.result.current.driving).toBe(true)
    net.run(3_400)
    expect(net.hook.result.current.canStart).toBe(false)
    net.run(99, 1)
    expect(now() - net.t0).toBe(3_499)
    expect(net.hook.result.current.canStart).toBe(false)
    net.run(2, 1)
    expect(net.hook.result.current.canStart).toBe(true)
    /* and it is a hello that went out, not a page that never asked */
    expect(sentBus().filter((m) => m.t === 'hello').length).toBeGreaterThan(0)
  })

  it('a friend already on the Lab when Bo arrives: he asks at once, and Start comes 3.5 s on', () => {
    /* the usual order. Ann has been on the Lab six seconds and her hellos went unanswered before
       Bo was there to hear them, so nothing from her wakes his page: listening has to ask by
       itself, the moment it starts */
    const net = call(['ann'], {}, { lead: 6_000 })
    expect(sentBus()).toEqual([{ v: 1, t: 'hello' }])
    net.run(3_500, 1)
    expect(net.hook.result.current.canStart).toBe(false)
    net.run(1, 1)
    expect(net.hook.result.current.canStart).toBe(true)
  })
})

describe('useBus: what Bo sends is what bus.ts says, and only while he is live', () => {
  it('Bo starts a tour and hosts it: Ann’s page holds his tour, read off the wire', () => {
    /* everywhere else in this file a friend hosts. A host's Outbox holds a stub — "a state is
       due" — and the hook serialises the bus it holds at the moment it goes (wireOf); the stub
       itself is nothing readBus will take */
    const net = call(['ann'])
    net.run(KNOBS.START_MS + 200)
    expect(net.hook.result.current.canStart).toBe(true)
    press(net, { act: 'start', label: '🚌 Start a party tour' })
    net.run(1_000)
    const mine = net.hook.result.current.model!.view.bus
    const ann = net.friends.get('ann')!.bus
    expect(sentBus().some((m) => m.t === 'state')).toBe(true)
    expect(holds(ann)).toBe(true)
    expect(ann.tour).toBe(mine.tour)
    expect(ann.phase).toBe('pick')
    expect(ann.riders.map((r) => r.id)).toEqual(['bo'])
  })

  /*
   * Evan, 29 Nov 2026: tours on a call "only route to shared ones". The hook rolls with GpuLab's
   * own `rollable` — every toy listed to everybody, shared or not — so what keeps a toy nobody
   * shares off the dice is the hook's one call to rollFaces. Here the list is mostly toys nobody
   * shares (Swarm, Sand, Aurora, Tides; Paint is on screen), with four that are played together —
   * Four in a row and Chess at a table, Hearts and Yacht by turns — and the roll is asked with the
   * rand held at four points across its range, the top included. What counts as shared is read from
   * the code (__fixtures__/sharedInCode.ts), never from ways.ts, which the hook's roll consults.
   */
  for (const u of [0, 0.3, 0.6, 0.99])
    it(`Bo’s Roll puts on the wire only toys friends can play together (each draw at ${u})`, () => {
      const net = call(['ann'], {
        toys: new Map([...TOYS, ['hearts', 'Hearts'], ['chess', 'Chess'], ['yacht', 'Yacht']]),
        rollable: [
          'swarm',
          'sand',
          'fourrow',
          'aurora',
          'hearts',
          'paint',
          'tides',
          'chess',
          'yacht',
        ],
      })
      net.run(KNOBS.START_MS + 200)
      press(net, { act: 'start', label: '🚌 Start a party tour' })
      net.runUntil(() => net.buttons().some((b) => b.act === 'roll'))
      vi.spyOn(Math, 'random').mockReturnValue(u)
      const n = sentBus().length
      press(net, net.buttons().find((b) => b.act === 'roll')!)
      net.run(3_000)
      /* Bo hosts the tour he started, so his roll goes out as the state that carries it, once the
         Outbox lets it (STATE_GAP_MS) */
      const faces = sentBus()
        .slice(n)
        .flatMap((m) => (m.t === 'state' && m.faces ? [m.faces] : m.t === 'roll' ? [m.faces] : []))
      expect(faces.length).toBeGreaterThan(0)
      for (const f of faces) {
        expect(f.filter((t) => !SHARED_IN_CODE.has(t))).toEqual([])
        /* face 1 is a table while one is left (bus.ts's rollFaces) */
        expect([f[0], LIVE_IN_CODE.has(f[0])]).toEqual([f[0], true])
      }
      expect(net.friends.get('ann')!.bus.faces).toEqual(faces.at(-1))
    })

  it('a no pressed as the tab hides waits while hidden, and goes when Bo is back', () => {
    /* a yes, then Stay here: the no is paced behind the yes (ASK_GAP_MS), and the tab hides in
       the same instant. Hidden, Bo's `where` names no toy, so nothing may leave his page */
    const net = call(['ann', 'cy'])
    toSwarm(net)
    press(net, take(net))
    press(net, net.buttons().find((x) => x.act === 'stay')!)
    const n = sentBus().length
    tab('hidden')
    net.run(KNOBS.ASK_GAP_MS + 500)
    expect(sentBus().slice(n)).toEqual([])
    tab('visible')
    net.run(100)
    expect(sentBus().slice(n)).toEqual([
      { v: 1, t: 'ready', tour: 'tour0001', n: 1, toy: 'swarm', on: false },
    ])
  })
})

describe('useBus: what arrives off the party is read before it is believed', () => {
  it('a body no client of this code would send changes nothing and throws nothing', () => {
    /* ⚠️ THE HOOK'S ONLY CHECK ON WHAT OTHERS SEND (CLAUDE.md §3): anybody on the call can put
       any `body` on the party channel, and a rewritten client is not obliged to be bus.ts */
    const net = call(['ann', 'cy'])
    toSwarm(net)
    const before = JSON.stringify(net.hook.result.current.model!.view.bus)
    const saidBefore = net.said.length
    for (const body of [
      { v: 1, t: 'ready', tour: 'tour0001', n: 1, toy: 'swarm', on: 'yes' },
      { v: 1, t: 'ready', tour: 'tour0001', n: 1, toy: 7, on: true },
      { v: 1, t: 'hello', extra: { a: 1 } },
      { v: 1, t: 'state', tour: 'tour0001', seq: 1e9, riders: 'x', stops: 3 },
      'hello',
      null,
    ])
      dispatch({ from: 'ann', name: 'Ann', kind: 'bus', body })
    expect(air.swallowed).toEqual([])
    expect(JSON.stringify(net.hook.result.current.model!.view.bus)).toBe(before)
    expect(net.said.slice(saidBefore)).toEqual([])
  })

  it('twenty messages from one friend in one instant: a burst of them is read, and no more', () => {
    /* useBus's sender gate: a burst of 8 a sender, refilled one per 500 ms. bus.ts's own limits
       are per kind (three ready requests a window), so only the gate bounds what is read at all */
    const net = call(['ann'])
    net.run(5_000)
    const read = vi.mocked(readBus)
    read.mockClear()
    for (let j = 0; j < 20; j++)
      dispatch({ from: 'ann', name: 'Ann', kind: 'bus', body: { v: 1, t: 'hello' } })
    expect(read).toHaveBeenCalledTimes(8)
  })
})

describe('useBus: a yes asks what its button said (answerOf)', () => {
  it('seated, "Leave my game and go" asks for Swarm, and the hop leaves the seat', () => {
    const net = call(['ann', 'cy'])
    act(() => heldSeat.set(HOME))
    toSwarm(net)
    const btn = take(net)
    expect(btn).toMatchObject({ n: 1, toy: 'swarm', leaves: 'seat' })
    act(() => net.hook.result.current.act(btn))
    net.run(KNOBS.ASK_GAP_MS + 100)
    /* the yes went out, once, for this window (that it is the BUTTON's window and not the bus's
       is the stale-button case below: here the two are the same) */
    const yes = sentBus().filter((m) => m.t === 'ready')
    expect(yes).toEqual([{ v: 1, t: 'ready', tour: 'tour0001', n: 1, toy: 'swarm', on: true }])
    net.runUntil(() => net.shows.length > 0)
    /* the words said it leaves the game, so the move takes Bo out of it */
    expect(net.shows).toEqual(['swarm'])
    expect(net.hook.result.current.model?.view.myToy).toBe('swarm')
  })

  it('a plain Take me there pressed after sitting down does not leave the seat', () => {
    const net = call(['ann', 'cy'])
    toSwarm(net)
    const plain = take(net)
    expect(plain.leaves).toBeUndefined()
    /* Bo sits down at his game, and presses the button he was looking at */
    act(() => heldSeat.set(HOME))
    act(() => net.hook.result.current.act(plain))
    net.run(KNOBS.ASK_GAP_MS + 100)
    expect(sentBus().filter((m) => m.t === 'ready')).toEqual([
      { v: 1, t: 'ready', tour: 'tour0001', n: 1, toy: 'swarm', on: true },
    ])
    /* the bus goes, Ann and Cy land, and Bo is offered it instead: still at his game */
    net.runUntil(() => net.host().stops.length === 1 && now() >= landedAt(net.host(), 3) + 500)
    expect(net.friends.get('cy')!.sub).toBe('swarm')
    expect(net.shows).toEqual([])
    expect(net.hook.result.current.model?.view.myToy).toBe(HOME)
    expect(net.buttons().some((x) => x.act === 'catchUp' && x.toy === 'swarm')).toBe(true)
  })

  it('a Take me there drawn for stop 1 and pressed in stop 2’s window asks nothing of stop 2', () => {
    /* a button still on screen when the bus has moved on — a slow press, a stale panel — is a yes
       to the departure it was drawn for, which has gone: it must never become a yes to Tides,
       a toy Bo was never asked about */
    const net = call(['ann', 'cy'])
    toSwarm(net)
    const stale = take(net)
    expect(stale).toMatchObject({ n: 1, toy: 'swarm' })
    net.runUntil(() => net.host().stops.length === 1 && now() >= landedAt(net.host(), 3) + 500)
    net.rollAndPick(['tides', 'boids', 'orbit'], 'tides')
    expect(net.hook.result.current.model!.view.bus).toMatchObject({ phase: 'ready', toy: 'tides' })
    const n = sentBus().length
    press(net, stale)
    net.run(KNOBS.ASK_GAP_MS + 100)
    expect(sentBus().slice(n)).toEqual([])
    expect(net.said.at(-1)).toBe(missedWords(net.hook.result.current.model!.view, 'swarm'))
    expect(net.shows).toEqual([])
  })

  it('following somebody, a yes ends the follow and says so', () => {
    /* docs/2026-11-22-lab-tour.md: "Take me there while following ends the follow in words" */
    const net = call(['ann', 'cy'], { following: 'ann', leaderName: 'Ann' })
    toSwarm(net)
    expect(net.ended).toEqual([])
    press(net, take(net))
    expect(net.ended).toEqual([followEndedWords('Ann')])
  })
})

describe('useBus: the page changing is asked at once, and listening stopping takes everything', () => {
  /** Bo rides to Swarm and has landed there */
  const atSwarm = (net: ReturnType<typeof call>) => {
    toSwarm(net)
    press(net, take(net))
    net.runUntil(() => net.host().stops.length === 1 && now() >= landedAt(net.host(), 3) + 500)
    expect(net.hook.result.current.model?.view.myToy).toBe('swarm')
    expect(net.hook.result.current.model?.riding).toBe(true)
  }

  it('sitting down at the stop’s game is said in the same moment, not at the next wake', () => {
    const net = call(['ann', 'cy'])
    atSwarm(net)
    /* the Outbox free again, so nothing but the hook decides when the sit goes */
    net.run(KNOBS.ASK_GAP_MS + 500)
    const n = sentBus().length
    act(() => heldSeat.set('swarm'))
    expect(sentBus().slice(n)).toEqual([{ v: 1, t: 'sit', tour: 'tour0001', n: 1, on: true }])
  })

  it('the gate shutting mid-tour takes the tour off the page and says why', () => {
    const net = call(['ann', 'cy'])
    atSwarm(net)
    net.set({ gateOpen: false })
    expect(net.hook.result.current.model).toBeNull()
    expect(net.hook.result.current.canStart).toBe(false)
    expect(net.said.at(-1)).toBe(GATE_SHUT)
  })
})

describe('useBus: Catch up goes to the stop the bus is at (catchUpToy)', () => {
  it('offered at stop 1 for staying in a game, Catch up at stop 2 goes to stop 2', () => {
    /* the review's case: Cy, offered at stop 1 for staying in her game, was shown "The bus left
       for Hex" at stop 2 with Catch up under it, and the press took her to Four in a row */
    const net = call(['ann', 'cy'])
    net.run(KNOBS.START_MS + 200)
    net.start('ann')
    net.rollAndPick(['fourrow', 'swarm', 'aurora'], 'swarm')
    net.answer('cy', true)
    net.run(200)
    const plain = net.buttons().find((x) => x.act === 'take')!
    act(() => heldSeat.set(HOME))
    act(() => net.hook.result.current.act(plain))
    /* stop 1: Bo stays in his game, offered Swarm */
    net.runUntil(() => net.host().stops.length === 1 && now() >= landedAt(net.host(), 3) + 500)
    expect(net.shows).toEqual([])
    /* stop 2: the turn has passed to Cy, who picks Tides; Bo says nothing */
    expect(net.host().riders[net.host().guide].id).toBe('cy')
    net.rollAndPick(['tides', 'boids', 'orbit'], 'tides')
    net.answer('ann', true)
    net.runUntil(() => net.host().stops.length === 2 && now() >= landedAt(net.host(), 3) + 500)
    expect(net.host().stops.map((s) => s.toy)).toEqual(['swarm', 'tides'])
    const catchUp = net.buttons().find((x) => x.act === 'catchUp')
    expect(catchUp).toBeDefined()
    act(() => net.hook.result.current.act(catchUp!))
    expect(net.goes).toEqual(['tides'])
  })
})

describe('useBus: the line above the toy floats only for a rider (§28)', () => {
  /*
   * docs/OPEN-DECISIONS.md §28: Evan chose "Float it only for riders", 10 Dec 2026. Bo is on the
   * call and has never boarded, so the window offers him Take me there and the departure Come too,
   * and nothing he can press is a no. Asked of the hook itself, every 100 ms of a whole stop: what
   * the line above his toy asks him, and whether it floats.
   */
  it('Bo, never on the bus, sees it in place all stop; his first yes boards him, and it floats', () => {
    const net = call(['ann', 'cy', 'dee'])
    const above = () => net.hook.result.current.model?.above ?? null
    const seen = new Set<string>()
    const look = () => {
      const a = above()
      if (a?.buttons.length) seen.add(`${a.buttons[0].act} ${a.pin ? 'floats' : 'in place'}`)
    }
    net.run(KNOBS.START_MS + 200)
    net.start('ann')
    net.rollAndPick(['fourrow', 'swarm', 'aurora'], 'swarm')
    net.answer('cy', true)
    net.answer('dee', true)
    /* stop 1: from the window to the last rider landing, Bo pressing nothing */
    net.runUntil(() => {
      const landed = net.host().stops.length === 1 && now() >= landedAt(net.host(), 4)
      if (!landed) look()
      return landed
    })
    expect([...seen].sort()).toEqual(['come in place', 'take in place'])
    expect(net.host().went.length).toBe(3)
    expect(net.hook.result.current.model?.view.myToy).toBe(HOME)

    /* stop 2's window, still not on the bus: in place; then his first Take me there */
    seen.clear()
    net.rollAndPick(['tides', 'boids', 'orbit'], 'tides')
    look()
    expect([...seen]).toEqual(['take in place'])
    press(net, take(net))
    net.runUntil(() => net.hook.result.current.model?.riding === true)
    /* the host's state has him on the bus, so his way back — Stay here — floats like anybody's */
    expect(above()).toMatchObject({ buttons: [{ act: 'stay' }], pin: true })
    net.runUntil(() => net.host().stops.length === 2 && now() >= landedAt(net.host(), 4) + 500)
    expect(net.hook.result.current.model?.view.myToy).toBe('tides')

    /* stop 3's window: a rider's, floating */
    seen.clear()
    net.rollAndPick(['orbit', 'boids', 'aurora'], 'orbit')
    look()
    expect([...seen]).toEqual(['take floats'])
  })
})

describe('useBus: unmounting leaves nothing behind', () => {
  it('no timer, no party listener, no window or document listener, and the bus handed on', () => {
    const live = new Map<string, number>()
    const count = (target: EventTarget, name: string) => {
      const add = target.addEventListener.bind(target)
      const remove = target.removeEventListener.bind(target)
      vi.spyOn(target, 'addEventListener').mockImplementation((type, fn, o) => {
        live.set(`${name}:${type}`, (live.get(`${name}:${type}`) ?? 0) + 1)
        add(type, fn, o)
      })
      vi.spyOn(target, 'removeEventListener').mockImplementation((type, fn, o) => {
        live.set(`${name}:${type}`, (live.get(`${name}:${type}`) ?? 0) - 1)
        remove(type, fn, o)
      })
    }
    count(window, 'window')
    count(document, 'document')
    let stores = 0
    const subscribe = heldSeat.subscribe
    vi.spyOn(heldSeat, 'subscribe').mockImplementation((fn) => {
      stores += 1
      const off = subscribe(fn)
      return () => {
        stores -= 1
        off()
      }
    })
    let shared = 0
    const onShared = busNow.subscribe
    vi.spyOn(busNow, 'subscribe').mockImplementation((fn) => {
      shared += 1
      const off = onShared(fn)
      return () => {
        shared -= 1
        off()
      }
    })

    const net = call(['ann'])
    /* a second Lab mounted beside it draws from the first */
    const second = renderHook(() => useBus(callInputs()))
    net.run(KNOBS.START_MS + 200)
    net.start('ann')
    net.run(1_000)
    /* while listening, with a tour: the clock is armed and the hook is on the wire */
    expect(net.hook.result.current.model).not.toBeNull()
    expect(second.result.current.driving).toBe(false)
    expect(vi.getTimerCount()).toBeGreaterThan(0)
    expect(air.listeners.size).toBe(1)
    expect([...live.values()].some((n) => n > 0)).toBe(true)
    expect(stores).toBe(2)
    expect(shared).toBe(1)

    second.unmount()
    net.hook.unmount()
    expect(vi.getTimerCount()).toBe(0)
    expect(air.listeners.size).toBe(0)
    expect(Object.fromEntries([...live].filter(([, n]) => n !== 0))).toEqual({})
    expect(stores).toBe(0)
    expect(shared).toBe(0)
    /* the next Lab mounted drives: the token went with the one that held it */
    const next = renderHook(() => useBus(callInputs()))
    expect(next.result.current.driving).toBe(true)
  })
})

/** the inputs of a Lab on a call with Ann, for a second hook mounted beside the harness's */
function callInputs(): BusInputs {
  return {
    inCall: true,
    room: 'room1',
    onLabPage: true,
    gateOpen: true,
    sharing: true,
    me: ME,
    lab: [{ id: 'ann', name: 'Ann', route: 'lab', sub: START, at: 0 }],
    roster: [{ id: 'ann', name: 'Ann' }],
    current: HOME,
    toys: TOYS,
    rollable: [...TOYS.keys()],
    kindOf: () => undefined,
    filter: 'all',
    name: (id) => NAMES[id] ?? null,
    following: null,
    leaderName: 'your friend',
    show: () => {},
    onGo: () => {},
    endFollow: () => {},
    say: () => {},
  }
}
