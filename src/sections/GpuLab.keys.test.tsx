// @vitest-environment happy-dom
/**
 * Whose the arrow keys are in the Lab (src/lab/toyKeys.ts), asked of the page itself with the real
 * Lunar lander, Stackfall, Mancala, Slide and Liar's dice in it, and a stand-in for what is outside:
 * the site's own listener, which walks to the next room on any ← or → that nobody has answered.
 *
 * Found by a playtest on 25 Dec 2026: → in `#lab?demo=lander` opened the account page.
 */
import { useEffect } from 'react'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { LanderDemo } from '../gpu/LanderDemo'
import { LiarsDemo } from '../gpu/LiarsDemo'
import { MancalaDemo } from '../gpu/MancalaDemo'
import { SlideDemo } from '../gpu/SlideDemo'
import { StackDemo } from '../gpu/StackDemo'
import { surfaceOf } from '../lab/toyKeys'

/** one list, as the hook gives: a new one each time is a page that never stops drawing */
const nobody: never[] = []
/** no canvas draws here, so the lander's own frame is run by hand (`fly`), on a pen that draws nothing */
let frame: ((dt: number) => void) | null = null
vi.mock('../gpu/CanvasStage', () => ({
  CanvasStage: ({ make }: { make: (ctx: unknown, c: unknown) => { frame(dt: number): void } }) => {
    useEffect(() => {
      const pen: unknown = new Proxy(() => pen, { get: () => pen, set: () => true })
      frame = make(pen, { width: 400, height: 300 }).frame
      // made once, as the real one does
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [])
    return null
  },
}))
// nor is there a GPU, and a toy that needs one shows its controls once it says it is running
vi.mock('../gpu/LabStage', () => ({
  LabStage: ({ onLive }: { onLive?: (live: boolean) => void }) => {
    useEffect(() => onLive?.(true), [onLive])
    return null
  },
}))
// and nothing to make a sound with
vi.mock('../audio/synth', async (orig) => ({
  ...(await orig<object>()),
  noteOn: () => {},
  noteOff: () => {},
}))
vi.mock('./labDemos', () => ({
  DEMOS: [
    { id: 'lander', name: 'Lunar lander', line: 'land it', Demo: LanderDemo },
    { id: 'stack', name: 'Stackfall', line: 'stack them', Demo: StackDemo },
    { id: 'mancala', name: 'Mancala', line: 'sow them', Demo: MancalaDemo },
    // one whose keys go to the box round all of it, its own buttons among the rest
    { id: 'slide', name: 'Slide', line: 'push it', Demo: SlideDemo },
    // and one with no stage and no square: its bid
    { id: 'liars', name: 'Liar’s dice', line: 'bid', Demo: LiarsDemo },
    // one with something to focus and nothing the arrows do
    {
      id: 'swarm',
      name: 'Swarm',
      line: 'stir it',
      Demo: () => (
        <div className="swarm" tabIndex={0}>
          <button>More of them</button>
        </div>
      ),
    },
    // and a board on the other player's turn
    {
      id: 'waiting',
      name: 'Waiting',
      line: 'not yet',
      Demo: () => (
        <button tabIndex={0} disabled>
          a1
        </button>
      ),
    },
  ],
}))
vi.mock('../lab/feedback', async (orig) => ({ ...(await orig<object>()), labApi: () => null }))
vi.mock('../lab/LabFeedback', () => ({ LabFeedback: () => null }))
vi.mock('../lab/matches/YourGames', () => ({ YourGames: () => null }))
vi.mock('../lab/social/TourStrip', () => ({ TourStrip: () => null }))
vi.mock('../lab/social/BusPanel', () => ({ BusLine: () => null }))
vi.mock('../lab/social/where', async (orig) => ({
  ...(await orig<object>()),
  useFriendsOnToys: () => nobody,
  useLabMe: () => null,
}))

const { GpuLab } = await import('./GpuLab')

/** the rooms the site walked to: App's own test, in its own words, on the window before the Lab */
let walked: string[] = []
const site = (e: KeyboardEvent) => {
  const at = (e.target as Element).tagName
  if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return
  if (/^(INPUT|SELECT|TEXTAREA)$/.test(at)) return
  if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') walked.push(e.key)
}
/** half the page down and on the screen, which happy-dom, laying nothing out, says of no element */
let seen = true
const boxes = Element.prototype.getBoundingClientRect
const scrollY = Object.getOwnPropertyDescriptor(window, 'scrollY')
const scrolledTo = (y: number) =>
  Object.defineProperty(window, 'scrollY', { configurable: true, value: y })

beforeEach(() => {
  walked = []
  seen = true
  localStorage.clear()
  history.replaceState(null, '', '#lab')
  window.addEventListener('keydown', site)
  scrolledTo(0)
  Element.prototype.scrollIntoView = () => {}
  Element.prototype.getBoundingClientRect = () => new DOMRect(0, seen ? 100 : 2000, 600, 400)
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  window.removeEventListener('keydown', site)
  Element.prototype.getBoundingClientRect = boxes
  if (scrollY) Object.defineProperty(window, 'scrollY', scrollY)
  document.querySelectorAll('[aria-modal], .cz-body').forEach((d) => d.remove())
})

/** a link to a toy, opened as its own page */
const open = (id: string) => {
  history.replaceState(null, '', `#lab?demo=${id}`)
  render(
    <main tabIndex={-1}>
      <button>outside the Lab</button>
      <GpuLab />
    </main>,
  )
}
const press = (key: string, on: Element = document.activeElement ?? document.body) =>
  fireEvent.keyDown(on, { key, code: key === ' ' ? 'Space' : key })
const button = (name: RegExp | string) => screen.getByRole('button', { name })
const stage = () => document.querySelector('.ld-wrap')
const line = () => document.querySelector('.ld-room .mc-line')?.textContent
const letGo = (key: string, on: Element = document.activeElement!) => fireEvent.keyUp(on, { key })
/** ⚠️ going forward from one `fly` to the next: the gauges are read five times a second, and one that
 *  went back would leave them where they were, which reads as an engine that has stopped */
let now = 1e6
/** half a second in the air, and how much of the fuel went on it, and how far the craft has leant */
const fly = () => {
  const gauge = (name: string) =>
    [...document.querySelectorAll('.ld-gauges span')].find((s) => s.textContent!.includes(name))
  const read = (name: string) => parseFloat(gauge(name)!.querySelector('strong')!.textContent)
  const clock = vi.spyOn(performance, 'now').mockImplementation(() => (now += 300))
  act(() => frame!(0.01))
  const was = { fuel: read('Fuel'), tilt: read('Tilt') }
  for (let i = 0; i < 5; i++) act(() => frame!(0.1))
  clock.mockRestore()
  return { burnt: was.fuel - read('Fuel'), leant: read('Tilt') - was.tilt }
}

describe('Lunar lander, opened by a link', () => {
  it.each(['ArrowRight', 'ArrowLeft', 'ArrowUp', ' ', 'd', 'a', 'w'])(
    'starts the flight on %s with nothing focused, and takes the focus',
    (key) => {
      open('lander')
      expect(document.activeElement).toBe(document.body)
      const answered = !press(key)
      expect(line()).toMatch(/^Flying/)
      expect(document.activeElement).toBe(stage())
      expect(walked).toEqual([])
      // and the page does not scroll under it either, which is what ↑ and Space do by default
      expect(answered).toBe(true)
    },
  )
  it('is flown with the arrows after Launch, which goes away as it is pressed', async () => {
    open('lander')
    const launch = button(/Launch/)
    launch.focus()
    fireEvent.click(launch)
    // focusRescue's look at where the focus went is a frame later
    await act(() => new Promise<void>((r) => requestAnimationFrame(() => r())))
    expect(document.activeElement).toBe(stage())
    press('ArrowRight')
    press('ArrowLeft')
    expect(walked).toEqual([])
  })
  it('takes an arrow from any of its own buttons', () => {
    open('lander')
    for (const b of document.querySelectorAll<HTMLElement>('.ld-room button')) {
      b.focus()
      press('ArrowRight')
      expect(document.activeElement).toBe(stage())
    }
    expect(walked).toEqual([])
  })
  it('leaves Space to the button that has the focus', () => {
    open('lander')
    const copy = button(/Copy a link/)
    copy.focus()
    expect(press(' ')).toBe(true)
    expect(document.activeElement).toBe(copy)
    expect(line()).toMatch(/^Land gently/)
  })
  it('and ↑ to the page when the stage cannot be seen', () => {
    seen = false
    open('lander')
    expect(press('ArrowUp')).toBe(true)
    expect(line()).toMatch(/^Land gently/)
  })
  it('and Alt with an arrow to the browser, whose Back it is', () => {
    open('lander')
    expect(fireEvent.keyDown(document.body, { key: 'ArrowLeft', altKey: true })).toBe(true)
    ;(stage() as HTMLElement).focus()
    for (const held of [{ altKey: true }, { ctrlKey: true }, { metaKey: true }])
      for (const on of [stage()!, button(/Launch/), document.body])
        expect(fireEvent.keyDown(on, { key: 'ArrowLeft', ...held })).toBe(true)
    expect(line()).toMatch(/^Land gently/)
  })
  /* ⚠️ WHAT THE CRAFT DOES, and not only that a key was answered: the first ↑ after a click on
     Thrust was answered and let go again by the same press, and nothing on the page said so */
  const thrust = () => document.querySelector<HTMLElement>('.is-thrust')!
  it.each([' ', 'Enter'])('burns while %j is held on Thrust, and no longer', (key) => {
    open('lander')
    thrust().focus()
    expect(press(key)).toBe(false)
    expect(line()).toMatch(/^Flying/)
    expect(document.activeElement).toBe(thrust())
    expect(fly().burnt).toBeGreaterThan(0)
    letGo(key)
    expect(fly().burnt).toBe(0)
  })
  it('goes on burning when an arrow leans it, until that key too is let go', () => {
    open('lander')
    thrust().focus()
    press(' ')
    press('ArrowRight')
    expect(document.activeElement).toBe(stage())
    const both = fly()
    expect(both.burnt).toBeGreaterThan(0)
    expect(both.leant).not.toBe(0)
    letGo(' ')
    expect(fly().burnt).toBe(0)
  })
  it('stops when the focus leaves the toy, where a key let go is not heard', () => {
    open('lander')
    thrust().focus()
    press(' ')
    button('outside the Lab').focus()
    fly()
    expect(fly().burnt).toBe(0)
  })
  it('answers the first ↑ after a click on Thrust, and the first → after one on Lean', () => {
    open('lander')
    thrust().focus()
    press('ArrowUp')
    expect(fly().burnt).toBeGreaterThan(0)
    letGo('ArrowUp')
    button('Lean right').focus()
    press('ArrowRight')
    expect(fly().leant).not.toBe(0)
  })
  it('does not scroll the ground off the screen on ↓ in the air', () => {
    open('lander')
    press('ArrowUp')
    expect(press('ArrowDown')).toBe(false)
  })
  it('is flown again with the arrows after Fly again, which goes away too', () => {
    open('lander')
    press('ArrowRight')
    for (let i = 0; i < 80 && /^Flying/.test(line()!); i++) fly()
    const again = button(/Fly again/)
    again.focus()
    fireEvent.click(again)
    expect(line()).toMatch(/^Land gently/)
    expect(document.activeElement).toBe(stage())
  })
  it('flies on ↑, Space and W from the row a link inside the site leaves the focus on', () => {
    for (const key of ['ArrowUp', ' ', 'w']) {
      open('lander')
      document.querySelector<HTMLElement>('.lab-line')!.focus()
      expect(press(key)).toBe(false)
      expect(line()).toMatch(/^Flying/)
      cleanup()
    }
  })
})

describe('the other toys', () => {
  it('keeps Stackfall’s arrows before a game has started, when it has no use for them', () => {
    open('stack')
    press('ArrowRight')
    expect(walked).toEqual([])
  })
  it('gives Stackfall, which listens for itself, each press once', () => {
    open('stack')
    fireEvent.click(button(/Start/))
    ;(document.activeElement as HTMLElement).blur()
    const heard: Event[] = []
    const hear = (e: Event) => void heard.push(e)
    window.addEventListener('keydown', hear, true)
    press('ArrowRight', document.body)
    window.removeEventListener('keydown', hear, true)
    expect(heard).toHaveLength(1)
    expect(heard[0].defaultPrevented).toBe(true)
    expect(walked).toEqual([])
  })
  /* ⚠️ A THIRD OF THE TOYS THAT PLAY WITH THE ARROWS ARE MADE LIKE THIS ONE: the box that hears them
     goes round the buttons as well, and pays no attention to a key pressed on one of those */
  it('pushes Slide’s puck on an arrow from its own buttons', () => {
    open('slide')
    const pushes = () => Number(/(\d+) push(es)? · fewest/.exec(document.body.textContent)![1])
    const room = document.querySelector<HTMLElement>('.lab-keys')!
    const own = [...room.querySelectorAll('button')].filter((b) => !b.disabled)
    expect(own.length).toBeGreaterThan(5)
    for (const b of own) {
      b.focus()
      const was = pushes()
      // one of the four at least is a way it can go
      for (const key of ['ArrowRight', 'ArrowLeft', 'ArrowUp', 'ArrowDown']) press(key, b)
      expect(pushes()).toBeGreaterThan(was)
      expect(document.activeElement).toBe(room)
    }
    expect(walked).toEqual([])
  })
  it('puts the focus on the bid in Liar’s dice, so that Enter bids it', () => {
    open('liars')
    press('ArrowRight')
    press('ArrowRight')
    expect(document.activeElement).toBe(document.querySelector('.lr-picker'))
    // which happy-dom would say of any box, and a browser only of one that can have the focus
    expect(document.activeElement?.hasAttribute('tabindex')).toBe(true)
    press('Enter')
    expect(document.querySelector('.lr-bid')!.textContent).not.toMatch(/No bid/)
    expect(document.querySelector('.lr-bid strong')!.textContent).toMatch(/^3/)
  })
  it('and keeps the arrows on the page between its rounds, when there is nothing to bid', () => {
    open('liars')
    press('ArrowRight')
    document.querySelector('.lr-picker')!.remove()
    ;(document.activeElement as HTMLElement).blur()
    press('ArrowRight', document.body)
    press('ArrowRight', document.querySelector('.lr-room button')!)
    expect(walked).toEqual([])
  })
  it('goes to Mancala’s first pit on →, and its last on ←', () => {
    open('mancala')
    const pits = () => [...document.querySelectorAll('.mc-pit:not(:disabled)')]
    press('ArrowRight')
    expect(document.activeElement).toBe(pits()[0])
    ;(document.activeElement as HTMLElement).blur()
    press('ArrowLeft', document.body)
    expect(document.activeElement).toBe(pits().at(-1))
    expect(walked).toEqual([])
  })
  it('does not walk away from a toy with no use for them, nor move the focus', () => {
    open('swarm')
    const more = button('More of them')
    more.focus()
    press('ArrowRight')
    expect(document.activeElement).toBe(more)
    more.blur()
    press('ArrowRight', document.body)
    expect(document.activeElement).toBe(document.body)
    expect(walked).toEqual([])
  })
  it('nor from a board on the other player’s turn, whose every square is switched off', () => {
    open('waiting')
    press('ArrowRight', document.body)
    expect(walked).toEqual([])
    const toy = document.querySelector('.lab-toy')!
    expect(surfaceOf(toy)).toBe(button('a1'))
    // but one that is not goes first, wherever on the board it is
    const on = toy.appendChild(document.createElement('button'))
    on.tabIndex = 0
    expect(surfaceOf(toy)).toBe(on)
  })
})

describe('the arrows still walk from room to room', () => {
  /** the Lab as you come to it by arrow: no toy in the address, and App has focused the page */
  const passing = (id = 'lander') => {
    localStorage.setItem('lab_demo_v1', id)
    render(
      <main tabIndex={-1}>
        <GpuLab />
      </main>,
    )
    const main = document.querySelector('main')!
    main.focus()
    return main
  }
  it('past the Lab, at the top of a page nobody has touched', () => {
    press('ArrowRight', passing())
    // the toy that was on screen last is there, and could have taken it
    expect(stage()).not.toBeNull()
    expect(walked).toEqual(['ArrowRight'])
  })
  it('and past a page scrolled a little, with the toy still below the screen', () => {
    seen = false
    const main = passing()
    scrolledTo(100)
    press('ArrowRight', main)
    expect(walked).toEqual(['ArrowRight'])
    expect(document.activeElement).toBe(main)
  })
  it('until you have scrolled down to the toy', () => {
    const main = passing()
    scrolledTo(600)
    press('ArrowRight', main)
    expect(walked).toEqual([])
    expect(document.activeElement).toBe(stage())
  })
  it('unless that one has no use for them', () => {
    const main = passing('swarm')
    scrolledTo(600)
    press('ArrowRight', main)
    expect(walked).toEqual(['ArrowRight'])
    expect(document.activeElement).toBe(main)
  })
  it('or pressed something in the Lab', () => {
    const main = passing()
    fireEvent.pointerDown(document.querySelector('.lab-line')!)
    press('ArrowRight', main)
    expect(walked).toEqual([])
  })
  it('by key as well as by hand, but not by passing through with Tab', () => {
    const main = passing()
    const pick = document.querySelector<HTMLElement>('[data-toy="lander"]')!
    press('Tab', pick)
    press('ArrowRight', main)
    expect(walked).toEqual(['ArrowRight'])
    press('Enter', pick)
    press('ArrowRight', main)
    expect(walked).toEqual(['ArrowRight'])
  })
  it('or followed a link to a toy while it was open', () => {
    const main = passing()
    history.replaceState(null, '', '#lab?demo=lander')
    fireEvent(window, new Event('hashchange'))
    press('ArrowRight', main)
    expect(walked).toEqual([])
  })
  it('and from the picker they go to the toy, though ↑ still scrolls', () => {
    passing()
    const pick = document.querySelector<HTMLElement>('[data-toy="lander"]')!
    pick.focus()
    expect(press('ArrowUp')).toBe(true)
    expect(document.activeElement).toBe(pick)
    press('ArrowRight')
    expect(walked).toEqual([])
    expect(document.activeElement).toBe(stage())
  })
  it('and from the rest of the page they are the site’s, whatever toy is open', () => {
    open('lander')
    press('ArrowRight', button('outside the Lab'))
    expect(walked).toEqual(['ArrowRight'])
  })
  it('and while canvas windows are open, where a press on nothing may be another game’s', () => {
    open('lander')
    document.body.appendChild(document.createElement('div')).className = 'cz-body'
    press('ArrowUp', document.body)
    expect(line()).toMatch(/^Land gently/)
    press('ArrowRight', document.body)
    expect(walked).toEqual(['ArrowRight'])
    // but one on the toy's own button is the toy's there as well
    press('ArrowRight', button(/Launch/))
    expect(walked).toEqual(['ArrowRight'])
    expect(line()).toMatch(/^Flying/)
  })
  it('and nothing reaches the toy from behind a dialog', () => {
    open('lander')
    const d = document.body.appendChild(document.createElement('div'))
    d.setAttribute('aria-modal', 'true')
    press('ArrowUp', document.body)
    press('ArrowRight', document.body)
    expect(line()).toMatch(/^Land gently/)
  })
  it('and a dropdown of the toy’s keeps its own', () => {
    open('lander')
    const pick = document.querySelector('.ld-room')!.appendChild(document.createElement('select'))
    pick.focus()
    expect(press('ArrowRight')).toBe(true)
    expect(document.activeElement).toBe(pick)
    expect(line()).toMatch(/^Land gently/)
  })
})
