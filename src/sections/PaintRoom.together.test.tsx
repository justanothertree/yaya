// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { gallery, removeArt, saveArt } from '../draw/gallery'
import { packPaintDraft, readPaintDraft } from '../draw/paintDraft'
import { paintSession, type PaintSession } from '../draw/session'
import { packKept, readDrawing, type Drawing, type Stroke } from '../draw/strokes'
import { drawParty } from '../party/draw'
import { together } from '../party/together'
import { devCall, type PartyEnvelope } from '../voice/voiceSession'

/**
 * Turning Draw together on, in the paint room itself, with a friend in the call.
 *
 * ⚠️ JOINING A FRIEND'S DRAWING RUNS TWICE, ONCE FOR EACH SWITCH. The room has its own button and the
 * call has one for everything, and only the call's used to ask for the picture a friend already had.
 * What the messages do between two people is asked in src/party/draw.test.ts; this asks what the room
 * sends when a switch is pressed, and what ends up on its page.
 *
 * The call is the dev call's (devCall), which fills in a real one and needs no microphone. Ann is
 * this file: what the room sends her is in `sent`, and `says` is her answering.
 */

/* the draft store, in memory: happy-dom has no IndexedDB */
const draftRows = vi.hoisted(() => new Map<string, unknown>())
vi.mock('../drafts/device', async () => {
  const { makeDrafts, memoryBackend } = await import('../drafts/drafts')
  return { drafts: makeDrafts(memoryBackend(draftRows), () => 'u1') }
})
/* the map maker asks on mount whether anybody is signed in, and a test has no Supabase to ask */
vi.mock('../finance/client', () => ({
  getSupabaseClient: () => ({
    rpc: () => Promise.resolve({ data: [], error: null }),
    auth: { getSession: () => Promise.resolve({ data: { session: null }, error: null }) },
  }),
  getSupabaseClientOrNull: () => null,
}))

const { PaintRoom } = await import('./PaintRoom')

const VISITOR = { financeOn: true, authed: false, suspended: false }
const settle = () => act(() => new Promise<void>((r) => setTimeout(r, 30)))
/* a board a thousand pixels each way, so a press at 150 is at 0.15 of the paper */
const BOARD = { left: 0, top: 0, width: 1000, height: 1000, right: 1000, bottom: 1000, x: 0, y: 0 }

const RED = '#aa1111'
const GREEN = '#11aa11'
const BLUE = '#1111aa'
const GOLD = '#aaaa11'
const line = (c: string, over: Partial<Stroke> = {}) =>
  ({ t: 'brush', c, a: 0.8, w: 0.02, p: [0.1, 0.1, 0.3, 0.3], ...over }) as Stroke

let sent: Record<string, unknown>[] = []
let hear: (payload: unknown) => void = () => {}
let hangUp = () => {}
/** the number on the room's last ask, which Ann's answer says back */
let lastAsk: unknown
const asked = () => sent.filter((b) => b.want === 1).length

/** something a friend in the call says to the room */
const says = async (body: object, from = 'ann', name = 'Ann') => {
  act(() => hear({ from, name, kind: 'art', body } satisfies PartyEnvelope))
  await settle()
}
/** one red line on a page that says nothing else */
const PLAIN: Drawing = { v: 1, name: 'x', ratio: 1, bg: null, strokes: [line(RED)] }
/** a page of hers, as she sends it to somebody who has asked */
const answer = (d: Drawing, ids: (string | null)[], hid: number[] = []) => ({
  pic: JSON.stringify(packKept(d)),
  i: 0,
  of: 1,
  ids,
  hid,
  q: { bo: lastAsk },
  h: 1e12,
})
/** Ann's answer: a red line and a green one on a layer called hat, as a room packs its own page */
const picture = () => {
  const d: Drawing = {
    v: 1,
    name: 'x',
    ratio: 1,
    bg: '#abcdef',
    layers: ['', 'hat'],
    strokes: [line(RED), line(GREEN, { l: 1 })],
  }
  return answer(d, ['me:1', 'me:2'], [1])
}

beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(BOARD as DOMRect)
  /* the guide's creature moves for as long as it is up, and happy-dom leaves no time between frames */
  vi.spyOn(window, 'requestAnimationFrame').mockImplementation(
    (cb) => setTimeout(() => cb(performance.now()), 16) as unknown as number,
  )
  vi.spyOn(window, 'cancelAnimationFrame').mockImplementation((id) => clearTimeout(id))
  sent = []
  draftRows.clear()
  hangUp = devCall({ id: 'bo', name: 'Bo' }, 'dm', {
    send: (m) => {
      const body = m.body as Record<string, unknown>
      sent.push(body)
      if (body.want === 1) lastAsk = body.q
    },
    listen: (fn) => {
      hear = fn
      return () => {}
    },
    roster: (fn) => {
      fn([{ id: 'ann', name: 'Ann' }])
      return () => {}
    },
  })
})
afterEach(() => {
  act(() => {
    together.setOn(false)
    drawParty.setOn(false)
  })
  cleanup()
  act(() => hangUp())
  vi.restoreAllMocks()
  for (const a of gallery()) removeArt(a.id)
  paintSession.keep({ strokes: [], bg: null, hidden: [], layerNames: [] })
})

