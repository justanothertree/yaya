// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'
import { PaintRoom } from './PaintRoom'
import { EMPTY_SIG } from '../draw/paintDraft'
import { paintSession, type PaintSession } from '../draw/session'
import { drawParty } from '../party/draw'
import type { Stroke } from '../draw/strokes'

/**
 * The minion guide and the page it opens over, with the real paint room mounted.
 *
 * All from the live playtest on build 177d306 (22 Dec 2026):
 *
 * - 🐾 Make a minion over a drawing took the drawing as the body without asking. It renamed the
 *   layer, opened on its second step, and its Save offers the picture's own name, which replaces
 *   the picture. It asks now, in the page, and until it is answered nothing has changed.
 * - ✕ Clear with the guide open closed the guide, and the pinned Save bar with it.
 * - The pinned Save bar is portalled to <body>, so it stayed on screen saying "Save minion" over
 *   the map maker.
 *
 * And from reading that change the next day (23 Dec 2026):
 *
 * - Undo after "Start fresh" brought the drawing back under a guide still waiting for a body,
 *   which took it without asking — the thing the question is for, one press later.
 * - ✕ Clear with the guide open said "Draw the body" to a room still in Frames, or Select.
 * - "Undo brings the drawing back" was said the same way about a drawing nobody had saved.
 * - The question opened behind the keyboard, and its answers dropped the focus on the page.
 *
 * What a person can see is asked of the page. What the room would SAVE — the layer names, and
 * what each layer acts like — is asked of paintSession, which is the copy Keep and Save minion
 * are made from; happy-dom does no layout, so nothing here can draw a stroke to look at instead.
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

/* the draft store, in memory, as MapMaker.account.test.tsx has it: happy-dom has no IndexedDB,
   and what is left of an unsaved drawing after "Start fresh" is one of the things asked here.
   Hoisted, because the room is imported at the top of this file and the mock is built then. */
const draftRows = vi.hoisted(() => new Map<string, unknown>())
vi.mock('../drafts/device', async () => {
  const { makeDrafts, memoryBackend } = await import('../drafts/drafts')
  return { drafts: makeDrafts(memoryBackend(draftRows), () => 'u1') }
})

const VISITOR = { financeOn: true, authed: false, suspended: false }
/* ⚠️ NOT INSIDE act(): with the guide on its parts step the preview is animating, and an async
   act waits for a queue that never empties — measured, every test that settled there timed out
   at 20s. A plain wait is what PaintRoom.errand.test.tsx uses for the same room. */
const settle = () => new Promise<void>((r) => setTimeout(r, 30))

const stroke: Stroke = { t: 'brush', c: '#222', a: 1, w: 0.03, p: [0.2, 0.2, 0.5, 0.5, 0.7, 0.3] }
const BLANK: PaintSession = { strokes: [], bg: null, hidden: [], layerNames: [] }
/** one line on the page, as a picture somebody was in the middle of */
const DRAWN: PaintSession = { ...BLANK, strokes: [stroke] }

/**
 * The room, holding `page`, reached by `hash`.
 *
 * ⚠️ `kept` IS A PICTURE THAT IS ALREADY SAVED SOMEWHERE — opened from the gallery, or handed over
 * by the Minions room to be edited. Without it the page is somebody's unsaved work, which is what
 * a session with strokes and no baseline is, and the question words itself differently for that.
 */
async function room(page: PaintSession, hash = '#paint', kept = false) {
  paintSession.keep(page, { saved: kept })
  window.location.hash = hash
  const view = render(<PaintRoom viewer={VISITOR} />)
  await settle()
  return view
}

const minionButton = () => screen.getByRole('button', { name: '🐾 Make a minion' })
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }))
/**
 * ✕ Clear, and yes to what it asks.
 *
 * ⚠️ AND THEN THE PAGE BEING KEPT AGAIN. Clear forgets the session and the room writes the emptied one
 * after the next paint, which a busy machine can put past `settle`: read in between, it is null (the
 * push gate, 30 Dec 2026).
 */
const clearIt = async () => {
  press('✕ Clear')
  press('Clear it')
  await settle()
  await vi.waitFor(() => expect(paintSession.restore()).not.toBeNull(), { timeout: 5000 })
}
const pressed = (name: string) =>
  screen.getByRole('button', { name }).getAttribute('aria-pressed') === 'true'
