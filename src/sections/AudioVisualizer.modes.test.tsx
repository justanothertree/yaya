// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * The clean looks, and what choosing a mode leaves behind.
 *
 * ⚠️ ASKED OF THE FRAME, NOT OF THE BUTTON. Canvases here are stand-ins that count what they were
 * told to do, and frames run when the test says so: "the mirror is off" is no wedge being clipped,
 * and "one picture is running" is one frame asked for.
 */

let reducedMotion = false
let onMotion: () => void = () => {}
let shared: { read: () => unknown; apply: (d: unknown) => void }

vi.mock('../audio/localMic', () => ({
  localMicOn: () => false,
  monitorOn: () => false,
  setMonitor: () => {},
  startLocalMic: async () => false,
  stopLocalMic: () => {},
}))
vi.mock('../voice/ringtone', () => ({ playCallSound: () => {} }))
vi.mock('../profile/audioBackdrop', () => ({ announceVizPrefs: () => {} }))
vi.mock('../ui/motion', () => ({
  motionReduced: () => reducedMotion,
  onMotionChange: (fn: () => void) => {
    onMotion = fn
    return () => {}
  },
}))
vi.mock('../party/useSharedWindow', () => ({
  useSharedWindow: (_k: string, _n: string, read: () => unknown, apply: (d: unknown) => void) => {
    shared = { read, apply }
    return {
      available: false,
      sharing: false,
      following: false,
      followingName: '',
      offers: [],
      push: () => {},
      share: () => {},
      stopSharing: () => {},
      follow: () => {},
      stopFollowing: () => {},
    }
  },
}))

const { registerTap } = await import('../audio/audioTap')
const { InCanvasWindow } = await import('../circuit/ui/canvasContext')
const { watchHands } = await import('../instrument/keyOwner')
const { AudioVisualizer } = await import('./AudioVisualizer')

let clips = 0
let turns: number[] = []
let copies = 0
/** a canvas context that draws nothing and counts the three marks an effect leaves */
function counting() {
  const gradient = { addColorStop: () => {} }
  return new Proxy({} as Record<string, unknown>, {
    get(at, key) {
      if (typeof key !== 'string') return undefined
      if (key in at) return at[key]
      if (key === 'clip') return () => clips++
      if (key === 'rotate') return (a: number) => turns.push(a)
      if (key === 'drawImage') return () => copies++
      if (key.startsWith('create')) return () => gradient
      return () => {}
    },
    set(at, key, value) {
      at[key as string] = value
      return true
    },
  })
}

/** frames waiting to run: how many there are is how many loops there are */
let waiting = new Map<number, FrameRequestCallback>()
let nextFrame = 1
let clock = 0
const real = {
  get: HTMLCanvasElement.prototype.getContext,
  raf: window.requestAnimationFrame,
  caf: window.cancelAnimationFrame,
  io: window.IntersectionObserver,
}
function frame() {
  const now = [...waiting.values()]
  waiting = new Map()
  clock += 16
  act(() => now.forEach((fn) => fn(performance.now() + clock)))
}
/** what one frame does, once the picture has settled */
function oneFrame() {
  frame()
  clips = 0
  copies = 0
  turns = []
  frame()
  return { clips, copies, turned: turns.some((a) => a !== 0) }
}

const music = () =>
  ({
    fftSize: 2048,
    frequencyBinCount: 1024,
    getByteFrequencyData: (into: Uint8Array) => into.fill(120),
    getByteTimeDomainData: (into: Uint8Array) => into.fill(140),
  }) as unknown as AnalyserNode

const cleanRow = () => within(screen.getByRole('group', { name: 'Clean' }))
const grid = () => within(screen.getByRole('group', { name: 'Visual style' }))
const tab = (name: RegExp) => fireEvent.click(screen.getByRole('tab', { name }))
const slider = (label: string) =>
  [...document.querySelectorAll<HTMLElement>('.viz-panel label')]
    .find((l) => l.textContent!.includes(label))!
    .querySelector('input')!
