// @vitest-environment happy-dom
/**
 * Where a link to a toy leaves you, on a desktop as anywhere: at the toy, past the button for every
 * toy that stands above it (133 of them, 25 Dec 2026), and never moved by Back, Forward or a reload.
 * topRow.test.ts asks which row of the toy goes to the top, and bring.hook.test.ts how it is kept
 * there; this asks that the page does both, only for a link, and that the focus goes along.
 */
import { StrictMode } from 'react'
import { act, cleanup, fireEvent, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/** one list, as the hook gives: a new one each time is a page that never stops drawing */
const nobody: never[] = []
vi.mock('./labDemos', () => ({
  DEMOS: ['chess', 'lander', 'sand'].map((id) => ({
    id,
    name: id,
    line: `the line of ${id}`,
    Demo: () => (
      <div className="lab-keys">
        <div className="scores" />
        <div className="lab-stage" tabIndex={0} />
        <button>{id} control</button>
      </div>
    ),
  })),
}))
/** what the catalog says of the toys, or null for a Lab with none: the owner's flags */
let catalog: (() => Promise<unknown>) | null = null
vi.mock('../lab/feedback', async (orig) => ({
  ...(await orig<object>()),
  labApi: () => catalog && { catalog },
}))
vi.mock('../lab/LabFeedback', () => ({ LabFeedback: () => null }))
vi.mock('../lab/matches/YourGames', () => ({ YourGames: () => null }))
vi.mock('../lab/social/TourStrip', () => ({ TourStrip: () => null }))
vi.mock('../lab/social/BusPanel', () => ({ BusLine: () => null }))
vi.mock('../lab/social/where', () => ({ useFriendsOnToys: () => nobody, useLabMe: () => null }))

const { GpuLab } = await import('./GpuLab')

/** where Chromium puts the rows of a toy too tall for the window; happy-dom puts them all at 0 */
const TALL: Record<string, [number, number]> = {
  'lab-line': [0, 40],
  scores: [102, 199],
  'lab-stage': [279, 807],
}
const boxes = Element.prototype.getBoundingClientRect
const laidOut = () =>
  (Element.prototype.getBoundingClientRect = function (this: Element) {
    const [top, bottom] = TALL[this.className] ?? [0, 0]
    return new DOMRect(0, top, 700, bottom - top)
  })
/** the page changes size, as it does while it is still arriving */
let resized: (() => void)[] = []
let watched: Element[] = []
/** every scroll the page asked for: what was put where */
let brought: { on: string; to?: ScrollLogicalPosition }[] = []
const scrolls = Element.prototype.scrollIntoView
/* happy-dom fires a hashchange for history.replaceState and no browser does: the Lab would take its
   own rewriting of the address for a link. Only the ones meant get through */
let meant = false
const onlyMeant = (e: Event) => void (meant || e.stopImmediatePropagation())
const follow = (hash: string, state: unknown = null) => {
  history.replaceState(state, '', hash)
  meant = true
  fireEvent(window, new Event('hashchange'))
  meant = false
}
const frame = () => act(() => new Promise<void>((r) => requestAnimationFrame(() => r())))
const shows = () => document.querySelector('.lab-line')?.textContent
const open = async (hash?: string) => {
  if (hash) history.replaceState(null, '', hash)
  render(<GpuLab />, { wrapper: StrictMode })
  await frame()
}

beforeEach(() => {
  window.addEventListener('hashchange', onlyMeant)
  brought = []
  resized = []
  watched = []
  catalog = null
  vi.stubGlobal(
    'ResizeObserver',
    class {
      said: () => void
      constructor(said: () => void) {
        this.said = said
      }
      observe(el: Element) {
        watched.push(el)
        resized.push(this.said)
      }
      unobserve() {}
      disconnect() {
        resized = resized.filter((f) => f !== this.said)
      }
    },
  )
  localStorage.clear()
  Element.prototype.scrollIntoView = function (this: Element, o) {
    brought.push({ on: this.className, to: (o as ScrollIntoViewOptions).block })
  }
})
afterEach(() => {
  cleanup()
  window.removeEventListener('hashchange', onlyMeant)
  Element.prototype.scrollIntoView = scrolls
  Element.prototype.getBoundingClientRect = boxes
  vi.unstubAllGlobals()
  document.body.innerHTML = ''
})

describe('a link to a toy goes to the toy', () => {
  // no bottom nav is up in any of these: it is a desktop
  it.each(['#lab?demo=lander', '#lab?demo=chess', '#lab?demo=chess&match=abc'])(
    '%s, opened as its own page',
    async (hash) => {
      await open(hash)
      expect(brought[0]).toEqual({ on: 'lab-line', to: 'start' })
    },
  )
  it('and one pressed while the Lab is open, a challenge among them', async () => {
    await open('#lab?demo=sand')
    brought = []
    follow('#lab?demo=chess&match=abc')
    await frame()
    expect(brought[0]).toEqual({ on: 'lab-line', to: 'start' })
    expect(shows()).toContain('the line of chess')
  })
  it('but the buttons are where a plain #lab opens', async () => {
    localStorage.setItem('lab_demo_v1', 'sand')
    await open('#lab')
    expect(shows()).toContain('the line of sand')
    expect(brought).toEqual([])
  })
  /* a room slides up 10 px into its place, and that is no change of size: with nothing said of it,
     the toy's first line came to rest cut through by the top bar */
  it('to where it will be once the room has come in, not where it is', async () => {
    const by = vi.spyOn(window, 'scrollBy').mockImplementation(() => {})
    history.replaceState(null, '', '#lab?demo=chess')
    const { container } = render(
      <section className="reveal" style={{ transform: 'matrix(1, 0, 0, 1, 0, 9)' }}>
        <GpuLab />
      </section>,
    )
    await frame()
    expect(by.mock.calls).toEqual([[{ top: -9, behavior: 'instant' }]])
    ;(container.firstChild as HTMLElement).style.transform = 'none'
    by.mockClear()
    act(() => resized.forEach((f) => f()))
    expect(by).not.toHaveBeenCalled()
    by.mockRestore()
  })
  it('and to one the address names already, which changes nothing in it', async () => {
    await open('#lab?demo=chess&match=abc')
    cleanup()
    brought = []
    await open()
    expect(brought).toEqual([])
    const link = document.body.appendChild(document.createElement('a'))
    link.href = '#lab?demo=chess&match=abc'
    fireEvent.click(link, { ctrlKey: true })
    await frame()
    expect(brought).toEqual([])
    link.focus()
    fireEvent.click(link)
    await frame()
    expect(brought).toHaveLength(1)
    expect(document.activeElement?.className).toBe('lab-line')
    // and Back from there goes back to it, as it does for the others
    follow('#lab?demo=sand', { lab: true })
    expect(document.activeElement).toBe(link)
    // but a link to anything else is the browser's
    brought = []
    link.href = '#paint'
    fireEvent.click(link)
    await frame()
    expect(brought).toEqual([])
  })
  it('and where you stay when you pick a toy from them', async () => {
    await open('#lab')
    fireEvent.click(document.querySelector('[data-toy="chess"]')!)
    await frame()
    expect(shows()).toContain('the line of chess')
    expect(brought).toEqual([])
  })
  it('and a link to a toy there is not leaves the page alone', async () => {
    await open('#lab?demo=nothing')
    expect(brought).toEqual([])
  })
  it('and so does a canvas window over another page', async () => {
    await open('#paint?demo=chess')
    expect(brought).toEqual([])
  })
  /* scrolling to a thing scrolls everything round it that can be, and the canvas the windows lie on
     can: every window lost its title bar off the top, and nothing on the page put it back */
  it('and so does the Lab in a canvas window of its own', async () => {
    history.replaceState(null, '', '#lab?demo=chess')
    render(
      <div className="cz-body">
        <GpuLab />
      </div>,
    )
    await frame()
    follow('#lab?demo=lander')
    await frame()
    expect(shows()).toContain('the line of lander')
    expect(brought).toEqual([])
  })
  it('puts the row the stage fits below at the top, where from the line it does not', async () => {
    laidOut()
    await open('#lab?demo=chess')
    // 807 px, in 768 of them
    expect(brought[0]).toEqual({ on: 'scores', to: 'start' })
  })
  it('and leaves you where you are when the toy itself moves on to a new match', async () => {
    await open('#lab?demo=chess')
    brought = []
    const inside = [...document.querySelectorAll('button')].find((b) => /control/.test(b.innerText))
    fireEvent.click(inside!)
    // the focus is nowhere by now: the button that asked was switched off while it was asked
    follow('#lab?demo=chess&match=again')
    await frame()
    expect(brought).toEqual([])
    // but not when a list of your games is where it was pressed
    fireEvent.click(document.querySelector('.lab-picker')!)
    follow('#lab?demo=chess&match=other')
    await frame()
    expect(brought).toHaveLength(1)
  })
  it('though not for a challenge that comes long after anything was pressed in it', async () => {
    await open('#lab?demo=chess')
    brought = []
    fireEvent.click(document.querySelector('.lab-stage')!)
    const later = performance.now() + 60_000
    const clock = vi.spyOn(performance, 'now').mockReturnValue(later)
    follow('#lab?demo=chess&match=abc')
    clock.mockRestore()
    await frame()
    expect(brought).toHaveLength(1)
  })
  /* another toy stands in for one the owner has hidden, and it is not the one the link was to */
  describe('but not to the one that stands in for a toy the owner has hidden', () => {
    const up = () => vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
    it('and back up to the buttons if that is only known once the page has gone there', async () => {
      let say: (rows: unknown) => void = () => {}
      catalog = () => new Promise((r) => (say = r))
      const to = up()
      await open('#lab?demo=lander')
      expect(brought).not.toEqual([])
      expect(shows()).toContain('the line of lander')
      brought = []
      await act(async () => say([{ id: 'lander', hidden: true }]))
      await frame()
      expect(shows()).toContain('the line of chess')
      expect(brought).toEqual([])
      expect(to.mock.calls).toEqual([[{ top: 0, behavior: 'instant' }]])
      // and a toy picked from them then is picked as any other: the link is over
      fireEvent.click(document.querySelector('[data-toy="sand"]')!)
      await frame()
      expect(shows()).toContain('the line of sand')
      expect(brought).toEqual([])
      to.mockRestore()
    })
    it('unless somebody has scrolled on from there', async () => {
      let say: (rows: unknown) => void = () => {}
      catalog = () => new Promise((r) => (say = r))
      const to = up()
      await open('#lab?demo=lander')
      fireEvent(window, new Event('wheel'))
      await act(async () => say([{ id: 'lander', hidden: true }]))
      await frame()
      expect(shows()).toContain('the line of chess')
      expect(to).not.toHaveBeenCalled()
      to.mockRestore()
    })
  })
})

describe('and the focus goes where the page goes', () => {
  const picked = () => document.querySelector<HTMLElement>('[data-toy="sand"]')!
  it('to the row at the top, from what was pressed in the Lab', async () => {
    laidOut()
    await open('#lab?demo=sand')
    picked().focus()
    follow('#lab?demo=chess')
    await frame()
    expect(document.activeElement?.className).toBe('scores')
  })
  it('and from a link to the toy anywhere else, but from nothing else out there', async () => {
    document.body.innerHTML = '<a href="#lab?demo=chess">Chess</a><button>Mute</button>'
    const [link, mute] = document.body.querySelectorAll<HTMLElement>('a, button')
    await open('#lab?demo=sand')
    link.focus()
    follow('#lab?demo=chess')
    await frame()
    expect(document.activeElement?.className).toBe('lab-line')
    mute.focus()
    follow('#lab?demo=lander')
    await frame()
    expect(document.activeElement).toBe(mute)
  })
  it('and from the page itself, which has it when you come from another room', async () => {
    history.replaceState(null, '', '#lab?demo=chess')
    render(
      <main tabIndex={-1} ref={(el) => el?.focus()}>
        <GpuLab />
      </main>,
    )
    await frame()
    expect(document.activeElement?.className).toBe('lab-line')
  })
  it('never when nothing had it', async () => {
    await open('#lab?demo=chess')
    expect(brought).not.toEqual([])
    expect(document.activeElement).toBe(document.body)
  })
  it('along to another row while the page is still arriving, until somebody moves it', async () => {
    await open('#lab?demo=sand')
    picked().focus()
    follow('#lab?demo=chess')
    await frame()
    expect(document.activeElement?.className).toBe('lab-line')
    // the whole page: the row itself never changes size
    expect(watched.at(-1)).toBe(document.body)
    laidOut()
    act(() => resized.forEach((f) => f()))
    expect(brought.at(-1)?.on).toBe('scores')
    expect(document.activeElement?.className).toBe('scores')
    document.querySelector<HTMLElement>('.lab-stage')!.focus()
    Element.prototype.getBoundingClientRect = boxes
    act(() => resized.forEach((f) => f()))
    expect(document.activeElement?.className).toBe('lab-stage')
  })
  it('and Back gives it back to what was pressed, and ends the bring', async () => {
    await open('#lab?demo=sand')
    const before = history.state as unknown
    picked().focus()
    follow('#lab?demo=chess')
    await frame()
    follow('#lab?demo=sand', before)
    await frame()
    expect(document.activeElement).toBe(picked())
    brought = []
    act(() => resized.forEach((f) => f()))
    expect(brought).toEqual([])
  })
})

describe('coming back is the browser’s to place', () => {
  it('on a reload, of a link and of a plain #lab', async () => {
    for (const hash of ['#lab?demo=chess', '#lab']) {
      await open(hash)
      cleanup()
      brought = []
      // the same history entry, with the state it was left with
      await open()
      expect(brought).toEqual([])
      cleanup()
    }
  })
  it('on Back and Forward between two toys', async () => {
    await open('#lab?demo=lander')
    const before = history.state as unknown
    follow('#lab?demo=chess&match=abc')
    const after = history.state as unknown
    brought = []
    follow('#lab?demo=lander', before)
    expect(shows()).toContain('the line of lander')
    follow('#lab?demo=chess&match=abc', after)
    expect(shows()).toContain('the line of chess')
    await frame()
    expect(brought).toEqual([])
  })
})