const question = () => screen.queryByRole('group', { name: 'Make a minion' })
const saveBar = () => screen.queryByRole('region', { name: 'Save your minion' })
const undo = () => screen.getByRole('button', { name: '↶ Undo' }) as HTMLButtonElement
const redo = () => screen.getByRole('button', { name: '↷ Redo' }) as HTMLButtonElement
/** the guide's two first steps, by the words it puts at the top of each */
const atBody = () => screen.queryByText('1 · Draw the body.')
const atPick = () => screen.queryByText('Add a part that moves.')

/**
 * A friend in the call, as the room hears one.
 *
 * ⚠️ THROUGH THE HANDLERS THE ROOM GAVE THE PARTY, which is the door a friend's Clear and a
 * friend's stroke really come in by. It is also the one way a NEW stroke reaches the page here:
 * happy-dom does no layout, so nothing can be drawn with a pointer.
 */
let clearHandler: MockInstance<typeof drawParty.setClearHandler>
let strokeHandler: MockInstance<typeof drawParty.setHandler>
const friendClears = () =>
  act(() => {
    const heard = clearHandler.mock.calls.map(([fn]) => fn).filter((fn) => fn !== null)
    heard.at(-1)!()
  })
const friendDraws = (s: Stroke) =>
  act(() => {
    const heard = strokeHandler.mock.calls.map(([fn]) => fn).filter((fn) => fn !== null)
    heard.at(-1)!(s, 'friend')
  })

beforeEach(() => {
  clearHandler = vi.spyOn(drawParty, 'setClearHandler')
  strokeHandler = vi.spyOn(drawParty, 'setHandler')
})
afterEach(async () => {
  cleanup()
  /* leaving the room writes its draft on the way out; let that land before the store is emptied,
     or the next test arrives to an unsaved drawing being offered back */
  await settle()
  draftRows.clear()
  vi.restoreAllMocks()
  drawParty.setOn(false)
  paintSession.keep(BLANK)
  /* a picture that arrived kept leaves its baseline behind in the session module */
  paintSession.setBaseline(EMPTY_SIG)
  localStorage.clear()
  window.location.hash = ''
})

