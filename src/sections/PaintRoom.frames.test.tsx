// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { gallery, removeArt, saveArt } from '../draw/gallery'
import type { LayerOp } from '../draw/layerOps'
import { paintSession, type PaintSession } from '../draw/session'
import { packShot, readShotFile } from '../draw/shot'
import { packKept, readDrawing, type Drawing, type Stroke } from '../draw/strokes'
import { SHARED, WALK } from '../draw/__fixtures__/walk'
import { drafts } from '../drafts/device'
import { drawParty } from '../party/draw'
import { pets } from '../pets/pets'

/**
 * Frames, holds, guide layers, baking, importing and shot files, through the room's own buttons.
 *
 * ⚠️ WHAT EACH PIECE WORKS OUT IS ASKED ELSEWHERE — frames, layerOps, guides, morphBake, importLayer
 * and shot all have tests of their own. What is asked here is the part only the room can get wrong:
 * what is left in your hand after a press, whether one Undo takes all of it back, and whether what
 * leaves the room has somebody's sketch in it.
 *
 * ⚠️ happy-dom HAS NO CANVAS, so the pictures are asked about at the end of this file with one that
 * writes down what was asked of it. How any of it LOOKS is the Browser pane's.
 */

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

beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(BOARD as DOMRect)
  /* ⚠️ A FRAME EVERY 16ms, WHICH happy-dom's IS NOT. Its own comes straight back, and the creature
     shown beside the minion steps sets state on every one — so `act`, which waits for the room to
     go quiet, waited for ever and two tests here ended at their time limit. */
  vi.spyOn(window, 'requestAnimationFrame').mockImplementation(
    (cb) => setTimeout(() => cb(performance.now()), 16) as unknown as number,
  )
  vi.spyOn(window, 'cancelAnimationFrame').mockImplementation((id) => clearTimeout(id))
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.useRealTimers()
  for (const a of gallery()) removeArt(a.id)
  paintSession.keep({ strokes: [], bg: null, hidden: [], layerNames: [] })
})

const RED = '#aa1111'
const GREEN = '#11aa11'
const BLUE = '#1111aa'
const GOLD = '#aaaa11'
const SKETCH = '#00ffcc'

/** a short line whose top left corner is at x, y — one colour each, so a frame is a word */
const line = (c: string, f: number | undefined, x = 0.1, y = 0.1, over: Partial<Stroke> = {}) =>
  ({
    t: 'brush',
    c,
    a: 0.8,
    w: 0.02,
    p: [x, y, x + 0.1, y + 0.1],
    ...(f === undefined ? {} : { f }),
    ...over,
  }) as Stroke

async function open(page: Partial<PaintSession>) {
  paintSession.keep({ strokes: [], bg: null, hidden: [], layerNames: [], ...page })
  const room = render(<PaintRoom viewer={VISITOR} />)
  await settle()
  return room
}
const press = async (name: string | RegExp) => {
  fireEvent.click(screen.getAllByRole('button', { name })[0])
  await settle()
}
/** the question that is up, answered with its own button, and a name first where it wants one */
const answer = async (yes: string, name?: string) => {
  const box = within(screen.getByRole(name === undefined ? 'alertdialog' : 'dialog'))
  if (name !== undefined) fireEvent.change(box.getByLabelText('Name'), { target: { value: name } })
  fireEvent.click(box.getByRole('button', { name: yes }))
  await settle()
}
const undo = async () => {
  fireEvent.keyDown(window, { key: 'z', ctrlKey: true })
  await settle()
}
const redo = async () => {
  fireEvent.keyDown(window, { key: 'z', ctrlKey: true, shiftKey: true })
  await settle()
}
const page = () => paintSession.restore()!
const reelAt = () => document.querySelector('.paint-frame-at')?.textContent
const grey = (name: string) => (screen.getByRole('button', { name }) as HTMLButtonElement).disabled
/** the sentence at the end of the frame bar, or none */
const barSays = () => document.querySelector('.paint-frames .paint-note')?.textContent ?? null
/** a drag on the paper, in fractions of it */
const drag = async (from: [number, number], to: [number, number]) => {
  const paper = document.querySelector('.paint-canvas')!
  const at = ([x, y]: [number, number]) => ({ clientX: x * 1000, clientY: y * 1000, pointerId: 1 })
  fireEvent.pointerDown(paper, at(from))
  fireEvent.pointerMove(paper, at([(from[0] + to[0]) / 2, (from[1] + to[1]) / 2]))
  fireEvent.pointerMove(paper, at(to))
  fireEvent.pointerUp(paper, at(to))
  await settle()
}
/** each frame as the colours on it, in order — a reel somebody could read out */
const reel = (strokes: Stroke[]) => {
  const out: string[][] = []
  for (const s of strokes) if (s.f !== undefined) (out[s.f] ??= []).push(s.c)
  return Array.from(out, (f) => (f ?? []).join('+'))
}
/** a stroke without the name the room gives it, which is nobody's business but the room's */
const plain = (list: Stroke[]) =>
  list.map((s) => {
    const rest = { ...s }
    delete rest.id
    return { ...rest, k: rest.k ?? 0, e: rest.e ?? 0, l: rest.l ?? 0 }
  })

