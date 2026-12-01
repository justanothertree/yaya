// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { DEMO_PORTFOLIO } from '../finance/demoPortfolio'

/**
 * The Investments page when the admin check fails and is retried — found in review: the Retry
 * re-ran the whole page load, so a member's portfolio read failing on that retry replaced the
 * portfolio already on screen with an error card that has no Retry. The Retry asks the admin
 * question again, and only that.
 */
const fetchMyPortfolio = vi.fn()
const checkIsAdmin = vi.fn()
vi.mock('../finance/portfolio', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../finance/portfolio')>()),
  fetchMyPortfolio: () => fetchMyPortfolio(),
  checkIsAdmin: () => checkIsAdmin(),
}))
vi.mock('../finance/timeline', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../finance/timeline')>()),
  fetchMyTimeline: async () => {
    throw new Error('not in this test')
  },
}))
vi.mock('./PortfolioChart', () => ({ PortfolioChart: () => null }))
vi.mock('./TaxView', () => ({ TaxView: () => null }))

const { Investments } = await import('./Investments')
const settle = () =>
  act(async () => {
    for (let i = 0; i < 20; i++) await Promise.resolve()
  })
afterEach(cleanup)

describe('a failed admin check, retried', () => {
  it('asks the admin question again and nothing else, so the portfolio stays', async () => {
    fetchMyPortfolio.mockReset()
    checkIsAdmin.mockReset()
    fetchMyPortfolio
      .mockResolvedValueOnce(DEMO_PORTFOLIO)
      .mockRejectedValue(new Error('a second read that fails'))
    checkIsAdmin
      .mockResolvedValueOnce({ ok: false, why: 'upstream timeout', transient: true })
      .mockResolvedValue({ ok: true, data: false })
    render(<Investments />)
    await settle()
    expect(screen.getByText(/Couldn.t load part of this page/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    await settle()
    expect(fetchMyPortfolio).toHaveBeenCalledTimes(1)
    expect(screen.queryByText(/a second read that fails/)).toBeNull()
    expect(screen.queryByText(/Couldn.t load part of this page/)).toBeNull()
  })
})
