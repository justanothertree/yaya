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
import { followAuto } from './following'
import { heldSeat } from './held'
import { inviteNow } from './inviteNow'
import { INVITE_PIN_MS, PLAY_HOLD_MS, leaderSees, settleMs, type Invite } from './tour'
import { rowGo, rowWords, useFollow } from './useFollow'

/* the call: one id, and whether Bo is in it — a call ending is told the way voiceSession tells it */
const call = vi.hoisted(() => ({ inCall: true, fns: new Set<() => void>() }))
vi.mock('../../voice/voiceSession', () => ({
  myPeerId: () => 'bo',
  voiceSession: {
    getState: () => ({ inCall: call.inCall, roomId: call.inCall ? 'room-1' : null }),
    subscribe: (fn: () => void) => {
      call.fns.add(fn)
      return () => call.fns.delete(fn)
    },
  },
}))

/* ⚠️ TOYS FRIENDS CAN PLAY TOGETHER, by turns, where a move costs one send and settles in a second
   for two (tour.ts's settleMs) — never toys nobody shares, where a follow only waits (followStep's
   `solo`): Swarm is here for that, and Four in a row for a table, which settles at four sends */
const TOYS = new Map([
  ['hearts', 'Hearts'],
  ['yacht', 'Yacht'],
  ['spades', 'Spades'],
  ['dominoes', 'Dominoes'],
  ['gin', 'Gin'],
  ['swarm', 'Swarm'],
  ['fourrow', 'Four in a row'],
])

type World = {
  /** where Ann is, as the party has her: undefined is quiet */
  ann: Pick<PartyHere, 'route' | 'sub'> | undefined
  onRoster: boolean
  gateOpen: boolean
  sharing: boolean
  /** Bo in the call: false is the strip rendering after the call ended */
  inCall: boolean
  /** what Bo's Lab lists: the catalog answering after mount can take a toy away */
  toys: ReadonlyMap<string, string>
}

/** Bo's strip, on Yacht, with Ann on the call on Hearts */
function strip(initial: Partial<World> = {}) {
  let world: World = {
    ann: { route: 'lab', sub: 'hearts' },
    onRoster: true,
    gateOpen: true,
    sharing: true,
    inCall: true,
    toys: TOYS,
    ...initial,
  }
  let current = 'yacht'
  const leads: string[] = []
  const follows: (string | null)[] = []
  const said: string[] = []
  const statusRef = { current: null }
  /* GpuLab's pick, which sets `follows` to null from outside the hook */
  const ctl: { setFollowing: (id: string | null) => void } = { setFollowing: () => {} }
  const annAt = (w: World) => (w.ann ? { id: 'ann', name: 'Ann', at: 0, ...w.ann } : undefined)
  const hook = renderHook(
    (w: World & { current: string }) => {
      const [following, setFollowing] = useState<string | null>(null)
      ctl.setFollowing = setFollowing
      const f = useFollow({
        inCall: w.inCall,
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
        toys: w.toys,
        people: 2,
        leaderName: 'Ann',
        statusRef,
        say: (text) => {
          said.push(text)
        },
        /* the one whose follow lapsed, as TourStrip reads them from the party and the roster */
        friend: (id) => ({
          leader: id === 'ann' ? annAt(w) : undefined,
          onRoster: id === 'ann' && w.onRoster,
          name: id === 'ann' ? 'Ann' : 'your friend',
        }),
      })
      return { ...f, following }
    },
    { initialProps: { ...world, current } },
  )
  /** GpuLab's show: the toy a move went to is on screen at the next render — a NEW move only.
      ⚠️ It used to put the last move back on screen at every render, so a toy Bo picked himself
      after a follow move was undone at the next one: Bo "on Yacht" was on Hearts again, and a
      lapsed invite over a seat at Yacht was asked as if he stood at Hearts (measured: it passed) */
  let shown = 0
  const settle = () => {
    if (leads.length === shown) return
    shown = leads.length
    const last = leads[leads.length - 1]
    if (last !== current) {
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
    /** a toy Bo picks himself: GpuLab's pick ends the follow, then shows the toy */
    pick(toy: string) {
      act(() => {
        follows.push(null)
        ctl.setFollowing(null)
      })
      current = toy
      hook.rerender({ ...world, current })
    },
    /** the invite above the toy now, as the hook publishes it */
    get invite(): Invite | null {
      return hook.result.current.invite
    },
    /** pressing it */
    join(inv: Invite | null) {
      act(() => hook.result.current.join(inv!))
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
  followAuto?.set(false)
  /* a lapse is kept for the call (useFollow's module): the call ends between cases */
  call.inCall = false
  call.fns.forEach((f) => f())
  call.inCall = true
  for (const t of TOYS.keys()) heldSeat.clear(t)
  /* a match opened by a case is closed again: the address is the page's, not the case's */
  history.replaceState(null, '', '#')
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
    expect(s.current).toBe('hearts')
    s.set({ ann: { route: 'lab', sub: 'spades' } })
    s.wait(999)
    expect(s.leads).toEqual(['hearts'])
    expect(s.hook.result.current.step).toMatchObject({ do: 'wait', why: 'settling' })
    s.wait(10)
    expect(s.leads).toEqual(['hearts', 'spades'])
    expect(s.current).toBe('spades')
    expect(s.hook.result.current.following).toBe('ann')
    expect(s.said.at(-1)).toMatch(/^Following Ann to Spades\./)
  })

  it('a leader who hops through two toys inside the second moves you once, to the last', () => {
    const s = strip()
    s.follow('ann')
    s.set({ ann: { route: 'lab', sub: 'spades' } })
    s.wait(600)
    s.set({ ann: { route: 'lab', sub: 'gin' } })
    s.wait(999)
    expect(s.leads).toEqual(['hearts'])
    s.wait(10)
    expect(s.leads).toEqual(['hearts', 'gin'])
  })

  it('in a game here, the leader’s move is offered and you stay, however long you wait', () => {
    const s = strip()
    s.follow('ann')
    act(() => heldSeat.set('hearts'))
    s.set({ ann: { route: 'lab', sub: 'spades' } })
    s.wait(30_000)
    expect(s.leads).toEqual(['hearts'])
    expect(s.current).toBe('hearts')
    expect(s.hook.result.current.step).toEqual({ do: 'offer', toy: 'spades', why: 'seat' })
    expect(s.hook.result.current.following).toBe('ann')
    expect(s.said.at(-1)).toBe(
      "Ann went to Spades. You're in a game here, so you stayed: Leave my game and join Ann is above the toy.",
    )
  })

  it('a press inside the toy, even one that stops its events, is playing: offered', () => {
    const { toy, knob } = toyOnPage()
    /* a toy that takes its own presses and stops them there (the listener is on the window,
       in the capture phase, so this still counts) */
    toy.addEventListener('pointerdown', (e) => e.stopPropagation())
    const s = strip()
    s.follow('ann')
    s.set({ ann: { route: 'lab', sub: 'spades' } })
    s.wait(500)
    knob.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    s.wait(600)
    expect(s.leads).toEqual(['hearts'])
    expect(s.hook.result.current.step).toEqual({ do: 'offer', toy: 'spades', why: 'playing' })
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
    s.set({ ann: { route: 'lab', sub: 'spades' } })
    s.wait(5_000)
    expect(s.leads).toEqual(['hearts'])
    expect(s.hook.result.current.step).toEqual({ do: 'wait', why: 'hidden' })
    expect(s.hook.result.current.following).toBe('ann')
    tab('visible')
    s.wait(0)
    expect(s.leads).toEqual(['hearts', 'spades'])
  })

  it('a crossing: the leader arrives on the toy you just left, and you wait twice the settle', () => {
    /* two people who pressed Follow on each other would otherwise swap toys for ever; Bo's id
       sorts after Ann's, so he is the one who waits */
    const s = strip()
    s.follow('ann')
    expect(s.leads).toEqual(['hearts'])
    s.set({ ann: { route: 'lab', sub: 'yacht' } })
    /* past the one-second settle that any other move would wait */
    s.wait(1_100)
    expect(s.leads).toEqual(['hearts'])
    expect(s.hook.result.current.step).toMatchObject({ do: 'wait', why: 'crossed' })
    s.wait(1_000)
    expect(s.leads).toEqual(['hearts', 'yacht'])
  })

  it('a toy offered stays offered when the leader goes quiet and comes back on it', () => {
    /* ⚠️ A TOY DECLINED STAYS DECLINED UNTIL THE LEADER NAMES ANOTHER (useFollow): a hidden tab
       goes quiet and comes back on the same toy, which is not a move — and by then the play that
       made it an offer is long over, so only the offer remembered keeps Bo where he chose to be */
    const { knob } = toyOnPage()
    const s = strip()
    s.follow('ann')
    s.set({ ann: { route: 'lab', sub: 'spades' } })
    s.wait(500)
    knob.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    s.wait(600)
    expect(s.hook.result.current.step).toEqual({ do: 'offer', toy: 'spades', why: 'playing' })
    s.set({ ann: undefined })
    s.wait(PLAY_HOLD_MS + 1_000)
    expect(s.hook.result.current.step).toEqual({ do: 'wait', why: 'quiet' })
    s.set({ ann: { route: 'lab', sub: 'spades' } })
    s.wait(5_000)
    expect(s.leads).toEqual(['hearts'])
    /* and the offer keeps the reason it was first made for */
    expect(s.hook.result.current.step).toEqual({ do: 'offer', toy: 'spades', why: 'playing' })
  })
})

