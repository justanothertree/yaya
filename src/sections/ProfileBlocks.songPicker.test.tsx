// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Layer } from '../audio/looper'

/**
 * The Song block's picker in the profile editor — rendered, not reasoned about.
 *
 * ⚠️ IT WAS ONE `<label>` AROUND FIVE THINGS, a second `<label>` among them. The word "Songs",
 * the playlist, the add dropdown, a warning and the autoplay tickbox sat in one flex row that
 * could not wrap, which is what squeezed "Start playing as soon as the browser allows it" into a
 * column of single words beside "Pick one…". And a label names only its FIRST labelable
 * descendant, so the dropdown you add songs with was named by the whole run-on row while the
 * playlist was empty ("Songs Start playing as soon as the browser allows it"), and once a song was
 * on it the first look dropdown in the list took the label and the add dropdown had none of its
 * own. (happy-dom is looser than the HTML rule and hands the outer label to every dropdown inside
 * it, so here the second state reads as the run-on row again — neither is "Add another song".)
 *
 * The layout half is the Browser pane's to check; this asks what a DOM can answer: no label
 * inside a label, and the add dropdown says what it does in both states.
 */

vi.mock('../finance/client', () => ({
  getSupabaseClient: () => ({ rpc: () => Promise.resolve({ data: [], error: null }) }),
  getSupabaseClientOrNull: () => null,
}))

const { SongPicker } = await import('./ProfileBlocks')
const { saveToLibrary } = await import('../audio/library')
const { toSong } = await import('../audio/songFile')

const layer: Layer = {
  id: 'x-0',
  instrument: 'rhodes',
  muted: false,
  len: 2,
  gain: 1,
  fx: { echo: 0, echoTime: 0.26, space: 0, vibrato: 0, glide: 0, tone: 0.5 },
  events: [
    { t: 0, midi: 60, on: true },
    { t: 0.5, midi: 60, on: false },
  ],
}

beforeEach(() => {
  /* a library with one song in it, kept the way the Instrument room keeps one */
  expect(saveToLibrary('song', toSong('First Light', 96, 2, [layer]))).toBeTruthy()
})
afterEach(cleanup)

describe('the song picker', () => {
  it('is not a label wrapped round another label', () => {
    const { container } = render(<SongPicker value={{}} onChange={vi.fn()} />)
    expect(container.querySelector('label label')).toBeNull()
  })

  it('names its dropdown for what it does while the playlist is empty', () => {
    render(<SongPicker value={{}} onChange={vi.fn()} />)
    expect(screen.getByRole('combobox', { name: /add a song/i })).toBeTruthy()
  })

  it('and still names it once a song is on the playlist', () => {
    const onChange = vi.fn()
    const { rerender, container } = render(<SongPicker value={{}} onChange={onChange} />)
    /* picked through the control itself, so the config is the one the editor would really hold —
       found as the only dropdown there is, so this case asks about the second state alone */
    const [only, ...more] = screen.getAllByRole('combobox')
    expect(more).toHaveLength(0)
    fireEvent.change(only, { target: { value: 'First Light' } })
    expect(onChange).toHaveBeenCalledTimes(1)
    const picked = onChange.mock.calls[0][0] as Record<string, unknown>
    rerender(<SongPicker value={picked} onChange={onChange} />)

    expect(screen.getByText('First Light', { selector: '.profile-song-trackname' })).toBeTruthy()
    expect(screen.getByRole('combobox', { name: /add another song/i })).toBeTruthy()
    expect(container.querySelector('label label')).toBeNull()
  })
})