async function open(page: Partial<PaintSession> = {}) {
  paintSession.keep({ strokes: [], bg: null, hidden: [], layerNames: [], ...page })
  const room = render(<PaintRoom viewer={VISITOR} />)
  await settle()
  return room
}
const button = () => screen.getByRole('button', { name: 'Draw together' })
const undo = () => screen.getByRole<HTMLButtonElement>('button', { name: '↶ Undo' })
/** a line drawn by hand, corner to corner from `x` */
const draws = async (x: number) => {
  const paper = document.querySelector('.paint-canvas')!
  const at = (v: number) => ({ clientX: v, clientY: v, pointerId: 1 })
  fireEvent.pointerDown(paper, at(x))
  fireEvent.pointerMove(paper, at(x + 100))
  fireEvent.pointerUp(paper, at(x + 200))
  await settle()
}
const page = () => paintSession.restore()!
const colours = () => page().strokes.map((s) => s.c)
/** the drawing in the draft there is now */
const row = () =>
  readPaintDraft((draftRows.get('paint|u1') as { body: unknown } | undefined)?.body)?.session
/** and the ones on a guide layer, which are not in the picture */
const pageLines = () => [...page().strokes, ...(page().guide?.strokes ?? [])]
/** what would be offered back after a reload */
const kept = () => {
  const row = draftRows.get('paint|u1') as { body: unknown } | undefined
  return readPaintDraft(row?.body)?.session.strokes.map((s) => s.c)
}

const SWITCHES: [string, () => void][] = [
  ['the room’s Draw together button', () => void fireEvent.click(button())],
  ['the call’s switch for everything', () => together.setOn(true)],
]

describe.each(SWITCHES)('a friend is already drawing, and you press %s', (_, press) => {
  const on = async () => {
    act(press)
    await settle()
    expect(button().getAttribute('aria-pressed')).toBe('true')
  }

  it('a blank page asks once, and their picture is on it', async () => {
    await open()
    expect(asked()).toBe(0)
    await on()
    expect(asked()).toBe(1)
    await says(picture())
    expect(page()).toMatchObject({ bg: '#abcdef', hidden: [1], layerNames: ['', 'hat'] })
    expect(colours()).toEqual([RED, GREEN])
    /* ⚠️ you have done nothing, so there is nothing of yours to undo: one press used to take the
       picture off, and tell Ann her guide sketch was not a guide */
    expect(undo().disabled).toBe(true)
    /* and the line Ann had drawn before you came is one she can take back */
    await says({ undo: 1 })
    expect(colours()).toEqual([GREEN])
  })

  it('a page with nothing on it but a hidden layer is blank too', async () => {
    await open({ hidden: [0], layerNames: ['body'] })
    await on()
    expect(asked()).toBe(1)
  })

  it.each([
    ['a line', { strokes: [line(BLUE)] }],
    ['a guide sketch', { strokes: [], guide: { layers: [0], names: [''], strokes: [line(BLUE)] } }],
    ['a paper colour', { bg: '#123456' }],
  ] as [string, Partial<PaintSession>][])(
    'a page with %s on it asks for nothing and stays as it is',
    async (_what, yours) => {
      await open(yours)
      const before = page()
      await on()
      await says(picture())
      expect(asked()).toBe(0)
      expect(page()).toMatchObject({
        strokes: before.strokes,
        guide: before.guide,
        bg: before.bg,
        layerNames: before.layerNames,
      })
    },
  )

  it('a line you drew and cleared first is one Undo away, and nothing of theirs moves', async () => {
    await open()
    await draws(400)
    const own = colours()[0]
    fireEvent.click(screen.getByRole('button', { name: '✕ Clear' }))
    await settle()
    fireEvent.click(screen.getByRole('button', { name: 'Clear it' }))
    await settle()
    expect(colours()).toEqual([])
    await on()
    await says(picture())
    expect(colours()).toEqual([RED, GREEN])
    sent = []
    fireEvent.click(undo())
    await settle()
    expect(colours()).toEqual([RED, GREEN, own])
    expect(page()).toMatchObject({ bg: '#abcdef', hidden: [1], layerNames: ['', 'hat'] })
    /* Ann is told of that line and of nothing else */
    expect(sent.map((b) => Object.keys(b))).toEqual([['s', 'n']])
    /* and the press before it is the line itself */
    fireEvent.click(undo())
    await settle()
    expect(colours()).toEqual([RED, GREEN])
    expect(undo().disabled).toBe(true)
  })

  it('a layer you had added to a blank page goes with it, and leaves no press that does nothing', async () => {
    await open()
    fireEvent.click(screen.getByRole('button', { name: '+ layer' }))
    await settle()
    expect(undo().disabled).toBe(false)
    await on()
    await says(answer(PLAIN, ['me:1']))
    expect(page()).toMatchObject({ strokes: [{ c: RED }], layerNames: [] })
    expect(undo().disabled).toBe(true)
  })

  it('lines finished while the picture is on its way show at once, and are on it once', async () => {
    await open()
    await on()
    /* Ann's second line, which her picture has, and one of Cy's that had not reached her */
    await says({ s: line(GREEN, { l: 1 }), n: 2 })
    await says({ s: line(GOLD), n: 1 }, 'cy', 'Cy')
    expect(colours()).toEqual([GREEN, GOLD])
    await says(picture())
    expect(colours()).toEqual([RED, GREEN, GOLD])
    await says({ s: line(BLUE), n: 3 })
    expect(colours()).toEqual([RED, GREEN, GOLD, BLUE])
  })

  it('a line of your own, drawn in that time, keeps the page yours', async () => {
    await open()
    await on()
    await says({ s: line(GREEN), n: 2 })
    await draws(400)
    const own = page().strokes[1].c
    expect(colours()).toEqual([GREEN, own])
    await says(picture())
    expect(colours()).toEqual([GREEN, own])
    expect(page().bg).toBeNull()
  })

  it('so does a drawing of your own opened in that time', async () => {
    saveArt({ v: 1, name: 'Mine', ratio: 1, bg: null, strokes: [line(BLUE)] })
    await open()
    await on()
    await says({ s: line(GREEN), n: 2 })
    fireEvent.click(screen.getByRole('button', { name: /Gallery/ }))
    await settle()
    fireEvent.click(screen.getByRole('button', { name: 'Open' }))
    await settle()
    await says(picture())
    expect(colours()).toEqual([BLUE])
    expect(page().bg).toBeNull()
  })
})

