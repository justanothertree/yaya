// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render } from '@testing-library/react'
import { Activity, StrictMode, useEffect, useState } from 'react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import app from '../App.tsx?raw'
import { whenFollowed } from './followHere'
import { landingOf, sectionOf, signInFrom, type Section, type Viewer } from './places'
import { useLanding } from './useLanding'
import self from './useLanding.test.tsx?raw'

/**
 * Where a visit starts, as App wires it (OPEN-DECISIONS §30a), asked over TIME — the half
 * places.test.ts cannot reach, because the session a first paint assumes is only a guess until the
 * server answers.
 *
 * ⚠️ THE TWO LINES THAT DECIDE ARE App's OWN; THE REST IS A DOUBLE OF App, IN App's WORDS. App is
 * too large to render here, so `Room` holds `active` exactly as App does — `useState(landingOf(…))`
 * and then `useLanding` — and copies App's effects around it: its hash sync, which PUSHES a room
 * that differs from the address and is declared below useLanding; its hashchange listener, which
 * reads sectionOf; its ear for a followed link; and, last, the gate that asks to be landed once
 * somebody has signed in. A double that skipped the push would let a landing that pushed look as if
 * it replaced.
 *
 * ⚠️ HISTORY IS COUNTED, because "Back does not lead to Feed again" is a claim about entries:
 * a landing that pushes leaves the address somebody opened one Back behind the Feed it became.
 */

const member: Viewer = {
  financeOn: true,
  authed: true,
  suspended: false,
  isAdmin: false,
  canFinance: false,
}
/** the same member once the server has confirmed them and their flags have come back */
const confirmed: Viewer = { ...member, isAdmin: true, canFinance: true }
const visitor: Viewer = { ...member, authed: false }
const suspended: Viewer = { ...member, suspended: true }

type Seen = {
  rooms: Section[]
  go: (s: Section) => void
  /** what App was told somebody followed, or was sent to: what brings a canvas window forward */
  told: Section[]
}

