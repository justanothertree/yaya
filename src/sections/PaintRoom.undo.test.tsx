// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CircuitCanvas } from '../circuit/ui/CircuitCanvas'
import { InCanvasWindow } from '../circuit/ui/canvasContext'
import { paintSession } from '../draw/session'

/**
 * Paint's keys on the canvas, and only where the hands are.
 *
 * On the canvas several rooms are open at once, each in a window, and Paint's key listeners are on
 * `window`. They took every key they heard: Ctrl+Z pressed in the Log beside it took back a
 * workout there AND a stroke here, Backspace in another window rubbed out whatever was selected
 * on the paper, and with the Try field open the letters of a message typed next door never
 * arrived. Circuit.undo.test.tsx is the same question asked from the other side.
 *
 * ⚠️ A STROKE IS DRAWN, NOT SEEDED, so there is something real to take back and the press that
 * drew it is the press that puts the hands in Paint. "Nothing happened" is then the listener
 * holding back and never the room having nothing to undo — each test that says a key was left
 * alone has a neighbour where the same key, from the right place, does take the stroke.
 *
 * ⚠️ EVERY KEY IS SENT FROM AN ELEMENT IN THE PAGE, never from `window`. A key dispatched on
 * window has window as its target, which is neither inside anybody's window nor the page body, and
 * says nothing about either case.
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

/** Paint as one window on the canvas, the way CircuitCanvas mounts a room */
const paintOnCanvas = () =>
  render(
    <div data-czid="paint">
      <InCanvasWindow.Provider value={{ inWindow: true, paneId: 'paint' }}>
        <PaintRoom viewer={VISITOR} />
      </InCanvasWindow.Provider>
    </div>,
  )

/** another room's window on the same canvas, with something inside it to press */
const windowOf = (id: string) => {
  const win = document.createElement('div')
  win.setAttribute('data-czid', id)
  const inside = win.appendChild(document.createElement('span'))
  document.body.appendChild(win)
  return inside
}

/** something on the page that is in no window at all: the site nav, the bare canvas */
const outsideEverything = () => {
  const el = document.createElement('button')
  el.className = 'not-a-window'
  document.body.appendChild(el)
  return el
}

const paper = () => document.querySelector('.paint-canvas') as HTMLCanvasElement

/** one line dragged across the paper with a mouse — which is also a press inside Paint */
const drawALine = () => {
  const c = paper()
  /* happy-dom lays nothing out, and the room turns a press into a place on the paper by
     dividing by the paper's size */
  c.getBoundingClientRect = () =>
    ({ x: 0, y: 0, left: 0, top: 0, right: 400, bottom: 300, width: 400, height: 300 }) as DOMRect
  fireEvent.pointerDown(c, { pointerId: 1, isPrimary: true, clientX: 80, clientY: 90 })
  fireEvent.pointerMove(c, { pointerId: 1, isPrimary: true, clientX: 240, clientY: 180 })
  fireEvent.pointerUp(c, { pointerId: 1, isPrimary: true, clientX: 240, clientY: 180 })
}

/** what the room says is on the paper, in the words on the screen */
const onThePaper = () => document.querySelector('.paint-count')?.textContent

/** Ctrl+Z, from wherever it was pressed. true = nobody took it (no preventDefault) */
const ctrlZFrom = (el: Element) => fireEvent.keyDown(el, { key: 'z', ctrlKey: true })
/** Ctrl+Z with nothing in particular focused, the way it arrives after a press on the paper */
const ctrlZ = () => ctrlZFrom(document.body)

/**
 * another room that answers a Ctrl+Z before Paint hears it — which is what preventDefault says,
 * and what the Circuit does on its own page when its listener is the one that runs first
 */
const answered = (e: Event) => e.preventDefault()

beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
  window.location.hash = ''
  paintSession.keep({ strokes: [], bg: null, hidden: [], layerNames: [] })
})
afterEach(() => {
  cleanup()
  document.querySelectorAll('[data-czid], .not-a-window').forEach((n) => n.remove())
  document.body.removeEventListener('keydown', answered)
  paintSession.keep({ strokes: [], bg: null, hidden: [], layerNames: [] })
})

describe('Ctrl+Z with Paint in one window and another room in the next', () => {
  it('leaves the stroke when the key comes from inside the other window', () => {
    paintOnCanvas()
    const inLog = windowOf('log')
    drawALine()
    expect(onThePaper()).toBe('1 stroke')

    /* Tab into the Log, which is how a key comes to be pressed in there with no press first */
    fireEvent.focusIn(inLog)
    /* true = Paint did not take it either: the key reaches the Log exactly as it was pressed */
    expect(ctrlZFrom(inLog)).toBe(true)
    expect(onThePaper()).toBe('1 stroke')
  })

  it('takes the stroke back when the key comes from inside Paint’s own window', () => {
    paintOnCanvas()
    const inLog = windowOf('log')
    const clear = screen.getByRole('button', { name: '✕ Clear' })
    drawALine()
    fireEvent.pointerDown(inLog)
    /* Tab back into Paint: the focus moved after that press, and the key comes from where it went */
    fireEvent.focusIn(clear)

    expect(ctrlZFrom(clear)).toBe(false)
    expect(onThePaper()).toBe('0 strokes')
  })

  /**
   * ⚠️ A NOTE DRAWN IN THE INSTRUMENT LEAVES THE FOCUS ON PAINT'S BRUSH. The note editor prevents its
   * own press, so the key that follows comes from a button in here, and Paint took it for its own
   * while the Instrument took it for the note: one Ctrl+Z, two things undone.
   */
  it('leaves the stroke after a press next door that left the focus in here', () => {
    paintOnCanvas()
    const noteEditor = windowOf('instrument')
    const clear = screen.getByRole('button', { name: '✕ Clear' })
    drawALine()
    fireEvent.focusIn(clear)
    fireEvent.pointerDown(noteEditor)

    expect(ctrlZFrom(clear)).toBe(true)
    expect(onThePaper()).toBe('1 stroke')
  })

  /**
   * ⚠️ AND A TITLE BAR DRAGGED HERE LEAVES IT THERE. A piano key takes the focus and this window's
   * title bar does not take it back, so the key comes from the piano with the hands in Paint. Neither
   * room thought it was theirs, and Ctrl+Z did nothing.
   */
  it('takes it back after a press on its own title bar, with the focus still on a piano key', () => {
    paintOnCanvas()
    const pianoKey = windowOf('instrument')
    drawALine()
    fireEvent.pointerDown(pianoKey)
    fireEvent.focusIn(pianoKey)
    fireEvent.pointerDown(document.querySelector('[data-czid="paint"]') as HTMLElement)

    expect(ctrlZFrom(pianoKey)).toBe(false)
    expect(onThePaper()).toBe('0 strokes')
  })

  it('leaves it while its own window is minimised', () => {
    paintOnCanvas()
    windowOf('log')
    drawALine()
    const own = document.querySelector('[data-czid="paint"]') as HTMLElement
    /* the last press in it was on its own minimise button. happy-dom answers checkVisibility from
       the style, as a browser does */
    fireEvent.pointerDown(own)
    own.style.display = 'none'

    expect(ctrlZ()).toBe(true)
    expect(onThePaper()).toBe('1 stroke')

    own.style.display = ''
    expect(ctrlZ()).toBe(false)
    expect(onThePaper()).toBe('0 strokes')
  })

  it('takes it back from nowhere in particular, straight after drawing it', () => {
    paintOnCanvas()
    windowOf('log')
    drawALine()

    expect(ctrlZ()).toBe(false)
    expect(onThePaper()).toBe('0 strokes')
  })

  it('leaves it from nowhere in particular after a press in the other window', () => {
    paintOnCanvas()
    const inLog = windowOf('log')
    drawALine()
    fireEvent.pointerDown(inLog)

    expect(ctrlZ()).toBe(true)
    expect(onThePaper()).toBe('1 stroke')
  })

  it('follows the hands next door and back again', () => {
    paintOnCanvas()
    const inLog = windowOf('log')
    drawALine()
    fireEvent.pointerDown(inLog)
    ctrlZ()
    expect(onThePaper()).toBe('1 stroke')

    /* a press on Paint's tools, not the paper, so nothing new is drawn */
    fireEvent.pointerDown(screen.getByRole('button', { name: '✕ Clear' }))
    ctrlZ()
    expect(onThePaper()).toBe('0 strokes')
  })

  it('counts where the focus went as well as where the pointer did', () => {
    paintOnCanvas()
    const inLog = windowOf('log')
    drawALine()
    /* Tab into the Log: no press anywhere, and the hands have still left */
    fireEvent.focusIn(inLog)
    ctrlZ()
    expect(onThePaper()).toBe('1 stroke')

    fireEvent.focusIn(screen.getByRole('button', { name: '✕ Clear' }))
    ctrlZ()
    expect(onThePaper()).toBe('0 strokes')
  })

  it('sees a press the other window keeps to itself', () => {
    paintOnCanvas()
    const inLog = windowOf('log')
    /* a window's resize handle stops its own press from travelling up the page */
    inLog.addEventListener('pointerdown', (e) => e.stopPropagation())
    drawALine()
    fireEvent.pointerDown(inLog)

    ctrlZ()
    expect(onThePaper()).toBe('1 stroke')
  })

  it('still takes it back whatever another room did with the key, straight after drawing', () => {
    paintOnCanvas()
    windowOf('log')
    /* a room that takes every Ctrl+Z it hears, as the Instrument did until 24 Dec 2026, must not
       take Paint's own undo with it */
    document.body.addEventListener('keydown', answered)
    drawALine()

    ctrlZ()
    expect(onThePaper()).toBe('0 strokes')
  })

  it('still leaves a key that comes from a field, one of its own included', () => {
    paintOnCanvas()
    windowOf('log')
    drawALine()
    /* inside Paint's window with the hands plainly here, and a field's keys are still the field's */
    const size = screen.getByRole('slider', { name: /^Size/ })
    fireEvent.focusIn(size)

    expect(ctrlZFrom(size)).toBe(true)
    expect(onThePaper()).toBe('1 stroke')
  })
})

