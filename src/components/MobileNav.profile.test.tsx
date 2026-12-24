// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

/**
 * The phone's launcher when your profile could not be read — found in review: the desktop menu
 * said so, and the phone still dropped "My profile" with nothing said (App.tsx:2796).
 */
vi.mock('../party/whereEveryone', () => ({ occupancy: () => 0, usePartyHere: () => ({}) }))
const { MobileNav } = await import('./MobileNav')
afterEach(cleanup)

const VIEWER = {
  financeOn: true,
  authed: true,
  suspended: false,
  isAdmin: false,
  canFinance: false,
}

function nav(over: Record<string, unknown> = {}) {
  render(
    <MobileNav
      active="home"
      go={() => {}}
      authed
      hasAuth
      viewer={VIEWER}
      onOpenSettings={() => {}}
      onAppearance={() => {}}
      suspended={false}
      {...over}
    />,
  )
  fireEvent.click(screen.getByRole('button', { name: /^Menu|More|Open/ }))
}

describe('the phone launcher', () => {
  it('offers your profile when it is known', () => {
    nav({ onProfile: () => {} })
    expect(screen.getByText(/My profile/)).toBeTruthy()
  })

  it('says your profile could not be read, with Retry, rather than leaving it out', () => {
    const retry = vi.fn()
    nav({ profileFailed: { retry } })
    expect(screen.queryByText(/My profile/)).toBeNull()
    expect(screen.getByText(/Couldn.t load your profile/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    expect(retry).toHaveBeenCalledTimes(1)
  })
})