describe('+ Blank frame and Duplicate frame', () => {
  it('leave the brush, its size, its colour and Select exactly as they were', async () => {
    await open({ strokes: [line(RED, 0)] })
    await press('🎬 Frames')
    await press(/All/)
    await press(/Marker/)
    fireEvent.change(screen.getByRole('slider', { name: /Size/ }), { target: { value: '0.0405' } })
    await press('Rainbow')
    const hand = () => ({
      tool: document.querySelector('.paint-belt [aria-pressed="true"]')?.textContent,
      size: (screen.getByRole('slider', { name: /Size/ }) as HTMLInputElement).value,
      rainbow: screen.getByRole('button', { name: 'Rainbow' }).getAttribute('aria-pressed'),
      select: screen.getByRole('button', { name: '⬚ Select' }).getAttribute('aria-pressed'),
    })
    const held = { tool: '🖍Marker', size: '0.0405', rainbow: 'true', select: 'false' }
    expect(hand()).toEqual(held)

    await press('Duplicate frame')
    expect([reelAt(), reel(page().strokes)]).toEqual(['2 / 2', [RED, RED]])
    expect(hand()).toEqual(held)

    await press('+ Blank frame')
    expect([reelAt(), reel(page().strokes)]).toEqual(['3 / 3', [RED, RED]])
    expect(hand()).toEqual(held)
  })

  it('with ⬚ Select on, carry the one stroke you had picked and leave the original where it was', async () => {
    await open({ strokes: [line(RED, 0, 0.1), line(GREEN, 0, 0.4), line(BLUE, 0, 0.7)] })
    await press('🎬 Frames')
    await press('⬚ Select')
    /* a box round the green one */
    await drag([0.38, 0.05], [0.52, 0.25])
    await press('Duplicate frame')
    expect(reel(page().strokes)).toEqual([`${RED}+${GREEN}+${BLUE}`, `${RED}+${GREEN}+${BLUE}`])

    /* the walk cycle: whatever was picked is still picked, on the new frame, so this is a nudge */
    await drag([0.45, 0.15], [0.45, 0.45])
    const top = (c: string, f: number) =>
      Math.round(page().strokes.find((s) => s.c === c && s.f === f)!.p[1] * 100) / 100
    expect([top(GREEN, 1), top(RED, 1), top(BLUE, 1)]).toEqual([0.4, 0.1, 0.1])
    expect(top(GREEN, 0)).toBe(0.1)
  })

  it('put the new frame after the one you are on, and one Undo takes all of that back', async () => {
    const strokes = [
      line(RED, 0),
      line(GREEN, 1),
      line(BLUE, 2),
      line(GOLD, 3),
      line(SKETCH, undefined),
    ]
    const holds = { '1': 2, '2': 3 }
    const poses = { '3': 'down' }
    await open({ strokes, holds, poses })
    await press('🎬 Frames')
    await press('▶')
    expect(reelAt()).toBe('2 / 4')
    await press('Duplicate frame')

    expect(reelAt()).toBe('3 / 5')
    expect(reel(page().strokes)).toEqual([RED, GREEN, GREEN, BLUE, GOLD])
    /* the copy is held as long as what it copies, and the rest took theirs along with them */
    expect(page().holds).toEqual({ '1': 2, '2': 2, '3': 3 })
    expect(page().poses).toEqual({ '4': 'down' })

    await undo()
    expect(reel(page().strokes)).toEqual([RED, GREEN, BLUE, GOLD])
    expect([page().holds, page().poses]).toEqual([holds, poses])
    /* back on the one that was copied, and redo is back on the copy */
    expect(reelAt()).toBe('2 / 4')

    await redo()
    expect(reelAt()).toBe('3 / 5')
    expect(reel(page().strokes)).toEqual([RED, GREEN, GREEN, BLUE, GOLD])
    expect([page().holds, page().poses]).toEqual([{ '1': 2, '2': 2, '3': 3 }, { '4': 'down' }])
  })

  it('a blank frame on the end is still there after a step back, and is not a thing to undo', async () => {
    await open({ strokes: [line(RED, 0), line(GREEN, 1)] })
    await press('🎬 Frames')
    await press('▶')
    await press('+ Blank frame')
    expect(reelAt()).toBe('3 / 3')
    expect(grey('↶ Undo')).toBe(true)
    await press('◀')
    expect(reelAt()).toBe('2 / 3')
    await press('▶')
    expect(reelAt()).toBe('3 / 3')
    /* a copy made further back moves it along, and taking the copy back moves it back */
    await press('◀')
    await press('Duplicate frame')
    expect(reelAt()).toBe('3 / 4')
    await undo()
    expect(reelAt()).toBe('2 / 3')
    await press('▶')
    /* and taking it out again is one press, which leaves the drawing alone */
    await press('− frame')
    expect([reelAt(), reel(page().strokes)]).toEqual(['2 / 2', [RED, GREEN]])
  })

  /* ⚠️ the number stayed as it was, so this read "3 / 3" over two frames, and blank */
  it('undoing a copy never leaves you past the end, wherever you had stepped to', async () => {
    await open({ strokes: [line(RED, 0), line(GREEN, 1)] })
    await press('🎬 Frames')
    await press('Duplicate frame')
    await press('▶')
    expect(reelAt()).toBe('3 / 3')
    await undo()
    expect(reelAt()).toBe('2 / 2')

    /* and taking a frame out, undone, shows you the one that came back */
    await press('− frame')
    expect(reelAt()).toBe('1 / 1')
    await undo()
    expect(reelAt()).toBe('2 / 2')
  })

  /* ⚠️ a drawn frame more is not a frame more: it was counted as one, and three became four */
  it('a line drawn on it, undone and redone, is still on the last of three', async () => {
    await open({ strokes: [line(RED, 0), line(GREEN, 1)] })
    await press('🎬 Frames')
    await press('▶')
    await press('+ Blank frame')
    await drag([0.2, 0.2], [0.6, 0.6])
    expect([reelAt(), page().strokes.map((s) => s.f)]).toEqual(['3 / 3', [0, 1, 2]])
    await undo()
    expect([reelAt(), page().strokes.map((s) => s.f)]).toEqual(['3 / 3', [0, 1]])
    await redo()
    expect([reelAt(), page().strokes.map((s) => s.f)]).toEqual(['3 / 3', [0, 1, 2]])
  })

  it('a blank frame on the end goes when Frames closes, whichever of you closed it', async () => {
    let moved: Parameters<typeof drawParty.setReelHandler>[0] = null
    vi.spyOn(drawParty, 'setReelHandler').mockImplementation((fn) => {
      moved = fn ?? moved
    })
    await open({ strokes: [line(RED, 0), line(GREEN, 1)] })
    const closes = [
      () => press('🎬 Frames'),
      async () => act(() => moved!({ frame: null, fps: 8 })),
    ]
    for (const close of closes) {
      await press('🎬 Frames')
      await press('▶')
      await press('+ Blank frame')
      expect(reelAt()).toBe('3 / 3')
      await close()
      expect(reelAt()).toBeUndefined()
      await press('🎬 Frames')
      expect(reelAt()).toBe('1 / 2')
      await press('🎬 Frames')
    }
  })

  it('says a frame is empty, and what is behind it, where the greyed button can be explained', async () => {
    await open({ strokes: [line(BLUE, undefined), line(RED, 0)] })
    await press('🎬 Frames')
    expect(barSays()).toBeNull()
    await press('+ Blank frame')
    expect(barSays()).toBe('Frame 2 is empty. Draw on it, or press ⧉ From last.')
    expect([grey('Duplicate frame'), grey('⧉ From last')]).toEqual([true, false])
    await press('⬚ Select')
    expect(barSays()).toBe(
      'Frame 2 is empty. What you see is behind every frame, so moving it moves it everywhere.',
    )
    await press('⧉ From last')
    expect([barSays(), grey('Duplicate frame')]).toEqual([null, false])
  })
})

