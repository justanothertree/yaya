// @vitest-environment happy-dom
/**
 * Curling's ice: what is drawn on it, and how long a stone takes to cross it.
 *
 * The aim mark, in a game SHARED with somebody — a versus match, or a versus game at a call's
 * table. The broom-head mark and the dashed line to where the stone would rest were drawn when
 * `toThrow(game) === 0`, which was the solo toy's rule: you are always yellow against the computer.
 * A shared game keeps its seats as they are, so the player in seat 1 (red) aimed blind on every one
 * of their own turns — the tap moved a mark nobody could see — and on yellow's turns saw a mark that
 * was not theirs and could not be moved. The mark is drawn when it can be moved now: on your turn.
 *
 * And carrying on alone against the computer, from a call's game in which you were red, turns every
 * stone's colour round without moving one; the picture is only repainted when what it shows
 * changes, and the stones' colours were not part of what it asked.
 *
 * ⚠️ ONLY THE EDGES ARE FAKED, as in matchTurns.hook.test.tsx. The toy, CanvasStage, useLabMatch,
 * MatchBar and the room's rules are the real ones; `getMatch` answers the view a case gives it and
 * `sendMove` never answers. A call's table is Ann's tab and Bo's, each a room made and moved by
 * room.ts's own openRoom, present, act and receive, and the toy is handed Ann's. The canvas is a
 * recording context 600×400, and its frames are stepped by hand.
 *
 * And your own stone's slide, at the refresh rate of the screen it is on. It advanced a whole number
 * of the physics' fixed steps a frame — `Math.round(dt / STEP)` — and threw the rest away, so at
 * 90 Hz (1.33 steps a frame, rounded to 1) the same throw slid for 8.33 s where 60 Hz took 6.25,
 * and at 144 Hz (0.83, rounded to 1) 5.21. Where it stopped was the same — the slide is counted in
 * steps — but the time there was to sweep it was not, and the computer's and a friend's slides,
 * played back in real time, disagreed with your own on the same screen.
 */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { MatchView } from '../lab/matches/cloud'
import {
  act as roomAct,
  openRoom,
  present,
  receive,
  type Action,
  type Room,
  type Wire,
} from '../lab/social/room'
import { CURLING_KEY, HOUSE_R, STONE_R, TEE, drawTo, toThrow } from './curling'
import {
  curlingMatchRules,
  curlingRules,
  replay,
  roundShot,
  type CurlingGame,
  type Throw,
} from './curlingRoom'

const net = vi.hoisted(() => {
  const told = new Set<() => void>()
  return {
    view: null as unknown,
    call: null as null | { live: boolean; room: unknown; act: (a: unknown) => void; names: object },
    listen: (fn: () => void) => {
      told.add(fn)
      return () => void told.delete(fn)
    },
    tell: () => told.forEach((fn) => fn()),
  }
})
vi.mock('../finance/auth', () => ({ peekPersistedUserId: () => 'me' }))
vi.mock('../voice/voiceSession', () => ({
  myPeerId: () => null,
  onParty: () => () => {},
  sendParty: () => {},
  voiceSession: { subscribe: () => () => {}, getState: () => ({ peers: [], phase: 'idle' }) },
}))
vi.mock('../lab/matches/nudge', () => ({ useNudge: () => ({ moved: () => {}, said: () => {} }) }))
vi.mock('../lab/matches/useMatchChat', () => ({
  useMatchChat: () => ({
    ready: false,
    lines: [],
    send: () => {},
    busy: false,
    error: null,
    reload: () => {},
  }),
}))
vi.mock('../lab/matches/useSignedIn', () => ({ useSignedIn: () => true }))
vi.mock('../lab/matches/cloud', async (orig) => {
  const real = await orig<typeof import('../lab/matches/cloud')>()
  return {
    ...real,
    getMatch: async () => structuredClone(net.view),
    sendMove: () => new Promise(() => {}),
    myHidden: async () => null,
  }
})
vi.mock('../lab/social/useLabRoom', async (orig) => {
  const real = await orig<typeof import('../lab/social/useLabRoom')>()
  const { useSyncExternalStore } = await import('react')
  return {
    ...real,
    useLabRoom: (...a: Parameters<typeof real.useLabRoom>) => {
      const call = useSyncExternalStore(net.listen, () => net.call)
      const mine = real.useLabRoom(...a)
      return call ?? mine
    },
  }
})

