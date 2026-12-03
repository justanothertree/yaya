// @vitest-environment happy-dom
/**
 * useCallGhosts, mounted on two pages of one call. Evan, 29 Nov 2026: "Bike trials ghost: Josh's
 * ghost never shows for me on the same call. Reproduce it with a failing test, then fix it."
 *
 * ⚠️ TWO PAGES, EACH ITS OWN COPY OF THE CALL. Evan's tab and Josh's tab each load the party, the
 * Lab's gate and the hook for themselves, and each knows only its own id — so every page here is
 * a fresh module graph (vi.resetModules, then voiceSession mocked for that page alone with
 * vi.doMock). React and the testing library sit outside that graph and are shared, as one page's
 * React would be. What is faked is the transport and nothing else: each page's voiceSession knows
 * its own id, its own roster and its own listeners, and a message crosses as JSON to every other
 * page in the same room. The gate is the real one (gate.ts through social.ts), opened by the dev
 * call's own `devFriends`, and the party is the real one, switched on with its own setSharing.
 *
 * ⚠️ AND THE RUN IS A REAL RIDE. Josh's page records the scripted rider round the Quarry with the
 * same recorder TrialsDemo records with and packs it for the wire; Evan's ghost is then held
 * against a SEPARATE replay of that ride through trials.ts — never against the samples it came
 * from, which would only ask the codec whether it agrees with itself (CLAUDE.md §2).
 */
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { scriptedRider } from '../../gpu/__fixtures__/riders'
import { QUARRY, startRun, tick } from '../../gpu/trials'
import {
  TRIALS_GHOSTS,
  ghostAt,
  newRecorder,
  packTrialsGhost,
  type GhostSample,
} from '../../gpu/trialsGhost'
import { ANSWER_MS } from './ghosts'
import type { PartyEnvelope, RoomKind } from '../../voice/voiceSession'

type CallState = {
  inCall: boolean
  roomId: string | null
  roomKind: RoomKind | null
  peers: { id: string; name: string; status: 'connected'; speaking: boolean }[]
}
/** one browser tab on the call */
type Page = {
  id: string
  name: string
  state: CallState
  subs: Set<() => void>
  listeners: Set<(m: PartyEnvelope) => void>
  /** whom this page's gate counts as a friend (the dev call's devFriends) */
  friends: Set<string>
  /** everything this page put on the call */
  sent: { kind: string; body: unknown }[]
}

const air = {
  pages: new Map<string, Page>(),
  /** sent and not yet delivered: Realtime is a hop away, never inside the sender's own call */
  queue: [] as (PartyEnvelope & { room: string | null })[],
  /** what a listener threw: voiceSession's dispatchParty swallows it, so it is kept and fails */
  swallowed: [] as unknown[],
}

/**
 * A page of its own: a fresh copy of the call's modules, its voiceSession answering for this page
 * alone. `hook` mounts the toy's ghosts on it, as TrialsDemo does.
 */
async function open(id: string, name: string) {
  const page: Page = {
    id,
    name,
    state: { inCall: false, roomId: null, roomKind: null, peers: [] },
    subs: new Set(),
    listeners: new Set(),
    friends: new Set(),
    sent: [],
  }
  air.pages.set(id, page)
  vi.resetModules()
  vi.doMock('../../voice/voiceSession', () => ({
    myPeerId: () => (page.state.inCall ? page.id : null),
    sendParty(kind: string, body: unknown) {
      if (!page.state.inCall) return
      const copy = JSON.parse(JSON.stringify(body)) as unknown
      page.sent.push({ kind, body: copy })
      air.queue.push({ from: page.id, name: page.name, kind, body: copy, room: page.state.roomId })
    },
    onParty(fn: (m: PartyEnvelope) => void) {
      page.listeners.add(fn)
      return () => {
        page.listeners.delete(fn)
      }
    },
    voiceSession: {
      getState: () => page.state,
      subscribe(fn: () => void) {
        page.subs.add(fn)
        return () => {
          page.subs.delete(fn)
        }
      },
    },
  }))
  const { party } = await import('../../party/party')
  const { devFriends } = await import('./friends')
  const { useCallGhosts } = await import('./useCallGhosts')
  devFriends(() => page.friends)
  return {
    page,
    share: (on: boolean) => act(() => party.setSharing(on)),
    /** the hook as TrialsDemo mounts it: `enabled` is the toy running (WebGPU there) */
    hook: (enabled = true) =>
      renderHook((on: boolean) => useCallGhosts('trials', TRIALS_GHOSTS, on), {
        initialProps: enabled,
      }),
  }
}
type Opened = Awaited<ReturnType<typeof open>>