const note = () => screen.queryByText(/Clean is on/)

/** a panel somebody has played with: every effect this file looks for is on */
function played() {
  localStorage.setItem('viz_mode_v1', 'nebula')
  localStorage.setItem('viz_mirror_v1', '6')
  localStorage.setItem('viz_trail_v1', '0.8')
  localStorage.setItem('viz_spin_v1', '0.7')
  localStorage.setItem('viz_echo_v1', '0.5')
  localStorage.setItem('viz_depth_v1', '0.9')
  localStorage.setItem('viz_bloom_v1', '0.6')
  localStorage.setItem('viz_anchor_v1', '{"x":0.2,"y":0.3}')
}

beforeAll(() => {
  /* the first root in a document leaves listeners behind for good; pay that before counting */
  render(<div />)
  cleanup()
})
beforeEach(() => {
  localStorage.clear()
  reducedMotion = false
  clock = 0
  waiting = new Map()
  HTMLCanvasElement.prototype.getContext = counting as never
  window.requestAnimationFrame = (fn) => {
    waiting.set(nextFrame, fn)
    return nextFrame++
  }
  window.cancelAnimationFrame = (id) => void waiting.delete(id)
  window.IntersectionObserver = class {
    observe() {}
    disconnect() {}
  } as never
  /* one mode builds its web out of these, and happy-dom has none */
  vi.stubGlobal(
    'Path2D',
    class {
      moveTo() {}
      lineTo() {}
    },
  )
  registerTap('music', music())
})
afterEach(() => {
  cleanup()
  act(() => registerTap('music', null))
  HTMLCanvasElement.prototype.getContext = real.get
  window.requestAnimationFrame = real.raf
  window.cancelAnimationFrame = real.caf
  window.IntersectionObserver = real.io
  vi.unstubAllGlobals()
})

