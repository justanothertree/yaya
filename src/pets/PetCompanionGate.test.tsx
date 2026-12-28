// @vitest-environment happy-dom
import { act, cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

/** The corner pet is fetched for somebody who has one out, and for nobody else. */

const loaded = vi.hoisted(() => ({ count: 0 }))
vi.mock('./PetCompanion', () => {
  loaded.count++
  return { PetCompanion: () => <div>the pet</div> }
})

const { PetCompanionGate } = await import('./PetCompanionGate')
const { setCompanion } = await import('./companion')

afterEach(() => {
  cleanup()
  act(() => setCompanion({ on: false }))
})

describe('PetCompanionGate', () => {
  it('fetches nothing and shows nothing while no pet is out', async () => {
    const { container } = render(<PetCompanionGate />)
    await act(async () => {})
    expect(container.innerHTML).toBe('')
    expect(loaded.count).toBe(0)
  })

  it('fetches the pet the moment one is put out', async () => {
    render(<PetCompanionGate />)
    act(() => setCompanion({ on: true, name: 'Clawbert' }))
    expect(await screen.findByText('the pet')).toBeTruthy()
    expect(loaded.count).toBe(1)
  })
})
