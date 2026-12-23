// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { PaintNote, StampDoor } from './PaintNote'
import { madeNote, stampNext, type Note } from './madeNote'
import { gamesEntrance, MINIONS_AT, parkAsked, type GameId } from '../nav/places'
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

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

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

/**
 * The door after the sentence — "Walk them into the park" once a minion is kept cleanly.
 *
 * ⚠️ THE SAME STALE BAR AS THE LINK ABOVE, AND ONE CASE WORSE. Make a second minion and the bar
 * still names the park with the FIRST one (`#games?play=park&walk=Rex`), so the second door is a
 * different hash in the same section — a hashchange App's `active` cannot see — and pressing the
 * same door again is no navigation at all. Heard the way the link is: by the games room's own way
 * in, and by the door App's goTo listens at.
 */
describe('the 🌳 door in the paint note', () => {
  const DOOR = '🌳 Walk them into the park'
  const doorOf = (n: Note) => (n.next && 'to' in n.next ? n.next.to : '')
  const bolt = madeNote({ ...clean, made: 'Bolt' })

  it('opens the park, and asks App to bring Games forward, wherever the address bar stands', async () => {
    for (const from of ['#paint', '#games', MINIONS_AT, doorOf(bolt)]) {
      cleanup()
      window.location.hash = from
      await settle()
      render(<PaintNote note={kept} />)
      const heard = await hear(() => fireEvent.click(screen.getByRole('link', { name: DOOR })))
      expect([from, heard.games, heard.events.length]).toEqual([from, ['park'], 1])
      expect([from, heard.asked]).toEqual([from, [{ to: 'games', bar: doorOf(kept) }]])
      /* what the park's gate is handed: the minion this note is about */
      expect([from, parkAsked(window.location.hash)]).toEqual([from, { walk: 'Rex', map: null }])
    }
  })

  it('is heard again when the address bar already holds it', async () => {
    window.location.hash = '#paint'
    await settle()
    render(<PaintNote note={kept} />)
    const door = screen.getByRole('link', { name: DOOR })
    await hear(() => fireEvent.click(door))
    const again = await hear(() => fireEvent.click(door))
    expect([again.games, again.events.length]).toEqual([['park'], 1])
    expect(again.asked).toEqual([{ to: 'games', bar: doorOf(kept) }])
  })

  it('leaves a ctrl-, cmd-, shift-, alt- or middle-click to the browser', async () => {
    window.location.hash = doorOf(kept)
    await settle()
    render(<PaintNote note={kept} />)
    const door = screen.getByRole('link', { name: DOOR })
    for (const how of [
      { ctrlKey: true },
      { metaKey: true },
      { shiftKey: true },
      { altKey: true },
      { button: 1 },
    ]) {
      let left = false
      const heard = await hear(() => {
        left = fireEvent.click(door, how)
      })
      expect([how, left, heard.asked, heard.events.length]).toEqual([how, true, [], 0])
    }
  })

  it('is not drawn for a note that offers nothing next', () => {
    render(<PaintNote note={full} />)
    expect(screen.queryByRole('link', { name: DOOR })).toBeNull()
    expect(screen.queryByRole('button')).toBeNull()
  })
})

/**
 * "Stamp it on a map", after a picture is kept. The map maker is a state of the paint room, not a
 * place with an address, so this door is a button and the room is what opens it.
 */
describe('the 🗺 door in the paint note', () => {
  const keptPicture: Note = { text: 'Kept “Tree”', next: stampNext({ id: 'pic-7' }, true) }

  it('hands the room the picture to open the map maker with, and goes nowhere itself', async () => {
    window.location.hash = '#paint'
    await settle()
    const onStamp = vi.fn()
    render(<PaintNote note={keptPicture} onStamp={onStamp} />)
    const heard = await hear(() =>
      fireEvent.click(screen.getByRole('button', { name: '🗺 Stamp it on a map' })),
    )
    expect(onStamp.mock.calls).toEqual([['pic-7']])
    expect([heard.events.length, heard.asked, window.location.hash]).toEqual([0, [], '#paint'])
  })

  it('is not drawn where nothing could open the map maker', () => {
    render(<PaintNote note={keptPicture} />)
    expect(screen.queryByRole('button')).toBeNull()
    expect(screen.getByRole('status').textContent).toBe('Kept “Tree”')
  })
})

