// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import css from '../index.css?raw'
import { SettingsMenu } from '../components/SettingsMenu'
import type { PartyHere } from '../party/party'
import { NavStrip, STRIP_HERE } from './NavStrip'
import { menuFor, navFor, type Section, type Viewer } from './places'

/**
 * The desktop nav as somebody meets it: the strip, its groups opened, and the ⚙ menu
 * (OPEN-DECISIONS §30b).
 *
 * ⚠️ places.test.ts pins who is offered what, and `stripOf`'s shape, as data. Neither can say
 * whether a place made it onto the SCREEN — a group that drew two of its five rooms, or a menu
 * that forgot to render the rows it was handed, passes every assertion there. So this renders the
 * real components for every viewer there can be and reaches each place the way a person would:
 * a link on the strip, a link inside an opened group, or a row on the ⚙ menu.
 */
afterEach(cleanup)

const FLAGS = ['financeOn', 'authed', 'suspended', 'isAdmin', 'canFinance'] as const
const everyViewer: Viewer[] = Array.from(
  { length: 1 << FLAGS.length },
  (_, n) => Object.fromEntries(FLAGS.map((k, i) => [k, (n & (1 << i)) !== 0])) as Viewer,
)
const member: Viewer = {
  financeOn: true,
  authed: true,
  suspended: false,
  isAdmin: false,
  canFinance: false,
}

function strip(over: { v?: Viewer; active?: Section; who?: Record<string, PartyHere[]> } = {}) {
  const onGo = vi.fn()
  const view = render(
    <nav>
      <NavStrip
        places={navFor(over.v ?? member)}
        active={over.active ?? 'home'}
        onGo={onGo}
        whoIsWhere={over.who ?? {}}
      />
    </nav>,
  )
  return { onGo, view }
}

function menu(v: Viewer, onGo: (s: Section) => void) {
  return render(
    <SettingsMenu
      theme="light"
      onTheme={() => {}}
      uiScale={1}
      onScale={() => {}}
      canvasOpen={false}
      onToggleCanvas={() => {}}
      canvasCapable={false}
      desktop
      motionOff={false}
      motionBySystem={false}
      onToggleMotion={() => {}}
      customPalette={false}
      authed={v.financeOn && v.authed}
      isAdmin={v.isAdmin}
      name={null}
      email={null}
      elsewhere={menuFor(v)}
      onGo={onGo}
      onAppearance={() => {}}
      onReportBug={() => {}}
      open
      onOpenChange={() => {}}
      onSignIn={() => {}}
      onSignOut={() => {}}
    />,
  )
}