import { CurlingDemo } from './CurlingDemo'

/* ── a recording 2D context, and frames by hand */
type Call = { fn: string; args: unknown[]; fill: unknown; stroke: unknown }
const W = 600
const H = 400
const rec = { calls: [] as Call[], queue: [] as FrameRequestCallback[], now: 1000 }
const recorder = () => {
  const state: Record<string, unknown> = { fillStyle: '#000', strokeStyle: '#000', lineWidth: 1 }
  return new Proxy(state, {
    get(t, p) {
      if (typeof p !== 'string') return undefined
      if (p in t) return t[p]
      return (...args: unknown[]) => {
        rec.calls.push({ fn: p, args, fill: t.fillStyle, stroke: t.strokeStyle })
      }
    },
    set(t, p, v) {
      t[p as string] = v
      return true
    },
  })
}
const real = {
  getContext: HTMLCanvasElement.prototype.getContext,
  rect: HTMLCanvasElement.prototype.getBoundingClientRect,
  raf: window.requestAnimationFrame,
  caf: window.cancelAnimationFrame,
  cw: Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientWidth'),
  ch: Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientHeight'),
}
const sized = (n: number) => ({
  configurable: true,
  get(this: HTMLElement) {
    return this.classList?.contains('lab-canvas') ? n : 0
  },
})
beforeEach(() => {
  rec.calls = []
  rec.queue = []
  net.view = null
  net.call = null
  localStorage.clear()
  // a record that is not the empty one: Pond ice, Hard, six ends, some games behind it
  localStorage.setItem(
    CURLING_KEY,
    JSON.stringify({
      level: 'hard',
      ice: 'pond',
      ends: 6,
      line: true,
      record: {
        easy: { won: 2, lost: 1, drawn: 0, bestEnd: 3 },
        fair: { won: 0, lost: 4, drawn: 1, bestEnd: 1 },
        hard: { won: 1, lost: 1, drawn: 0, bestEnd: 2 },
      },
    }),
  )
  const ctx = recorder()
  HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement) {
    return this.classList.contains('lab-canvas') ? ctx : null
  } as unknown as typeof HTMLCanvasElement.prototype.getContext
  HTMLCanvasElement.prototype.getBoundingClientRect = () =>
    ({ left: 0, top: 0, right: W, bottom: H, width: W, height: H, x: 0, y: 0 }) as DOMRect
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', sized(W))
  Object.defineProperty(HTMLElement.prototype, 'clientHeight', sized(H))
  window.requestAnimationFrame = (cb) => rec.queue.push(cb)
  window.cancelAnimationFrame = () => {}
})
afterEach(() => {
  cleanup()
  location.hash = ''
  HTMLCanvasElement.prototype.getContext = real.getContext
  HTMLCanvasElement.prototype.getBoundingClientRect = real.rect
  window.requestAnimationFrame = real.raf
  window.cancelAnimationFrame = real.caf
  if (real.cw) Object.defineProperty(HTMLElement.prototype, 'clientWidth', real.cw)
  if (real.ch) Object.defineProperty(HTMLElement.prototype, 'clientHeight', real.ch)
})
const frames = (n: number, gapMs = 16) => {
  for (let i = 0; i < n; i++) {
    rec.now += gapMs
    const q = rec.queue
    rec.queue = []
    act(() => q.forEach((cb) => cb(rec.now)))
  }
}
/** the calls of the picture on screen now: from the last whole-canvas clear */
const onScreen = () => {
  const at = rec.calls
    .map((c) => c.fn === 'fillRect' && c.args.join() === `0,0,${W},${H}`)
    .lastIndexOf(true)
  return at < 0 ? [] : rec.calls.slice(at)
}
/** the house's outer ring: its radius is HOUSE_R metres, which is what the sheet is scaled by */
const metre = (pic: Call[]) => (pic.find((c) => c.fn === 'arc')!.args[2] as number) / HOUSE_R
/** the broom-head mark, as the rings drawn 1.15 stones wide; the aim line, as a dashed stroke */
const aim = (pic = onScreen()) => {
  const r = STONE_R * metre(pic) * 1.15
  return {
    marks: pic
      .filter((c) => c.fn === 'arc' && Math.abs((c.args[2] as number) - r) < 1e-6)
      .map((c) => [Math.round(c.args[0] as number), Math.round(c.args[1] as number)]),
    dashed: pic.filter((c) => c.fn === 'setLineDash' && (c.args[0] as number[]).length > 0).length,
  }
}
/** a stone's colour is the disc inside its grey rim; counted by the colours the two sides use */
const colours = (pic = onScreen()) => {
  const r = STONE_R * metre(pic) * 0.66
  const discs = pic.filter((c) => c.fn === 'arc' && Math.abs((c.args[2] as number) - r) < 1e-6)
  return {
    yellow: discs.filter((c) => c.fill === '#f2c230').length,
    red: discs.filter((c) => c.fill === '#d6363c').length,
  }
}
/** a tap on the ice, 450 px along and 20 px below the middle of a 600×400 sheet */
const TAP = [450, 220]
const tap = () => {
  const ice = screen.getByRole('img')
  fireEvent.pointerDown(ice, { pointerId: 1, clientX: TAP[0], clientY: TAP[1] })
  fireEvent.pointerUp(ice, { pointerId: 1 })
  frames(2)
}

