// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { useEffect, useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { PaintRoom } from './PaintRoom'
import { paintSession } from '../draw/session'
import type { Drawing, Stroke } from '../draw/strokes'
import { gallery, removeArt, saveArt } from '../draw/gallery'
import { pets, removePet, savePet } from '../pets/pets'
import { whenFollowed } from '../nav/followHere'
import { gameFromHash, MINIONS_AT, parkAsked, sectionOf, type Section } from '../nav/places'

/**
 * The doors a save offers, with the paint room itself mounted: Save minion → the park, and
 * ⬇ Keep → the map maker holding that picture.
 *
 * ⚠️ ASKED FOR AFTER A LIVE PLAYTEST (build 177d306, 22 Dec 2026): the thing just saved was
 * always several rooms and a list away from the place it is used. The sentences and where each
 * door leads are asked without a page in madeNote.test.ts and PaintNote.test.tsx; what only the
 * mounted room can answer is WHEN a door is there — after which saves, and after which it is not
 * — and what pressing one does to the room.
 *
 * ⚠️ THE MINION GUIDE IS OPENED BY THE ERRAND'S OWN ENTRANCE (`#paint?make=minion`), on the
 * canvas, where Paint stays open beside Games after the errand walks back — so the note and its
 * door are still on screen to be pressed. The harness is PaintRoom.errand.test.tsx's: App stood
 * in for by its two doors, the hashchange and whenFollowed.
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

/* the stores are module state, so what one test keeps the next would find: put it all back */
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  for (const p of pets()) removePet(p.id)
  for (const a of gallery()) removeArt(a.id)
  paintSession.forget()
})

/** let a navigation's own hashchange pass — happy-dom, like a browser, sends it on a later task */
const settle = () => new Promise((r) => setTimeout(r, 30))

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
const picture = (name: string): Drawing => ({ v: 1, name, ratio: 1, bg: null, strokes: [stroke] })

/** answer the name question that is up. ⚠️ The save is after the answer and not inside the click */
const named = (name: string) =>
  act(async () => {
    const box = within(screen.getByRole('dialog'))
    fireEvent.change(box.getByLabelText('Name'), { target: { value: name } })
    fireEvent.click(box.getByRole('button', { name: /^(Keep it|Save minion)$/ }))
  })

/** Paint, with a page already on the board, arrived at by `hash` */
async function inPaint(hash: string, canvas: boolean) {
  paintSession.keep({ strokes: [stroke], bg: null, hidden: [], layerNames: [] })
  window.location.hash = hash
  await settle()
  render(<Site canvas={canvas} />)
  await settle()
  /* the guide asks before it takes a drawing over (PaintRoom.guide.test.tsx); these are about what
     comes after the save, so the answer is always this one */
  if (hash.endsWith('make=minion')) {
    fireEvent.click(screen.getByRole('button', { name: 'Keep drawing' }))
  }
}

const saveMinion = async (name: string) => {
  fireEvent.click(screen.getAllByRole('button', { name: /Save minion/ })[0])
  await named(name)
}
const parkDoor = () => screen.queryByRole('link', { name: '🌳 Walk them into the park' })
/* every one on the page: there must only ever be one, and asking for "the" door would not say */
const stampDoors = () => screen.queryAllByRole('button', { name: '🗺 Stamp it on a map' })
const stampDoor = () => stampDoors()[0] ?? null
/* the room's own note — the paper's size line is a status too, and is not this */
const noteSays = () => document.querySelector('.paint-note[role="status"]')?.textContent ?? null