describe('useFollow: the press itself (followStep’s `first`)', () => {
  it('Follow moves you at once, though the leader just arrived and you were playing', () => {
    const { knob } = toyOnPage()
    const s = strip({ ann: { route: 'lab', sub: 'spades' } })
    knob.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    s.follow('ann')
    /* no clock moved: the press went at once */
    expect(s.leads).toEqual(['spades'])
    expect(s.current).toBe('spades')
  })

  it('but never out of a seat', () => {
    act(() => heldSeat.set('yacht'))
    const s = strip({ ann: { route: 'lab', sub: 'spades' } })
    s.follow('ann')
    s.wait(5_000)
    expect(s.leads).toEqual([])
    /* `already`: Ann was on Spades when Bo pressed, so the offer is about where she is (bug d) */
    expect(s.hook.result.current.step).toEqual({
      do: 'offer',
      toy: 'spades',
      why: 'seat',
      already: true,
    })
  })

  it('is spent on its first ask: a leader away at the press is waited for, then settled', () => {
    const s = strip({ ann: { route: 'home' } })
    s.follow('ann')
    expect(s.hook.result.current.step).toMatchObject({ do: 'wait', why: 'away' })
    s.wait(60_000)
    /* a minute later Ann is back on a toy: that is a move like any other, a second to settle */
    s.set({ ann: { route: 'lab', sub: 'spades' } })
    expect(s.leads).toEqual([])
    s.wait(999)
    expect(s.leads).toEqual([])
    s.wait(10)
    expect(s.leads).toEqual(['spades'])
  })
})

describe('useFollow: a leader on a toy you would each play alone (followStep’s `solo`)', () => {
  /* Evan, 29 Nov 2026: "Tours and following on a call skip toys with nothing shared." Swarm is
     one nobody shares; Hearts and Four in a row are played together, by turns and at a table */
  const name = (t: string) => TOYS.get(t) ?? t
  const SOLO_WORDS =
    "Ann is on Swarm, a toy you'd each play alone, so you stayed. You'll go when they open one you can play together."

  it('you stay where you are, however long, and go after the settle once they open a shared toy', () => {
    const s = strip()
    s.follow('ann')
    expect(s.leads).toEqual(['hearts'])
    const saidBefore = s.said.length
    s.set({ ann: { route: 'lab', sub: 'swarm' } })
    /* twenty seconds, a second at a time: act flushes effects only at the end of an advance */
    for (let i = 0; i < 20; i++) s.wait(1_000)
    expect(s.leads).toEqual(['hearts'])
    expect(s.current).toBe('hearts')
    const step = s.hook.result.current.step!
    expect(step).toEqual({ do: 'wait', why: 'solo', toy: 'swarm' })
    expect(s.hook.result.current.following).toBe('ann')
    /* the row says why, and the leader still sees the follow (gate.ts's labWhere says `fol`) */
    expect(rowWords(step, leaderSees(step), 'Ann', name)).toBe(SOLO_WORDS)
    /* with Stop and no Go: there is nothing to play together on Swarm for a press to take Bo to,
       and Ann's chip in the list keeps its own Go, which is his own pick and ends the follow */
    expect(rowGo(step)).toBeNull()
    /* and a wait is drawn, never announced: nothing reached the screen reader */
    expect(s.said.slice(saidBefore)).toEqual([])
    /* a table settles at four sends: 3.2 s for two people (tour.ts's settleMs) */
    s.set({ ann: { route: 'lab', sub: 'fourrow' } })
    expect(settleMs(2, 4)).toBe(3_200)
    for (let i = 0; i < 3; i++) s.wait(1_000)
    s.wait(199)
    expect(s.leads).toEqual(['hearts'])
    expect(s.hook.result.current.step).toMatchObject({ do: 'wait', why: 'settling' })
    s.wait(10)
    expect(s.leads).toEqual(['hearts', 'fourrow'])
    expect(s.current).toBe('fourrow')
    expect(s.said.at(-1)).toBe("Following Ann to Four in a row. Ann can see that you're following.")
    const settled = s.hook.result.current.step!
    expect(rowWords(settled, leaderSees(settled), 'Ann', name)).toBe(
      "You'll go with Ann to any toy you can play together, and Ann can see that you're following. Pick a toy yourself to stop.",
    )
  })

  it('the press, on a leader on Swarm, is spent there: their next shared toy settles like any move', () => {
    const s = strip({ ann: { route: 'lab', sub: 'swarm' } })
    s.follow('ann')
    expect(s.leads).toEqual([])
    expect(s.hook.result.current.step).toEqual({ do: 'wait', why: 'solo', toy: 'swarm' })
    /* the press is told, as every press is — and Ann can see it, though Bo stayed */
    expect(s.said.at(-1)).toBe("Following Ann. Ann can see that you're following.")
    for (let i = 0; i < 5; i++) s.wait(1_000)
    s.set({ ann: { route: 'lab', sub: 'hearts' } })
    s.wait(999)
    expect(s.leads).toEqual([])
    s.wait(10)
    expect(s.leads).toEqual(['hearts'])
  })

  it('in a seat, or playing, a leader on Swarm is still a wait — never an offer with a Go', () => {
    /* FollowRow draws the Go rowGo names, an offer's toy alone, so none for a toy nobody shares */
    const { knob } = toyOnPage()
    act(() => heldSeat.set('yacht'))
    const s = strip({ ann: { route: 'lab', sub: 'swarm' } })
    knob.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    s.follow('ann')
    for (let i = 0; i < 3; i++) s.wait(1_000)
    expect(s.leads).toEqual([])
    expect(s.hook.result.current.step).toEqual({ do: 'wait', why: 'solo', toy: 'swarm' })
    expect(rowGo(s.hook.result.current.step!)).toBeNull()
    /* and the seat is the reason once the leader opens a toy you could play together — where the
       row does draw a Go, to Spades, the one toy here Bo could go and play with Ann */
    s.set({ ann: { route: 'lab', sub: 'spades' } })
    for (let i = 0; i < 3; i++) s.wait(1_000)
    expect(s.leads).toEqual([])
    expect(s.hook.result.current.step).toEqual({ do: 'offer', toy: 'spades', why: 'seat' })
    expect(rowGo(s.hook.result.current.step!)).toBe('spades')
  })
})

