// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { useEffect, useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { PaintRoom } from './PaintRoom'
import { paintSession } from '../draw/session'
import type { Stroke } from '../draw/strokes'
import { gallery } from '../draw/gallery'
import { pets, savePet } from '../pets/pets'
import { whenFollowed } from '../nav/followHere'
import { minionErrand, MINIONS_AT, sectionOf, type Section } from '../nav/places'

/**
 * Save minion on an errand from the minions room, with the paint room itself mounted.
 *
 * ⚠️ THE WAY BACK TAKES THE ROOM AWAY, and off the canvas it used to do it inside the same click
 * as the save. The return tells App synchronously (goHere), so App's `setActive('games')` landed
 * in the same render as Paint's own `setDocName(name)` — and that render deleted Paint. The name
 * was dropped with it, and the keep effect, the only thing that writes it into paintSession,
 * never ran with it: the room came back with the creature's strokes under whatever the page was
 * called before, so the next Save offered that name and the park and Paint read different
 * creatures' wins.
 *
 * ⚠️ App is stood in for by its two doors as Paint sees them — the hashchange and whenFollowed,
 * both handing a section to `active` — and its one rule about Paint: off the canvas the room is
 * drawn only while `active` is 'paint', on the canvas it stays open in its window.
 *
 * Paint opens with the errand here. One pressed while Paint is open is PaintRoom.errandOpen.test.tsx.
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

afterEach(cleanup)

/** let a navigation's own hashchange pass — happy-dom, like a browser, sends it on a later task */
const settle = () => new Promise((r) => setTimeout(r, 30))

/* the same nobody the client's session answers with above; the viewer only words the paint note */
const SIGNED_OUT = { financeOn: true, authed: false, suspended: false }

function Site({ canvas }: { canvas: boolean }) {
  const [active, setActive] = useState<Section>(() => sectionOf(window.location.hash))
  useEffect(() => {
    const onHash = () => setActive(sectionOf(window.location.hash))
    window.addEventListener('hashchange', onHash)
    const off = whenFollowed(setActive)
    return () => {
      window.removeEventListener('hashchange', onHash)
      off()
    }
  }, [])
  return (
    <>
      {(canvas || active === 'paint') && <PaintRoom viewer={SIGNED_OUT} />}
      <p data-testid="active">{active}</p>
    </>
  )
}

const stroke: Stroke = { t: 'brush', c: '#222', a: 1, w: 0.03, p: [0.2, 0.2, 0.5, 0.5, 0.7, 0.3] }

let replies: (string | null)[] = []
let offered: string[] = []
/** what the name question offers each time it is asked, answered from `answers` in turn */
function answering(answers: (string | null)[]) {
  replies = answers
  offered = []
  return offered
}

/* the guide asks before it takes a drawing over (PaintRoom.guide.test.tsx); these are all about
   the creature built on the page as it is, so the answer is always this one */
const keepDrawing = () => fireEvent.click(screen.getByRole('button', { name: 'Keep drawing' }))

/** a page already on the board, as the wizard finds it — asked about, and built on as it is */
async function sentToMake(
  canvas: boolean,
  open: { name?: string } = {},
  by = '#paint?make=minion',
) {
  paintSession.keep({ strokes: [stroke], bg: null, hidden: [], layerNames: [], ...open })
  window.location.hash = by
  await settle()
  render(<Site canvas={canvas} />)
  await settle()
  keepDrawing()
}

/** press Save minion, and answer what it asks: null is Cancel. ⚠️ The save is after the answer and
    not inside the click, so it is waited for. */
async function saveMinion() {
  fireEvent.click((await screen.findAllByRole('button', { name: /Save minion/ }))[0])
  const box = within(await screen.findByRole('dialog', { name: 'What is your minion called?' }))
  const field = box.getByLabelText<HTMLInputElement>('Name')
  offered.push(field.value)
  const name = replies.shift() ?? null
  if (name !== null) fireEvent.change(field, { target: { value: name } })
  fireEvent.click(box.getByRole('button', { name: name === null ? 'Cancel' : 'Save minion' }))
}

