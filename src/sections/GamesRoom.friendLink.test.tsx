// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Drawing } from '../draw/strokes'
import { minionErrand } from '../nav/places'

/**
 * A friend's link, opened with no minion, and followed once there is one — with the real ring and
 * the real park (OPEN-DECISIONS §91). GamesRoom.needsMinion.test.tsx has the message itself.
 *
 * ⚠️ THE MINION IS MADE SOMEWHERE ELSE, AND THE BAR HAS MOVED ON BY THEN. On the canvas the Games
 * window stays up beside Paint, so the ring and the park are first mounted with the address bar
 * saying `#paint`. Both read their friend out of the bar, and opened as a scrap against the machine
 * and as the shared park: the link the message had been holding was given to nobody.
 *
 * ⚠️ ASKED OF WHAT GOES OUT, the bout joined and the host looked up, because that is what a friend
 * at the other end would notice. The two ways out are the only things stood in for.
 */
const out = vi.hoisted(() => ({ bouts: [] as string[], hosts: [] as string[] }))
vi.mock('../finance/client', () => ({
  getSupabaseClient: () => ({
    rpc: async (fn: string, args?: { p_username?: string }) => {
      if (fn === 'get_park_room') out.hosts.push(args?.p_username ?? '')
      return { data: [], error: null, status: 200 }
    },
    auth: { getSession: async () => ({ data: { session: null }, error: null }) },
  }),
  getSupabaseClientOrNull: () => null,
}))
vi.mock('../pets/boutRoom', async (real) => ({
  ...(await real<typeof import('../pets/boutRoom')>()),
  joinBout: (code: string) => {
    out.bouts.push(code)
    return { step: () => {}, leave: () => {} }
  },
}))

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
const makeOne = async (name: string) => {
  const { savePet } = await import('../pets/pets')
  act(() => {
    savePet(name, art)
  })
  await settle()
}
/** a member with no minion, at a link; the message is up when this returns */
async function memberAt(hash: string) {
  const { noteLibraryArrival } = await import('../library/arrival')
  noteLibraryArrival('here')
  await goTo(hash)
  const { GamesRoom } = await import('./GamesRoom')
  render(<GamesRoom authed />)
  await settle()
  expect(screen.getByRole('heading').textContent).toBe('Make a minion first')
}
const inRing = () => screen.findByText(/six moves in all/, {}, { timeout: 5000 })
const inPark = () => screen.findByRole('button', { name: /Walk into the park/ }, { timeout: 5000 })

beforeEach(() => {
  vi.resetModules()
  localStorage.clear()
  out.bouts = []
  out.hosts = []
  /* neither room's frame loop is under test */
  vi.stubGlobal('requestAnimationFrame', () => 0)
  vi.stubGlobal('cancelAnimationFrame', () => {})
})
afterEach(async () => {
  cleanup()
  vi.unstubAllGlobals()
  await goTo('')
})

/** where the bar can be by then: Paint from the nav, Paint by the message's own button — which with
    Paint already open only brings it to the front — and another window altogether */
const BARS: [string, (link: string) => string][] = [
  ['Paint', () => '#paint'],
  ['Paint, by the button', minionErrand],
  ['Chat', () => '#chat'],
]

describe('a friend’s link, once there is a minion to follow it with', () => {
  it.each(BARS)('opens their scrap, with the bar at %s', async (_at, bar) => {
    const link = '#games?play=fight&bout=bcdfgh'
    await memberAt(link)
    await goTo(bar(link))
    await makeOne('Rex')
    await inRing()
    expect(out.bouts).toEqual(['bcdfgh'])
    expect(screen.getByText('bcdfgh')).toBeTruthy()
  })

  it.each(BARS)('opens their park, with the bar at %s', async (_at, bar) => {
    const link = '#games?play=park&park=Salt%20%26%20Pepper'
    await memberAt(link)
    await goTo(bar(link))
    await makeOne('Rex')
    await inPark()
    await settle()
    expect(out.hosts).toEqual(['Salt & Pepper'])
  })

  /* the last one pressed, which is what the message was then about */
  it('is the newest link, when another was followed while the message was up', async () => {
    await memberAt('#games?play=fight&bout=bcdfgh')
    await goTo('#games?play=fight&bout=wxyz')
    await goTo('#paint')
    await makeOne('Rex')
    await inRing()
    expect(out.bouts).toEqual(['wxyz'])
  })

  /* the control: a link that names no friend opens the ring and the park as they always were */
  it('is nobody’s scrap or park when the link named nobody', async () => {
    await memberAt('#games?play=fight')
    await goTo('#paint')
    await makeOne('Rex')
    await inRing()
    cleanup()
    vi.resetModules()
    localStorage.clear()
    await memberAt('#games?play=park')
    await goTo('#paint')
    await makeOne('Rex')
    await inPark()
    await settle()
    expect(out).toEqual({ bouts: [], hosts: [] })
  })

  /* ⚠️ "← Minions" is leaving it, so with the bar moved on a ring opened from there is their own */
  it('is let go of by the way back to Minions', async () => {
    await memberAt('#games?play=fight&bout=bcdfgh')
    await goTo('#paint')
    fireEvent.click(screen.getByRole('button', { name: '← Minions' }))
    await makeOne('Rex')
    fireEvent.click(await screen.findByRole('button', { name: '⚔ Scrap' }))
    await inRing()
    expect(out.bouts).toEqual([])
  })
})
