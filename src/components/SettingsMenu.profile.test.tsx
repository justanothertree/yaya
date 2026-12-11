// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { SettingsMenu } from './SettingsMenu'

/**
 * The account menu when your profile could not be read. App caught that failure as "not a member
 * yet", so "My profile" simply was not there and nothing said why (Supabase failure audit,
 * App.tsx:808). The menu now says so where the entry would be.
 */
afterEach(cleanup)

function menu(over: Partial<Parameters<typeof SettingsMenu>[0]> = {}) {
  return render(
    <SettingsMenu
      theme="light"
      onTheme={() => {}}
      uiScale={1}
      onScale={() => {}}
      canvasOpen={false}
      onToggleCanvas={() => {}}
      canvasCapable={false}
      desktop
      motionOff={false}
      motionBySystem={false}
      onToggleMotion={() => {}}
      customPalette={false}
      authed
      isAdmin={false}
      name="Ada L"
      email="ada@example.test"
      elsewhere={[]}
      onGo={() => {}}
      onAppearance={() => {}}
      onReportBug={() => {}}
      open
      onOpenChange={() => {}}
      onSignIn={() => {}}
      onSignOut={() => {}}
      {...over}
    />,
  )
}

describe('the account menu', () => {
  it('offers your profile when it is known', () => {
    menu({ onProfile: () => {} })
    expect(screen.getByText(/My profile/)).toBeTruthy()
  })

  it('says your profile could not be read, with Retry, rather than leaving the entry out', () => {
    const retry = vi.fn()
    menu({ profileFailed: { retry } })
    expect(screen.queryByText(/My profile/)).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    expect(retry).toHaveBeenCalledTimes(1)
    expect(screen.getByText(/Couldn.t load your profile/)).toBeTruthy()
  })
})
