// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Layer } from '../audio/looper'

/**
 * The Keep hint under the transport (OPEN-DECISIONS §30e, Evan, 4 Dec 2026): from the song's first
 * layer to the first Keep, it says where ⬇ Keep this song is and opens 📁 Songs.
 *
 * Asked through the REAL library, so "has kept something" is said the way a Keep says it — by
 * saveToLibrary, which is also how songs on the account come back to a new browser — and
 * "after a reload" is a fresh module reading what the last one wrote.
 */

const fx = { echo: 0, echoTime: 0.3, space: 0, vibrato: 0, glide: 0, tone: 0.5 }
const part: Layer = {
  id: 'k1',
  instrument: 'keys',
  events: [
    { t: 0, midi: 60, on: true },
    { t: 0.5, midi: 60, on: false },
  ],
  muted: false,
  len: 2,
  fx,
}

/** the room as it opens: a fresh looper, library and controls, reading what is on the disk */
async function room() {
  vi.resetModules()
  const lp = await import('../audio/looper')
  const lib = await import('../audio/library')
  const file = await import('../audio/songFile')
  const { SongControls } = await import('./SongControls')
  return { lp, lib, file, SongControls }
}

const hint = () => document.querySelector<HTMLElement>('.inst-keep-hint')
const steps = () => document.querySelector('.inst-start')

let toggleSongs = vi.fn()
beforeEach(() => {
  localStorage.clear()
  toggleSongs = vi.fn()
})
afterEach(cleanup)

describe('the Keep hint', () => {
  it('is not there on a blank page, where the 1-2-3 steps are', async () => {
    const { lp, SongControls } = await room()
    render(
      <SongControls
        loop={lp.loopState()}
        setEditing={() => {}}
        beatsOpen={false}
        toggleBeats={() => {}}
        songsOpen={false}
        toggleSongs={toggleSongs}
        capMsg={null}
        setCapMsg={() => {}}
      />,
    )
    expect(steps()).not.toBeNull()
    expect(hint()).toBeNull()
  })

  it('takes the steps’ place at the first layer, says where Keep is, and opens 📁 Songs', async () => {
    const { lp, SongControls } = await room()
    const props = {
      loop: { ...lp.loopState(), layers: [part] },
      setEditing: () => {},
      beatsOpen: false,
      toggleBeats: () => {},
      toggleSongs,
      capMsg: null,
      setCapMsg: () => {},
    }
    const { rerender } = render(<SongControls {...props} songsOpen={false} />)
    expect(steps()).toBeNull()
    expect(hint()!.textContent).toBe('To keep this song, open📁 Songsand press ⬇ Keep this song.')
    /* the same pane as the tools row's 📁 Songs, and said the same way */
    const door = screen.getByRole('button', { name: 'Songs' })
    expect(door.getAttribute('aria-controls')).toBe('inst-tool-songs')
    expect(door.getAttribute('aria-expanded')).toBe('false')
    fireEvent.click(door)
    expect(toggleSongs).toHaveBeenCalledTimes(1)
    rerender(<SongControls {...props} songsOpen />)
    expect(screen.getByRole('button', { name: 'Songs' }).getAttribute('aria-expanded')).toBe('true')
  })

  it('goes at the first Keep, and does not come back on the next visit', async () => {
    const { lp, lib, file, SongControls } = await room()
    const props = {
      loop: { ...lp.loopState(), layers: [part] },
      setEditing: () => {},
      beatsOpen: false,
      toggleBeats: () => {},
      songsOpen: false,
      toggleSongs,
      capMsg: null,
      setCapMsg: () => {},
    }
    render(<SongControls {...props} />)
    expect(hint()).not.toBeNull()
    act(() => {
      expect(lib.saveToLibrary('song', file.toSong('First', 120, 4, [part]))).not.toBeNull()
    })
    expect(hint()).toBeNull()
    /* a reload: new modules, the same disk */
    cleanup()
    const again = await room()
    render(<again.SongControls {...props} loop={{ ...again.lp.loopState(), layers: [part] }} />)
    expect(hint()).toBeNull()
  })

  it('never shows to somebody who already keeps songs, even on a brand-new song', async () => {
    const { lp, lib, file, SongControls } = await room()
    lib.saveToLibrary('song', file.toSong('From last week', 90, 2, [part]))
    render(
      <SongControls
        loop={{ ...lp.loopState(), layers: [{ ...part, id: 'k2' }] }}
        setEditing={() => {}}
        beatsOpen={false}
        toggleBeats={() => {}}
        songsOpen={false}
        toggleSongs={toggleSongs}
        capMsg={null}
        setCapMsg={() => {}}
      />,
    )
    expect(hint()).toBeNull()
  })

  it('stays when a Keep is refused, because nothing was kept', async () => {
    const { lp, lib, file, SongControls } = await room()
    const props = {
      loop: { ...lp.loopState(), layers: [part] },
      setEditing: () => {},
      beatsOpen: false,
      toggleBeats: () => {},
      songsOpen: false,
      toggleSongs,
      setCapMsg: () => {},
    }
    const { rerender } = render(<SongControls {...props} capMsg={null} />)
    /* a song with no notes is refused as empty — the library is untouched */
    act(() => {
      expect(lib.saveToLibrary('song', file.toSong('Silence', 120, 4, []))).toBeNull()
    })
    /* and the room says so, which draws these controls again (see keep in InstrumentRoom) */
    rerender(<SongControls {...props} capMsg="Nothing to keep — record something first." />)
    expect(hint()).not.toBeNull()
  })
})
