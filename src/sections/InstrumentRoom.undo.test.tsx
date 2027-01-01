// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { InCanvasWindow } from '../circuit/ui/canvasContext'
import canvasSource from '../circuit/ui/CircuitCanvas.tsx?raw'

/**
 * Whose Ctrl+Z it is, asked of the real room, its real history and its real sheets. Only the sound
 * is stood in for. What the keys did is read off the song itself, or off the note editor's Undo
 * button, never off a spy on the function that did it.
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

const { InstrumentRoom } = await import('./InstrumentRoom')
const { addEmptyLayer, clearLayers, loopState } = await import('../audio/looper')
const { redo, resetHistoryForTests, startHistory } = await import('../audio/history')
const { copyInto } = await import('../audio/noteClip')

/** the width decides whether a part's menu is a panel beside the room or a sheet over it */
let wide = true
beforeEach(() => {
  wide = true
  vi.stubGlobal('matchMedia', (q: string) => ({
    matches: q === '(max-width: 1199px)' ? !wide : false,
    addEventListener: () => {},
    removeEventListener: () => {},
  }))
  localStorage.clear()
  clearLayers()
  resetHistoryForTests()
  startHistory()
})
const strays: Element[] = []
afterEach(() => {
  cleanup()
  for (const el of strays.splice(0)) el.remove()
  vi.unstubAllGlobals()
})

/**
 * Two steps on the song's own undo. A moment apart, as two presses are: the history folds what one
 * press does into one step, and a part's id is the time it was made.
 */
const moment = () => new Promise((r) => setTimeout(r, 2))
const twoParts = async () => {
  for (const sound of ['keys', 'bass'] as const) {
    act(() => void addEmptyLayer(sound))
    await moment()
  }
  expect(parts()).toBe(2)
}
const parts = () => loopState().layers.length

/** open the second part's notes with one step on the editor's own undo */
function openNotes() {
  const [from, into] = loopState().layers.map((l) => l.id)
  act(() => copyInto([{ midi: 60, t: 0, dur: 0.25 }], from, into))
  fireEvent.click(button('More for part 2'))
  const menu = document.querySelector<HTMLElement>('.inst-part-panel')!
  fireEvent.click(within(menu).getByRole('button', { name: /Notes/ }))
  return menu
}
const stepLeft = (menu: HTMLElement) =>
  !within(menu).getByRole<HTMLButtonElement>('button', { name: 'Undo' }).disabled

/**
 * The canvas with the Instrument beside Paint, each window drawn the way CircuitCanvas draws one:
 * the id on the window, and in context for what is inside it.
 */
function onCanvas() {
  render(
    <>
      <button>Windows</button>
      <div data-testid="empty canvas" />
      <div data-czid="instrument" data-testid="ours">
        <button>Minimise</button>
        <InCanvasWindow.Provider value={{ inWindow: true, paneId: 'instrument' }}>
          <InstrumentRoom inCanvas />
        </InCanvasWindow.Provider>
      </div>
      <div data-czid="paint">
        <div data-testid="their title bar" />
        <button>Board</button>
      </div>
    </>,
  )
}
const button = (name: string | RegExp) => screen.getByRole('button', { name })
const pianoKey = () => document.querySelector<HTMLElement>('.inst-key')!

/** a press that takes the focus, as one on a button does */
const press = (el: HTMLElement) => {
  fireEvent.pointerDown(el)
  act(() => el.focus())
}
/**
 * A press that leaves the focus where it was. Drawing a note, dragging a window by its title bar
 * and panning the canvas all do: each prevents its own pointerdown.
 */
const pressOnly = (el: Element) => fireEvent.pointerDown(el)

const KEYS = [
  ['Ctrl+Z', { key: 'z', ctrlKey: true }, 'back'],
  ['Cmd+Z', { key: 'z', metaKey: true }, 'back'],
  ['Ctrl+Shift+Z', { key: 'Z', ctrlKey: true, shiftKey: true }, 'on'],
  ['Ctrl+Y', { key: 'y', ctrlKey: true }, 'on'],
] as const
/**
 * The key as a browser sends it, to whatever has the focus. True when the room left it alone, for
 * the browser and for any other room.
 */
const send = (init: object = KEYS[0][1]) =>
  fireEvent.keyDown(document.activeElement ?? document.body, init)

it('the canvas still draws a window the way this file does', () => {
  expect(canvasSource).toContain('data-czid={p.id}')
  expect(canvasSource).toContain('value={{ inWindow: true, paneId: p.id }}')
})