/**
 * Everybody in `who` on one call of `kind`, each the others' friend — except `strangers`, whom
 * nobody counts as a friend and who count nobody (friendship goes both ways, as labCall.ts's does).
 */
function seat(who: Opened[], kind: RoomKind = 'dm', room = 'call-1', strangers: string[] = []) {
  act(() => {
    for (const { page } of who) {
      const others = who.filter((o) => o.page !== page).map((o) => o.page)
      page.state = {
        inCall: true,
        roomId: room,
        roomKind: kind,
        peers: others.map((o) => ({
          id: o.id,
          name: o.name,
          status: 'connected',
          speaking: false,
        })),
      }
      page.friends = new Set(
        strangers.includes(page.id)
          ? []
          : others.filter((o) => !strangers.includes(o.id)).map((o) => o.id),
      )
    }
    for (const { page } of who) page.subs.forEach((fn) => fn())
  })
}

/** somebody leaves the call: their `bye` takes them off everybody's roster */
function leave(who: Opened) {
  act(() => {
    who.page.state = { inCall: false, roomId: null, roomKind: null, peers: [] }
    for (const p of air.pages.values())
      p.state = { ...p.state, peers: p.state.peers.filter((x) => x.id !== who.page.id) }
    for (const p of air.pages.values()) p.subs.forEach((fn) => fn())
  })
}

/** a page's ghost sends: its asks, or its runs */
const sends = (o: Opened, what: 'ask' | 'run') =>
  o.page.sent.filter((s) => s.kind === 'ghost' && (s.body as { act?: string }).act === what)

/**
 * A run of `frames` on the clock, packed — a steady roll from the start, every field on the wire
 * moving — for the cases about who holds what; the ride itself is the first case's.
 */
function runOf(frames: number) {
  const at = [...Array.from({ length: Math.floor(frames / 3) + 1 }, (_, i) => i * 3)]
  if (at[at.length - 1] !== frames) at.push(frames)
  const samples: GhostSample[] = at.map((frame, i) => ({
    frame,
    x: 300 + 4 * i,
    y: 78 - (i % 3),
    a: (i % 5) - 2,
    lean: ((i % 3) - 1) as -1 | 0 | 1,
    rear: -10 + (i % 4),
    front: 8 - (i % 4),
    cut: false,
  }))
  const text = packTrialsGhost(samples)
  if (text === null) throw new Error(`a run of ${frames} did not pack`)
  return text
}

/** a friends call of `names`, everybody sharing, everybody's toy mounted and every hello heard */
async function friendsCall(...names: string[]) {
  const pages: Opened[] = []
  for (const n of names) pages.push(await open(n.toLowerCase(), n))
  seat(pages)
  for (const p of pages) p.share(true)
  const hooks = pages.map((p) => p.hook())
  deliver()
  return { pages, hooks }
}

type Mounted = {
  result: { current: { offer(frames: number, run: string): boolean } }
}
/** a finish on that page: its run offered to the call, as TrialsDemo's finish does; whether it went */
function finish(h: Mounted, frames: number) {
  let went = false
  act(() => {
    went = h.result.current.offer(frames, runOf(frames))
  })
  return went
}

/** one step of everybody's clock, then everything in the air lands */
const wait = (ms: number) => {
  act(() => void vi.advanceTimersByTime(ms))
  deliver()
}
const held = (h: { result: { current: { ghosts: readonly { id: string; frames: number }[] } } }) =>
  h.result.current.ghosts.map((g) => [g.id, g.frames])

