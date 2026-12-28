// @vitest-environment happy-dom
/**
 * The Lab's picker as it is mounted: which buttons a filter leaves, that on a phone the toy you
 * choose is brought to you and the focus with it, and that coming back to the Lab is not.
 * catalog.test.ts asks the rule and bring.hook.test.ts asks the scroll; this asks that the page
 * uses them, with five toys standing in for all of them.
 */
import { StrictMode, type ReactNode } from 'react'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

let friends: { id: string; name: string; sub: string }[] = []
vi.mock('./labDemos', () => ({
  DEMOS: ['chess', 'go', 'sand', 'fluid', 'sudoku'].map((id) => ({
    id,
    name: id,
    line: `the line of ${id}`,
    // Go is the one with a stage, for the tests that lay it out taller than the screen
    Demo: () =>
      id === 'go' ? (
        <div>
          <div className="levels">
            <button>go control</button>
          </div>
          <div className="lab-stage" />
        </div>
      ) : (
        <button>{id} control</button>
      ),
  })),
}))
vi.mock('../lab/feedback', async (orig) => ({ ...(await orig<object>()), labApi: () => null }))
vi.mock('../lab/LabFeedback', () => ({ LabFeedback: () => null }))
/** what stands where Your games does: links inside the Lab that name a toy */
let rows: ReactNode = null
vi.mock('../lab/matches/YourGames', () => ({ YourGames: () => rows }))
vi.mock('../lab/social/TourStrip', () => ({ TourStrip: () => null }))
vi.mock('../lab/social/BusPanel', () => ({ BusLine: () => null }))
vi.mock('../lab/social/where', () => ({
  useFriendsOnToys: () => friends,
  useLabMe: () => null,
}))

const { GpuLab } = await import('./GpuLab')

/** Your games is a member's */
const MEMBER = { authed: true, suspended: false, isAdmin: false }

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
  rows = null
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
/** Back or Forward to an entry the Lab has shown: its address and the state it was left with */
const backTo = (hash: string, state: unknown) => linkPressed(hash, state)
const linkPressed = (hash: string, state: unknown = null) => {
  history.replaceState(state, '', hash)
  meant = true
  fireEvent(window, new Event('hashchange'))
  meant = false
}
/** the bottom nav is up, as MobileNav says it */
const onAPhone = () => document.documentElement.style.setProperty('--mnav-h', '66px')
const frame = () => act(() => new Promise<void>((r) => requestAnimationFrame(() => r())))