describe('🐾 Make a minion with a drawing already on the page', () => {
  it('asks, and until it is answered nothing has been taken over', async () => {
    await room(DRAWN)
    press('🐾 Make a minion')

    const q = question()!
    expect(
      within(q)
        .getAllByRole('button')
        .map((b) => b.textContent),
    ).toEqual(['Keep drawing', 'Start fresh'])
    /* not the guide yet: neither of its steps, and no Save to press */
    expect([atBody(), atPick(), saveBar()]).toEqual([null, null, null])
    /* and the drawing is as it was: its layer still has no name, and there is nothing to undo */
    expect(screen.getByText('1 stroke')).toBeTruthy()
    expect(screen.queryByTitle('Delete body')).toBeNull()
    expect(paintSession.restore()?.layerNames).toEqual([])
    expect(undo().disabled).toBe(true)
  })

  it('"Keep drawing" makes the drawing the body and opens the guide on its parts', async () => {
    await room(DRAWN)
    press('🐾 Make a minion')
    press('Keep drawing')

    expect(question()).toBeNull()
    expect(atPick()).not.toBeNull()
    expect(screen.getByText('1 stroke')).toBeTruthy()
    expect(screen.getByTitle('Delete body')).toBeTruthy()
    expect(saveBar()).not.toBeNull()
  })

  it('"Start fresh" empties the page and opens the guide on the body', async () => {
    await room(DRAWN)
    press('🐾 Make a minion')
    press('Start fresh')

    expect(question()).toBeNull()
    expect(atBody()).not.toBeNull()
    expect(screen.getByText('0 strokes')).toBeTruthy()
    expect(minionButton().getAttribute('aria-expanded')).toBe('true')
  })

  /* ⚠️ THE LINE UNDER THE BUTTONS IS A PROMISE, so it is kept here: "Undo brings the drawing
     back". A creature opened to be edited is a drawing too, and what its layers act like is part
     of it — every field of the fixture is something other than its default, so a field Undo
     forgot would show. Opened as a kept creature, which is who that line is said to; an unsaved
     one is told more, further down. */
  it('and Undo brings the whole drawing back, as the line under the buttons says', async () => {
    const creature: PaintSession = {
      strokes: [stroke, { ...stroke, l: 1 }],
      bg: '#fafafa',
      hidden: [],
      layerNames: ['torso', 'flag'],
      name: 'Sunset',
      fps: 12,
      hits: { arm: 'jab' },
      acts: { 1: 'wing' },
      poses: { 2: 'hit' },
      spells: { 1: 'bolt' },
    }
    await room(creature, '#paint', true)
    press('🐾 Make a minion')
    expect(within(question()!).getByText('Undo brings the drawing back.')).toBeTruthy()
    press('Start fresh')
    expect(screen.getByText('0 strokes')).toBeTruthy()

    fireEvent.click(undo())
    await settle()

    expect(screen.getByText('2 strokes')).toBeTruthy()
    const back = paintSession.restore()!
    expect({
      strokes: back.strokes.length,
      bg: back.bg,
      layerNames: back.layerNames,
      name: back.name,
      fps: back.fps,
      hits: back.hits,
      acts: back.acts,
      poses: back.poses,
      spells: back.spells,
    }).toEqual({
      strokes: 2,
      bg: '#fafafa',
      layerNames: ['torso', 'flag'],
      name: 'Sunset',
      fps: 12,
      hits: { arm: 'jab' },
      acts: { 1: 'wing' },
      poses: { 2: 'hit' },
      spells: { 1: 'bolt' },
    })
  })

  /**
   * ⚠️ AND IT COMES BACK TO THE QUESTION, NOT TO A GUIDE THAT TAKES IT. "Start fresh" leaves the
   * guide on "Draw the body", and that step is done the moment its layer has a stroke on it — so
   * the drawing Undo returned was taken as the body on the spot: layer named, guide on its parts,
   * Save offering the picture's own name, Redo emptied by the naming. The takeover the question
   * is there to stop, one press after answering it.
   *
   * ⚠️ THE LAYER HAS NO NAME HERE, AND THAT IS THE WHOLE FIXTURE. The test above could never see
   * this: its layers are already called something, and naming a named layer does nothing.
   *
   * By every door that empties the page while the question is up: its own button, ✕ Clear, and
   * a friend's Clear arriving from the call.
   */
  it.each([
    ['"Start fresh"', () => press('Start fresh')],
    ['✕ Clear', clearIt],
    ["a friend's Clear", () => friendClears()],
  ])('Undo after %s asks again, and nothing has taken the drawing', async (_door, empty) => {
    await room({ ...DRAWN, name: 'Sunset' })
    press('🐾 Make a minion')
    await empty()
    expect([screen.queryByText('0 strokes') !== null, atBody() !== null]).toEqual([true, true])

    fireEvent.click(undo())
    await settle()

    expect(screen.getByText('1 stroke')).toBeTruthy()
    /* asked about, as a drawing found on the page is */
    expect(question()).not.toBeNull()
    expect([atBody(), atPick(), saveBar()]).toEqual([null, null, null])
    /* its layer is still nobody's body */
    expect(screen.queryByTitle('Delete body')).toBeNull()
    expect(paintSession.restore()?.layerNames).toEqual([])
    /* and the way forward is still there: Redo is the empty page and the body step again */
    expect(redo().disabled).toBe(false)

    fireEvent.click(redo())
    await settle()
    expect(question()).toBeNull()
    expect(atBody()).not.toBeNull()
    expect(screen.getByText('0 strokes')).toBeTruthy()
  })

  /* ⚠️ ✕ Clear's own question names the audience while people are drawing together, because the
     answer changes what it does. Start fresh is the same clear, so its line says the same thing —
     and does not promise an Undo that only brings the page back for one of them. */
  it('says whose page Start fresh clears while people are drawing together', async () => {
    await room(DRAWN)
    drawParty.setOn(true)
    press('🐾 Make a minion')

    const q = within(question()!)
    expect(q.getByText('Start fresh clears the page for everyone drawing.')).toBeTruthy()
    expect(q.queryByText('Undo brings the drawing back.')).toBeNull()
  })

  it('pressing the button again closes the question and leaves everything alone', async () => {
    await room(DRAWN)
    press('🐾 Make a minion')
    expect(minionButton().getAttribute('aria-expanded')).toBe('true')
    press('🐾 Make a minion')

    expect([question(), atBody(), atPick()]).toEqual([null, null, null])
    expect(minionButton().getAttribute('aria-expanded')).toBe('false')
    expect(screen.getByText('1 stroke')).toBeTruthy()
    expect(undo().disabled).toBe(true)
  })

  it('is asked of somebody sent here by the address bar too', async () => {
    await room(DRAWN, '#paint?make=minion')
    expect(question()).not.toBeNull()
    expect([atPick(), saveBar()]).toEqual([null, null])
    expect(paintSession.restore()?.layerNames).toEqual([])
  })

  it('comes into view the way the guide does', async () => {
    const brought: Element[] = []
    const was = Element.prototype.scrollIntoView
    Element.prototype.scrollIntoView = function (this: Element) {
      brought.push(this)
    }
    try {
      await room(DRAWN)
      press('🐾 Make a minion')
      await settle()
      expect(brought).toEqual([question()])
      /* and the guide that replaces it is brought into view in its turn */
      press('Keep drawing')
      await settle()
      expect(brought.at(-1)).toBe(atPick()!.parentElement)
      expect(brought).toHaveLength(2)
    } finally {
      Element.prototype.scrollIntoView = was
    }
  })
})

