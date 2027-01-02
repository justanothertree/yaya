// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CircuitAdapter } from '../adapter'
import type { CircuitState, Rating } from '../types'
import { subscribeToast } from '../toast'

/**
 * The rating dialog over the real store: what is left on the page, and what is said, after Save.
 *
 * ⚠️ A RATING AND ITS PHOTO ARE TWO WRITES, AND THE PAGE HAS ONE TOAST. Both refused, the photo's
 * message took the place of the real one within ten milliseconds: the score and the review were lost,
 * and what was left on screen was a sentence about a photo.
 */
const ME = 'acct-bo'
const ID = `dune::${ME}`
const FULL: Rating = {
  id: ID,
  movieId: 'dune',
  userId: ME,
  score: 97,
  icons: ['fire'],
  review: { tags: ['banger'], note: 'twice in a week' },
  picture: 'pic-1',
}
const server = { rating: undefined as Rating | undefined, refuses: false }
const sent: string[] = []
const hang = vi.hoisted(() => ({
  call: (async () => null) as (picture: string | null) => Promise<{ why: string } | null>,
}))
vi.mock('../../finance/auth', async (real) => ({
  ...(await real<typeof import('../../finance/auth')>()),
  peekPersistedUserId: () => ME,
}))
vi.mock('../../pictures/seen', () => ({ useSeenPicture: () => null }))
vi.mock('../../pictures/useBigPicture', () => ({
  useBigPicture: () => ({ open: () => {}, viewer: null }),
}))
vi.mock('../../pictures/AddPicture', () => ({
  AddPicture: ({ onKept }: { onKept: (k: { id: string }) => void }) => (
    <button onClick={() => onKept({ id: 'pic-9' })}>a photo lands</button>
  ),
}))
vi.mock('../picture', () => ({
  setRatingPicture: (_movie: string, picture: string | null) => hang.call(picture),
}))
const { circuitStore } = await import('../store')
const { MovieRate } = await import('./MovieRate')
const { useMoviesWithRatings } = await import('./movieMeta')

const ended = () => Object.assign(new Error('JWT expired'), { code: 'PGRST301' })
const board = (): CircuitState => ({
  people: [],
  logs: [],
  watchlist: [],
  movies: [{ id: 'dune', title: 'Dune', kind: 'movie', ratings: {}, groupId: null, createdBy: ME }],
  ratings: server.rating ? [structuredClone(server.rating)] : [],
})
const adapter = (): CircuitAdapter =>
  ({
    load: async () => board(),
    subscribe: () => () => undefined,
    /* as the real one: everything but the photo, which it never sends */
    saveRating: async (r: Rating) => {
      sent.push(`rating ${r.score}`)
      if (server.refuses) throw ended()
      server.rating = { ...r, picture: server.rating?.picture ?? null }
    },
    deleteRating: async () => void (server.rating = undefined),
  }) as unknown as CircuitAdapter

const settle = () =>
  act(async () => {
    for (let i = 0; i < 30; i++) await Promise.resolve()
  })
function Sheet() {
  const movie = useMoviesWithRatings()[0]
  return <MovieRate movie={movie} personId={ME} personName="Bo" color="#c33" onClose={cleanup} />
}
const open = async (rating?: Rating) => {
  server.rating = rating
  await circuitStore.init(adapter())
  again()
}
const again = () => void render(<Sheet />)
const press = async (name: string | RegExp) => {
  fireEvent.click(screen.getByRole('button', { name }))
  await settle()
}
const fold = () => screen.getByRole('button', { name: /^Add more/ }).textContent

const toasts: string[] = []
let hush: () => void
beforeEach(() => {
  server.refuses = false
  sent.length = toasts.length = 0
  hang.call = async (picture) => {
    sent.push(`photo ${picture}`)
    if (server.refuses) return { why: 'JWT expired' }
    if (!server.rating) return { why: 'no such rating' }
    server.rating = { ...server.rating, picture }
    return null
  }
  hush = subscribeToast((m) => toasts.push(m))
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
})
afterEach(() => {
  hush()
  cleanup()
  vi.restoreAllMocks()
})

describe('a save that was refused', () => {
  it('leaves the reason on the page, and does not go on to the photo', async () => {
    await open(FULL)
    fireEvent.click(screen.getByRole('radio', { name: '2 out of 10' }))
    await press(/^Add more/)
    await press('Remove')
    server.refuses = true
    await press('Save')
    expect(sent).toEqual(['rating 20'])
    expect(toasts).toEqual(['Not saved — your session has ended. Sign in again.'])
    expect(circuitStore.getState().ratings?.[0]).toMatchObject({ score: 97, picture: 'pic-1' })
  })

  it('says the same of a first rating with a photo', async () => {
    await open()
    fireEvent.click(screen.getByRole('radio', { name: '9 out of 10' }))
    await press(/^Add more/)
    await press('a photo lands')
    server.refuses = true
    await press('Save')
    expect(sent).toEqual(['rating 90'])
    expect(toasts).toEqual(['Not saved — your session has ended. Sign in again.'])
  })
})

describe('opened again after Save', () => {
  it('has everything it had, its photo among them', async () => {
    await open(FULL)
    expect(fold()).toContain('4 added')
    await press('Save')
    expect(sent).toEqual(['rating 97'])
    again()
    expect(fold()).toContain('4 added')
    await press(/^Add more/)
    expect(screen.getByRole('button', { name: 'Remove' })).toBeTruthy()
  })

  it('has the photo that was just added, and not one that was just taken off', async () => {
    await open({ ...FULL, picture: null })
    await press(/^Add more/)
    await press('a photo lands')
    await press('Save')
    expect(sent).toEqual(['rating 97', 'photo pic-9'])
    again()
    expect(fold()).toContain('4 added')
    await press(/^Add more/)
    await press('Remove')
    await press('Save')
    expect(sent.slice(2)).toEqual(['rating 97', 'photo null'])
    again()
    expect(fold()).toContain('3 added')
    expect(toasts).toEqual([])
  })
})