/** what a reload leaves: the entry and its state are kept, and the page is a new one */
const reload = () => {
  cleanup()
  brought = []
}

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
  it('hands the focus to the next button when a friend leaving takes the one that had it', async () => {
    friends = [{ id: 'ann', name: 'Ann', sub: 'fluid' }]
    const { rerender } = render(<GpuLab />)
    fireEvent.click(kind(/Board/))
    pill('fluid').focus()
    const focus = vi.spyOn(HTMLElement.prototype, 'focus')
    friends = []
    rerender(<GpuLab />)
    await frame()
    expect(pills()).toEqual(['chess', 'go'])
    expect(document.activeElement).toBe(pill('go'))
    /* and the page is not taken up to the buttons: you may be a screen below, playing */
    expect(focus.mock.calls).toEqual([[{ preventScroll: true }]])
    focus.mockRestore()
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
  it('and watches the whole page while it settles, since the line itself never changes size', () => {
    const watched: Element[] = []
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe = (el: Element) => void watched.push(el)
        disconnect = () => {}
      },
    )
    onAPhone()
    render(<GpuLab />)
    fireEvent.click(pill('sand'))
    vi.unstubAllGlobals()
    expect(watched).toEqual([document.body])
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
  it('and for a link pressed while the Lab is open, which changes only the address', async () => {
    onAPhone()
    render(<GpuLab />)
    linkPressed('#lab?demo=fluid')
    await frame()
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
  it('never on a desktop, where there is no bottom nav, and the focus stays where it was', async () => {
    render(<GpuLab />)
    await frame()
    pill('go').focus()
    fireEvent.click(pill('go'))
    expect(brought).toEqual([])
    expect(document.activeElement).toBe(pill('go'))
  })
  it('never in a canvas window over another page, whose scroll is not the Lab’s', () => {
    onAPhone()
    at('#paint')
    render(<GpuLab />)
    fireEvent.click(pill('go'))
    expect(brought).toEqual([])
  })
})

describe('and the focus goes with it, so the next Tab is into the toy', () => {
  const line = () => document.querySelector('.lab-line')
  it('from the button that was pressed', () => {
    onAPhone()
    render(<GpuLab />)
    pill('sand').focus()
    fireEvent.click(pill('sand'))
    expect(document.activeElement).toBe(line())
  })
  it('and from the page App focuses when it changes section', async () => {
    onAPhone()
    at('#lab?demo=sand')
    render(
      <main tabIndex={-1} ref={(el) => el?.focus()}>
        <GpuLab />
      </main>,
    )
    await frame()
    expect(document.activeElement).toBe(line())
  })
  it.each([
    ['the toy', 'chess control'],
    ['a control outside the Lab', 'elsewhere'],
  ])('but never out of %s', async (_, name) => {
    onAPhone()
    render(
      <>
        <button>elsewhere</button>
        <GpuLab />
      </>,
    )
    const had = screen.getByRole('button', { name })
    had.focus()
    linkPressed('#lab?demo=chess')
    await frame()
    expect(brought.length).toBeGreaterThan(0)
    expect(document.activeElement).toBe(had)
  })
  it('and nobody’s focus is taken when nothing had it', async () => {
    onAPhone()
    at('#lab?demo=sand')
    render(<GpuLab />)
    await frame()
    expect(brought.length).toBeGreaterThan(0)
    expect(document.activeElement).toBe(document.body)
  })
})

/* a third of the toys, on a phone, do not rest on their line: the row at the top is one of their own,
   and it goes when the toy does */
describe('and from a toy that rests on one of its own rows', () => {
  const line = () => document.querySelector('.lab-line')
  const stage = () => document.querySelector('.lab-stage')
  /** Go laid out so that the page rests on its stage, and every other toy on its line */
  beforeEach(() => {
    const at: Record<string, [number, number]> = { levels: [53, 89], 'lab-stage': [102, 860] }
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: Element,
    ) {
      const [top, bottom] = at[this.className] ?? [0, 40]
      return new DOMRect(0, top, 360, bottom - top)
    })
    vi.spyOn(window, 'innerHeight', 'get').mockReturnValue(800)
    onAPhone()
  })
  afterEach(() => void vi.restoreAllMocks())
  const press = (id: string) => {
    pill(id).focus()
    fireEvent.click(pill(id))
  }

  it('goes to the row of the toy you picked, not of the one you left', () => {
    render(<GpuLab />)
    press('go')
    expect(brought[0]).toEqual({ on: 'lab-stage', how: 'smooth' })
    expect(document.activeElement).toBe(stage())
  })
  it('and to the line of the next one, never to its first button', async () => {
    render(<GpuLab />)
    press('go')
    brought = []
    press('chess')
    await frame()
    expect(brought.map((b) => b.on)).not.toContain('lab-stage')
    expect(document.activeElement).toBe(line())
  })
  it('and Back gives it to the link that brought you, not to the toy', async () => {
    rows = <a href="#lab?demo=go">a match</a>
    render(<GpuLab viewer={MEMBER} />)
    await frame()
    const left = history.state as unknown
    screen.getByText('a match').focus()
    linkPressed('#lab?demo=go')
    await frame()
    expect(document.activeElement).toBe(stage())
    press('chess')
    backTo('#lab?demo=sand', left)
    await frame()
    expect(document.activeElement).toBe(screen.getByText('a match'))
  })
  it('or to the button you pressed, where nothing had it when the link came', async () => {
    render(<GpuLab />)
    await frame()
    const left = history.state as unknown
    linkPressed('#lab?demo=chess')
    await frame()
    press('go')
    backTo('#lab?demo=sand', left)
    await frame()
    expect(document.activeElement).toBe(pill('go'))
  })
})

