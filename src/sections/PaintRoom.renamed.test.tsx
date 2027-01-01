// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { gallery, removeArt, renameArt, saveArt } from '../draw/gallery'
import { packPaintDraft } from '../draw/paintDraft'
import { paintSession, type PaintSession } from '../draw/session'
import { noteRenamed, nowCalled, putAwayRenamed } from '../library/renamed'
import { PaintRoom } from './PaintRoom'

/**
 * A picture that the sync called something else is still the one that is open.
 *
 * ⚠️ PAINT OFFERS THE NAME IT OPENED WITH. The account had another Rex, so this one became "Rex 2" in
 * the gallery — and keeping it again under "Rex" made a third picture, and the same again at every
 * keep. The name it offers is the one the picture has now.
 */

const draftRows = vi.hoisted(() => new Map<string, unknown>())
vi.mock('../drafts/device', async () => {
  const { makeDrafts, memoryBackend } = await import('../drafts/drafts')
  return { drafts: makeDrafts(memoryBackend(draftRows), () => 'u1') }
})

const PAGE: PaintSession = {
  strokes: [{ t: 'brush', c: '#222222', a: 1, w: 0.03, p: [0.2, 0.2, 0.7, 0.3] }],
  bg: null,
  hidden: [],
  layerNames: [],
  ratio: 1.5,
  name: 'Rex',
}
const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 30))))
const open = async () => {
  window.location.hash = '#paint'
  render(<PaintRoom viewer={{ financeOn: true, authed: true, suspended: false }} />)
  await settle()
}
const press = async (name: string) => {
  await act(async () => void fireEvent.click(screen.getByRole('button', { name })))
  await settle()
}
const box = () => document.querySelector<HTMLElement>('.ask-box')!
const offeredName = async () => {
  await press('⬇ Keep')
  return (within(box()).getByLabelText('Name') as HTMLInputElement).value
}
const keepIt = async () => {
  await act(
    async () => void fireEvent.click(within(box()).getByRole('button', { name: 'Keep it' })),
  )
  await settle()
}
/** what the sync does when the account's Rex is another one */
const stepAside = () =>
  act(async () => {
    gallery().forEach((a) => a.name === 'Rex' && renameArt(a.id, 'Rex 2'))
    noteRenamed([{ kind: 'art', from: 'Rex', to: 'Rex 2' }])
  })

beforeEach(() => {
  localStorage.clear()
  draftRows.clear()
})
afterEach(async () => {
  cleanup()
  await settle()
  putAwayRenamed()
  for (const a of gallery()) removeArt(a.id)
  paintSession.keep({ strokes: [], bg: null, hidden: [], layerNames: [] })
})

it('open in Paint: the next Keep is an edit of the one it was renamed to', async () => {
  saveArt({ v: 1, name: 'Rex', ratio: 1.5, bg: null, strokes: PAGE.strokes })
  paintSession.keep(PAGE, { saved: true })
  await open()
  await stepAside()
  expect(await offeredName()).toBe('Rex 2')
  await keepIt()
  expect(gallery().map((a) => a.name)).toEqual(['Rex 2'])
})

it('and with the box already open, asking about it under the old name', async () => {
  saveArt({ v: 1, name: 'Rex', ratio: 1.5, bg: null, strokes: PAGE.strokes })
  paintSession.keep(PAGE, { saved: true })
  await open()
  expect(await offeredName()).toBe('Rex')
  await stepAside()
  await keepIt()
  expect(gallery().map((a) => a.name)).toEqual(['Rex 2'])
})

it('but another name typed in that box is the one that is kept', async () => {
  saveArt({ v: 1, name: 'Rex', ratio: 1.5, bg: null, strokes: PAGE.strokes })
  paintSession.keep(PAGE, { saved: true })
  await open()
  await offeredName()
  await stepAside()
  fireEvent.change(within(box()).getByLabelText('Name'), { target: { value: 'Dawn' } })
  await keepIt()
  expect(gallery().map((a) => a.name)).toEqual(['Dawn', 'Rex 2'])
})

/* ⚠️ the note may have been put away by then, and what Undo brings back is older than it */
it('cleared, renamed, the note put away, and brought back by Undo', async () => {
  saveArt({ v: 1, name: 'Rex', ratio: 1.5, bg: null, strokes: PAGE.strokes })
  paintSession.keep(PAGE, { saved: true })
  await open()
  await press('✕ Clear')
  if (box()) await press('Clear it')
  expect((screen.getByRole('button', { name: '⬇ Keep' }) as HTMLButtonElement).disabled).toBe(true)
  await stepAside()
  putAwayRenamed()
  await act(async () => void fireEvent.keyDown(window, { key: 'z', ctrlKey: true }))
  await settle()
  expect(await offeredName()).toBe('Rex 2')
})

it('a different picture being open is left alone', async () => {
  paintSession.keep({ ...PAGE, name: 'Dawn' })
  await open()
  await stepAside()
  expect(await offeredName()).toBe('Dawn')
})

it('offered back unsaved: what comes back is about the one it was renamed to', async () => {
  draftRows.set('paint|u1', { v: 1, at: Date.now(), body: packPaintDraft(PAGE, false) })
  await open()
  await stepAside()
  await press('Bring it back')
  expect(await offeredName()).toBe('Rex 2')
})

it('held while Paint is closed, by the picture as it was left', async () => {
  paintSession.keep(PAGE)
  paintSession.rename((name) => nowCalled([{ kind: 'pet', from: 'rex', to: 'Rex 2' }], name))
  await open()
  expect(await offeredName()).toBe('Rex 2')
})
