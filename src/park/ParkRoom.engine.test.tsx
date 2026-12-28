// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Drawing } from '../draw/strokes'
import type { MapDoc } from './mapDoc'
import type { ParkState } from './room'

/**
 * The walk's two engines — the relay join and the frame loop — and what restarts them.
 *
 * Both are effects whose dependencies decide when they are torn down, and a teardown here is not
 * free: the join's leaves the relay, puts the world back, drops the wave and respawns you (in the
 * shared park, somewhere random), and the loop's sends its clock back to 0. So anything in either
 * list that changes mid-walk for a reason that is not "you are somewhere else now" is a bug that
 * looks like the room glitching.
 *
 * Two were found by READING (docs/2026-12-10-parkroom-split-plan.md §4, queued in OPEN-DECISIONS
 * §33 as #534, "repro tests before any fix"):
 *   - a creature's 3rd, 8th, 15th, 24th or 35th win changes its part budget, which rebuilt
 *     `myTraits`, which was in the join's deps;
 *   - the boss picker changes `bossKit`, which is in the loop's deps, and the picker is on screen
 *     while you walk.
 *
 * ⚠️ WHAT THIS COUNTS AND WHAT IT DOES NOT. The relay is a stand-in that counts joins and leaves,
 * and requestAnimationFrame is a stand-in that counts installs and never calls back — so the tick
 * never runs and nothing inside a frame is asked HERE. ParkRoom.play.test.tsx is the file whose
 * stand-in does call back, for what a frame does that happy-dom can show; anything painted is
 * still #dev-park's job.
 * Re-renders that are NOT dependency changes are the control: they must install nothing, or a
 * count that moves proves nothing about the deps.
 */
vi.mock('../finance/client', () => ({
  getSupabaseClient: () => ({
    rpc: async (fn: string) => ({ data: null, error: { message: fn }, status: 500 }),
    auth: { getSession: async () => ({ data: { session: null }, error: null }) },
  }),
}))

let joins = 0
let leaves = 0
let joined: { state: ParkState; bump: () => void } | null = null
vi.mock('./room', async (real) => ({
  ...(await real<typeof import('./room')>()),
  joinPark: (_room: string, _me: unknown, state: ParkState, bump: () => void) => {
    joins++
    /* ⚠️ a join re-run on every render bumps, which renders, which re-runs it: thrown rather than
       left to hang the run (see the split plan's step 0) */
    if (joins > 5) throw new Error('joined the relay on every render')
    joined = { state, bump }
    return {
      send: () => {},
      callBoss: () => {},
      setScene: () => {},
      askDoor: () => {},
      stepBoss: () => {},
      leave: () => {
        leaves++
      },
    }
  },
}))

let installs = 0
let cancels = 0

const art = (name: string): Drawing => ({
  v: 1,
  name,
  ratio: 1,
  bg: null,
  strokes: [{ t: 'brush', c: '#4a7c3f', a: 1, w: 0.02, p: [0.1, 0.1, 0.9, 0.9] }],
})
/**
 * ⚠️ A DRAWN MAP, as the plan says every one of these should walk: on the shared park `mapPick`
 * is '' and several things the deps read hold still, which is a fixture neutralising the thing
 * under test (CLAUDE.md §2).
 */
const doc = (name: string): MapDoc => ({
  v: 1,
  name,
  palette: [art('rock')],
  pieces: [{ art: 0, at: { x: 0.5, y: 0.5 }, wide: 0.1, kind: 'flat', top: 0 }],
  ground: null,
  spawn: null,
  block: null,
  doors: [],
})

const settle = () =>
  act(async () => {
    for (let i = 0; i < 20; i++) await Promise.resolve()
  })

/** at the gate of Meadow with Pebble: the park is on the page and nobody is walking yet */
async function gate() {
  const { saveMap } = await import('./maps')
  saveMap(doc('Meadow'))
  const { ParkRoom } = await import('./ParkRoom')
  render(
    <ParkRoom
      pets={[
        { name: 'Pebble', art: art('Pebble') },
        { name: 'Thistle', art: art('Thistle') },
      ]}
      myName="me"
      authed
    />,
  )
  await settle()
  fireEvent.change(screen.getByLabelText('Which park'), { target: { value: 'Meadow' } })
  await settle()
}