/**
 * ⚠️ "START FRESH" IS ONE PRESS, AND UNDO IS ALL THAT STANDS BEHIND IT. ✕ Clear asks first; this
 * does not. Undo is the room's own history, which lasts as long as the visit does — so what the
 * line under the buttons promises depends on whether the drawing exists anywhere else.
 */
describe('what "Start fresh" costs, said before it is pressed', () => {
  const line = () =>
    document.getElementById(question()!.getAttribute('aria-describedby')!.split(' ')[1])
  const UNSAVED = 'This drawing is not saved. Undo brings it back until you leave Paint.'
  /** how a phone leaves a page, and so when the room writes its draft without waiting to settle */
  const pageHides = async () => {
    window.dispatchEvent(new Event('pagehide'))
    await settle()
  }
  const draftKept = () => [...draftRows.keys()].some((k) => k.startsWith('paint|'))

  it('a drawing that is kept somewhere is told Undo brings it back', async () => {
    await room(DRAWN, '#paint', true)
    press('🐾 Make a minion')
    expect(line()?.textContent).toBe('Undo brings the drawing back.')
  })

  it('an unsaved drawing is told that it is not saved, and how long Undo lasts', async () => {
    await room(DRAWN)
    press('🐾 Make a minion')
    expect(line()?.textContent).toBe(UNSAVED)
  })

  /* ⚠️ AND BOTH HALVES OF THAT LINE ARE TRUE, which is the only reason to print it. The drawing
     starts with a draft on this device — the room's net for unsaved work — so this is not a page
     that never had one. After "Start fresh" the draft is gone with the page; Undo still has the
     drawing; and leaving Paint and coming back finds an empty page, nothing to undo, and nothing
     offered back. If a later change keeps the draft, this goes red and the line wants rewording. */
  it('which is what happens: Undo has it until the room is left, and nothing has it after', async () => {
    const view = await room(DRAWN)
    await pageHides()
    expect(draftKept()).toBe(true)

    press('🐾 Make a minion')
    press('Start fresh')
    await pageHides()
    expect(draftKept()).toBe(false)
    expect(undo().disabled).toBe(false)

    view.unmount()
    await settle()
    render(<PaintRoom viewer={VISITOR} />)
    await settle()

    expect(screen.getByText('0 strokes')).toBeTruthy()
    expect(undo().disabled).toBe(true)
    expect(screen.queryByRole('group', { name: 'Unsaved work' })).toBeNull()
  })
})

/**
 * ⚠️ THE QUESTION OPENS ABOVE THE BUTTON THAT OPENED IT, so in the order a keyboard walks the
 * page it is behind the focus — and each answer takes itself off the page when pressed.
 */
