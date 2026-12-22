// @vitest-environment happy-dom
import { act, cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

/**
 * The call dock is fetched when a call starts, and the one thing it did before any call — setting
 * the volume chosen last time — still happens at boot.
 */

const session = vi.hoisted(() => ({ inCall: false, setMaster: vi.fn(), loaded: 0 }))
vi.mock('./useVoiceSession', () => ({ useVoiceSession: () => ({ inCall: session.inCall }) }))
vi.mock('./voiceSession', () => ({ voiceSession: { setMaster: session.setMaster } }))
vi.mock('./CallDock', () => {
  session.loaded++
  return {
    CallDock: ({ isAdmin }: { isAdmin?: boolean }) => (
      <div>dock{isAdmin ? ' for an admin' : ''}</div>
    ),
  }
})

const { CallDockGate } = await import('./CallDockGate')

afterEach(() => {
  cleanup()
  session.inCall = false
  session.setMaster.mockClear()
  localStorage.clear()
})

describe('CallDockGate', () => {
  it('sets the volume left last time at boot, and fetches no dock without a call', async () => {
    localStorage.setItem('voice.volume.v1', '0.3')
    const { container } = render(<CallDockGate />)
    expect(session.setMaster).toHaveBeenCalledWith(0.3)
    /* ⚠️ wait for the fetch a wrong gate would start: the moment after render a lazy dock is
       suspended and draws nothing too, so an immediate look cannot tell the two apart */
    await act(async () => {
      await new Promise((r) => setTimeout(r, 30))
    })
    expect(container.innerHTML).toBe('')
    expect(session.loaded).toBe(0)
  })

  it('fetches and shows the dock once there is a call', async () => {
    session.inCall = true
    render(<CallDockGate isAdmin />)
    await act(async () => {})
    expect(await screen.findByText('dock for an admin')).toBeTruthy()
  })
})
