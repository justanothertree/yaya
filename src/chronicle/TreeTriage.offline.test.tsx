// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

/**
 * The triage when the account does not answer: a refusal and a dropped connection are both said,
 * the thing stays chosen to try again, and the room is never left waiting with every button off.
 */
const ROW = {
  id: 'b1',
  parent: null,
  name: 'Garden',
  description: '',
  keywords: [],
  synonyms: [],
  rootWords: [],
  private: false,
  hidden: false,
  sort: 0,
  colour: null,
  archived: false,
  filed: { activities: 0, goals: 0, routines: 0, notes: 0 },
}

let rpc: (fn: string) => Promise<{ data: unknown; error: unknown }>
vi.mock('../finance/client', () => ({
  getSupabaseClient: () => ({ rpc: (fn: string) => rpc(fn) }),
  getSupabaseClientOrNull: () => null,
}))
vi.mock('../dev/previewMember', () => ({ previewMember: false }))

const { TreeTriage } = await import('./TreeTriage')

const BED = [{ kind: 'routine' as const, id: 'r1', name: 'Weeding', text: 'Weeding', wide: false }]
const mount = () => {
  const changed = vi.fn(async () => {})
  render(<TreeTriage rows={[ROW]} bed={BED} onChanged={changed} />)
  fireEvent.change(screen.getByRole('combobox', { name: 'Where Weeding grows' }), {
    target: { value: 'b1' },
  })
  fireEvent.click(screen.getByRole('button', { name: 'File 1' }))
  return changed
}

afterEach(cleanup)

describe('a filing the account does not take', () => {
  it('a refusal is said, and the choice is kept for another try', async () => {
    rpc = () => Promise.resolve({ data: null, error: { message: 'upstream timeout' } })
    const changed = mount()
    expect((await screen.findByRole('alert')).textContent).toMatch(
      /^Filed 0\. 1 thing could not be: /,
    )
    expect(
      (screen.getByRole('combobox', { name: 'Where Weeding grows' }) as HTMLSelectElement).value,
    ).toBe('b1')
    expect(changed).not.toHaveBeenCalled()
  })

  it('a dropped connection is said too, and the buttons come back', async () => {
    rpc = () => Promise.reject(new TypeError('Failed to fetch'))
    mount()
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toBe(
      'Filed 0. 1 thing could not be: that did not file — check your connection.',
    )
    const file = within(alert.parentElement!).getByRole('button', { name: 'File 1' })
    expect((file as HTMLButtonElement).disabled).toBe(false)
  })
})
