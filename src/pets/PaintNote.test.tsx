// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { PaintNote } from './PaintNote'
import { madeNote, type Note } from './madeNote'
import { gamesEntrance, MINIONS_AT, type GameId } from '../nav/places'
import { whenFollowed } from '../nav/followHere'
import { backIfSent, type Errand } from './errand'

/**
 * The paint note's 🐾 Minions link, from wherever the address bar stands — and the errand's
 * return, which is the same walk to the same room without the press.
 *
 * ⚠️ ON THE CANVAS THE ADDRESS BAR GOES STALE. Paint and Games are windows side by side, and
 * nothing writes the hash back as somebody moves between them — so the bar very often names
 * Games already: `#games` from the nav, `#games?room=…` from a Snake challenge, and
 * `#games?play=minions` from this same link the minion before. A link to the hash a page is
 * already on is no navigation at all, and a link to another hash in the same section changes
 * nothing App's `active` can see — so either way the Games window was never brought forward.
 *
 * ⚠️ ASKED THROUGH happy-dom's OWN NAVIGATION, which keeps that rule the way the spec does —
 * measured before this was written: a click on a link to another hash fires one hashchange, and
 * a click on a link to the current one fires none. HEARD by the games room's own way in,
 * `gamesEntrance(…).onHash`, so "the door works" means a games window would open Minions — and
 * by `whenFollowed`, the door App's goTo listens at, so "App was asked" means the canvas pans.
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

/** what an open games window, and App, hear while `act` runs */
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
  /* ⚠️ with what the bar said at the moment App was asked: App rewrites a bar that names another
     section than the one it was sent to, so this has to be the link's hash already */
  const asked: { to: string; bar: string }[] = []
  const off = whenFollowed((to) => asked.push({ to, bar: window.location.hash }))
  window.addEventListener('hashchange', on)
  act()
  await settle()
  window.removeEventListener('hashchange', on)
  off()
  return { games, events, asked }
}

/** stand somewhere, show the note, and press its link twice — the 'make another minion' walk */
async function pressTwice(note: Note, from = '#paint') {
  window.location.hash = from
  await settle()
  render(<PaintNote note={note} />)
  const link = screen.getByRole('link', { name: '🐾 Minions' })
  const first = await hear(() => fireEvent.click(link))
  const second = await hear(() => fireEvent.click(link))
  return { first, second }
}

const games = { to: 'games', bar: MINIONS_AT }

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

  /* ⚠️ App cannot tell from `active` in any but the first of these — on the canvas it is already
     `games` — so being asked is the only way the canvas pans to the window or reopens it */
  it('asks App to bring Games forward on every press, wherever the address bar stands', async () => {
    for (const from of ['#paint', '#games', '#games?room=abc']) {
      cleanup()
      const { first, second } = await pressTwice(kept, from)
      expect([from, first.games, second.games]).toEqual([from, ['minions'], ['minions']])
      expect([from, first.asked, second.asked]).toEqual([from, [games], [games]])
    }
  })

  it('leaves a ctrl-, cmd-, shift-, alt- or middle-click to the browser', async () => {
    render(<PaintNote note={kept} />)
    const link = screen.getByRole('link', { name: '🐾 Minions' })
    for (const from of [MINIONS_AT, '#games'])
      for (const how of [
        { ctrlKey: true },
        { metaKey: true },
        { shiftKey: true },
        { altKey: true },
        { button: 1 },
      ]) {
        window.location.hash = from
        await settle()
        let left = false
        const heard = await hear(() => {
          left = fireEvent.click(link, how)
        })
        expect([from, how, left, heard.asked]).toEqual([from, how, true, []])
        /* happy-dom has no other tab, so from elsewhere it follows the press in this one — only
           a bar that already names the place shows that nothing of ours was sent */
        if (from === MINIONS_AT) expect([how, heard.events.length]).toEqual([how, 0])
      }
  })
})

/**
 * ⚠️ THE ERRAND'S RETURN STANDS ON THE SAME STALE BAR, and the link above is one of the ways the
 * bar gets there: press "delete one in 🐾 Minions" from a full store, make room, click back into
 * the Paint window and finish the minion — the bar still says `#games?play=minions`. Writing the
 * hash to itself is no navigation, so a return that only wrote it brought nothing forward and
 * opened nothing, and from `#games` it opened Minions in a window the canvas never panned to.
 */
describe('the way back from an errand', () => {
  it('opens Minions and asks App to bring Games forward, wherever the address bar stands', async () => {
    for (const sent of ['minion', 'map'] as const)
      for (const from of [`#paint?make=${sent}`, '#games', '#games?room=abc', MINIONS_AT]) {
        window.location.hash = from
        await settle()
        const errand: { current: Errand | null } = { current: sent }
        let went = false
        const heard = await hear(() => {
          went = backIfSent(errand, sent)
        })
        expect([sent, from, went, errand.current, window.location.hash]).toEqual([
          sent,
          from,
          true,
          null,
          MINIONS_AT,
        ])
        expect([sent, from, heard.games, heard.events.length, heard.asked]).toEqual([
          sent,
          from,
          ['minions'],
          1,
          [games],
        ])
      }
  })

  it('goes back once, and never for an errand nobody was sent on', async () => {
    window.location.hash = '#paint'
    await settle()
    const walked: { current: Errand | null } = { current: null }
    const other: { current: Errand | null } = { current: 'map' }
    const sent: { current: Errand | null } = { current: 'minion' }
    const went: boolean[] = []
    const heard = await hear(() => {
      went.push(backIfSent(walked, 'minion'), backIfSent(other, 'minion'))
      went.push(backIfSent(sent, 'minion'), backIfSent(sent, 'minion'))
    })
    expect(went).toEqual([false, false, true, false])
    expect([walked.current, other.current, sent.current]).toEqual([null, 'map', null])
    expect([heard.games, heard.asked]).toEqual([['minions'], [games]])
  })
})
