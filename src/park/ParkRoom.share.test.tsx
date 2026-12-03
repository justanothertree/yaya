// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Drawing } from '../draw/strokes'
import type { MapDoc } from './mapDoc'

/**
 * '⇪ Share this map' is a WRITE OVER the account's copy, and it was offered on the strength of a
 * read that failed.
 *
 * `park_map_put` replaces by name, so pressing Share puts this browser's copy of a map over the
 * account's copy of the same name. The park decided whether to offer it from `park_map_mine`, and a
 * failed `park_map_mine` came back as `[]` — "nothing on your account" — so a blip offered Share
 * beside every map this browser held, including one the account held a newer copy of. One ordinary
 * press, and the older copy won.
 */
type Answer = { data: unknown; error: unknown; status?: number }
const FAILED: Answer = { data: null, error: { message: 'TypeError: Failed to fetch' }, status: 0 }

/** a read that has been asked and not answered — the window between mount and the first answer */
const PENDING = (): Promise<Answer> => new Promise<Answer>(() => {})

let mine: Array<Answer | Promise<Answer>> = []
const calls: Array<{ fn: string; args: unknown }> = []
vi.mock('../finance/client', () => ({
  getSupabaseClient: () => ({
    rpc: async (fn: string, args: unknown) => {
      calls.push({ fn, args })
      if (fn === 'park_map_mine') return mine.shift() ?? FAILED
      if (fn === 'park_map_put') return { data: null, error: null, status: 204 }
      /* nothing open, which is a real answer and keeps the guest list out of it */
      if (fn === 'my_park_room') return { data: [], error: null, status: 200 }
      return { data: null, error: { message: fn }, status: 500 }
    },
    auth: { getSession: async () => ({ data: { session: null }, error: null }) },
  }),
}))

