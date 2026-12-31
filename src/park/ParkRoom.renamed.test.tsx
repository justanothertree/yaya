// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { gallery, removeArt, renameArt, saveArt } from '../draw/gallery'
import type { Drawing } from '../draw/strokes'
import { noteRenamed } from '../library/renamed'
import { savePet } from '../pets/pets'
import { GamesRoom } from '../sections/GamesRoom'
import { saveMap } from './maps'
import './ParkRoom'

/**
 * A map drawn in Paint, given another name while it is being walked: the account has a different
 * Island, and that is found out when the network answers (library/cloud.ts).
 */

const joined = vi.hoisted((): string[] => [])
vi.mock('../finance/client', () => ({
  getSupabaseClient: () => ({
    rpc: async () => ({ data: [], error: null, status: 200 }),
    auth: { getSession: async () => ({ data: { session: null }, error: null }) },
  }),
}))
/* the shared park, as far as here: who tried to join it. A drawn map never gets that far */
vi.mock('./room', async (real) => {
  const { worldIsDrawn } = await import('./world')
  return {
    ...(await real<typeof import('./room')>()),
    joinPark: (room: string) => {
      if (worldIsDrawn()) return null
      joined.push(room)
      return { send() {}, callBoss() {}, setScene() {}, askDoor() {}, stepBoss() {}, leave() {} }
    },
  }
})

const line = (l: number, p: number[]) => ({
  t: 'brush' as const,
  c: '#4a7c3f',
  a: 1,
  w: 0.02,
  p,
  l,
})
const drawn = (name: string, layers: string[]): Drawing => ({
  v: 1,
  name,
  ratio: 1,
  bg: null,
  layers,
  strokes: layers.map((_, l) => line(l, [0.2 + l / 5, 0.2, 0.4 + l / 5, 0.6])),
})
const settle = () => act(() => new Promise<void>((r) => setTimeout(r, 40)))
const press = async (name: RegExp) => {
  fireEvent.click(await screen.findByRole('button', { name }))
  await settle()
}
const box = () => screen.getByRole('combobox', { name: 'Which park' }) as HTMLSelectElement
const options = () => [...box().options].map((o) => o.textContent)
/* by its value, because happy-dom's selectedOptions keeps the one before */
const map = () => [...box().options].find((o) => o.value === box().value)!.textContent
const pickMap = async (name: string) => {
  fireEvent.change(box(), { target: { value: name } })
  await settle()
}
/** what the sync does: the store, and then what it says */
const sync = async (from: string, to: string) => {
  await act(async () => {
    renameArt(gallery().find((a) => a.name === from)!.id, to)
    noteRenamed([{ kind: 'art', from, to }])
  })
  await settle()
}
const LAND = ['pond', 'rocks 0.4']
let visits = 0
const open = async (map = '') => {
  window.location.hash = `#games?play=park&n=${visits++}${map && `&map=${map}`}`
  await settle()
  render(<GamesRoom authed onControlChange={() => {}} />)
  await settle()
  await settle()
}

beforeEach(() => {
  vi.stubGlobal('requestAnimationFrame', () => 0)
  localStorage.clear()
  joined.length = 0
  savePet('Moss', drawn('Moss', ['body']))
})
afterEach(() => {
  cleanup()
  gallery().forEach((a) => removeArt(a.id))
  vi.unstubAllGlobals()
})

it('the wave goes on, and the next walk is on the same map', async () => {
  saveArt(drawn('Island', LAND))
  await open('Island')
  expect(map()).toContain('Island')
  await press(/Walk into the park/)
  await press(/Call wave 1/)
  const send = () => screen.queryByRole('button', { name: /Send them away/ })
  expect(send()).not.toBeNull()

  await sync('Island', 'Island 2')
  expect(send()).not.toBeNull()
  expect(screen.queryByText(/Waves need a map you drew/)).toBeNull()

  await press(/Leave/)
  expect(map()).toContain('Island 2')
  await press(/Walk into the park/)
  expect(joined).toEqual([])
  expect(screen.queryByRole('button', { name: /Call wave/ })).not.toBeNull()
})

it('a second one of that name in the same visit is not taken for the first', async () => {
  saveArt(drawn('Isle', LAND))
  await open()
  await sync('Isle', 'Isle 2')
  await act(async () => void saveArt(drawn('Isle', LAND)))
  await pickMap('Isle')
  expect(map()).toBe('🗺 Isle')
  await press(/Walk into the park/)
  await sync('Isle', 'Isle 3')
  await press(/Leave/)
  expect(map()).toBe('🗺 Isle 3')
})

it('nor is the first one walked when the second is deleted', async () => {
  saveArt(drawn('Bay', LAND))
  await open()
  await sync('Bay', 'Bay 2')
  await act(async () => void saveArt(drawn('Bay', LAND)))
  await pickMap('Bay')
  await act(async () => removeArt(gallery().find((a) => a.name === 'Bay')!.id))
  await settle()
  expect(map()).toBe('🌳 the park')
})

it('a new one kept under the old name is not where you are, and can still be picked', async () => {
  saveArt(drawn('Reef', LAND))
  await open()
  await pickMap('Reef')
  await press(/Walk into the park/)
  await sync('Reef', 'Reef 2')
  await act(async () => void saveArt(drawn('Reef', LAND)))
  await press(/Leave/)
  expect(map()).toBe('🗺 Reef 2')
  await pickMap('Reef')
  expect(map()).toBe('🗺 Reef')
})

it('one from the map maker is never what was renamed', async () => {
  saveMap({
    v: 1,
    name: 'Cove',
    palette: [],
    pieces: [],
    ground: drawn('ground', ['x']),
    spawn: null,
    block: null,
    doors: [],
  })
  await open()
  await pickMap('Cove')
  await act(async () => void saveArt(drawn('Cove 2', LAND)))
  await act(async () => noteRenamed([{ kind: 'art', from: 'Cove', to: 'Cove 2' }]))
  await settle()
  expect([map(), options().length]).toEqual(['🗺 Cove', 3])
})