describe('the clean looks', () => {
  it('are a waveform, frequency bars and a glow, and picking one takes every effect off', () => {
    played()
    render(<AudioVisualizer />)
    expect(
      cleanRow()
        .getAllByRole('button')
        .map((b) => b.textContent),
    ).toEqual(['📊 Bars', '〰️ Wave', '🔆 Glow'])
    /* they are on to begin with, or the rest of this is about nothing */
    const before = oneFrame()
    expect(before.clips).toBe(6)
    expect(before.turned).toBe(true)
    expect(document.querySelector('.viz-anchor')).not.toBeNull()

    for (const name of [/Wave/, /Bars/]) {
      fireEvent.click(cleanRow().getByRole('button', { name }))
      expect(cleanRow().getByRole('button', { name }).getAttribute('aria-pressed')).toBe('true')
      /* one copy: the drawing onto the screen, and nothing composited over or under it */
      expect(oneFrame()).toEqual({ clips: 0, copies: 1, turned: false })
    }
    expect(document.querySelector('.viz-anchor')).toBeNull()
  })

  it('keep your settings, and any mode from the grid brings them back', () => {
    played()
    render(<AudioVisualizer />)
    fireEvent.click(cleanRow().getByRole('button', { name: /Bars/ }))
    /* the site background reads these two, so they hold what is on screen */
    expect(localStorage.getItem('viz_mirror_v1')).toBe('1')
    expect(localStorage.getItem('viz_trail_v1')).toBe('0')
    expect(localStorage.getItem('viz_spin_v1')).toBe('0.7')
    expect(grid().getByRole('button', { name: /Bars/ }).getAttribute('aria-pressed')).toBe('false')

    fireEvent.click(grid().getByRole('button', { name: /Bars/ }))
    expect(grid().getByRole('button', { name: /Bars/ }).getAttribute('aria-pressed')).toBe('true')
    expect(oneFrame()).toMatchObject({ clips: 6, turned: true })
    expect(localStorage.getItem('viz_mirror_v1')).toBe('6')
    expect(document.querySelector('.viz-anchor')).not.toBeNull()
  })

  it('last to the next visit, and the settings under them do too', () => {
    played()
    render(<AudioVisualizer />)
    fireEvent.click(cleanRow().getByRole('button', { name: /Wave/ }))
    cleanup()
    render(<AudioVisualizer />)
    expect(cleanRow().getByRole('button', { name: /Wave/ }).getAttribute('aria-pressed')).toBe(
      'true',
    )
    expect(oneFrame().clips).toBe(0)
    tab(/Motion/)
    fireEvent.change(slider('Depth'), { target: { value: '0.4' } })
    expect(oneFrame()).toMatchObject({ clips: 6, turned: true })
    expect(localStorage.getItem('viz_trail_v1')).toBe('0.8')
  })

  it('end when you move an effect, and not for colour, brightness or zoom', () => {
    render(<AudioVisualizer />)
    fireEvent.click(cleanRow().getByRole('button', { name: /Glow/ }))
    tab(/Look/)
    expect(note()).not.toBeNull()
    fireEvent.click(document.querySelectorAll('.viz-swatch')[4])
    fireEvent.change(slider('Brightness'), { target: { value: '0.5' } })
    expect(note()).not.toBeNull()
    tab(/Motion/)
    fireEvent.change(slider('Zoom'), { target: { value: '1.4' } })
    /* pressing a slider without moving it changes nothing, so it ends nothing */
    fireEvent.click(slider('Shake'))
    expect(note()).not.toBeNull()

    fireEvent.change(slider('Shake'), { target: { value: '0.5' } })
    expect(note()).toBeNull()
    /* and a button is an effect too */
    tab(/Modes/)
    fireEvent.click(cleanRow().getByRole('button', { name: /Glow/ }))
    tab(/Look/)
    fireEvent.click(screen.getByRole('button', { name: '4' }))
    expect(note()).toBeNull()
    expect(localStorage.getItem('viz_mirror_v1')).toBe('4')
  })

  it('travel with a shared or saved look, and one from before they existed is not clean', () => {
    played()
    render(<AudioVisualizer />)
    const old = shared.read() as Record<string, unknown>
    fireEvent.click(cleanRow().getByRole('button', { name: /Wave/ }))
    const sent = shared.read() as Record<string, unknown>
    /* your own dials travel under it, so whoever gets this look can take clean off too */
    expect(sent).toMatchObject({ mode: 'wave', clean: true, mirror: 6, trail: 0.8 })

    delete old.clean
    act(() => shared.apply(old))
    expect(oneFrame().clips).toBe(6)
    act(() => shared.apply(sent))
    expect(oneFrame().clips).toBe(0)
  })
})

