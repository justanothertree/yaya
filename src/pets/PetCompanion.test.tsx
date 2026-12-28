// @vitest-environment happy-dom
import { act, cleanup, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * The pet in the corner steps aside while something a person can press is under it, and comes
 * back when the corner clears — rendered, with `document.elementsFromPoint` standing in for the
 * page. Gemini found it over Chat's Send, Paint's Tools, Back to top and the footer's links.
 */
vi.mock('./PetView', () => ({ PetView: () => <span data-testid="pet" /> }))
/* stable snapshots: useSyncExternalStore loops on a store that answers a new object every call */
const MINE = [{ id: 'p1', name: 'Blob', at: 0, art: { strokes: [] } }]
const WANT = { on: true, name: 'Blob', size: 1 }
vi.mock('./pets', () => ({
  pets: () => MINE,
  subscribePets: () => () => {},
}))
vi.mock('./companion', () => ({
  companion: () => WANT,
  subscribeCompanion: () => () => {},
  setCompanion: () => {},
  cornerSize: () => 120,
}))

const { PetCompanion } = await import('./PetCompanion')

let underneath: Element[] = []
beforeEach(() => {
  vi.useFakeTimers()
  underneath = []
  document.elementsFromPoint = () => underneath
  /* happy-dom lays nothing out; give the frame a box in the corner */
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
    left: 1000,
    top: 700,
    right: 1182,
    bottom: 862,
    width: 182,
    height: 162,
    x: 1000,
    y: 700,
    toJSON: () => ({}),
  } as DOMRect)
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

const frame = () => document.querySelector('.pet-corner') as HTMLElement
const body = () => document.querySelector('.pet-corner-body') as HTMLElement & { inert: boolean }
/* a microtask first: a MutationObserver hears a change one microtask after it happens */
const wait = (ms: number) =>
  act(async () => {
    await Promise.resolve()
    vi.advanceTimersByTime(ms)
    await Promise.resolve()
  })

describe('the pet in the corner', () => {
  it('stays when the corner is clear', async () => {
    underneath = [document.body]
    render(<PetCompanion />)
    await wait(100)
    expect(frame().classList.contains('is-aside')).toBe(false)
    expect(body().inert).toBe(false)
  })

  it('steps aside from a control, out of reach of a keyboard, and comes back when it clears', async () => {
    const send = document.createElement('button')
    send.textContent = 'Send'
    underneath = [send, document.body]
    render(<PetCompanion />)
    await wait(100)
    expect(frame().classList.contains('is-aside')).toBe(true)
    expect(body().inert).toBe(true)

    /* the conversation closes: the page settles a moment after the scroll that moved it */
    underneath = [document.body]
    window.dispatchEvent(new Event('scroll'))
    await wait(100)
    expect(frame().classList.contains('is-aside')).toBe(true)
    await wait(150)
    expect(frame().classList.contains('is-aside')).toBe(false)
    expect(body().inert).toBe(false)
  })

  it('does not count its own buttons, which are always under it', async () => {
    render(<PetCompanion />)
    underneath = [...document.querySelectorAll('.pet-corner button'), document.body]
    window.dispatchEvent(new Event('resize'))
    await wait(250)
    expect(frame().classList.contains('is-aside')).toBe(false)
  })

  /* a room that redraws its markup every few frames never stops changing: rationed, not waited out */
  it('still asks while the page never stops changing', async () => {
    underneath = [document.body]
    render(<PetCompanion />)
    await wait(100)
    underneath = [document.createElement('button')]
    for (let i = 0; i < 12; i++) {
      document.body.appendChild(document.createElement('i'))
      await wait(100)
    }
    expect(frame().classList.contains('is-aside')).toBe(true)
  })

  it('hears a room change and the page changing under it', async () => {
    underneath = [document.body]
    render(<PetCompanion />)
    await wait(100)
    const tools = document.createElement('button')
    underneath = [tools]
    document.body.appendChild(document.createElement('div'))
    await wait(300)
    expect(frame().classList.contains('is-aside')).toBe(true)
    underneath = [document.body]
    window.dispatchEvent(new Event('hashchange'))
    await wait(250)
    expect(frame().classList.contains('is-aside')).toBe(false)
  })
})