describe('Save minion → the park', () => {
  it('offers the park after a clean save, and the door lands at its gate with that minion named', async () => {
    await inPaint('#paint?make=minion', true)
    await saveMinion('Rex')
    await settle()
    /* the errand still walks back to Minions, as it always has — the door is beside that, not
       instead of it */
    expect([window.location.hash, screen.getByTestId('active').textContent]).toEqual([
      MINIONS_AT,
      'games',
    ])
    expect(noteSays()).toMatch(/^Rex is yours — find them in 🐾 Minions\./)

    const door = parkDoor()
    expect(door).not.toBeNull()
    fireEvent.click(door!)
    await settle()
    /* the games room would open the park, and the gate is handed the minion just saved */
    expect(screen.getByTestId('active').textContent).toBe('games')
    expect(gameFromHash('', window.location.hash)).toBe('park')
    expect(parkAsked(window.location.hash)).toEqual({ walk: 'Rex', map: null })
  })

  it('offers no door when the minions are full, only the sentence that says so', async () => {
    for (let i = 0; i < 40; i++) savePet(`m${i}`, picture(`m${i}`))
    await inPaint('#paint?make=minion', false)
    await saveMinion('Rex')
    await settle()
    expect(noteSays()).toMatch(/no room for another minion/)
    expect(parkDoor()).toBeNull()
    /* and nothing walked anywhere: the warning is still on the page it was said on */
    expect(screen.getByTestId('active').textContent).toBe('paint')
  })

  it('offers no door when the minion was kept and its picture was refused', async () => {
    for (let i = 0; i < 120; i++) saveArt(picture(`p${i}`))
    await inPaint('#paint?make=minion', false)
    await saveMinion('Rex')
    await settle()
    expect(noteSays()).toBe('Rex is yours, but the picture was not kept: your gallery is full.')
    expect(parkDoor()).toBeNull()
    expect(screen.getByTestId('active').textContent).toBe('paint')
  })
})

/**
 * ⚠️ WHERE THE DOOR IS DRAWN IS PART OF WHETHER IT IS THERE AT ALL (found in review, 23 Dec 2026).
 * A Keep opens the gallery, and the gallery is a menu that hangs UPWARDS from the row Keep is in —
 * on a phone, straight over the note, which is the line above that row. The door was in the note:
 * drawn, pressable in a test, and under the menu for the four seconds it lasted then. So it is asked
 * for where a person's eyes are after the press: in the menu the Keep opened, and in the note
 * only once that menu is shut. happy-dom lays nothing out, so "covered" cannot be asked here;
 * which of the two it is inside can.
 */