describe('Hold', () => {
  const list = () =>
    screen.getByRole('combobox', { name: /How long frame \d+ stays up/ }) as HTMLSelectElement

  it('is one pick and one Undo, and stays with its frame', async () => {
    await open({ strokes: [line(RED, 0), line(GREEN, 1)] })
    await press('🎬 Frames')
    expect(list().selectedOptions[0].textContent).toBe('Hold ×1')
    fireEvent.change(list(), { target: { value: '5' } })
    await settle()
    expect(page().holds).toEqual({ '0': 5 })
    await press('▶')
    expect(list().selectedOptions[0].textContent).toBe('Hold ×1')
    await undo()
    expect(page().holds).toBeUndefined()
  })

  /* the frame it would be about goes on changing under the hand, so there is no picking one */
  it('waits while the frames are playing', async () => {
    await open({ strokes: [line(RED, 0), line(GREEN, 1)] })
    await press('🎬 Frames')
    fireEvent.click(screen.getByTitle('Play the animation'))
    await settle()
    expect(list().disabled).toBe(true)
    fireEvent.click(screen.getByTitle('Stop'))
    await settle()
    expect(list().disabled).toBe(false)
  })

  it('goes with a blank frame that went, and does not turn up on the next one', async () => {
    await open({ strokes: [line(RED, 0), line(GREEN, 1)] })
    await press('🎬 Frames')
    await press('▶')
    await press('+ Blank frame')
    fireEvent.change(list(), { target: { value: '5' } })
    await settle()
    expect(list().value).toBe('5')
    /* closed and opened again, the blank one is gone */
    await press('🎬 Frames')
    await press('🎬 Frames')
    await press('▶')
    expect(reelAt()).toBe('2 / 2')
    await press('+ Blank frame')
    expect([reelAt(), list().value]).toEqual(['3 / 3', '1'])
  })

  it('keeps a frame up for that many beats when the room plays it', async () => {
    await open({
      strokes: [line(RED, 0), line(GREEN, 1), line(BLUE, 2)],
      holds: { '1': 3 },
      fps: 10,
    })
    await press('🎬 Frames')
    vi.useFakeTimers()
    fireEvent.click(screen.getByRole('button', { name: '▶️' }))
    const seen: (string | undefined)[] = []
    for (let i = 0; i < 6; i++) {
      act(() => void vi.advanceTimersByTime(100))
      seen.push(reelAt()?.slice(0, 1))
    }
    /* the first frame was up when play was pressed; the second is up for three, then on and round */
    expect(seen).toEqual(['2', '2', '2', '3', '1', '2'])
  })
})

