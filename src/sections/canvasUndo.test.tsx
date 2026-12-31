// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { InCanvasWindow } from '../circuit/ui/canvasContext'

/**
 * One Ctrl+Z with the REAL Instrument and the REAL Paint side by side on the canvas.
 *
 * Each room's own undo tests stand a bare box in for the room next door, so each could be right
 * alone while one key took back a note and a stroke. Here both are the rooms themselves, a layer of
 * the song and a stroke on the paper are both there to be taken, and what is counted is how much
 * went. Only the sound is stood in for, as in InstrumentRoom.undo.test.tsx.
 */
const ctx = vi.hoisted(() => ({
  currentTime: 5,
  state: 'running',
  sampleRate: 48000,
  baseLatency: 0.01,
  destination: {},
  addEventListener: () => {},
  removeEventListener: () => {},
}))
vi.mock('../audio/context', () => ({
  sharedCtx: () => ctx,
  resumeAudio: () => {},
  broadcastBus: () => ({}),
}))
vi.mock('../audio/synth', async (real) => ({
  ...(await real<typeof import('../audio/synth')>()),
  noteOn: () => {},
  noteOff: () => {},
  stopLive: () => {},
  allNotesOff: () => {},
  closeSynth: () => {},
  wakeSynth: () => {},
}))
vi.mock('../audio/InstrumentScope', () => ({ InstrumentScope: () => null }))
vi.mock('../audio/audioHealth', async (real) => ({
  ...(await real<typeof import('../audio/audioHealth')>()),
  healthOn: () => false,
}))
vi.mock('./AudioVisualizer', () => ({ AudioVisualizer: () => null }))
vi.mock('../finance/client', () => ({
  getSupabaseClient: () => ({
    rpc: () => Promise.resolve({ data: [], error: null }),
    auth: { getSession: () => Promise.resolve({ data: { session: null }, error: null }) },
  }),
  getSupabaseClientOrNull: () => null,
}))

const { InstrumentRoom } = await import('./InstrumentRoom')
const { PaintRoom } = await import('./PaintRoom')
const { addEmptyLayer, clearLayers, loopState } = await import('../audio/looper')
const { resetHistoryForTests, startHistory } = await import('../audio/history')
const { paintSession } = await import('../draw/session')

const EMPTY = { strokes: [], bg: null, hidden: [], layerNames: [] }
beforeEach(() => {
  vi.stubGlobal('matchMedia', () => ({
    matches: false,
    addEventListener: () => {},
    removeEventListener: () => {},
  }))
  localStorage.clear()
  sessionStorage.clear()
  paintSession.keep(EMPTY)
  clearLayers()
  resetHistoryForTests()
  startHistory()
})
afterEach(() => {
  cleanup()
  paintSession.keep(EMPTY)
  vi.unstubAllGlobals()
})

const Win = ({ id, children }: { id: string; children: ReactNode }) => (
  <div data-czid={id}>
    <i data-testid={`${id} title bar`} />
    <InCanvasWindow.Provider value={{ inWindow: true, paneId: id }}>
      {children}
    </InCanvasWindow.Provider>
  </div>
)
const instrument = (
  <Win key="i" id="instrument">
    <InstrumentRoom inCanvas />
  </Win>
)
const paint = (
  <Win key="p" id="paint">
    <PaintRoom viewer={{ financeOn: true, authed: false, suspended: false }} />
  </Win>
)

const pianoKey = () => document.querySelector<HTMLElement>('.inst-key')!
const brush = () => screen.getByRole('button', { name: '✕ Clear' })
/** a press that takes the focus, and one that leaves it where it was */
const press = (el: HTMLElement) => {
  fireEvent.pointerDown(el)
  act(() => el.focus())
}
const pressOnly = (el: Element) => fireEvent.pointerDown(el)

const oneOfEach = () => {
  act(() => void addEmptyLayer('keys'))
  const c = document.querySelector('.paint-canvas') as HTMLCanvasElement
  c.getBoundingClientRect = () =>
    ({ x: 0, y: 0, left: 0, top: 0, right: 400, bottom: 300, width: 400, height: 300 }) as DOMRect
  fireEvent.pointerDown(c, { pointerId: 1, isPrimary: true, clientX: 80, clientY: 90 })
  fireEvent.pointerMove(c, { pointerId: 1, isPrimary: true, clientX: 240, clientY: 180 })
  fireEvent.pointerUp(c, { pointerId: 1, isPrimary: true, clientX: 240, clientY: 180 })
  expect(there()).toEqual([1, '1 stroke'])
}
/** the parts in the song, and what is on the paper */
const there = () => [loopState().layers.length, document.querySelector('.paint-count')?.textContent]
const ctrlZ = () =>
  fireEvent.keyDown(document.activeElement ?? document.body, { key: 'z', ctrlKey: true })

/* whichever was opened first hears the key first */
const ORDERS: Array<[string, ReactNode[]]> = [
  ['the Instrument opened first', [instrument, paint]],
  ['Paint opened first', [paint, instrument]],
]

it.each(ORDERS)(
  'a note drawn with the focus still on Paint takes back the note alone, %s',
  (_n, rooms) => {
    render(<>{rooms}</>)
    oneOfEach()
    press(brush())
    pressOnly(pianoKey())
    expect(document.activeElement).toBe(brush())
    expect(ctrlZ()).toBe(false)
    expect(there()).toEqual([0, '1 stroke'])
  },
)

it.each(ORDERS)(
  'a piano key and then Paint’s title bar takes back the stroke alone, %s',
  (_n, rooms) => {
    render(<>{rooms}</>)
    oneOfEach()
    press(pianoKey())
    pressOnly(screen.getByTestId('paint title bar'))
    expect(document.activeElement).toBe(pianoKey())
    expect(ctrlZ()).toBe(false)
    expect(there()).toEqual([1, '0 strokes'])
  },
)