describe('switching modes', () => {
  it('leaves one picture running however many are tried, and none once the room is left', () => {
    const held = { added: 0, removed: 0 }
    for (const at of [window, document] as EventTarget[]) {
      const add = at.addEventListener.bind(at)
      const drop = at.removeEventListener.bind(at)
      vi.spyOn(at, 'addEventListener').mockImplementation((type, fn, how) => {
        held.added++
        add(type, fn, how)
      })
      vi.spyOn(at, 'removeEventListener').mockImplementation((type, fn, how) => {
        held.removed++
        drop(type, fn, how)
      })
    }
    try {
      const { unmount } = render(<AudioVisualizer />)
      for (let i = 0; i < 6; i++) {
        for (const b of cleanRow().getAllByRole('button')) {
          fireEvent.click(b)
          frame()
          expect(waiting.size).toBe(1)
        }
      }
      for (const b of grid().getAllByRole('button')) {
        fireEvent.click(b)
        frame()
        expect(waiting.size, b.textContent!).toBe(1)
      }
      unmount()
      expect(waiting.size).toBe(0)
      expect(held.added).toBeGreaterThan(0)
      expect(held.removed).toBe(held.added)
    } finally {
      vi.restoreAllMocks()
    }
  })

  it('draws nothing at all with animations off, whichever is picked', () => {
    reducedMotion = true
    render(<AudioVisualizer />)
    for (const b of cleanRow().getAllByRole('button')) {
      fireEvent.click(b)
      expect(waiting.size, b.textContent!).toBe(0)
    }
    expect(document.querySelector('.viz-still')?.textContent).toMatch(/^Paused/)
    /* turned back on, it starts; turned off mid-picture, it stops */
    reducedMotion = false
    act(() => onMotion())
    expect(waiting.size).toBe(1)
    reducedMotion = true
    act(() => onMotion())
    expect(waiting.size).toBe(0)
  })

  it('on a silent stage keeps the ways out, and the controls that put the tray away', () => {
    act(() => registerTap('music', null))
    render(<AudioVisualizer />)
    for (const b of cleanRow().getAllByRole('button')) {
      fireEvent.click(b)
      frame()
      expect(document.querySelectorAll('.viz-start-doors > *')).toHaveLength(3)
      expect(screen.getByRole('button', { name: 'Hide the controls' })).toBeTruthy()
      expect(screen.getByRole('button', { name: 'Fullscreen' })).toBeTruthy()
    }
    /* put away, the arrow that brings them back is still there */
    fireEvent.click(screen.getByRole('button', { name: 'Hide the controls' }))
    expect(screen.queryByRole('tab')).toBeNull()
    expect(document.querySelectorAll('.viz-start-doors > *')).toHaveLength(3)
    fireEvent.click(screen.getByRole('button', { name: 'Show the controls' }))
    expect(cleanRow().getAllByRole('button')).toHaveLength(3)
  })

  it('a music stage gone quiet says so in one line, with the buttons as the rest of it', () => {
    act(() => registerTap('music', null))
    localStorage.setItem('viz_src_v1', 'music')
    render(<AudioVisualizer />)
    expect(document.querySelector('.viz-start-say')?.textContent).toBe(
      'Nothing playing on Music yet.',
    )
  })
})

