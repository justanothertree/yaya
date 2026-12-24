// @vitest-environment happy-dom
/**
 * TourStrip, rendered: the wiring between its parts that neither hook test can reach. useFollow's
 * test asks the hook and useBus's asks the bus, and what the STRIP does with them — the follow
 * row's Go, the leader's hidden-toy sentence, the lapse the bus ends — was asserted by reading the
 * code (review of Bring friends, 1 Dec 2026: three mutations of this file stayed green on all 655
 * tests of the Lab's social code).
 *
 * Mounted the way GpuLab mounts it: `following` is state that onFollow sets, `current` is the toy a
 * move (onLead) or a pick (onGo, which ends the follow) put on screen. useFollow is the real one.
 * Faked: the call (voiceSession), the party's places (usePartyHere), the gate's verdict, and useBus,
 * which is a model this file sets — a stand-in for what useBus.hook.test.ts drives for real.
 * BusPanel, the token and the chat button are not drawn: nothing here is about how they look.
 */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { PartyHere } from '../../party/party'
import type { Bus } from './bus'
import { heldSeat } from './held'
import { inviteNow } from './inviteNow'
import { lapsedFrom } from './useFollow'

/* the call, the party's places, the bus: what the strip reads, and who listens */
const w = vi.hoisted(() => ({
  inCall: true,
  peers: [] as { id: string; name: string; speaking: boolean }[],
  here: [] as PartyHere[],
  fns: new Set<() => void>(),
  /** useBus's model: the riders on a tour, each on or hopped off, and whether Bo is riding */
  bus: null as null | {
    riding: boolean
    riders: [id: string, on: boolean][]
    phase?: Bus['phase']
  },
}))
vi.mock('../../voice/voiceSession', () => ({
  myPeerId: () => 'bo',
  voiceSession: {
    getState: () => ({
      inCall: w.inCall,
      roomId: w.inCall ? 'room-1' : null,
      peers: w.inCall ? w.peers : [],
    }),
    subscribe: (fn: () => void) => {
      w.fns.add(fn)
      return () => w.fns.delete(fn)
    },
  },
}))
vi.mock('../../party/whereEveryone', () => ({ usePartyHere: () => ({ lab: w.here }) }))
vi.mock('../../party/party', () => ({
  currentRoute: () => location.hash.replace('#', '').split('?')[0] || 'home',
  party: { subscribe: () => () => {} },
}))
vi.mock('./where', () => ({ sharingNow: () => true }))
vi.mock('./social', () => {
  const open = { allowed: true }
  return { labSocial: { get: () => open, subscribe: () => () => {} } }
})
vi.mock('../../ui/media', () => ({ useMediaQuery: () => true }))
vi.mock('../../gpu/focusRescue', () => ({ rescueFocus: () => () => {} }))
vi.mock('./CallChatButton', () => ({ CallChatButton: () => null }))
vi.mock('./Token', () => ({ Token: () => null }))
vi.mock('./BusPanel', () => ({ BusPanel: () => null, FOCUS_NEXT: '.lab-bus-say' }))
vi.mock('./useBus', () => ({
  useBus: () => ({
    model: w.bus && {
      riding: w.bus.riding,
      closed: false,
      view: {
        bus: {
          tour: 'abcd1234',
          phase: w.bus.phase ?? 'ready',
          riders: w.bus.riders.map(([id, on]) => ({ id, on, stars: null, played: null })),
        } as Partial<Bus>,
      },
    },
    canStart: false,
    act: () => {},
    hopOff: () => {},
    sayRef: { current: null },
    firstFaceRef: { current: null },
  }),
}))

const { TourStrip } = await import('./TourStrip')

const TOYS = new Map([
  ['hearts', 'Hearts'],
  ['yacht', 'Yacht'],
  ['spades', 'Spades'],
  ['gin', 'Gin'],
  ['lamps', 'Lamps'],
])
/** what every Lab lists: Lamps is hidden by its owner, so only an admin's Lab has it */
const ROLLABLE = ['hearts', 'yacht', 'spades', 'gin']

/** somebody on the call, where the party has them */
const at = (id: string, sub: string | undefined, fol?: string): PartyHere => ({
  id,
  name: id[0].toUpperCase() + id.slice(1),
  route: 'lab',
  at: 0,
  ...(sub ? { sub } : {}),
  ...(fol ? { fol } : {}),
})

