// @vitest-environment happy-dom
import { act, cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { showToast } from '../toast'
import { Toast } from './Toast'

afterEach(cleanup)

const LONG = 'Not saved — the database refused it. That is a bug here, not something you did.'

describe('Toast', () => {
  it('says a message once when two rooms each mount one', () => {
    /* the canvas on a desktop keeps Circuit mounted on every page, beside the room you are in */
    render(
      <>
        <Toast />
        <Toast />
      </>,
    )
    act(() => showToast('Logged'))
    expect(screen.getAllByRole('status')).toHaveLength(1)
    expect(screen.getAllByText('Logged')).toHaveLength(1)
  })

  it('hands over to the next room when the one showing it leaves', () => {
    const first = render(<Toast />)
    render(<Toast />)
    first.unmount()
    act(() => showToast('Undone'))
    expect(screen.getAllByText('Undone')).toHaveLength(1)
  })

  it('draws outside any canvas window, at the bottom of the page', () => {
    render(
      <div style={{ transform: 'translate(10px, 10px)' }} data-testid="window">
        <Toast />
      </div>,
    )
    act(() => showToast('Logged'))
    expect(screen.getByTestId('window').contains(screen.getByRole('status'))).toBe(false)
  })

  it('lets a long message wrap inside the screen instead of running off both ends', () => {
    render(<Toast />)
    act(() => showToast(LONG))
    const pill = screen.getByText(LONG)
    const region = screen.getByRole('status')
    /* happy-dom does no layout, so this asks for the rules that keep it inside: a pill that may
       wrap and is no wider than its box, in a box inset from both edges rather than centred on
       `left: 50%` and translated by half its own width */
    expect(pill.style.whiteSpace).not.toBe('nowrap')
    expect(pill.style.maxWidth).toBe('100%')
    expect(region.style.transform).toBe('')
    expect([region.style.left, region.style.right]).toEqual(['1rem', '1rem'])
  })
})