describe('what comes with a friend’s drawing', () => {
  const join = async () => {
    fireEvent.click(button())
    await settle()
  }
  const press = async (name: string | RegExp) => {
    fireEvent.click(screen.getByRole('button', { name }))
    await settle()
  }

  it('its speed and its frames’ names, which the first press of Frames does not undo', async () => {
    await open()
    await join()
    const strokes = [line(RED, { f: 0 }), line(GREEN, { f: 1 }), line(BLUE, { f: 2 })]
    const more = { fps: 16, poses: { '2': 'hurt' }, holds: { '2': 3 } }
    await says(answer({ ...PLAIN, strokes, ...more }, ['me:1', 'me:2', 'me:3']))
    expect(page()).toMatchObject(more)
    sent = []
    await press(/Frames/)
    expect(page().fps).toBe(16)
    for (const b of sent) expect((b.reel as { fps: number } | undefined)?.fps ?? 16).toBe(16)
  })

  it('and its moves, in place of any this page had', async () => {
    await open({ acts: { '0': 'wing' }, spells: { '0': 'x' }, hits: { body: 'lunge' } })
    await join()
    await says(answer({ ...PLAIN, acts: { '0': 'tail' } }, ['me:1']))
    expect(page().acts).toEqual({ '0': 'tail' })
    expect(Object.keys(page().spells ?? {})).toEqual([])
    expect(Object.keys(page().hits ?? {})).toEqual([])
  })

  it('and your brush is on a layer that it has', async () => {
    await open()
    await press('+ layer')
    await press('+ layer')
    await join()
    /* adding those was before sharing, so nothing is asked for twice */
    await says({ ...picture(), hid: [] })
    sent = []
    await draws(400)
    expect(page().layerNames).toEqual(['', 'hat'])
    const mine = page().strokes.find((s) => s.id?.startsWith('me:'))!
    expect(mine.l).toBe(1)
  })

  /* ⚠️ what you drew on a layer they had switched off was on neither screen, and on their guide it was in
     nobody's picture */
  it.each([
    ['switched off', { strokes: [line(RED), line(GREEN, { l: 1 })] }, [0], 1],
    [
      'a guide',
      {
        strokes: [line(GREEN, { l: 1 })],
        guide: { layers: [0], names: [''], strokes: [line(RED)] },
      },
      [],
      1,
    ],
    ['the only one', { strokes: [line(RED)] }, [0], 0],
  ] as [string, Partial<Drawing>, number[], number][])(
    'and not on one that is %s, if there is another',
    async (_what, hers, hid, on) => {
      await open()
      await join()
      await says(answer({ ...PLAIN, ...hers }, ['me:1', 'me:2'], hid))
      await draws(400)
      const mine = pageLines().find((s) => s.id?.startsWith('me:'))!
      expect(mine.l).toBe(on)
    },
  )

  it('and so is the line you are half way through', async () => {
    await open()
    await press('+ layer')
    await press('+ layer')
    await join()
    const paper = document.querySelector('.paint-canvas')!
    const at = (v: number) => ({ clientX: v, clientY: v, pointerId: 1 })
    fireEvent.pointerDown(paper, at(400))
    fireEvent.pointerMove(paper, at(500))
    await says({ ...picture(), hid: [] })
    fireEvent.pointerUp(paper, at(600))
    await settle()
    const mine = pageLines().find((s) => s.id?.startsWith('me:'))!
    expect(mine.l).toBe(1)
    /* and on every frame, as it was begun */
    expect(mine.f).toBeUndefined()
    expect(page().layerNames).toEqual(['', 'hat'])
  })

  /* ⚠️ it went onto a frame of theirs that was not the one you were being shown */
  it('and on the frame that you are then on', async () => {
    await open()
    await press(/Frames/)
    await press(/Blank frame/)
    await join()
    const paper = document.querySelector('.paint-canvas')!
    const at = (v: number) => ({ clientX: v, clientY: v, pointerId: 1 })
    fireEvent.pointerDown(paper, at(400))
    fireEvent.pointerMove(paper, at(500))
    const strokes = [line(RED, { f: 0 }), line(GREEN, { f: 1 })]
    await says(answer({ ...PLAIN, strokes }, ['me:1', 'me:2']))
    fireEvent.pointerUp(paper, at(600))
    await settle()
    expect(pageLines().find((s) => s.id?.startsWith('me:'))!.f).toBe(0)
  })

  it('or still are on, if you had said so', async () => {
    await open()
    await join()
    await press(/Frames/)
    await press(/Blank frame/)
    const paper = document.querySelector('.paint-canvas')!
    const at = (v: number) => ({ clientX: v, clientY: v, pointerId: 1 })
    fireEvent.pointerDown(paper, at(400))
    fireEvent.pointerMove(paper, at(500))
    const strokes = [line(RED, { f: 0 }), line(GREEN, { f: 1 })]
    await says(answer({ ...PLAIN, strokes }, ['me:1', 'me:2']))
    fireEvent.pointerUp(paper, at(600))
    await settle()
    expect(pageLines().find((s) => s.id?.startsWith('me:'))!.f).toBe(1)
  })

  /* ⚠️ a sketch off the shelf has no names, and a line with no name is never sent */
  it('and a doodle you cleared first goes onto both pages when you put it back', async () => {
    await open({ strokes: [line(BLUE), line(GOLD)] })
    await press('✕ Clear')
    await press('Clear it')
    await join()
    await says(answer(PLAIN, ['me:1']))
    sent = []
    fireEvent.click(undo())
    await settle()
    expect(colours()).toEqual([RED, BLUE, GOLD])
    const lines = sent.filter((b) => 's' in b)
    expect(lines.map((b) => (b.s as Stroke).c)).toEqual([BLUE, GOLD])
    expect(new Set(lines.map((b) => b.n)).size).toBe(2)
    /* and off both again */
    fireEvent.click(screen.getByRole('button', { name: '↷ Redo' }))
    await settle()
    expect(colours()).toEqual([RED])
    expect(sent.filter((b) => 'undo' in b).map((b) => b.undo)).toEqual(lines.map((b) => b.n))
  })

  it('and is called the same in every step it is in, so Undo takes off only what you did', async () => {
    await open({ strokes: [line(BLUE), line(GOLD)] })
    await draws(400)
    await press('✕ Clear')
    await press('Clear it')
    await join()
    await says(answer(PLAIN, ['me:1']))
    fireEvent.click(undo())
    await settle()
    const [, blue, gold, mine] = page().strokes
    expect([blue.c, gold.c]).toEqual([BLUE, GOLD])
    sent = []
    fireEvent.click(undo())
    await settle()
    expect(page().strokes.slice(1)).toEqual([blue, gold])
    expect(sent).toEqual([{ undo: Number(mine.id!.slice(3)) }])
  })

  it('and a line said twice is on the page once, where it was', async () => {
    await open()
    await join()
    await says(picture())
    await says({ s: line(GOLD), n: 1 })
    expect(colours()).toEqual([GOLD, GREEN])
  })

  /**
   * ⚠️ THE MINION GUIDE WATCHES THE PAGE FOR A BODY. A friend's whole drawing landing on it was one, so
   * their layer was named "body" on their own page, by somebody who had only joined.
   */
  it('and the minion guide asks about it, and names nothing of theirs', async () => {
    await open()
    await press('🐾 Make a minion')
    await join()
    sent = []
    /* she finishes a line before her drawing has come */
    await says({ s: line(GOLD), n: 9 })
    await says(answer(PLAIN, ['me:1']))
    expect(colours()).toEqual([RED, GOLD])
    expect(screen.getByText('There is a drawing on this page.')).toBeTruthy()
    expect(sent).toEqual([])
    expect(page().layerNames.join('')).toBe('')
    /* the control: keeping it is what makes it the body */
    await press('Keep drawing')
    expect(sent).toEqual([{ lay: { k: 'name', i: 0, name: 'body' } }])
  })

  it('and a body you draw yourself while you wait is still the body', async () => {
    await open()
    await press('🐾 Make a minion')
    await join()
    await draws(400)
    expect(page().layerNames).toEqual(['body'])
  })

  /* they picked a paper while they waited too, and that is all there is */
  it('and does not ask about a page with no drawing on it', async () => {
    await open()
    await press('+ layer')
    await press('🐾 Make a minion')
    await join()
    await says({ ...answer({ ...PLAIN, bg: '#abcdef', strokes: [] }, []), w: 1 })
    expect(page().bg).toBe('#abcdef')
    expect(document.querySelector('.paint-pet-ask')).toBeNull()
    expect(document.querySelector('.paint-pet-guide')).not.toBeNull()
    await draws(400)
    expect(page().strokes).toHaveLength(1)
    expect(page().layerNames[page().strokes[0].l ?? 0]).toBe('body')
  })

  it('and the keyboard goes from the guide to its question', async () => {
    await open()
    await press('🐾 Make a minion')
    await join()
    const guide = document.querySelector('.paint-pet-guide')!
    act(() => guide.querySelector('button')!.focus())
    await says(answer(PLAIN, ['me:1']))
    expect(document.activeElement).toBe(document.querySelector('.paint-pet-ask'))
  })

  it('but not from anywhere else', async () => {
    await open()
    await press('🐾 Make a minion')
    await join()
    const elsewhere = screen.getByRole('button', { name: '+ layer' })
    act(() => elsewhere.focus())
    await says(answer(PLAIN, ['me:1']))
    expect(document.querySelector('.paint-pet-ask')).not.toBeNull()
    expect(document.activeElement).toBe(elsewhere)
  })

  /**
   * ⚠️ AFTER A RELOAD. Your lines come back with theirs, and the page was still asking whether to bring
   * back the drawing they are in. Pressed, it took your friend's newer lines off your page alone.
   */
  const unsaved = (strokes: Stroke[], more: Partial<PaintSession> = {}, minion = false) => {
    const body = packPaintDraft({ strokes, bg: null, hidden: [], layerNames: [], ...more }, minion)
    draftRows.set('paint|u1', { v: 1, at: Date.now(), body })
  }
  const asking = () => screen.queryByRole('button', { name: 'Bring it back' })

  it('and what it has of yours is not offered back to you', async () => {
    unsaved([line(BLUE, { p: [0.12345, 0.1, 0.3, 0.3] })])
    await open()
    expect(asking()).not.toBeNull()
    await join()
    const strokes = [line(RED), line(BLUE, { p: [0.12345, 0.1, 0.3, 0.3] }), line(GOLD)]
    await says(answer({ ...PLAIN, strokes }, ['me:1', 'bo:1', 'me:2']))
    expect(colours()).toEqual([RED, BLUE, GOLD])
    expect(asking()).toBeNull()
    expect(screen.getByText('Your unsaved drawing is already here.')).toBeTruthy()
  })

  /* without it, keeping the drawing again made a second one */
  it('and it is still called what you had called it', async () => {
    unsaved([line(BLUE)], { name: 'Castle' })
    await open()
    await join()
    await says(answer({ ...PLAIN, strokes: [line(RED), line(BLUE)] }, ['me:1', 'bo:1']))
    expect(asking()).toBeNull()
    expect(page().name).toBe('Castle')
  })

  it('nor a minion with no moves yet, and its guide is open again', async () => {
    unsaved([line(BLUE)], {}, true)
    await open()
    await join()
    await says(answer({ ...PLAIN, strokes: [line(RED), line(BLUE)] }, ['me:1', 'bo:1']))
    expect(asking()).toBeNull()
    expect(document.querySelector('.paint-pet-guide:not(.paint-pet-ask)')).not.toBeNull()
  })

  /* ⚠️ with none of it yours, the guide went straight on to its moving parts with a friend's line as the
     body, and had not asked */
  it('but the guide asks first, when nothing in it is yours', async () => {
    unsaved([line(RED)], {}, true)
    await open()
    await join()
    await says(answer(PLAIN, ['me:1']))
    expect(asking()).toBeNull()
    expect(document.querySelector('.paint-pet-ask')).not.toBeNull()
  })

  /* ⚠️ a part's name is what makes it move, and a friend's page has only the names you gave while you
     were sharing */
  it.each([
    ['the name of a part', { layerNames: ['', 'wing'] }],
    ['a paper', { bg: '#22c55e' }],
    ['a guide', { guide: { layers: [1], names: [''], strokes: [] } }],
  ] as [string, Partial<PaintSession>][])(
    'but is, when they have not got %s that is in it',
    async (_what, more) => {
      unsaved([line(BLUE)], more, true)
      await open()
      await join()
      await says(answer({ ...PLAIN, strokes: [line(RED), line(BLUE)] }, ['me:1', 'bo:1']))
      expect(asking()).not.toBeNull()
    },
  )

  /* ⚠️ what is different is what a friend has changed since. Kept apart, with the question up, Bring it
     back took their lines off your page */
  it.each([
    ['', () => {}],
    [', and it was turned off just before', () => fireEvent.click(button())],
  ])(
    'nor when a friend has picked another paper since, if you were drawing together%s',
    async (_w, off) => {
      const { unmount } = await open({ strokes: [line(BLUE)] })
      await join()
      await press('+ layer')
      await says({ bg: '#22c55e' })
      await vi.waitFor(() => expect(row()).toMatchObject({ bg: '#22c55e' }), 3000)
      off()
      /* longer than it waits before it keeps the drawing again */
      await act(() => new Promise<void>((r) => setTimeout(r, 900)))
      unmount()
      const body = draftRows.get('paint|u1')
      act(() => drawParty.setOn(false))
      await open()
      draftRows.set('paint|u1', body)
      cleanup()
      await open()
      expect(asking()).not.toBeNull()
      await join()
      const strokes = [line(BLUE), line(GOLD)]
      await says(answer({ ...PLAIN, bg: '#123456', strokes }, ['bo:1', 'me:2']))
      expect(asking()).toBeNull()
      expect(page().bg).toBe('#123456')
    },
  )

  /* ⚠️ Undo after a Clear sends the lines again and nothing else. The question closed, said it was all
     there, and the one copy with the names and the paper was written over */
  it('but it is when nobody was told of the names and the paper', async () => {
    const { unmount } = await open({ strokes: [] })
    await join()
    await draws(400)
    const own = page().strokes[0]
    await says({ lay: { k: 'name', i: own.l ?? 0, name: 'body' } })
    await says({ bg: '#22c55e' })
    await press('✕ Clear')
    await press('Clear it')
    sent = []
    fireEvent.click(undo())
    await settle()
    expect(page()).toMatchObject({ bg: '#22c55e', layerNames: ['body'] })
    expect(sent.map((b) => Object.keys(b))).toEqual([['s', 'n']])
    await vi.waitFor(() => expect(row()).toMatchObject({ bg: '#22c55e' }), 3000)
    const body = draftRows.get('paint|u1')
    unmount()
    act(() => drawParty.setOn(false))
    await open()
    draftRows.set('paint|u1', body)
    cleanup()
    await open()
    await join()
    /* as her page has it: the line, on white paper and a layer with no name */
    await says(answer({ ...PLAIN, strokes: [own] }, ['bo:1']))
    expect(colours()).toEqual([own.c])
    expect(asking()).not.toBeNull()
  })

  it('but it is when you were not, and the paper is your own doing', async () => {
    await open({ strokes: [line(BLUE)], bg: '#22c55e' })
    await press('+ layer')
    await vi.waitFor(() => expect(row()).toMatchObject({ bg: '#22c55e' }), 3000)
    cleanup()
    await open()
    expect(asking()).not.toBeNull()
    await join()
    await says(answer({ ...PLAIN, bg: '#123456', strokes: [line(BLUE)] }, ['bo:1']))
    expect(asking()).not.toBeNull()
  })

  it('and the keyboard goes to Draw together, if it was on the question', async () => {
    const back = answer({ ...PLAIN, strokes: [line(RED), line(BLUE)] }, ['me:1', 'bo:1'])
    unsaved([line(BLUE)])
    await open()
    await join()
    act(() => asking()!.focus())
    await says({ ...back, q: { bo: lastAsk } })
    expect(asking()).toBeNull()
    expect(document.activeElement).toBe(button())
  })

  it('and stays where it is, if it was not', async () => {
    unsaved([line(BLUE)])
    await open()
    await join()
    const elsewhere = screen.getByRole('button', { name: '+ layer' })
    act(() => elsewhere.focus())
    await says(answer({ ...PLAIN, strokes: [line(RED), line(BLUE)] }, ['me:1', 'bo:1']))
    expect(asking()).toBeNull()
    expect(document.activeElement).toBe(elsewhere)
  })

  /* ⚠️ the saved copy is by then the drawing you are both looking at */
  it('and throwing it away after that throws nothing away', async () => {
    unsaved([line(BLUE)])
    await open()
    await join()
    await press('Start fresh')
    await says(answer({ ...PLAIN, strokes: [line(RED), line(BLUE)] }, ['me:1', 'bo:1']))
    expect(asking()).toBeNull()
    await vi.waitFor(() => expect(kept()).toEqual([RED, BLUE]), 3000)
    await press('Throw it away')
    expect(kept()).toEqual([RED, BLUE])
  })

  it('but is, when there is a line in it that they have not got', async () => {
    unsaved([line(BLUE), line(GREEN)])
    await open()
    await join()
    await says(answer({ ...PLAIN, strokes: [line(RED), line(BLUE)] }, ['me:1', 'bo:1']))
    expect(asking()).not.toBeNull()
  })
})