function Room({ viewer, seen }: { viewer: Viewer; seen: Seen }) {
  /* ⚠️ the wiring test at the bottom reads the lines under the next comment out of this file and
     looks for each in App.tsx, so they stay App's words exactly */
  /* App, line for line */
  const [active, setActive] = useState<Section>(() => landingOf(window.location.hash, viewer))
  const land = useLanding(viewer, active, setActive)
  /* App's hash sync (without its alias-query branch, which no case here reaches) */
  useEffect(() => {
    const base = (window.location.hash || '#').replace('#', '').split('?')[0]
    if (base !== active) window.location.hash = active
  }, [active])
  /* App's hashchange listener */
  useEffect(() => {
    const onHash = () => setActive(sectionOf(window.location.hash))
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [])
  /* App's ear for a followed link, which sets the room as its goTo does */
  useEffect(
    () =>
      whenFollowed((s) => {
        setActive(s)
        seen.told.push(s)
      }),
    [seen],
  )
  /* App's gate: the one "after signing in" there is */
  useEffect(() => {
    if (active === 'signin' && viewer.authed) land()
  }, [active, viewer, land])
  seen.rooms.push(active)
  seen.go = setActive
  return (
    <>
      {/* the strip's own Sign in, which sets the room AND is a link; and one in a room's text */}
      <a href="#signin" onClick={() => setActive('signin')}>
        the strip
      </a>
      <a href="#signin">a room</a>
    </>
  )
}

function open(hash: string, viewer: Viewer, strict = false) {
  /* a fresh address for each case, the way a new tab gets one */
  window.history.replaceState(null, '', hash === '' ? window.location.pathname : hash)
  const before = window.history.length
  const seen: Seen = { rooms: [], go: () => {}, told: [] }
  let now = viewer
  /* always inside an Activity, which does nothing while visible, so that `again` can hide and
     show the room without the remount a changed tree would cost */
  const tree = (mode: 'visible' | 'hidden') => {
    const room = (
      <Activity mode={mode}>
        <Room viewer={now} seen={seen} />
      </Activity>
    )
    return strict ? <StrictMode>{room}</StrictMode> : room
  }
  const view = render(tree('visible'))
  return {
    seen,
    press: (words: string) => fireEvent.click(view.getByText(words)),
    /** history entries this visit has added */
    added: () => window.history.length - before,
    /** the session answers, or changes */
    becomes: (v: Viewer) => {
      now = v
      act(() => view.rerender(tree('visible')))
    },
    /** a step the person takes: a nav link, a button, an arrow key */
    go: (s: Section) => act(() => seen.go(s)),
    /**
     * React runs every effect again and keeps every state, as a Fast Refresh does to App in dev.
     * An Activity hidden and shown is React's own way of doing exactly that.
     */
    again: () => {
      act(() => view.rerender(tree('hidden')))
      act(() => view.rerender(tree('visible')))
    },
  }
}

beforeEach(() => {
  window.history.replaceState(null, '', '/')
})
afterEach(cleanup)

describe('a member opening the bare address', () => {
  it('sees Feed on the first paint, never the portfolio first', () => {
    const v = open('', member)
    expect(v.seen.rooms).not.toContain('home')
    expect(v.seen.rooms.at(-1)).toBe('feed')
    expect(window.location.hash).toBe('#feed')
  })

  it('is not left an entry for Back to bounce off: the address is replaced, not added to', () => {
    const v = open('', member)
    expect(window.location.hash).toBe('#feed')
    expect(v.added()).toBe(0)
  })

  it('stays on Feed when the server confirms them', () => {
    const v = open('', member)
    v.becomes(confirmed)
    expect(v.seen.rooms.at(-1)).toBe('feed')
    expect(v.seen.rooms).not.toContain('home')
  })
})

describe('a visitor', () => {
  it('opens the portfolio at the bare address, and the address is left as App always left it', () => {
    const v = open('', visitor)
    expect(v.seen.rooms).toEqual(['home'])
    expect(window.location.hash).toBe('#home')
    /* App's own sync pushes `#home` over the bare address; nothing here touched that */
    expect(v.added()).toBe(1)
  })

  /** they are reading the portfolio, at an address App already wrote; nothing yanks them */
  it('is not moved by a sign-in from another tab while reading the portfolio', () => {
    const v = open('', visitor)
    v.becomes(member)
    expect(v.seen.rooms.at(-1)).toBe('home')
    expect(window.location.hash).toBe('#home')
  })
})

describe('a typed hash', () => {
  it('opens #home on the portfolio for a member, and the session arriving does not move it', () => {
    const v = open('#home', member)
    v.becomes(confirmed)
    expect(v.seen.rooms).not.toContain('feed')
    expect(window.location.hash).toBe('#home')
  })

  /** creating the account signs them in on this page, and its last screen offers its own doors */
  it('keeps a new member on the invite page while signing up signs them in', () => {
    const v = open('#invite?token=abc', visitor)
    v.becomes(member)
    expect(v.seen.rooms.every((r) => r === 'invite')).toBe(true)
    expect(window.location.hash).toBe('#invite?token=abc')
  })
})

describe('when the first paint guessed wrong', () => {
  /** the stored token was dead: a signed-out visit with no hash, which is the portfolio */
  it("takes a dead session's Feed back to the portfolio, by replacing", () => {
    const v = open('', member)
    v.becomes(visitor)
    expect(v.seen.rooms.at(-1)).toBe('home')
    expect(window.location.hash).toBe('#home')
    expect(v.added()).toBe(0)
  })

  it('takes a suspended account off a Feed it is not offered', () => {
    const v = open('', member)
    v.becomes(suspended)
    expect(v.seen.rooms.at(-1)).toBe('home')
  })

  /**
   * A sign-in link: the session is in the address, the first paint is a visitor's, and supabase-js
   * leaves the address bare once it has read the tokens. Straight after signing in is Feed.
   */
  it('lands a sign-in link on Feed once its session has arrived', () => {
    const v = open('#access_token=a&refresh_token=b&type=signup', visitor)
    expect(v.seen.rooms.at(-1)).toBe('home')
    act(() => {
      window.location.hash = ''
    })
    v.becomes(member)
    expect(v.seen.rooms.at(-1)).toBe('feed')
    expect(window.location.hash).toBe('#feed')
  })
})

describe('the person moved before the session arrived', () => {
  it('stays where they went', () => {
    const v = open('', member)
    v.go('chat')
    v.becomes(visitor)
    expect(v.seen.rooms.at(-1)).toBe('chat')
    expect(window.location.hash).toBe('#chat')
  })

  /**
   * ⚠️ THE CASE ONLY "SPENT" CATCHES. Back on Feed by their own hand, the room and the address are
   * both exactly what the landing left — so nothing but remembering that they moved stops a dead
   * session throwing them to the portfolio from a room they chose.
   */
  it('stays on Feed when they went away and came back to it themselves', () => {
    const v = open('', member)
    v.go('chat')
    v.go('feed')
    expect(window.location.hash).toBe('#feed')
    v.becomes(visitor)
    expect(v.seen.rooms.at(-1)).toBe('feed')
  })
})

/**
 * ⚠️ AN EFFECT IS NOT RUN ONCE, and the landing's write has to be. In dev every saved edit to App,
 * or to anything it imports, re-creates App's effects with its state kept — so a landing that
 * wrote again took whoever was looking back to Feed from the room they had gone to.
 */
describe('when React runs the landing again', () => {
  it('leaves the person in the room they went to, at its own address', () => {
    const v = open('', member)
    v.go('chronicle')
    expect(window.location.hash).toBe('#chronicle')
    v.again()
    expect(v.seen.rooms.at(-1)).toBe('chronicle')
    expect(window.location.hash).toBe('#chronicle')
  })
})

describe('straight after signing in', () => {
  it('lands on Feed and replaces #signin, so Back goes past the sign-in page', () => {
    const v = open('#signin', visitor)
    expect(v.seen.rooms).toEqual(['signin'])
    v.becomes(member)
    expect(v.seen.rooms.at(-1)).toBe('feed')
    expect(window.location.hash).toBe('#feed')
    expect(v.added()).toBe(0)
  })

  it('lands a suspended account on the portfolio, where a bare address takes it', () => {
    const v = open('#signin', visitor)
    v.becomes(suspended)
    expect(v.seen.rooms.at(-1)).toBe('home')
  })
})

/**
 * Signing in from a park or scrap link goes back to the link (OPEN-DECISIONS §98), whichever way
 * they got to the sign-in page, and from anywhere else it is still Feed.
 *
 * ⚠️ EVERY STEP WAITS, because the link is picked up from a hashchange, and that arrives on a later
 * task here as it does in a browser.
 *
 * ⚠️ AND "THE GAMES WINDOW IS BROUGHT FORWARD" IS ASKED OF WHAT App WAS TOLD, never of a hashchange:
 * happy-dom sends one for a replaceState and no browser does, so a return that only replaced the
 * address would look here as if everything had heard it.
 */
describe('signing in from a friend’s link', () => {
  const PARK = '#games?play=park&park=Salt%20%26%20Pepper'
  const SCRAP = '#games?play=fight&bout=bcdfgh'

  const settle = () => act(() => new Promise<void>((r) => setTimeout(r, 20)))
  /** the room, once everything the address set off has been heard */
  const arrive = async (hash: string, viewer: Viewer, strict = false) => {
    window.history.replaceState(null, '', '/')
    await settle()
    const v = open(hash, viewer, strict)
    await settle()
    return v
  }
  type Visit = Awaited<ReturnType<typeof arrive>>
  const go = async (v: Visit, s: Section) => {
    v.go(s)
    await settle()
  }
  const press = async (v: Visit, words: string) => {
    v.press(words)
    await settle()
  }
  const signsIn = async (v: Visit) => {
    v.becomes(member)
    await settle()
  }
  const there = (v: Visit) => [v.seen.rooms.at(-1), window.location.hash]

  /** the ways to the sign-in page, which move the address each in their own way */
  const DOORS = {
    'the strip’s Sign in, a link that also sets the room': (v: Visit) => press(v, 'the strip'),
    'a plain link in a room': (v: Visit) => press(v, 'a room'),
    'the ⚙, the phone’s bar and the arrow keys, which only set the room': (v: Visit) =>
      go(v, 'signin'),
  }

  for (const [door, use] of Object.entries(DOORS))
    it.each([PARK, SCRAP])(`goes back to it, by ${door}: %s`, async (link) => {
      const v = await arrive(link, visitor)
      await use(v)
      expect(there(v)).toEqual(['signin', signInFrom(link)])
      await signsIn(v)
      expect(there(v)).toEqual(['games', link])
      expect(v.seen.rooms).not.toContain('feed')
    })

  it('tells App where they went back to, once, and replaces the sign-in page', async () => {
    const v = await arrive(PARK, visitor)
    await press(v, 'the strip')
    expect([v.seen.told, v.added()]).toEqual([[], 1])
    await signsIn(v)
    expect([v.seen.told, v.added()]).toEqual([['games'], 1])
  })

  it('keeps the link when Sign in is pressed again on the sign-in page', async () => {
    const v = await arrive(PARK, visitor)
    await press(v, 'the strip')
    await press(v, 'the strip')
    await press(v, 'a room')
    expect(there(v)).toEqual(['signin', signInFrom(PARK)])
    await signsIn(v)
    expect(there(v)).toEqual(['games', PARK])
  })

  it('is one Back from the sign-in page, however often Sign in is pressed there', async () => {
    const v = await arrive(PARK, visitor)
    await press(v, 'the strip')
    await press(v, 'the strip')
    await press(v, 'a room')
    act(() => window.history.back())
    await settle()
    expect(there(v)).toEqual(['games', PARK])
  })

  it('is Feed for somebody who went to another room first', async () => {
    const v = await arrive(PARK, visitor)
    await go(v, 'paint')
    await press(v, 'the strip')
    expect(there(v)).toEqual(['signin', '#signin'])
    await signsIn(v)
    expect(there(v)).toEqual(['feed', '#feed'])
  })

  /* the link is let go once it has been used: nothing about the first sign-in is left for the next */
  it('is Feed the next time, from somewhere else', async () => {
    const v = await arrive(PARK, visitor)
    await press(v, 'the strip')
    await signsIn(v)
    v.becomes(visitor)
    await go(v, 'chat')
    await press(v, 'the strip')
    await signsIn(v)
    expect(there(v)).toEqual(['feed', '#feed'])
  })

  it('is the link again the next time, from the link again', async () => {
    const v = await arrive(PARK, visitor)
    for (let n = 0; n < 2; n++) {
      v.becomes(visitor)
      await press(v, 'the strip')
      expect(there(v)).toEqual(['signin', signInFrom(PARK)])
      await signsIn(v)
      expect(there(v)).toEqual(['games', PARK])
    }
  })

  /* a reload sends no hashchange, so what it has to go by is the address and nothing else */
  it('outlives a reload of the sign-in page', async () => {
    const v = await arrive(signInFrom(SCRAP), visitor)
    expect(there(v)).toEqual(['signin', signInFrom(SCRAP)])
    await signsIn(v)
    expect(there(v)).toEqual(['games', SCRAP])
  })

  it.each([
    ['as it is built', false],
    ['as it runs in dev, where effects go twice', true],
  ])('goes straight there for somebody already signed in, %s', async (_, strict) => {
    const v = await arrive(signInFrom(SCRAP), member, strict)
    expect(there(v)).toEqual(['games', SCRAP])
  })

  it.each([
    'https://example.com/#games?play=park',
    '//example.com',
    'javascript:alert(1)',
    'chat?room=x',
    'signin',
    'games?play=minions',
  ])('follows no other `then`: %s', async (then) => {
    const v = await arrive('#signin?' + new URLSearchParams({ then }), visitor)
    await signsIn(v)
    expect(there(v)).toEqual(['feed', '#feed'])
    expect(v.seen.told).toEqual([])
  })
})

/**
 * ⚠️ AND THE DOUBLE IS ONLY WORTH WHAT IT SHARES WITH App, so that is asked as well. Nothing renders
 * App, and nothing small could: it mounts the docks, backdrops, pets and voice the whole site runs
 * on, and no test anywhere mounts it or stubs its children. So App's first state put back to
 * `sectionOf`, or its sign-in gate put back to `setActive('home')`, left every case above green
 * while every member landed on the portfolio. These read App's text, as dev-bench-sweep.test.mjs
 * does: the lines `Room` says are App's must be App's, called ahead of App's hash sync, and the
 * gate must hand the room to `land`.
 */
describe("the double is App's own wiring", () => {
  /** prettier may rewrap a line; it never changes the words */
  const words = (s: string) => s.replace(/\s+/g, ' ')
  const APP = words(app)
  /** the lines Room marks as App's, read out of Room itself so that the two cannot drift apart */
  const copied = words(self)
    .split('/* App, line for line */')[1]
    .split('/*')[0]
    .split(/ (?=const )/)
    .map((line) => line.trim())
    .filter(Boolean)

  it("starts the room where landingOf says, and the landing ahead of App's hash sync", () => {
    expect(copied).toHaveLength(2)
    /* asked as a yes or no, so a miss names the line rather than printing all of App */
    for (const line of copied) expect(APP.includes(line), `App.tsx has no: ${line}`).toBe(true)
    const sync = APP.indexOf('window.location.hash = active + suffix')
    expect(sync, "App's hash sync is not where this reads it").toBeGreaterThan(-1)
    expect(APP.indexOf(copied[1]), 'useLanding is called below the hash sync').toBeLessThan(sync)
  })

  it('hands a member who has just signed in to land, which picks Feed', () => {
    const gate = APP.match(/active === 'signin' && isFinanceAuthed\) \{([^}]*)\}/)
    expect(gate, 'the sign-in gate is not where this reads it').not.toBeNull()
    expect(gate?.[1].trim()).toBe('land()')
  })
})
