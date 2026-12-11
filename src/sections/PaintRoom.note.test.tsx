// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { paintNote } from '../draw/paintNote'
import { gallery, removeArt, saveArt } from '../draw/gallery'
import { noteKept, noteNotKept, notKept } from '../library/notKept'
import css from '../index.css?raw'

/**
 * The line under Paint's paper, asked of the ROOM rather than of the sentence.
 *
 * ⚠️ THE SENTENCES WERE NEVER THE BUG. "Nothing here is uploaded." was said to members because
 * the room took no props and so could not tell a member from a visitor — and
 * src/draw/paintNote.test.ts asks only the pure `paintNote`, which would stay green if the room
 * went back to the old constant, or ignored what it is told. This renders the
 * room for each kind of visitor and reads the line a person reads.
 *
 * The other half of the wiring is App passing it: `viewer` is a required prop, and it is App's own
 * `viewer` rather than an expression built at the mount — the first version passed
 * `hasFinanceSupabaseEnv() && isFinanceAuthed`, which dropped the suspension and told a paused
 * member, whose every keep the account refuses, that their drawings follow it.
 */

vi.mock('../finance/client', () => ({
  getSupabaseClient: () => ({
    rpc: () => Promise.resolve({ data: [], error: null }),
    /* the map maker asks on mount whether anybody is signed in (park/mapsCloud.ts `signedIn`) */
    auth: { getSession: () => Promise.resolve({ data: { session: null }, error: null }) },
  }),
  getSupabaseClientOrNull: () => null,
}))

const { PaintRoom } = await import('./PaintRoom')

afterEach(cleanup)

const note = (c: HTMLElement) => c.querySelector('.paint-note')?.textContent ?? ''

/** who is looking, as App's `viewer` says it */
const MEMBER = { financeOn: true, authed: true, suspended: false }
const PAUSED = { financeOn: true, authed: true, suspended: true }
const VISITOR = { financeOn: true, authed: false, suspended: false }
/** a build with no Supabase environment: no Sign in in the nav, and no account to follow */
const NO_BACKEND = { financeOn: false, authed: false, suspended: false }

describe('the line under the paper', () => {
  it('signed in: says what you keep follows your account, and never that it stays here', () => {
    const { container } = render(<PaintRoom viewer={MEMBER} />)
    expect(note(container)).toMatch(/account/i)
    expect(note(container)).not.toMatch(/this browser/i)
    expect(note(container)).not.toMatch(/upload/i)
  })

  it('signed out: says it stays in this browser, and that signing in carries it', () => {
    const { container } = render(<PaintRoom viewer={VISITOR} />)
    expect(note(container)).toMatch(/this browser/i)
    expect(note(container)).toMatch(/sign in/i)
  })

  it('a build with no backend: says it stays in this browser, and never to sign in', () => {
    const { container } = render(<PaintRoom viewer={NO_BACKEND} />)
    expect(note(container)).toMatch(/this browser/i)
    expect(note(container)).not.toMatch(/sign in/i)
    expect(note(container)).not.toMatch(/account/i)
  })

  it('signed in but paused: says it stays in this browser while paused, not that it follows', () => {
    const { container } = render(<PaintRoom viewer={PAUSED} />)
    expect(note(container)).toMatch(/this browser/i)
    expect(note(container)).toMatch(/paused/i)
    expect(note(container)).not.toMatch(/follows/i)
    expect(note(container)).not.toMatch(/sign in/i)
  })

  it('signing in with the room open changes the line, without leaving the room', () => {
    const { container, rerender } = render(<PaintRoom viewer={VISITOR} />)
    const before = note(container)
    rerender(<PaintRoom viewer={MEMBER} />)
    expect(note(container)).not.toBe(before)
    expect(note(container)).not.toMatch(/this browser/i)
  })

  it('a pause arriving with the room open changes the line too', () => {
    const { container, rerender } = render(<PaintRoom viewer={MEMBER} />)
    rerender(<PaintRoom viewer={PAUSED} />)
    expect(note(container)).toMatch(/paused/i)
  })
})

/**
 * ⚠️ THE MAP MAKER HAS A KEEP OF ITS OWN, AND THE LINE IS NOT ABOUT IT. Every sentence above is
 * about a DRAWING — the gallery, which the library watcher syncs. A map is kept by MapMaker into a
 * different store with different rules: maps are not one of library/cloud.ts's `localRows` kinds,
 * so a map a visitor keeps is never carried to the account by signing in, and one a paused member
 * keeps is refused with nothing left owed. With the map maker open the line sat under "⬇ Keep the
 * map" promising both. MapMaker says where each map went itself, so the line steps aside with the
 * paper. Asked of the whole room's TEXT as well as of the element, so a line that moved somewhere
 * else under the map maker would still be caught.
 */