/** a press inside the toy, the way a pointer makes one: pointerId 1, as Chrome's mouse is */
const press = (el: Element, type: string, pointerType = 'mouse') =>
  el.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 1, pointerType }))
/** a second at a time: act flushes effects only at the end of an advance (H1 in the design) */
const seconds = (s: { wait: (ms: number) => void }, n: number) => {
  for (let i = 0; i < n; i++) s.wait(1_000)
}
const JOIN_SAID = 'Ann went to Spades. You stayed: Join Ann in Spades is above the toy.'

describe('Bring friends: the invite above the toy (Evan, 29 Nov 2026)', () => {
  /** Bo following Ann onto Hearts, then playing it when she opens Spades: offered */
  const playingWhenAnnMoves = () => {
    const { toy, knob } = toyOnPage()
    const s = strip()
    s.follow('ann')
    s.set({ ann: { route: 'lab', sub: 'spades' } })
    s.wait(500)
    press(knob, 'pointerdown')
    s.wait(600)
    return { s, toy, knob }
  }

  it('T4 a playing follower is invited once, and Join takes him there still following', () => {
    const { s } = playingWhenAnnMoves()
    expect(s.hook.result.current.step).toEqual({ do: 'offer', toy: 'spades', why: 'playing' })
    expect(s.invite).toEqual({
      toy: 'spades',
      text: '👣 Ann went to Spades',
      label: 'Join Ann in Spades',
      pin: true,
      said: JOIN_SAID,
    })
    seconds(s, 30)
    /* said once, however long the invite stands, and never moved meanwhile */
    expect(s.said.filter((x) => x === JOIN_SAID)).toHaveLength(1)
    expect(s.leads).toEqual(['hearts'])
    s.join(s.invite)
    expect(s.leads).toEqual(['hearts', 'spades'])
    expect(s.current).toBe('spades')
    /* the press keeps the follow: nothing ended it, and nothing started it again */
    expect(s.follows).toEqual(['ann'])
    expect(s.hook.result.current.following).toBe('ann')
    expect(s.invite).toBeNull()
    expect(s.said.at(-1)).toMatch(/^Following Ann to Spades\./)
  })

  it('T5 it floats for INVITE_PIN_MS from the offer, then sits in its own place', () => {
    const { knob } = toyOnPage()
    const s = strip()
    s.follow('ann')
    s.set({ ann: { route: 'lab', sub: 'spades' } })
    s.wait(500)
    press(knob, 'pointerdown')
    /* to the millisecond the settle's ask is made: the offer, and the invite, are made now */
    s.wait(505)
    expect(s.invite?.pin).toBe(true)
    seconds(s, 19)
    s.wait(999)
    expect(s.invite?.pin).toBe(true)
    s.wait(INVITE_PIN_MS - 19_999 + 9)
    expect(s.invite).toMatchObject({ pin: false, label: 'Join Ann in Spades' })
  })

  it('T6 seated while the leader hops through four toys: one invite and one sentence, after the settle', () => {
    const s = strip()
    s.follow('ann')
    act(() => heldSeat.set('hearts'))
    const before = s.said.length
    for (const t of ['spades', 'gin', 'dominoes', 'spades']) {
      s.set({ ann: { route: 'lab', sub: t } })
      s.wait(200)
    }
    seconds(s, 3)
    expect(s.said.slice(before)).toEqual([
      "Ann went to Spades. You're in a game here, so you stayed: Leave my game and join Ann is above the toy.",
    ])
    expect(s.invite).toMatchObject({
      label: 'Leave my game and join Ann',
      leaves: 'seat',
      pin: false,
    })
    expect(s.leads).toEqual(['hearts'])
  })

  it('T7 the press leaves only what its label said: sat down since it was drawn, it does not move', () => {
    const { s } = playingWhenAnnMoves()
    const drawn = s.invite
    expect(drawn?.label).toBe('Join Ann in Spades')
    /* Bo sits down at Hearts' table, and presses the Join he was looking at before it redrew */
    act(() => {
      heldSeat.set('hearts')
      s.hook.result.current.join(drawn!)
    })
    expect(s.leads).toEqual(['hearts'])
    expect(s.hook.result.current.following).toBe('ann')
    /* the line redraws with what pressing it now would leave */
    expect(s.invite).toMatchObject({ label: 'Leave my game and join Ann', leaves: 'seat' })
    /* and that press leaves the seat and goes */
    s.join(s.invite)
    expect(s.leads).toEqual(['hearts', 'spades'])
    expect(s.hook.result.current.following).toBe('ann')
  })

  it('the game ends under a standing invite: it floats again for 20 s, and says so once', () => {
    const s = strip()
    s.follow('ann')
    act(() => heldSeat.set('hearts'))
    s.set({ ann: { route: 'lab', sub: 'spades' } })
    seconds(s, 2)
    expect(s.invite).toMatchObject({ leaves: 'seat', pin: false })
    /* ⚠️ THE GAME GOES ON PAST THE FLOAT'S OWN 20 s, so the float after it can only be a new one:
       ended 2 s after the offer, the first 20 s were still running and a hook that never floated
       again passed this case (measured: it stayed green) */
    seconds(s, 40)
    expect(s.invite).toMatchObject({ leaves: 'seat', pin: false })
    const before = s.said.length
    act(() => heldSeat.clear('hearts'))
    /* the offer stands (it was made once for Spades), and only the line changes */
    expect(s.leads).toEqual(['hearts'])
    expect(s.invite).toMatchObject({ label: 'Join Ann in Spades', pin: true })
    expect(s.invite?.leaves).toBeUndefined()
    expect(s.said.slice(before)).toEqual([
      'Your game is over. Join Ann in Spades is above the toy.',
    ])
    /* for 20 s from the game's end, not from the offer */
    seconds(s, 19)
    expect(s.invite?.pin).toBe(true)
    seconds(s, 2)
    expect(s.invite).toMatchObject({ label: 'Join Ann in Spades', pin: false })
    expect(s.said.slice(before)).toHaveLength(1)
  })

  it('no invite on a hidden tab, and the one standing comes back with the tab', () => {
    const { s } = playingWhenAnnMoves()
    expect(s.invite).not.toBeNull()
    tab('hidden')
    expect(s.invite).toBeNull()
    tab('visible')
    s.wait(0)
    expect(s.invite?.label).toBe('Join Ann in Spades')
    expect(s.said.filter((x) => x === JOIN_SAID)).toHaveLength(1)
  })

  it('a touch that becomes a scroll is not playing; a touch that lifts is', () => {
    /* on a phone the stage is scrolled by dragging on it: Chrome cancels the pointer when it takes
       the gesture for a scroll (pointercancel), and that drag held a follower for 15 s */
    const { toy } = toyOnPage()
    const s = strip()
    s.follow('ann')
    s.set({ ann: { route: 'lab', sub: 'spades' } })
    s.wait(300)
    press(toy, 'pointerdown', 'touch')
    press(toy, 'pointercancel', 'touch')
    s.wait(800)
    expect(s.leads).toEqual(['hearts', 'spades'])
    /* a tap on the stage, lifted where it went down, is a press in the toy */
    s.set({ ann: { route: 'lab', sub: 'gin' } })
    s.wait(300)
    press(toy, 'pointerdown', 'touch')
    press(toy, 'pointerup', 'touch')
    s.wait(800)
    expect(s.hook.result.current.step).toEqual({ do: 'offer', toy: 'gin', why: 'playing' })
    /* and a finger that has just landed on the toy is playing, before it lifts or is cancelled */
    s.join(s.invite)
    seconds(s, 16)
    s.set({ ann: { route: 'lab', sub: 'dominoes' } })
    s.wait(300)
    press(toy, 'pointerdown', 'touch')
    s.wait(800)
    expect(s.hook.result.current.step).toEqual({ do: 'offer', toy: 'dominoes', why: 'playing' })
  })

  it('a long touch counts from its lift: held 14 s on a piece, it holds 15 s more', () => {
    /* a finger resting on a piece, then lifted, has just played: measured from its landing alone,
       a 14 s hold left one second of the 15, and the leader's next toy took the follower away a
       second after the lift (a touch counted only at pointerdown stayed green on the case above) */
    const { toy } = toyOnPage()
    const s = strip()
    s.follow('ann')
    seconds(s, 16)
    press(toy, 'pointerdown', 'touch')
    seconds(s, 14)
    press(toy, 'pointerup', 'touch')
    s.set({ ann: { route: 'lab', sub: 'spades' } })
    seconds(s, 2)
    expect(s.leads).toEqual(['hearts'])
    expect(s.hook.result.current.step).toEqual({ do: 'offer', toy: 'spades', why: 'playing' })
  })
})

