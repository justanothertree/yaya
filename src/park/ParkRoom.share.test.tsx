// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Drawing } from '../draw/strokes'
import type { MapDoc } from './mapDoc'

/**
 * '⇪ Share this map' is a WRITE OVER the account's copy, and it was offered on the strength of a
 * read that failed.
 *
 * `park_map_put` replaced by name, so pressing Share put this browser's copy of a map over the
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
/**
 * a phone's Keep of the name, landed after the press asked and before it wrote: the stamp the
 * account then holds, which park_map_put_expecting refuses a write expecting no copy over
 */
let phone: string | null = null
vi.mock('../finance/client', () => ({
  getSupabaseClient: () => ({
    rpc: async (fn: string, args: unknown) => {
      calls.push({ fn, args })
      if (fn === 'park_map_mine') return mine.shift() ?? FAILED
      if (fn === 'park_map_put_expecting')
        return phone
          ? {
              data: null,
              error: {
                code: 'PT409',
                message: 'that map changed on your account since it was read',
                details: phone,
              },
              status: 409,
            }
          : { data: '2026-12-05T10:00:00.000001+00:00', error: null, status: 200 }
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
const puts = () => calls.filter((c) => c.fn === 'park_map_put_expecting')

beforeEach(() => {
  vi.resetModules()
  localStorage.clear()
  calls.length = 0
  mine = []
  phone = null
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
    /* and the write itself expects no copy: Share is only ever offered where there is none */
    expect(puts()[0].args).toMatchObject({ p_name: 'Meadow', p_expected: null })
    const before = calls.slice(0, calls.indexOf(puts()[0]))
    expect(before.at(-1)?.fn).toBe('park_map_mine')
    expect(screen.getByText('Shared — now open it to let people in.')).toBeTruthy()
  })

  it('opens rather than writes over a map a phone kept between the ask and the write', async () => {
    /* ⚠️ the ask at the press said no Meadow, and the phone's landed inside the round trip after
       it. park_map_put put this browser's copy over the phone's; the server refuses that now, and
       the refusal is the same answer as the ask finding it */
    phone = '2026-12-04T18:30:00.700001+00:00'
    mine = [ok([]), ok([]), ok(['Meadow'])]
    await openOn(['Meadow'], 'Meadow')
    fireEvent.click(share()!)
    await settle()
    expect(puts()).toHaveLength(1)
    expect(share()).toBeNull()
    expect(screen.getByRole('button', { name: /Open this park/ })).toBeTruthy()
    expect(screen.getByText('"Meadow" is already on your account.')).toBeTruthy()
    expect(screen.queryByText(/^Shared/)).toBeNull()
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
