// @vitest-environment happy-dom
/**
 * useFollow, mounted: following somebody on the Lab, from followStep's answer (tour.ts, tested on
 * its own in tour.test.ts) to a move, an offer or a stop on the page. What is asked here is the
 * wiring tour.test.ts cannot reach: that a settle is asked again when it runs out, that the press
 * is spent on its first ask, that the seat and the play rule reach followStep from the page, and
 * that a stop ends the follow.
 *
 * Mounted the way TourStrip mounts it: `following` is state that onFollow sets (GpuLab's), the
 * leader is the party's entry for whoever is followed, and a move puts its toy on screen (onLead,
 * GpuLab's show) before the next render reads `current`. Only voiceSession is faked, for one id.
 *
 * ⚠️ AND NOTHING SITS ON A DEFAULT IT NEVER LEAVES: Bo's tab hides, the leader crosses him and goes
 * quiet, because with his tab always visible and the leader only ever moving forward, three of the
 * hook's rules — your hidden tab, a crossing, a toy declined staying declined — could be deleted
 * with every case still green (CLAUDE.md §2, "a fixture sitting on DEFAULTS").
 */
import { act, cleanup, renderHook } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { PartyHere } from '../../party/party'
import { heldSeat } from './held'
import { PLAY_HOLD_MS } from './tour'
import { useFollow } from './useFollow'

vi.mock('../../voice/voiceSession', () => ({ myPeerId: () => 'bo' }))

const TOYS = new Map(
  ['sand', 'paint', 'swarm', 'aurora', 'tides'].map((id) => [
    id,
    id[0].toUpperCase() + id.slice(1),
  ]),
)

type World = {
  /** where Ann is, as the party has her: undefined is quiet */
  ann: Pick<PartyHere, 'route' | 'sub'> | undefined
  onRoster: boolean
  gateOpen: boolean
  sharing: boolean
}

/** Bo's strip, on 'paint', with Ann on the call */
function strip(initial: Partial<World> = {}) {
  let world: World = {
    ann: { route: 'lab', sub: 'sand' },
    onRoster: true,
    gateOpen: true,
    sharing: true,
    ...initial,
  }
  let current = 'paint'
  const leads: string[] = []
  const follows: (string | null)[] = []
  const said: string[] = []
  const statusRef = { current: null }
  const hook = renderHook(
    (w: World & { current: string }) => {
      const [following, setFollowing] = useState<string | null>(null)
      const f = useFollow({
        inCall: true,
        onLabPage: true,
        following,
        onFollow: (id) => {
          follows.push(id)
          setFollowing(id)
        },
        onLead: (toy) => {
          leads.push(toy)
        },
        leader: following && w.ann ? { id: 'ann', name: 'Ann', at: 0, ...w.ann } : undefined,
        onRoster: !!following && w.onRoster,
        gateOpen: w.gateOpen,
        sharing: w.sharing,
        current: w.current,
        toys: TOYS,
        people: 2,
        leaderName: 'Ann',
        statusRef,
        say: (text) => {
          said.push(text)
        },
      })
      return { ...f, following }
    },
    { initialProps: { ...world, current } },
  )
  /** GpuLab's show: the toy a move went to is on screen at the next render */
  const settle = () => {
    const last = leads[leads.length - 1]
    if (last && last !== current) {
      current = last
      hook.rerender({ ...world, current })
    }
  }
  return {
    hook,
    leads,
    follows,
    said,
    get current() {
      return current
    },
    set(next: Partial<World>) {
      world = { ...world, ...next }
      hook.rerender({ ...world, current })
      settle()
    },
    follow(id: string | null) {
      act(() => hook.result.current.follow(id))
      settle()
    },
    wait(ms: number) {
      act(() => vi.advanceTimersByTime(ms))
      settle()
    },
  }
}

/** Bo's tab hidden or shown, as the browser says it */
const tab = (state: 'hidden' | 'visible') => {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state })
  act(() => void document.dispatchEvent(new Event('visibilitychange')))
}