describe('Guide layer', () => {
  const chip = (name: string) =>
    [...document.querySelectorAll('.paint-layer-pick')].find((b) => b.textContent?.startsWith(name))
  const page2 = {
    strokes: [line(RED, undefined), line(SKETCH, undefined, 0.5, 0.5, { l: 1 })],
    layerNames: ['body', 'sketch'],
  }
  const makeGuide = async () => {
    await press(/^sketch/)
    await press('Guide layer')
  }

  it('takes the layer out of the drawing and says so, on the chip and in a line', async () => {
    await open(page2)
    await makeGuide()
    expect(screen.getByRole('button', { name: 'Guide layer' }).getAttribute('aria-pressed')).toBe(
      'true',
    )
    expect(chip('sketch')?.textContent).toBe('sketch guide')
    expect(chip('body')?.textContent).toBe('body')
    expect(screen.getByText(/It is left out of pictures, GIFs, minions/)).toBeTruthy()
    expect(page().strokes.map((s) => s.c)).toEqual([RED])
    expect(page().guide?.strokes.map((s) => s.c)).toEqual([SKETCH])

    await undo()
    expect(page().strokes.map((s) => s.c)).toEqual([RED, SKETCH])
    expect(page().guide).toBeUndefined()
  })

  it('says a friend sees it, only while you are drawing with one', async () => {
    const says = () => screen.getByText(/It is left out of pictures, GIFs, minions/).textContent
    await open(page2)
    await makeGuide()
    expect(says()).not.toContain('drawing with you')
    cleanup()

    const on = { ...drawParty.getState(), on: true }
    vi.spyOn(drawParty, 'getState').mockReturnValue(on)
    await open(page2)
    await makeGuide()
    expect(says()).toMatch(/anything you share\. Anybody drawing with you sees it too\.$/)
  })

  it('is still a guide after Keep and Open, and is nowhere in a minion', async () => {
    await open(page2)
    await makeGuide()
    await press('⬇ Keep')
    await answer('Keep it', 'Trace')
    expect(gallery().map((a) => a.name)).toEqual(['Trace'])

    await press('✕ Clear')
    await answer('Clear it')
    expect([page()?.strokes.length ?? 0, page()?.guide]).toEqual([0, undefined])
    await press('Open')
    expect(chip('sketch')?.textContent).toBe('sketch guide')
    expect(page().guide?.strokes.map((s) => s.c)).toEqual([SKETCH])
    /* a kept picture that has just been opened is not unsaved work */
    expect(document.querySelector('.paint-savebar')).toBeNull()

    await press('🐾 Make a minion')
    await press('Keep drawing')
    await press(/Save minion/)
    await answer('Save minion', 'Rex')
    const rex = pets().find((p) => p.name === 'Rex')!
    expect(rex.art.strokes.map((s) => s.c)).toEqual([RED])
    expect(JSON.stringify(rex.art)).not.toContain(SKETCH)
    expect(JSON.stringify(rex.art)).not.toContain('sketch')
  })

  it('is all there when you walk out of Paint and back, with what you had just drawn on it', async () => {
    const room = await open({ strokes: [line(RED, undefined)], layerNames: ['body'] })
    await press('+ layer')
    await press('Guide layer')
    await drag([0.2, 0.2], [0.6, 0.6])
    expect(page().guide?.strokes).toHaveLength(1)
    room.unmount()

    render(<PaintRoom viewer={VISITOR} />)
    await settle()
    expect(chip('Layer 2')?.textContent).toBe('Layer 2 guide')
    expect(document.querySelector('.paint-count')?.textContent).toBe('2 strokes')
    expect(page().strokes.map((s) => s.c)).toEqual([RED])
    expect(page().guide?.strokes).toHaveLength(1)
  })

  it('is not poured into the drawing, and says why', async () => {
    await open(page2)
    await makeGuide()
    await press('Pour sketch into body')
    expect(screen.getByText('A guide layer cannot be poured into a drawing layer.')).toBeTruthy()
    expect(page().strokes.map((s) => s.c)).toEqual([RED])
  })

  it('counts as something on the page when a friend’s picture arrives', async () => {
    let arrives: Parameters<typeof drawParty.setPictureHandler>[0] = null
    vi.spyOn(drawParty, 'setPictureHandler').mockImplementation((fn) => {
      arrives = fn ?? arrives
    })
    const theirs = {
      packed: packKept(WALK),
      ids: [],
      hidden: [],
      since: new Set<string>(),
      framed: false,
      speed: null,
    }

    await open({ strokes: [line(SKETCH, undefined)], layerNames: ['sketch'] })
    await press('Guide layer')
    act(() => arrives!(theirs))
    await settle()
    expect(page().strokes).toEqual([])
    expect(page().guide?.strokes.map((s) => s.c)).toEqual([SKETCH])
    cleanup()

    /* the control: the same picture onto a page with nothing on it at all is let in, guide and all */
    await open({})
    act(() => arrives!(theirs))
    await settle()
    expect(plain(page().strokes)).toEqual(plain(WALK.strokes))
    expect(page().guide).toEqual({ ...WALK.guide, strokes: page().guide?.strokes })
    expect(plain(page().guide!.strokes)).toEqual(plain(WALK.guide.strokes))
    expect(page().holds).toEqual(WALK.holds)
  })

  it('goes to a friend who joins as a guide, every stroke under its own name', async () => {
    let source: Parameters<typeof drawParty.setPictureSource>[0] = null
    vi.spyOn(drawParty, 'setPictureSource').mockImplementation((fn) => {
      source = fn ?? source
    })
    /* the sketch drawn first, so the order they are kept in is not the order they are sent in */
    await open({
      strokes: [
        line(SKETCH, undefined, 0.5, 0.5, { l: 1, id: 'me:901' }),
        line(RED, undefined, 0.1, 0.1, { id: 'me:902' }),
      ],
      layerNames: ['body', 'sketch'],
    })
    await makeGuide()
    const sent = source!()!
    const got = readDrawing(sent.packed)!
    expect(got.strokes.map((s, i) => [s.c, sent.ids[i]])).toEqual([[RED, 'me:902']])
    expect(got.guide!.strokes.map((s, i) => [s.c, sent.ids[got.strokes.length + i]])).toEqual([
      [SKETCH, 'me:901'],
    ])
  })

  it('is taken back on a friend’s page too when you undo it', async () => {
    await open(page2)
    const said: LayerOp[] = []
    vi.spyOn(drawParty, 'layers').mockImplementation((op) => void said.push(op))
    await makeGuide()
    await undo()
    expect(said).toEqual([
      { k: 'guide', i: 1, on: true },
      { k: 'guide', i: 1, on: false },
    ])
  })

  /**
   * A friend's change, handed to the room the way the party hands it over.
   *
   * ⚠️ TOGETHER IN ONE ACT WHEN SEVERAL ARE GIVEN, because that is how one Undo of theirs arrives:
   * one message behind the other, with no render in between.
   */
  const friend = () => {
    let lay: Parameters<typeof drawParty.setLayerHandler>[0] = null
    let draws: Parameters<typeof drawParty.setHandler>[0] = null
    vi.spyOn(drawParty, 'setLayerHandler').mockImplementation((fn) => {
      lay = fn ?? lay
    })
    vi.spyOn(drawParty, 'setHandler').mockImplementation((fn) => {
      draws = fn ?? draws
    })
    const said: unknown[] = []
    vi.spyOn(drawParty, 'layers').mockImplementation((op) => void said.push(op))
    vi.spyOn(drawParty, 'send').mockImplementation((s) => void said.push(s.id))
    vi.spyOn(drawParty, 'undo').mockImplementation((id) => void said.push(`- ${id}`))
    const does = async (...what: (LayerOp | Stroke)[]) => {
      act(() => {
        for (const w of what)
          if ('k' in w && !('t' in w)) lay!(w as LayerOp)
          else draws!(w as Stroke, 'pal')
      })
      await settle()
    }
    return { said, does }
  }

  /* ⚠️ THE STEP IS A PICTURE FROM BEFORE THEY SAID SO. Undoing a line of yours put the sketch back
     into the drawing on both screens, with nothing on either to say it had */
  it('that a friend made stays one when you undo a line of your own', async () => {
    const { said, does } = friend()
    await open({ ...page2, strokes: [...page2.strokes, line(GOLD, 0)] })
    await drag([0.2, 0.2], [0.6, 0.6])
    await does({ k: 'guide', i: 1, on: true }, { k: 'ticks', f: 0, n: 6 })
    expect([page().guide?.strokes.map((s) => s.c), page().holds]).toEqual([[SKETCH], { '0': 6 }])
    said.length = 0
    await undo()
    expect(page().strokes.map((s) => s.c)).toEqual([RED, GOLD])
    expect([page().guide?.strokes.map((s) => s.c), page().holds]).toEqual([[SKETCH], { '0': 6 }])
    expect(said).toEqual([expect.stringMatching(/^- me:/)])
    await redo()
    expect([page().guide?.strokes.map((s) => s.c), page().holds]).toEqual([[SKETCH], { '0': 6 }])
  })

  it('that you deleted goes back between the same two layers, there as well as here', async () => {
    const { said, does } = friend()
    await open({
      strokes: [
        line(RED, undefined),
        line(SKETCH, undefined, 0.5, 0.5, { l: 1, id: 'me:801' }),
        line(BLUE, undefined, 0.3, 0.3, { l: 2 }),
      ],
      layerNames: ['body', 'sketch', 'hat'],
    })
    await makeGuide()
    await press('Delete sketch')
    await answer('Delete layer')
    expect(page().layerNames).toEqual(['body', 'hat'])
    /* what they draw on the hat while it is one lower down */
    await does(line(GREEN, undefined, 0.1, 0.1, { l: 1, id: 'pal:1' }))
    said.length = 0
    await undo()
    expect(said).toEqual([{ k: 'open', i: 1, name: 'sketch', guide: true }, 'me:801'])
    expect(page().guide?.strokes.map((s) => s.c)).toEqual([SKETCH])
    expect(page().strokes.map((s) => [s.c, s.l ?? 0])).toEqual([
      [RED, 0],
      [BLUE, 2],
      [GREEN, 2],
    ])
  })

  it('and the lines on it, arriving together, are both there', async () => {
    const { does } = friend()
    await open({ strokes: [line(RED, undefined)], layerNames: ['body'] })
    await does(
      { k: 'open', i: 0, name: 'sketch', guide: true },
      line(SKETCH, undefined, 0.1, 0.1, { l: 0, id: 'pal:1' }),
      { k: 'add', name: 'hat' },
      line(BLUE, undefined, 0.1, 0.1, { l: 2, id: 'pal:2' }),
      { k: 'name', i: 1, name: 'cat' },
    )
    expect(page().guide?.strokes.map((s) => s.c)).toEqual([SKETCH])
    expect(page().strokes.map((s) => [s.c, s.l ?? 0])).toEqual([
      [RED, 1],
      [BLUE, 2],
    ])
    expect(chip('cat')).toBeTruthy()
  })

  it('can be deleted when it is the only layer over the drawing', async () => {
    await open({
      strokes: [line(RED, undefined), line(SKETCH, undefined, 0.5, 0.5, { l: 1 })],
      layerNames: ['body', 'sketch'],
    })
    await makeGuide()
    await press('Delete sketch')
    await answer('Delete layer')
    expect([page().layerNames, page().guide, page().strokes.map((s) => s.c)]).toEqual([
      ['body'],
      undefined,
      [RED],
    ])
  })

  it('is not in the parts a minion is said to have', async () => {
    await open({
      strokes: [line(RED, undefined), line(SKETCH, undefined, 0.5, 0.5, { l: 1 })],
      layerNames: ['body', 'wing'],
    })
    await press('🐾 Make a minion')
    await press('Keep drawing')
    const sofar = () => screen.getByText(/^So far: /).textContent
    expect(sofar()).toMatch(/body .*, wing flaps/)
    await press(/^wing/)
    await press('Guide layer')
    expect(sofar()).toMatch(/^So far: body /)
    expect(sofar()).not.toContain('wing')
  })
})

