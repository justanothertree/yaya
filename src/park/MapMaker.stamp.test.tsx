// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Drawing } from '../draw/strokes'
import type { MapDoc } from './mapDoc'

/**
 * The picture the map maker opens holding — Paint's "Stamp it on a map", the door a clean Keep
 * offers (live playtest, build 177d306, 22 Dec 2026).
 *
 * ⚠️ "THE NEWEST" IS USUALLY THE ONE JUST KEPT, WHICH IS WHY THIS IS A TEST. The palette is the
 * gallery, newest first, and a maker handed nothing holds the first — so a door that only opened
 * the maker would have looked right every time it was tried, and chosen the wrong picture the day
 * another window kept one in between. The picture is named by its id; every case below has a
 * newer picture than the one that is handed over.
 */

/* signed out: the maker asks on mount whether anybody is, and none of this is about the account */
vi.mock('../finance/client', () => ({
  getSupabaseClient: () => ({
    rpc: async () => ({ data: [], error: null, status: 200 }),
    auth: { getSession: async () => ({ data: { session: null }, error: null }) },
  }),
}))

/** the draft store, in memory: what a reload finds — as MapMaker.account.test.tsx keeps it */
const draftRows = new Map<string, unknown>()
vi.mock('../drafts/device', async () => {
  const { makeDrafts, memoryBackend } = await import('../drafts/drafts')
  return { drafts: makeDrafts(memoryBackend(draftRows), () => 'u1') }
})

const drawn = (name: string, c: string): Drawing => ({
  v: 1,
  name,
  ratio: 1,
  bg: null,
  strokes: [{ t: 'brush', c, a: 1, w: 0.02, p: [0.1, 0.1, 0.9, 0.9] }],
})
const unkeptMap: MapDoc = {
  v: 1,
  name: 'Garden',
  palette: [drawn('rock', '#777')],
  pieces: [{ art: 0, at: { x: 0.5, y: 0.5 }, wide: 0.1, kind: 'flat', top: 0 }],
  ground: null,
  spawn: null,
  block: null,
  doors: [],
}

const settle = () =>
  act(async () => {
    for (let i = 0; i < 20; i++) await Promise.resolve()
  })

/** three kept pictures, oldest first — so Tree is neither the newest nor the first in the palette */
async function kept() {
  const { saveArt, gallery } = await import('../draw/gallery')
  const at = vi.spyOn(Date, 'now')
  const ids: Record<string, string> = {}
  for (const [i, [name, c]] of [
    ['Rock', '#777'],
    ['Tree', '#273'],
    ['Pond', '#28c'],
  ].entries()) {
    at.mockReturnValue(1_800_000_000_000 + i * 1000)
    ids[name] = saveArt(drawn(name, c))!.id
  }
  at.mockRestore()
  expect(gallery().map((a) => a.name)).toEqual(['Pond', 'Tree', 'Rock'])
  return ids
}

async function open(stamp?: string | null) {
  const { MapMaker } = await import('./MapMaker')
  render(<MapMaker stamp={stamp} />)
  await settle()
}

/** the picture the palette shows pressed, by the name a person would hover to read */
const holding = () =>
  [...document.querySelectorAll('.map-stamp[aria-pressed="true"]')].map((b) =>
    b.getAttribute('title'),
  )

beforeEach(() => {
  vi.resetModules()
  localStorage.clear()
  draftRows.clear()
})
afterEach(() => cleanup())

describe('the map maker, opened to stamp a picture', () => {
  it('opens holding the picture it was handed, though a newer one has been kept since', async () => {
    const ids = await kept()
    await open(ids.Tree)
    expect(holding()).toEqual(['Tree'])
    /* and ready to stamp it: the palette is the stamping tool's, and it is on the page */
    expect(screen.getByRole('group', { name: 'What to stamp' })).toBeTruthy()
  })

  it('opens holding the newest when handed nothing, or a picture that is no longer kept', async () => {
    /* the control: what the door changes is one opening, not what the maker does by default */
    const ids = await kept()
    for (const stamp of [undefined, null, `${ids.Tree}-deleted`]) {
      await open(stamp)
      expect([stamp, holding()]).toEqual([stamp, ['Pond']])
      cleanup()
    }
  })

  it('still holds it once the question about an unkept map is answered, either way', async () => {
    const { draftKey } = await import('../drafts/drafts')
    for (const answer of ['Bring it back', 'Start fresh']) {
      const ids = await kept()
      draftRows.set(draftKey('map', 'u1'), { v: 1, at: Date.now(), body: unkeptMap })
      await open(ids.Tree)
      /* only the question until it is answered: no palette to hold anything in yet */
      expect([answer, holding()]).toEqual([answer, []])
      fireEvent.click(screen.getByRole('button', { name: answer }))
      if (answer === 'Start fresh')
        fireEvent.click(screen.getByRole('button', { name: 'Throw it away' }))
      await settle()
      expect([answer, holding()]).toEqual([answer, ['Tree']])
      cleanup()
      draftRows.clear()
    }
  })
})
