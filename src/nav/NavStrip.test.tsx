// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { SettingsMenu } from '../components/SettingsMenu'
import type { PartyHere } from '../party/party'
import { NavStrip } from './NavStrip'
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

  it('says it holds the room you are in', () => {
    strip({ active: 'chronicle' })
    const trackers = screen.getByRole('button', { name: /Trackers/ })
    expect(trackers.className).toContain('is-current')
    expect(trackers.textContent).toContain('you are in Chronicle')
    expect(screen.getByRole('button', { name: /Play/ }).className).not.toContain('is-current')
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