/** Bo's Lab, on `first`, with the strip in it */
function lab(first: string) {
  const leads: string[] = []
  /* every sentence the status region was given, as a screen reader is: each a new node */
  const said: string[] = []
  const ctl: { poke: () => void; pick: (toy: string) => void } = { poke: () => {}, pick: () => {} }
  function Lab() {
    const [following, setFollowing] = useState<string | null>(null)
    const [current, setCurrent] = useState(first)
    const [, setN] = useState(0)
    ctl.poke = () => setN((n) => n + 1)
    /* GpuLab's pick: a toy chosen by hand, which ends a follow */
    ctl.pick = (t) => {
      setFollowing(null)
      setCurrent(t)
    }
    return (
      <TourStrip
        current={current}
        toys={TOYS}
        onGo={ctl.pick}
        following={following}
        onFollow={setFollowing}
        onLead={(t) => {
          leads.push(t)
          setCurrent(t)
        }}
        filter="all"
        kindOf={() => undefined}
        rollable={ROLLABLE}
        onShow={setCurrent}
      />
    )
  }
  /* watched from before the first render, so what the strip says as it mounts is heard too; read
     with takeRecords, so nothing waits on the observer's own delivery. Each sentence is a node of
     its own (TourStrip keys it by a count), so a node is counted once, however many of the records
     read late reach it through an ancestor inserted with it */
  const nodes = new Set<Element>()
  const heard = (ms: MutationRecord[]) => {
    for (const m of ms)
      for (const n of m.addedNodes) {
        if (!(n instanceof Element)) continue
        const spans = n.matches('p[role="status"] > span')
          ? [n]
          : [...n.querySelectorAll('p[role="status"] > span')]
        for (const x of spans) {
          if (nodes.has(x) || !x.textContent) continue
          nodes.add(x)
          said.push(x.textContent)
        }
      }
  }
  const watch = new MutationObserver(heard)
  watch.observe(document.body, { childList: true, subtree: true })
  render(<Lab />)
  return {
    leads,
    get said() {
      heard(watch.takeRecords())
      return said
    },
    /** the call or the party changed: the strip renders again */
    poke: () => act(() => ctl.poke()),
    pick: (t: string) => act(() => ctl.pick(t)),
    wait: (ms: number) => act(() => vi.advanceTimersByTime(ms)),
    /** a second at a time: act flushes effects only at the end of an advance */
    seconds(n: number) {
      for (let i = 0; i < n; i++) act(() => vi.advanceTimersByTime(1_000))
    },
  }
}

/** a press inside the toy, the way a pointer makes one: pointerId 1, as Chrome's mouse is */
function pressInToy() {
  const toy = document.createElement('div')
  toy.className = 'lab-toy'
  document.body.append(toy)
  toy.dispatchEvent(
    new PointerEvent('pointerdown', { bubbles: true, pointerId: 1, pointerType: 'mouse' }),
  )
}

/* React DOM's one `selectionchange` listener, paid before anything mounts (useFollow.hook.test) */
beforeAll(() => {
  render(<i />)
  cleanup()
})
beforeEach(() => {
  vi.useFakeTimers()
  history.replaceState(null, '', '#lab?demo=yacht')
  w.inCall = true
  w.peers = [{ id: 'ann', name: 'Ann', speaking: false }]
  w.here = [at('ann', 'hearts')]
  w.bus = null
})
afterEach(() => {
  cleanup()
  /* the lapse and the leader's memory are the call's (useFollow, TourStrip): the call ends */
  w.inCall = false
  w.fns.forEach((f) => f())
  for (const t of TOYS.keys()) heldSeat.clear(t)
  document.body.innerHTML = ''
  vi.useRealTimers()
})

describe('the follow row’s Go is the line’s Join', () => {
  it('it leaves only what its label said: sat down since it was drawn, it redraws and stays', () => {
    /* the row's Go used to be its own path to onLead; it goes through join, which reads the seat
       at the press — so the button under "Go" can never throw a game away */
    const s = lab('yacht')
    fireEvent.click(screen.getByRole('button', { name: 'Follow Ann' }))
    expect(s.leads).toEqual(['hearts'])
    w.here = [at('ann', 'spades')]
    s.poke()
    s.wait(500)
    pressInToy()
    s.wait(600)
    const go = screen.getByRole('button', { name: 'Go to Spades with Ann' })
    expect(go.textContent).toBe('Go')
    /* Bo sits down at Hearts' table and presses the Go he was looking at, before it redraws */
    act(() => {
      heldSeat.set('hearts')
      fireEvent.click(go)
    })
    expect(s.leads).toEqual(['hearts'])
    const leave = screen.getByRole('button', { name: 'Leave my game and join Ann' })
    fireEvent.click(leave)
    expect(s.leads).toEqual(['hearts', 'spades'])
    /* the press said where it took him, through the strip's one region */
    expect(s.said.at(-1)).toBe("Following Ann to Spades. Ann can see that you're following.")
    /* still following: the row's Stop and the chip's */
    expect(screen.getAllByRole('button', { name: 'Stop following Ann' })).toHaveLength(2)
  })
})