describe('the keyboard, when the guide asks', () => {
  it('is put on the question, which says what it is asking', async () => {
    await room(DRAWN, '#paint', true)
    minionButton().focus()
    press('🐾 Make a minion')
    await settle()

    const q = question()!
    expect(document.activeElement).toBe(q)
    /* ⚠️ asked of the attribute as well, because this DOM will focus anything it is told to and a
       browser will not: a box with no tabindex cannot take the keyboard there. -1 is "by the
       page, and not a stop on the way through with Tab". */
    expect(q.getAttribute('tabindex')).toBe('-1')
    /* the two lines in the box are what a screen reader is given along with its name */
    const said = q
      .getAttribute('aria-describedby')!
      .split(' ')
      .map((id) => document.getElementById(id)?.textContent)
    expect(said).toEqual(['There is a drawing on this page.', 'Undo brings the drawing back.'])
  })

  it('and for somebody sent here by the address bar, who asked for the guide the same way', async () => {
    await room(DRAWN, '#paint?make=minion')
    expect(document.activeElement).toBe(question())
  })

  /* on the box and not on an answer: Enter repeats while it is held, and the press that opened
     the question must not be able to answer it */
  it('is not put on either answer', async () => {
    await room(DRAWN)
    press('🐾 Make a minion')
    await settle()
    expect(within(question()!).getAllByRole('button')).not.toContain(document.activeElement)
  })

  it.each(['Keep drawing', 'Start fresh'])(
    'goes back to 🐾 Make a minion after "%s"',
    async (answer) => {
      await room(DRAWN)
      press('🐾 Make a minion')
      await settle()
      const button = screen.getByRole('button', { name: answer })
      button.focus()
      fireEvent.click(button)
      await settle()

      expect(question()).toBeNull()
      expect(document.activeElement).toBe(minionButton())
    },
  )

  it('stays where it is for somebody who answered with ✕ Clear', async () => {
    await room(DRAWN)
    press('🐾 Make a minion')
    await settle()
    const clear = screen.getByRole('button', { name: '✕ Clear' })
    clear.focus()
    await clearIt()

    expect(question()).toBeNull()
    expect(document.activeElement).toBe(clear)
  })

  /* ⚠️ UNDO CAN BRING THE QUESTION BACK, and Undo is the button pressed again and again: the
     keyboard stays on it, or the second press would be a press on nothing */
  it('stays on Undo when it is Undo that brings the question back', async () => {
    await room(DRAWN)
    press('🐾 Make a minion')
    press('Start fresh')
    await settle()
    undo().focus()
    fireEvent.click(undo())
    await settle()

    expect(question()).not.toBeNull()
    expect(document.activeElement).toBe(undo())
  })

  it('and is left alone when the guide opens without asking', async () => {
    await room(BLANK)
    minionButton().focus()
    press('🐾 Make a minion')
    await settle()
    expect(atBody()).not.toBeNull()
    expect(document.activeElement).toBe(minionButton())
  })
})

describe('🐾 Make a minion on an empty page', () => {
  it('goes straight to the body, with nothing to ask about', async () => {
    await room(BLANK)
    press('🐾 Make a minion')
    expect(question()).toBeNull()
    expect(atBody()).not.toBeNull()
  })

  it('and so does the address bar', async () => {
    await room(BLANK, '#paint?make=minion')
    expect(question()).toBeNull()
    expect(atBody()).not.toBeNull()
  })
})