describe('Bring friends: Go without asking (followAuto)', () => {
  it('T8 ticked: playing goes, a seat still invites; ticking it on under an offer goes now', () => {
    followAuto.set(true)
    const { knob } = toyOnPage()
    const s = strip()
    s.follow('ann')
    s.set({ ann: { route: 'lab', sub: 'spades' } })
    s.wait(500)
    press(knob, 'pointerdown')
    s.wait(600)
    expect(s.leads).toEqual(['hearts', 'spades'])
    expect(s.invite).toBeNull()
    /* a seat is one tap still */
    act(() => heldSeat.set('spades'))
    s.set({ ann: { route: 'lab', sub: 'gin' } })
    seconds(s, 2)
    expect(s.leads).toEqual(['hearts', 'spades'])
    expect(s.invite).toMatchObject({ label: 'Leave my game and join Ann', leaves: 'seat' })
    /* and once that game is over, auto has no latch to keep you: you go */
    act(() => heldSeat.clear('spades'))
    s.wait(0)
    expect(s.leads).toEqual(['hearts', 'spades', 'gin'])
    act(() => followAuto.set(false))
    /* off again: playing offers, and ticking it under the standing offer goes at once */
    s.set({ ann: { route: 'lab', sub: 'dominoes' } })
    s.wait(500)
    press(knob, 'pointerdown')
    s.wait(600)
    expect(s.invite?.label).toBe('Join Ann in Dominoes')
    act(() => followAuto.set(true))
    s.wait(0)
    expect(s.leads).toEqual(['hearts', 'spades', 'gin', 'dominoes'])
    /* it sent nothing of its own: whom Bo follows never changed */
    expect(s.follows).toEqual(['ann'])
  })
})

