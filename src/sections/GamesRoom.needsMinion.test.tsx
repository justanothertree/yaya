// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Drawing } from '../draw/strokes'
import css from '../index.css?raw'

/**
 * The games room, opened by a link at a game for somebody with no minion to play it as.
 *
 * ⚠️ THE LINKS ARE THE ONES MEMBERS SEND THEIR FRIENDS — a park invite, a scrap's code — and they
 * landed on a "← Minions" button over an empty card, or on a playground with nobody in it
 * (OPEN-DECISIONS §91). What is asked is what that friend sees, what the button does with the link
 * they came by, and that the real room is there the moment there is somebody to play it as.
 *
 * ⚠️ THE GAMES ARE STOOD IN FOR, each by a name and a mount counted, because the claim is that none
 * of them is mounted at all: two of the three drew nothing, so an empty screen proves nothing.
 */
const mounted = vi.hoisted(() => ({ list: [] as string[] }))
const standIn = (name: string) => {
  const Stand = () => {
    mounted.list.push(name)
    return <p>{name}</p>
  }
  return Stand
}
vi.mock('../park/ParkRoom', () => ({ ParkRoom: standIn('the park') }))
vi.mock('../pets/PetFight', () => ({ PetFight: standIn('the ring') }))
vi.mock('../pets/PetPlay', () => ({ PetPlay: standIn('the playground') }))
vi.mock('../pets/PetsRoom', () => ({ PetsRoom: standIn('the roster') }))
vi.mock('./SnakeGame', () => ({ SnakeGame: standIn('snake') }))

const art: Drawing = {
  v: 1,
  name: 'rock',
  ratio: 1,
  bg: null,
  strokes: [{ t: 'brush', c: '#4a7c3f', a: 1, w: 0.02, p: [0.1, 0.1, 0.9, 0.9] }],
}

/** a real task, so a hashchange — which happy-dom, like a browser, sends on a later one — lands */
const settle = () => act(() => new Promise<void>((r) => setTimeout(r, 30)))

async function goTo(hash: string) {
  window.location.hash = hash
  await settle()
}

/** the room, for a tab whose address bar says `hash`; `keys` is App's half of the keyboard, and
    `again` is App drawing the room again where it stands, as every walk to another page does */
async function at(hash: string, authed = false) {
  await goTo(hash)
  const { GamesRoom } = await import('./GamesRoom')
  const keys = vi.fn()
  /* in the card App puts it in, which is what the stylesheet's rules are written about */
  const room = () => (
    <main>
      <section className="card">
        <GamesRoom authed={authed} onControlChange={keys} />
      </section>
    </main>
  )
  const { rerender } = render(room())
  await settle()
  return { keys, again: () => rerender(room()) }
}
const makeOne = async () => {
  const { savePet } = await import('../pets/pets')
  act(() => {
    savePet('Rex', art)
  })
  await settle()
}
const arrived = async (how: 'here' | 'failed') => {
  const { noteLibraryArrival } = await import('../library/arrival')
  act(() => noteLibraryArrival(how))
}
const heading = () => screen.queryByRole('heading', { level: 2 })?.textContent ?? null
const make = () => screen.getByRole('link', { name: '🐾 Make a minion' })

/** each link, and the room it is for */
const LINKS = [
  ['#games?play=park', 'the park'],
  ['#games?play=park&park=somebody', 'the park'],
  ['#games?play=fight', 'the ring'],
  ['#games?play=fight&bout=bcdfgh', 'the ring'],
  ['#games?play=playground', 'the playground'],
] as const

beforeEach(() => {
  /* fresh stores each time: which minions there are, and whether the account's have come, are both
     facts about a visit */
  vi.resetModules()
  localStorage.clear()
  mounted.list = []
})
afterEach(cleanup)

