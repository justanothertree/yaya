// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { paintSession } from '../draw/session'
import type { Stroke } from '../draw/strokes'

/**
 * The morph studio inside the paint room: how you get there, what the room does while you are
 * there, and that you come back to exactly the drawing you left.
 */

/* the map maker asks on mount whether anybody is signed in, and a test has no Supabase to ask */
vi.mock('../finance/client', () => ({
  getSupabaseClient: () => ({
    rpc: () => Promise.resolve({ data: [], error: null }),
    auth: { getSession: () => Promise.resolve({ data: { session: null }, error: null }) },
  }),
  getSupabaseClientOrNull: () => null,
}))

const { PaintRoom } = await import('./PaintRoom')

const VISITOR = { financeOn: true, authed: false, suspended: false }
const settle = () => new Promise((r) => setTimeout(r, 30))

const s = (f: number | undefined, x: number): Stroke => ({
  t: 'brush',
  c: '#336699',
  a: 1,
  w: 0.03,
  p: [x, 0.2, x + 0.1, 0.4],
  ...(f === undefined ? {} : { f }),
})

afterEach(() => {
  cleanup()
  paintSession.keep({ strokes: [], bg: null, hidden: [], layerNames: [] })
})

describe('〰 Morph in the paint room', () => {
  it('opens on your frames, puts the board and tools away, and gives them back', async () => {
    paintSession.keep({
      strokes: [s(undefined, 0.8), s(0, 0.1), s(1, 0.3)],
      bg: null,
      hidden: [],
      layerNames: [],
    })
    const { container } = render(<PaintRoom viewer={VISITOR} />)
    const open = screen.getByRole('button', { name: '〰 Morph' })
    fireEvent.click(open)

    expect(screen.getByRole('region', { name: 'Morph' })).toBeTruthy()
    expect((screen.getByRole('combobox', { name: /Morph/ }) as HTMLSelectElement).value).toBe(
      'frames',
    )
    expect(container.querySelector('.paint-wrap')?.classList.contains('is-morphing')).toBe(true)
    expect(container.querySelector('.paint-board')?.classList.contains('is-away')).toBe(true)

    fireEvent.click(screen.getByRole('button', { name: '← Back to drawing' }))
    await act(settle)
    expect(screen.queryByRole('region', { name: 'Morph' })).toBeNull()
    expect(container.querySelector('.paint-wrap')?.classList.contains('is-morphing')).toBe(false)
    expect(container.querySelector('.paint-board')?.classList.contains('is-away')).toBe(false)
    /* and the keyboard is back where it left off */
    expect(document.activeElement).toBe(screen.getByRole('button', { name: '〰 Morph' }))
  })

  it('leaves the drawing exactly as it was', async () => {
    const strokes = [s(undefined, 0.8), s(0, 0.1), s(1, 0.3)]
    paintSession.keep({ strokes, bg: '#fafafa', hidden: [], layerNames: [] })
    render(<PaintRoom viewer={VISITOR} />)
    const before = JSON.stringify(paintSession.restore()?.strokes)
    fireEvent.click(screen.getByRole('button', { name: '〰 Morph' }))
    fireEvent.click(screen.getByRole('button', { name: '↔ Ping-pong' }))
    fireEvent.change(screen.getByRole('slider', { name: 'Picture' }), { target: { value: '5' } })
    fireEvent.click(screen.getByRole('button', { name: '← Back to drawing' }))
    await act(settle)
    expect(JSON.stringify(paintSession.restore()?.strokes)).toBe(before)
  })

  it('does not let Ctrl+Z undo a drawing nobody can see while it is open', async () => {
    paintSession.keep({
      strokes: [s(undefined, 0.8), s(0, 0.1)],
      bg: null,
      hidden: [],
      layerNames: [],
    })
    render(<PaintRoom viewer={VISITOR} />)
    fireEvent.click(screen.getByRole('button', { name: '✕ Clear' }))
    fireEvent.click(screen.getByRole('button', { name: 'Clear it' }))
    await act(settle)
    expect(paintSession.restore()?.strokes.length ?? 0).toBe(0)

    fireEvent.click(screen.getByRole('button', { name: '〰 Morph' }))
    fireEvent.keyDown(window, { key: 'z', ctrlKey: true })
    await act(settle)
    expect(paintSession.restore()?.strokes.length ?? 0).toBe(0)

    fireEvent.click(screen.getByRole('button', { name: '← Back to drawing' }))
    await act(settle)
    /* the control: with the studio closed the same keys do undo the clear */
    fireEvent.keyDown(window, { key: 'z', ctrlKey: true })
    await act(settle)
    expect(paintSession.restore()?.strokes.length).toBe(2)
  })

  it('closes the Download panel when it opens, rather than stacking under it', async () => {
    paintSession.keep({
      strokes: [s(0, 0.1), s(1, 0.3)],
      bg: null,
      hidden: [],
      layerNames: [],
    })
    const { container } = render(<PaintRoom viewer={VISITOR} />)
    fireEvent.click(screen.getByRole('button', { name: /Download/ }))
    expect(container.querySelector('.paint-save-head')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '〰 Morph' }))
    expect(screen.getByRole('region', { name: 'Morph' })).toBeTruthy()
    expect(container.querySelector('.paint-save-head')).toBeNull()
  })
})
