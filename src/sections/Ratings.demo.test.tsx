// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { CircuitState, Movie, Person } from '../circuit/types'

/**
 * Ratings signed out: everybody on the demo board is listed, with or without a score, and anybody's
 * rating can be changed (1 Jan 2027).
 *
 * ⚠️ THE EXPECTATIONS WERE READ OFF THE PAGE AS IT WAS, before who is listed was narrowed for
 * signed-in members (src/circuit/ui/raters.ts). Nobody signed out has an account, so none of that is
 * about them: a demo board has no circuits, and narrowed the same way it would list nobody.
 *
 * The real room, store and sandbox adapter. Only the network and the pictures are stand-ins.
 */
vi.mock('../finance/client', () => ({
  getSupabaseClient: () => ({}),
  getSupabaseClientOrNull: () => null,
  isSessionDefinitelyDead: () => false,
  subscribeLogged: () => undefined,
}))
vi.mock('../circuit/connect', () => ({ connectCircuit: async () => undefined }))
vi.mock('../pictures/seen', () => ({ useSeenPicture: () => null }))
vi.mock('../pictures/useBigPicture', () => ({
  useBigPicture: () => ({ open: () => {}, viewer: null }),
}))
vi.mock('../pictures/AddPicture', () => ({ AddPicture: () => null }))
vi.mock('../hooks/useScrollFade', () => ({ useScrollFade: () => ({ current: null }) }))
const { circuitStore } = await import('../circuit/store')
const { createLocalAdapter } = await import('../circuit/localAdapter')
const { Ratings } = await import('./Ratings')

const person = (id: string, name: string, color: string): Person => ({
  id,
  name,
  color,
  exercises: [],
  colLabels: [],
})
/* as circuit_public() sends one: no circuit, and the scores inside the title. `gone` is somebody the
   board no longer holds */
const title = (id: string, name: string, kind: string, scores: Record<string, number>): Movie => ({
  id,
  title: name,
  kind,
  date: '2026-11-02',
  rt: kind === 'movie' ? '83%' : undefined,
  ratings: Object.fromEntries(
    Object.entries(scores).map(([who, score]) => [
      who,
      { score, icons: ['fire'], review: { sentiment: 3, tags: ['banger'] } },
    ]),
  ),
})
const DEMO: CircuitState = {
  people: [
    person('demo', 'Example', '#22cc78'),
    person('2', 'Evan', '#7c6af7'),
    person('3', 'Jo', '#e6a05a'),
  ],
  logs: [],
  watchlist: [],
  movies: [
    title('heat', 'Heat', 'movie', { '2': 90, '3': 70, gone: 20 }),
    title('dune', 'Dune', 'movie', { '2': 60 }),
    title('pho', 'Pho', 'food', {}),
  ],
  ratings: [],
}

const settle = () =>
  act(async () => {
    for (let i = 0; i < 20; i++) await Promise.resolve()
  })
beforeEach(async () => {
  localStorage.clear()
  window.scrollTo = () => undefined
  await circuitStore.init(createLocalAdapter(DEMO))
  render(<Ratings />)
})
afterEach(cleanup)

const press = (name: string | RegExp, where: HTMLElement = document.body) =>
  fireEvent.click(within(where).getByRole('button', { name }))
const columns = () => screen.getAllByRole('columnheader').map((h) => h.textContent)
const rows = () =>
  screen
    .getAllByRole('row')
    .slice(1)
    .map((r) => [...r.querySelectorAll('td')].map((c) => c.textContent).join(' | '))
/** rate as somebody from the board, with everything else left as it was */
const rate = async (who: string, what: string, score: string) => {
  press(new RegExp(`^Rate ${what} as ${who}`))
  const sheet = screen.getByRole('dialog', { name: `${who} · ${what}` })
  fireEvent.change(within(sheet).getByRole('spinbutton'), { target: { value: score } })
  press('Save', sheet)
  await settle()
}

/** what a title's own dialog says, read whole */
const detail = (what: string) => {
  press(`${what} — see all ratings`)
  const said = screen.getByRole('dialog').textContent
  press('Close')
  return said
}
const stats = () => {
  press('📊 Stats')
  const said = document.querySelector('.cz-pane')!.textContent!
  press('📋 Board')
  return said.slice(said.indexOf('Most generous'))
}