describe('two people who both start with a blank page', () => {
  /** Ann's first line, then a guide layer with a sketch on it, and her page sent when asked for */
  const annDraws = async () => {
    await says({ s: line(RED), n: 1 })
    expect(colours()).toEqual([RED])
    await says({ lay: { k: 'add', name: 'sketch' } })
    await says({ lay: { k: 'guide', i: 1, on: true } })
    await says({ s: line(GREEN, { l: 1 }), n: 2 })
    const d: Drawing = { v: 1, name: 'x', ratio: 1, bg: null, strokes: [line(RED)] }
    const guide = { layers: [1], names: ['', 'sketch'], strokes: [line(GREEN, { l: 1 })] }
    const pic = JSON.stringify(packKept({ ...d, guide }))
    await says({ pic, i: 0, of: 1, ids: ['me:1', 'me:2'], hid: [] })
  }

  it('see each other’s lines at once, and the picture that follows changes nothing', async () => {
    await open()
    fireEvent.click(button())
    await settle()
    await annDraws()
    expect(colours()).toEqual([RED])
    expect(page().guide?.strokes.map((s) => s.c)).toEqual([GREEN])
  })

  it('and Undo takes back your own line and nothing of theirs, on either page', async () => {
    await open()
    fireEvent.click(button())
    await settle()
    await annDraws()
    expect(undo().disabled).toBe(true)
    await draws(400)
    expect(colours()).toHaveLength(2)
    sent = []
    fireEvent.click(undo())
    await settle()
    expect(colours()).toEqual([RED])
    expect(page().guide?.strokes.map((s) => s.c)).toEqual([GREEN])
    expect(sent.filter((b) => 'lay' in b)).toEqual([])
    expect(undo().disabled).toBe(true)
  })

  it('and a line you took back can still be put back once the picture has come', async () => {
    await open()
    fireEvent.click(button())
    await settle()
    await draws(400)
    const own = colours()[0]
    fireEvent.click(undo())
    await settle()
    await says({ s: line(RED), n: 1 })
    /* you changed something while you waited, so the first answer may be from before it: that one is
       let go, and asked for again */
    const before = asked()
    const first = answer(PLAIN, ['me:1'])
    await says(first)
    expect(asked()).toBe(before + 1)
    /* a friend whose tab is from before answers said who they are for. Nobody answers sooner than 150 ms,
       so this one is for the ask that was given up on, and the next is not */
    const old = { ...answer(PLAIN, ['me:5']), q: undefined }
    await says(old)
    await act(() => new Promise<void>((r) => setTimeout(r, 160)))
    await says({ ...old, ids: ['me:1'] })
    expect(colours()).toEqual([RED])
    expect(page().strokes[0].id).toBe('ann:1')
    sent = []
    fireEvent.click(screen.getByRole('button', { name: '↷ Redo' }))
    await settle()
    expect(colours()).toEqual([RED, own])
    expect(sent.map((b) => Object.keys(b))).toEqual([['s', 'n']])
  })

  it('stay on the frame the other one went to', async () => {
    await open()
    fireEvent.click(button())
    await settle()
    await says({ s: line(RED, { f: 0 }), n: 1 })
    await says({ reel: { f: 1, fps: 8 } })
    const at = () => document.querySelector('.paint-frames, .paint-reel')?.textContent
    const before = at()
    expect(before).toMatch(/2 ?\/ ?2/)
    const d: Drawing = { ...PLAIN, bg: '#abcdef', strokes: [line(RED, { f: 0 })] }
    await says(answer(d, ['me:1']))
    expect(page().bg).toBe('#abcdef')
    expect(at()).toBe(before)
  })
})

