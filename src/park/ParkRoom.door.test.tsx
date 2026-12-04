// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Drawing } from '../draw/strokes'
import type { MapDoc } from './mapDoc'
import type { ParkState } from './room'

/**
 * The host's door, which moves the whole room with `open_park_room` — and that call writes the
 * room's AUDIENCE as well as its map.
 *
 * `open_park_room` upserts on (owner) and sets `audience = excluded.audience`, so whatever the door
 * sends is who may come from then on. It sent `doorWidth`, which started as 'friends' on every page
 * load and was never told what the room actually was: `my_park_room` answers with the audience and
 * the mount ignored it. A park opened as "only who I invite", reloaded and walked through a door,
 * was opened to every friend — and the select that would have shown it said 'friends' all along.
 *
 * The door is reached the way a guest reaches it: an ask arrives on the relay, and the host answers
 * it against the doors of the map everybody is standing in (see ParkRoom's asked effect). The relay
 * is replaced by a stand-in that hands the test the room's state, which is the one thing a socket
 * would otherwise own.
 */
type Answer = { data: unknown; error: unknown; status?: number }
const FAILED: Answer = { data: null, error: { message: 'TypeError: Failed to fetch' }, status: 0 }

let mine: Answer[] = []
const calls: Array<{ fn: string; args: unknown }> = []
/** my room as my_park_room describes it: open, on Meadow, and private */
const MY_ROOM = {
  room_id: 'room-1',
  map_name: 'Meadow',
  audience: 'private',
  open_since: '2026-12-01T00:00:00Z',
  host: 'me',
}
/** when my room was opened — null is a room that exists and is closed */
let openSince: string | null = MY_ROOM.open_since
vi.mock('../finance/client', () => ({
  getSupabaseClient: () => ({
    rpc: async (fn: string, args: unknown) => {
      calls.push({ fn, args })
      if (fn === 'park_map_mine') return mine.shift() ?? FAILED
      if (fn === 'my_park_room')
        return { data: [{ ...MY_ROOM, open_since: openSince }], error: null, status: 200 }
      if (fn === 'open_park_room') return { data: MY_ROOM.room_id, error: null, status: 200 }
      return { data: null, error: { message: fn }, status: 500 }
    },
    auth: { getSession: async () => ({ data: { session: null }, error: null }) },
  }),
}))

/** the relay, standing in: whoever joins hands over the state an ask would arrive in */
let joined: { state: ParkState; bump: () => void } | null = null
vi.mock('./room', async (real) => ({
  ...(await real<typeof import('./room')>()),
  joinPark: (_room: string, _me: unknown, state: ParkState, bump: () => void) => {
    joined = { state, bump }
    return {
      send: () => {},
      callBoss: () => {},
      setScene: () => {},
      askDoor: () => {},
      stepBoss: () => {},
      leave: () => {},
    }
  },
}))

const art: Drawing = {
  v: 1,
  name: 'rock',
  ratio: 1,
  bg: null,
  strokes: [{ t: 'brush', c: '#4a7c3f', a: 1, w: 0.02, p: [0.1, 0.1, 0.9, 0.9] }],
}
const doc = (name: string, to?: string): MapDoc => ({
  v: 1,
  name,
  palette: [art],
  pieces: [{ art: 0, at: { x: 0.5, y: 0.5 }, wide: 0.1, kind: 'flat', top: 0 }],
  ground: null,
  spawn: null,
  block: null,
  /* far from where anybody arrives, so only the ask walks through it */
  doors: to ? [{ at: { x: 0.95, y: 0.95 }, wide: 0.02, to }] : [],
})

const ok = (names: string[]): Answer => ({
  data: names.map((name, i) => ({ id: `m${i}`, name, bytes: 1024, updated_at: '2026-12-01' })),
  error: null,
  status: 200,
})

const settle = () =>
  act(async () => {
    for (let i = 0; i < 20; i++) await Promise.resolve()
  })

/** my room, reloaded: Meadow (with a door to Hollow) and Hollow in this browser, Meadow picked */
async function reload() {
  const { saveMap } = await import('./maps')
  saveMap(doc('Meadow', 'Hollow'))
  saveMap(doc('Hollow'))
  const { ParkRoom } = await import('./ParkRoom')
  render(<ParkRoom pets={[{ name: 'Pebble', art }]} myName="me" authed />)
  await settle()
  fireEvent.change(screen.getByLabelText('Which park'), { target: { value: 'Meadow' } })
  await settle()
}