/** into Meadow with Pebble, two drawings to fight so the boss picker is on screen */
async function walk() {
  await gate()
  fireEvent.click(screen.getByRole('button', { name: /Walk into the park/ }))
  await settle()
  expect(joins).toBe(1)
  return { installs, cancels }
}

beforeEach(() => {
  vi.resetModules()
  localStorage.clear()
  joins = 0
  leaves = 0
  joined = null
  installs = 0
  cancels = 0
  vi.stubGlobal('requestAnimationFrame', () => ++installs)
  vi.stubGlobal('cancelAnimationFrame', () => {
    cancels++
  })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.useRealTimers()
  document.body.replaceChildren()
})

describe('a walk in the park', () => {
  /* the control: if renders alone moved the counts, the two tests below would prove nothing */
  it('joins once and starts its loops once, however often the room renders', async () => {
    const was = await walk()
    for (let i = 0; i < 5; i++) await act(async () => joined!.bump())
    const hitboxes = () => screen.getByRole('button', { name: /hitboxes/ })
    fireEvent.click(hitboxes())
    await settle()
    fireEvent.click(hitboxes())
    await settle()
    expect({ joins, leaves, installs, cancels }).toEqual({ joins: 1, leaves: 0, ...was })
  })

  it('a slot earned mid-walk does not leave the relay or respawn you', async () => {
    const was = await walk()
    const { recordFought, winsWith } = await import('./records')
    const { partsAllowed } = await import('../pets/budget')
    /* ⚠️ the fixture has to move the thing under test: three wins is the first new slot */
    await act(async () => {
      for (let i = 0; i < 3; i++) recordFought('Pebble')
    })
    await settle()
    expect(winsWith('Pebble')).toBe(3)
    expect(partsAllowed(3)).toBeGreaterThan(partsAllowed(2))
    expect({ joins, leaves }).toEqual({ joins: 1, leaves: 0 })
    /* the loop reads the new traits, so it may take them up — but the relay is not the loop's */
    expect(installs - was.installs).toBeLessThanOrEqual(1)
  })

  it('changing the boss picker while walking does not restart the frame loop', async () => {
    const was = await walk()
    const picker = screen.getByLabelText('Which drawing to fight') as HTMLSelectElement
    expect(picker.value).toBe('0')
    fireEvent.change(picker, { target: { value: '1' } })
    await settle()
    expect(picker.value).toBe('1')
    expect({ installs, cancels }).toEqual(was)
    expect({ joins, leaves }).toEqual({ joins: 1, leaves: 0 })
  })
})

/**
 * A key event the way a real one arrives: from an element inside the page, bubbling.
 *
 * ⚠️ NEVER DISPATCHED ON WINDOW. With window as the target there is no way down and no way up,
 * every listener on it runs in the order it was added, and capture means nothing — which is
 * exactly the difference these tests are about (CLAUDE.md §2, on the photo viewer's Escape).
 */
const press = (from: Element, type: 'keydown' | 'keyup', key: string) => {
  const e = new KeyboardEvent(type, { key, bubbles: true, cancelable: true })
  from.dispatchEvent(e)
  return e.defaultPrevented
}
const field = () => document.querySelector('.park-field') as HTMLElement