it('joining goes to the first frame, unless somebody has said which to be on', async () => {
  await open({ strokes: [] })
  fireEvent.click(screen.getByRole('button', { name: /Frames/ }))
  await settle()
  for (let n = 0; n < 2; n++) {
    fireEvent.click(screen.getByRole('button', { name: /Blank frame/ }))
    await settle()
  }
  const at = () => document.querySelector('.paint-frames, .paint-reel')?.textContent
  expect(at()).toMatch(/3 ?\/ ?3/)
  fireEvent.click(button())
  await settle()
  await says({ s: line(GREEN, { l: 1 }), n: 2 })
  await says(picture())
  expect(colours()).toEqual([RED, GREEN])
  expect(at()).toMatch(/1 ?\/ ?1/)
})

/* ⚠️ your friends had gone with you to frame 3, and their first line sent you back to 1 by yourself */
it('nor when it was you who said it', async () => {
  await open()
  fireEvent.click(button())
  await settle()
  fireEvent.click(screen.getByRole('button', { name: /Frames/ }))
  await settle()
  for (let n = 0; n < 2; n++) {
    fireEvent.click(screen.getByRole('button', { name: /Blank frame/ }))
    await settle()
  }
  const at = () => document.querySelector('.paint-frames, .paint-reel')?.textContent
  expect(at()).toMatch(/3 ?\/ ?3/)
  await says({ s: line(GREEN, { f: 2 }), n: 2 })
  /* you said it since you asked, so only the answer to the next ask is taken */
  const before = lastAsk
  await vi.waitFor(() => expect(lastAsk).not.toBe(before), 3000)
  await says(answer({ ...PLAIN, bg: '#abcdef', strokes: [line(GREEN, { f: 2 })] }, ['me:2']))
  expect(page().bg).toBe('#abcdef')
  expect(at()).toMatch(/3 ?\/ ?3/)
})