describe('+ layer', () => {
  it('undone, leaves you on a layer that is there', async () => {
    await open({ strokes: [line(RED, undefined)], layerNames: ['body'] })
    await press('+ layer')
    expect(document.querySelectorAll('.paint-layer')).toHaveLength(2)
    await undo()
    expect(document.querySelectorAll('.paint-layer')).toHaveLength(1)
    expect(document.querySelector('.paint-layer.is-on')?.textContent).toContain('body')
    await drag([0.2, 0.2], [0.6, 0.6])
    expect(page().strokes.map((s) => s.l ?? 0)).toEqual([0, 0])
    expect(document.querySelectorAll('.paint-layer')).toHaveLength(1)
  })
})

describe('opening a picture', () => {
  it('starts at its first frame, and undoing that does not leave you past the end', async () => {
    saveArt({ v: 1, name: 'Two', ratio: 1, bg: null, strokes: [line(GREEN, 0), line(BLUE, 1)] })
    const six = Array.from({ length: 6 }, (_, f) => line(RED, f))
    await open({ strokes: [line(GOLD, 0)] })
    await press('🎬 Frames')
    for (let i = 0; i < 5; i++) await press('+ Blank frame')
    expect(reelAt()).toBe('6 / 6')
    await press(/Gallery/)
    await press('Open')
    expect(reelAt()).toBe('1 / 2')
    cleanup()

    /* and the other way round: the one before is the short one */
    await open({ strokes: [line(GREEN, 0), line(BLUE, 1)] })
    saveArt({ v: 1, name: 'Six', ratio: 1, bg: null, strokes: six })
    await press('🎬 Frames')
    await press(/Gallery/)
    await press('Open')
    for (let i = 0; i < 5; i++) await press('▶')
    expect(reelAt()).toBe('6 / 6')
    await undo()
    expect(reelAt()).toBe('1 / 2')
  })
})