it('the board has a column for everybody with a score, in the demo’s own order', () => {
  expect(columns()).toEqual(['#', 'Title', 'Evan📊', 'Jo📊', 'Avg', 'RT%'])
  expect(rows()).toEqual([
    '1 | 🎬Heat2026-11✕ | 90 | 70 | 60 | 83%',
    '2 | 🎬Dune2026-11✕ | 60 | – | 60 | 83%',
    '3 | 🍔Pho2026-11✕ | – | – | – | —',
  ])
})

it('a title lists everybody on the demo board, and offers every one of them to rate', () => {
  expect(detail('Dune')).toBe(
    'Dune60.0✕Watched 2026-11🍅 83%1 of 3 ratedGUT REACTIONS👍TAGS#bangerRATINGS' +
      '·ExampleRateNot rated yet👍Evan🔥60Edit#banger·JoRateNot rated yet',
  )
  expect(detail('Heat')).toBe(
    'Heat80.0✕Watched 2026-11🍅 83%2 of 3 ratedGUT REACTIONS👍2TAGS#banger ×2RATINGS' +
      '·ExampleRateNot rated yet👍Evan🔥90Edit#banger👍Jo🔥70Edit#banger',
  )
})

it('the stats are about everybody, the ones with no score included', async () => {
  expect(stats()).toBe(
    'Most generousEvan+20.0 vs roomHarshest criticJo-20.0 vs roomMost prolificEvan2 rated' +
      'Average scoreEvan75.0 · 2Jo70.0 · 1Example0.0 · 0',
  )
  /* with one rater left, nobody is compared with anybody and the demo says so as it always has */
  await act(() => circuitStore.deleteMovie('heat'))
  expect(stats()).toBe(
    'Most generousExample+0.0 vs roomHarshest criticExample0.0 vs roomMost prolificEvan1 rated' +
      'Average scoreEvan60.0 · 1Example0.0 · 0Jo0.0 · 0',
  )
})

it('a person’s own numbers are against everybody', () => {
  fireEvent.click(screen.getByTitle("Evan's rating stats"))
  expect(screen.getByRole('dialog', { name: 'Evan' }).textContent).toBe(
    'Evan✕2Rated75.0Avg90Highest60Lowest+20.0vs room' +
      'Score spread<60160s70s80s190s100Top ratedHeat90Dune60',
  )
})

/* ⚠️ odd, and left alone with the rest of the demo: signed in, the dialog shows a score as it is given */
it('a title’s own dialog goes on saying what it said when it was opened', async () => {
  press('Dune — see all ratings')
  const dialog = screen.getByRole('dialog', { name: /Dune/ })
  const before = dialog.textContent
  press('Edit', dialog)
  const sheet = screen.getByRole('dialog', { name: 'Evan · Dune' })
  fireEvent.change(within(sheet).getByRole('spinbutton'), { target: { value: '35' } })
  press('Save', sheet)
  await settle()
  expect(dialog.textContent).toBe(before)
  press('Close', dialog)
  expect(detail('Dune')).toContain('Evan🔥35Edit')
})

it('a visitor can rate as anybody, and a first score brings a column', async () => {
  await rate('Evan', 'Pho', '55')
  expect(rows()[2]).toBe('3 | 🍔Pho2026-11✕ | 55 | – | 55 | —')
  press('Pho — see all ratings')
  fireEvent.click(screen.getAllByRole('button', { name: 'Rate' })[0])
  const sheet = screen.getByRole('dialog', { name: 'Example · Pho' })
  fireEvent.change(within(sheet).getByRole('spinbutton'), { target: { value: '35' } })
  press('Save', sheet)
  await settle()
  press('Close')
  expect(columns()).toEqual(['#', 'Title', 'Example📊', 'Evan📊', 'Jo📊', 'Avg', 'RT%'])
  expect(rows()[2]).toBe('3 | 🍔Pho2026-11✕ | 35 | 55 | – | 45 | —')
})