/** a toy on the page, the way the Lab mounts one: a press inside it is playing it */
function toyOnPage() {
  const toy = document.createElement('div')
  toy.className = 'lab-toy'
  const knob = document.createElement('button')
  toy.append(knob)
  document.body.append(toy)
  return { toy, knob }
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
})
afterEach(() => {
  cleanup()
  heldSeat.clear('sand')
  heldSeat.clear('paint')
  document.body.innerHTML = ''
  Reflect.deleteProperty(document, 'visibilityState')
  vi.restoreAllMocks()
  vi.useRealTimers()
})

describe('useFollow: following moves you, offers or stops as followStep says', () => {
  it('moves you to the leader’s new toy once it has held still a second, and not before', () => {
    /* tour.ts: "one second for two people" — a leader clicking through toys moves you once */
    const s = strip()
    s.follow('ann')
    expect(s.current).toBe('sand')
    s.set({ ann: { route: 'lab', sub: 'swarm' } })
    s.wait(999)
    expect(s.leads).toEqual(['sand'])
    expect(s.hook.result.current.step).toMatchObject({ do: 'wait', why: 'settling' })
    s.wait(10)
    expect(s.leads).toEqual(['sand', 'swarm'])
    expect(s.current).toBe('swarm')
    expect(s.hook.result.current.following).toBe('ann')
    expect(s.said.at(-1)).toMatch(/^Following Ann to Swarm\./)
  })

  it('a leader who hops through two toys inside the second moves you once, to the last', () => {
    const s = strip()
    s.follow('ann')
    s.set({ ann: { route: 'lab', sub: 'swarm' } })
    s.wait(600)
    s.set({ ann: { route: 'lab', sub: 'tides' } })
    s.wait(999)
    expect(s.leads).toEqual(['sand'])
    s.wait(10)
    expect(s.leads).toEqual(['sand', 'tides'])
  })

  it('in a game here, the leader’s move is offered and you stay, however long you wait', () => {
    const s = strip()
    s.follow('ann')
    act(() => heldSeat.set('sand'))
    s.set({ ann: { route: 'lab', sub: 'swarm' } })
    s.wait(30_000)
    expect(s.leads).toEqual(['sand'])
    expect(s.current).toBe('sand')
    expect(s.hook.result.current.step).toEqual({ do: 'offer', toy: 'swarm', why: 'seat' })
    expect(s.hook.result.current.following).toBe('ann')
    expect(s.said.at(-1)).toBe('Ann went to Swarm. You stayed.')
  })

  it('a press inside the toy, even one that stops its events, is playing: offered', () => {
    const { toy, knob } = toyOnPage()
    /* a toy that takes its own presses and stops them there (the listener is on the window,
       in the capture phase, so this still counts) */
    toy.addEventListener('pointerdown', (e) => e.stopPropagation())
    const s = strip()
    s.follow('ann')
    s.set({ ann: { route: 'lab', sub: 'swarm' } })
    s.wait(500)
    knob.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    s.wait(600)
    expect(s.leads).toEqual(['sand'])
    expect(s.hook.result.current.step).toEqual({ do: 'offer', toy: 'swarm', why: 'playing' })
  })

  it('stops when the leader leaves the call, and when your gate shuts', () => {
    const left = strip()
    left.follow('ann')
    left.set({ onRoster: false })
    expect(left.follows).toEqual(['ann', null])
    expect(left.hook.result.current.following).toBeNull()
    expect(left.said).toContain("Ann left the call. You've stopped following.")
    cleanup()
    const shut = strip()
    shut.follow('ann')
    shut.set({ gateOpen: false })
    expect(shut.follows).toEqual(['ann', null])
    expect(shut.said).toContain("Toys are private in this call now. You've stopped following.")
  })

  it('your own tab hidden: the follow waits, and moves you the moment you are back', () => {
    /* a move made while nobody is looking is a surprise waiting for you (tour.ts) */
    const s = strip()
    s.follow('ann')
    tab('hidden')
    s.set({ ann: { route: 'lab', sub: 'swarm' } })
    s.wait(5_000)
    expect(s.leads).toEqual(['sand'])
    expect(s.hook.result.current.step).toEqual({ do: 'wait', why: 'hidden' })
    expect(s.hook.result.current.following).toBe('ann')
    tab('visible')
    s.wait(0)
    expect(s.leads).toEqual(['sand', 'swarm'])
  })

  it('a crossing: the leader arrives on the toy you just left, and you wait twice the settle', () => {
    /* two people who pressed Follow on each other would otherwise swap toys for ever; Bo's id
       sorts after Ann's, so he is the one who waits */
    const s = strip()
    s.follow('ann')
    expect(s.leads).toEqual(['sand'])
    s.set({ ann: { route: 'lab', sub: 'paint' } })
    /* past the one-second settle that any other move would wait */
    s.wait(1_100)
    expect(s.leads).toEqual(['sand'])
    expect(s.hook.result.current.step).toMatchObject({ do: 'wait', why: 'crossed' })
    s.wait(1_000)
    expect(s.leads).toEqual(['sand', 'paint'])
  })

  it('a toy offered stays offered when the leader goes quiet and comes back on it', () => {
    /* ⚠️ A TOY DECLINED STAYS DECLINED UNTIL THE LEADER NAMES ANOTHER (useFollow): a hidden tab
       goes quiet and comes back on the same toy, which is not a move — and by then the play that
       made it an offer is long over, so only the offer remembered keeps Bo where he chose to be */
    const { knob } = toyOnPage()
    const s = strip()
    s.follow('ann')
    s.set({ ann: { route: 'lab', sub: 'swarm' } })
    s.wait(500)
    knob.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    s.wait(600)
    expect(s.hook.result.current.step).toEqual({ do: 'offer', toy: 'swarm', why: 'playing' })
    s.set({ ann: undefined })
    s.wait(PLAY_HOLD_MS + 1_000)
    expect(s.hook.result.current.step).toEqual({ do: 'wait', why: 'quiet' })
    s.set({ ann: { route: 'lab', sub: 'swarm' } })
    s.wait(5_000)
    expect(s.leads).toEqual(['sand'])
    /* and the offer keeps the reason it was first made for */
    expect(s.hook.result.current.step).toEqual({ do: 'offer', toy: 'swarm', why: 'playing' })
  })
})

