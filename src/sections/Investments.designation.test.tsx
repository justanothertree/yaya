// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEMO_PORTFOLIO } from '../finance/demoPortfolio'
import type { Position } from '../finance/portfolio'

/**
 * A holding's Family / Personal button on the Trades tab, as an admin sees it.
 *
 * It said only "👨‍👩‍👧 Family" or "🔒 Personal", which reads as a label, and what pressing it did —
 * which side it moves the symbol to — lived in a `title`, which a phone never shows (decided
 * 4 Dec 2026: the button says what pressing does). The tab needs an admin session, so in the
 * Browser pane its positions table is always empty; this renders it with two holdings instead.
 */
const fetchPositions = vi.fn()
vi.mock('../finance/portfolio', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../finance/portfolio')>()),
  fetchMyPortfolio: async () => DEMO_PORTFOLIO,
  checkIsAdmin: async () => ({ ok: true, data: true }),
  fetchAllPortfolios: async () => [],
  fetchMembers: async () => [],
  fetchMyTrades: async () => [],
  fetchMyAllocations: async () => [],
  fetchPositions: () => fetchPositions(),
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

/* every field off its default, so the row draws as a real one would */
const SPCE: Position = {
  symbol: 'SPCE',
  platform: 'cashapp',
  assetType: 'stock',
  units: 120.5,
  dollars: 900.25,
  trades: 40,
  price: 3.2,
  value: 385.6,
  isFamily: true,
  familyRows: 6006,
  familyUnits: 118.9,
  familyValue: 380.48,
}
const WEN: Position = {
  symbol: 'WEN',
  platform: 'robinhood',
  assetType: 'stock',
  units: 7.25,
  dollars: 110.5,
  trades: 3,
  price: 15.1,
  value: 109.475,
  isFamily: false,
  familyRows: 2,
  familyUnits: 0.5,
  familyValue: 7.55,
}

beforeEach(() => {
  fetchPositions.mockReset().mockResolvedValue([SPCE, WEN])
})
afterEach(cleanup)

async function openTrades() {
  render(<Investments />)
  await settle()
  fireEvent.click(screen.getByRole('button', { name: 'Trades' }))
  await settle()
}
/** the button on a holding's own row — found by the row's symbol, never by its words */
const sideOf = (symbol: string) => {
  const row = screen.getByText(symbol, { selector: 'span' }).parentElement as HTMLElement
  const [button] = within(row)
    .getAllByRole('button')
    .filter((b) => b.getAttribute('aria-expanded') !== null && !/✏️|✕/.test(b.textContent ?? ''))
  return button
}

describe('a holding’s Family / Personal button', () => {
  it('says the side the holding is on, and the side pressing moves it to', async () => {
    await openTrades()
    expect(sideOf('SPCE').textContent).toBe('👨‍👩‍👧 Family · Mark personal')
    expect(sideOf('WEN').textContent).toBe('🔒 Personal · Mark family')
  })

  /* found by the words on its face, and held to the question the press actually opens — so a
     face that promised the wrong direction could not pass */
  it('does what its face says: Mark personal takes it back, Mark family gives it', async () => {
    await openTrades()
    fireEvent.click(screen.getByRole('button', { name: /Mark personal$/ }))
    await settle()
    expect(
      screen.getByRole('group', { name: 'Take SPCE on Cash App back from the family?' }),
    ).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /Mark family$/ }))
    await settle()
    expect(screen.getByRole('group', { name: 'Give WEN on Robinhood to the family?' })).toBeTruthy()
  })
})