/**
 * The same door on its own — the paint room draws it at the top of the gallery menu a Keep opens,
 * because that menu hangs over the note (found in review, 23 Dec 2026; see StampDoor). The room
 * hands it whatever note it holds, so what it does with the notes that are NOT a clean Keep's
 * matters as much as the one that is.
 */
describe('the 🗺 door, drawn outside the note', () => {
  const keptPicture: Note = { text: 'Kept “Tree”', next: stampNext({ id: 'pic-7' }, true) }

  it('is the same button, and hands over the same picture', () => {
    const onStamp = vi.fn()
    render(<StampDoor note={keptPicture} onStamp={onStamp} />)
    fireEvent.click(screen.getByRole('button', { name: '🗺 Stamp it on a map' }))
    expect(onStamp.mock.calls).toEqual([['pic-7']])
    /* the door alone: the sentence stays in the note, said once */
    expect(screen.queryByRole('status')).toBeNull()
    expect(document.body.textContent).toBe('🗺 Stamp it on a map')
  })

  it('draws nothing for a note that is not a clean Keep’s, or for no note at all', () => {
    const refused: Note = { text: 'Nothing to keep yet.', next: stampNext(null, true) }
    /* `kept` is Save minion's clean note: it has a door, to the park, and that one is a place */
    for (const note of [null, refused, full, kept]) {
      cleanup()
      render(<StampDoor note={note} onStamp={() => {}} />)
      expect([note?.text ?? null, document.body.textContent]).toEqual([note?.text ?? null, ''])
    }
  })
})

/**
 * ⚠️ A DOOR NOBODY CAN SEE IS NOT ONE PRESS FROM ANYTHING (found in review, 23 Dec 2026). The
 * note is the last line of the tools, which on a phone are under the board, and Save minion is
 * pressed well above it — so the park's door is brought to whoever pressed, as the chat list's
 * refusal line is (see comeIntoView). happy-dom scrolls nothing, so what is asked is what the
 * page was told: WHICH element was asked to come into view, and that it was asked only as much
 * as it takes (`nearest` moves nothing when the door is already on screen).
 */
describe('a door in the paint note, when it is drawn', () => {
  const DOOR = '🌳 Walk them into the park'
  const keptPicture: Note = { text: 'Kept “Tree”', next: stampNext({ id: 'pic-7' }, true) }
  /** every element asked to come into view, and how */
  function watching() {
    const asked: { el: Element; how: unknown }[] = []
    vi.spyOn(Element.prototype, 'scrollIntoView').mockImplementation(function (
      this: Element,
      how?: unknown,
    ) {
      asked.push({ el: this, how })
    })
    return asked
  }

  it('brings the park’s door into view, by no more than it takes', () => {
    const asked = watching()
    render(<PaintNote note={kept} />)
    expect(asked).toEqual([
      { el: screen.getByRole('link', { name: DOOR }), how: { block: 'nearest' } },
    ])
  })

  it('does not bring it anywhere a second time for being drawn again', () => {
    const asked = watching()
    const { rerender } = render(<PaintNote note={kept} />)
    /* the room draws again on every stroke; the door is the same door */
    rerender(<PaintNote note={{ ...kept }} />)
    rerender(<PaintNote note={kept} />)
    expect(asked).toHaveLength(1)
  })

  /* ⚠️ the gallery menu hangs upwards and is up to 62vh tall, so with a long gallery its top —
     where the room draws this door — can be above the screen */
  it('brings the stamp door into view where the room asks for that: in the gallery menu', () => {
    const asked = watching()
    const { rerender } = render(<StampDoor note={keptPicture} onStamp={() => {}} intoView />)
    rerender(<StampDoor note={{ ...keptPicture }} onStamp={() => {}} intoView />)
    expect(asked).toEqual([
      {
        el: screen.getByRole('button', { name: '🗺 Stamp it on a map' }),
        how: { block: 'nearest' },
      },
    ])
  })

  /* ⚠️ a page must not move for a sentence alone: only a door a press has just drawn. And in
     the note the stamp door is the line above the row just pressed — it turns up there when the
     gallery menu is shut, and shutting a menu must not move the page */
  it('moves the page for nothing else: a warning, a link in a sentence, or the stamp door', () => {
    const asked = watching()
    for (const note of [full, madeNote({ ...clean, onDisk: false })]) {
      cleanup()
      render(<PaintNote note={note} />)
    }
    cleanup()
    render(<PaintNote note={keptPicture} onStamp={() => {}} />)
    cleanup()
    render(<StampDoor note={keptPicture} onStamp={() => {}} />)
    expect(asked).toEqual([])
  })
})
