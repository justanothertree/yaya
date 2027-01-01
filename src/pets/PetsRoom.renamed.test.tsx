// @vitest-environment happy-dom
import { act, cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { gallery, removeArt, saveArt } from '../draw/gallery'
import type { Drawing } from '../draw/strokes'
import { pets, removePet, renamePet, savePet } from './pets'
import { PetsRoom } from './PetsRoom'

/**
 * A minion given another name is the same minion, and the drawing it was made from has not changed.
 *
 * ⚠️ THE SYNC RENAMES ONE WHILE SOMEBODY IS PLAYING. The park joins again when a minion's drawing is
 * another object, so a boss they had called was gone; and with the name part of the question, the
 * Minions room offered to "update" a minion from its own drawing.
 */

const drawing = (name: string, at: number): Drawing => ({
  v: 1,
  name,
  ratio: 1.25,
  bg: null,
  layers: ['body'],
  strokes: [{ t: 'brush', c: '#4a7c3f', a: 1, w: 0.03, p: [0.2, at, 0.7, 0.7], l: 0 }],
})
const offered = () => screen.queryByRole('button', { name: /Update from the drawing/ })

beforeEach(() => vi.stubGlobal('requestAnimationFrame', () => 0))
afterEach(() => {
  cleanup()
  for (const p of pets()) removePet(p.id)
  for (const a of gallery()) removeArt(a.id)
  vi.unstubAllGlobals()
})

it('keeps the drawing inside it, the very same object', () => {
  const { id, art } = savePet('Rex', drawing('Rex', 0.2))!
  renamePet(id, 'Rex 2')
  expect(pets()[0].name).toBe('Rex 2')
  expect(pets()[0].art).toBe(art)
})

it('is not offered its own drawing as a newer one, and is when that has changed', async () => {
  const { id } = savePet('Rex', drawing('Rex', 0.2))!
  saveArt(drawing('Rex 2', 0.2))
  render(<PetsRoom />)
  await act(async () => renamePet(id, 'Rex 2'))
  expect(screen.getAllByText(/Rex 2/).length).toBeGreaterThan(0)
  expect(offered()).toBeNull()
  await act(async () => void saveArt(drawing('Rex 2', 0.4)))
  expect(offered()).not.toBeNull()
})
