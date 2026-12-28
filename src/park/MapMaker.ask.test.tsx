// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Drawing } from '../draw/strokes'
import type { MapDoc } from './mapDoc'

/**
 * The map maker's questions, now that they are the site's own: opening a kept map over one that has
 * not been kept, and throwing an unsaved one away.
 *
 * ⚠️ THE ANSWER COMES LATER THAN THE PRESS. The browser's question was answered inside the click, so
 * the lines after it could not run early; these are after a wait, and the one thing that must not
 * happen is the board being replaced before anybody has said yes.
 */

const account = { name: 'Harbour', id: 'm1', bytes: 4096, updated_at: '2026-12-01T09:00:00Z' }
vi.mock('../finance/client', () => ({
  getSupabaseClient: () => ({
    rpc: async (fn: string) => ({
      data: fn === 'park_map_mine' ? [account] : fn === 'park_map_get' ? doc('Harbour') : null,
      error: null,
      status: 200,
    }),
    auth: {
      getSession: async () => ({ data: { session: { user: { id: 'u1' } } }, error: null }),
    },
  }),
}))

/** the draft store, in memory: what a reload finds */
const draftRows = new Map<string, unknown>()
vi.mock('../drafts/device', async () => {
  const { makeDrafts, memoryBackend } = await import('../drafts/drafts')
  return { drafts: makeDrafts(memoryBackend(draftRows), () => 'u1') }
})

const rock: Drawing = {
  v: 1,
  name: 'rock',
  ratio: 1,
  bg: null,
  strokes: [{ t: 'brush', c: '#4a7c3f', a: 1, w: 0.02, p: [0.1, 0.1, 0.9, 0.9] }],
}
const doc = (name: string): MapDoc => ({
  v: 1,
  name,
  palette: [rock],
  pieces: [{ art: 0, at: { x: 0.4, y: 0.6 }, wide: 0.2, kind: 'flat', top: 0 }],
  ground: null,
  spawn: null,
  block: null,
  doors: [],
})

const settle = () =>
  act(async () => {
    for (let i = 0; i < 20; i++) await Promise.resolve()
  })
const press = async (el: HTMLElement) => {
  el.focus()
  fireEvent.click(el)
  await settle()
}
const button = (name: string | RegExp) => screen.getByRole('button', { name })
const box = () => screen.queryByRole('alertdialog')
const answer = (words: string) => press(within(box()!).getByRole('button', { name: words }))
const board = () => screen.getByLabelText<HTMLInputElement>('What to call it').value

async function open(kept: string[]) {
  const { saveMap } = await import('./maps')
  for (const n of kept) saveMap(doc(n))
  const { MapMaker } = await import('./MapMaker')
  render(<MapMaker />)
  await settle()
}

beforeEach(() => {
  vi.resetModules()
  localStorage.clear()
  draftRows.clear()
})
afterEach(() => cleanup())

describe('opening a kept map', () => {
  it('asks nothing when there is nothing to lose', async () => {
    await open(['Garden', 'Pond'])
    await press(button(/🗺 Garden/))
    expect(box()).toBeNull()
    expect(board()).toBe('Garden')
    /* a kept map is not unsaved until it is changed */
    await press(button(/🗺 Pond/))
    expect(box()).toBeNull()
    expect(board()).toBe('Pond')
  })

  it('asks over one that has not been kept, and replaces it only on a yes', async () => {
    await open(['Garden', 'Pond'])
    await press(button(/🗺 Garden/))
    fireEvent.change(screen.getByLabelText('What to call it'), { target: { value: 'My garden' } })
    await settle()
    await press(button(/🗺 Pond/))
    expect(box()?.textContent).toContain('Open "Pond" instead of the map you have not kept?')
    /* it is still there behind the question */
    expect(board()).toBe('My garden')
    await answer('Stay here')
    expect(board()).toBe('My garden')
    expect(document.activeElement).toBe(button(/🗺 Pond/))

    await press(button(/🗺 Pond/))
    await answer('Open it')
    expect(board()).toBe('Pond')
  })

  it('asks the same of one on the account', async () => {
    await open(['Garden'])
    await press(button(/🗺 Garden/))
    fireEvent.change(screen.getByLabelText('What to call it'), { target: { value: 'My garden' } })
    await settle()
    await press(button(/⤓ Harbour/))
    expect(box()?.textContent).toContain('Open "Harbour" instead of the map you have not kept?')
    await answer('Stay here')
    expect(board()).toBe('My garden')
    await press(button(/⤓ Harbour/))
    await answer('Open it')
    await settle()
    expect(board()).toBe('Harbour')
  })
})

describe('an unsaved map brought back by a reload', () => {
  it('is thrown away only once that has been asked', async () => {
    const { draftKey } = await import('../drafts/drafts')
    const row = draftKey('map', 'u1')
    draftRows.set(row, { v: 1, at: Date.now(), body: doc('Half a harbour') })
    await open(['Garden'])
    await press(button('Start fresh'))
    expect(box()?.textContent).toContain('Throw away the unsaved map?It cannot be brought back.')
    await answer('Keep it')
    expect(button('Bring it back')).toBeTruthy()
    expect(draftRows.has(row)).toBe(true)

    await press(button('Start fresh'))
    await answer('Throw it away')
    expect(screen.queryByRole('button', { name: 'Bring it back' })).toBeNull()
    expect(draftRows.has(row)).toBe(false)
  })
})
