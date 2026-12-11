// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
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
/* ⚠️ BY OP, because a `remove` answered out of `views` would eat the reload's answer: this is
   what the function's own `remove` branch sends back when the row is gone */
const removed: Answer = { data: { ok: true, orphaned: false }, error: null }
const asked: string[] = []
const fake = {
  functions: {
    invoke: (_fn: string, opts: { body: { op: string } }) => {
      asked.push(opts.body.op)
      if (opts.body.op === 'remove') return Promise.resolve(removed)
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

  /* the one case where keeping the stale list is wrong: it was empty, and the keep that just
     went up is the proof that it is not any more */
  it('does not say nothing is kept when the reload after a first keep fails', async () => {
    views = [listOf([], { count: 0, ready: 0, bytes: 0 }), refused, listOf([DAWN], USED)]
    render(<Pictures authed />)
    await screen.findByText(/Nothing kept yet/)

    fireEvent.click(screen.getByRole('button', { name: 'a picture was kept' }))
    expect((await screen.findByRole('alert')).textContent).toMatch(/Couldn’t load your pictures/)
    expect(emptyRoom()).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    expect(await screen.findByRole('button', { name: 'Look at Dawn over the lake' })).toBeTruthy()
    expect(notice()).toBeNull()
    expect(emptyRoom()).toBeNull()
  })

  /* the mirror of the keep: the delete went through, so the stale list is wrong the other way,
     and a ✕ left on it would ask to remove an id the account no longer has */
  it('does not draw a picture the account just deleted when the reload after it fails', async () => {
    views = [
      listOf([DUSK, DAWN], USED),
      refused,
      listOf([DAWN], { count: 1, ready: 1, bytes: 412_000 }),
    ]
    render(<Pictures authed />)
    await screen.findByRole('button', { name: 'Look at Dusk from the pier' })

    /* DUSK is in nothing, so one press deletes it with no confirm step */
    fireEvent.click(screen.getByRole('button', { name: 'Delete Dusk from the pier' }))
    expect((await screen.findByRole('alert')).textContent).toMatch(/Couldn’t load your pictures/)
    expect(screen.queryByRole('button', { name: 'Look at Dusk from the pier' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Delete Dusk from the pier' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Look at Dawn over the lake' })).toBeTruthy()
    expect(asked).toEqual(['view', 'remove', 'view'])

    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    await waitFor(() => expect(notice()).toBeNull())
    expect(document.querySelector('.pics-used')!.textContent).toMatch(/^1 of 500 · /)
    expect(screen.queryByRole('button', { name: 'Look at Dusk from the pier' })).toBeNull()
  })

  it('does not draw the last picture, nor an empty room, when the reload after deleting it fails', async () => {
    views = [listOf([DUSK], { count: 1, ready: 1, bytes: 412_000 }), refused]
    render(<Pictures authed />)
    await screen.findByRole('button', { name: 'Look at Dusk from the pier' })

    fireEvent.click(screen.getByRole('button', { name: 'Delete Dusk from the pier' }))
    expect((await screen.findByRole('alert')).textContent).toMatch(/Couldn’t load your pictures/)
    expect(screen.queryByRole('button', { name: 'Look at Dusk from the pier' })).toBeNull()
    expect(emptyRoom()).toBeNull()
    expect(document.querySelector('.pics-used')).toBeNull()
    expect(asked).toEqual(['view', 'remove', 'view'])
  })
})