describe('with the map maker open', () => {
  /** the line App's viewer would get, whatever element it sits in */
  const LINES = [MEMBER, PAUSED, VISITOR, NO_BACKEND].map(paintNote)
  const openMaps = (c: HTMLElement) => {
    const door = [...c.querySelectorAll('button')].find((b) => b.textContent === '🗺 Make a map')
    if (!door) throw new Error('no "Make a map" button in the room')
    fireEvent.click(door)
    /* the map maker is really open, so an empty answer below is not a room that never got there */
    expect(c.querySelector('.map-maker')).not.toBeNull()
  }

  for (const [who, viewer] of [
    ['signed out', VISITOR],
    ['paused', PAUSED],
    ['signed in', MEMBER],
    ['no backend', NO_BACKEND],
  ] as const) {
    it(`${who}: says nothing about where a kept map goes`, () => {
      const { container } = render(<PaintRoom viewer={viewer} />)
      expect(container.querySelector('.paint-wrap > .paint-note')).not.toBeNull()
      openMaps(container)
      expect(container.querySelector('.paint-wrap > .paint-note')).toBeNull()
      for (const line of LINES) expect(container.textContent).not.toContain(line)
    })
  }

  it('closing the map maker brings the line back', () => {
    const { container } = render(<PaintRoom viewer={VISITOR} />)
    openMaps(container)
    const close = [...container.querySelectorAll('button')].find(
      (b) => b.textContent === '✕ Close the map maker',
    )
    if (!close) throw new Error('no way out of the map maker')
    fireEvent.click(close)
    expect(note(container)).toBe(paintNote(VISITOR))
  })
})

/**
 * The gallery's line about the account, as the room draws it.
 *
 * ⚠️ IT OUTLIVES A SIGN-OUT NOW (library/notKept.ts noteAccount), and signed out the line under
 * the paper says signing in carries what you keep to your account. A picture too big for ANY
 * account is the exception to that, so it is still named; "your account is full" is about an
 * account nobody here is signed in as, so it is not.
 */
describe('the gallery says which pictures are not on the account', () => {
  const sq = (name: string) => ({
    v: 1 as const,
    name,
    ratio: 1,
    bg: null,
    strokes: [{ t: 'brush' as const, c: '#4a7c3f', a: 1, w: 0.03, p: [0.2, 0.2, 0.8, 0.8] }],
  })
  const keep = (...names: string[]) => names.forEach((n) => saveArt(sq(n)))
  const open = (c: HTMLElement) => {
    const door = c.querySelector<HTMLButtonElement>('button[title="Drawings you have kept"]')
    if (!door) throw new Error('no gallery button in the room')
    fireEvent.click(door)
    return c.querySelector('.paint-gallery-off')?.textContent ?? ''
  }
  /* the gallery and the list are module state shared with the rest of this file: emptied after */
  afterEach(() => {
    cleanup()
    act(() => {
      for (const a of gallery()) removeArt(a.id)
      for (const i of notKept()) noteKept(i.kind, i.name)
    })
  })

  /* one long unspaced name, the shape that has to wrap */
  const LONG = 'eyepatchheadhitthatnorowcouldevershowfromendtoend'

  it('signed out: names the one too big for any account, and not one the account was full for', () => {
    keep(LONG, 'Dawn')
    noteNotKept('art', LONG, 'too-big', 'u1')
    noteNotKept('art', 'Dawn', 'full', 'u1')
    const { container } = render(<PaintRoom viewer={VISITOR} />)
    expect(open(container)).toBe(
      `1 of these is in this browser, not on your account — too big: ${LONG}.`,
    )
  })

  it('signed in: names both, with no one reason for the pair', () => {
    keep('Mural', 'Dawn')
    noteNotKept('art', 'Mural', 'too-big', 'u1')
    noteNotKept('art', 'Dawn', 'full', 'u1')
    const { container } = render(<PaintRoom viewer={MEMBER} />)
    expect(open(container)).toBe(
      '2 of these are in this browser, not on your account: Mural, Dawn.',
    )
  })

  it('names only pictures still in the gallery', () => {
    keep('Mural')
    noteNotKept('art', 'Mural', 'too-big', 'u1')
    noteNotKept('art', 'Gone', 'too-big', 'u1')
    const { container } = render(<PaintRoom viewer={MEMBER} />)
    expect(open(container)).toBe(
      '1 of these is in this browser, not on your account — too big: Mural.',
    )
  })

  /* ⚠️ A NAME MAY BE 60 CHARACTERS WITH NO SPACE (strokes.ts MAX_NAME), and this line repeats
     names in full where the rows ellipsize them — so it must break inside one, or the popup
     scrolls sideways on a phone. happy-dom lays nothing out; the rule it needs is asked here, and
     the width is the Browser pane's question at 375px. */
  it('can break inside a long name, rather than push the popup sideways', () => {
    const rule = css.match(/(?:^|\n)\.paint-gallery-off\s*\{([^}]*)\}/)
    expect(rule, 'no .paint-gallery-off rule in index.css').not.toBeNull()
    expect(rule![1]).toMatch(/overflow-wrap:\s*anywhere/)
  })
})
