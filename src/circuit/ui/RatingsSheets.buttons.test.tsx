// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CircuitState, Movie, Pool } from '../types'

/**
 * Which button each Ratings sheet points at (the owner's Ratings notes, 30 Dec 2026).
 *
 * A plain `btn` is the site's solid accent fill, and every button in the pool sheet was one: Cancel
 * was as loud as Save, and Delete this pool was Save's own colour at 60%. Only the look is asked
 * about here, by the classes that carry it — index.css says what each draws.
 */
const DUNE: Movie = { id: 'dune', title: 'Dune', kind: 'movie', ratings: {} }
const state: CircuitState = { people: [], logs: [], watchlist: [], movies: [DUNE], ratings: [] }
const deletePool = vi.hoisted(() => vi.fn(async () => undefined))
vi.mock('../store', () => ({
  useCircuit: () => state,
  circuitStore: { getState: () => state, savePool: vi.fn(), deletePool },
}))
vi.mock('../../finance/client', () => ({ getSupabaseClientOrNull: () => null }))
vi.mock('../../finance/auth', () => ({ peekPersistedUserId: () => null }))
vi.mock('../../pictures/seen', () => ({ useSeenPicture: () => null }))
vi.mock('../../pictures/useBigPicture', () => ({
  useBigPicture: () => ({ open: () => {}, viewer: null }),
}))
vi.mock('../../pictures/AddPicture', () => ({ AddPicture: () => null }))
vi.mock('../picture', () => ({ setRatingPicture: async () => {} }))
const { PoolSheet } = await import('./PoolSheet')
const { AddMovie } = await import('./AddMovie')
const { MovieRate } = await import('./MovieRate')
const { Movies } = await import('./Movies')

beforeEach(() => deletePool.mockClear())
afterEach(cleanup)
const LUNCH: Pool = { id: 'p1', name: 'Lunch', audience: 'just_me', ownerUserId: null }
/** how a button is dressed: the filled one is the one the sheet points at */
const look = (name: string | RegExp) => {
  const c = screen.getByRole('button', { name }).classList
  return c.contains('cz-danger')
    ? 'solid red'
    : c.contains('btn-ghost')
      ? c.contains('is-danger')
        ? 'quiet red'
        : 'quiet'
      : 'filled'
}

describe('the button each Ratings sheet points at', () => {
  it('is Save in a pool’s settings, with Cancel quiet and Delete red', () => {
    render(<PoolSheet pool={LUNCH} meId={null} onClose={() => {}} />)
    expect([look('Save'), look('Cancel'), look('Delete this pool')]).toEqual([
      'filled',
      'quiet',
      'quiet red',
    ])
  })

  it('is the delete once it is asking, and the first press deletes nothing', () => {
    render(<PoolSheet pool={LUNCH} meId={null} onClose={() => {}} />)
    fireEvent.click(screen.getByRole('button', { name: 'Delete this pool' }))
    expect(deletePool).not.toHaveBeenCalled()
    expect([look(/Delete “Lunch” and everything in it/), look('Keep it')]).toEqual([
      'solid red',
      'quiet',
    ])
    fireEvent.click(screen.getByRole('button', { name: /Delete “Lunch” and everything in it/ }))
    expect(deletePool).toHaveBeenCalledWith('p1')
  })

  /* it was filled beside a red Remove, so the box had two buttons asking to be pressed */
  it('is Remove when taking a review off the board, with the way back quiet', () => {
    render(<Movies />)
    fireEvent.click(screen.getByRole('button', { name: 'Remove Dune' }))
    expect([look('Remove'), look('Keep it')]).toEqual(['filled', 'quiet'])
  })

  it('is Add when adding a review', () => {
    render(<AddMovie onClose={() => {}} viewGroup="" />)
    expect([look('Add'), look('Cancel')]).toEqual(['filled', 'quiet'])
  })

  it('is Save on the rating sheet', () => {
    render(<MovieRate movie={DUNE} personId="bo" personName="Bo" color="#c33" onClose={() => {}} />)
    expect([look('Save'), look('Cancel')]).toEqual(['filled', 'quiet'])
  })
})
