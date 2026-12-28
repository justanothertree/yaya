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
 * never runs and nothing inside a frame is asked. Behaviour inside a frame is #dev-park's job.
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

/** into Meadow with Pebble, two drawings to fight so the boss picker is on screen */
async function walk() {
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