describe('the keys, at the gate and on the grass', () => {
  /**
   * ⚠️ SPACE SCROLLS A PAGE, AND W IS A LETTER. While you walk both are the park's, down and up:
   * a jump that also scrolls takes the park out from under the person jumping. At the gate, and
   * after leaving, they are the page's again. Reported as Space scrolling while walking (live
   * playtest on build 177d306, 22 Dec 2026); measured on that build it does not, and this is
   * what keeps it so.
   */
  it('takes Space and W only while you are walking', async () => {
    await gate()
    for (const k of [' ', 'w']) {
      expect(press(field(), 'keydown', k), `"${k}" down at the gate`).toBe(false)
      expect(press(field(), 'keyup', k), `"${k}" up at the gate`).toBe(false)
    }
    fireEvent.click(screen.getByRole('button', { name: /Walk into the park/ }))
    await settle()
    for (const k of [' ', 'w']) {
      expect(press(field(), 'keydown', k), `"${k}" down while walking`).toBe(true)
      expect(press(field(), 'keyup', k), `"${k}" up while walking`).toBe(true)
    }
    fireEvent.click(screen.getByRole('button', { name: /Leave/ }))
    await settle()
    for (const k of [' ', 'w'])
      expect(press(field(), 'keydown', k), `"${k}" down after leaving`).toBe(false)
  })

  /**
   * ⚠️ WHOEVER GOT TO THE WINDOW FIRST. App walks between sections on the arrow keys from a
   * window listener added when the site loads, long before anybody walks into a park, and it
   * steps aside only if the key is already `defaultPrevented`. So the park has to have answered
   * BEFORE a listener that was there first. On the workbench it had not, and ArrowRight walked
   * the creature and left the room.
   */
  it('answers an arrow key before a window listener that was there first', async () => {
    const saw: boolean[] = []
    const first = (e: KeyboardEvent) => saw.push(e.defaultPrevented)
    window.addEventListener('keydown', first)
    try {
      await walk()
      press(field(), 'keydown', 'ArrowRight')
      expect(saw).toEqual([true])
    } finally {
      window.removeEventListener('keydown', first)
    }
  })

  it('and is not robbed of a key by something that stops it on the way up', async () => {
    await walk()
    const box = document.createElement('div')
    const inside = document.createElement('span')
    box.append(inside)
    document.body.append(box)
    box.addEventListener('keydown', (e) => e.stopPropagation())
    expect(press(inside, 'keydown', ' ')).toBe(true)
  })

  /**
   * ⚠️ SOMEBODY TYPING ELSEWHERE ON THE PAGE KEEPS THEIR LETTERS. The park listens on the window,
   * so while you walked it took w a s d e q c v f g 1 2 3 and the space bar out of every text box
   * there is. Its own picker is the exception, on purpose: after choosing a drawing with the
   * mouse the picker still has focus, and the next W has to walk.
   */
  it('leaves a text box elsewhere its letters, and keeps its own picker out of the way', async () => {
    await walk()
    for (const tag of ['input', 'textarea', 'select']) {
      const el = document.createElement(tag)
      document.body.append(el)
      for (const k of ['w', ' ', '1', 'ArrowLeft'])
        expect(press(el, 'keydown', k), `"${k}" typed into a <${tag}>`).toBe(false)
    }
    const picker = screen.getByLabelText('Which drawing to fight')
    expect(picker.tagName).toBe('SELECT')
    expect(press(picker, 'keydown', 'w')).toBe(true)
  })
})

describe('calling a wave', () => {
  /* what the field is saying about a wave: "You are at…" lives in the same strip and comes
     and goes by itself, so it is not this test's to count */
  const said = () =>
    [...document.querySelectorAll('.park-live [role="status"]')]
      .map((p) => p.textContent ?? '')
      .filter((line) => /wave/i.test(line))
  /** the wave button, and what its own label promises: which wave, and how many */
  const waveButton = () => {
    const b = screen.getByRole('button', { name: /Call wave/ })
    const [, no, many] = /Call wave (\d+) · (\d+) of them/.exec(b.textContent ?? '')!
    return { b, no, many }
  }

  /**
   * ⚠️ IT WORKED AND SAID NOTHING. The wave is real the moment the button is pressed, but it
   * starts as a ring off screen, so the press changed nothing anybody could see and a second
   * press sent the wave away. The line names the wave and the count the BUTTON promised.
   */
  it('says so on the field, with the number the button promised', async () => {
    await walk()
    expect(said()).toEqual([])
    const { b, no, many } = waveButton()
    fireEvent.click(b)
    await settle()
    expect(said()).toEqual([`Wave ${no} called: ${many} on the way.`])
    /* and the button has flipped, so the line and the control agree about what just happened */
    expect(screen.getByRole('button', { name: /Send them away/ }).textContent).toContain(
      `${many} left`,
    )
  })

  it('says the boss is still here when one is out', async () => {
    await walk()
    fireEvent.click(screen.getByRole('button', { name: /Call a boss/ }))
    await settle()
    expect(screen.getByRole('button', { name: /Boss away/ })).toBeTruthy()
    const { b, no, many } = waveButton()
    fireEvent.click(b)
    await settle()
    expect(said()).toEqual([`Wave ${no} called: ${many} on the way. The boss is still here.`])
    /* and it is: calling a wave did not put the boss away */
    expect(screen.getByRole('button', { name: /Boss away/ })).toBeTruthy()
  })

  it('says when it is sent away, and the line goes by itself after five seconds', async () => {
    vi.useFakeTimers()
    await walk()
    fireEvent.click(waveButton().b)
    await settle()
    fireEvent.click(screen.getByRole('button', { name: /Send them away/ }))
    await settle()
    expect(said()).toEqual(['Wave sent away.'])
    await act(async () => {
      vi.advanceTimersByTime(4900)
    })
    expect(said()).toEqual(['Wave sent away.'])
    await act(async () => {
      vi.advanceTimersByTime(200)
    })
    expect(said()).toEqual([])
  })
})

