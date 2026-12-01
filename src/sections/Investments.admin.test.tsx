// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { StrictMode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEMO_PORTFOLIO } from '../finance/demoPortfolio'

/**
 * The Investments page when the admin check fails and is retried — found in review: the Retry
 * re-ran the whole page load, so a member's portfolio read failing on that retry replaced the
 * portfolio already on screen with an error card that has no Retry. The Retry asks the admin
 * question again, and only that — and its answer belongs to the load it was asked in.
 */
const fetchMyPortfolio = vi.fn()
const checkIsAdmin = vi.fn()
const fetchAllPortfolios = vi.fn()
const fetchMembers = vi.fn()
vi.mock('../finance/portfolio', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../finance/portfolio')>()),
  fetchMyPortfolio: () => fetchMyPortfolio(),
  checkIsAdmin: () => checkIsAdmin(),
  fetchAllPortfolios: () => fetchAllPortfolios(),
  fetchMembers: () => fetchMembers(),
}))
vi.mock('../finance/timeline', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../finance/timeline')>()),
  fetchMyTimeline: async () => {
    throw new Error('not in this test')
  },
  fetchFundTimeline: async () => {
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
const FAILED = { ok: false, why: 'upstream timeout', transient: true } as const
const notice = () => screen.queryByText(/Couldn.t load part of this page/)

beforeEach(() => {
  fetchMyPortfolio.mockReset().mockResolvedValue(DEMO_PORTFOLIO)
  checkIsAdmin.mockReset()
  fetchAllPortfolios.mockReset().mockResolvedValue([])
  fetchMembers.mockReset().mockResolvedValue([])
})
afterEach(cleanup)

describe('a failed admin check, retried', () => {
  it('asks the admin question again and nothing else, so the portfolio stays', async () => {
    fetchMyPortfolio
      .mockReset()
      .mockResolvedValueOnce(DEMO_PORTFOLIO)
      .mockRejectedValue(new Error('a second read that fails'))
    checkIsAdmin.mockResolvedValueOnce(FAILED).mockResolvedValue({ ok: true, data: false })
    render(<Investments />)
    await settle()
    expect(notice()).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    await settle()
    expect(fetchMyPortfolio).toHaveBeenCalledTimes(1)
    expect(screen.queryByText(/a second read that fails/)).toBeNull()
    expect(notice()).toBeNull()
  })

  /* the app runs under StrictMode, whose dev mount runs every cleanup once before the real mount:
     a "still on screen" flag that is only ever cleared stays false for good, and the Retry hung
     on "Retrying…" with its answer thrown away (found in review) */
  it('lands under StrictMode', async () => {
    checkIsAdmin
      .mockResolvedValueOnce(FAILED)
      .mockResolvedValueOnce(FAILED)
      .mockResolvedValue({ ok: true, data: false })
    render(
      <StrictMode>
        <Investments />
      </StrictMode>,
    )
    await settle()
    expect(notice()).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    await settle()
    expect(screen.queryByRole('button', { name: 'Retrying…' })).toBeNull()
    expect(notice()).toBeNull()
  })
})

/* signing out keeps this same component and flips `demo`, so whatever the signed-in load knew
   about the admin question carried over onto the signed-out sample page (found in review) */
describe('signing out on this page', () => {
  it('does not carry the failure notice onto the sample page', async () => {
    checkIsAdmin.mockResolvedValue(FAILED)
    const { rerender } = render(<Investments />)
    await settle()
    expect(notice()).toBeTruthy()
    rerender(<Investments demo />)
    await settle()
    expect(notice()).toBeNull()
  })

  it('drops a Retry that answers after it', async () => {
    let answer: (v: unknown) => void = () => undefined
    checkIsAdmin.mockResolvedValueOnce(FAILED).mockReturnValueOnce(new Promise((r) => (answer = r)))
    const { rerender } = render(<Investments />)
    await settle()
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    await settle()
    rerender(<Investments demo />)
    await settle()
    answer({ ok: true, data: true })
    await settle()
    expect(screen.queryByRole('button', { name: /All accounts/ })).toBeNull()
    expect(fetchAllPortfolios).not.toHaveBeenCalled()
  })

  it('takes the admin’s fund view with it', async () => {
    checkIsAdmin.mockResolvedValue({ ok: true, data: true })
    const { rerender } = render(<Investments />)
    await settle()
    fireEvent.click(screen.getByRole('button', { name: /All accounts/ }))
    rerender(<Investments demo />)
    await settle()
    expect(screen.queryByRole('button', { name: /All accounts/ })).toBeNull()
    expect(screen.getByText(/A sample of the dollar-a-day fund/)).toBeTruthy()
    /* the sample's own body, not the fund view it was left on */
    expect(screen.queryByText(/Loading all accounts/)).toBeNull()
  })
})