/**
 * ⚠️ THE BARE CANVAS IS NOT ANOTHER ROOM. Dragging it to look at another part of the picture is
 * the commonest thing done there, and a Ctrl+Z that went dead after it would be a key that worked
 * before Paint learned to ask and stopped once it had. So the hands stay in the last WINDOW they
 * were in — and because the Circuit thinks the same about itself after such a press, Paint gives
 * way there to a room that answered first, so that exactly one of them takes the key.
 */
describe('Ctrl+Z after a press that landed in no window at all', () => {
  it('still takes the stroke back', () => {
    paintOnCanvas()
    windowOf('log')
    drawALine()
    fireEvent.pointerDown(outsideEverything())

    expect(ctrlZ()).toBe(false)
    expect(onThePaper()).toBe('0 strokes')
  })

  it('and after the focus has been somewhere that is no window', () => {
    paintOnCanvas()
    windowOf('log')
    drawALine()
    /* a menu that opened and shut again: the focus went into it and came back to nothing */
    fireEvent.focusIn(outsideEverything())

    ctrlZ()
    expect(onThePaper()).toBe('0 strokes')
  })

  it('but leaves it to a room that answered the key first', () => {
    paintOnCanvas()
    windowOf('log')
    drawALine()
    fireEvent.pointerDown(outsideEverything())
    document.body.addEventListener('keydown', answered)

    ctrlZ()
    expect(onThePaper()).toBe('1 stroke')
  })

  it('does not bring the hands back from the window next door', () => {
    paintOnCanvas()
    const inLog = windowOf('log')
    drawALine()
    fireEvent.pointerDown(inLog)
    fireEvent.pointerDown(outsideEverything())

    expect(ctrlZ()).toBe(true)
    expect(onThePaper()).toBe('1 stroke')
  })

  it('leaves a key that comes from a button there: only the page body is nowhere', () => {
    paintOnCanvas()
    windowOf('log')
    drawALine()
    /* Tile, Fit all, a link in the nav — pressed, and still holding the focus */
    const tile = outsideEverything()
    fireEvent.pointerDown(tile)
    fireEvent.focusIn(tile)

    expect(ctrlZFrom(tile)).toBe(true)
    expect(onThePaper()).toBe('1 stroke')
  })
})