/* ⚠️ the drawing was on its way by then and had not heard of it: you went back to the old speed by yourself */
it('and a speed somebody else said in that time is the one you have', async () => {
  await open()
  fireEvent.click(button())
  await settle()
  await says({ reel: { f: null, fps: 13 } }, 'cy', 'Cy')
  await says(
    answer({ ...PLAIN, fps: 12, strokes: [line(RED, { f: 0 }), line(BLUE, { f: 1 })] }, []),
  )
  expect(colours()).toEqual([RED, BLUE])
  expect(page().fps).toBe(13)
})

it.each([
  ['a layer', '+ layer', { layers: 2 }],
  ['the name of a layer', '', { layers: 1 }],
  ['a guide', 'Guide layer', { guide: [0] }],
] as [string, string, { layers?: number; guide?: number[] }][])(
  'sends a page with nothing on it but %s to somebody who asks',
  async (_what, name, has) => {
    await open()
    if (name) fireEvent.click(screen.getByRole('button', { name }))
    await settle()
    fireEvent.click(button())
    await settle()
    if (!name) await says({ lay: { k: 'name', i: 0, name: 'hat' } })
    sent = []
    await says({ want: 1, q: 1, on: 0 })
    await vi.waitFor(() => expect(sent.some((b) => 'pic' in b)).toBe(true), 3000)
    const page = readDrawing(JSON.parse(String(sent.find((b) => 'pic' in b)!.pic)))!
    expect({ layers: page.layers?.length, guide: page.guide?.layers }).toEqual(has)
  },
)