describe('on a toy the owner hid, the leader hears who cannot come', () => {
  const CANT = "Ann can't follow you here: this toy is hidden, so it isn't in your friends' Labs."

  it('once per arrival, however often the strip asks again — and once more for each new follower', () => {
    history.replaceState(null, '', '#lab?demo=lamps')
    w.peers = [
      { id: 'ann', name: 'Ann', speaking: false },
      { id: 'cy', name: 'Cy', speaking: false },
    ]
    w.here = [at('ann', 'hearts', 'bo'), at('cy', 'gin')]
    const s = lab('lamps')
    expect(s.said.filter((x) => x === CANT)).toHaveLength(1)
    expect(document.querySelector('.lab-tour-lead')?.textContent).toBe(
      "👣 Ann is following you, but can't come: this toy is hidden, so it isn't in your friends' Labs.",
    )
    /* Ann's tab hidden and shown, twice, and a speaking flip: none is an arrival */
    for (let i = 0; i < 2; i++) {
      w.here = [at('cy', 'gin')]
      s.poke()
      w.here = [at('ann', 'hearts', 'bo'), at('cy', 'gin')]
      s.poke()
    }
    w.peers = [
      { id: 'ann', name: 'Ann', speaking: true },
      { id: 'cy', name: 'Cy', speaking: false },
    ]
    s.poke()
    expect(s.said.filter((x) => x === CANT)).toHaveLength(1)
    /* Cy starts following here: said for him, and Ann is not said again */
    w.here = [at('ann', 'hearts', 'bo'), at('cy', 'gin', 'bo')]
    s.poke()
    expect(s.said.filter((x) => x === CANT)).toHaveLength(1)
    expect(s.said.at(-1)).toBe(
      "Cy can't follow you here: this toy is hidden, so it isn't in your friends' Labs.",
    )
  })
})

describe('a follow that lapsed is forgotten by the bus', () => {
  /** Bo following Ann, then picking Yacht himself: the follow lapses, for one invite */
  const lapsed = () => {
    const s = lab('yacht')
    fireEvent.click(screen.getByRole('button', { name: 'Follow Ann' }))
    s.pick('yacht')
    expect(lapsedFrom.get()).toBe('ann')
    return s
  }

  it('the one it lapsed from boarding the bus: the bus asks about its stops, never "opened"', () => {
    /* Cy let the bus go three times — Take me there, Come too, Catch up — and was then asked a
       fourth: "👣 Bo opened Hex", which Bo had not; the bus took him (review, 1 Dec 2026) */
    const s = lapsed()
    w.bus = { riding: false, riders: [['ann', true]] }
    s.poke()
    expect(lapsedFrom.get()).toBeNull()
    w.here = [at('ann', 'spades')]
    s.poke()
    s.seconds(3)
    expect(inviteNow.get().invite).toBeNull()
    expect(s.said.filter((x) => x.startsWith('Ann opened'))).toEqual([])
  })

  it('and you boarding it yourself: a choice of its own', () => {
    const s = lapsed()
    w.bus = { riding: true, riders: [['bo', true]] }
    s.poke()
    expect(lapsedFrom.get()).toBeNull()
    w.here = [at('ann', 'spades')]
    s.poke()
    s.seconds(3)
    expect(inviteNow.get().invite).toBeNull()
  })

  it('a tour somebody else rides leaves the lapse alone: its one invite still comes', () => {
    /* the control for both: the bus on the call is not by itself a reason, and nor is the one it
       lapsed from having ridden a tour that has ended, or hopped off — their toys are their own */
    const s = lapsed()
    w.bus = { riding: false, riders: [['ann', true]], phase: 'end' }
    s.poke()
    expect(lapsedFrom.get()).toBe('ann')
    w.peers = [
      { id: 'ann', name: 'Ann', speaking: false },
      { id: 'cy', name: 'Cy', speaking: false },
    ]
    w.here = [at('ann', 'hearts'), at('cy', 'gin')]
    w.bus = {
      riding: false,
      riders: [
        ['cy', true],
        ['ann', false],
      ],
    }
    s.poke()
    expect(lapsedFrom.get()).toBe('ann')
    w.here = [at('ann', 'spades'), at('cy', 'gin')]
    s.poke()
    s.seconds(3)
    expect(inviteNow.get().invite).toMatchObject({ toy: 'spades', lapsed: true })
    expect(s.said.at(-1)).toBe('Ann opened Spades. Join Ann in Spades is above the toy.')
  })
})