const hrefs = (root: ParentNode) =>
  [...root.querySelectorAll('a')].map((a) => a.getAttribute('href')!.replace(/^#/, ''))
const groupButtons = () => [
  ...document.querySelectorAll<HTMLButtonElement>('.nav-links button[aria-expanded]'),
]

describe('every place a viewer is offered can be reached', () => {
  it('from the strip, an opened group, or the ⚙ menu — for every viewer there can be', () => {
    for (const v of everyViewer) {
      const { view } = strip({ v })
      const reached = new Set<string>()
      /* the strip's own links, before any group is opened */
      for (const id of hrefs(view.container)) reached.add(id)
      for (const button of groupButtons()) {
        fireEvent.click(button)
        const panel = document.getElementById(button.getAttribute('aria-controls')!)!
        for (const id of hrefs(panel)) reached.add(id)
        fireEvent.click(button)
        expect(document.getElementById(button.getAttribute('aria-controls')!)).toBeNull()
      }
      cleanup()
      const onGo = vi.fn()
      menu(v, onGo)
      for (const place of navFor(v)) {
        if (reached.has(place.id)) continue
        fireEvent.click(screen.getByRole('menuitem', { name: new RegExp(place.label) }))
        expect(onGo).toHaveBeenLastCalledWith(place.id)
        reached.add(place.id)
      }
      cleanup()
      expect([...reached].sort(), JSON.stringify(v)).toEqual(
        navFor(v)
          .map((p) => p.id)
          .sort(),
      )
    }
  })
})

describe('a group', () => {
  it('opens under its button, and choosing a room goes there and closes it', () => {
    const { onGo } = strip()
    fireEvent.click(screen.getByRole('button', { name: /Play/ }))
    expect(screen.getByRole('button', { name: /Play/ }).getAttribute('aria-expanded')).toBe('true')
    fireEvent.click(screen.getByRole('link', { name: /Paint/ }))
    expect(onGo).toHaveBeenCalledWith('paint')
    expect(screen.queryByRole('link', { name: /Paint/ })).toBeNull()
  })

  it('opens one at a time', () => {
    strip()
    fireEvent.click(screen.getByRole('button', { name: /Trackers/ }))
    fireEvent.pointerDown(screen.getByRole('button', { name: /Play/ }))
    fireEvent.click(screen.getByRole('button', { name: /Play/ }))
    expect(screen.queryByRole('link', { name: /Circuit/ })).toBeNull()
    expect(screen.getByRole('link', { name: /Paint/ })).toBeTruthy()
  })

  it('closes when you press anywhere else', () => {
    strip()
    fireEvent.click(screen.getByRole('button', { name: /Trackers/ }))
    fireEvent.pointerDown(document.body)
    expect(screen.queryByRole('link', { name: /Circuit/ })).toBeNull()
  })

  /**
   * ⚠️ A PRESS THE ROOM KEEPS TO ITSELF IS STILL A PRESS SOMEWHERE ELSE. The piano roll stops the
   * pointerdown on a note it is about to drag and a canvas window stops the one on its resize
   * handle, and neither moves focus — so a listener that waited for the press to come back up
   * never heard it, and the panel stayed open over the room being edited.
   */
  it('closes on a press the room under it keeps to itself', () => {
    render(
      <div>
        <nav>
          <NavStrip places={navFor(member)} active="home" onGo={() => {}} whoIsWhere={{}} />
        </nav>
        <div data-testid="note" onPointerDown={(e) => e.stopPropagation()} />
      </div>,
    )
    fireEvent.click(screen.getByRole('button', { name: /Trackers/ }))
    fireEvent.pointerDown(screen.getByTestId('note'))
    expect(screen.queryByRole('link', { name: /Circuit/ })).toBeNull()
  })

  it('closes when you go somewhere, by any route', () => {
    const { view } = strip()
    fireEvent.click(screen.getByRole('button', { name: /Trackers/ }))
    view.rerender(
      <nav>
        <NavStrip places={navFor(member)} active="feed" onGo={() => {}} whoIsWhere={{}} />
      </nav>,
    )
    expect(screen.queryByRole('link', { name: /Circuit/ })).toBeNull()
  })

  it('takes the keyboard: Down opens and lands on a room, Up and Down move, Escape comes back', () => {
    strip()
    const trackers = screen.getByRole('button', { name: /Trackers/ })
    trackers.focus()
    fireEvent.keyDown(trackers, { key: 'ArrowDown' })
    const rooms = within(document.getElementById('nav-group-trackers')!).getAllByRole('link')
    expect(document.activeElement).toBe(rooms[0])
    fireEvent.keyDown(rooms[0], { key: 'ArrowDown' })
    expect(document.activeElement).toBe(rooms[1])
    fireEvent.keyDown(rooms[1], { key: 'ArrowUp' })
    fireEvent.keyDown(rooms[0], { key: 'ArrowUp' })
    expect(document.activeElement).toBe(rooms[rooms.length - 1])
    fireEvent.keyDown(rooms[rooms.length - 1], { key: 'Escape' })
    expect(document.getElementById('nav-group-trackers')).toBeNull()
    expect(document.activeElement).toBe(trackers)
  })

  /* the page's own arrow keys walk between rooms, and a key the group used must not do that too */
  it('marks the keys it used as handled', () => {
    strip()
    const trackers = screen.getByRole('button', { name: /Trackers/ })
    const down = new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true })
    act(() => void trackers.dispatchEvent(down))
    expect(down.defaultPrevented).toBe(true)
  })

  /**
   * ⚠️ A CLICK HERE MOVES NO FOCUS, WHICH IS SAFARI. A mouse press on a button there leaves focus
   * on <body>, and Escape was an onKeyDown on the ▾ and the panel — so it was heard only while
   * focus was inside them, and after a mouse open it did nothing.
   *
   * ⚠️ FROM <body>, NEVER FROM `window`. A key pressed with nothing focused starts at the body,
   * and an event dispatched ON window makes window the target, where capture and bubble collapse
   * into the order listeners were added (CLAUDE.md §2) — which would say nothing about a listener
   * that works by going first.
   */
  it('closes on Escape with focus outside it, and hands focus to its button', () => {
    strip()
    const play = screen.getByRole('button', { name: /Play/ })
    fireEvent.click(play)
    expect(document.activeElement).toBe(document.body)
    fireEvent.keyDown(document.body, { key: 'Escape' })
    expect(document.getElementById('nav-group-play')).toBeNull()
    expect(document.activeElement).toBe(play)
  })

  /**
   * ⚠️ THE ROOMS LISTEN FOR ESCAPE ON `window` AND DO NOT ASK WHETHER IT WAS USED. The piano roll
   * closes its editor on it and Paint drops the selection, so an Escape that was only marked
   * handled closed the panel and did that as well. `heard` is one of those listeners.
   */
  it('spends that Escape, so a room listening on window never hears it', () => {
    strip()
    const heard = vi.fn()
    const escapes = () =>
      heard.mock.calls.filter(([e]) => (e as KeyboardEvent).key === 'Escape').length
    window.addEventListener('keydown', heard)
    try {
      /* with nothing focused, and with focus on a room in the panel */
      fireEvent.click(screen.getByRole('button', { name: /Play/ }))
      const loose = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
      act(() => void document.body.dispatchEvent(loose))
      expect(loose.defaultPrevented).toBe(true)
      const trackers = screen.getByRole('button', { name: /Trackers/ })
      trackers.focus()
      fireEvent.keyDown(trackers, { key: 'ArrowDown' })
      fireEvent.keyDown(screen.getByRole('link', { name: /Circuit/ }), { key: 'Escape' })
      expect(document.getElementById('nav-group-trackers')).toBeNull()
      expect(escapes()).toBe(0)
      /* and with no group open the key is the room's again, so `heard` was not simply deaf */
      fireEvent.keyDown(document.body, { key: 'Escape' })
      expect(escapes()).toBe(1)
    } finally {
      window.removeEventListener('keydown', heard)
    }
  })

  /**
   * ⚠️ WHY THAT LISTENER CAPTURES. Heard on the way back up instead, the key reaches the document
   * only after everything under React's root has had it — and one handler there that keeps its
   * keys to itself, which App's arrow-key note tells every such handler to remember to do, would
   * leave an open panel that Escape cannot close.
   */
  it('takes Escape before a handler under React’s root can keep it', () => {
    render(
      <nav onKeyDown={(e) => e.stopPropagation()}>
        <NavStrip places={navFor(member)} active="home" onGo={() => {}} whoIsWhere={{}} />
      </nav>,
    )
    const trackers = screen.getByRole('button', { name: /Trackers/ })
    trackers.focus()
    fireEvent.keyDown(trackers, { key: 'ArrowDown' })
    fireEvent.keyDown(screen.getByRole('link', { name: /Circuit/ }), { key: 'Escape' })
    expect(document.getElementById('nav-group-trackers')).toBeNull()
    expect(document.activeElement).toBe(trackers)
  })

  /**
   * ⚠️ FOCUS GOING NOWHERE IS NOT FOCUS LEAVING. Safari takes focus away on a mouse press rather
   * than giving it to the link or button pressed, so a blur whose relatedTarget is null arrives
   * on mousedown — and closing on it unmounted the panel before the click, so the room pressed
   * was never gone to.
   */
  it('stays open when focus goes nowhere, so the press that follows still lands', () => {
    const { onGo } = strip()
    const trackers = screen.getByRole('button', { name: /Trackers/ })
    trackers.focus()
    fireEvent.keyDown(trackers, { key: 'ArrowDown' })
    const circuit = screen.getByRole('link', { name: /Circuit/ })
    expect(document.activeElement).toBe(circuit)
    act(() => circuit.blur())
    expect(document.activeElement).toBe(document.body)
    expect(document.getElementById('nav-group-trackers')).not.toBeNull()
    fireEvent.click(screen.getByRole('link', { name: /Ratings/ }))
    expect(onGo).toHaveBeenCalledWith('ratings')
  })

  it('closes when focus lands somewhere else, as Tab does walking out of it', () => {
    strip()
    const trackers = screen.getByRole('button', { name: /Trackers/ })
    trackers.focus()
    fireEvent.keyDown(trackers, { key: 'ArrowDown' })
    expect(document.getElementById('nav-group-trackers')).not.toBeNull()
    act(() => screen.getByRole('link', { name: /Home/ }).focus())
    expect(document.getElementById('nav-group-trackers')).toBeNull()
  })

  /**
   * ⚠️ AND WHEN FOCUS WAS NEVER INSIDE IT, which a blur on the group cannot see. Opened by a mouse
   * in Safari, focus is on <body>; a dialog opened by a key then takes focus as it mounts. The
   * group has to close under it, or the dialog's first Escape is spent on the group instead.
   */
  it('closes when focus lands somewhere else without ever having been inside', () => {
    strip()
    fireEvent.click(screen.getByRole('button', { name: /Trackers/ }))
    expect(document.activeElement).toBe(document.body)
    act(() => screen.getByRole('link', { name: /Home/ }).focus())
    expect(document.getElementById('nav-group-trackers')).toBeNull()
  })

  /**
   * ⚠️ THE ROOM YOU ARE IN GOES NOWHERE, so App's move-focus-to-<main> does not run — and closing
   * unmounts the link that had focus. Every other way out of a group hands focus somewhere.
   */
  it('hands focus to its button when you choose the room you are already in', () => {
    const { onGo } = strip({ active: 'circuit' })
    const trackers = screen.getByRole('button', { name: /Trackers/ })
    trackers.focus()
    fireEvent.keyDown(trackers, { key: 'ArrowDown' })
    const circuit = screen.getByRole('link', { name: /Circuit/ })
    expect(document.activeElement).toBe(circuit)
    fireEvent.click(circuit)
    expect(onGo).toHaveBeenCalledWith('circuit')
    expect(document.getElementById('nav-group-trackers')).toBeNull()
    expect(document.activeElement).toBe(trackers)
  })

  it('and leaves focus for the page to take when the room is another one', () => {
    strip({ active: 'circuit' })
    const trackers = screen.getByRole('button', { name: /Trackers/ })
    trackers.focus()
    fireEvent.keyDown(trackers, { key: 'ArrowDown' })
    fireEvent.click(screen.getByRole('link', { name: /Ratings/ }))
    expect(document.getElementById('nav-group-trackers')).toBeNull()
    expect(document.activeElement).not.toBe(trackers)
  })

  it('says it holds the room you are in', () => {
    strip({ active: 'chronicle' })
    const trackers = screen.getByRole('button', { name: /Trackers/ })
    expect(trackers.className).toContain('is-current')
    expect(trackers.textContent).toContain('you are in Chronicle')
    expect(screen.getByRole('button', { name: /Play/ }).className).not.toContain('is-current')
  })
})

