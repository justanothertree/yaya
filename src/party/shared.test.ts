import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/*
 * A shared window's sharer is never told who follows it (shared.ts's header) — and the Lab's
 * Follow now is, to its leader alone (Evan, 26 Nov 2026; src/lab/social/gate.ts's labWhere). The
 * exception is the Lab's, and this keeps it there: following a window, or everything somebody
 * shows, or stopping, puts nothing on the call's channel at all.
 *
 * The call stands in for voiceSession as the store meets it: what goes out (`sent`), who hears
 * what comes in (`heard`), and the roster, which changes the way voiceSession's does — somebody
 * is taken off it by their `bye` (or their connection closing) and by nothing else.
 */
type Envelope = { from: string; name: string; kind: string; body: unknown }
const call = vi.hoisted(() => {
  const voice = new Set<() => void>()
  const heard = new Set<(m: Envelope) => void>()
  let state = { inCall: true, peers: [] as { id: string }[] }
  return {
    sent: [] as [string, unknown][],
    /** when each of `sent` went out, on the (fake) clock */
    sentAt: [] as number[],
    heard,
    voice,
    /** while set, what this store sends comes back to it as this person's, as Ann would hear Bo */
    loop: null as null | { from: string; name: string },
    getState: () => state,
    roster(ids: string[]) {
      state = { ...state, peers: ids.map((id) => ({ id })) }
      voice.forEach((fn) => fn())
    },
  }
})
vi.mock('../voice/voiceSession', () => ({
  sendParty: (kind: string, body: unknown) => {
    call.sent.push([kind, body])
    call.sentAt.push(performance.now())
    const loop = call.loop
    if (loop) call.heard.forEach((fn) => fn({ ...loop, kind, body }))
  },
  onParty: (fn: (m: Envelope) => void) => (call.heard.add(fn), () => call.heard.delete(fn)),
  voiceSession: {
    subscribe: (fn: () => void) => (call.voice.add(fn), () => call.voice.delete(fn)),
    getState: () => call.getState(),
  },
}))
/* a state push is queued on a timer; node has no window, and its own timers are the same thing */
vi.stubGlobal('window', globalThis)
const { shared } = await import('./shared')

describe('a shared window’s sharer is still never told', () => {
  it('following, following everything, and stopping each send nothing', () => {
    shared.register(
      'visualizer',
      () => ({ mode: 1 }),
      () => {},
    )
    call.sent.length = 0
    shared.follow('visualizer', 'ann')
    shared.followAll('ann')
    shared.unfollow('visualizer')
    shared.followAll('bo')
    shared.unfollowAll('bo')
    expect(call.sent).toEqual([])
    /* and the room is what changed, here and only here */
    expect(shared.getState().following).toEqual({})
    expect(shared.getState().followingAll).toEqual([])
  })
  it('while offering a window does go out: the probe hears a send when there is one', () => {
    call.sent.length = 0
    shared.offer('visualizer', 'Visualiser')
    expect(call.sent.map(([kind]) => kind)).toContain('win')
    shared.withdraw('visualizer')
  })
})

/*
 * ⚠️ AN OFFER LASTS AS LONG AS ITS SHARER, NOT AS LONG AS THEIR LAST MESSAGE (Evan's queue of
 * 11 Dec 2026, docs/OPEN-DECISIONS.md §32). The store judged an offer by the clock alone: one
 * with nothing behind it for STALE_MS (20 s) was swept away. That was wrong in both directions.
 * Somebody who left the call kept their 👁 on everybody's dock for up to 20 s, though the call had
 * already said they had gone; and somebody still sharing lost it 20 to 25 s after they shared if
 * they touched nothing, because the visualiser only says anything when it changes.
 */