describe('joining a fight', () => {
  /**
   * ⚠️ THE THIRD THING THAT PUTS YOU DOWN WITHOUT WALKING YOU THERE. Join the fight stands you
   * beside somebody else's boss, at a spot worked out from the boss alone. On a map with a hedge
   * beside the boss that spot can be inside the hedge. A wall used to push you out on the next
   * frame; it no longer moves anybody it finds inside it (see slideAround), so the button has
   * to put you on open ground itself.
   */
  const BOSS = { x: 0.6, y: 0.5 }
  /** a hedge as wide as the whole of the boss's left side, where the button stands the first to join */
  const HEDGE = { x: 0.5, y: 0.5, wide: 0.18 }
  const inHedge = (s: { x: number; y: number }) =>
    Math.abs(s.x - HEDGE.x) < HEDGE.wide / 2 && Math.abs(s.y - HEDGE.y) < HEDGE.wide / 2
  const me = () => {
    const dot = document.querySelector<HTMLElement>('.park-map-dot.is-me')!
    return { x: parseFloat(dot.style.left) / 100, y: parseFloat(dot.style.top) / 100 }
  }
  /**
   * Walk into Meadow, somebody else calls a boss at BOSS, and you press Join the fight.
   * @param kind what the picture at HEDGE is: a wall, or scenery you can stand on
   */
  const join = async (kind: 'wall' | 'flat') => {
    const { saveMap } = await import('./maps')
    saveMap({
      ...doc('Meadow'),
      spawn: { x: 0.2, y: 0.2 },
      pieces: [{ art: 0, at: { x: HEDGE.x, y: HEDGE.y }, wide: HEDGE.wide, kind, top: 0 }],
    })
    const { ParkRoom } = await import('./ParkRoom')
    render(<ParkRoom pets={[{ name: 'Pebble', art: art('Pebble') }]} myName="me" authed />)
    await settle()
    fireEvent.change(screen.getByLabelText('Which park'), { target: { value: 'Meadow' } })
    await settle()
    fireEvent.click(screen.getByRole('button', { name: /Walk into the park/ }))
    await settle()
    await act(async () => {
      joined!.state.boss = {
        by: 'them',
        name: 'Ogre',
        art: art('Ogre'),
        at: BOSS,
        shown: BOSS,
        facing: 1,
        swing: 0,
        swingFor: 0,
        spent: false,
        hp: 1,
        cast: null,
        castFor: 0,
        aim: { x: 1, y: 0 },
        turning: false,
      }
      joined!.bump()
    })
    await settle()
    fireEvent.click(screen.getByRole('button', { name: /Join the fight/ }))
    await settle()
    return me()
  }

  /* the control, and the fixture's own proof: while the picture is only scenery the button
     stands you on it, so the next test is about a wall and not about a lucky spot */
  it('stands you beside the boss', async () => {
    const at = await join('flat')
    expect(Math.hypot(at.x - BOSS.x, at.y - BOSS.y)).toBeLessThan(0.15)
    expect(inHedge(at)).toBe(true)
  })

  it('and on open ground, when a hedge is where it would have stood you', async () => {
    const at = await join('wall')
    expect(inHedge(at)).toBe(false)
    /* still at the fight: beside the hedge that is beside the boss */
    expect(Math.hypot(at.x - BOSS.x, at.y - BOSS.y)).toBeLessThan(0.15)
  })
})