const art: Drawing = {
  v: 1,
  name: 'rock',
  ratio: 1,
  bg: null,
  strokes: [{ t: 'brush', c: '#4a7c3f', a: 1, w: 0.02, p: [0.1, 0.1, 0.9, 0.9] }],
}
const doc = (name: string): MapDoc => ({
  v: 1,
  name,
  palette: [art],
  pieces: [{ art: 0, at: { x: 0.5, y: 0.5 }, wide: 0.1, kind: 'flat', top: 0 }],
  ground: null,
  spawn: null,
  block: null,
  doors: [],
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

/** the room, holding `local` in this browser, with `name` chosen in the map picker */
async function openOn(local: string[], name: string) {
  const { saveMap } = await import('./maps')
  for (const n of local) saveMap(doc(n))
  const { ParkRoom } = await import('./ParkRoom')
  /* one creature, because a room with nobody to walk in as draws nothing at all */
  render(<ParkRoom pets={[{ name: 'Pebble', art }]} myName="me" authed />)
  await settle()
  pick(name)
  await settle()
}

function pick(name: string) {
  fireEvent.change(screen.getByLabelText('Which park'), { target: { value: name } })
}

const share = () => screen.queryByRole('button', { name: /Share this map/ })
const puts = () => calls.filter((c) => c.fn === 'park_map_put')

beforeEach(() => {
  vi.resetModules()
  localStorage.clear()
  calls.length = 0
  mine = []
})
afterEach(() => cleanup())

describe('⇪ Share this map', () => {
  it('is offered for a map the account answered it does not hold', async () => {
    /* the control: the button this file is about does render, so its absence below means something */
    mine = [ok([])]
    await openOn(['Meadow'], 'Meadow')
    expect(share()).not.toBeNull()
  })

  it('is not offered for a map the account answered it does hold', async () => {
    mine = [ok(['Meadow'])]
    await openOn(['Meadow'], 'Meadow')
    expect(share()).toBeNull()
    expect(screen.getByRole('button', { name: /Open this park/ })).toBeTruthy()
  })

  it('is not offered while the account’s list is still being read', async () => {
    /* ⚠️ "not asked yet" is not "nothing on your account". The list started as `[]`, so until
       park_map_mine answered, Share sat beside every map in this browser — and a press in that
       window put this browser's copy over the account's. Every other test here settles first,
       by which time the answer has landed and the starting value is gone. */
    mine = [PENDING()]
    await openOn(['Meadow'], 'Meadow')
    expect(share()).toBeNull()
    expect(screen.queryByRole('button', { name: /Open this park/ })).toBeNull()
    expect(screen.queryByRole('alert')).toBeNull()
    expect(puts()).toHaveLength(0)
  })

  it('is never offered when the account’s list could not be read, and the failure is said', async () => {
    mine = [FAILED]
    await openOn(['Meadow'], 'Meadow')
    expect(share()).toBeNull()
    expect(screen.getByRole('alert').textContent).toMatch(/Couldn’t load/)
    expect(puts()).toHaveLength(0)
  })

  it('comes back from Retry knowing what the account holds', async () => {
    mine = [FAILED, ok(['Meadow'])]
    await openOn(['Meadow'], 'Meadow')
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    await settle()
    expect(screen.queryByRole('alert')).toBeNull()
    expect(share()).toBeNull()
    expect(screen.getByRole('button', { name: /Open this park/ })).toBeTruthy()
  })

  it('asks the account at the press, and opens rather than writes over a map that reached it since', async () => {
    /* ⚠️ the list answered at mount — no Meadow — and a phone put a Meadow there afterwards. Share
       was offered on that old "no", and the press put this browser's copy over the phone's */
    mine = [ok([]), ok(['Meadow'])]
    await openOn(['Meadow'], 'Meadow')
    fireEvent.click(share()!)
    await settle()
    expect(puts()).toHaveLength(0)
    expect(share()).toBeNull()
    expect(screen.getByRole('button', { name: /Open this park/ })).toBeTruthy()
    expect(screen.getByText(/already on your account/)).toBeTruthy()
  })

  it('writes nothing when the account could not be asked at the press', async () => {
    mine = [ok([]), FAILED]
    await openOn(['Meadow'], 'Meadow')
    fireEvent.click(share()!)
    await settle()
    expect(puts()).toHaveLength(0)
    expect(share()).toBeNull()
    expect(screen.getByRole('alert').textContent).toMatch(/Couldn’t load/)
    expect(screen.getByText(/^Not shared/)).toBeTruthy()
  })

  it('shares after asking, when the account still does not hold it', async () => {
    /* the control for the two above: the ask holds back a write over something, not every write */
    mine = [ok([]), ok([]), ok(['Meadow'])]
    await openOn(['Meadow'], 'Meadow')
    fireEvent.click(share()!)
    await settle()
    expect(puts()).toHaveLength(1)
    expect(puts()[0].args).toMatchObject({ p_name: 'Meadow' })
    const before = calls.slice(0, calls.indexOf(puts()[0]))
    expect(before.at(-1)?.fn).toBe('park_map_mine')
  })

  it('does not forget the account after a share whose re-read failed', async () => {
    /* Hollow is on the account; Meadow is only here. Share Meadow, and the list read after the
       write fails — which must not turn into "nothing is on your account", or Hollow is offered
       Share next and this browser's older Hollow goes over the account's. */
    mine = [ok(['Hollow']), ok(['Hollow']), FAILED]
    await openOn(['Hollow', 'Meadow'], 'Meadow')
    fireEvent.click(share()!)
    await settle()
    expect(puts()).toHaveLength(1)
    expect(puts()[0].args).toMatchObject({ p_name: 'Meadow' })
    expect(screen.getByRole('button', { name: /Open this park/ })).toBeTruthy()
    pick('Hollow')
    await settle()
    expect(share()).toBeNull()
    expect(screen.getByRole('button', { name: /Open this park/ })).toBeTruthy()
  })
})