describe('coming back to the Lab leaves the page where the browser puts it', () => {
  it('on reloading a plain #lab, whose toy the Lab wrote in itself', async () => {
    onAPhone()
    localStorage.setItem('lab_demo_v1', 'sand')
    render(<GpuLab />)
    await frame()
    reload()
    expect(location.hash).toBe('#lab?demo=sand')
    render(<GpuLab />)
    await frame()
    expect(brought).toEqual([])
  })
  it('and on reloading a link that named one, which went to it the first time', async () => {
    onAPhone()
    at('#lab?demo=sand')
    render(<GpuLab />, { wrapper: StrictMode })
    await frame()
    expect(brought[0]).toEqual({ on: 'lab-line', how: 'auto' })
    reload()
    render(<GpuLab />, { wrapper: StrictMode })
    await frame()
    expect(brought).toEqual([])
  })
  it('on Back from another page', async () => {
    onAPhone()
    at('#lab?demo=sand')
    render(<GpuLab />)
    await frame()
    cleanup()
    brought = []
    render(<GpuLab />)
    await frame()
    expect(brought).toEqual([])
  })
  it('and on Back inside the Lab, which still shows the toy it goes back to', async () => {
    onAPhone()
    at('#lab?demo=sand')
    render(<GpuLab />)
    await frame()
    const left = history.state as unknown
    linkPressed('#lab?demo=chess&match=1')
    const forward = history.state as unknown
    brought = []
    backTo('#lab?demo=sand', left)
    expect(document.querySelector('.lab-line')?.textContent).toContain('the line of sand')
    backTo('#lab?demo=chess&match=1', forward)
    expect(document.querySelector('.lab-line')?.textContent).toContain('the line of chess')
    expect(brought).toEqual([])
  })
  /* the browser's own Back button sends the page no touch and no key, so nothing else ends it */
  it('and on Back while the link before it is still settling', async () => {
    const resized: (() => void)[] = []
    vi.stubGlobal(
      'ResizeObserver',
      class {
        on = true
        constructor(cb: () => void) {
          resized.push(() => this.on && cb())
        }
        observe() {}
        disconnect() {
          this.on = false
        }
      },
    )
    onAPhone()
    render(<GpuLab />)
    await frame()
    const left = history.state as unknown
    linkPressed('#lab?demo=chess&match=1')
    await frame()
    brought = []
    resized.forEach((r) => r())
    expect(brought).toHaveLength(1)
    brought = []
    backTo('#lab?demo=sand', left)
    resized.forEach((r) => r())
    vi.unstubAllGlobals()
    expect(brought).toEqual([])
  })
  it('and gives the focus back to the link that was pressed', async () => {
    onAPhone()
    rows = <a href="#lab?demo=go">a match</a>
    render(<GpuLab viewer={MEMBER} />)
    await frame()
    const left = history.state as unknown
    const row = screen.getByText('a match')
    row.focus()
    linkPressed('#lab?demo=go')
    await frame()
    expect(document.activeElement).toBe(document.querySelector('.lab-line'))
    const focus = vi.spyOn(HTMLElement.prototype, 'focus')
    backTo('#lab?demo=chess', left)
    expect(document.activeElement).toBe(row)
    expect(focus.mock.calls).toEqual([[{ preventScroll: true }]])
    focus.mockRestore()
  })
  it('but takes it from nothing else you have moved it to since', async () => {
    onAPhone()
    rows = <a href="#lab?demo=go">a match</a>
    render(<GpuLab viewer={MEMBER} />)
    await frame()
    const left = history.state as unknown
    screen.getByText('a match').focus()
    linkPressed('#lab?demo=go')
    pill('sand').focus()
    backTo('#lab?demo=chess', left)
    expect(document.activeElement).toBe(pill('sand'))
  })
  it('on reloading a plain #lab you had gone away from and come Back to', async () => {
    onAPhone()
    localStorage.setItem('lab_demo_v1', 'sand')
    render(<GpuLab />)
    await frame()
    const plain = history.state as unknown
    linkPressed('#lab?demo=chess&match=1')
    backTo('#lab?demo=sand', plain)
    reload()
    render(<GpuLab />)
    await frame()
    expect(brought).toEqual([])
  })
  it('keeps whatever else the entry’s state held, and marks no page but the Lab’s own', async () => {
    history.replaceState({ theirs: 1 }, '', '#lab')
    render(<GpuLab />)
    await frame()
    expect(history.state).toEqual({ theirs: 1, lab: true })
    cleanup()
    history.replaceState({ theirs: 2 }, '', '#paint')
    render(<GpuLab />)
    await frame()
    expect(history.state).toEqual({ theirs: 2 })
  })
})