describe('H and F', () => {
  const shut = () => screen.queryByRole('button', { name: 'Show the controls' }) !== null

  it('fold the controls away and fill the screen on the page of its own', () => {
    const full = vi.fn(async () => {})
    render(<AudioVisualizer />)
    document.querySelector<HTMLElement>('.viz-stage')!.requestFullscreen = full
    fireEvent.keyDown(document.body, { key: 'h' })
    expect(shut()).toBe(true)
    fireEvent.keyDown(document.body, { key: 'f' })
    expect(full).toHaveBeenCalledTimes(1)
  })

  it('are left to the Instrument while its keys are on the page, where letters are notes', () => {
    const full = vi.fn(async () => {})
    render(
      <>
        <div className="inst-keys" />
        <AudioVisualizer embedded />
      </>,
    )
    document.querySelector<HTMLElement>('.viz-stage')!.requestFullscreen = full
    fireEvent.keyDown(document.body, { key: 'h' })
    fireEvent.keyDown(document.body, { key: 'f' })
    expect(shut()).toBe(false)
    expect(full).not.toHaveBeenCalled()
    /* and it does not say it answers to them */
    expect(document.querySelector('[title*="(H)"], [title*="(F)"]')).toBeNull()
  })

  describe('on the canvas, with the Instrument in the next window', () => {
    let stop = () => {}
    /* the room with the keys is the one that watches the hands */
    beforeEach(() => void (stop = watchHands()))
    afterEach(() => stop())

    /** the keys in their own window, and the Visualiser wherever `where` puts it */
    const beside = (where: 'own window' | 'with the keys' | 'popped out') => {
      const full = vi.fn(async () => {})
      const viz = <AudioVisualizer embedded={where === 'with the keys'} />
      const inWindow = (id: string, inside: ReactNode) => (
        <div data-czid={id} data-testid={id}>
          <button>{id} button</button>
          <InCanvasWindow.Provider value={{ inWindow: true, paneId: id }}>
            {inside}
          </InCanvasWindow.Provider>
        </div>
      )
      render(
        <>
          <div data-testid="empty canvas" />
          {inWindow(
            'instrument',
            <>
              <div className="inst-keys" />
              {where === 'with the keys' && viz}
            </>,
          )}
          {where === 'own window' && inWindow('visualizer', viz)}
          {where === 'popped out' && <div data-testid="visualizer">{viz}</div>}
        </>,
      )
      document.querySelector<HTMLElement>('.viz-stage')!.requestFullscreen = full
      /** press H then F, and say which of the two did anything */
      const pressed = () => {
        const was = shut()
        full.mockClear()
        const at = document.activeElement ?? document.body
        fireEvent.keyDown(at, { key: 'h' })
        fireEvent.keyDown(at, { key: 'f' })
        return [shut() !== was, full.mock.calls.length === 1]
      }
      return pressed
    }
    const press = (id: string) => fireEvent.pointerDown(screen.getByTestId(id))

    it('answer in its own window, and leave a letter played in the other to the keys', () => {
      const pressed = beside('own window')
      /* nothing pressed anywhere yet, so a letter is a note */
      expect(pressed()).toEqual([false, false])
      press('visualizer')
      expect(pressed()).toEqual([true, true])
      press('instrument')
      expect(pressed()).toEqual([false, false])
      press('visualizer')
      expect(pressed()).toEqual([true, true])
      /* in no window, they go with the focus */
      press('empty canvas')
      expect(pressed()).toEqual([false, false])
      act(() => screen.getByRole('button', { name: 'visualizer button' }).focus())
      press('empty canvas')
      expect(pressed()).toEqual([true, true])
    })

    it('held, answer once: it is a long note as well', () => {
      const pressed = beside('own window')
      press('visualizer')
      const was = shut()
      const full = document.querySelector<HTMLElement>('.viz-stage')!.requestFullscreen
      for (const key of ['h', 'f']) {
        fireEvent.keyDown(document.body, { key })
        for (let i = 0; i < 4; i++) fireEvent.keyDown(document.body, { key, repeat: true })
      }
      expect(shut()).toBe(!was)
      expect(full).toHaveBeenCalledTimes(1)
      /* and the next press is a press of its own */
      expect(pressed()).toEqual([true, true])
      expect(shut()).toBe(was)
    })

    it.each(['with the keys', 'popped out'] as const)('are still left alone %s', (where) => {
      const pressed = beside(where)
      for (const id of where === 'popped out' ? ['visualizer', 'instrument'] : ['instrument']) {
        press(id)
        expect(pressed()).toEqual([false, false])
      }
    })
  })
})

describe('what is drawn beside the keys', () => {
  /** a source that counts the times it is read */
  const heard = () => {
    let reads = 0
    const node = {
      ...music(),
      getFloatTimeDomainData: () => {},
      getByteFrequencyData: (into: Uint8Array) => {
        reads++
        into.fill(120)
      },
    } as unknown as AnalyserNode
    return { node, reads: () => reads }
  }

  it('is the keys, with a track playing and Ringtone left chosen on the page', () => {
    localStorage.setItem('viz_src_v1', 'ring')
    const [track, ring, keys] = [heard(), heard(), heard()]
    act(() => {
      registerTap('music', track.node)
      registerTap('ring', ring.node)
      registerTap('instrument', keys.node)
    })
    try {
      render(<AudioVisualizer embedded />)
      frame()
      frame()
      expect(keys.reads()).toBeGreaterThan(0)
      expect([track.reads(), ring.reads()]).toEqual([0, 0])
    } finally {
      cleanup()
      act(() => {
        registerTap('ring', null)
        registerTap('instrument', null)
      })
    }
  })

  /* whoever follows it may have no instrument to watch. A look kept there is in start.test */
  it('is sent as All, and any other source as itself', () => {
    const sent = () => (shared!.read() as { src: string }).src
    render(<AudioVisualizer embedded />)
    expect(sent()).toBe('all')
    cleanup()
    localStorage.setItem('viz_src_inst_v1', 'ring')
    render(<AudioVisualizer embedded />)
    expect(sent()).toBe('ring')
    cleanup()
    /* on the page it is what it says */
    localStorage.setItem('viz_src_v1', 'instrument')
    render(<AudioVisualizer />)
    expect(sent()).toBe('instrument')
  })
})