describe('an offer lasts as long as its sharer', () => {
  let stop: () => void = () => {}
  beforeEach(() => {
    vi.useFakeTimers()
    call.roster(['p-bo', 'p-cy'])
    stop = shared.start()
    call.sent.length = 0
    call.sentAt.length = 0
  })
  afterEach(() => {
    call.loop = null
    for (const p of shared.getState().followingAll) shared.unfollowAll(p)
    for (const id of shared.getState().sharing) shared.withdraw(id)
    stop()
    vi.useRealTimers()
  })

  /** a window offered or withdrawn on the call, as somebody's browser announces it */
  const hear = (from: string, name: string, act: 'offer' | 'drop', id = 'visualizer') =>
    call.heard.forEach((fn) => fn({ from, name, kind: 'win', body: { act, id } }))
  const sharers = () => shared.sharers().map((s) => s.name)

  it('somebody who leaves the call loses their 👁 at once, and nobody still follows them', () => {
    hear('p-bo', 'Bo', 'offer')
    hear('p-cy', 'Cy', 'offer')
    shared.followAll('p-bo')
    expect(shared.getState().following).toEqual({ visualizer: 'p-bo' })
    vi.advanceTimersByTime(3000)
    /* Bo presses Leave, or closes the tab: the call's `bye` takes them off the roster */
    call.roster(['p-cy'])
    expect(sharers()).toEqual(['Cy'])
    expect(shared.getState().following).toEqual({})
    /* the standing answer is kept, as after Bo stops sharing: back and sharing, followed again */
    call.roster(['p-cy', 'p-bo'])
    hear('p-bo', 'Bo', 'offer')
    expect(shared.getState().following).toEqual({ visualizer: 'p-bo' })
  })

  it('somebody who stops sharing loses it at once, as before', () => {
    hear('p-bo', 'Bo', 'offer')
    shared.follow('visualizer', 'p-bo')
    hear('p-bo', 'Bo', 'drop')
    expect(sharers()).toEqual([])
    expect(shared.getState().following).toEqual({})
  })

  it('an offer from somebody not on the roster yet is no departure: joining takes a moment', () => {
    /* a newcomer's party messages can arrive before their voice handshake puts them on the
       roster; only somebody who WAS on it and is not any more has gone */
    hear('p-dee', 'Dee', 'offer')
    call.roster(['p-bo', 'p-cy', 'p-eve'])
    call.roster(['p-bo', 'p-cy', 'p-eve', 'p-dee'])
    /* and somebody else coming and going takes nothing from anyone else */
    call.roster(['p-bo', 'p-dee'])
    expect(sharers()).toEqual(['Dee'])
  })

  it('somebody still sharing never lapses, however long their window sits idle', () => {
    shared.register(
      'visualizer',
      () => ({ mode: 1 }),
      () => {},
    )
    /* this store shares, and hears what it sends as Ann hears Bo: the real sender and the real
       sweep, on one clock */
    call.loop = { from: 'p-bo', name: 'Bo' }
    shared.offer('visualizer', 'Visualiser')
    const missing: number[] = []
    for (let s = 1; s <= 120; s++) {
      vi.advanceTimersByTime(1000)
      if (!sharers().includes('Bo')) missing.push(s)
    }
    expect(missing).toEqual([])
    /* and stopping still stops it: the refresh keeps nothing alive that was withdrawn */
    shared.withdraw('visualizer')
    expect(sharers()).toEqual([])
    const before = call.sent.length
    vi.advanceTimersByTime(60000)
    expect(call.sent.length).toBe(before)
    expect(sharers()).toEqual([])
  })

  it('and an idle share costs one message every five seconds: twelve a minute a window', () => {
    shared.register(
      'visualizer',
      () => ({ mode: 1 }),
      () => {},
    )
    shared.offer('visualizer', 'Visualiser')
    vi.advanceTimersByTime(1000)
    const from = call.sent.length
    const t0 = performance.now()
    vi.advanceTimersByTime(60000)
    const about = call.sent
      .slice(from)
      .filter(([kind, b]) => kind === 'win' && (b as { id?: string }).id === 'visualizer')
    expect(about.length).toBe(12)
    /* never more than five seconds of quiet, where the others give up after twenty */
    const at = [t0, ...call.sentAt.slice(from), t0 + 60000]
    const gaps = at.slice(1).map((t, i) => t - at[i])
    expect(Math.max(...gaps)).toBeLessThanOrEqual(5000)
  })

  it('a refresh is not a window opened next, so it takes no window you follow back', () => {
    /* following everything of Bo's and of Cy's, both on the visualiser: the window is Cy's,
       the last one asked for, and Bo saying again that theirs is still there must not flip it */
    hear('p-bo', 'Bo', 'offer')
    hear('p-cy', 'Cy', 'offer')
    shared.followAll('p-bo')
    shared.followAll('p-cy')
    expect(shared.getState().following).toEqual({ visualizer: 'p-cy' })
    const whose: string[] = []
    for (let i = 0; i < 6; i++) {
      vi.advanceTimersByTime(5000)
      hear('p-cy', 'Cy', 'offer')
      whose.push(shared.getState().following.visualizer)
      hear('p-bo', 'Bo', 'offer')
      whose.push(shared.getState().following.visualizer)
    }
    expect(new Set(whose)).toEqual(new Set(['p-cy']))
    expect(sharers()).toEqual(['Bo', 'Cy'])
  })

  it('a tab that crashes without a word still goes by the sweep, and the follow with it', () => {
    hear('p-bo', 'Bo', 'offer')
    shared.followAll('p-bo')
    /* a crash says nothing and leaves Bo on the roster: WebRTC only marks them reconnecting */
    vi.advanceTimersByTime(19000)
    expect(sharers()).toEqual(['Bo'])
    vi.advanceTimersByTime(6000)
    expect(sharers()).toEqual([])
    /* rather than a window still following somebody nobody can see, named "Someone" */
    expect(shared.getState().following).toEqual({})
  })
})