describe('Bake to frames', () => {
  const start = {
    strokes: [
      line(BLUE, undefined, 0.8),
      line(RED, 0, 0.1),
      line(RED, 1, 0.5),
      line(GOLD, 2, 0.3, 0.7),
    ],
    holds: { '0': 4 },
    poses: { '2': 'down' },
    fps: 6,
  }
  const bake = async (between: string, fps: string) => {
    await press('〰 Morph')
    fireEvent.change(screen.getByRole('slider', { name: /Between keys/ }), {
      target: { value: between },
    })
    fireEvent.change(screen.getByRole('slider', { name: /Speed/ }), { target: { value: fps } })
    await settle()
    const said = document.querySelector('.paint-morph-bake')?.textContent
    await press('Bake to frames')
    return said
  }

  it('makes the reel it says it will, and one Undo puts everything back, the speed too', async () => {
    await open(start)
    /* two frames each way round with three between is eight, and the named one still follows them */
    expect(await bake('3', '30')).toBe(
      'Bake to framesMakes 9 frames. A drawing holds 60. Undo takes it back. Plays at 24 fps, the most a drawing can.',
    )
    expect(screen.queryByRole('region', { name: 'Morph' })).toBeNull()
    expect(reelAt()).toBe('1 / 9')
    expect(reel(page().strokes)).toEqual([...Array(8).fill(RED), GOLD])
    expect([page().holds, page().poses, page().fps]).toEqual([undefined, { '8': 'down' }, 24])

    await undo()
    expect(plain(page().strokes)).toEqual(plain(start.strokes))
    expect([page().holds, page().poses, page().fps]).toEqual([start.holds, start.poses, 6])

    await redo()
    expect([reel(page().strokes).length, page().fps, page().holds]).toEqual([9, 24, undefined])
  })

  it('is refused while drawing together, and the drawing is left alone', async () => {
    const on = { ...drawParty.getState(), on: true }
    vi.spyOn(drawParty, 'getState').mockReturnValue(on)
    await open(start)
    await press('〰 Morph')
    expect(grey('Bake to frames')).toBe(true)
    expect(document.querySelector('.paint-morph-bake')?.textContent).toContain(
      'Not while drawing together. Stop sharing first.',
    )
  })
})

describe('+ Layer', () => {
  it('brings a kept picture in on a layer of its own, and one Undo takes it off again', async () => {
    saveArt({ v: 1, name: 'Bush', ratio: 1, bg: '#ffffff', strokes: [line(GREEN, undefined)] })
    const start = { strokes: [line(RED, 0), line(GOLD, 1)], holds: { '1': 3 }, fps: 5 }
    await open({ ...start, layerNames: ['hero'], poses: { '0': 'hurt' } })
    await press(/Gallery/)
    await press('+ Layer')
    expect(page().layerNames).toEqual(['hero', 'Bush'])
    expect(page().strokes.map((s) => [s.c, s.l ?? 0, s.f])).toEqual([
      [RED, 0, 0],
      [GOLD, 0, 1],
      [GREEN, 1, undefined],
    ])
    /* the paper it was drawn on stays behind */
    expect(page().bg).toBeNull()
    expect(document.querySelector('.paint-layer.is-on')?.textContent).toContain('Bush')
    expect(screen.getByText('“Bush” is on a new layer.')).toBeTruthy()

    await undo()
    expect(plain(page().strokes)).toEqual(plain(start.strokes))
    expect(page().layerNames).toEqual(['hero'])
    expect([page().holds, page().poses, page().fps]).toEqual([{ '1': 3 }, { '0': 'hurt' }, 5])
  })

  it('says why when it will not go, under the list, and changes nothing', async () => {
    saveArt({ v: 1, name: 'Bush', ratio: 1, bg: null, strokes: [line(GREEN, undefined)] })
    await open({ strokes: [line(RED, undefined, 0.1, 0.1, { l: 23 })] })
    await press(/Gallery/)
    await press('+ Layer')
    expect(document.querySelector('.paint-shot-open')?.textContent).toContain(
      'That would make 25 layers. A drawing holds 24.',
    )
    expect(page().strokes.map((s) => s.c)).toEqual([RED])
  })
})

describe('Open a shot file', () => {
  const choose = async (text: string) => {
    if (!document.querySelector('.paint-gallery')) await press(/Gallery/)
    const input = screen.getByLabelText('Open a shot file')
    fireEvent.change(input, { target: { files: [new File([text], 'walk.json')] } })
    await settle()
  }
  const shotOf = (d: Drawing) => (packShot(d) as { text: string }).text

  it('puts the whole drawing on the page, unsaved, under a name nothing of yours has', async () => {
    saveArt({ v: 1, name: 'Walk', ratio: 1, bg: null, strokes: [line(GREEN, undefined)] })
    await open({ strokes: [line(RED, undefined)] })
    await choose(shotOf(WALK))
    expect(plain(page().strokes)).toEqual(plain(WALK.strokes))
    expect([page().holds, page().poses, page().hits, page().acts, page().spells]).toEqual([
      SHARED.holds,
      WALK.poses,
      WALK.hits,
      WALK.acts,
      WALK.spells,
    ])
    expect([page().bg, page().fps, page().ratio]).toEqual([WALK.bg, WALK.fps, WALK.ratio])
    expect(page().guide).toBeUndefined()
    /* keeping it must not replace your own "Walk" */
    expect(page().name).toBe('walk 2')
    expect(document.querySelector('.paint-shot-open')?.textContent).toContain(
      'Opened “walk 2”. Press Keep to add it to your gallery.',
    )
    /* unsaved: the browser is asked to hold the page */
    const leaving = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(leaving)
    expect(leaving.defaultPrevented).toBe(true)

    await undo()
    expect(page().strokes.map((s) => s.c)).toEqual([RED])
  })

  it('opens nothing at all from a damaged one, and says so', async () => {
    await open({ strokes: [line(RED, undefined)] })
    await choose(shotOf(WALK).replace('"ho":{"0":3', '"ho":{"0":99'))
    expect(document.querySelector('.paint-shot-open')?.textContent).toContain(
      'That shot file is damaged, so nothing was opened.',
    )
    expect(page().strokes.map((s) => s.c)).toEqual([RED])
    expect(grey('↶ Undo')).toBe(true)
  })
})