describe('on its own page', () => {
  it.each(KEYS)('%s answers from anywhere, as it always has', async (_name, init, way) => {
    render(<InstrumentRoom />)
    const header = document.body.appendChild(document.createElement('button'))
    strays.push(header)
    for (const from of [null, header]) {
      act(() => clearLayers())
      await moment()
      await twoParts()
      if (way === 'on') send()
      const before = parts()
      if (from) press(from)
      expect(send(init)).toBe(false)
      expect(parts()).toBe(way === 'back' ? before - 1 : before + 1)
    }
  })

  it('leaves the key to a field somebody is typing in', async () => {
    render(<InstrumentRoom />)
    await twoParts()
    press(screen.getByRole('combobox', { name: 'Scale' }))
    expect(send()).toBe(true)
    expect(parts()).toBe(2)
  })

  it.each(KEYS)('%s answers in a part’s notes', async (_name, init, way) => {
    render(<InstrumentRoom />)
    await twoParts()
    const menu = openNotes()
    if (way === 'on') send()
    /* from the page, as after a press on something that takes no focus */
    act(() => (document.activeElement as HTMLElement).blur())
    expect(send(init)).toBe(false)
    expect(stepLeft(menu)).toBe(way === 'on')
    expect(parts()).toBe(2)
  })

  it('puts no window’s name on its sheets', () => {
    render(<InstrumentRoom />)
    fireEvent.click(button(/show the keyboard shortcuts/))
    expect(document.querySelector('.inst-sheet')).not.toBeNull()
    expect(document.querySelector('[data-czid]')).toBeNull()
  })
})

describe('in a window on the canvas', () => {
  it.each(KEYS)('%s is left alone when the hands are in another window', async (_n, init, way) => {
    onCanvas()
    await twoParts()
    press(pianoKey())
    if (way === 'on') send()
    const before = parts()

    press(button('Board'))
    expect(send(init)).toBe(true)
    /* and with nothing focused, as after a stroke on a canvas */
    act(() => button('Board').blur())
    expect(document.activeElement).toBe(document.body)
    expect(send(init)).toBe(true)
    expect(parts()).toBe(before)

    /* and the same key is ours the moment the hands come back */
    press(pianoKey())
    expect(send(init)).toBe(false)
    expect(parts()).toBe(way === 'back' ? before - 1 : before + 1)
  })

  it('lets a room that stands aside for a prevented key have its own', async () => {
    onCanvas()
    await twoParts()
    /* the profile editor's rule: it answers only what nobody else has taken. Added after the room,
       so the room is asked first, which is the order that used to lose the key */
    const theirs = vi.fn()
    const stands = (e: KeyboardEvent) => {
      if (!e.defaultPrevented) theirs()
    }
    press(button('Board'))
    window.addEventListener('keydown', stands)
    try {
      send()
      expect(theirs).toHaveBeenCalledTimes(1)
    } finally {
      window.removeEventListener('keydown', stands)
    }
  })

  it('answers a key of its own even after a room that takes every one it hears', async () => {
    onCanvas()
    await twoParts()
    press(pianoKey())
    const greedy = (e: Event) => e.preventDefault()
    document.addEventListener('keydown', greedy)
    try {
      send()
      expect(parts()).toBe(1)
    } finally {
      document.removeEventListener('keydown', greedy)
    }
  })

  it('goes by the press when the press left the focus in the other window', async () => {
    onCanvas()
    await twoParts()
    press(pianoKey())
    pressOnly(screen.getByTestId('their title bar'))
    expect(document.activeElement).toBe(pianoKey())
    expect(send()).toBe(true)
    expect(parts()).toBe(2)

    press(button('Board'))
    pressOnly(pianoKey())
    expect(document.activeElement).toBe(button('Board'))
    expect(send()).toBe(false)
    expect(parts()).toBe(1)
  })

  it('stays with the focus when the press was in no window, and is nobody’s without one', async () => {
    onCanvas()
    await twoParts()
    press(button('Board'))
    pressOnly(screen.getByTestId('empty canvas'))
    expect(send()).toBe(true)
    expect(parts()).toBe(2)
    press(pianoKey())
    pressOnly(screen.getByTestId('empty canvas'))
    expect(send()).toBe(false)
    expect(parts()).toBe(1)
    act(() => pianoKey().blur())
    expect(send()).toBe(true)
    /* a control outside every window, with ours pressed just before it */
    press(pianoKey())
    press(button('Windows'))
    expect(send()).toBe(true)
    expect(parts()).toBe(1)
  })

  it('follows the focus as well as the press, for hands that Tab', async () => {
    onCanvas()
    await twoParts()
    act(() => button('Minimise').focus())
    send()
    expect(parts()).toBe(1)
    /* and remembers it once nothing has the focus */
    act(() => button('Minimise').blur())
    send()
    expect(parts()).toBe(0)
    act(() => redo())
    act(() => button('Board').focus())
    act(() => button('Board').blur())
    expect(send()).toBe(true)
    expect(parts()).toBe(1)
  })

  /* Alt+Tab, or another browser tab: the browser says the page is left, and on the way back it
     focuses again whatever had the focus. Nobody has pressed anything */
  it('is not moved by leaving the browser and coming back', async () => {
    onCanvas()
    await twoParts()
    const comeBack = () => {
      fireEvent.blur(window)
      fireEvent.focusIn(document.activeElement!)
    }
    press(button('Board'))
    pressOnly(pianoKey())
    comeBack()
    expect(document.activeElement).toBe(button('Board'))
    expect(send()).toBe(false)
    expect(parts()).toBe(1)
    /* and only that one: a focus that does move afterwards is the hands moving, even to there */
    comeBack()
    fireEvent.focusIn(button('Board'))
    expect(send()).toBe(true)
    /* nor does a click on the way back in lose to a leaving that is over */
    press(button('Board'))
    fireEvent.blur(window)
    pressOnly(pianoKey())
    fireEvent.focusIn(button('Board'))
    expect(send()).toBe(true)
    expect(parts()).toBe(1)
  })

  it('answers nothing while it is minimised, and answers again when it is back', async () => {
    onCanvas()
    await twoParts()
    const win = screen.getByTestId('ours')
    press(button('Minimise'))
    win.style.display = 'none'
    expect(send()).toBe(true)
    expect(parts()).toBe(2)
    win.style.display = ''
    send()
    expect(parts()).toBe(1)
  })

  it('counts a sheet of its own, which is drawn outside the window', async () => {
    onCanvas()
    await twoParts()
    press(pianoKey())
    fireEvent.click(button(/show the keyboard shortcuts/))
    const sheet = document.querySelector<HTMLElement>('.inst-sheet')!
    expect(screen.getByTestId('ours').contains(sheet)).toBe(false)
    expect(sheet.contains(document.activeElement)).toBe(true)
    expect(send()).toBe(false)
    expect(parts()).toBe(1)
    /* the backdrop is the sheet's too, pressed straight after another window */
    pressOnly(button('Board'))
    pressOnly(sheet.parentElement!)
    act(() => (document.activeElement as HTMLElement).blur())
    send()
    expect(parts()).toBe(0)
  })
})