describe('Ctrl+Z while the map maker has the room', () => {
  /* the paper and every tool are put away, and a stroke nobody can see was going with each press */
  it('leaves the drawing underneath alone, and takes it back once the map is closed', async () => {
    render(<PaintRoom viewer={VISITOR} />)
    drawALine()
    expect(onThePaper()).toBe('1 stroke')
    fireEvent.click(screen.getByRole('button', { name: /Make a map/ }))
    const back = await screen.findByRole('button', { name: /Close the map maker/ })
    /* ⚠️ false, though nothing here is undone: left to the browser, the key goes to the last field
       typed in and takes away the map's name. From a field it is the field's */
    expect(ctrlZ()).toBe(false)
    expect(ctrlZFrom(document.querySelector('input[type="range"]') as Element)).toBe(false)
    expect(
      ctrlZFrom(document.querySelector('input[type="text"], input:not([type])') as Element),
    ).toBe(true)
    fireEvent.click(back)
    expect(onThePaper()).toBe('1 stroke')
    expect(ctrlZ()).toBe(false)
    expect(onThePaper()).toBe('0 strokes')
  })
})

describe('Paint’s other keys on the canvas', () => {
  it('does not rub out the selection for a Backspace pressed in another window', () => {
    paintOnCanvas()
    const inLog = windowOf('log')
    drawALine()
    fireEvent.click(screen.getByRole('button', { name: '⬚ Select' }))
    fireEvent.keyDown(paper(), { key: 'a', ctrlKey: true })

    fireEvent.focusIn(inLog)
    expect(fireEvent.keyDown(inLog, { key: 'Backspace' })).toBe(true)
    expect(onThePaper()).toBe('1 stroke')

    /* the control: the same key with the hands back in Paint does delete what is selected */
    fireEvent.pointerDown(screen.getByRole('button', { name: '⬚ Select' }))
    fireEvent.keyDown(paper(), { key: 'Backspace' })
    expect(onThePaper()).toBe('0 strokes')
  })

  it('does not close the morph studio for an Escape meant for the window beside it', () => {
    paintOnCanvas()
    const inLog = windowOf('log')
    drawALine()
    fireEvent.click(screen.getByRole('button', { name: '〰 Morph' }))
    expect(screen.queryByRole('region', { name: 'Morph' })).toBeTruthy()

    fireEvent.pointerDown(inLog)
    fireEvent.keyDown(document.body, { key: 'Escape' })
    expect(screen.queryByRole('region', { name: 'Morph' })).toBeTruthy()

    /* the control: the same key, from the same nowhere, once the hands are back in Paint */
    fireEvent.pointerDown(screen.getByRole('region', { name: 'Morph' }))
    fireEvent.keyDown(document.body, { key: 'Escape' })
    expect(screen.queryByRole('region', { name: 'Morph' })).toBeNull()
  })
})

/**
 * The Try field — "▶ Walk it around" in the minion guide — is a second key listener the room
 * owns, and it takes letters: W A S D to walk, F and G, 1 2 3.
 *
 * ⚠️ ITS LOOP IS TURNED BY HAND. The creature moves once a frame, and whether a frame has happened
 * by the next line of a test is the machine's business; `frames(n)` runs exactly n of them, 16ms
 * apart, so "it walked" and "it stood still" are both things that were waited for.
 */
