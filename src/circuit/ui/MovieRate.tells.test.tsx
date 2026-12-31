// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CircuitState, Movie } from '../types'

/**
 * A rating tells the page beside it (the owner's Ratings notes, 30 Dec 2026).
 *
 * On the canvas a profile stays open next to Ratings, and it read what you had rated when it
 * opened: rate something and it went on saying "no ratings yet". ⚠️ It is told AFTER the write has
 * settled — told before, it asks the server again and is given the old answer.
 */
const DUNE: Movie = { id: 'dune', title: 'Dune', kind: 'movie', ratings: { bo: { score: 80 } } }
const state: CircuitState = { people: [], logs: [], watchlist: [], movies: [DUNE], ratings: [] }
let settleWrite: () => void = () => {}
const write = vi.hoisted(() => ({ save: vi.fn(), del: vi.fn() }))
vi.mock('../store', () => ({
  useCircuit: () => state,
  circuitStore: { getState: () => state, saveRating: write.save, deleteRating: write.del },
}))
vi.mock('../../finance/auth', () => ({ peekPersistedUserId: () => null }))
vi.mock('../../pictures/seen', () => ({ useSeenPicture: () => null }))
vi.mock('../../pictures/useBigPicture', () => ({
  useBigPicture: () => ({ open: () => {}, viewer: null }),
}))
vi.mock('../../pictures/AddPicture', () => ({ AddPicture: () => null }))
vi.mock('../picture', () => ({ setRatingPicture: async () => {} }))
const { MovieRate } = await import('./MovieRate')
const { onRatingsChanged } = await import('../../profile/profileReads')

const told = vi.fn()
let stop: () => void
beforeEach(() => {
  told.mockClear()
  for (const w of [write.save, write.del]) {
    w.mockReset()
    w.mockImplementation(() => new Promise<void>((r) => (settleWrite = r)))
  }
  stop = onRatingsChanged(told)
  render(<MovieRate movie={DUNE} personId="bo" personName="Bo" color="#c33" onClose={() => {}} />)
})
afterEach(() => {
  stop()
  cleanup()
})
const settle = () =>
  act(async () => {
    for (let i = 0; i < 20; i++) await Promise.resolve()
  })
const press = async (name: string) => {
  fireEvent.click(screen.getByRole('button', { name }))
  await settle()
}
const score = (v: string) =>
  fireEvent.change(screen.getByRole('spinbutton', { name: 'Score out of 100' }), {
    target: { value: v },
  })

describe('a rating tells an open profile', () => {
  it('once it is saved, and not before', async () => {
    score('90')
    await press('Save')
    expect(write.save).toHaveBeenCalledTimes(1)
    expect(told).not.toHaveBeenCalled()
    settleWrite()
    await settle()
    expect(told).toHaveBeenCalledTimes(1)
  })

  it('once it is cleared, and not before', async () => {
    score('')
    await press('Save')
    expect(write.del).toHaveBeenCalledTimes(1)
    expect(told).not.toHaveBeenCalled()
    settleWrite()
    await settle()
    expect(told).toHaveBeenCalledTimes(1)
  })

  it('and not when the sheet is only closed', async () => {
    score('90')
    await press('Cancel')
    expect(told).not.toHaveBeenCalled()
  })
})
