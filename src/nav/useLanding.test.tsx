// @vitest-environment happy-dom
import { act, cleanup, render } from '@testing-library/react'
import { Activity, useEffect, useState } from 'react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import app from '../App.tsx?raw'
import { landingOf, sectionOf, type Section, type Viewer } from './places'
import { useLanding } from './useLanding'
import self from './useLanding.test.tsx?raw'

/**
 * Where a visit starts, as App wires it (OPEN-DECISIONS §30a), asked over TIME — the half
 * places.test.ts cannot reach, because the session a first paint assumes is only a guess until the
 * server answers.
 *
 * ⚠️ THE TWO LINES THAT DECIDE ARE App's OWN; THE REST IS A DOUBLE OF App, IN App's WORDS. App is
 * too large to render here, so `Room` holds `active` exactly as App does — `useState(landingOf(…))`
 * and then `useLanding` — and copies the two effects of App's that move the address: its hash sync,
 * which PUSHES a room that differs from the address and is declared below useLanding, and its
 * hashchange listener, which reads sectionOf. A double that skipped the push would let a landing
 * that pushed look as if it replaced.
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

type Seen = { rooms: Section[]; go: (s: Section) => void; land: () => void }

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
  seen.rooms.push(active)
  seen.go = setActive
  seen.land = land
  return null
}

function open(hash: string, viewer: Viewer) {
  /* a fresh address for each case, the way a new tab gets one */
  window.history.replaceState(null, '', hash === '' ? window.location.pathname : hash)
  const before = window.history.length
  const seen: Seen = { rooms: [], go: () => {}, land: () => {} }
  let now = viewer
  /* always inside an Activity, which does nothing while visible, so that `again` can hide and
     show the room without the remount a changed tree would cost */
  const tree = (mode: 'visible' | 'hidden') => (
    <Activity mode={mode}>
      <Room viewer={now} seen={seen} />
    </Activity>
  )
  const view = render(tree('visible'))
  return {
    seen,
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
    act(() => v.seen.land())
    expect(v.seen.rooms.at(-1)).toBe('feed')
    expect(window.location.hash).toBe('#feed')
    expect(v.added()).toBe(0)
  })

  it('lands a suspended account on the portfolio, where a bare address takes it', () => {
    const v = open('#signin', visitor)
    v.becomes(suspended)
    act(() => v.seen.land())
    expect(v.seen.rooms.at(-1)).toBe('home')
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
