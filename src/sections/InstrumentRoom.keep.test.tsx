// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/** ⬇ Keep this song, from its button in the real room to the library on this device. */
vi.mock('../audio/context', () => ({
  sharedCtx: () => ({ currentTime: 5, state: 'running', sampleRate: 48000, destination: {} }),
  resumeAudio: () => {},
  broadcastBus: () => ({}),
}))
/** everything that lets go of a note: the keys', and the loop's own */
const hushed = vi.hoisted(() => ({ n: 0 }))
const rung = vi.hoisted(() => ({ n: 0 }))
vi.mock('../audio/synth', async (real) => ({
  ...(await real<typeof import('../audio/synth')>()),
  noteOn: () => rung.n++,
  noteOff: () => hushed.n++,
  stopLive: () => hushed.n++,
  allNotesOff: () => hushed.n++,
  closeSynth: () => {},
  wakeSynth: () => {},
}))
vi.mock('../audio/InstrumentScope', () => ({ InstrumentScope: () => null }))
vi.mock('../audio/audioHealth', async (real) => ({
  ...(await real<typeof import('../audio/audioHealth')>()),
  healthOn: () => false,
}))
vi.mock('./AudioVisualizer', () => ({ AudioVisualizer: () => null }))

const { InstrumentRoom } = await import('./InstrumentRoom')
const { addPatternLayer, loadSong, loopState, setMetronome, startLoop, stopLoop } = await import(
  '../audio/looper'
)
const { library, removeFromLibrary } = await import('../audio/library')
const { setSongName, songName } = await import('../instrument/songName')

const native = vi.fn<(question: string) => string | null>(() => null)
beforeEach(() => {
  vi.stubGlobal('prompt', native)
  native.mockClear()
  localStorage.clear()
  for (const it of library()) removeFromLibrary(it.id)
  loadSong(120, 2, [])
  setSongName(null)
  addPatternLayer([{ t: 0, on: true, midi: 60 }], 2, 'four')
  rung.n = 0
})
afterEach(() => {
  cleanup()
  stopLoop()
  vi.unstubAllGlobals()
})

const songs = () => {
  render(<InstrumentRoom />)
  const tools = within(screen.getByRole('group', { name: 'Song tools' }))
  fireEvent.click(tools.getByRole('button', { name: 'Songs' }))
}
const keepIt = () => screen.getByRole('button', { name: '⬇ Keep this song' })
const box = () => screen.queryByRole('textbox', { name: 'Name this song' }) as HTMLInputElement
const enter = async (name: string) => {
  fireEvent.change(box(), { target: { value: name } })
  await act(async () => {
    fireEvent.keyDown(box(), { key: 'Enter' })
  })
}

describe('⬇ Keep this song', () => {
  it('is named in the page, kept under that name, and the box closes', async () => {
    songs()
    fireEvent.click(keepIt())
    expect(document.activeElement).toBe(box())
    expect(library()).toEqual([])
    await enter('Late one')
    expect(library().map((i) => [i.kind, i.name])).toEqual([['song', 'Late one']])
    expect(songName()).toBe('Late one')
    expect(box()).toBeNull()
    expect(screen.getByText('Kept “Late one”')).toBeTruthy()
    expect(native).not.toHaveBeenCalled()
  })

  it('a library with no room says so, and the name is still there', async () => {
    const { saveToLibrary, libraryFull } = await import('../audio/library')
    const { toSong } = await import('../audio/songFile')
    while (!libraryFull()) saveToLibrary('song', toSong('x', 120, 2, loopState().layers))
    const had = library().length
    songs()
    fireEvent.click(keepIt())
    await enter('One too many')
    expect(library().length).toBe(had)
    /* under the box, which is a long way below the line that says Kept */
    const why = screen.getByText(/^Your library is full/)
    expect(why.closest('.inst-songs')).not.toBeNull()
    expect(box().value).toBe('One too many')
    expect(songName()).toBeNull()
    /* room made: it stops asking for some, and the same box saves */
    act(() => removeFromLibrary(library()[0].id))
    expect(screen.queryByText(/^Your library is full/)).toBeNull()
    await enter('One too many')
    expect(songName()).toBe('One too many')
  })

  it('nothing to keep yet is said until there is', async () => {
    act(() => loadSong(120, 2, []))
    act(() => {
      addPatternLayer([], 2, 'empty')
    })
    songs()
    fireEvent.click(keepIt())
    await enter('Late one')
    expect(screen.getByText(/^Nothing to keep/)).toBeTruthy()
    act(() => {
      addPatternLayer([{ t: 0, on: true, midi: 48 }], 2, 'low', { mark: '-bass:' })
    })
    expect(screen.queryByText(/^Nothing to keep/)).toBeNull()
  })

  /* the browser's own box stops the page's clock, so everything sounding was let go of before it.
     This one stops nothing, and a note held or a loop playing under it is left alone */
  it('does not stop what is playing', async () => {
    songs()
    act(() => {
      setMetronome(false)
      startLoop()
    })
    /* the lap's one note has no end, so once it has begun it is still sounding */
    await vi.waitFor(() => expect(rung.n).toBeGreaterThan(0))
    hushed.n = 0
    fireEvent.click(keepIt())
    await enter('Late one')
    expect(library()).toHaveLength(1)
    expect(loopState().playing).toBe(true)
    expect(hushed.n).toBe(0)
  })
})