/** walk into my own park and have somebody there ask for the door to Hollow */
async function askForHollow() {
  fireEvent.click(screen.getByRole('button', { name: /Walk into the park/ }))
  await settle()
  expect(joined).not.toBeNull()
  joined!.state.asked = { to: 'Hollow', by: 'guest', n: 1 }
  await act(async () => joined!.bump())
  await settle()
}

const opens = () => calls.filter((c) => c.fn === 'open_park_room')

beforeEach(() => {
  vi.resetModules()
  openSince = MY_ROOM.open_since
  localStorage.clear()
  calls.length = 0
  mine = []
  joined = null
  /* the frame loop is not what is under test, and a canvas loop in happy-dom only adds noise */
  vi.stubGlobal('requestAnimationFrame', () => 0)
  vi.stubGlobal('cancelAnimationFrame', () => {})
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('the host’s door', () => {
  it('shows the room’s own audience, not a default, once the list has answered', async () => {
    mine = [ok(['Meadow', 'Hollow'])]
    await reload()
    expect((screen.getByLabelText('Who may come') as HTMLSelectElement).value).toBe('private')
  })

  it('keeps a private room private when it moves the room, even with the list unknown', async () => {
    mine = [FAILED]
    await reload()
    await askForHollow()
    expect(opens()).toHaveLength(1)
    expect(opens()[0].args).toEqual({ p_name: 'Hollow', p_audience: 'private' })
  })

  it('asks open_park_room when the list failed, rather than saying the map is not there', async () => {
    /* ⚠️ `=== false`, not `!`: a list that failed is not the account saying no, and the server
       keeps the "publish it first" rule in its own words */
    mine = [FAILED]
    await reload()
    await askForHollow()
    expect(opens()).toHaveLength(1)
    expect(screen.queryByText(/not on your account yet/)).toBeNull()
  })

  /**
   * ⚠️ CLOSING AND NARROWING THE OPEN PARK DO NOT WAIT FOR THE MAP LIST (found in review). Both were
   * drawn only on the list's "yes", so a park_map_mine blip — at mount, or at a Share press that
   * threw a good list away — left the host with an open park they could neither close nor make
   * invite-only until the list answered. The park my_park_room says is open is on the account
   * already: park_rooms.map_id cascades from park_maps.
   */
  it('can close the open park, or narrow its door, while the list of maps has failed', async () => {
    mine = [FAILED]
    await reload()
    expect(screen.getByRole('button', { name: /Close this park/ })).toBeTruthy()
    expect((screen.getByLabelText('Who may come') as HTMLSelectElement).value).toBe('private')
  })

  it('can open the closed park, and set its door, while the list of maps has failed', async () => {
    /* the same reason as above, for a room that is shut: my_park_room named its map, and the room
       exists only while that map is on the account — Invite was offered and Open was not */
    openSince = null
    mine = [FAILED]
    await reload()
    expect(screen.getByRole('button', { name: /Open this park/ })).toBeTruthy()
    expect((screen.getByLabelText('Who may come') as HTMLSelectElement).value).toBe('private')
  })

  it('a Share whose check failed leaves the open park its controls', async () => {
    /* Meadow on the account, Hollow only here: Share is offered for Hollow */
    mine = [ok(['Meadow']), FAILED]
    await reload()
    fireEvent.change(screen.getByLabelText('Which park'), { target: { value: 'Hollow' } })
    await settle()
    fireEvent.click(screen.getByRole('button', { name: /Share this map/ }))
    await settle()
    expect(screen.getByText(/Not shared — couldn.t check/)).toBeTruthy()
    fireEvent.change(screen.getByLabelText('Which park'), { target: { value: 'Meadow' } })
    await settle()
    expect(screen.getByRole('button', { name: /Close this park/ })).toBeTruthy()
    expect(screen.getByLabelText('Who may come')).toBeTruthy()
  })

  it('says the map is not on the account when the account answered that it is not', async () => {
    /* the control for the one above: the refusal is real, and only an answered "no" earns it */
    mine = [ok(['Meadow'])]
    await reload()
    await askForHollow()
    expect(opens()).toHaveLength(0)
    expect(screen.getByText(/not on your account yet/)).toBeTruthy()
  })
})