/** a draw to a spot in the house, as a match keeps a throw: to four places, no sweep */
const drawn = (x: number, dy = 0): Throw => ({
  shot: roundShot(drawTo({ x, y: TEE + dy }, 1)),
  sweeps: [],
})

/* ── a versus match, the viewer in seat `you` */
async function openMatch(you: 0 | 1, throws: Throw[]) {
  const cg = replay(throws) as CurlingGame
  const turn = toThrow(cg.g)
  net.view = {
    id: 'm1',
    demo: 'curling',
    mode: 'versus',
    settings: {},
    seats: [
      { id: you === 0 ? 'me' : 'bo', name: you === 0 ? 'Ann' : 'Bo' },
      { id: you === 1 ? 'me' : 'bo', name: you === 1 ? 'Ann' : 'Bo' },
    ],
    you,
    status: 'active',
    seq: throws.length,
    turn,
    turnSince: null,
    canClaim: false,
    result: null,
    rematchOf: null,
    updatedAt: '2026-12-22T00:00:00Z',
    state: curlingMatchRules.encode(cg),
  } satisfies MatchView
  location.hash = '#lab?demo=curling&match=m1'
  render(<CurlingDemo />)
  await screen.findByText(turn === you ? 'Your move.' : 'Bo’s move.')
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0))
  })
  frames(3)
}

/* ── a call's table: Ann's tab and Bo's, by room.ts's own protocol; the toy is handed Ann's */
function callTable() {
  const tabs = ['ann', 'bo'] as const
  type Tab = (typeof tabs)[number]
  const rooms = {} as Record<Tab, Room<CurlingGame>>
  const wire: { from: Tab; body: Wire }[] = []
  const send = (from: Tab, out: Wire[]) => wire.push(...out.map((body) => ({ from, body })))
  let live = true
  const show = () => {
    net.call = {
      live,
      room: rooms.ann,
      names: { bo: 'Bo' },
      act: (a) => {
        if (live) by('ann', a as Action<Throw>)
      },
    }
    net.tell()
  }
  const flush = () => {
    for (let k = 0; wire.length && k < 200; k++) {
      const { from, body } = wire.shift()!
      for (const to of tabs) {
        if (to === from) continue
        const r = receive(curlingRules, rooms[to], from, body, 0)
        rooms[to] = r.room
        send(to, r.out)
      }
    }
  }
  const by = (tab: Tab, a: Action<Throw>) => {
    const s = roomAct(curlingRules, rooms[tab], a)
    rooms[tab] = s.room
    send(tab, s.out)
    flush()
    show()
  }
  for (const tab of tabs) {
    const s = openRoom(curlingRules, 'curling', tab, 0)
    rooms[tab] = s.room
    send(tab, s.out)
  }
  for (const tab of tabs) {
    const s = present(
      curlingRules,
      rooms[tab],
      tabs.filter((x) => x !== tab),
      0,
    )
    rooms[tab] = s.room
    send(tab, s.out)
  }
  return {
    by,
    game: () => rooms.ann.game,
    leave: () => {
      live = false
      show()
    },
  }
}
/** Ann sits red (seat 1) and Bo yellow, and Bo has thrown first, or more as given */
async function atTable(throws: Array<['ann' | 'bo', Throw]>) {
  const t = callTable()
  t.by('bo', { t: 'sit', seat: 0 })
  t.by('ann', { t: 'sit', seat: 1 })
  for (const [who, th] of throws) t.by(who, { t: 'move', move: th })
  location.hash = '#lab?demo=curling'
  render(<CurlingDemo />)
  fireEvent.click(screen.getByRole('button', { name: '👥 With the call' }))
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0))
  })
  frames(3)
  return t
}