describe('Save minion on an errand from the minions room', () => {
  it('goes back with the minion kept under its name, and Paint comes back calling it that', async () => {
    /* a picture called Sunset was open when Make a minion was pressed */
    await sentToMake(false, { name: 'Sunset' })
    const offered = answering(['Rex', null])
    await saveMinion()
    await settle()

    /* the way back happened, and took the room with it */
    expect(window.location.hash).toBe(MINIONS_AT)
    expect(screen.getByTestId('active').textContent).toBe('games')
    expect(screen.queryAllByRole('button', { name: /Save minion/ })).toEqual([])
    /* the stores were written before the way back was asked for, so they always had it */
    expect(pets().find((p) => p.name === 'Rex')?.art.strokes).toHaveLength(1)
    expect(gallery().some((a) => a.name === 'Rex')).toBe(true)
    /* ⚠️ and the room's own copy, which is what Paint opens from next time */
    expect(paintSession.restore()?.name).toBe('Rex')

    /* Make a minion again: the room comes back with Rex on the board, and calls it Rex. A mount
       from a hashchange is not inside act, so it is waited for rather than given a fixed time.
       Rex is a drawing on the page, so the guide asks about it first, as it would about any other */
    window.location.hash = '#paint?make=minion'
    fireEvent.click(await screen.findByRole('button', { name: 'Keep drawing' }))
    await saveMinion()
    expect(offered).toEqual(['Sunset', 'Rex'])
  })

  /* ⚠️ round 4's half, which moving the return after the commit must not lose: on the canvas the
     bar often names Games already, and only App being told brings the window forward */
  it('on the canvas, still brings Games forward from a bar that already names it', async () => {
    await sentToMake(true)
    /* "delete one in 🐾 Minions", then back into the Paint window — focus writes no hash */
    window.location.hash = MINIONS_AT
    await settle()
    answering(['Bolt'])
    const asked: Section[] = []
    let hashchanges = 0
    const heard = () => hashchanges++
    const off = whenFollowed((s) => asked.push(s))
    window.addEventListener('hashchange', heard)
    await saveMinion()
    await settle()
    window.removeEventListener('hashchange', heard)
    off()

    expect([asked, hashchanges, window.location.hash]).toEqual([['games'], 1, MINIONS_AT])
    expect(paintSession.restore()?.name).toBe('Bolt')
  })

  /* ⚠️ a friend's scrap link, followed with no minion (OPEN-DECISIONS §91): the code is the whole of
     what the friend sent, so the way back is to that scrap and not to Minions */
  it('goes back to the game that sent them, with the link they came by', async () => {
    const scrap = '#games?play=fight&bout=bcdfgh'
    for (const canvas of [false, true]) {
      await sentToMake(canvas, {}, minionErrand(scrap))
      /* the bar moves on while they draw, on the canvas; the errand remembers for itself */
      if (canvas) {
        window.location.hash = '#chat'
        await settle()
      }
      answering(['Rex'])
      await saveMinion()
      await settle()
      expect([canvas, window.location.hash]).toEqual([canvas, scrap])
      expect(screen.getByTestId('active').textContent).toBe('games')
      cleanup()
    }
  })

  /* ⚠️ a longer one was cut on its way into the minions, so the minion was not called what was
     typed: Paint kept the whole of it, and looked up the wins of a creature nobody has */
  it('takes a name as long as a minion can keep, and no longer', async () => {
    await sentToMake(false)
    fireEvent.click((await screen.findAllByRole('button', { name: /Save minion/ }))[0])
    const box = within(await screen.findByRole('dialog', { name: 'What is your minion called?' }))
    const field = box.getByLabelText<HTMLInputElement>('Name')
    const longest = 'n'.repeat(field.maxLength)
    fireEvent.change(field, { target: { value: longest } })
    fireEvent.click(box.getByRole('button', { name: 'Save minion' }))
    await settle()
    expect(paintSession.restore()?.name).toBe(longest)
    const made = pets().find((p) => p.name === longest)
    expect(made).toBeTruthy()
    /* and one letter more is what it would have lost */
    expect(savePet(longest + 'n', made!.art)?.name).toBe(longest)
  })
})

/* the other errand takes the same way back, and its button has to say which it will do */
describe("the map maker's button", () => {
  it('goes back to Minions for a map somebody was sent to make', async () => {
    window.location.hash = '#paint?make=map'
    await settle()
    render(<Site canvas={false} />)
    await settle()
    fireEvent.click(screen.getByRole('button', { name: '✓ Done — back to Minions' }))
    await settle()
    expect([window.location.hash, screen.getByTestId('active').textContent]).toEqual([
      MINIONS_AT,
      'games',
    ])
  })

  it('only closes the maker for a map somebody opened in Paint', async () => {
    window.location.hash = '#paint'
    await settle()
    render(<Site canvas={false} />)
    await settle()
    fireEvent.click(screen.getByRole('button', { name: '🗺 Make a map' }))
    fireEvent.click(screen.getByRole('button', { name: '✕ Close the map maker' }))
    await settle()
    expect(screen.queryByRole('button', { name: '✕ Close the map maker' })).toBeNull()
    expect([window.location.hash, screen.getByTestId('active').textContent]).toEqual([
      '#paint',
      'paint',
    ])
  })
})