it('tells somebody who asks which layers are hidden now, not when the room opened', async () => {
  await open({ strokes: [line(BLUE), line(GOLD, { l: 1 })], layerNames: ['', 'hat'] })
  fireEvent.click(button())
  await settle()
  const sends = async () => {
    sent = []
    await says({ want: 1 })
    await vi.waitFor(() => expect(sent.some((b) => 'pic' in b)).toBe(true), 2000)
    return sent.find((b) => 'pic' in b)!.hid
  }
  expect(await sends()).toEqual([])
  await says({ lay: { k: 'hide', i: 1, on: true } })
  expect(page().hidden).toEqual([1])
  expect(await sends()).toEqual([1])
})

/* ⚠️ a page with nothing on a frame yet is sent the flat way, which leaves its speed out, and the first
   press of Frames by whoever had just joined set both pages back to 8 */
it('tells them the speed, before there is anything on a frame', async () => {
  await open({ strokes: [line(BLUE)], fps: 16 })
  fireEvent.click(button())
  await settle()
  sent = []
  await says({ want: 1 })
  await vi.waitFor(() => expect(sent.some((b) => 'pic' in b)).toBe(true), 2000)
  const pic = sent.find((b) => 'pic' in b)!.pic as string
  expect(readDrawing(JSON.parse(pic))!.fps).toBe(16)
})

it('the button turns off the room’s drawing alone, with the call’s switch still on', async () => {
  await open()
  act(() => together.setOn(true))
  await settle()
  fireEvent.click(button())
  await settle()
  expect(button().getAttribute('aria-pressed')).toBe('false')
  expect(together.getState().on).toBe(true)
  await says({ s: line(GREEN), n: 2 })
  expect(colours()).toEqual([])
})
