// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * The map maker's "On your account, not in this browser" list, when the list could not be read.
 *
 * A failed `park_map_mine` came back as `[]`, so the list of maps the account holds and this
 * browser does not simply was not drawn — an account holding a map perfectly well looked like it
 * had eaten it, which is the exact thing that list was added to stop (see its own note). Nothing
 * on screen said a read had failed, and nothing offered to ask again.
 */
type Answer = { data: unknown; error: unknown; status?: number }
const FAILED: Answer = { data: null, error: { message: 'TypeError: Failed to fetch' }, status: 0 }

let mine: Answer[] = []
vi.mock('../finance/client', () => ({
  getSupabaseClient: () => ({
    rpc: async (fn: string) =>
      fn === 'park_map_mine'
        ? (mine.shift() ?? FAILED)
        : { data: null, error: { message: fn }, status: 500 },
    auth: {
      getSession: async () => ({ data: { session: { user: { id: 'u1' } } }, error: null }),
    },
  }),
}))

const onAccount = (names: string[]): Answer => ({
  data: names.map((name, i) => ({ id: `m${i}`, name, bytes: 4096, updated_at: '2026-12-01' })),
  error: null,
  status: 200,
})

const settle = () =>
  act(async () => {
    for (let i = 0; i < 20; i++) await Promise.resolve()
  })

async function open() {
  const { MapMaker } = await import('./MapMaker')
  render(<MapMaker />)
  await settle()
}

const fetchButton = (name: string) =>
  screen.queryByRole('button', { name: new RegExp(`⤓ ${name}`) })

beforeEach(() => {
  vi.resetModules()
  localStorage.clear()
  mine = []
})
afterEach(() => cleanup())

describe('the maps on your account, in the map maker', () => {
  it('lists a map the account holds and this browser does not', async () => {
    /* the control: the list renders, so its absence below is about the read */
    mine = [onAccount(['Faraway'])]
    await open()
    expect(fetchButton('Faraway')).not.toBeNull()
    expect(screen.queryByText(/Couldn’t load/)).toBeNull()
  })

  it('says a failed read failed, rather than drawing an account with nothing on it', async () => {
    mine = [FAILED]
    await open()
    expect(screen.getByRole('alert').textContent).toMatch(/Couldn’t load the maps on your account/)
  })

  it('finds the account’s maps again from Retry', async () => {
    mine = [FAILED, onAccount(['Faraway'])]
    await open()
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    await settle()
    expect(screen.queryByRole('alert')).toBeNull()
    expect(fetchButton('Faraway')).not.toBeNull()
  })
})