describe('Bring friends: one invite after a follow you ended yourself', () => {
  const OPENED = 'Ann opened Spades. Join Ann in Spades is above the toy.'

  it('T9 a pick lapses the follow; the leader’s next shared toy invites once, and Join follows again', () => {
    const s = strip()
    s.follow('ann')
    s.pick('yacht')
    expect(s.said.at(-1)).toBe("You picked a toy yourself, so you've stopped following.")
    /* Ann staying where Bo left her is not an invite: he chose not to be there */
    seconds(s, 5)
    expect(s.invite).toBeNull()
    s.set({ ann: { route: 'lab', sub: 'spades' } })
    s.wait(999)
    expect(s.invite).toBeNull()
    s.wait(10)
    expect(s.invite).toEqual({
      toy: 'spades',
      text: '👣 Ann opened Spades',
      label: 'Join Ann in Spades',
      pin: true,
      said: OPENED,
      lapsed: true,
    })
    /* said once however often it is asked again: past the float's end, which asks again, and a
       tab hidden and shown (5 s stood with nothing to ask again, and a hook saying it on every ask
       passed: measured) */
    seconds(s, 25)
    expect(s.invite).toMatchObject({ toy: 'spades', pin: false })
    tab('hidden')
    tab('visible')
    s.wait(0)
    expect(s.invite?.toy).toBe('spades')
    expect(s.said.filter((x) => x === OPENED)).toHaveLength(1)
    s.join(s.invite)
    /* followed again (one `where` for that) and moved (one for the toy) */
    expect(s.follows).toEqual(['ann', null, 'ann'])
    expect(s.hook.result.current.following).toBe('ann')
    expect(s.current).toBe('spades')
    expect(s.invite).toBeNull()
  })

  it('seated after a lapse, the invite says it leaves the game and never floats', () => {
    /* the same seat rule as a follow's invite: Bo picked Yacht himself and sat down there */
    const s = strip()
    s.follow('ann')
    s.pick('yacht')
    act(() => heldSeat.set('yacht'))
    s.set({ ann: { route: 'lab', sub: 'spades' } })
    seconds(s, 2)
    expect(s.invite).toEqual({
      toy: 'spades',
      text: '👣 Ann opened Spades',
      label: 'Leave my game and join Ann',
      leaves: 'seat',
      pin: false,
      said: 'Ann opened Spades. Leave my game and join Ann is above the toy.',
      lapsed: true,
    })
    s.join(s.invite)
    expect(s.follows).toEqual(['ann', null, 'ann'])
    expect(s.current).toBe('spades')
  })

  it('an invite not taken is forgotten when the leader moves on', () => {
    const s = strip()
    s.follow('ann')
    s.pick('yacht')
    s.set({ ann: { route: 'lab', sub: 'spades' } })
    seconds(s, 2)
    expect(s.invite?.toy).toBe('spades')
    s.set({ ann: { route: 'lab', sub: 'gin' } })
    seconds(s, 3)
    expect(s.invite).toBeNull()
    s.set({ ann: { route: 'lab', sub: 'dominoes' } })
    seconds(s, 3)
    expect(s.invite).toBeNull()
    expect(s.follows).toEqual(['ann', null])
  })

  it('Stop, the bus, the gate and the leader leaving never lapse', () => {
    for (const end of ['stop', 'bus', 'gate', 'left'] as const) {
      const s = strip()
      s.follow('ann')
      if (end === 'stop') s.follow(null)
      if (end === 'bus') act(() => s.hook.result.current.follow(null, 'You got on the bus.'))
      if (end === 'gate') s.set({ gateOpen: false })
      if (end === 'left') s.set({ onRoster: false })
      expect([end, s.hook.result.current.following]).toEqual([end, null])
      s.set({ gateOpen: true, onRoster: true, ann: { route: 'lab', sub: 'spades' } })
      seconds(s, 3)
      expect([end, s.invite]).toEqual([end, null])
      cleanup()
    }
  })

  it('leaving the Lab lapses the follow too; the call ending forgets it', () => {
    const s = strip()
    s.follow('ann')
    act(() => s.hook.unmount())
    /* back on the Lab, in the same call */
    const back = strip()
    back.set({ ann: { route: 'lab', sub: 'spades' } })
    seconds(back, 2)
    expect(back.invite).toMatchObject({ toy: 'spades', lapsed: true })
    cleanup()
    /* the same again, but the call ends between: nothing is kept for the next one */
    const again = strip()
    again.follow('ann')
    act(() => again.hook.unmount())
    call.inCall = false
    call.fns.forEach((f) => f())
    call.inCall = true
    call.fns.forEach((f) => f())
    const next = strip()
    next.set({ ann: { route: 'lab', sub: 'spades' } })
    seconds(next, 3)
    expect(next.invite).toBeNull()
  })

  it('T10 never to a toy you would each play alone, on either path', () => {
    const { knob } = toyOnPage()
    const s = strip()
    s.follow('ann')
    s.set({ ann: { route: 'lab', sub: 'swarm' } })
    press(knob, 'pointerdown')
    seconds(s, 3)
    expect(s.hook.result.current.step).toEqual({ do: 'wait', why: 'solo', toy: 'swarm' })
    expect(s.invite).toBeNull()
    cleanup()
    const p = strip()
    p.follow('ann')
    p.pick('yacht')
    p.set({ ann: { route: 'lab', sub: 'swarm' } })
    seconds(p, 3)
    expect(p.invite).toBeNull()
    /* the lapse was not spent on Swarm: the next shared toy still invites */
    p.set({ ann: { route: 'lab', sub: 'spades' } })
    seconds(p, 2)
    expect(p.invite?.toy).toBe('spades')
  })
})

/** a match opened in the address, the way a match link opens one: `&match=`, then the event */
const openMatch = (toy: string) =>
  act(() => {
    history.replaceState(null, '', `#lab?demo=${toy}&match=m1`)
    window.dispatchEvent(new Event('hashchange'))
  })