/** every message sent so far reaches every other page in its room, in the order it was sent */
function deliver() {
  while (air.queue.length) {
    const { room, ...env } = air.queue.shift()!
    act(() => {
      for (const p of air.pages.values()) {
        if (p.id === env.from || !p.state.inCall || p.state.roomId !== room) continue
        for (const fn of p.listeners)
          try {
            fn(env)
          } catch (e) {
            air.swallowed.push(e)
          }
      }
    })
  }
}

/** Josh's ride: the scripted rider round the Quarry, recorded as TrialsDemo records, and packed */
function rideTheQuarry() {
  const run = startRun(QUARRY)
  const rec = newRecorder(run)
  while (!run.finished && run.frames < 60 * 120) {
    const input = scriptedRider(run.bike)
    tick(run, QUARRY, input)
    rec.after(run, input)
  }
  const text = packTrialsGhost(rec.finish(run))
  if (text === null) throw new Error('the scripted ride did not pack')
  return { frames: run.frames, text }
}

/**
 * The same ride again, through trials.ts alone: where the bike and its wheels were at every frame
 * of the clock. Shares nothing with the recorder, the codec or the hook.
 */
function replayTheQuarry() {
  const run = startRun(QUARRY)
  const at = (r: typeof run) => ({
    body: [r.bike.x, r.bike.y] as const,
    wheels: r.bike.wheels.map((w) => [w.x, w.y] as const),
  })
  const poses = [at(run)]
  while (!run.finished && run.frames < 60 * 120) {
    tick(run, QUARRY, scriptedRider(run.bike))
    poses[run.frames] = at(run)
  }
  return { frames: run.frames, poses }
}

beforeAll(() => {
  renderHook(() => null).unmount()
})
beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  air.pages.clear()
  air.queue.length = 0
  vi.doUnmock('../../voice/voiceSession')
  /* last, so a failure here never leaves a hook mounted for the next case */
  expect(air.swallowed.splice(0)).toEqual([])
})