describe('the note editor, in a part’s menu', () => {
  it.each([
    ['a panel beside the room', true],
    ['a sheet over it', false],
  ])('as %s, answers its own keys and leaves another window’s', async (_name, isWide) => {
    wide = isWide
    onCanvas()
    await twoParts()
    const menu = openNotes()
    expect(document.querySelector('.inst-sheet-back') === null).toBe(isWide)
    expect(stepLeft(menu)).toBe(true)

    press(button('Board'))
    for (const [, init] of KEYS) expect(send(init)).toBe(true)
    expect(stepLeft(menu)).toBe(true)

    /* a note picked up does not take the focus, so the key still comes from the other window */
    pressOnly(menu.querySelector('.roll-note')!)
    expect(document.activeElement).toBe(button('Board'))
    expect(send()).toBe(false)
    expect(stepLeft(menu)).toBe(false)
    /* and both ways of putting it back */
    for (const [, init, way] of KEYS.filter(([, , w]) => w === 'on')) {
      expect(send(init)).toBe(false)
      expect([way, stepLeft(menu)]).toEqual(['on', true])
      send()
      expect(stepLeft(menu)).toBe(false)
    }
    /* the editor's own steps, never the song's */
    expect(parts()).toBe(2)
  })

  it('remembers a press on a note that the press itself took away', async () => {
    onCanvas()
    await twoParts()
    const menu = openNotes()
    press(button('Board'))
    const note = menu.querySelector('.roll-note')!
    fireEvent.pointerDown(note, { button: 2 })
    expect(note.isConnected).toBe(false)
    expect(document.activeElement).toBe(button('Board'))
    expect(send()).toBe(false)
    expect(menu.querySelector('.roll-note')).not.toBeNull()
  })

  /** out of the notes: a note copied in arrives selected, and the first press drops that */
  const escape = () => {
    send({ key: 'Escape' })
    send({ key: 'Escape' })
  }

  it('closed by an Escape pressed in another window, leaves the hands there', async () => {
    onCanvas()
    await twoParts()
    const menu = openNotes()
    pressOnly(screen.getByTestId('their title bar'))
    act(() => (document.activeElement as HTMLElement).blur())
    escape()
    expect(menu.isConnected).toBe(false)
    expect(document.activeElement).toBe(document.body)
    expect(send()).toBe(true)
    expect(parts()).toBe(2)
  })

  it('closed by its own Escape, hands the focus back to what opened it', async () => {
    onCanvas()
    await twoParts()
    press(button('More for part 2'))
    const menu = openNotes()
    escape()
    expect(menu.isConnected).toBe(false)
    expect(document.activeElement).toBe(button('More for part 2'))
    /* the song's own step now: the copied note, not a part */
    expect(send()).toBe(false)
    expect(parts()).toBe(2)
  })

  it('keeps its keys in a panel left open over a minimised window', async () => {
    onCanvas()
    await twoParts()
    const menu = openNotes()
    /* the panel takes the focus as it opens, so nothing has been pressed in it */
    expect(menu.contains(document.activeElement)).toBe(true)
    screen.getByTestId('ours').style.display = 'none'
    expect(send()).toBe(false)
    expect(stepLeft(menu)).toBe(false)
  })
})