describe('a link to a game, with no minion', () => {
  it.each(LINKS)('says to make one first, and opens no game: %s', async (hash) => {
    await at(hash)
    expect(heading()).toBe('Make a minion first')
    expect(make().getAttribute('href')).toMatch(/^#paint\?make=minion/)
    expect(mounted.list).toEqual([])
  })

  it.each(LINKS)('opens the room itself the moment there is one: %s', async (hash, room) => {
    await at(hash)
    await makeOne()
    expect(screen.getByText(room)).toBeTruthy()
    expect(heading()).toBeNull()
  })

  it('leaves Snake, Minions and the menu as they were', async () => {
    for (const [hash, there] of [
      ['#games?play=snake', 'snake'],
      ['#snake?room=abc', 'snake'],
      ['#games?play=minions', 'the roster'],
    ]) {
      await at(hash)
      expect([hash, !!screen.queryByText(there), heading()]).toEqual([hash, true, null])
      cleanup()
    }
    await at('#games')
    expect(heading()).toBe('🎮 Games')
  })

  it('still has the way to Minions above it', async () => {
    await at('#games?play=fight')
    fireEvent.click(screen.getByRole('button', { name: '← Minions' }))
    await settle()
    expect(screen.getByText('the roster')).toBeTruthy()
  })

  /* ⚠️ onControlChange(true) is the room asking App to stop the arrows walking between pages. A
     message has no use for them, and a page that will not turn for no reason is one more fault */
  it('leaves the arrow keys to the page until there is a game to play with them', async () => {
    for (const hash of ['#games?play=fight', '#games?play=playground']) {
      const { pets, removePet } = await import('../pets/pets')
      act(() => pets().forEach((p) => removePet(p.id)))
      const { keys } = await at(hash)
      expect([hash, keys.mock.calls]).toEqual([hash, []])
      await makeOne()
      expect([hash, keys.mock.calls]).toEqual([hash, [[true]]])
      cleanup()
    }
  })
})

/**
 * ⚠️ WHAT THE BUTTON CARRIES IS THE LINK, and where that ends is asked of the two functions Paint
 * asks (nav/places.ts), so this fails if either half of the round trip is changed alone.
 */
describe('the link somebody came by', () => {
  it.each(LINKS)('is where making a minion ends: %s', async (hash) => {
    await at(hash)
    const { errandEnds } = await import('../nav/places')
    expect(errandEnds(make().getAttribute('href')!)).toBe(hash)
  })

  /* ⚠️ on the canvas the bar names whichever window was pressed last, and this one stays open and is
     drawn again under it — so what it draws may not be read out of the bar */
  it('is kept when the address bar moves on, and replaced when another game is asked for', async () => {
    const { again } = await at('#games?play=fight&bout=bcdfgh')
    const { errandEnds } = await import('../nav/places')
    await goTo('#chat')
    again()
    expect(heading()).toBe('Make a minion first')
    expect(errandEnds(make().getAttribute('href')!)).toBe('#games?play=fight&bout=bcdfgh')
    await goTo('#games?play=park&park=somebody')
    expect(errandEnds(make().getAttribute('href')!)).toBe('#games?play=park&park=somebody')
  })
})

describe('signing in, from there', () => {
  const signIn = () => screen.getByRole('link', { name: 'Sign in' })

  it('is offered to a visitor and not to a member', async () => {
    await at('#games?play=park')
    expect(signIn()).toBeTruthy()
    cleanup()
    await arrived('here')
    await at('#games?play=park', true)
    expect(heading()).toBe('Make a minion first')
    expect(screen.queryByRole('link', { name: 'Sign in' })).toBeNull()
    expect(document.body.textContent).not.toMatch(/account|sign in/i)
  })

  /* the park and a scrap are gone back to, and the playground is not (OPEN-DECISIONS §98) */
  it('carries the link, for the two games it goes back to', async () => {
    const { signInEnds } = await import('../nav/places')
    const back: Record<string, string | null> = {}
    for (const [hash] of LINKS) {
      await at(hash)
      back[hash] = signInEnds(signIn().getAttribute('href')!)
      cleanup()
    }
    expect(back).toEqual({
      '#games?play=park': '#games?play=park',
      '#games?play=park&park=somebody': '#games?play=park&park=somebody',
      '#games?play=fight': '#games?play=fight',
      '#games?play=fight&bout=bcdfgh': '#games?play=fight&bout=bcdfgh',
      '#games?play=playground': null,
    })
  })

  /* ⚠️ on the canvas the bar names whichever window was pressed last, and not the one being read */
  it('carries it still when the address bar has moved on', async () => {
    const { signInEnds } = await import('../nav/places')
    const { again } = await at('#games?play=fight&bout=bcdfgh')
    await goTo('#chat')
    again()
    expect(signInEnds(signIn().getAttribute('href')!)).toBe('#games?play=fight&bout=bcdfgh')
  })

  /* ⚠️ on the canvas the sign-in window can be behind this one with the bar still saying #signin,
     and a link to where the bar already is does nothing: App hears a followed one every time */
  it('is a press App hears, wherever the bar already is', async () => {
    await at('#games?play=park')
    const { whenFollowed } = await import('../nav/followHere')
    const went: string[] = []
    const stop = whenFollowed((s) => went.push(s))
    const press = () => fireEvent.click(signIn())
    press()
    await settle()
    press()
    await settle()
    stop()
    expect([window.location.hash, went]).toEqual([
      '#signin?then=games%3Fplay%3Dpark',
      ['signin', 'signin'],
    ])
  })

  /* ⚠️ before anything is drawn: the park and a friend's scrap are members only, and hearing that
     after making a creature for one of them is hearing it too late */
  it('says an account is needed where one is, and not where it is not', async () => {
    const said: Record<string, boolean> = {}
    for (const [hash] of LINKS) {
      await at(hash)
      said[hash] = /needs an account too/.test(document.body.textContent ?? '')
      cleanup()
    }
    expect(said).toEqual({
      '#games?play=park': true,
      '#games?play=park&park=somebody': true,
      '#games?play=fight': false,
      '#games?play=fight&bout=bcdfgh': true,
      '#games?play=playground': false,
    })
  })

  /* signing in goes back to the link (OPEN-DECISIONS §98), so nobody is told to open it again */
  it('says a friend’s link is come back to, and only a friend’s', async () => {
    const said: string[] = []
    for (const [hash] of LINKS) {
      await at(hash)
      expect(document.body.textContent).not.toMatch(/open the link again/)
      if (/you’ll come back here/.test(document.body.textContent ?? '')) said.push(hash)
      cleanup()
    }
    expect(said).toEqual(['#games?play=park&park=somebody', '#games?play=fight&bout=bcdfgh'])
  })
})

/* ⚠️ on the canvas Paint can be open beside this with the bar still naming the last errand, and a link to
   where the bar already is does nothing. Paint starts an errand from a press it is told of, and from
   nothing else (OPEN-DECISIONS §103) */
describe('the two ways into Paint on the Minions page', () => {
  it.each([
    ['🐾 Make a minion', '#paint?make=minion'],
    ['🗺 Make a map', '#paint?make=map'],
  ])('%s is a press the site hears, every time', async (name, to) => {
    await at('#games?play=minions')
    const { whenFollowed } = await import('../nav/followHere')
    const went: string[] = []
    const stop = whenFollowed((s) => went.push(s + ' at ' + window.location.hash))
    const link = screen.getByRole('link', { name })
    for (let i = 0; i < 2; i++) {
      fireEvent.click(link)
      await settle()
    }
    stop()
    expect([link.getAttribute('href'), went]).toEqual([to, ['paint at ' + to, 'paint at ' + to]])
  })
})

/**
 * ⚠️ A NEW DEVICE HAS NO MINIONS FOR A MOMENT, and the account may hold twelve. Telling that member
 * to make one first is telling them their minions are gone.
 */
describe('a member whose minions are on their way', () => {
  it('is told they are being looked for, and gets the room when they come', async () => {
    await at('#games?play=park', true)
    expect(heading()).toBe('Looking for your minions…')
    expect(document.body.textContent).not.toContain('Make a minion first')
    /* ⚠️ never a dead end: with no network the sync may never start, so nothing ends the wait */
    expect(make()).toBeTruthy()
    await makeOne()
    expect(screen.getByText('the park')).toBeTruthy()
  })

  it('is told to make one only once the account is known to hold none', async () => {
    await at('#games?play=park', true)
    await arrived('here')
    expect(heading()).toBe('Make a minion first')
  })

  it('is told the account could not be read, rather than that it is empty', async () => {
    await at('#games?play=park', true)
    await arrived('failed')
    expect(heading()).toBe('Couldn’t load your minions')
    expect(document.body.textContent).toContain('Reload the page to try again')
    expect(document.body.textContent).not.toContain('Make a minion first')
  })

  /* ⚠️ the account keeps one minion of each name and the newest sent wins, so a new Rex made here
     replaces the Rex this page could not see */
  it('is not asked to make another while nobody can say which names are taken', async () => {
    await at('#games?play=park', true)
    await arrived('failed')
    expect(document.body.textContent).not.toMatch(/make/i)
    expect(screen.queryAllByRole('link')).toEqual([])
    expect(screen.getByRole('button', { name: '← Minions' })).toBeTruthy()
  })

  /* the second member to sign in on one tab: the sync was the first one's (library/arrival.ts) */
  it('is not told they have none by the member who was signed in before them', async () => {
    const { noteLibraryAccount } = await import('../library/arrival')
    noteLibraryAccount('ann')
    await arrived('here')
    await at('#games?play=park', true)
    expect(heading()).toBe('Make a minion first')
    act(() => noteLibraryAccount('bob'))
    expect(heading()).toBe('Couldn’t load your minions')
    expect(document.body.textContent).toContain('Reload the page to try again')
  })

  it('is not somebody signed out, who has nothing on the way', async () => {
    await at('#games?play=park')
    expect(heading()).toBe('Make a minion first')
  })
})

/**
 * ⚠️ A SHORT SCREEN HIDES A CARD'S HEADING, on the reasoning that it only repeats the tab — and
 * these are the message. Seen in a browser at 320×568, where the page went from "← Minions" straight
 * to "A minion is a creature you draw", and every measurement of it was clean.
 */
describe('on a short screen', () => {
  /** the selectors that take something off the page at 760px and under, as the stylesheet has them */
  const hides = () => {
    const from = css.indexOf('@media (max-height: 760px) {')
    const block = css.slice(from, css.indexOf('\n}', from)).replace(/\/\*[\s\S]*?\*\//g, '')
    return [...block.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
      .filter((r) => /clip:|display:\s*none|visibility:\s*hidden/.test(r[2]))
      .map((r) => r[1].trim())
  }

  it('the heading is still there to be read, in every one of its three wordings', async () => {
    const drawn = () => {
      const h = screen.getByRole('heading', { level: 2 })
      return [h.textContent, hides().some((sel) => h.matches(sel))]
    }
    await at('#games?play=park')
    expect(drawn()).toEqual(['Make a minion first', false])
    cleanup()
    await at('#games?play=park', true)
    expect(drawn()).toEqual(['Looking for your minions…', false])
    await arrived('failed')
    expect(drawn()).toEqual(['Couldn’t load your minions', false])
    cleanup()
    /* the control: the games menu's heading IS the tab's name, and goes */
    await at('#games')
    expect(drawn()).toEqual(['🎮 Games', true])
  })
})