/**
 * ⚠️ THERE IS NO LAYOUT HERE, so the browser's part is played: where each button is, how wide a
 * panel comes out, and a page that is narrower than its window by a scroll bar. What is asked is
 * whether the panel ends up inside the page.
 */
describe('an open group’s panel stays on the page', () => {
  const BAR = 15
  const PANEL = 200
  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })
  /** open Play with its button `from` px across a window `wide` px wide, and say where the panel is */
  const opened = (wide: number, from: number) => {
    vi.stubGlobal('innerWidth', wide)
    vi.spyOn(document.documentElement, 'clientWidth', 'get').mockReturnValue(wide - BAR)
    /* the strip itself starts part way across, as it does beside the site's name */
    const strips = 300
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: Element,
    ) {
      const el = this as HTMLElement
      if (el.classList.contains('nav-drop'))
        return new DOMRect(strips + parseFloat(el.style.left), 60, PANEL, 220)
      return new DOMRect(el.classList.contains('nav-group-btn') ? from : strips, 10, 70, 35)
    })
    strip()
    fireEvent.click(screen.getByRole('button', { name: /Play/ }))
    return document.getElementById('nav-group-play')!.getBoundingClientRect()
  }

  it('under its button where there is room for it', () => {
    expect(opened(1280, 700).left).toBe(700)
  })

  it('and clear of the scroll bar where there is not', () => {
    const at = opened(1024, 900)
    expect(at.right).toBeLessThan(1024 - BAR)
    /* moved over no further than it had to be */
    expect(at.right).toBeGreaterThan(1024 - BAR - 12)
  })

  /* the bar is fixed, so the page scrolling never brings the last room up */
  it('and is no taller than the window has room for, with the rest inside it', () => {
    const rule = css.split('\n.nav-drop {')[1].split('\n}')[0]
    expect(rule).toMatch(/max-height: calc\(100dvh - var\(--nav-h/)
    expect(rule).toMatch(/overflow-y: auto/)
  })
})

