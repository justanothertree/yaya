// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Kept, Used } from './cloud'

/**
 * The gallery when its list did not come back — rendered, from the function's answer down.
 *
 * ⚠️ AN EMPTY LIST IS AN ANSWER, AND A FAILURE WAS BEING GIVEN ONE. `myPictures` returned
 * `{ pictures: [] }` when the whole `view` call failed, so one dropped connection drew "Nothing
 * kept yet. Choose a picture and it appears here." over an account full of pictures (found in
 * PR 521's review). `seenPictures`, beside it, had already learned this; the room's own list had
 * not. The edge function is the stand-in here and both halves are real: what `cloud.ts` makes of
 * the answer, and what the room draws from that.
 */
type Answer = { data: unknown; error: unknown }
const refused: Answer = { data: null, error: { message: 'Failed to send a request' } }
const listOf = (pictures: Kept[], used: Used | null): Answer => ({
  data: { pictures, used },
  error: null,
})

/* nothing here is a default: a described picture, in use, of a size that is not square */
const DAWN: Kept = {
  id: 'pic-dawn',
  w: 1024,
  h: 1280,
  alt: 'Dawn over the lake',
  bytes: 412_000,
  created_at: '2026-12-01T09:00:00Z',
  url: 'https://stand-in/dawn',
  thumbUrl: 'https://stand-in/dawn-t',
  in_ratings: 2,
  in_logs: 0,
  in_sittings: 1,
}
const DUSK: Kept = {
  ...DAWN,
  id: 'pic-dusk',
  alt: 'Dusk from the pier',
  in_ratings: 0,
  in_sittings: 0,
}
const USED: Used = { count: 3, ready: 2, bytes: 5_000_000 }

/* what `view` answers, in order; the last one goes on answering */
let views: Answer[] = []
const asked: string[] = []
const fake = {
  functions: {
    invoke: (_fn: string, opts: { body: { op: string } }) => {
      asked.push(opts.body.op)
      return Promise.resolve(views.length > 1 ? views.shift()! : views[0])
    },
  },
}
vi.mock('../finance/client', () => ({ getSupabaseClient: () => fake }))
/* the picker, as the one thing the room needs of it here: something that says "one was kept" */
vi.mock('./AddPicture', () => ({
  AddPicture: ({ onKept }: { onKept: () => Promise<void> }) => (
    <button onClick={() => void onKept()}>a picture was kept</button>
  ),
}))

const { Pictures } = await import('./Pictures')

beforeEach(() => {
  views = []
  asked.length = 0
})
afterEach(cleanup)

const notice = () => screen.queryByText(/Couldn’t load your pictures/)
const emptyRoom = () => screen.queryByText(/Nothing kept yet/)

describe('the gallery, when its list did not come back', () => {
  it('says it could not load, with Retry — never an empty room — and Retry draws the list', async () => {
    views = [refused, listOf([DAWN], USED)]
    render(<Pictures authed />)
    expect((await screen.findByRole('alert')).textContent).toMatch(/Couldn’t load your pictures/)
    expect(emptyRoom()).toBeNull()
    expect(screen.queryByText('Loading…')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    expect(await screen.findByRole('button', { name: 'Look at Dawn over the lake' })).toBeTruthy()
    expect(notice()).toBeNull()
    expect(screen.getByText('Used in: 2 ratings · 1 sitting')).toBeTruthy()
    expect(document.querySelector('.pics-used')!.textContent).toMatch(/^3 of 500 · /)
    expect(asked).toEqual(['view', 'view'])
  })

  it('does not take a 200 that is not the list for an empty room either', async () => {
    views = [{ data: { ok: true }, error: null }]
    render(<Pictures authed />)
    expect(await screen.findByRole('alert')).toBeTruthy()
    expect(notice()).toBeTruthy()
    expect(emptyRoom()).toBeNull()
  })

  it('still says nothing is kept yet when the account answered with none', async () => {
    views = [listOf([], { count: 0, ready: 0, bytes: 0 })]
    render(<Pictures authed />)
    expect(await screen.findByText(/Nothing kept yet/)).toBeTruthy()
    expect(notice()).toBeNull()
  })

  /* ⚠️ load() runs again after every keep and every delete, so this is the failure a person is
     most likely to meet: the room was right, one more picture went up, and the reload dropped */
  it('keeps what is drawn when a later load fails, and says so', async () => {
    views = [listOf([DAWN], USED), refused, listOf([DUSK, DAWN], { ...USED, count: 4, ready: 4 })]
    render(<Pictures authed />)
    await screen.findByRole('button', { name: 'Look at Dawn over the lake' })
    expect(notice()).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'a picture was kept' }))
    expect(await screen.findByRole('alert')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Look at Dawn over the lake' })).toBeTruthy()
    expect(emptyRoom()).toBeNull()
    expect(document.querySelector('.pics-used')!.textContent).toMatch(/^3 of 500 · /)

    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    expect(await screen.findByRole('button', { name: 'Look at Dusk from the pier' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Look at Dawn over the lake' })).toBeTruthy()
    expect(notice()).toBeNull()
    expect(document.querySelector('.pics-used')!.textContent).toMatch(/^4 of 500 · /)
  })
})
