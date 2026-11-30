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
 */
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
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
import type { BusButton } from './busWords'
import { busNow } from './busNow'
import { heldSeat } from './held'
import { useBus, type BusInputs } from './useBus'

/* the party channel: what the hook sends, and who listens */
const air = vi.hoisted(() => ({
  me: 'bo',
  listeners: new Set<(m: PartyEnvelope) => void>(),
  wire: [] as { from: string; kind: string; body: unknown }[],
  sent: [] as { kind: string; body: unknown }[],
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

const ME = air.me
const HOME = 'paint'
const START = 'sand'
const TOYS = new Map(
  ['sand', 'paint', 'fourrow', 'swarm', 'aurora', 'tides', 'boids', 'orbit'].map((id) => [
    id,
    id[0].toUpperCase() + id.slice(1),
  ]),
)
const NAMES: Record<string, string> = { ann: 'Ann', bo: 'Bo', cy: 'Cy' }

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

/**
 * The hook on Bo's page, and friends on the call beside it. `run` moves the clock in steps, as the
 * world does: the hook's own timers fire inside act, every friend ticks, the wire drains to
 * everybody but its sender, friends hop.
 */
function call(friendIds: string[], over: Partial<BusInputs> = {}) {
  const friends = new Map<string, Friend>()
  const everyone = new Set([ME, ...friendIds])
  let current = over.current ?? HOME
  const shows: string[] = []
  const goes: string[] = []
  /** both, in the order they happened: the toy on screen after them is the last */
  const moves: string[] = []
  const said: string[] = []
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
    current,
    toys: TOYS,
    rollable: [...TOYS.keys()],
    kindOf: () => undefined,
    filter: 'all',
    name: (id) => NAMES[id] ?? null,
    following: null,
    leaderName: 'your friend',
    /* GpuLab's show and pick change the toy on screen; the harness does that between steps */
    show: (toy) => void (shows.push(toy), moves.push(toy)),
    onGo: (toy) => void (goes.push(toy), moves.push(toy)),
    endFollow: (words) => said.push(words),
    say: (text) => said.push(text),
    ...over,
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
  /* every page on the call sees everybody on the Lab and live */
  const ctx = (): Ctx => ({
    now: now(),
    present: everyone,
    roster: everyone,
    meLive: true,
    subOf: (x) => (x === ME ? current : (friends.get(x)?.sub ?? null)),
    people: everyone.size,
    k: KNOBS,
  })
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

  const hook = renderHook((p: BusInputs) => useBus(p), { initialProps: inputs() })
  const t0 = now()
  const rerender = () => hook.rerender(inputs())

  /** what every friend's Outbox lets go now, onto the wire */
  const pump = () => {
    for (const f of friends.values())
      for (const o of f.box.take(now())) {
        const m = o.t === 'state' ? wireOf(f.bus, everyone, now()) : o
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
      if (e.from !== ME) {
        const env: PartyEnvelope = { from: e.from, name: NAMES[e.from], kind: e.kind, body: e.body }
        act(() => air.listeners.forEach((fn) => fn(env)))
      }
    }
    throw new Error('the wire never went quiet')
  }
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
      for (const f of friends.values()) apply(f, tick(f.bus, ctx()))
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

beforeEach(() => {
  vi.useFakeTimers()
  air.listeners.clear()
  air.wire.length = 0
  air.sent.length = 0
})
afterEach(() => {
  cleanup()
  heldSeat.clear(HOME)
  vi.restoreAllMocks()
  vi.useRealTimers()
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
})

describe('useBus: a yes asks what its button said (answerOf)', () => {
  /** Ann starts a tour and Cy is on the call; Ann rolls and picks Swarm, and Cy says yes */
  const toSwarm = (net: ReturnType<typeof call>) => {
    net.run(KNOBS.START_MS + 200)
    net.start('ann')
    net.rollAndPick(['fourrow', 'swarm', 'aurora'], 'swarm')
    net.answer('cy', true)
    net.run(200)
    expect(net.hook.result.current.model?.view.bus.phase).toBe('ready')
  }
  const take = (net: ReturnType<typeof call>) => {
    const b = net.buttons().find((x) => x.act === 'take')
    expect(b).toBeDefined()
    return b!
  }

  it('seated, "Leave my game and go" asks for Swarm, and the hop leaves the seat', () => {
    const net = call(['ann', 'cy'])
    act(() => heldSeat.set(HOME))
    toSwarm(net)
    const btn = take(net)
    expect(btn).toMatchObject({ n: 1, toy: 'swarm', leaves: 'seat' })
    act(() => net.hook.result.current.act(btn))
    net.run(KNOBS.ASK_GAP_MS + 100)
    /* what went out is the button's own departure and toy */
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