describe("a friend's Bike trials ghost on the call", () => {
  it("Josh finishes the Quarry and his run rides on Evan's screen, where his bike went, at every frame of Evan's clock", async () => {
    const evan = await open('evan', 'Evan')
    const josh = await open('josh', 'Josh')
    seat([evan, josh])
    evan.share(true)
    josh.share(true)
    const onEvan = evan.hook()
    const onJosh = josh.hook()
    deliver()

    const ride = rideTheQuarry()
    act(() => void onJosh.result.current.offer(ride.frames, ride.text))
    deliver()

    /* Josh's run went out on the call once, as a ghost */
    expect(
      josh.page.sent.filter(
        (s) => s.kind === 'ghost' && (s.body as { act?: string }).act === 'run',
      ),
    ).toHaveLength(1)
    const got = onEvan.result.current.ghosts
    expect(got.map((g) => [g.id, g.name, g.frames])).toEqual([['josh', 'Josh', 1126]])

    const truth = replayTheQuarry()
    expect(truth.frames).toBe(1126)
    let body = 0
    let wheel = 0
    for (let f = 0; f <= truth.frames; f++) {
      const p = ghostAt(got[0].ghost, f, got[0].colour)
      const t = truth.poses[f]
      body = Math.max(body, Math.hypot(p.body[0] - t.body[0], p.body[1] - t.body[1]))
      for (const [k, w] of [p.rear, p.front].entries())
        wheel = Math.max(wheel, Math.hypot(w[0] - t.wheels[k][0], w[1] - t.wheels[k][1]))
    }
    expect(body).toBeLessThan(0.15)
    expect(wheel).toBeLessThan(0.2)
  })

  it('nothing is sent and nothing shows while the Lab may not share: a stranger, a Lounge call, sharing off', async () => {
    const ride = runOf(2470)
    for (const how of ['stranger', 'lounge', 'not sharing'] as const) {
      cleanup()
      air.pages.clear()
      air.queue.length = 0
      const evan = await open('evan', 'Evan')
      const josh = await open('josh', 'Josh')
      const zed = await open('zed', 'Zed')
      seat(
        how === 'stranger' ? [evan, josh, zed] : [evan, josh],
        how === 'lounge' ? 'lounge' : 'dm',
        'call-1',
        how === 'stranger' ? ['zed'] : [],
      )
      evan.share(how !== 'not sharing')
      josh.share(true)
      const onEvan = evan.hook()
      josh.hook()
      deliver()
      expect([how, onEvan.result.current.live]).toEqual([how, false])
      /* Evan's finish goes nowhere, and Evan never asked */
      expect([how, finish(onEvan, 2470)]).toEqual([how, false])
      expect([how, sends(evan, 'run').length, sends(evan, 'ask').length]).toEqual([how, 0, 0])
      /* Josh's run — sent while his own gate is open, as on the dm call — is never drawn */
      air.queue.push({
        from: 'josh',
        name: 'Josh',
        kind: 'ghost',
        body: {
          act: 'run',
          toy: 'trials',
          v: 1,
          course: 'quarry',
          frames: 2470,
          every: 3,
          run: ride,
        },
        room: 'call-1',
      })
      deliver()
      expect([how, held(onEvan)]).toEqual([how, []])
    }
  })

  it("Evan's best this call goes out, and only a run that beats it", async () => {
    const {
      pages: [evan],
      hooks: [onEvan],
    } = await friendsCall('Evan', 'Josh')
    expect([2470, 2600, 2470, 2400].map((f) => finish(onEvan, f))).toEqual([
      true,
      false,
      false,
      true,
    ])
    expect(sends(evan, 'run').map((s) => (s.body as { frames: number }).frames)).toEqual([
      2470, 2400,
    ])
  })

  it('asks on arriving, and answers three asks in a second with two runs: at once, and once more at the end', async () => {
    const {
      pages: [evan],
      hooks: [onEvan],
    } = await friendsCall('Evan')
    /* alone, the gate is shut: Evan's toy is up and asks nobody until a friend is there */
    expect(sends(evan, 'ask')).toHaveLength(0)
    const ann = await open('ann', 'Ann')
    seat([evan, ann])
    ann.share(true)
    deliver()
    expect(sends(evan, 'ask')).toHaveLength(1)
    finish(onEvan, 2470)
    deliver()
    wait(ANSWER_MS + 1000)
    const answers = () => sends(evan, 'run').length - 1
    /* Ann, then Bo half a second later, then Cy: each arrives on Bike trials, which asks */
    const onAnn = ann.hook()
    deliver()
    expect(answers()).toBe(1)
    const bo = await open('bo', 'Bo')
    seat([evan, ann, bo])
    bo.share(true)
    wait(500)
    const onBo = bo.hook()
    deliver()
    expect(answers()).toBe(1)
    const cy = await open('cy', 'Cy')
    seat([evan, ann, bo, cy])
    cy.share(true)
    wait(500)
    const onCy = cy.hook()
    deliver()
    expect(answers()).toBe(1)
    wait(500)
    expect(answers()).toBe(1)
    wait(499)
    expect(answers()).toBe(1)
    wait(1)
    expect(answers()).toBe(2)
    wait(ANSWER_MS * 3)
    expect(answers()).toBe(2)
    /* and everybody who asked holds Evan's run, Bo and Cy from the trailing answer alone */
    for (const h of [onAnn, onBo, onCy]) expect(held(h)).toEqual([['evan', 2470]])
  })

  it("Josh's ghost goes when he leaves the call, and his colour is free for the next friend", async () => {
    const {
      pages: [evan, josh],
      hooks: [onEvan, onJosh],
    } = await friendsCall('Evan', 'Josh')
    finish(onJosh, 2470)
    deliver()
    expect(held(onEvan)).toEqual([['josh', 2470]])
    leave(josh)
    expect(held(onEvan)).toEqual([])
    const ann = await open('ann', 'Ann')
    seat([evan, ann])
    ann.share(true)
    const onAnn = ann.hook()
    deliver()
    finish(onAnn, 2600)
    deliver()
    expect(onEvan.result.current.ghosts.map((g) => [g.id, g.colour])).toEqual([['ann', 0]])
  })

  it("a ghost held is hidden while Evan's gate is shut, and rides again when it opens", async () => {
    const {
      pages: [evan, josh],
      hooks: [onEvan, onJosh],
    } = await friendsCall('Evan', 'Josh')
    finish(onJosh, 2470)
    deliver()
    expect(held(onEvan)).toEqual([['josh', 2470]])
    /* Evan stops sharing: nothing is drawn, though the run is still Josh's best this call */
    evan.share(false)
    expect([onEvan.result.current.live, held(onEvan)]).toEqual([false, []])
    evan.share(true)
    deliver()
    expect([onEvan.result.current.live, held(onEvan)]).toEqual([true, [['josh', 2470]]])
    /* a stranger joins the call: the same, and Josh's ghost is back once they have gone */
    const zed = await open('zed', 'Zed')
    seat([evan, josh, zed], 'dm', 'call-1', ['zed'])
    expect([onEvan.result.current.live, held(onEvan)]).toEqual([false, []])
    leave(zed)
    deliver()
    expect([onEvan.result.current.live, held(onEvan)]).toEqual([true, [['josh', 2470]]])
  })

  it('a call ending ends every best in it: the next call starts from nothing', async () => {
    const {
      pages: [evan, josh],
      hooks: [onEvan, onJosh],
    } = await friendsCall('Evan', 'Josh')
    finish(onEvan, 2470)
    finish(onJosh, 2500)
    deliver()
    expect(held(onEvan)).toEqual([['josh', 2500]])
    leave(josh)
    leave(evan)
    seat([evan, josh], 'dm', 'call-2')
    evan.share(true)
    josh.share(true)
    deliver()
    expect(held(onEvan)).toEqual([])
    /* slower than last call's best, and Evan's first finish of this one: it goes out */
    expect(finish(onEvan, 2600)).toBe(true)
    deliver()
    expect(held(onJosh)).toEqual([['evan', 2600]])
  })

  it('a run for another toy or another course is not a Bike trials ghost', async () => {
    const {
      hooks: [onEvan],
    } = await friendsCall('Evan', 'Josh')
    const run = (body: object) =>
      air.queue.push({
        from: 'josh',
        name: 'Josh',
        kind: 'ghost',
        body: {
          act: 'run',
          toy: 'trials',
          v: 1,
          course: 'quarry',
          frames: 2470,
          every: 3,
          run: runOf(2470),
          ...body,
        },
        room: 'call-1',
      })
    run({ toy: 'timetrial' })
    run({ course: 'canyon' })
    run({ v: 2 })
    run({ every: 2 })
    run({ frames: 2471 })
    deliver()
    expect(held(onEvan)).toEqual([])
    run({})
    deliver()
    expect(held(onEvan)).toEqual([['josh', 2470]])
  })

  it("an ask for another toy is not answered with Evan's Bike trials run", async () => {
    /* a friend on Time trial asking for ghosts wants Time trial's: a Bike trials run would be
       sent to the whole call for nobody (ghosts.ts's book is per toy; the ask names its toy) */
    const {
      pages: [evan],
      hooks: [onEvan],
    } = await friendsCall('Evan', 'Josh')
    finish(onEvan, 2470)
    deliver()
    wait(ANSWER_MS + 1)
    const ask = (toy: string) =>
      air.queue.push({
        from: 'josh',
        name: 'Josh',
        kind: 'ghost',
        body: { act: 'ask', toy, v: 1 },
        room: 'call-1',
      })
    ask('timetrial')
    deliver()
    expect(sends(evan, 'run')).toHaveLength(1)
    /* and no trailing answer owed for it either */
    wait(ANSWER_MS)
    expect(sends(evan, 'run')).toHaveLength(1)
    ask('trials')
    deliver()
    expect(sends(evan, 'run')).toHaveLength(2)
  })

  it('a run from somebody the call does not list is never drawn', async () => {
    const {
      hooks: [onEvan],
    } = await friendsCall('Evan', 'Josh')
    air.queue.push({
      from: 'mallory',
      name: 'Mallory',
      kind: 'ghost',
      body: {
        act: 'run',
        toy: 'trials',
        v: 1,
        course: 'quarry',
        frames: 2470,
        every: 3,
        run: runOf(2470),
      },
      room: 'call-1',
    })
    deliver()
    expect(held(onEvan)).toEqual([])
  })

  it('with the toy not running (no WebGPU), it neither asks nor answers', async () => {
    const evan = await open('evan', 'Evan')
    const josh = await open('josh', 'Josh')
    seat([evan, josh])
    evan.share(true)
    josh.share(true)
    const onEvan = evan.hook(false)
    deliver()
    expect(sends(evan, 'ask')).toHaveLength(0)
    expect(finish(onEvan, 2470)).toBe(false)
    /* and a best made while it ran is not answered once it stops */
    onEvan.rerender(true)
    deliver()
    expect(sends(evan, 'ask')).toHaveLength(1)
    finish(onEvan, 2470)
    wait(ANSWER_MS + 1)
    onEvan.rerender(false)
    josh.hook()
    wait(ANSWER_MS * 2)
    expect(sends(evan, 'run')).toHaveLength(1)
  })

  it('unmounting leaves nothing behind: no party listener, no call subscription, no answer owed', async () => {
    const evan = await open('evan', 'Evan')
    const josh = await open('josh', 'Josh')
    seat([evan, josh])
    evan.share(true)
    josh.share(true)
    /* what this page listens to before the toy is mounted: the gate and the party, not the toy */
    const before = { subs: evan.page.subs.size, listeners: evan.page.listeners.size }
    const onEvan = evan.hook()
    deliver()
    finish(onEvan, 2470)
    deliver()
    /* two asks inside ANSWER_MS: the first is answered at once, the second owes a trailing answer */
    const onJosh = josh.hook()
    deliver()
    onJosh.unmount()
    josh.hook()
    deliver()
    expect(sends(evan, 'run')).toHaveLength(1)
    expect(vi.getTimerCount()).toBe(1)
    expect(evan.page.listeners.size).toBe(before.listeners + 1)
    expect(evan.page.subs.size).toBeGreaterThan(before.subs)

    onEvan.unmount()
    expect(vi.getTimerCount()).toBe(0)
    expect(evan.page.listeners.size).toBe(before.listeners)
    expect(evan.page.subs.size).toBe(before.subs)
    /* and the answer that was owed is never sent by a toy that is gone */
    wait(ANSWER_MS * 2)
    expect(sends(evan, 'run')).toHaveLength(1)
  })

  it('a slower run from Josh never replaces his faster one, and his colour holds when Ann arrives', async () => {
    const {
      pages: [evan, josh],
      hooks: [onEvan, onJosh],
    } = await friendsCall('Evan', 'Josh')
    finish(onJosh, 2400)
    deliver()
    /* Josh's toy remounts: his best this call starts again, and his next, slower finish goes out */
    onJosh.unmount()
    const again = josh.hook()
    deliver()
    finish(again, 2600)
    deliver()
    expect(sends(josh, 'run')).toHaveLength(2)
    expect(held(onEvan)).toEqual([['josh', 2400]])
    /* Ann sorts before Josh and comes second: Josh keeps the colour he had, she takes the next */
    const ann = await open('ann', 'Ann')
    seat([evan, josh, ann])
    ann.share(true)
    const onAnn = ann.hook()
    deliver()
    finish(onAnn, 2300)
    deliver()
    expect(onEvan.result.current.ghosts.map((g) => [g.id, g.frames, g.colour])).toEqual([
      ['ann', 2300, 1],
      ['josh', 2400, 0],
    ])
  })
})