describe('⬇ Keep → stamp it on a map', () => {
  const galleryButton = () => screen.getByRole('button', { name: /Gallery/ })
  const holding = () =>
    document.querySelector('.map-stamp[aria-pressed="true"]')?.getAttribute('title') ?? null
  /** where each door on the page is drawn: the gallery's menu, the note, or somewhere else */
  const doorsIn = () =>
    stampDoors().map((d) =>
      d.closest('.paint-gallery') ? 'menu' : d.closest('.paint-note') ? 'note' : 'elsewhere',
    )
  const keep = async (name: string) => {
    fireEvent.click(screen.getByRole('button', { name: '⬇ Keep' }))
    await named(name)
    await settle()
  }

  it('opens the map maker holding the picture that was kept, not whichever is newest', async () => {
    await inPaint('#paint', false)
    await keep('Tree')
    expect(noteSays()).toMatch(/^Kept “Tree”/)
    /* the Keep opens the gallery, as it always has */
    expect(galleryButton().getAttribute('aria-expanded')).toBe('true')
    expect(document.querySelector('.map-maker')).toBeNull()

    /* ⚠️ a picture kept in another window before the door is pressed. It is the newest now, and
       the newest is what a map maker handed nothing opens holding */
    act(() => {
      saveArt({ ...picture('Later'), strokes: [{ ...stroke, c: '#a00' }] })
    })
    expect(gallery().map((a) => a.name)).toEqual(['Later', 'Tree'])

    fireEvent.click(stampDoor()!)
    await settle()
    expect(document.querySelector('.map-maker')).not.toBeNull()
    expect(holding()).toBe('Tree')
    /* the gallery the Keep opened is put away, and the note went with the press */
    expect(galleryButton().getAttribute('aria-expanded')).toBe('false')
    expect(screen.queryByText(/Kept “Tree”/)).toBeNull()
  })

  it('leaves the door up for seven seconds, and has taken it away with its note by nine', async () => {
    await inPaint('#paint', false)
    /* ⚠️ only the two timers the note uses: React's own scheduling is left real */
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      fireEvent.click(screen.getByRole('button', { name: '⬇ Keep' }))
      await named('Tree')
      expect(doorsIn()).toEqual(['menu'])
      /* it was four seconds: long enough to read "Kept", not to find a button and press it */
      act(() => {
        vi.advanceTimersByTime(6900)
      })
      expect(doorsIn()).toEqual(['menu'])
      expect(noteSays()).toMatch(/^Kept “Tree”/)
      act(() => {
        vi.advanceTimersByTime(2100)
      })
      expect(stampDoors()).toEqual([])
      expect(screen.queryByText(/Kept “Tree”/)).toBeNull()
    } finally {
      vi.useRealTimers()
    }
  })

  it('draws the door once, in the menu the Keep opens, above the pictures', async () => {
    await inPaint('#paint', false)
    await keep('Tree')
    expect(doorsIn()).toEqual(['menu'])
    /* above the list, so the first thing in the menu and never scrolled out of it by a long
       gallery: the door comes before every kept picture's own row */
    const menu = document.querySelector('.paint-gallery')!
    const first = menu.querySelector('button')
    expect(first).toBe(stampDoor())
  })

  it('draws it in the note instead once that menu is shut, and it still opens the map maker', async () => {
    await inPaint('#paint', false)
    /* ⚠️ what the page is asked to bring into view: the menu's door, as the Keep draws it — a
       long gallery's menu reaches above the screen — and nothing when shutting the menu moves
       the door into the note, the line above the row that was pressed */
    const fetched: string[] = []
    vi.spyOn(Element.prototype, 'scrollIntoView').mockImplementation(function (this: Element) {
      fetched.push(this.closest('.paint-gallery') ? 'menu' : this.className)
    })
    await keep('Tree')
    expect(fetched).toEqual(['menu'])
    fireEvent.click(galleryButton())
    expect(galleryButton().getAttribute('aria-expanded')).toBe('false')
    expect(doorsIn()).toEqual(['note'])
    expect(fetched).toEqual(['menu'])
    /* and back, if the menu is opened again while the note is still up */
    fireEvent.click(galleryButton())
    expect(doorsIn()).toEqual(['menu'])
    fireEvent.click(galleryButton())

    fireEvent.click(stampDoor()!)
    await settle()
    expect(holding()).toBe('Tree')
  })

  it('opens holding the newest again the next time, when the map maker is opened by hand', async () => {
    await inPaint('#paint', false)
    await keep('Tree')
    act(() => {
      saveArt({ ...picture('Later'), strokes: [{ ...stroke, c: '#a00' }] })
    })
    fireEvent.click(stampDoor()!)
    await settle()
    fireEvent.click(screen.getByRole('button', { name: '✕ Close the map maker' }))
    await settle()
    fireEvent.click(screen.getByRole('button', { name: '🗺 Make a map' }))
    await settle()
    expect(holding()).toBe('Later')
  })

  it('offers nothing when the Keep was refused, in the note or in an open menu', async () => {
    for (let i = 0; i < 120; i++) saveArt(picture(`p${i}`))
    await inPaint('#paint', false)
    /* the menu already open, by hand: a refused Keep opens nothing, and must add nothing to one */
    fireEvent.click(galleryButton())
    expect(galleryButton().getAttribute('aria-expanded')).toBe('true')
    await keep('Tree')
    expect(noteSays()).toBe('Your gallery is full — delete a picture to make room for this one.')
    expect(stampDoors()).toEqual([])
    expect(document.querySelector('.map-maker')).toBeNull()
  })
})