describe('✕ Clear', () => {
  it('with the guide open keeps you in it, back at the body, Save still pinned', async () => {
    await room(DRAWN)
    press('🐾 Make a minion')
    press('Keep drawing')
    expect(atPick()).not.toBeNull()

    await clearIt()

    expect(atBody()).not.toBeNull()
    expect(atPick()).toBeNull()
    expect(minionButton().getAttribute('aria-expanded')).toBe('true')
    expect(screen.getByText('0 strokes')).toBeTruthy()
    expect(saveBar()).not.toBeNull()
  })

  /**
   * ⚠️ A POSE IS A NAME FOR A FRAME, AND THE FRAMES HAVE GONE. Left behind with the guide closed, "down"
   * landed on the first frame of the next thing drawn. "Acts like" and the spell choice do stay when
   * the guide is closed, so those two are how the two rows differ.
   */
  it.each([
    ['open', undefined],
    ['closed', { acts: { 0: 'wing' }, spells: { 0: 'bolt' } }],
  ])(
    'with the guide %s takes the names of the frames, and Undo has them back',
    async (how, stays) => {
      const kept = {
        poses: { 0: 'down', 2: 'hurt' },
        acts: { 0: 'wing' },
        spells: { 0: 'bolt' },
        holds: { 1: 4 },
      }
      const held = () => {
        const { poses, acts, spells, holds } = paintSession.restore()!
        return { poses, acts, spells, holds }
      }
      const frames = [0, 1, 2].map((f) => ({ ...stroke, f }))
      await room({ ...DRAWN, strokes: frames, layerNames: ['body'], ...kept })
      if (how === 'open') {
        press('🐾 Make a minion')
        press('Keep drawing')
      }
      const cleared = { poses: undefined, acts: undefined, spells: undefined, holds: undefined }

      await clearIt()
      expect(held()).toEqual({ ...cleared, ...stays })
      fireEvent.click(undo())
      await settle()
      expect(held()).toEqual(kept)
      fireEvent.click(redo())
      await settle()
      expect(held()).toEqual({ ...cleared, ...stays })
    },
  )

  /* ⚠️ THE SAME CLEAR, SO THE SAME NAMES GO: a friend who clears the page takes yours, and a frame's
     name is not something the room sends, so they cannot give it back. Your own Undo does. */
  it("a friend's takes the names of your frames too, and your Undo has them back", async () => {
    const poses = { 0: 'down' }
    await room({ ...DRAWN, poses })
    friendClears()
    await settle()
    expect([paintSession.restore()!.strokes, paintSession.restore()!.poses]).toEqual([
      [],
      undefined,
    ])

    fireEvent.click(undo())
    await settle()
    expect([paintSession.restore()!.strokes, paintSession.restore()!.poses]).toEqual([
      [stroke],
      poses,
    ])
  })

  /* ⚠️ THE NEXT THING THEY SAY CAN ARRIVE BEFORE THIS HAS BEEN DRAWN, and it is worked out from the page
     in hand rather than the last render — so what Clear took has to be gone from there as well. */
  it("a friend's, with a new layer right behind it, does not put the names back", async () => {
    const layered = vi.spyOn(drawParty, 'setLayerHandler')
    await room({ ...DRAWN, poses: { 0: 'down' }, holds: { 0: 3 } })
    const heard = <T,>(calls: [T][]) => calls.map(([fn]) => fn).filter((fn) => fn !== null)
    act(() => {
      heard(clearHandler.mock.calls).at(-1)!()
      heard(layered.mock.calls).at(-1)!({ k: 'add', name: 'theirs' })
    })
    await settle()
    const page = paintSession.restore()!
    expect([page.layerNames.at(-1), page.poses, page.holds]).toEqual([
      'theirs',
      undefined,
      undefined,
    ])
  })

  /* ⚠️ "Acts like" and the spell choice are kept by layer NUMBER and a pose by frame, so anything
     left behind lands on whatever the next creature draws in the same slot. Asked of the session
     because that is what the next Save is made from. */
  it('with the guide open takes what the guide held about the old creature', async () => {
    await room({
      ...DRAWN,
      hits: { arm: 'jab' },
      acts: { 0: 'wing' },
      poses: { 2: 'hit' },
      spells: { 0: 'bolt' },
    })
    press('🐾 Make a minion')
    press('Keep drawing')
    /* the guide is showing it: this layer acts like a wing */
    expect((screen.getByRole('combobox', { name: /acts like/ }) as HTMLSelectElement).value).toBe(
      'wing',
    )

    await clearIt()
    await settle()

    const left = paintSession.restore()!
    expect([left.hits, left.acts, left.poses, left.spells]).toEqual([
      undefined,
      undefined,
      undefined,
      undefined,
    ])
  })

  it('with the guide open is undone whole: the creature, not only its lines', async () => {
    await room({ ...DRAWN, acts: { 0: 'wing' } })
    press('🐾 Make a minion')
    press('Keep drawing')
    await clearIt()
    fireEvent.click(undo())
    await settle()

    expect(screen.getByText('1 stroke')).toBeTruthy()
    expect((screen.getByRole('combobox', { name: /acts like/ }) as HTMLSelectElement).value).toBe(
      'wing',
    )
    /* and the guide is where it was with that creature: it was already the guide's, so it is
       not asked about a second time */
    expect(atPick()).not.toBeNull()
    expect([question(), atBody()]).toEqual([null, null])
  })

  /* ⚠️ THE STEP THAT WAITS ON A LAYER NEEDS THE ROOM ON THAT LAYER. Clear puts the room on layer
     1 of 1; coming back to "Draw the wing." while still drawing on the body would put the wing's
     lines on the body and leave the guide waiting for ever. */
  it('in the middle of a part, then Undo: back on that part and on its layer', async () => {
    await room(DRAWN)
    press('🐾 Make a minion')
    press('Keep drawing')
    press('wing')
    expect(screen.getByText('Draw the wing.')).toBeTruthy()

    await clearIt()
    expect(atBody()).not.toBeNull()
    fireEvent.click(undo())
    await settle()

    expect(screen.getByText('Draw the wing.')).toBeTruthy()
    expect(screen.getByTitle('Draw on wing').getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByTitle('Draw on body').getAttribute('aria-pressed')).toBe('false')
  })

  /* ⚠️ WHETHER THE GUIDE IS OPEN IS THE PERSON'S. Undo moves a guide that is up; it does not
     bring back one they closed, and (the test after) does not close one they opened. */
  it('then closing the guide, then Undo: the creature is back and the guide stays closed', async () => {
    await room(DRAWN)
    press('🐾 Make a minion')
    press('Keep drawing')
    await clearIt()
    press('🐾 Make a minion')
    expect(minionButton().getAttribute('aria-expanded')).toBe('false')

    fireEvent.click(undo())
    await settle()

    expect(screen.getByText('1 stroke')).toBeTruthy()
    expect([question(), atBody(), atPick(), saveBar()]).toEqual([null, null, null, null])
    expect(minionButton().getAttribute('aria-expanded')).toBe('false')
  })

  it('with the guide closed, then the guide opened on the empty page, then Undo: asked', async () => {
    await room({ ...DRAWN, name: 'Sunset' })
    await clearIt()
    press('🐾 Make a minion')
    expect(atBody()).not.toBeNull()

    fireEvent.click(undo())
    await settle()

    expect(screen.getByText('1 stroke')).toBeTruthy()
    expect(question()).not.toBeNull()
    expect([atBody(), atPick(), saveBar()]).toEqual([null, null, null])
    expect(paintSession.restore()?.layerNames).toEqual([])
  })

  /* ⚠️ AND THE OTHER WAY: a question whose drawing Redo has just taken away again has nothing
     left to ask about, so it gives way to the step an empty page always gets. */
  it('redone while the question is up: the page is empty again, so the body step', async () => {
    await room(DRAWN)
    await clearIt()
    fireEvent.click(undo())
    await settle()
    press('🐾 Make a minion')
    expect(question()).not.toBeNull()

    fireEvent.click(redo())
    await settle()

    expect(screen.getByText('0 strokes')).toBeTruthy()
    expect(question()).toBeNull()
    expect(atBody()).not.toBeNull()
  })

  /* ⚠️ "DRAW THE BODY" IS AN INSTRUCTION, SO THE ROOM HAS TO BE ABLE TO FOLLOW IT. The guide
     leaves Frames and Select when it opens, and both can be turned back on under it — posing a
     creature is done in Frames. Cleared from there, the body went onto frame 3 of an animation
     that no longer existed, or a drag across the paper drew a selection box. */
  it('with the guide open leaves the room ready to draw the body', async () => {
    const still = { ...stroke, f: 0 }
    await room({ ...DRAWN, strokes: [stroke, still, { ...still, f: 1 }] })
    press('🐾 Make a minion')
    press('Keep drawing')
    /* Text first: choosing a tool leaves Select, so the order somebody could really be in */
    fireEvent.click(screen.getByTitle('Every brush'))
    fireEvent.click(screen.getAllByRole('button', { name: 'Text' })[0])
    press('🎬 Frames')
    press('⬚ Select')
    expect([pressed('Text'), pressed('🎬 Frames'), pressed('⬚ Select')]).toEqual([true, true, true])

    await clearIt()

    expect(atBody()).not.toBeNull()
    /* every brush, to see which one is held: the belt above it is only the last five used */
    fireEvent.click(screen.getByTitle('Every brush'))
    const held = (name: string) =>
      screen.getAllByRole('button', { name }).some((b) => b.getAttribute('aria-pressed') === 'true')
    expect({
      text: held('Text'),
      brush: held('Brush'),
      frames: pressed('🎬 Frames'),
      select: pressed('⬚ Select'),
    }).toEqual({ text: false, brush: true, frames: false, select: false })
  })

  /* ⚠️ A FRIEND'S CLEAR IS THE SAME CLEAR, and it can arrive while the creature is being walked
     around: left alone, the field stayed up over a drawing that was no longer there. */
  it("a friend's, while the minion is walked around: the field goes with the creature", async () => {
    await room(DRAWN)
    press('🐾 Make a minion')
    press('Keep drawing')
    press('▶ Walk it around')
    expect(screen.queryByRole('button', { name: 'Done' })).not.toBeNull()

    friendClears()

    expect(screen.queryByRole('button', { name: 'Done' })).toBeNull()
    expect(atBody()).not.toBeNull()
    expect(saveBar()).not.toBeNull()
  })

  /* ⚠️ ASKED WITH THE NEXT CREATURE ON THE PAGE, because that is where a swing left behind would
     show: the field under the new one, still drawing the old one's reach. */
  it('with the guide open forgets the swing the old creature was being shown', async () => {
    const shown = () => screen.queryByText(/this is where it reaches/)
    await room(DRAWN)
    press('🐾 Make a minion')
    press('Keep drawing')
    fireEvent.click(
      within(screen.getByRole('group', { name: 'Your moves' })).getAllByRole('button')[0],
    )
    expect(shown()).not.toBeNull()

    await clearIt()
    friendDraws({ ...stroke, id: 'friend:1' })
    await settle()

    expect(atPick()).not.toBeNull()
    expect(shown()).toBeNull()
  })

  it('while the question is up answers it: an empty page, and the guide on the body', async () => {
    await room(DRAWN)
    press('🐾 Make a minion')
    await clearIt()

    expect(question()).toBeNull()
    expect(atBody()).not.toBeNull()
    expect(screen.getByText('0 strokes')).toBeTruthy()
  })

  it('with the guide closed leaves it closed', async () => {
    await room(DRAWN)
    await clearIt()

    expect(screen.getByText('0 strokes')).toBeTruthy()
    expect([question(), atBody(), atPick(), saveBar()]).toEqual([null, null, null, null])
    expect(minionButton().getAttribute('aria-expanded')).toBe('false')
  })
})