describe('Bring friends, from its review (1 Dec 2026)', () => {
  const name = (t: string) => TOYS.get(t) ?? t
  const OPENED = 'Ann opened Spades. Join Ann in Spades is above the toy.'

  /** Bo following Ann onto Hearts, and playing it when she opens Spades: an invite stands */
  const invited = () => {
    const { knob } = toyOnPage()
    const s = strip()
    s.follow('ann')
    s.set({ ann: { route: 'lab', sub: 'spades' } })
    s.wait(500)
    press(knob, 'pointerdown')
    s.wait(600)
    expect(s.invite?.label).toBe('Join Ann in Spades')
    return s
  }
  /** Bo following Ann, then picking Yacht himself, then Ann opening Spades: the lapsed invite */
  const lapsedInvite = () => {
    const s = strip()
    s.follow('ann')
    s.pick('yacht')
    s.set({ ann: { route: 'lab', sub: 'spades' } })
    seconds(s, 2)
    expect(s.invite).toMatchObject({ toy: 'spades', lapsed: true })
    return s
  }

  it('seated at a table AND viewing a match, "Leave my game and join Ann" leaves and goes', () => {
    /* the label names the seat when there are both (tour.ts's leavesNow), and the press refused
       anything but "match" in a match — so the one button drawn could never be pressed: three
       presses 2.5 s apart in a browser, nothing moved and nothing was said (1 Dec 2026) */
    const s = strip()
    s.follow('ann')
    act(() => heldSeat.set('hearts'))
    openMatch('hearts')
    s.set({ ann: { route: 'lab', sub: 'spades' } })
    seconds(s, 2)
    expect(s.hook.result.current.step).toEqual({ do: 'offer', toy: 'spades', why: 'seat' })
    expect(s.invite).toMatchObject({
      label: 'Leave my game and join Ann',
      leaves: 'seat',
      pin: false,
    })
    s.join(s.invite)
    expect(s.leads).toEqual(['hearts', 'spades'])
    expect(s.hook.result.current.following).toBe('ann')
  })

  it('and after a lapse, seated in a match: the press follows again and goes', () => {
    /* the browser's case: a match link opened at a held seat is a pick of your own, so the follow
       lapsed, and the lapsed invite drew the same dead button */
    const s = strip()
    s.follow('ann')
    s.pick('yacht')
    act(() => heldSeat.set('yacht'))
    openMatch('yacht')
    s.set({ ann: { route: 'lab', sub: 'spades' } })
    seconds(s, 2)
    expect(s.invite).toMatchObject({
      label: 'Leave my game and join Ann',
      leaves: 'seat',
      lapsed: true,
    })
    s.join(s.invite)
    expect(s.follows).toEqual(['ann', null, 'ann'])
    expect(s.current).toBe('spades')
  })

  it('a Join pressed after a match opened, before the line redrew, stays — and redraws', () => {
    /* the match half of "it leaves only what its label said" (T7 is the seat half): the address
       changes and the press lands before anything has told the strip */
    const s = invited()
    const drawn = s.invite!
    act(() => {
      history.replaceState(null, '', '#lab?demo=hearts&match=m1')
      s.hook.result.current.join(drawn)
    })
    expect(s.leads).toEqual(['hearts'])
    expect(s.invite).toMatchObject({ label: 'Leave this match and join Ann', leaves: 'match' })
    s.join(s.invite)
    expect(s.leads).toEqual(['hearts', 'spades'])
    expect(s.hook.result.current.following).toBe('ann')
  })

  it('a label promising more than the press would now leave is redrawn too, never pressed', () => {
    /* the other half of "exactly the label that would be drawn now": the game ends between the
       draw and the press, so "Leave my game and join Ann" no longer says what pressing does */
    const s = strip()
    s.follow('ann')
    act(() => heldSeat.set('hearts'))
    s.set({ ann: { route: 'lab', sub: 'spades' } })
    seconds(s, 2)
    const drawn = s.invite!
    expect(drawn).toMatchObject({ label: 'Leave my game and join Ann', leaves: 'seat' })
    act(() => {
      heldSeat.clear('hearts')
      s.hook.result.current.join(drawn)
    })
    expect(s.leads).toEqual(['hearts'])
    expect(s.invite).toMatchObject({ label: 'Join Ann in Spades', pin: true })
    s.join(s.invite)
    expect(s.leads).toEqual(['hearts', 'spades'])
    expect(s.hook.result.current.following).toBe('ann')
  })

  it('a lapsed invite goes when your Lab stops listing its toy, and comes back with it', () => {
    /* the catalog answering after mount takes a toy away: the invite was asked once and never
       again, so it stood on Spades and Join opened a toy the Lab does not list (GpuLab's show
       then draws its first toy under an address naming Spades) */
    const s = lapsedInvite()
    const fewer = new Map(TOYS)
    fewer.delete('spades')
    s.set({ toys: fewer })
    expect(s.invite).toBeNull()
    seconds(s, 5)
    expect(s.invite).toBeNull()
    expect(s.leads).toEqual(['hearts'])
    s.set({ toys: TOYS })
    expect(s.invite).toMatchObject({ toy: 'spades', lapsed: true })
    /* it was said once, when it was made; coming back is not a new invite */
    expect(s.said.filter((x) => x === OPENED)).toHaveLength(1)
  })

  it('seated while the leader settles, the row says you will stay, never that you will follow', () => {
    /* the seat and the match are asked after the settle now, so the settle is what a seated
       follower sees first — and it said "You'll follow when they settle." to somebody who never
       would: the offer after it says "You're in a game here, so you stayed." */
    const s = strip()
    s.follow('ann')
    act(() => heldSeat.set('hearts'))
    s.set({ ann: { route: 'lab', sub: 'fourrow' } })
    s.wait(1_000)
    const seat = s.hook.result.current.step!
    expect(seat).toMatchObject({ do: 'wait', why: 'settling', stays: 'seat' })
    expect(rowWords(seat, leaderSees(seat), 'Ann', name)).toBe(
      "Ann is moving. You're in a game here, so you'll stay.",
    )
    /* in a match, the same with its own reason */
    openMatch('hearts')
    const match = s.hook.result.current.step!
    expect(match).toMatchObject({ do: 'wait', why: 'settling', stays: 'seat' })
    act(() => heldSeat.clear('hearts'))
    const watching = s.hook.result.current.step!
    expect(watching).toMatchObject({ do: 'wait', why: 'settling', stays: 'match' })
    expect(rowWords(watching, leaderSees(watching), 'Ann', name)).toBe(
      "Ann is moving. You're watching a match here, so you'll stay.",
    )
    /* and nothing holding you, the settle says you will follow, and you do */
    act(() => {
      history.replaceState(null, '', '#lab?demo=hearts')
      window.dispatchEvent(new Event('hashchange'))
    })
    const free = s.hook.result.current.step!
    expect(free).toEqual({ do: 'wait', why: 'settling', at: expect.any(Number) })
    expect(rowWords(free, leaderSees(free), 'Ann', name)).toBe(
      "Ann is moving. You'll follow when they settle.",
    )
    seconds(s, 3)
    expect(s.leads).toEqual(['hearts', 'fourrow'])
  })

  it('the invite reaches the line above the toy, and the line presses this strip’s Join', () => {
    /* useAboveLine reads inviteNow and nothing else: an invite the hook drew and never published
       is a line nobody sees, and the press there is the only Join a phone player can reach */
    const s = strip()
    s.follow('ann')
    act(() => heldSeat.set('hearts'))
    s.set({ ann: { route: 'lab', sub: 'spades' } })
    seconds(s, 2)
    expect(s.invite).not.toBeNull()
    expect(inviteNow.get()).toMatchObject({ invite: s.invite, following: true })
    act(() => inviteNow.join(inviteNow.get().invite!))
    s.wait(0)
    expect(s.leads).toEqual(['hearts', 'spades'])
    expect(s.hook.result.current.following).toBe('ann')
    expect(inviteNow.get().invite).toBeNull()
  })

  it('a Lab unmounting lets go of the line, and the next Lab draws on it', () => {
    /* a Lab that never let go kept the line for good: the next one's invites waited behind it */
    const s = lapsedInvite()
    expect(inviteNow.get()).toMatchObject({ invite: s.invite, following: false })
    act(() => s.hook.unmount())
    expect(inviteNow.get()).toMatchObject({ invite: null, following: false })
    const back = strip({ ann: { route: 'lab', sub: 'hearts' } })
    back.follow('ann')
    act(() => heldSeat.set('hearts'))
    back.set({ ann: { route: 'lab', sub: 'gin' } })
    seconds(back, 2)
    expect(back.invite).toMatchObject({ toy: 'gin', leaves: 'seat' })
    expect(inviteNow.get()).toMatchObject({ invite: back.invite, following: true })
  })

  it('a follow running when the call ends leaves no lapse for the next call', () => {
    /* voiceSession tells the call is over first (the module forgets any lapse), and the strip
       renders out of the call after it: a lapse made there outlives the call it was about */
    const s = strip()
    s.follow('ann')
    call.inCall = false
    act(() => call.fns.forEach((f) => f()))
    s.set({ inCall: false })
    expect(s.hook.result.current.following).toBeNull()
    call.inCall = true
    act(() => call.fns.forEach((f) => f()))
    s.set({ inCall: true, ann: { route: 'lab', sub: 'spades' } })
    seconds(s, 3)
    expect(s.invite).toBeNull()
    expect(s.leads).toEqual(['hearts'])
  })

  it('a standing invite goes with every wait: quiet, away, unsaid, unopenable, solo, settling', () => {
    /* an invite left through a settle kept "Join Ann in Spades" for up to 19 s after she moved on,
       and the press took Bo to a toy she had left */
    const waits: [string, World['ann']][] = [
      ['quiet', undefined],
      ['away', { route: 'paint' }],
      ['unsaid', { route: 'lab' }],
      ['unopenable', { route: 'lab', sub: 'chess' }],
      ['solo', { route: 'lab', sub: 'swarm' }],
      ['settling', { route: 'lab', sub: 'gin' }],
    ]
    for (const [why, ann] of waits) {
      const s = invited()
      s.set({ ann })
      const st = s.hook.result.current.step
      expect([why, st?.do, st && 'why' in st ? st.why : null, s.invite]).toEqual([
        why,
        'wait',
        why,
        null,
      ])
      cleanup()
      document.body.innerHTML = ''
    }
  })

  it('a standing invite goes when the follow switches to a friend behind you: the press moves you', () => {
    /* Bo follows Ann off Yacht, an invite to Spades stands, and he switches his follow to Amy, who
       is on the Yacht his follow move just left. Kept through the switch, the Join would take Bo to
       Ann, whom he has stopped following (the step 2 recheck, 2 Dec 2026, reached in the browser at
       1440). ⚠️ That recheck called the switch a crossing, and this case asserted one, until bug d
       (Evan, 10 Dec 2026): the crossing was judged by the LAST follow's move, and Amy had never
       moved. The press drops that move now, so the switch is a press like any other — it goes at
       once, and the invite goes with it */
    const { knob } = toyOnPage()
    const s = friends({ ann: 'hearts', amy: 'yacht' })
    s.follow('ann')
    expect(s.current).toBe('hearts')
    s.move('ann', 'spades')
    act(() => vi.advanceTimersByTime(300))
    press(knob, 'pointerdown')
    s.watch(1_000)
    expect(s.hook.result.current.invite?.label).toBe('Join Ann in Spades')

    s.follow('amy')
    expect(s.hook.result.current.following).toBe('amy')
    expect(s.hook.result.current.invite).toBeNull()
    expect(s.leads).toEqual(['hearts', 'yacht'])
  })

  it('following again after a lapse, then Stop: nothing comes of the old lapse', () => {
    /* Follow and Stop are each a choice of their own, and both forget a lapse standing */
    const s = strip()
    s.follow('ann')
    s.pick('yacht')
    s.follow('ann')
    s.follow(null)
    s.set({ ann: { route: 'lab', sub: 'gin' } })
    seconds(s, 3)
    expect(s.invite).toBeNull()
    expect(s.follows).toEqual(['ann', null, 'ann', null])
  })

  it('a lapsed invite standing goes while your tab is hidden, and comes back with it', () => {
    const s = lapsedInvite()
    tab('hidden')
    expect(s.invite).toBeNull()
    tab('visible')
    s.wait(0)
    expect(s.invite).toMatchObject({ toy: 'spades', lapsed: true })
  })

  it('a lapsed Join pressed after the lapse was forgotten moves nobody', () => {
    /* Ann moved on, so the invite went; the old one pressed late must not move Bo unfollowed */
    const s = lapsedInvite()
    const drawn = s.invite!
    s.set({ ann: { route: 'lab', sub: 'gin' } })
    expect(s.invite).toBeNull()
    s.join(drawn)
    expect(s.leads).toEqual(['hearts'])
    expect(s.follows).toEqual(['ann', null])
  })

  it('a second finger cancelled for a scroll does not take back the first one’s play', () => {
    /* the lift is matched to the touch that landed in the toy: a finger on a piece and another
       panning the page beside it are two pointers, and only the second was taken for a scroll.
       (pointerId 2 here is only a second finger's id: nothing in the hook captures a pointer) */
    const { toy } = toyOnPage()
    const s = strip()
    s.follow('ann')
    s.set({ ann: { route: 'lab', sub: 'spades' } })
    s.wait(300)
    press(toy, 'pointerdown', 'touch')
    act(() => {
      document.body.dispatchEvent(
        new PointerEvent('pointerdown', { bubbles: true, pointerId: 2, pointerType: 'touch' }),
      )
      document.body.dispatchEvent(
        new PointerEvent('pointercancel', { bubbles: true, pointerId: 2, pointerType: 'touch' }),
      )
    })
    s.wait(800)
    expect(s.leads).toEqual(['hearts'])
    expect(s.hook.result.current.step).toEqual({ do: 'offer', toy: 'spades', why: 'playing' })
  })
})