/**
 * ⚠️ TWO THINGS OUTSIDE THIS FILE READ THE STRIP, AND BOTH WENT ON READING THE OLD ONE. Each
 * looked for a link per room. A grouped room's link exists only while its panel is open and a
 * ⚙ menu place has none, so both found a fraction of what they were after and said nothing.
 */
describe('what the strip tells the rest of the page', () => {
  /* App scrolls this into view when the room changes, so the strip shows where you are */
  it('marks where you are: the place’s own link, or the ▾ of the group it is under', () => {
    for (const v of everyViewer) {
      for (const place of navFor(v)) {
        strip({ v, active: place.id })
        const here = document.querySelector(STRIP_HERE)
        const said = `${place.id} for ${JSON.stringify(v)}`
        if (place.group === 'menu') expect(here, said).toBeNull()
        else if (place.group === null) {
          expect(here?.tagName, said).toBe('A')
          expect(here?.getAttribute('href'), said).toBe(`#${place.id}`)
        } else {
          expect(here?.tagName, said).toBe('BUTTON')
          expect(here?.getAttribute('aria-controls'), said).toBe(`nav-group-${place.group}`)
          /* and only the ▾ with the panel open, where the room's own link is current too */
          fireEvent.click(here!)
          const inPanel = document.querySelector(`#nav-group-${place.group} a[aria-current="page"]`)
          expect(inPanel, said).not.toBeNull()
          expect([...document.querySelectorAll(STRIP_HERE)], said).toEqual([here])
        }
        cleanup()
      }
    }
  })

  /* scripts/mobile-audit.js sweeps the rooms this names, at a width where the strip is hidden */
  it('names every place it was given, the ⚙ menu’s and a closed group’s included', () => {
    for (const v of everyViewer) {
      strip({ v })
      expect(
        document.querySelector('nav [data-places]')?.getAttribute('data-places')?.split(' '),
        JSON.stringify(v),
      ).toEqual(navFor(v).map((p) => p.id))
      cleanup()
    }
  })
})