describe('a page with only a guide on it', () => {
  it('has nothing to download, and Keep says so rather than keeping an empty picture', async () => {
    await open({ strokes: [line(SKETCH, undefined)] })
    await press('Guide layer')
    expect(grey('⤓ Download')).toBe(true)
    await press('⬇ Keep')
    await answer('Keep it', 'Trace')
    expect(gallery()).toEqual([])
    expect(screen.getByText('Nothing to keep yet.')).toBeTruthy()
  })
})

describe('a minion that is only a sketch so far', () => {
  const step = () => document.querySelector('.paint-pet-guide strong')?.textContent
  const on = () => document.querySelector('.paint-layer.is-on')?.textContent

  it('has no moving picture of nothing beside the steps, and gets one with its first line', async () => {
    await open({ strokes: [line(SKETCH, undefined)], layerNames: ['sketch', 'torso'] })
    await press('Guide layer')
    await press('🐾 Make a minion')
    const moving = () => document.querySelector('.paint-pet-preview')
    expect(document.querySelector('.paint-pet-guide')).toBeTruthy()
    expect(moving()).toBeNull()
    /* on the empty layer that was already there, and still waiting for a body */
    expect([step(), page().layerNames]).toEqual(['1 · Draw the body.', ['', 'torso']])
    expect(on()).toContain('torso')
    await drag([0.2, 0.2], [0.6, 0.6])
    expect(moving()).toBeTruthy()
    expect(step()).not.toBe('1 · Draw the body.')
    expect(page().guide?.names).toEqual(['sketch'])
  })

  it('is given a layer to draw the body on when the sketch is the only one', async () => {
    await open({ strokes: [line(SKETCH, undefined)] })
    await press('Guide layer')
    await press('🐾 Make a minion')
    expect([step(), page().layerNames]).toEqual(['1 · Draw the body.', ['', 'body']])
    await drag([0.2, 0.2], [0.6, 0.6])
    expect(page().strokes.map((s) => s.l)).toEqual([1])
    expect(page().guide).toMatchObject({ layers: [0], names: [''] })
  })

  it('takes the drawing for the body when both are there, whichever you were on', async () => {
    const strokes = [
      line(SKETCH, undefined),
      line(RED, undefined, 0.5, 0.5, { l: 1 }),
      line(GOLD, undefined, 0.7, 0.7, { l: 2 }),
    ]
    await open({ strokes })
    await press(/^Layer 1/)
    await press('Guide layer')
    await press('🐾 Make a minion')
    await press('Keep drawing')
    expect(page().layerNames).toEqual(['', 'body', ''])
    expect(page().guide?.names).toEqual([''])
    expect(step()).not.toBe('1 · Draw the body.')
  })

  it('is not asked about, and an Undo that brings only the sketch back does not ask either', async () => {
    await open({ strokes: [line(SKETCH, undefined)], layerNames: ['sketch', 'torso'] })
    await press('Guide layer')
    await press('🐾 Make a minion')
    const asked = () => screen.queryByRole('button', { name: 'Keep drawing' })
    expect(asked()).toBeNull()
    await press('🐾 Make a minion')
    await press('✕ Clear')
    await answer('Clear it')
    await press('🐾 Make a minion')
    await undo()
    expect(page().guide?.strokes).toHaveLength(1)
    expect([asked(), step()]).toEqual([null, '1 · Draw the body.'])
    /* and you are put on a layer that is in the picture, not on the sketch */
    expect(on()).toContain('torso')
  })

  it('goes on waiting for a body while you are only sketching', async () => {
    await open({})
    await press('🐾 Make a minion')
    await press('Guide layer')
    await drag([0.2, 0.2], [0.6, 0.6])
    expect(step()).toBe('1 · Draw the body.')
    /* and does not take the sketch away from you to say so */
    expect(on()).toContain('guide')
    await press('Guide layer')
    expect(step()).not.toBe('1 · Draw the body.')
  })
})

/**
 * What goes on which canvas.
 *
 * ⚠️ A CANVAS THAT WRITES DOWN WHAT IT IS ASKED. Every colour a stroke is painted in, and every
 * canvas laid on the board with how strongly and which side of what is there. It draws nothing.
 */
