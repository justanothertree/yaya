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
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { scriptedRider } from '../../gpu/__fixtures__/riders'
import { QUARRY, startRun, tick } from '../../gpu/trials'
import { TRIALS_GHOSTS, ghostAt, newRecorder, packTrialsGhost } from '../../gpu/trialsGhost'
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

/** everybody in `who` on one call of `kind`, all each other's friends unless said otherwise */
function seat(who: Opened[], kind: RoomKind = 'dm', room = 'call-1') {
  act(() => {
    for (const { page } of who) {
      page.state = {
        inCall: true,
        roomId: room,
        roomKind: kind,
        peers: who
          .filter((o) => o.page !== page)
          .map((o) => ({ id: o.page.id, name: o.page.name, status: 'connected', speaking: false })),
      }
      page.friends = new Set(who.filter((o) => o.page !== page).map((o) => o.page.id))
    }
    for (const { page } of who) page.subs.forEach((fn) => fn())
  })
}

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
afterEach(() => {
  cleanup()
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
})
