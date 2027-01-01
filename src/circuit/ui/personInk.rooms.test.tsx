// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { Profiler, type ReactElement } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { contrast, parseHex } from '../../theme/customTheme'
import type { FeedSocial } from '../social'
import type { CircuitState, Person } from '../types'

/**
 * The Circuit's names on a page whose theme is switched under them.
 *
 * ⚠️ EACH VIEW IS DRAWN ONCE AND NEVER HANDED NEW PROPS, because that is how the canvas holds it:
 * App keeps the element Circuit gave it, so nothing Circuit does can redraw a window. With the
 * theme watched from Circuit alone, switching light to dark left every name on the canvas in its
 * darkened ink on a dark window, 2.5 to 2.8 to 1 (measured in Chrome, 1 Jan 2027). That is worse
 * than the fault the ink was written for.
 */
let state: CircuitState
vi.mock('../store', () => ({
  useCircuit: () => state,
  circuitStore: { getState: () => state, refresh: async () => {} },
}))
const social: FeedSocial = {
  uid: null,
  reactionsByLog: {},
  commentsByLog: {},
  failed: false,
  retry: () => {},
  toggleReaction: async () => null,
  addComment: async () => null,
  deleteComment: async () => null,
}
vi.mock('../social', async (original) => ({
  ...(await original<typeof import('../social')>()),
  useFeedSocial: () => social,
}))
const { Board } = await import('./Board')
const { Charts } = await import('./Charts')
const { Feed } = await import('./Feed')
const { Log } = await import('./Log')
const { Ratings } = await import('../../sections/Ratings')

/* the colour that reads worst on white, 1.59 to 1 */
const YELLOW = '#f5c842'
const LIGHT = {
  '--bg': '#ffffff',
  '--panel': '#f7fafc',
  '--card2': '#f3f6fb',
  '--b1': '#eef1f6',
  '--b2': '#dce1ea',
}
const DARK = {
  '--bg': '#08080f',
  '--panel': '#1a1a28',
  '--card2': '#20202e',
  '--b1': '#272738',
  '--b2': '#32324a',
}
const person = (id: string, name: string, color: string): Person => ({
  id,
  name,
  color,
  goal: 30,
  exercises: [{ id: 'quad', name: 'Quad Curl', unit: 'reps', mult: 1, col: 0, row: 0 }],
  colLabels: [],
})

const wear = (name: string, tokens: Record<string, string>) => {
  const root = document.documentElement
  for (const [k, v] of Object.entries(tokens)) root.style.setProperty(k, v)
  root.setAttribute('data-theme', name)
}
/** the switch as a browser tells it: the observer hears after the attributes have been written */
const switchTo = (name: string, tokens: Record<string, string>) =>
  act(async () => {
    wear(name, tokens)
    await new Promise((r) => setTimeout(r, 0))
  })

/** the colour the letters are really given: the nearest `color` on or above them, as #rrggbb */
const inkOf = (el: Element): string => {
  for (let at: HTMLElement | null = el as HTMLElement; at; at = at.parentElement) {
    const c = at.style.color
    if (!c || c === 'inherit') continue
    const rgb = /^rgb\((\d+), ?(\d+), ?(\d+)\)$/.exec(c)
    const hex = rgb
      ? '#' +
        rgb
          .slice(1)
          .map((n) => (+n).toString(16).padStart(2, '0'))
          .join('')
      : c
    expect(parseHex(hex), `a colour this can read: ${c}`).toBeTruthy()
    return hex
  }
  throw new Error('nothing above these letters names a colour')
}
/** yellow at 13% over a ground, as Feed's table tints a day */
const washed = (ground: string) => {
  const f = parseHex(YELLOW)!
  const g = parseHex(ground)!
  const a = 0x22 / 255
  return (
    '#' +
    [f.r * a + g.r * (1 - a), f.g * a + g.g * (1 - a), f.b * a + g.b * (1 - a)]
      .map((v) => Math.round(v).toString(16).padStart(2, '0'))
      .join('')
  )
}

