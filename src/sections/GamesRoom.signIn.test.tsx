// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Drawing } from '../draw/strokes'
import { whenFollowed } from '../nav/followHere'
import { signInEnds } from '../nav/places'

/**
 * A friend's park or scrap, opened signed out by somebody who has a minion: the park's gate and the
 * ring's own "Members only" line, each with its Sign in (OPEN-DECISIONS §98). Somebody with no
 * minion sees NeedsMinion instead, which GamesRoom.needsMinion.test.tsx asks.
 *
 * ⚠️ THE REAL PARK AND THE REAL RING, through the games room, because what the link has to carry is
 * the address the ROOM was opened by. On the canvas the bar says whichever window was pressed last,
 * so a link built from the bar, or left plain, forgets whose park it was.
 */
vi.mock('../finance/client', () => ({
  getSupabaseClient: () => ({
    rpc: async () => ({ data: [], error: null, status: 200 }),
    auth: { getSession: async () => ({ data: { session: null }, error: null }) },
  }),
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

beforeEach(async () => {
  localStorage.clear()
  /* neither the ring's loop nor the park's is what is under test */
  vi.stubGlobal('requestAnimationFrame', () => 0)
  vi.stubGlobal('cancelAnimationFrame', () => {})
  const { savePet } = await import('../pets/pets')
  savePet('Rex', art)
})
afterEach(async () => {
  cleanup()
  vi.unstubAllGlobals()
  await goTo('')
})

describe('“Members only”, at a friend’s link', () => {
  it.each(['#games?play=park&park=somebody', '#games?play=fight&bout=bcdfgh'])(
    'signs in and comes back to it, wherever the bar has gone since: %s',
    async (link) => {
      await goTo(link)
      const { GamesRoom } = await import('./GamesRoom')
      const { rerender } = render(<GamesRoom authed={false} />)
      const signIn = await screen.findByRole('link', { name: 'Sign in' }, { timeout: 15000 })
      expect(document.body.textContent).toContain('Members only')
      expect(signInEnds(signIn.getAttribute('href')!)).toBe(link)

      await goTo('#paint')
      rerender(<GamesRoom authed={false} />)
      expect(signInEnds(signIn.getAttribute('href')!)).toBe(link)

      /* ⚠️ twice, because on the canvas the second press is at an address the bar already holds,
         which a plain link takes for no press at all */
      const went: string[] = []
      const stop = whenFollowed((s) => went.push(s))
      fireEvent.click(signIn)
      await settle()
      fireEvent.click(signIn)
      await settle()
      stop()
      expect(went).toEqual(['signin', 'signin'])
      expect(signInEnds(window.location.hash)).toBe(link)
    },
    20000,
  )
})
