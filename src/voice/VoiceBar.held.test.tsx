// @vitest-environment happy-dom
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

/**
 * The real VoiceBar's Call button when it is held, in each kind of room. ⚠️ Its reason used to be
 * "Your Lounge name has not loaded yet" in every room, written when only the Lounge could hold a
 * call; Chat now holds a DM's or a circuit's until your own name has answered (found in review).
 * The session is a stand-in that is in no call.
 */
vi.mock('./useVoiceSession', () => ({
  useVoiceSession: () => ({
    inCall: false,
    joining: false,
    roomId: null,
    error: null,
    warmIce() {},
  }),
}))
vi.mock('./MicSettings', () => ({ MicSettings: () => null }))

const { VoiceBar } = await import('./VoiceBar')
afterEach(cleanup)

const call = () => screen.getByRole('button', { name: /Call/ })

describe('a held Call says why, in the room it is in', () => {
  it('a DM whose name has not answered: your name, not the Lounge', () => {
    render(<VoiceBar roomId="r" roomName="Bo" meId="me-1" myName={null} roomKind="dm" />)
    expect((call() as HTMLButtonElement).disabled).toBe(true)
    expect(call().title).toBe('Your name has not loaded yet')
  })

  it('the Lounge: its own name', () => {
    render(
      <VoiceBar roomId="lg" roomName="The Lounge" meId={null} myName="Moth" roomKind="lounge" />,
    )
    expect(call().title).toBe('Your Lounge name has not loaded yet')
  })

  it('nothing held: the call can go', () => {
    render(<VoiceBar roomId="r" roomName="Bo" meId="me-1" myName="Ada" roomKind="dm" />)
    expect((call() as HTMLButtonElement).disabled).toBe(false)
    expect(call().title).toBe('Start a voice call in Bo')
  })
})
