// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * The room itself, driven by its keys. Everything is real but the sound: the synth here keeps a
 * list of what is ringing, by id, the way the real one does.
 */

const ringing = vi.hoisted(() => new Map<string, number>())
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
  noteOn: (id: string, _inst: string, midi: number) => void ringing.set(id, midi),
  noteOff: (id: string) => void ringing.delete(id),
  stopLive: () => {
    for (const id of [...ringing.keys()]) if (/^[kp]:/.test(id)) ringing.delete(id)
  },
  allNotesOff: () => ringing.clear(),
  closeSynth: () => ringing.clear(),
  wakeSynth: () => {},
}))
vi.mock('../audio/InstrumentScope', () => ({ InstrumentScope: () => null }))
vi.mock('../audio/audioHealth', async (real) => ({
  ...(await real<typeof import('../audio/audioHealth')>()),
  healthOn: () => false,
}))
vi.mock('./AudioVisualizer', () => ({ AudioVisualizer: () => null }))

const { InstrumentRoom } = await import('./InstrumentRoom')

const press = (key: string, code: string, on: EventTarget = document.body) =>
  fireEvent.keyDown(on as Element, { key, code })
const letGo = (key: string, code: string) => fireEvent.keyUp(document.body, { key, code })
const light = () => screen.getByRole('button', { name: /show the keyboard shortcuts/ })
const sheet = () => screen.queryByRole('dialog', { name: /Keyboard shortcuts/ })
const heldOnScreen = () => document.querySelectorAll('.inst-key.is-held').length

beforeEach(() => {
  localStorage.clear()
  ringing.clear()
})
afterEach(cleanup)

describe('the keyboard shortcuts', () => {
  it('open from the ⌨ light and close from it, from ✕ and from Escape', () => {
    render(<InstrumentRoom />)
    expect(sheet()).toBeNull()
    fireEvent.click(light())
    expect(sheet()).not.toBeNull()
    fireEvent.click(light())
    expect(sheet()).toBeNull()

    fireEvent.click(light())
    fireEvent.click(within(sheet()!).getByRole('button', { name: 'Close' }))
    expect(sheet()).toBeNull()

    fireEvent.click(light())
    press('Escape', 'Escape')
    expect(sheet()).toBeNull()
  })

  it('play under the sheet, which lights the one you press and says the note it is', () => {
    render(<InstrumentRoom />)
    fireEvent.click(light())
    press('c', 'KeyC')
    expect([...ringing.values()]).toEqual([64])
    const lit = sheet()!.querySelectorAll('.is-lit')
    expect([...lit].map((el) => el.textContent)).toEqual(['CE4'])
    letGo('c', 'KeyC')
    expect(ringing.size).toBe(0)
    expect(sheet()!.querySelector('.is-lit')).toBeNull()
  })

  it('say a scale’s own notes, and the kit’s own drums', () => {
    const said = () =>
      Object.fromEntries(
        [...sheet()!.querySelectorAll('.inst-help-key')].map((li) => [
          li.querySelector('kbd')!.textContent,
          li.querySelector('.inst-help-note')!.textContent,
        ]),
      )
    render(<InstrumentRoom />)
    fireEvent.change(screen.getByRole('combobox', { name: 'Scale' }), {
      target: { value: 'major' },
    })
    fireEvent.click(light())
    /* the second key of the layout is the second note of C major, whatever a piano has there */
    expect(said()).toMatchObject({ Z: 'C4', S: 'D4', X: 'E4' })
    cleanup()

    localStorage.clear()
    localStorage.setItem('instrument_v1', 'drums')
    render(<InstrumentRoom />)
    fireEvent.click(light())
    expect(said()).toMatchObject({ Z: 'Kick', S: 'Rim', X: 'Snare' })
  })

  it('a click leaves Space to the song rather than to the button it was on', () => {
    render(<InstrumentRoom />)
    const b = light()
    b.focus()
    fireEvent.click(b, { detail: 1 })
    press('Escape', 'Escape')
    expect(document.activeElement).not.toBe(b)
    /* from the keyboard it comes back, or the next Tab starts from the top of the page */
    b.focus()
    fireEvent.click(b, { detail: 0 })
    press('Escape', 'Escape')
    expect(document.activeElement).toBe(b)
  })
})

describe('a hand that never says it came up', () => {
  const chord = () => {
    press('z', 'KeyZ')
    press('c', 'KeyC')
    press('b', 'KeyB')
    fireEvent.pointerDown(document.querySelectorAll('.inst-key')[9], { pointerId: 7, button: 0 })
    expect(ringing.size).toBe(4)
    expect(heldOnScreen()).toBe(4)
  }
  const ways: Array<[string, () => void]> = [
    ['the window losing focus', () => void window.dispatchEvent(new Event('blur'))],
    ['the page going away', () => void window.dispatchEvent(new Event('pagehide'))],
    [
      'the tab being hidden',
      () => {
        const was = Object.getOwnPropertyDescriptor(Document.prototype, 'visibilityState')
        Object.defineProperty(document, 'visibilityState', {
          configurable: true,
          get: () => 'hidden',
        })
        document.dispatchEvent(new Event('visibilitychange'))
        delete (document as unknown as Record<string, unknown>).visibilityState
        if (was) Object.defineProperty(Document.prototype, 'visibilityState', was)
      },
    ],
    ['Panic', () => void fireEvent.click(screen.getByRole('button', { name: /^Panic/ }))],
  ]
  it.each(ways)('%s silences a four-note chord and lets every key up', (_name, go) => {
    render(<InstrumentRoom />)
    chord()
    act(go)
    expect(ringing.size).toBe(0)
    expect(heldOnScreen()).toBe(0)
    /* and the next press is an ordinary one */
    press('z', 'KeyZ')
    expect(ringing.size).toBe(1)
    letGo('z', 'KeyZ')
    expect(ringing.size).toBe(0)
  })

  it('a cancelled finger lets go of its own note and leaves the others', () => {
    render(<InstrumentRoom />)
    chord()
    act(
      () =>
        void window.dispatchEvent(
          Object.assign(new Event('pointercancel'), { pointerId: 7, buttons: 0 }),
        ),
    )
    expect([...ringing.keys()].sort()).toEqual(['k:b', 'k:c', 'k:z'])
  })

  it('leaving the room mid-chord leaves nothing ringing', () => {
    const { unmount } = render(<InstrumentRoom />)
    chord()
    unmount()
    expect(ringing.size).toBe(0)
  })
})