describe('the Try field’s keys', () => {
  let waiting: FrameRequestCallback[] = []
  let clock = 0
  const frames = (n: number) => {
    for (let i = 0; i < n; i++) {
      const due = waiting
      waiting = []
      clock += 16
      act(() => due.forEach((f) => f(clock)))
    }
  }
  beforeEach(() => {
    waiting = []
    clock = performance.now()
    vi.stubGlobal('requestAnimationFrame', (f: FrameRequestCallback) => waiting.push(f))
    vi.stubGlobal('cancelAnimationFrame', () => undefined)
  })
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  /** a stroke, the guide built on it, and the field: the way a person gets to it */
  const walkItAround = () => {
    drawALine()
    fireEvent.click(screen.getByRole('button', { name: '🐾 Make a minion' }))
    fireEvent.click(screen.getByRole('button', { name: 'Keep drawing' }))
    fireEvent.click(screen.getByRole('button', { name: '▶ Walk it around' }))
    frames(2)
  }
  /** how far across the field the creature is standing, as the page places it */
  const across = () =>
    parseFloat((document.querySelector('.try-field-pet') as HTMLElement).style.left)
  /** a box to type in, in the window beside Paint */
  const boxIn = (inside: HTMLElement) => inside.appendChild(document.createElement('input'))

  it('lets a letter typed in the window beside it reach the box, and stands still', () => {
    paintOnCanvas()
    const chat = boxIn(windowOf('chat'))
    walkItAround()
    const stood = across()
    fireEvent.pointerDown(chat)
    fireEvent.focusIn(chat)

    /* true = nobody prevented it, which for a letter is the letter arriving in the box */
    expect(fireEvent.keyDown(chat, { key: 'd' })).toBe(true)
    expect(fireEvent.keyDown(chat, { key: '1' })).toBe(true)
    expect(fireEvent.keyDown(chat, { key: 'f' })).toBe(true)
    frames(12)
    expect(across()).toBe(stood)
  })

  /* the press on Paint's title bar takes no focus, so the box next door still has the letters */
  it('and still lets them reach it after a press in here that left the focus in the box', () => {
    paintOnCanvas()
    const chat = boxIn(windowOf('chat'))
    walkItAround()
    const stood = across()
    fireEvent.focusIn(chat)
    fireEvent.pointerDown(document.querySelector('[data-czid="paint"]') as HTMLElement)

    expect(fireEvent.keyDown(chat, { key: 'd' })).toBe(true)
    frames(12)
    expect(across()).toBe(stood)
  })

  it('walks for the same letter pressed with the hands in Paint', () => {
    paintOnCanvas()
    boxIn(windowOf('chat'))
    walkItAround()
    const stood = across()
    fireEvent.pointerDown(document.querySelector('.try-field') as HTMLElement)

    expect(fireEvent.keyDown(document.body, { key: 'd' })).toBe(false)
    frames(12)
    /* D is right, and further right is further across */
    expect(across()).toBeGreaterThan(stood)
  })

  it('lets go of a key that comes up after the hands have moved next door', () => {
    paintOnCanvas()
    const chat = boxIn(windowOf('chat'))
    walkItAround()
    fireEvent.pointerDown(document.querySelector('.try-field') as HTMLElement)
    fireEvent.keyDown(document.body, { key: 'd' })
    frames(6)

    /* still holding D, a press in Chat's box — and the finger comes up there */
    fireEvent.pointerDown(chat)
    fireEvent.focusIn(chat)
    fireEvent.keyUp(chat, { key: 'd' })
    /* half a second: more than it takes a creature with weight to come to rest */
    frames(30)
    const rested = across()
    frames(12)
    expect(across()).toBe(rested)
  })

  it('and as a page of its own still walks, wherever the last press on the page was', () => {
    render(<PaintRoom viewer={VISITOR} />)
    walkItAround()
    const stood = across()
    fireEvent.pointerDown(outsideEverything())

    expect(fireEvent.keyDown(document.body, { key: 'd' })).toBe(false)
    frames(12)
    expect(across()).toBeGreaterThan(stood)
  })
})

