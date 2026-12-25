// @vitest-environment happy-dom
/**
 * The Lab's picker as it is mounted: which buttons a filter leaves, and that on a phone the toy you
 * choose is brought to you. catalog.test.ts asks the rule and bring.hook.test.ts asks the scroll;
 * this asks that the page uses them, with five toys standing in for all of them.
 */
import { StrictMode } from 'react'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

let friends: { id: string; name: string; sub: string }[] = []
vi.mock('./labDemos', () => ({
  DEMOS: ['chess', 'go', 'sand', 'fluid', 'sudoku'].map((id) => ({
    id,
    name: id,
    line: `the line of ${id}`,
    Demo: () => <button>{id} control</button>,
  })),
}))
vi.mock('../lab/feedback', async (orig) => ({ ...(await orig<object>()), labApi: () => null }))
vi.mock('../lab/LabFeedback', () => ({ LabFeedback: () => null }))
vi.mock('../lab/matches/YourGames', () => ({ YourGames: () => null }))
vi.mock('../lab/social/TourStrip', () => ({ TourStrip: () => null }))
vi.mock('../lab/social/BusPanel', () => ({ BusLine: () => null }))
vi.mock('../lab/social/where', () => ({
  useFriendsOnToys: () => friends,
  useLabMe: () => null,
}))

const { GpuLab } = await import('./GpuLab')

const pills = () =>
  [...document.querySelectorAll<HTMLElement>('.lab-picker button')].map((b) => b.dataset.toy)
const pill = (id: string) => document.querySelector<HTMLElement>(`[data-toy="${id}"]`)!
const kind = (name: RegExp) => screen.getByRole('button', { name })

/** each scroll the page asked for: what was brought, and how */
let brought: { on: string; how?: ScrollBehavior }[] = []
const scrolls = Element.prototype.scrollIntoView
beforeEach(() => {
  window.addEventListener('hashchange', onlyMeant)
  friends = []
  brought = []
  localStorage.clear()
  at('#lab')
  Element.prototype.scrollIntoView = function (this: Element, o) {
    brought.push({ on: this.className, how: (o as ScrollIntoViewOptions).behavior })
  }
})
afterEach(() => {
  cleanup()
  window.removeEventListener('hashchange', onlyMeant)
  Element.prototype.scrollIntoView = scrolls
  document.documentElement.style.removeProperty('--mnav-h')
})
/**
 * ⚠️ HAPPY-DOM FIRES A HASHCHANGE FOR history.replaceState, AND NO BROWSER DOES. The Lab hears one as
 * a link pressed inside it and answers with the very scroll the arrival tests ask for, so those
 * passed with the arrival's own code taken out. Swallowed here, ahead of the Lab's own listener;
 * `linkPressed` is the one that is meant.
 */
let meant = false
const onlyMeant = (e: Event) => void (meant || e.stopImmediatePropagation())
const at = (hash: string) => history.replaceState(null, '', hash)
const linkPressed = (hash: string) => {
  at(hash)
  meant = true
  fireEvent(window, new Event('hashchange'))
  meant = false
}
/** the bottom nav is up, as MobileNav says it */
const onAPhone = () => document.documentElement.style.setProperty('--mnav-h', '66px')
const frame = () => act(() => new Promise<void>((r) => requestAnimationFrame(() => r())))

describe('a filter leaves only its own kind', () => {
  it('draws every toy under All, and says how many from the list itself', () => {
    render(<GpuLab />)
    expect(pills()).toEqual(['chess', 'go', 'sand', 'fluid', 'sudoku'])
    expect(kind(/^All /).textContent).toBe('All 5')
  })
  it('takes the other kinds away rather than fading them, and All puts them back', () => {
    render(<GpuLab />)
    fireEvent.click(kind(/Board/))
    expect(pills()).toEqual(['chess', 'go'])
    expect(document.querySelectorAll('.lab-other')).toHaveLength(0)
    fireEvent.click(kind(/^All /))
    expect(pills()).toHaveLength(5)
  })
  it('keeps the toy on screen, faded and still pressed, until you leave it', () => {
    at('#lab?demo=sand')
    render(<GpuLab />)
    fireEvent.click(kind(/Board/))
    expect(pills()).toEqual(['chess', 'go', 'sand'])
    expect(pill('sand').className).toContain('lab-other')
    expect(pill('sand').getAttribute('aria-pressed')).toBe('true')
    fireEvent.click(pill('go'))
    expect(pills()).toEqual(['chess', 'go'])
  })
  it('keeps a toy a friend is on, faded, with who is there', () => {
    friends = [{ id: 'ann', name: 'Ann', sub: 'fluid' }]
    render(<GpuLab />)
    fireEvent.click(kind(/Board/))
    expect(pills()).toEqual(['chess', 'go', 'fluid'])
    expect(pill('fluid').className).toContain('lab-other')
    expect(pill('fluid').textContent).toContain('Ann is here')
  })
})

describe('on a phone, the toy you choose is brought to you', () => {
  it('scrolls to the toy’s line on a pick', () => {
    onAPhone()
    render(<GpuLab />)
    fireEvent.click(pill('sand'))
    expect(brought[0]).toEqual({ on: 'lab-line', how: 'smooth' })
    expect(document.querySelector('.lab-line')?.textContent).toContain('the line of sand')
  })
  it('and on arriving at an address that names a toy, at once', async () => {
    onAPhone()
    at('#lab?demo=sand')
    render(<GpuLab />)
    await frame()
    expect(brought[0]).toEqual({ on: 'lab-line', how: 'auto' })
  })
  /* the Lab writes the toy into a plain #lab as it opens, so by the next frame the address names one
     whichever way you came: only the one you came WITH is a link */
  it('but not on a plain #lab, which opens on the picker', async () => {
    onAPhone()
    /* strict, as the site is in development: every effect runs twice, the second time with the
       toy already written into the address. A toy this list has, or the address written would
       name one it does not and nothing would be brought for that reason instead */
    localStorage.setItem('lab_demo_v1', 'sand')
    render(<GpuLab />, { wrapper: StrictMode })
    await frame()
    expect(location.hash).toBe('#lab?demo=sand')
    expect(brought).toEqual([])
  })
  it('and for a link pressed while the Lab is open, which changes only the address', () => {
    onAPhone()
    render(<GpuLab />)
    linkPressed('#lab?demo=fluid')
    expect(brought[0]).toEqual({ on: 'lab-line', how: 'auto' })
    expect(document.querySelector('.lab-line')?.textContent).toContain('the line of fluid')
  })
  it('nor for an address naming no toy the Lab has', async () => {
    onAPhone()
    at('#lab?demo=nothing')
    render(<GpuLab />)
    await frame()
    expect(brought).toEqual([])
  })
  it('never on a desktop, where there is no bottom nav', async () => {
    at('#lab?demo=sand')
    render(<GpuLab />)
    await frame()
    fireEvent.click(pill('go'))
    expect(brought).toEqual([])
  })
  it('never in a canvas window over another page, whose scroll is not the Lab’s', () => {
    onAPhone()
    at('#paint')
    render(<GpuLab />)
    fireEvent.click(pill('go'))
    expect(brought).toEqual([])
  })
})