describe('the pin on the picture', () => {
  /** the pin, on a picture 400 by 200 with its corner at the page's */
  function pinned() {
    played()
    render(<AudioVisualizer />)
    const pin = document.querySelector<HTMLElement>('.viz-anchor')!
    vi.spyOn(pin.closest('.viz-surface')!, 'getBoundingClientRect').mockReturnValue({
      left: 0,
      top: 0,
      width: 400,
      height: 200,
    } as DOMRect)
    return pin
  }
  const at = (pin: HTMLElement) => [pin.style.left, pin.style.top]
  const mouse = (clientX: number, clientY: number, more: object = {}) => ({
    pointerId: 1,
    pointerType: 'mouse',
    button: 0,
    buttons: 1,
    clientX,
    clientY,
    ...more,
  })

  it('goes where it is dragged, and stays when the button comes up', () => {
    const pin = pinned()
    const start = at(pin)
    fireEvent.pointerDown(pin, mouse(200, 100))
    fireEvent.pointerMove(pin, mouse(100, 50))
    expect(at(pin)).toEqual(['25%', '25%'])
    expect(at(pin)).not.toEqual(start)
    fireEvent.pointerUp(pin, mouse(100, 50, { buttons: 0 }))
    fireEvent.pointerMove(pin, mouse(300, 150))
    expect(at(pin)).toEqual(['25%', '25%'])
  })

  it('is not picked up by a right-click, whose menu takes the pointerup with it', () => {
    const pin = pinned()
    const start = at(pin)
    fireEvent.pointerDown(pin, mouse(200, 100, { button: 2, buttons: 2 }))
    fireEvent.pointerMove(pin, mouse(100, 50, { buttons: 2 }))
    expect(at(pin)).toEqual(start)
  })

  it('stops following a mouse that was let go of somewhere else', () => {
    const pin = pinned()
    const start = at(pin)
    fireEvent.pointerDown(pin, mouse(200, 100))
    fireEvent.pointerMove(pin, mouse(100, 50, { buttons: 0 }))
    fireEvent.pointerMove(pin, mouse(100, 50))
    expect(at(pin)).toEqual(start)
  })

  it('stops when the browser takes the pointer away, and for no other pointer', () => {
    const pin = pinned()
    const start = at(pin)
    fireEvent.pointerDown(pin, mouse(200, 100))
    fireEvent.pointerMove(pin, mouse(100, 50, { pointerId: 7 }))
    expect(at(pin)).toEqual(start)
    fireEvent.lostPointerCapture(pin, { pointerId: 7 })
    fireEvent.pointerMove(pin, mouse(300, 150))
    expect(at(pin)).toEqual(['75%', '75%'])
    fireEvent.lostPointerCapture(pin, { pointerId: 1 })
    fireEvent.pointerMove(pin, mouse(100, 50))
    expect(at(pin)).toEqual(['75%', '75%'])
  })

  it('still moves when the browser refuses the capture', () => {
    const pin = pinned()
    const refuse = vi.spyOn(HTMLElement.prototype, 'setPointerCapture').mockImplementation(() => {
      throw new DOMException('no such pointer', 'NotFoundError')
    })
    const said = vi.spyOn(console, 'error').mockImplementation(() => {})
    const hush = (e: Event) => e.preventDefault()
    window.addEventListener('error', hush)
    try {
      fireEvent.pointerDown(pin, mouse(200, 100, { pointerId: 99 }))
      fireEvent.pointerMove(pin, mouse(100, 50, { pointerId: 99 }))
      expect(at(pin)).toEqual(['25%', '25%'])
    } finally {
      window.removeEventListener('error', hush)
      said.mockRestore()
      refuse.mockRestore()
    }
  })
})