describe('Paint in a window the real canvas drew', () => {
  /* happy-dom lays nothing out, and a canvas with no size tiles its windows at NaN */
  const sized = { clientWidth: 1200, clientHeight: 800 } as const
  const real: Partial<Record<keyof typeof sized, PropertyDescriptor | undefined>> = {}
  beforeEach(() => {
    for (const key of Object.keys(sized) as Array<keyof typeof sized>) {
      real[key] = Object.getOwnPropertyDescriptor(HTMLElement.prototype, key)
      Object.defineProperty(HTMLElement.prototype, key, {
        configurable: true,
        get: () => sized[key],
      })
    }
  })
  afterEach(() => {
    for (const key of Object.keys(sized) as Array<keyof typeof sized>) {
      const was = real[key]
      if (was) Object.defineProperty(HTMLElement.prototype, key, was)
      else Reflect.deleteProperty(HTMLElement.prototype, key)
    }
  })

  /**
   * ⚠️ NOTHING ABOVE THIS ASKS THE CANVAS. Every other test here draws Paint's window itself and
   * writes 'paint' on both sides by hand — the id on the box and the id the room is told. This one
   * lets CircuitCanvas do both, so a canvas that started naming its windows some other way would
   * show up here as the plainest failure there is: a stroke that Ctrl+Z no longer takes back.
   */
  it('takes a stroke back for its own Ctrl+Z, and leaves one pressed in the window beside it', () => {
    render(
      <CircuitCanvas
        panes={[
          { id: 'paint', title: 'Paint', node: <PaintRoom viewer={VISITOR} /> },
          { id: 'log', title: 'Log', node: <button>in the log</button> },
        ]}
      />,
    )
    drawALine()
    expect(onThePaper()).toBe('1 stroke')

    const inLog = screen.getByRole('button', { name: 'in the log' })
    fireEvent.focusIn(inLog)
    expect(ctrlZFrom(inLog)).toBe(true)
    expect(onThePaper()).toBe('1 stroke')

    fireEvent.pointerDown(screen.getByRole('button', { name: '✕ Clear' }))
    expect(ctrlZ()).toBe(false)
    expect(onThePaper()).toBe('0 strokes')
  })
})

describe('Ctrl+Z with Paint as the page, off the canvas', () => {
  it('takes the stroke back from nowhere in particular', () => {
    render(<PaintRoom viewer={VISITOR} />)
    drawALine()
    expect(onThePaper()).toBe('1 stroke')

    expect(ctrlZ()).toBe(false)
    expect(onThePaper()).toBe('0 strokes')
  })

  it('and after a press anywhere else on the page, where nothing else has an undo', () => {
    render(<PaintRoom viewer={VISITOR} />)
    drawALine()
    fireEvent.pointerDown(outsideEverything())

    ctrlZ()
    expect(onThePaper()).toBe('0 strokes')
  })

  it('and with the focus on a button that is not Paint’s', () => {
    render(<PaintRoom viewer={VISITOR} />)
    drawALine()
    const nav = outsideEverything()
    fireEvent.focusIn(nav)

    ctrlZFrom(nav)
    expect(onThePaper()).toBe('0 strokes')
  })

  it('and whatever another listener on the page did with the key', () => {
    render(<PaintRoom viewer={VISITOR} />)
    drawALine()
    fireEvent.pointerDown(outsideEverything())
    document.body.addEventListener('keydown', answered)

    ctrlZ()
    expect(onThePaper()).toBe('0 strokes')
  })
})