describe('useFollow: the press itself (followStep’s `first`)', () => {
  it('Follow moves you at once, though the leader just arrived and you were playing', () => {
    const { knob } = toyOnPage()
    const s = strip({ ann: { route: 'lab', sub: 'swarm' } })
    knob.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    s.follow('ann')
    /* no clock moved: the press went at once */
    expect(s.leads).toEqual(['swarm'])
    expect(s.current).toBe('swarm')
  })

  it('but never out of a seat', () => {
    act(() => heldSeat.set('paint'))
    const s = strip({ ann: { route: 'lab', sub: 'swarm' } })
    s.follow('ann')
    s.wait(5_000)
    expect(s.leads).toEqual([])
    expect(s.hook.result.current.step).toEqual({ do: 'offer', toy: 'swarm', why: 'seat' })
  })

  it('is spent on its first ask: a leader away at the press is waited for, then settled', () => {
    const s = strip({ ann: { route: 'home' } })
    s.follow('ann')
    expect(s.hook.result.current.step).toMatchObject({ do: 'wait', why: 'away' })
    s.wait(60_000)
    /* a minute later Ann is back on a toy: that is a move like any other, a second to settle */
    s.set({ ann: { route: 'lab', sub: 'swarm' } })
    expect(s.leads).toEqual([])
    s.wait(999)
    expect(s.leads).toEqual([])
    s.wait(10)
    expect(s.leads).toEqual(['swarm'])
  })
})

describe('useFollow: unmounting leaves nothing behind', () => {
  it('no settle timer and no listener on the window or the document', () => {
    const live = new Map<string, number>()
    for (const [name, target] of [
      ['window', window],
      ['document', document],
    ] as const) {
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
    const s = strip()
    s.follow('ann')
    s.set({ ann: { route: 'lab', sub: 'swarm' } })
    /* mid-settle: a timer is waiting to ask again, and the play listeners are on */
    expect(vi.getTimerCount()).toBe(1)
    expect(live.get('window:pointerdown')).toBe(1)
    expect(live.get('window:keydown')).toBe(1)
    s.hook.unmount()
    expect(vi.getTimerCount()).toBe(0)
    expect(Object.fromEntries([...live].filter(([, n]) => n !== 0))).toEqual({})
  })
})