/**
 * ⚠️ A CLOSED GROUP HIDES THE RINGS ITS ROOMS DRAW, which is the cost §30b named: each link shows
 * who from your call is standing in that room, and grouping put five of those links behind a ▾.
 * So the header draws a ring for anybody in any of its rooms, and says which room.
 */
describe('who is in a group’s rooms', () => {
  const ana: PartyHere = { id: 'u-ana', name: 'Ana', route: 'paint', at: 0 }
  const bo: PartyHere = { id: 'u-bo', name: 'Bo', route: 'lab', at: 0 }

  it('rings the group, and says who is in which room', () => {
    strip({ who: { paint: [ana], lab: [bo] } })
    const play = screen.getByRole('button', { name: /Play/ })
    expect(play.style.boxShadow).toContain('inset')
    expect(play.title).toBe('Ana in Paint · Bo in Lab')
    expect(play.textContent).toContain('Ana in Paint · Bo in Lab')
  })

  it('leaves a group nobody is in alone', () => {
    strip({ who: { paint: [ana] } })
    const trackers = screen.getByRole('button', { name: /Trackers/ })
    expect(trackers.style.boxShadow).toBe('')
    expect(trackers.title).toBe('')
  })

  it('still rings the room itself once the group is open', () => {
    strip({ who: { paint: [ana] } })
    fireEvent.click(screen.getByRole('button', { name: /Play/ }))
    expect(screen.getByRole('link', { name: /Paint/ }).style.boxShadow).toContain('inset')
    expect(screen.getByRole('link', { name: /Lab/ }).style.boxShadow).toBe('')
  })
})
