// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'
import { PaintRoom } from './PaintRoom'
import { EMPTY_SIG } from '../draw/paintDraft'
import { paintSession, type PaintSession } from '../draw/session'
import type { Stroke } from '../draw/strokes'
import { drawParty } from '../party/draw'

/**
 * Body, Head, Arms and Legs at the top of the minion guide, with the real paint room mounted:
 * what a press does to the guide and to the stack of layers under it.
 *
 * ⚠️ THE LAYERS ARE COUNTED IN THE LAYERS RAIL, NOT ASKED OF THE SLOT. The rail draws one row
 * per layer and shows Delete only on the row you are on, so "Delete head" is on the page exactly
 * when there is a head layer and your hand is on it — read from a part of the room that knows
 * nothing about slots.
 *
 * ⚠️ IT STARTS FROM AN EMPTY PAGE, sent here to make a minion, because that is the one way into
 * the guide that nothing else has a question to ask about first.
 */

/* the map maker asks on mount whether anybody is signed in (park/mapsCloud.ts `signedIn`), and a
   test build has no Supabase environment to answer with */
vi.mock('../finance/client', () => ({
  getSupabaseClient: () => ({
    rpc: () => Promise.resolve({ data: [], error: null }),
    auth: { getSession: () => Promise.resolve({ data: { session: null }, error: null }) },
  }),
  getSupabaseClientOrNull: () => null,
}))

/* the draft store, in memory: happy-dom has no IndexedDB. Hoisted, because the room is imported
   at the top of this file and the mock is built then */
const draftRows = vi.hoisted(() => new Map<string, unknown>())
vi.mock('../drafts/device', async () => {
  const { makeDrafts, memoryBackend } = await import('../drafts/drafts')
  return { drafts: makeDrafts(memoryBackend(draftRows), () => 'u1') }
})

const VISITOR = { financeOn: true, authed: false, suspended: false }
const BLANK: PaintSession = { strokes: [], bg: null, hidden: [], layerNames: [] }
/* a plain wait, not one inside act(): with something drawn the guide is animating, and an async
   act waits for a queue that never empties */
const settle = () => new Promise<void>((r) => setTimeout(r, 30))

async function guide(page: PaintSession = BLANK) {
  paintSession.keep(page)
  window.location.hash = '#paint?make=minion'
  await settle()
  render(<PaintRoom viewer={VISITOR} />)
  await settle()
}

/**
 * Ink on a layer.
 *
 * ⚠️ BY THE DOOR A FRIEND'S STROKE COMES IN BY. happy-dom does no layout, so nothing can be drawn
 * here with a pointer; a stroke from the call lands on the same page and is the room's own code
 * from there on.
 */
let hears: MockInstance<typeof drawParty.setHandler>
const draws = (l: number) =>
  act(() => {
    const stroke: Stroke = {
      t: 'marker',
      c: '#8a3fbf',
      a: 0.8,
      w: 0.05,
      p: [0.3, 0.3, 0.6, 0.5, 0.4, 0.7],
      l,
    }
    const heard = hears.mock.calls.map(([fn]) => fn).filter((fn) => fn !== null)
    heard.at(-1)!(stroke, 'friend')
  })

const slot = (name: string) => screen.getByRole('button', { name }) as HTMLButtonElement
const press = (name: string) => fireEvent.click(slot(name))
/** which of the four is the filled one, by the word on it */
const on = () =>
  [...screen.getByRole('group', { name: 'Main parts' }).querySelectorAll('button')]
    .filter((b) => b.getAttribute('aria-pressed') === 'true')
    .map((b) => b.textContent?.split(' ')[0])
/** the rail's rows, top of the stack first, by name */
const rail = () =>
  [...document.querySelectorAll('.paint-layer-pick')].map((b) => b.textContent?.trim())
/** the guide's heading, whichever step it is on */
const step = () =>
  [
    '1 · Draw the body.',
    /* the sentence a PART gets, which the body never should */
    'Draw the body.',
    'Draw the head.',
    'Draw the wing.',
    'Add a part that moves.',
  ].filter((words) => screen.queryByText(words) !== null)

beforeEach(() => {
  hears = vi.spyOn(drawParty, 'setHandler')
})
afterEach(async () => {
  cleanup()
  /* leaving the room writes its draft on the way out; let that land before the store is emptied,
     or the next test arrives to an unsaved drawing being offered back */
  await settle()
  draftRows.clear()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  paintSession.keep(BLANK)
  paintSession.setBaseline(EMPTY_SIG)
  localStorage.clear()
  window.location.hash = ''
})

