// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Drawing } from '../draw/strokes'
import type { MapDoc } from './mapDoc'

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

/** a read that has been asked and not answered — the window between mount and the first answer */
const PENDING = (): Promise<Answer> => new Promise<Answer>(() => {})

let mine: Array<Answer | Promise<Answer>> = []
const calls: Array<{ fn: string; args: unknown }> = []
vi.mock('../finance/client', () => ({
  getSupabaseClient: () => ({
    rpc: async (fn: string, args: unknown) => {
      calls.push({ fn, args })
      if (fn === 'park_map_mine') return mine.shift() ?? FAILED
      if (fn === 'park_map_put') return { data: 'm-new', error: null, status: 200 }
      return { data: null, error: { message: fn }, status: 500 }
    },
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
  calls.length = 0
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

/**
 * ⬇ Keep, signed in, is `park_map_put` — and that REPLACES BY NAME on the account.
 *
 * The button said "Replace that map" only when THIS BROWSER held the name, so a map kept on a phone
 * — on the account, not here — was written over by a Keep on a laptop, which then said `Kept "Map".`
 * A blank name is "Map", so two unnamed maps on two devices were enough. And when the account's
 * list had not answered, or had failed, nothing could have warned anybody at all.
 */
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

/** the board holding a map of this browser's, opened and renamed — `local` more kept beside it */
async function onBoard(name: string, local: string[] = []) {
  const { saveMap } = await import('./maps')
  for (const n of ['Here', ...local]) saveMap(doc(n))
  await open()
  fireEvent.click(screen.getByRole('button', { name: /🗺 Here/ }))
  fireEvent.change(screen.getByLabelText('What to call it'), { target: { value: name } })
  await settle()
}

const keepButton = () => screen.getByRole('button', { name: /^⬇/ })
async function pressKeep() {
  fireEvent.click(keepButton())
  await settle()
}
const puts = () => calls.filter((c) => c.fn === 'park_map_put')
const reads = () => calls.filter((c) => c.fn === 'park_map_mine')
const said = () => screen.getByRole('status').textContent
const inThisBrowser = async (name: string) =>
  (await import('./maps')).parkMaps().some((m) => m.name === name)

describe('⬇ Keep, signed in', () => {
  it('says Replace for a name only the account holds, blank being "Map"', async () => {
    mine = [onAccount(['Map'])]
    await onBoard('')
    expect(keepButton().textContent).toMatch(/Replace that map/)
    /* a press on a button that said Replace is the person agreeing to it, and writes as before */
    await pressKeep()
    expect(puts()).toHaveLength(1)
    expect(puts()[0].args).toMatchObject({ p_name: 'Map' })
  })

  it('says Keep for a name nobody holds, in any case', async () => {
    /* the control for the one above: Replace is about the name, not about there being a list */
    mine = [onAccount(['Map'])]
    await onBoard('Faraway')
    expect(keepButton().textContent).toMatch(/Keep the map/)
    fireEvent.change(screen.getByLabelText('What to call it'), { target: { value: 'map ' } })
    expect(keepButton().textContent).toMatch(/Replace that map/)
  })

  it('keeps it in this browser only when the account’s maps could not be checked', async () => {
    mine = [FAILED, FAILED]
    await onBoard('Faraway')
    expect(keepButton().textContent).toMatch(/Keep the map/)
    await pressKeep()
    expect(puts()).toHaveLength(0)
    /* asked at the press, not only at mount */
    expect(reads()).toHaveLength(2)
    expect(await inThisBrowser('Faraway')).toBe(true)
    expect(said()).toMatch(/in this browser only/)
    expect(said()).toMatch(/Couldn’t check the maps on your account/)
  })

  it('asks again at the press, and turns to Replace rather than writing over what it finds', async () => {
    mine = [FAILED, onAccount(['Faraway'])]
    await onBoard('Faraway')
    expect(keepButton().textContent).toMatch(/Keep the map/)
    await pressKeep()
    expect(puts()).toHaveLength(0)
    /* nor here: a copy in this browser would hide the account's from the list that fetches it */
    expect(await inThisBrowser('Faraway')).toBe(false)
    expect(keepButton().textContent).toMatch(/Replace that map/)
    expect(said()).toMatch(/already has a map called "Faraway"/)
    expect(fetchButton('Faraway')).not.toBeNull()
    /* and now that it has said so, Replace does */
    await pressKeep()
    expect(puts()).toHaveLength(1)
    expect(puts()[0].args).toMatchObject({ p_name: 'Faraway' })
  })

  it('writes as before from a button that already said Replace, list or no list', async () => {
    /* the person was told: "Here" is in this browser, so the button says Replace without the
       account's list, and asking again would only stop the write they agreed to */
    mine = [FAILED]
    await onBoard('Here')
    expect(keepButton().textContent).toMatch(/Replace that map/)
    await pressKeep()
    expect(puts()).toHaveLength(1)
    expect(puts()[0].args).toMatchObject({ p_name: 'Here' })
  })

  it('keeps a new name on the account when the second ask answers', async () => {
    /* the control for the two above: the check holds back a write over something, not every write */
    mine = [FAILED, onAccount(['Elsewhere'])]
    await onBoard('Faraway')
    await pressKeep()
    expect(puts()).toHaveLength(1)
    expect(puts()[0].args).toMatchObject({ p_name: 'Faraway' })
    expect(said()).toBe('Kept "Faraway".')
  })

  it('does not write by name while the account’s list is still being read', async () => {
    /* ⚠️ "not asked yet" is not "nothing on your account" — see the same test in the park */
    mine = [PENDING(), onAccount(['Faraway'])]
    await onBoard('Faraway')
    await pressKeep()
    expect(puts()).toHaveLength(0)
    expect(keepButton().textContent).toMatch(/Replace that map/)
  })

  it('knows the account holds what it has just kept there, though this browser is full', async () => {
    /* ⚠️ the list is read once, so it was stale about this page's own write: a map kept to the
       account alone (this browser full) left the button saying Keep for the name it now held */
    mine = [onAccount(['Elsewhere']), onAccount(['Elsewhere', 'Faraway'])]
    await onBoard('Faraway', ['A', 'B', 'C', 'D', 'E', 'F'])
    await pressKeep()
    expect(puts()).toHaveLength(1)
    expect(await inThisBrowser('Faraway')).toBe(false)
    expect(said()).toMatch(/on your account\. This browser is full/)
    expect(keepButton().textContent).toMatch(/Replace that map/)
  })
})