describe('the sheets the board is made of', () => {
  type Laid = { inks: string[]; parts: Laid[]; alpha: number; under: boolean }
  type Pad = { inks: Set<string>; laid: Laid[] }
  const pads = new WeakMap<HTMLCanvasElement, { pad: Pad; ctx: unknown }>()
  const ORANGE = '#9a3412'
  const AZURE = '#1e40af'
  const padOf = (c: HTMLCanvasElement) => {
    let at = pads.get(c)
    if (at) return at
    const pad: Pad = { inks: new Set(), laid: [] }
    const state: Record<string, unknown> = {
      canvas: c,
      globalAlpha: 1,
      globalCompositeOperation: 'source-over',
    }
    const acts: Record<string, unknown> = {
      /* the painter clears before it paints, so what is left is what the last painting put there */
      clearRect: () => {
        pad.inks.clear()
        pad.laid.length = 0
      },
      /* ⚠️ what is on it NOW, not which canvas it is: the ghosts are each made on the same one */
      drawImage: (from: HTMLCanvasElement) => {
        const on = padOf(from).pad
        pad.laid.push({
          inks: [...new Set([...on.inks, ...on.laid.flatMap((l) => l.inks)])],
          parts: [...on.laid],
          alpha: state.globalAlpha as number,
          under: state.globalCompositeOperation === 'destination-over',
        })
      },
      getTransform: () => ({}),
      measureText: () => ({ width: 10 }),
      createLinearGradient: () => ({ addColorStop() {} }),
      createRadialGradient: () => ({ addColorStop() {} }),
      getImageData: () => ({ data: new Uint8ClampedArray(4), width: 1, height: 1 }),
    }
    const ctx = new Proxy(state, {
      get: (t, k: string) => acts[k] ?? (k in t ? t[k] : () => undefined),
      set: (t, k: string, v) => {
        t[k] = v
        if ((k === 'strokeStyle' || k === 'fillStyle') && typeof v === 'string') pad.inks.add(v)
        return true
      },
    })
    at = { pad, ctx }
    pads.set(c, at)
    return at
  }
  const known = [RED, GREEN, BLUE, GOLD, SKETCH, ORANGE, AZURE]
  const sheets = (laid: Laid[]) =>
    laid.map((l) => ({
      inks: l.inks.filter((c) => known.includes(c)),
      alpha: Math.round(l.alpha * 100) / 100,
      under: l.under,
    }))
  const board = () => padOf(document.querySelector<HTMLCanvasElement>('.paint-canvas')!).pad.laid

  beforeEach(() => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (
      this: HTMLCanvasElement,
    ) {
      return padOf(this).ctx as never
    } as never)
  })

  it('lays the guide over the page at part strength, and never in the page itself', async () => {
    await open({
      strokes: [line(RED, undefined), line(SKETCH, undefined, 0.5, 0.5, { l: 1 })],
      layerNames: ['body', 'sketch'],
    })
    /* before: one sheet, with both on it at full strength */
    expect(sheets(board())).toEqual([{ inks: [RED, SKETCH], alpha: 1, under: false }])
    await press(/^sketch/)
    await press('Guide layer')
    expect(sheets(board())).toEqual([
      { inks: [RED], alpha: 1, under: false },
      { inks: [SKETCH], alpha: 0.45, under: false },
    ])
  })

  it('shows the frames either side underneath, in two colours, and only on a sheet of their own', async () => {
    await open({
      strokes: [line(GOLD, undefined), line(RED, 0), line(GREEN, 1), line(BLUE, 2)],
      bg: '#ffffff',
    })
    await press('🎬 Frames')
    await press('▶')
    const [first, ghosts, ...rest] = board()
    /* the dropper and the bucket read the first of these: this frame and the background, no ghost */
    expect(sheets([first])).toEqual([{ inks: [GOLD, GREEN], alpha: 1, under: false }])
    expect([ghosts.under, rest]).toEqual([true, []])
    /* the frame before in the one colour and the frame after in the other, never each other's */
    expect(sheets(ghosts.parts)).toEqual([
      { inks: [RED, ORANGE], alpha: 0.8, under: false },
      { inks: [BLUE, AZURE], alpha: 0.8, under: false },
    ])

    /* with both turned right down there is nothing under the page at all */
    fireEvent.change(screen.getByRole('slider', { name: /^Onion before/ }), {
      target: { value: '0' },
    })
    fireEvent.change(screen.getByRole('slider', { name: /^Onion after/ }), {
      target: { value: '0' },
    })
    await settle()
    expect(board()).toHaveLength(1)
  })

  /* ⚠️ Start fresh, beside it, deletes what the picture is of */
  it('shows unsaved work that is only a sketch as that sketch, when it is offered back', async () => {
    const thumb = async (strokes: Stroke[]) => {
      const guide = { layers: [1], names: ['sketch'], strokes: [line(SKETCH, undefined)] }
      const session = { strokes, bg: null, hidden: [], layerNames: [], guide }
      vi.spyOn(drafts, 'read').mockResolvedValue({ at: 0, body: { session, minion: false } })
      await open({})
      const inks = padOf(document.querySelector<HTMLCanvasElement>('.paint-offer .art-thumb')!).pad
      cleanup()
      return known.filter((c) => inks.inks.has(c))
    }
    expect(await thumb([])).toEqual([SKETCH])
    /* and with a drawing over it, the drawing: it is what the picture will be */
    expect(await thumb([line(RED, undefined)])).toEqual([RED])
  })

  it('shows a blank last frame as the background alone, not as the frame before it', async () => {
    await open({ strokes: [line(GOLD, undefined), line(RED, 0), line(GREEN, 1)] })
    await press('🎬 Frames')
    await press('▶')
    await press('+ Blank frame')
    expect(sheets([board()[0]])[0].inks).toEqual([GOLD])
  })
})

/* the panel the room opens for a file of the drawing itself */
describe('Download as a shot file', () => {
  it('offers it beside the pictures, with nothing to choose about its size', async () => {
    await open({ strokes: [line(RED, 0), line(GREEN, 1)] })
    await press('⤓ Download')
    const panel = document.querySelector<HTMLElement>('.paint-save')!
    expect(panel.querySelector('.paint-save-sizes')).toBeTruthy()
    fireEvent.click(within(panel).getByRole('button', { name: 'Shot file' }))
    await settle()
    expect(panel.textContent).toContain(
      'Every frame, layer and hold, as a .json file you can open here again. Guide layers are left out.',
    )
    expect(panel.querySelector('.paint-save-sizes')).toBeNull()
    expect(within(panel).queryByRole('slider')).toBeNull()
  })

  it('saves it under the name the drawing has, for whoever opens it', async () => {
    const files: Blob[] = []
    vi.spyOn(URL, 'createObjectURL').mockImplementation((b) => {
      files.push(b as Blob)
      return 'blob:kept'
    })
    await open({ strokes: [line(RED, 0), line(GREEN, 1)], name: 'pond', holds: { '1': 4 } })
    await press('⤓ Download')
    await press('Shot file')
    await press('⤓ Save the file')
    expect(files).toHaveLength(1)
    const got = await readShotFile(files[0])
    expect(got).toMatchObject({ name: 'pond', holds: { '1': 4 } })
    expect(document.querySelector('.paint-save-made')?.textContent).toMatch(/pond-\d{8}\.json/)
  })
})