describe('the four slots in the minion guide', () => {
  it('open on the body, with nothing drawn', async () => {
    await guide()
    expect(step()).toEqual(['1 · Draw the body.'])
    expect(on()).toEqual(['Body'])
    for (const name of ['Body', 'Head', 'Arms', 'Legs'])
      expect(slot(`${name}, not drawn`)).toBeTruthy()
  })

  it('make the layer the first time, and go back to it after that', async () => {
    await guide()
    press('Head, not drawn')
    expect(step()).toEqual(['Draw the head.'])
    expect(rail()).toEqual(['head', 'Layer 1'])
    expect(screen.getAllByTitle('Delete head')).toHaveLength(1)
    expect(on()).toEqual(['Head'])

    /* a change of mind, and then the same slot again: the blank head is picked back up */
    press('Skip this one')
    expect(step()).toEqual(['Add a part that moves.'])
    press('Head, not drawn')
    expect(step()).toEqual(['Draw the head.'])
    expect(rail()).toEqual(['head', 'Layer 1'])

    /* and back down to the body, which is still to be drawn */
    press('Body, not drawn')
    expect(step()).toEqual(['1 · Draw the body.'])
    expect(on()).toEqual(['Body'])
    expect(rail()).toEqual(['head', 'Layer 1'])
  })

  it('take you back to a part that is drawn without asking for it again', async () => {
    await guide()
    draws(0)
    await settle()
    /* the room names the layer it was drawn on, and moves on to the parts */
    expect(step()).toEqual(['Add a part that moves.'])
    expect(slot('Body, drawn')).toBeTruthy()

    /* half way into something else */
    press('wing')
    expect(step()).toEqual(['Draw the wing.'])
    expect([on(), screen.queryAllByTitle('Delete wing').length]).toEqual([[], 1])

    press('Body, drawn')
    expect(step()).toEqual(['Add a part that moves.'])
    expect([on(), screen.queryAllByTitle('Delete body').length]).toEqual([['Body'], 1])
    expect(rail()).toEqual(['wing', 'body'])
  })

  /* the row is still how a second one is made, so it has to go on making one */
  it('leave the row of parts under them as it was: it adds, every time', async () => {
    await guide()
    press('Head, not drawn')
    press('Skip this one')
    expect(screen.getAllByText('Add a part that moves.')).toHaveLength(1)
    expect(screen.getAllByRole('button', { name: 'wing' })).toHaveLength(1)

    /* the one in the row, because the layers rail has a row called head by now as well */
    const row = document.querySelector<HTMLElement>('.paint-pet-parts')!
    fireEvent.click(within(row).getByRole('button', { name: 'head' }))
    expect(rail()).toEqual(['head', 'head', 'Layer 1'])
    /* and with two of them, the slot goes round */
    const rowYouAreOn = () =>
      [...document.querySelectorAll('.paint-layer-pick')].findIndex(
        (b) => b.getAttribute('aria-pressed') === 'true',
      )
    expect(rowYouAreOn()).toBe(0)
    press('Head, not drawn')
    expect(rowYouAreOn()).toBe(1)
    press('Head, not drawn')
    expect(rowYouAreOn()).toBe(0)
    expect(rail()).toEqual(['head', 'head', 'Layer 1'])
  })

  it('cost an Undo only when they change the picture', async () => {
    await guide()
    const undo = () => screen.getByRole('button', { name: '↶ Undo' }) as HTMLButtonElement
    press('Body, not drawn')
    expect(undo().disabled).toBe(true)

    press('Legs, not drawn')
    expect(rail()).toEqual(['leg', 'Layer 1'])
    expect(undo().disabled).toBe(false)
    fireEvent.click(undo())
    expect(rail()).toEqual(['Layer 1'])
    /* the leg layer has gone and your hand has not moved, so it is on no layer at all: none is
       filled, least of all Body */
    expect(on()).toEqual([])
  })

  /* ⚠️ deleting a body to draw it again is an ordinary thing to do, and it leaves a creature with
     no body layer: the one case where Body has to make one. It used to ask for it in the words a
     part gets, "this part breathes on its own. Draw it where it belongs on the body" */
  it('ask for the body again when it has been deleted, on a new layer over the rest', async () => {
    await guide()
    draws(0)
    await settle()
    press('Head, not drawn')
    draws(1)
    await settle()
    press('Body, drawn')
    fireEvent.click(screen.getByTitle('Delete body'))
    fireEvent.click(screen.getByRole('button', { name: 'Delete layer' }))
    await settle()
    expect(rail()).toEqual(['head'])

    press('Body, not drawn')
    expect(step()).toEqual(['1 · Draw the body.'])
    expect(on()).toEqual(['Body'])
    expect(rail()).toEqual(['body', 'head'])

    /* it is over the head now, and once it is drawn the guide says so and which button moves it */
    draws(1)
    await settle()
    expect(step()).toEqual(['Add a part that moves.'])
    expect(document.querySelector('.paint-pet-moves')?.textContent).toContain(
      'Your body is in front of your head. ▼ on its row tucks it behind.',
    )
  })

  it('ask for a body when the one there has been told to act like something else', async () => {
    await guide()
    draws(0)
    await settle()
    fireEvent.change(screen.getByRole('combobox', { name: /acts like/ }), {
      target: { value: 'float' },
    })
    expect(on()).toEqual([])

    press('Body, not drawn')
    expect(step()).toEqual(['1 · Draw the body.'])
    expect(on()).toEqual(['Body'])
    expect(rail()).toEqual(['body', 'body'])
  })

  it('stop making layers when the drawing has all it can hold', async () => {
    /* twenty-four, one of them a leg nobody has drawn yet, and the bottom one the body */
    const names = Array.from({ length: 24 }, (_, i) => (i === 0 ? 'shell' : `wing ${i}`))
    names[9] = 'left foot'
    await guide({ ...BLANK, layerNames: names })
    expect(rail()).toHaveLength(24)
    expect([slot('Head, not drawn').disabled, slot('Arms, not drawn').disabled]).toEqual([
      true,
      true,
    ])
    expect([slot('Body, not drawn').disabled, slot('Legs, not drawn').disabled]).toEqual([
      false,
      false,
    ])
    press('Legs, not drawn')
    expect(screen.getByText('Draw the left foot.')).toBeTruthy()
    expect(rail()).toHaveLength(24)
  })

  /* by its whole name: the swings further down show the creature too, "throwing its" whatever */
  it('sit beside the creature, which is not in the readout under them as well', async () => {
    await guide()
    const idle = () => screen.queryAllByRole('img', { name: 'your minion, moving' })
    expect(idle()).toHaveLength(0)
    draws(0)
    await settle()
    expect(idle()).toHaveLength(1)
    expect(screen.getByRole('group', { name: 'Main parts' }).contains(idle()[0])).toBe(true)
  })
})