beforeEach(() => {
  const today = new Date()
  const iso = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(
    today.getDate(),
  ).padStart(2, '0')}`
  state = {
    people: [person('bo', 'Bo', YELLOW), person('ana', 'Ana', '#7c6af7')],
    logs: [
      { id: 'l1', personId: 'bo', date: iso, entries: [{ eid: 'quad', val: 47 }] },
      { id: 'l2', personId: 'ana', date: iso, entries: [{ eid: 'quad', val: 31 }] },
    ],
    movies: [
      {
        id: 'dune',
        title: 'Dune',
        kind: 'movie',
        ratings: { bo: { score: 80 }, ana: { score: 64 } },
      },
    ],
    watchlist: [],
    groups: [],
  } as CircuitState
  localStorage.clear()
  wear('light', LIGHT)
})
afterEach(() => {
  cleanup()
  document.documentElement.removeAttribute('style')
  document.documentElement.removeAttribute('data-theme')
})

const boardName = () =>
  [...document.querySelectorAll('.cz-board-name')].find((e) => e.textContent === 'Bo')!

/** every place a view writes this name, or this number, in the person's own colour */
const views: Array<[string, () => ReactElement, () => void, () => Element[]]> = [
  [
    'the Board’s names',
    () => <Board />,
    () => {},
    () => [...document.querySelectorAll('.cz-board-name')].filter((e) => e.textContent === 'Bo'),
  ],
  [
    'the Log’s chips',
    () => <Log defaultPersonId="ana" />,
    () => {},
    () => screen.getAllByRole('button', { name: /Bo$/ }),
  ],
  [
    'the Feed’s cards',
    () => <Feed onOpenLog={() => {}} />,
    () => {},
    () => screen.getAllByRole('button', { name: /^Open Bo's log/ }),
  ],
  [
    'the Feed’s table, heading and day',
    () => <Feed />,
    () => fireEvent.click(screen.getByRole('button', { name: /Table/ })),
    () => [...screen.getAllByRole('columnheader', { name: /Bo/ }), ...screen.getAllByText('47')],
  ],
  ['the Charts’ key', () => <Charts />, () => {}, () => screen.getAllByText('Bo')],
  [
    'the Ratings table’s heads',
    () => <Ratings />,
    () => {},
    () => screen.getAllByRole('columnheader', { name: /Bo/ }),
  ],
  /* what opens over a view, or inside one, is drawn by it: these hold no watch of their own */
  [
    'a person’s own sheet',
    () => <Board />,
    () => fireEvent.click(boardName()),
    () => within(screen.getByRole('dialog')).getAllByText('Bo'),
  ],
  [
    'the Ratings stats',
    () => <Ratings />,
    () => fireEvent.click(screen.getByRole('button', { name: /Stats/ })),
    () => screen.getAllByText('Bo'),
  ],
]

describe('a name in somebody’s own colour', () => {
  it.each(views)(
    '%s read on the light theme, and follow a switch both ways',
    async (_, view, open, letters) => {
      render(view())
      await act(async () => {
        for (let i = 0; i < 10; i++) await Promise.resolve()
      })
      open()
      const inks = () => {
        const found = letters()
        expect(found.length).toBeGreaterThan(0)
        return found.map(inkOf)
      }
      const reads = (ink: string) => {
        for (const ground of Object.values(LIGHT))
          for (const under of [ground, washed(ground)])
            expect(contrast(ink, under), `${ink} on ${under}`).toBeGreaterThanOrEqual(4.5)
      }
      inks().forEach(reads)
      await switchTo('dark', DARK)
      for (const ink of inks()) expect(ink).toBe(YELLOW)
      await switchTo('light', LIGHT)
      inks().forEach(reads)
    },
  )

  /* a chip that is on is filled with the colour, so its letters answer to the fill and not the page.
     They were white whatever it was: 1.59 to 1 on this one */
  const chips: Array<[string, () => ReactElement, () => void]> = [
    ['the Log', () => <Log defaultPersonId="bo" />, () => {}],
    [
      'the Feed’s filter',
      () => <Feed />,
      () => {
        const bo = () => screen.queryByRole('button', { name: 'Bo', pressed: false })
        if (!bo()) fireEvent.click(screen.getByRole('button', { name: /Filter/ }))
        fireEvent.click(bo()!)
      },
    ],
    [
      'the Ratings columns',
      () => <Ratings />,
      () => fireEvent.click(screen.getByRole('button', { name: /Columns/ })),
    ],
  ]
  it.each(chips)(
    'reads on its own fill when it is the chip chosen in %s',
    async (_, view, open) => {
      render(view())
      await act(async () => {
        for (let i = 0; i < 10; i++) await Promise.resolve()
      })
      open()
      const on = screen
        .getAllByRole('button', { name: /Bo$/ })
        .filter((b) => b.style.background && b.style.background !== 'transparent')
      expect(on.map((b) => b.style.background)).toEqual([YELLOW])
      expect(contrast(inkOf(on[0]), YELLOW)).toBeGreaterThanOrEqual(4.5)
    },
  )

  it('a palette somebody made is read by its own background, and it is written as style alone', async () => {
    render(<Board />)
    const name = () => inkOf(boardName())
    const was = name()
    await act(async () => {
      for (const [k, v] of Object.entries(DARK)) document.documentElement.style.setProperty(k, v)
      await new Promise((r) => setTimeout(r, 0))
    })
    expect(was).not.toBe(YELLOW)
    expect(name()).toBe(YELLOW)
  })

  it('the height of the top bar, written in the same place, does not redraw a board', async () => {
    let drawn = 0
    const write = (name: string, value: string) =>
      act(async () => {
        document.documentElement.style.setProperty(name, value)
        await new Promise((r) => setTimeout(r, 0))
      })
    render(
      <Profiler id="board" onRender={() => void drawn++}>
        <Board />
      </Profiler>,
    )
    await write('--nav-h', '61px')
    const was = drawn
    await write('--nav-h', '62px')
    expect(drawn).toBe(was)
    /* and the count does move for a surface, or it would say nothing */
    await write('--bg', '#08080f')
    expect(drawn).toBeGreaterThan(was)
  })
})