it('twenty quick visits leave no listener, no timer and no note behind', () => {
  /* React's own listeners, and anything a module sets up once, are paid for by the first visit */
  render(<InstrumentRoom />).unmount()

  const live = new Map<string, number>()
  const undo: Array<() => void> = []
  for (const [name, on] of [
    ['window', window],
    ['document', document],
  ] as const) {
    const add = on.addEventListener
    const drop = on.removeEventListener
    const seen = new Map<unknown, Set<string>>()
    const key = (t: string, o: unknown) =>
      `${name} ${t} ${typeof o === 'object' ? !!(o as AddEventListenerOptions)?.capture : !!o}`
    on.addEventListener = function (this: EventTarget, t: string, f: never, o: never) {
      const k = key(t, o)
      const had = seen.get(f) ?? new Set<string>()
      if (!had.has(k)) live.set(k, (live.get(k) ?? 0) + 1)
      seen.set(f, had.add(k))
      add.call(this, t, f, o)
    } as never
    on.removeEventListener = function (this: EventTarget, t: string, f: never, o: never) {
      const k = key(t, o)
      if (seen.get(f)?.delete(k)) live.set(k, live.get(k)! - 1)
      drop.call(this, t, f, o)
    } as never
    undo.push(() => {
      on.addEventListener = add
      on.removeEventListener = drop
    })
  }
  const ticking = new Set<unknown>()
  const set = window.setInterval
  const clear = window.clearInterval
  window.setInterval = ((f: () => void, ms: number) => {
    const id = set.call(window, f, ms)
    ticking.add(id)
    return id
  }) as never
  window.clearInterval = ((id: never) => {
    ticking.delete(id)
    clear.call(window, id)
  }) as never
  undo.push(() => {
    window.setInterval = set
    window.clearInterval = clear
  })

  try {
    for (let i = 0; i < 20; i++) {
      const { unmount } = render(<InstrumentRoom />)
      /* a visit that did nothing would prove nothing */
      expect([...live.values()].reduce((a, b) => a + b, 0)).toBeGreaterThan(5)
      if (i % 2) press('z', 'KeyZ')
      if (i % 3 === 0) fireEvent.click(light())
      unmount()
    }
    expect([...live].filter(([, n]) => n > 0)).toEqual([])
    expect(ticking.size).toBe(0)
    expect(ringing.size).toBe(0)
  } finally {
    undo.forEach((f) => f())
  }
})

describe('a key pressed with no pointer', () => {
  const key = (name: string) => screen.getByRole('button', { name })

  it('plays a short note for Enter, Space or a screen reader, and lets it go', () => {
    vi.useFakeTimers()
    try {
      render(<InstrumentRoom />)
      /* what the browser sends for all three: a click with no count and no pointerdown */
      fireEvent.click(key('E4'), { detail: 0 })
      expect([...ringing.values()]).toEqual([64])
      expect(heldOnScreen()).toBe(1)
      act(() => void vi.advanceTimersByTime(400))
      expect(ringing.size).toBe(0)
      expect(heldOnScreen()).toBe(0)
    } finally {
      vi.useRealTimers()
    }
  })

  it('moves to the next key pressed, never holding two', () => {
    vi.useFakeTimers()
    try {
      render(<InstrumentRoom />)
      fireEvent.click(key('E4'), { detail: 0 })
      act(() => void vi.advanceTimersByTime(100))
      fireEvent.click(key('G4'), { detail: 0 })
      expect([...ringing.values()]).toEqual([67])
      /* the first press's timer must not cut the second short */
      act(() => void vi.advanceTimersByTime(200))
      expect([...ringing.values()]).toEqual([67])
      act(() => void vi.advanceTimersByTime(200))
      expect(ringing.size).toBe(0)
    } finally {
      vi.useRealTimers()
    }
  })

  it("is not played twice by a finger's own click", () => {
    render(<InstrumentRoom />)
    fireEvent.pointerDown(key('E4'), { pointerId: 1, pointerType: 'mouse', button: 0, buttons: 1 })
    fireEvent.pointerUp(window, { pointerId: 1 })
    expect(ringing.size).toBe(0)
    fireEvent.click(key('E4'), { detail: 1 })
    expect(ringing.size).toBe(0)
  })

  it('does not repeat while Enter is held down', () => {
    render(<InstrumentRoom />)
    expect(fireEvent.keyDown(key('E4'), { key: 'Enter', code: 'Enter', repeat: true })).toBe(false)
    expect(fireEvent.keyDown(key('E4'), { key: 'Enter', code: 'Enter' })).toBe(true)
  })

  it('is ended by leaving the room, and its timer goes with it', () => {
    vi.useFakeTimers()
    try {
      const room = render(<InstrumentRoom />)
      fireEvent.click(key('E4'), { detail: 0 })
      expect(ringing.size).toBe(1)
      room.unmount()
      expect(ringing.size).toBe(0)
      expect(vi.getTimerCount()).toBe(0)
    } finally {
      vi.useRealTimers()
    }
  })
})