describe('Curling — the aim is drawn for whoever is to throw, in whichever seat', () => {
  it('against the computer, yellow on its own turn: the mark goes where the ice is tapped', () => {
    render(<CurlingDemo />)
    frames(3)
    tap()
    expect(aim()).toEqual({ marks: [TAP], dashed: 1 })
  })

  it('a versus match, red on its own turn: the mark goes where the ice is tapped', async () => {
    await openMatch(1, [drawn(-0.9)])
    expect(screen.getByRole('button', { name: /Throw/ })).toHaveProperty('disabled', false)
    tap()
    expect(aim()).toEqual({ marks: [TAP], dashed: 1 })
  })

  it('a versus match, red on yellow’s turn: no mark at all, the friend’s or anybody’s', async () => {
    await openMatch(1, [])
    expect(aim()).toEqual({ marks: [], dashed: 0 })
    tap()
    expect(aim()).toEqual({ marks: [], dashed: 0 })
  })

  it('at a call’s table, red on its own turn: the mark goes where the ice is tapped', async () => {
    const t = await atTable([['bo', drawn(-0.9)]])
    expect(toThrow(t.game().g)).toBe(1)
    tap()
    expect(aim()).toEqual({ marks: [TAP], dashed: 1 })
  })

  it('carrying on alone from red, the stones are shown in their new colours at once', async () => {
    const t = await atTable([
      ['bo', drawn(-0.9)],
      ['ann', drawn(0.9)],
      ['bo', drawn(0, -1.2)],
    ])
    // Bo's two yellow and Ann's one red are all in play, and it is Ann's turn
    expect(
      t
        .game()
        .g.stones.map((s) => s.team)
        .sort(),
    ).toEqual([0, 0, 1])
    expect(colours()).toEqual({ yellow: 2, red: 1 })
    act(() => t.leave())
    fireEvent.click(screen.getByRole('button', { name: 'Carry on against the computer' }))
    frames(3)
    // Ann plays yellow against the computer now: her one stone yellow, Bo's two the computer's red
    expect(colours()).toEqual({ yellow: 1, red: 2 })
    tap()
    expect(aim()).toEqual({ marks: [TAP], dashed: 1 })
  })
})

describe('Curling — your own stone slides in the same seconds on any screen', () => {
  /** throw with the hand held still (no stray), sweeping all the way or not, frames `1000 / hz`
     apart; the seconds until it rests, and the lie it leaves */
  const slide = (hz: number, sweep: boolean) => {
    vi.spyOn(Math, 'random').mockReturnValue(0.5)
    render(<CurlingDemo />)
    frames(3, 1000 / hz)
    if (sweep) {
      // aimed short, at 268 px: the sweep is what brings it to the house
      fireEvent.pointerDown(screen.getByRole('img'), { pointerId: 1, clientX: 268, clientY: 200 })
      fireEvent.pointerUp(screen.getByRole('img'), { pointerId: 1 })
    }
    fireEvent.click(screen.getByRole('button', { name: /Throw/ }))
    if (sweep)
      fireEvent.pointerDown(screen.getByRole('button', { name: /sweep/i }), { pointerId: 1 })
    let n = 0
    for (; screen.queryByRole('button', { name: /sweep/i }) && n < 5000; n++) frames(1, 1000 / hz)
    vi.restoreAllMocks()
    const lie = screen.getByRole('img').getAttribute('aria-label')
    cleanup()
    return { seconds: n / hz, lie }
  }
  for (const sweep of [false, true])
    it(sweep ? 'swept all the way' : 'left alone', () => {
      const at60 = slide(60, sweep)
      // a stone that rests short of the hog line is not in play: this one is in the house
      expect(at60.lie).toMatch(/You lie 1 — your best stone \d\.\d m from the button/)
      for (const hz of [90, 120, 144]) {
        const at = slide(hz, sweep)
        expect(at.lie).toBe(at60.lie)
        // the same seconds, give or take the frame each ends on
        expect(Math.abs(at.seconds - at60.seconds)).toBeLessThanOrEqual(1 / 60 + 1 / hz)
      }
    })
})