/* the canvas opens one window for each room today, so nobody can reach this yet */
describe('two Instruments on the canvas', () => {
  const two = (second = true) => (
    <>
      {['one', ...(second ? ['two'] : [])].map((id) => (
        <div key={id} data-czid={id} data-testid={id}>
          <InCanvasWindow.Provider value={{ inWindow: true, paneId: id }}>
            <InstrumentRoom inCanvas />
          </InCanvasWindow.Provider>
        </div>
      ))}
      <div data-czid="paint" data-testid="paint" />
    </>
  )

  it('the notes open in one do not take the other’s Ctrl+Z', async () => {
    render(two())
    await twoParts()
    const [from, into] = loopState().layers.map((l) => l.id)
    act(() => copyInto([{ midi: 60, t: 0, dur: 0.25 }], from, into))
    const inOne = within(screen.getByTestId('one'))
    fireEvent.click(inOne.getByRole('button', { name: 'More for part 2' }))
    const menu = document.querySelector<HTMLElement>('.inst-part-panel')!
    expect(menu.dataset.czid).toBe('one')
    fireEvent.click(within(menu).getByRole('button', { name: /Notes/ }))
    act(() => (document.activeElement as HTMLElement).blur())
    expect(stepLeft(menu)).toBe(true)
    const hasNote = () => loopState().layers[1].events.length > 0
    expect(hasNote()).toBe(true)

    /* the song's own last step was the note copied in, and the editor's is untouched */
    pressOnly(screen.getByTestId('two'))
    expect(send()).toBe(false)
    expect(hasNote()).toBe(false)
    expect(send()).toBe(false)
    expect(parts()).toBe(1)
  })

  it('one opening or closing does not lose where the hands are', async () => {
    const { rerender } = render(two(false))
    await twoParts()
    pressOnly(screen.getByTestId('one'))
    rerender(two())
    expect(send()).toBe(false)
    expect(parts()).toBe(1)
    rerender(two(false))
    expect(send({ ...KEYS[2][1] })).toBe(false)
    expect(parts()).toBe(2)
    /* and it is still listening for where they go next */
    pressOnly(screen.getByTestId('paint'))
    expect(send()).toBe(true)
    expect(parts()).toBe(2)
  })
})

it('a few visits in a window leave no listener behind', () => {
  render(<InstrumentRoom />).unmount()
  const live = new Map<string, number>()
  const real = { add: window.addEventListener, drop: window.removeEventListener }
  const seen = new Map<unknown, Set<string>>()
  const key = (t: string, o: unknown) =>
    `${t} ${typeof o === 'object' ? !!(o as AddEventListenerOptions)?.capture : !!o}`
  window.addEventListener = function (this: Window, t: string, f: never, o: never) {
    const had = seen.get(f) ?? new Set<string>()
    if (!had.has(key(t, o))) live.set(key(t, o), (live.get(key(t, o)) ?? 0) + 1)
    seen.set(f, had.add(key(t, o)))
    real.add.call(this, t, f, o)
  } as never
  window.removeEventListener = function (this: Window, t: string, f: never, o: never) {
    if (seen.get(f)?.delete(key(t, o))) live.set(key(t, o), live.get(key(t, o))! - 1)
    real.drop.call(this, t, f, o)
  } as never
  try {
    for (let i = 0; i < 4; i++) {
      onCanvas()
      expect(live.get('pointerdown true')).toBeGreaterThan(0)
      expect(live.get('focusin true')).toBeGreaterThan(0)
      expect(live.get('blur false')).toBeGreaterThan(0)
      cleanup()
    }
    expect([...live].filter(([, n]) => n > 0)).toEqual([])
  } finally {
    window.addEventListener = real.add
    window.removeEventListener = real.drop
  }
})
