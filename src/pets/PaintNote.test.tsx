// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { PaintNote } from './PaintNote'
import { madeNote, type Note } from './madeNote'
import { gamesEntrance, type GameId } from '../nav/places'
import { askedAgain } from '../nav/followHere'

/**
 * The paint note's 🐾 Minions link, pressed a second time.
 *
 * ⚠️ ON THE CANVAS THE ADDRESS BAR GOES STALE. Paint and Games are windows side by side: the
 * first press sets `#games?play=minions`, and nothing writes it back while somebody goes back to
 * the games menu and into Paint again. A link to the hash a page is already on is no navigation
 * at all — the browser fires no hashchange — so from the second minion on, the door did nothing.
 *
 * ⚠️ ASKED THROUGH happy-dom's OWN NAVIGATION, which keeps that rule the way the spec does —
 * measured before this was written: a click on a link to another hash fires one hashchange, and
 * a click on a link to the current one fires none. And HEARD by the games room's own way in,
 * `gamesEntrance(…).onHash`, rather than by counting events, so "the door works" means a games
 * window would open Minions.
 */

afterEach(cleanup)

const clean = {
  made: 'Rex',
  petTrouble: null,
  pictureKept: true,
  pictureTrouble: null,
  onDisk: true,
} as const
const kept = madeNote(clean)
/* the one failure whose fix is in that room, so it carries the same door */
const full = madeNote({ ...clean, made: null, petTrouble: 'full' })

/** let a navigation's own hashchange pass — happy-dom, like a browser, sends it on a later task */
const settle = () => new Promise((r) => setTimeout(r, 20))

/** what an open games window hears while `act` runs */
async function hear(act: () => void) {
  /* an entrance already spent, so it answers from the hash as it is — a window that is open */
  const room = gamesEntrance('')
  room.opened()
  const games: GameId[] = []
  const events: HashChangeEvent[] = []
  const on = (e: Event) => {
    events.push(e as HashChangeEvent)
    const want = room.onHash(window.location.hash)
    if (want) games.push(want)
  }
  window.addEventListener('hashchange', on)
  act()
  await settle()
  window.removeEventListener('hashchange', on)
  return { games, events }
}

/** stand on Paint, show the note, and press its link twice — the 'make another minion' walk */
async function pressTwice(note: Note) {
  window.location.hash = '#paint'
  await settle()
  render(<PaintNote note={note} />)
  const link = screen.getByRole('link', { name: '🐾 Minions' })
  const first = await hear(() => fireEvent.click(link))
  const second = await hear(() => fireEvent.click(link))
  return { first, second }
}

describe('the 🐾 Minions link in the paint note', () => {
  it('opens Minions from a page somewhere else, once', async () => {
    const { first } = await pressTwice(kept)
    expect(first.games).toEqual(['minions'])
    expect(first.events).toHaveLength(1)
  })

  it('opens Minions again when the address bar already says so', async () => {
    const { second } = await pressTwice(kept)
    expect(window.location.hash).toBe(kept.link!.to)
    expect(second.games).toEqual(['minions'])
    expect(second.events).toHaveLength(1)
  })

  it('does the same from "no room for another minion", whose fix is in that room', async () => {
    const { first, second } = await pressTwice(full)
    expect([first.games, second.games]).toEqual([['minions'], ['minions']])
  })

  /* ⚠️ App cannot tell from `active`, which is already `games` — this is how it knows to pan the
     canvas to the window. The first event is the browser's own, so it is the control. */
  it('tells App the second press was asked for, and the first was a move', async () => {
    const { first, second } = await pressTwice(kept)
    expect(first.events.map(askedAgain)).toEqual([false])
    expect(second.events.map(askedAgain)).toEqual([true])
  })
})