/**
 * Bo with friends on the call, each on the toy `where` names (undefined: quiet), and on the toy he
 * starts on: he follows whom he presses, and a move puts its toy on screen at the next render (a NEW
 * move only, as strip's `settle`). The call is Bo and everybody named, so the settle is the call's.
 */
function friends(where: Record<string, string | undefined>, start = 'yacht') {
  const NAMES: Record<string, string> = { ann: 'Ann', amy: 'Amy', cy: 'Cy' }
  const name = (t: string) => TOYS.get(t) ?? t
  const leads: string[] = []
  const said: string[] = []
  let current = start
  const hook = renderHook(
    (p: { current: string; tick: number }) => {
      const [following, setFollowing] = useState<string | null>(null)
      const sub = following ? where[following] : undefined
      const f = useFollow({
        inCall: true,
        onLabPage: true,
        following,
        onFollow: setFollowing,
        onLead: (toy) => {
          leads.push(toy)
        },
        leader:
          following && sub !== undefined
            ? { id: following, name: NAMES[following], at: 0, route: 'lab', sub }
            : undefined,
        onRoster: true,
        gateOpen: true,
        sharing: true,
        current: p.current,
        toys: TOYS,
        people: 1 + Object.keys(where).length,
        leaderName: following ? NAMES[following] : '',
        statusRef: { current: null },
        say: (text) => {
          said.push(text)
        },
      })
      return { ...f, following }
    },
    { initialProps: { current, tick: 0 } },
  )
  let tick = 0
  let shown = 0
  const render = () => {
    if (leads.length !== shown) {
      shown = leads.length
      current = leads[leads.length - 1]
    }
    hook.rerender({ current, tick: ++tick })
  }
  /** the follow row's words now, as FollowRow draws them */
  const row = () => {
    const st = hook.result.current.step
    const who = hook.result.current.following
    return st && who ? rowWords(st, leaderSees(st), NAMES[who], name) : null
  }
  return {
    hook,
    leads,
    said,
    get current() {
      return current
    },
    row,
    follow(id: string | null) {
      act(() => hook.result.current.follow(id))
      render()
    },
    move(who: string, toy: string | undefined) {
      where[who] = toy
      render()
    },
    /** `ms` in tenths of a second, and every row drawn from now on, in order, each once */
    watch(ms: number) {
      const rows: string[] = []
      const now = row()
      if (now) rows.push(now)
      for (let t = 0; t < ms; t += 100) {
        act(() => vi.advanceTimersByTime(100))
        render()
        const r = row()
        if (r && rows.at(-1) !== r) rows.push(r)
      }
      return rows
    },
  }
}