describe('the pinned ✓ Save minion bar', () => {
  const guideOpen = async () => {
    const view = await room(DRAWN, '#paint?make=minion')
    press('Keep drawing')
    return view.container.querySelector('.paint-wrap')!
  }
  /** the bar, and the room under the last row that only exists for it */
  const pinned = (wrap: Element) => [saveBar() !== null, wrap.classList.contains('has-savebar')]

  it('steps aside for the map maker and comes back with the board', async () => {
    const wrap = await guideOpen()
    expect(pinned(wrap)).toEqual([true, true])

    press('🗺 Make a map')
    await settle()
    expect(pinned(wrap)).toEqual([false, false])

    press('✕ Close the map maker')
    await settle()
    expect(pinned(wrap)).toEqual([true, true])
    /* and the guide is where it was left */
    expect(atPick()).not.toBeNull()
  })

  it('steps aside for the morph studio too', async () => {
    const wrap = await guideOpen()
    press('〰 Morph')
    expect(pinned(wrap)).toEqual([false, false])

    press('← Back to drawing')
    await settle()
    expect(pinned(wrap)).toEqual([true, true])
  })

  it('and for the field the minion is walked around in', async () => {
    const wrap = await guideOpen()
    press('▶ Walk it around')
    expect(pinned(wrap)).toEqual([false, false])
    /* ⚠️ and the guide is still on the page beside that field, with its own Save in it — the one
       the stylesheet hides only in a room that has the bar (scripts/map-maker-css.test.mjs). So
       with the bar away there is still a Save to press, and not none. */
    expect(wrap.querySelector('.paint-pet-guide .paint-pet-done')?.textContent).toBe(
      '✓ Save minion',
    )

    press('Done')
    await settle()
    expect(pinned(wrap)).toEqual([true, true])
  })
})
