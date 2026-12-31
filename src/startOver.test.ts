import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  AGAIN_AFTER,
  mayStartOver,
  startOver,
  START_OVER_KEY,
  wouldAsk,
  type Mark,
} from './startOver'

/**
 * A page that loads itself again, once. Plain node: the window is made by hand, so that a reload
 * can be counted, and so that the page after it can be loaded and asked again.
 *
 * The same rule in index.html's own script is run beside this one in src/site/landing.meta.test.ts.
 */

const OLD = '/assets/index-aaaaaaaa.js'
const NEW = '/assets/index-bbbbbbbb.js'
const NOW = 1_800_000_000_000

afterEach(() => vi.restoreAllMocks())

type Page = {
  build: string | null
  by?: 'navigate' | 'reload'
  /** how long this page has been open */
  age?: number
  store?: Map<string, string>
  refuses?: 'reading' | 'writing'
}

function page({ build, by = 'navigate', age = 2000, store = new Map(), refuses }: Page) {
  const seen: string[] = []
  const no = () => {
    throw new Error('The operation is insecure.')
  }
  const win = {
    document: { querySelector: () => (build === null ? null : { getAttribute: () => build }) },
    location: { reload: () => void seen.push('reload') },
    performance: { now: () => age, getEntriesByType: () => [{ type: by }] },
    sessionStorage: {
      getItem: (k: string) => (refuses === 'reading' ? no() : (store.get(k) ?? null)),
      setItem: (k: string, v: string) => {
        if (refuses) no()
        seen.push('mark')
        store.set(k, v)
      },
    },
  }
  return { win: win as unknown as Window, seen, store }
}

describe('may it?', () => {
  it('once for a build, and once in ten minutes for any two', () => {
    const table: Array<[string, Mark | null, boolean]> = [
      ['nothing was ever reloaded', null, true],
      ['this very build, a moment ago', { build: OLD, at: NOW - 1000 }, false],
      ['this very build, a year ago', { build: OLD, at: NOW - 365 * 86_400_000 }, false],
      ['another build, nine minutes ago', { build: NEW, at: NOW - 9 * 60_000 }, false],
      ['another build, eleven minutes ago', { build: NEW, at: NOW - 11 * 60_000 }, true],
      ['another build, and the clock put back since', { build: NEW, at: NOW + 60_000 }, false],
    ]
    for (const [what, last, answer] of table)
      expect(mayStartOver(last, OLD, NOW), what).toBe(answer)
  })
})

describe('starting over', () => {
  it('writes the mark first, then goes', () => {
    vi.spyOn(Date, 'now').mockReturnValue(NOW)
    const p = page({ build: OLD })
    expect(startOver(p.win)).toBe('going')
    expect(p.seen).toEqual(['mark', 'reload'])
    expect(JSON.parse(p.store.get(START_OVER_KEY)!)).toEqual({ build: OLD, at: NOW })
  })

  it('says it has been tried, when the same build comes back', () => {
    const { store, win } = page({ build: OLD })
    startOver(win)
    const again = page({ build: OLD, by: 'reload', store })
    expect(startOver(again.win)).toBe('tried')
    expect(again.seen).toEqual([])
  })

  it('an hour later says nothing about it, and still does not go twice for one build', () => {
    /* somebody opens the page afresh in the same tab, and another room is gone. "Give it a few
       minutes" was the answer to the last one: refreshing works at once (found in review). */
    const clock = vi.spyOn(Date, 'now').mockReturnValue(NOW)
    const { store, win } = page({ build: OLD })
    startOver(win)
    for (const [minutes, says] of [
      [9, 'tried'],
      [11, 'no'],
      [60, 'no'],
      [60 * 24 * 365, 'no'],
    ] as const) {
      clock.mockReturnValue(NOW + minutes * 60_000)
      const later = page({ build: OLD, store, age: 5000 })
      expect(startOver(later.win), `${minutes} minutes`).toBe(says)
      expect(later.seen, `${minutes} minutes`).toEqual([])
    }
  })

  it('does not go again for a newer build that is broken too', () => {
    /* ⚠️ with 'navigate' the mark is on its own. A page that says it is a reload is stopped by the
       other lock as well, and this stayed green with either one of them taken out. */
    for (const by of ['reload', 'navigate'] as const) {
      const { store, win } = page({ build: OLD })
      startOver(win)
      const again = page({ build: NEW, by, store })
      expect(startOver(again.win), by).toBe('no')
      expect(again.seen, by).toEqual([])
    }
  })

  it('stops with nothing remembered at all: a page fresh from a reload does not reload', () => {
    const p = page({ build: OLD, by: 'reload' })
    expect(startOver(p.win)).toBe('no')
    expect(p.seen).toEqual([])
    /* but one that was reloaded this morning and has been open since is an ordinary old tab */
    const old = page({ build: OLD, by: 'reload', age: AGAIN_AFTER * 3 })
    expect(startOver(old.win)).toBe('going')
  })

  it('does nothing where it could not remember having done it', () => {
    for (const refuses of ['reading', 'writing'] as const) {
      const p = page({ build: OLD, refuses })
      expect(startOver(p.win), refuses).toBe('no')
      expect(p.seen, refuses).toEqual([])
    }
  })

  it('does nothing on the dev server, which has no builds to tell apart', () => {
    const p = page({ build: null })
    expect(startOver(p.win)).toBe('no')
    expect(p.seen).toEqual([])
  })
})

describe('would leaving ask first?', () => {
  it('asks everything on the page that would, and takes any one of them for an answer', () => {
    const win = new EventTarget() as unknown as Window
    expect(wouldAsk(win)).toBe(false)
    const quiet = vi.fn()
    win.addEventListener('beforeunload', quiet)
    expect(wouldAsk(win)).toBe(false)
    expect(quiet).toHaveBeenCalledTimes(1)
    /* the way every editor here says it */
    const unsaved = (e: Event) => e.preventDefault()
    win.addEventListener('beforeunload', unsaved)
    expect(wouldAsk(win)).toBe(true)
    win.removeEventListener('beforeunload', unsaved)
    expect(wouldAsk(win)).toBe(false)
  })
})