describe('a follow switched to a friend who never moved (bug d, Evan 10 Dec 2026)', () => {
  /* "Follow says "Amy went to Yacht" when Amy never moved." Bo follows Ann off Yacht to Hearts and
     switches his follow to Amy, who has been on Yacht the whole time. Nothing Amy did is a move, so
     nothing drawn or said may claim she went anywhere or is moving — or that she and Bo swapped
     places, which takes two people moving. Main said all three, on the dev call too: "swapped
     places" at once, "Amy is moving" when the crossing ran out, then "Amy went to Yacht. You were
     playing, so you stayed." ('amy' sorts before 'bo': on a real crossing Bo is the one who waits) */
  const falseOfAmy = (lines: string[]) =>
    lines.filter((t) => /Amy went to|Amy is moving|swapped places/.test(t))

  it('playing when he switches: the press takes him to Amy at once, as any press does', () => {
    const { knob } = toyOnPage()
    const s = friends({ ann: 'hearts', amy: 'yacht' })
    s.follow('ann')
    expect(s.current).toBe('hearts')
    act(() => vi.advanceTimersByTime(200))
    press(knob, 'pointerdown')
    act(() => vi.advanceTimersByTime(100))
    s.follow('amy')
    const rows = s.watch(5_000)
    expect(falseOfAmy([...rows, ...s.said])).toEqual([])
    expect(s.leads).toEqual(['hearts', 'yacht'])
    expect(s.said.at(-1)).toBe("Following Amy to Yacht. Amy can see that you're following.")
  })

  it('in a game when he switches: the offer says where Amy is, and that she went once she goes', () => {
    const s = friends({ ann: 'hearts', amy: 'yacht' })
    s.follow('ann')
    act(() => heldSeat.set('hearts'))
    s.watch(300)
    s.follow('amy')
    const rows = s.watch(5_000)
    expect(falseOfAmy([...rows, ...s.said])).toEqual([])
    expect(s.leads).toEqual(['hearts'])
    expect(rows).toEqual(["Amy is on Yacht. You're in a game here, so you stayed."])
    expect(s.said.at(-1)).toBe(
      "Amy is on Yacht. You're in a game here, so you stayed: Leave my game and join Amy is above the toy.",
    )
    expect(s.hook.result.current.invite).toMatchObject({
      text: '👣 Amy is on Yacht',
      label: 'Leave my game and join Amy',
    })
    /* the control: Amy really goes, and the row says so — after her settle, as any move */
    s.move('amy', 'gin')
    expect(s.watch(3_000).at(-1)).toBe("Amy went to Gin. You're in a game here, so you stayed.")
    expect(s.said.at(-1)).toBe(
      "Amy went to Gin. You're in a game here, so you stayed: Leave my game and join Amy is above the toy.",
    )
  })

  it('a real crossing still waits and says so, whichever of the two goes first', () => {
    /* Bo follows Amy off Yacht to Hearts and Amy, following him, arrives on Yacht: both moved. Bo
       sorts after Amy, so he waits twice the settle (1.2 s for three); Cy sorts after Bo, so on
       the same crossing with Cy, Bo is the one who goes, after one settle */
    const waits = friends({ amy: 'hearts', ann: 'gin' })
    waits.follow('amy')
    expect(waits.current).toBe('hearts')
    waits.move('amy', 'yacht')
    const rows = waits.watch(2_300)
    expect(rows).toContain(
      'You and Amy swapped places. One of you will join the other in a moment.',
    )
    expect(waits.leads).toEqual(['hearts'])
    waits.watch(200)
    expect(waits.leads).toEqual(['hearts', 'yacht'])
    cleanup()
    const goes = friends({ cy: 'hearts', ann: 'gin' })
    goes.follow('cy')
    goes.move('cy', 'yacht')
    expect(goes.watch(1_100)).toEqual(["Cy is moving. You'll follow when they settle."])
    goes.watch(200)
    expect(goes.leads).toEqual(['hearts', 'yacht'])
  })
})

describe('the press, in a seat or a match: the leader is somewhere, they did not just go there', () => {
  it('pressed in a game: "Ann is on Hearts" — and still, asked again, until she moves', () => {
    act(() => heldSeat.set('yacht'))
    const s = strip()
    s.follow('ann')
    const name = (t: string) => TOYS.get(t) ?? t
    const row = () => {
      const st = s.hook.result.current.step!
      return rowWords(st, leaderSees(st), 'Ann', name)
    }
    expect(row()).toBe("Ann is on Hearts. You're in a game here, so you stayed.")
    expect(s.said.at(-1)).toBe(
      "Ann is on Hearts. You're in a game here, so you stayed: Leave my game and join Ann is above the toy.",
    )
    expect(s.invite?.text).toBe('👣 Ann is on Hearts')
    /* asked again: Bo's tab hidden and back, and Ann quiet and back on the same toy — neither
       is a move, so neither may turn where she is into somewhere she went */
    tab('hidden')
    tab('visible')
    s.wait(0)
    expect(row()).toBe("Ann is on Hearts. You're in a game here, so you stayed.")
    s.set({ ann: undefined })
    s.wait(2_000)
    s.set({ ann: { route: 'lab', sub: 'hearts' } })
    s.wait(2_000)
    expect(row()).toBe("Ann is on Hearts. You're in a game here, so you stayed.")
    expect(s.invite?.text).toBe('👣 Ann is on Hearts')
    expect(s.said.filter((t) => /Ann went to/.test(t))).toEqual([])
    /* she moves: now she went */
    s.set({ ann: { route: 'lab', sub: 'spades' } })
    s.wait(1_100)
    expect(row()).toBe("Ann went to Spades. You're in a game here, so you stayed.")
    expect(s.invite?.text).toBe('👣 Ann went to Spades')
    /* and back to Hearts is a move too, settled like any: where she was at the press is forgotten
       the moment she names another toy */
    s.set({ ann: { route: 'lab', sub: 'hearts' } })
    expect(row()).toBe("Ann is moving. You're in a game here, so you'll stay.")
    s.wait(1_100)
    expect(row()).toBe("Ann went to Hearts. You're in a game here, so you stayed.")
  })

  it('pressed in a match: "Ann is on Hearts. You\'re watching a match here"', () => {
    openMatch('yacht')
    const s = strip()
    s.follow('ann')
    const st = s.hook.result.current.step!
    expect(rowWords(st, leaderSees(st), 'Ann', (t) => TOYS.get(t) ?? t)).toBe(
      "Ann is on Hearts. You're watching a match here, so you stayed.",
    )
    expect(s.said.at(-1)).toBe(
      "Ann is on Hearts. You're watching a match here, so you stayed: Leave this match and join Ann is above the toy.",
    )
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
    s.set({ ann: { route: 'lab', sub: 'spades' } })
    /* mid-settle: a timer is waiting to ask again, and the play listeners are on */
    expect(vi.getTimerCount()).toBe(1)
    expect(live.get('window:pointerdown')).toBe(1)
    expect(live.get('window:keydown')).toBe(1)
    s.hook.unmount()
    expect(vi.getTimerCount()).toBe(0)
    expect(Object.fromEntries([...live].filter(([, n]) => n !== 0))).toEqual({})
  })
})
