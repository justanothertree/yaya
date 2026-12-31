// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { noteRenamed, putAwayRenamed } from '../library/renamed'
import { RenamedNote } from './RenamedNote'

/** What the sync called something else is said once, in words, and stays until it is put away. */

let root: Root
beforeEach(async () => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  root = createRoot(document.createElement('div'))
  await act(async () => root.render(<RenamedNote />))
})
afterEach(async () => {
  await act(async () => {
    putAwayRenamed()
    root.unmount()
  })
})

const region = () => document.querySelector('[role="status"]')!
const said = () => [...region().querySelectorAll('p')].map((p) => p.textContent)

it('is an empty region until there is something to say, so what arrives is read out', async () => {
  expect(region()).not.toBeNull()
  expect(region().childElementCount).toBe(0)
  const before = region()
  /* only what arrives: by itself a status region is read whole, each time one more thing steps aside */
  expect(before.getAttribute('aria-atomic')).toBe('false')
  await act(async () => noteRenamed([{ kind: 'song', from: 'Tune', to: 'Tune 2' }]))
  expect(region()).toBe(before)
  expect(said()).toEqual([
    'Your account already has a different “Tune”, so the song you saved here is now “Tune 2”.',
  ])
})

it('says one thing for a minion and its drawing, and a line for each other', async () => {
  await act(async () =>
    noteRenamed([
      { kind: 'art', from: 'Rex', to: 'Rex 2' },
      { kind: 'pet', from: 'Rex', to: 'Rex 2' },
    ]),
  )
  await act(async () => noteRenamed([{ kind: 'look', from: 'Dusk', to: null }]))
  expect(said()).toEqual([
    'Your account already has a different “Rex”, so the minion and drawing you saved here are now “Rex 2”.',
    'Your account has a different look called “Dusk”. It was kept, so you will see it here again.',
  ])
})

it('goes when it is put away, and comes back for the next one', async () => {
  await act(async () => noteRenamed([{ kind: 'art', from: 'Rex', to: 'Rex 2' }]))
  await act(async () => region().querySelector('button')!.click())
  expect(region().childElementCount).toBe(0)
  await act(async () => noteRenamed([{ kind: 'art', from: 'Rex', to: 'Rex 3' }]))
  expect(said()).toHaveLength(1)
})
