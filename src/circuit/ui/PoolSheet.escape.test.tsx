// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Pool } from '../types'

/**
 * Escape in the pool sheet's name field (the 22 Dec 2026 client audit).
 *
 * The field stopped every key it was given, and it is where focus starts. The dialog hears Escape
 * on `window`, so a key stopped at the field never arrived: Escape did nothing in a sheet you had
 * just opened, and went on doing nothing until focus was somewhere else. The key is pressed ON
 * the field here, because where it starts is the whole of the bug.
 */

vi.mock('../store', () => ({ circuitStore: { savePool: vi.fn(), deletePool: vi.fn() } }))
/* signed out: no client, so nothing is asked of a server and the sheet is the sandbox's */
vi.mock('../../finance/client', () => ({ getSupabaseClientOrNull: () => null }))
const { PoolSheet } = await import('./PoolSheet')

afterEach(cleanup)

const LUNCH: Pool = { id: 'p1', name: 'Lunch', audience: 'just_me', ownerUserId: null }

describe('Escape in the pool sheet', () => {
  it('closes a new pool from the name field, which is where focus starts', () => {
    const onClose = vi.fn()
    render(<PoolSheet pool={null} meId={null} onClose={onClose} />)
    const name = screen.getByPlaceholderText(/Friday film/)
    expect(document.activeElement).toBe(name)
    fireEvent.keyDown(name, { key: 'Escape' })
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it("closes a pool's settings from the name field too", () => {
    const onClose = vi.fn()
    render(<PoolSheet pool={LUNCH} meId={null} onClose={onClose} />)
    fireEvent.keyDown(screen.getByDisplayValue('Lunch'), { key: 'Escape' })
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('leaves a letter typed in the name alone', () => {
    const onClose = vi.fn()
    render(<PoolSheet pool={null} meId={null} onClose={onClose} />)
    const name = screen.getByPlaceholderText(/Friday film/)
    /* true = nobody prevented it, so the letter is typed */
    expect(fireEvent.keyDown(name, { key: 'a' })).toBe(true)
    expect(onClose).not.toHaveBeenCalled()
  })
})
