// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { StrictMode, useEffect, useRef, useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { PaintRoom } from './PaintRoom'
import { InCanvasWindow } from '../circuit/ui/canvasContext'
import { paintSession, type PaintSession } from '../draw/session'
import { EMPTY_SIG } from '../draw/paintDraft'
import type { Drawing, Stroke } from '../draw/strokes'
import { goHere, whenFollowed } from '../nav/followHere'
import { minionErrand, MINIONS_AT, sectionOf, type Section } from '../nav/places'
import { saveMap } from '../park/maps'

/**
 * "Make a minion" pressed in the Games window with Paint already open beside it (OPEN-DECISIONS
 * §103). PaintRoom.errand.test.tsx has the errand that opens Paint; here Paint is on the page
 * before the press, which on the canvas is the ordinary case.
 *
 * ⚠️ App IS STOOD IN FOR, as that file does it, WITH ITS RULE ABOUT THE KEYBOARD AS WELL. On a change
 * of room App gives <main> the focus unless it is in there already (App.tsx), and a canvas window is
 * never in there. Without that rule here, a question that lost the keyboard to it would pass.
 */

/* the map maker asks on mount whether anybody is signed in, as in PaintRoom.errand.test.tsx */
vi.mock('../finance/client', () => ({
  getSupabaseClient: () => ({
    rpc: () => Promise.resolve({ data: [], error: null }),
    auth: { getSession: () => Promise.resolve({ data: { session: null }, error: null }) },
  }),
  getSupabaseClientOrNull: () => null,
}))

/* the draft store, in memory, as PaintRoom.guide.test.tsx has it: what becomes of an unsaved map is
   one of the things asked here */
const draftRows = vi.hoisted(() => new Map<string, unknown>())
vi.mock('../drafts/device', async () => {
  const { makeDrafts, memoryBackend } = await import('../drafts/drafts')
  return { drafts: makeDrafts(memoryBackend(draftRows), () => 'u1') }
})

const SIGNED_OUT = { financeOn: true, authed: false, suspended: false }
/* ⚠️ a plain wait, never an async act(): see the top of PaintRoom.guide.test.tsx */
const settle = () => new Promise<void>((r) => setTimeout(r, 30))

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
  const before = useRef(active)
  useEffect(() => {
    if (before.current === active) return
    before.current = active
    const main = document.getElementById('content')
    if (main && !main.contains(document.activeElement)) main.focus({ preventScroll: true })
  }, [active])
  return (
    <>
      {canvas && (
        <InCanvasWindow.Provider value={{ inWindow: true, paneId: 'paint' }}>
          <div data-testid="plane">
            <div data-testid="window">
              <div className="cz-body">
                <PaintRoom viewer={SIGNED_OUT} />
              </div>
            </div>
          </div>
        </InCanvasWindow.Provider>
      )}
      <main id="content" tabIndex={-1}>
        {!canvas && active === 'paint' && <PaintRoom viewer={SIGNED_OUT} />}
        <p data-testid="active">{active}</p>
      </main>
    </>
  )
}

const stroke: Stroke = { t: 'brush', c: '#222', a: 1, w: 0.03, p: [0.2, 0.2, 0.5, 0.5, 0.7, 0.3] }
const BLANK: PaintSession = { strokes: [], bg: null, hidden: [], layerNames: [] }
const DRAWN: PaintSession = { ...BLANK, strokes: [stroke] }

/** the site with the hands in the Games window, and Paint open beside it holding `page` */
async function beside(page: PaintSession = DRAWN, { canvas = true, strict = false } = {}) {
  paintSession.keep(page)
  window.location.hash = '#games'
  await settle()
  const view = render(<Site canvas={canvas} />, { wrapper: strict ? StrictMode : undefined })
  await settle()
  return view
}

const SCRAP = '#games?play=fight&bout=bcdfgh'
const PARK = '#games?play=park&park=somebody'
/** a press on a link in another window: the bar and App told, as followHere does it */
const follow = async (link: `#${string}`) => {
  act(() => goHere(link))
  await settle()
}
const makeMinion = (from = '#games') => follow(minionErrand(from))
const makeMap = () => follow('#paint?make=map')

const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }))
const questions = () => screen.queryAllByRole('group', { name: 'Make a minion' })
const atBody = () => screen.queryByText('1 · Draw the body.')
const atPick = () => screen.queryByText('Add a part that moves.')
const atHead = () => screen.queryByText('Draw the head.')
const at = () => [window.location.hash, screen.getByTestId('active').textContent]

/** press Save minion and give it a name. The save is after the answer, so it is waited for */
async function save(name: string) {
  fireEvent.click(screen.getAllByRole('button', { name: /Save minion/ })[0])
  const box = within(await screen.findByRole('dialog', { name: 'What is your minion called?' }))
  fireEvent.change(box.getByLabelText('Name'), { target: { value: name } })
  fireEvent.click(box.getByRole('button', { name: 'Save minion' }))
  await settle()
}

afterEach(async () => {
  cleanup()
  /* leaving a room writes its draft; let that land before the store is emptied */
  await settle()
  draftRows.clear()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  paintSession.keep(BLANK)
  paintSession.setBaseline(EMPTY_SIG)
  localStorage.clear()
  window.location.hash = ''
  await settle()
})

describe('Make a minion, pressed beside an open Paint', () => {
  it('asks about the drawing there, and saving goes back to the link they came by', async () => {
    await beside()
    expect(questions()).toEqual([])
    await makeMinion(SCRAP)
    expect(questions()).toHaveLength(1)
    /* the question has the keyboard, and not the page App moved it to */
    expect(document.activeElement).toBe(questions()[0])

    press('Keep drawing')
    await save('Rex')
    expect(at()).toEqual([SCRAP, 'games'])
  })

  it('goes straight to the body on an empty page', async () => {
    await beside(BLANK)
    await makeMinion()
    expect([questions().length, !!atBody()]).toEqual([0, true])
  })

  /* ⚠️ the bar still names the errand, so a plain link would be no navigation at all */
  it('opens the guide again when it is pressed again, with the bar where it was', async () => {
    await beside(BLANK)
    await makeMinion()
    press('🐾 Make a minion')
    expect(atBody()).toBeNull()
    await makeMinion()
    expect(atBody()).not.toBeNull()
  })

  /* ⚠️ after a save the step before this one is the errand, so the first Back lands on it with the
     finished creature still on the page. Back is not a press */
  it('is not started by Back onto an errand that is finished', async () => {
    await beside()
    await makeMinion(SCRAP)
    press('Keep drawing')
    await save('Rex')
    window.location.hash = minionErrand(SCRAP)
    await settle()
    expect(at()).toEqual([minionErrand(SCRAP), 'paint'])
    expect([questions().length, atBody(), atPick()]).toEqual([0, null, null])

    /* and a minion made by hand from here is nobody's errand, so it stays */
    press('🐾 Make a minion')
    press('Keep drawing')
    await save('Bolt')
    expect(at()).toEqual([minionErrand(SCRAP), 'paint'])
  })

  /* ⚠️ THE PRESS THAT OPENS PAINT STARTS IT ONCE. Its hashchange arrives after the room is up */
  it('is started once by the press that opens Paint', async () => {
    await beside(DRAWN, { canvas: false })
    act(() => goHere(minionErrand(SCRAP)))
    press('Keep drawing')
    await settle()
    expect([questions().length, !!atPick()]).toEqual([0, true])
    await save('Rex')
    expect(at()).toEqual([SCRAP, 'games'])
  })

  it('asks once in StrictMode too, and stops listening when Paint is closed', async () => {
    const calls = (on: 'addEventListener' | 'removeEventListener') => {
      const spy = vi.spyOn(window, on)
      return () => spy.mock.calls.filter(([what]) => what === 'yaya:followed').length
    }
    const began = calls('addEventListener')
    const ended = calls('removeEventListener')
    const { unmount } = await beside(DRAWN, { strict: true })
    await makeMinion()
    expect(questions()).toHaveLength(1)
    unmount()
    expect(began()).toBeGreaterThan(1)
    expect(ended()).toBe(began())
  })
})

describe('with the guide already open', () => {
  const toPick = () => {
    press('🐾 Make a minion')
    press('Keep drawing')
  }
  it.each([
    ['the body', BLANK, () => press('🐾 Make a minion'), atBody],
    [
      'a part',
      DRAWN,
      () => {
        toPick()
        press('Head, not drawn')
      },
      atHead,
    ],
    ['the parts', DRAWN, toPick, atPick],
  ])('at %s, it stays there and asks nothing', async (_, page, open, step) => {
    await beside(page)
    open()
    expect(step()).not.toBeNull()
    await makeMinion(SCRAP)
    expect([!!step(), questions().length]).toEqual([true, 0])
  })

  it('saves to the newest link, and not the one before it', async () => {
    await beside()
    await makeMinion(SCRAP)
    press('Keep drawing')
    await makeMinion(PARK)
    await save('Rex')
    expect(at()).toEqual([PARK, 'games'])
  })

  /* the tall guide is below the fold of a narrow window as often as not */
  it('is brought back into view', async () => {
    await beside()
    toPick()
    const brought = vi.spyOn(Element.prototype, 'scrollIntoView').mockImplementation(() => {})
    await makeMinion()
    expect(brought.mock.contexts).toEqual([document.querySelector('.paint-pet-guide')])
  })
})

describe('with the question already up', () => {
  it('leaves it, and gives it the keyboard', async () => {
    await beside()
    await makeMinion()
    /* the hands go back to the other window */
    screen.getByTestId('active').parentElement!.focus()
    await makeMinion(SCRAP)
    expect(questions()).toHaveLength(1)
    expect(document.activeElement).toBe(questions()[0])
    press('Keep drawing')
    await save('Rex')
    expect(at()).toEqual([SCRAP, 'games'])
  })

  /* ⚠️ Undo brings the question back too, and Undo is pressed again and again (see askTakesFocus): a
     second errand must not leave the question owed a focus that Undo then pays */
  it('and the next Undo keeps the keyboard it had', async () => {
    await beside()
    await makeMinion()
    await makeMinion()
    press('Start fresh')
    const undo = screen.getByRole('button', { name: '↶ Undo' })
    undo.focus()
    fireEvent.click(undo)
    await settle()
    expect(questions()).toHaveLength(1)
    expect(document.activeElement).toBe(undo)
  })
})

describe('with something else in the way of the guide', () => {
  it.each([
    ['the map maker', () => press('🗺 Make a map'), () => !!document.querySelector('.map-maker')],
    [
      'the morph studio',
      () => press('〰 Morph'),
      () => !!screen.queryByRole('region', { name: 'Morph' }),
    ],
    [
      'the Download panel',
      () => press('⤓ Download'),
      () => !!document.querySelector('.paint-save-head'),
    ],
    [
      'the hidden tools',
      () => press('⌃ Tools'),
      () => !!document.querySelector('.paint-wrap.tools-away'),
    ],
  ])('puts %s away, and then asks', async (_, open, there) => {
    await beside()
    open()
    expect(there()).toBe(true)
    await makeMinion()
    expect([there(), questions().length]).toEqual([false, 1])
    expect(document.activeElement).toBe(questions()[0])
  })

  it.each([
    ['the field a minion is walked in', () => press('▶ Walk it around')],
    ['the Download panel', () => press('⤓ Download')],
    ['the hidden tools', () => press('⌃ Tools')],
  ])('and %s with the guide open behind it', async (_, open) => {
    await beside()
    press('🐾 Make a minion')
    press('Keep drawing')
    open()
    await makeMinion()
    const left = ['.paint-save-head', '.tools-away', '.paint-board.is-away'].filter((s) =>
      document.querySelector(s),
    )
    expect([left, !!screen.queryByRole('button', { name: 'Done' }), !!atPick()]).toEqual([
      [],
      false,
      true,
    ])
  })

  /* ⚠️ THE MAP IS PUT AWAY, NOT THROWN AWAY: closing the maker leaves a draft on this device and the
     maker offers it the next time it opens (MapMaker's `wip`) */
  it('and a map that was not kept is offered back', async () => {
    const rock: Drawing = { v: 1, name: 'rock', ratio: 1, bg: null, strokes: [stroke] }
    saveMap({
      v: 1,
      name: 'Garden',
      palette: [rock],
      pieces: [{ art: 0, at: { x: 0.4, y: 0.6 }, wide: 0.2, kind: 'flat', top: 0 }],
      ground: null,
      spawn: null,
      block: null,
      doors: [],
    })
    await beside()
    press('🗺 Make a map')
    await settle()
    fireEvent.click(screen.getByRole('button', { name: /🗺 Garden/ }))
    const called = () => screen.getByLabelText<HTMLInputElement>('What to call it')
    fireEvent.change(called(), { target: { value: 'My garden' } })
    await settle()

    await makeMinion()
    expect(document.querySelector('.map-maker')).toBeNull()
    press('🗺 Make a map')
    await settle()
    press('Bring it back')
    await settle()
    expect(called().value).toBe('My garden')
  })
})

describe('Make a map, pressed beside an open Paint', () => {
  it('opens the map maker, and its button goes back to Minions', async () => {
    await beside()
    await makeMap()
    expect(document.querySelector('.map-maker')).not.toBeNull()
    press('✓ Done — back to Minions')
    await settle()
    expect(at()).toEqual([MINIONS_AT, 'games'])
  })

  it('says so on a maker that was opened by hand, and puts nothing on it away', async () => {
    await beside()
    press('🗺 Make a map')
    const maker = document.querySelector('.map-maker')
    await makeMap()
    expect(document.querySelector('.map-maker')).toBe(maker)
    press('✓ Done — back to Minions')
    await settle()
    expect(at()).toEqual([MINIONS_AT, 'games'])
    /* the errand is over, and the maker is still open in its window: the button closes it again */
    press('✕ Close the map maker')
    expect(document.querySelector('.map-maker')).toBeNull()
  })

  /* ⚠️ the window is as far down as the last press left it, which after a minion is at the guide */
  it.each([
    ['shut', () => {}],
    ['open already, by hand', () => press('🗺 Make a map')],
    ['open already, for a map', makeMap],
  ])('comes in at the top of the map maker, with it %s', async (_, before) => {
    await beside()
    await before()
    const brought = vi.spyOn(Element.prototype, 'scrollIntoView').mockImplementation(() => {})
    await makeMap()
    expect(brought.mock.contexts).toEqual([
      screen.getByRole('button', { name: '✓ Done — back to Minions' }),
    ])
  })

  it('moves nothing when it is opened by hand', async () => {
    await beside()
    const brought = vi.spyOn(Element.prototype, 'scrollIntoView').mockImplementation(() => {})
    press('🗺 Make a map')
    await settle()
    expect(brought).not.toHaveBeenCalled()
  })

  it('is over once a minion is asked for, and a map maker opened by hand says so', async () => {
    await beside()
    await makeMap()
    await makeMinion(SCRAP)
    press('🗺 Make a map')
    const was = at()
    press('✕ Close the map maker')
    await settle()
    expect(document.querySelector('.map-maker')).toBeNull()
    expect(at()).toEqual(was)
  })

  it('takes the place of the morph studio', async () => {
    await beside()
    press('〰 Morph')
    await makeMap()
    expect([
      screen.queryByRole('region', { name: 'Morph' }),
      !!document.querySelector('.map-maker'),
    ]).toEqual([null, true])
  })

  /* ⚠️ a friend's scrap is where a MINION was asked for; the map's button says Minions */
  it('ends at Minions after a minion errand that was for a scrap', async () => {
    await beside()
    await makeMinion(SCRAP)
    await makeMap()
    press('✓ Done — back to Minions')
    await settle()
    expect(at()).toEqual([MINIONS_AT, 'games'])
  })
})

describe('a Paint window that cannot be seen yet', () => {
  /* ⚠️ A MINIMISED WINDOW IS PUT BACK A MOMENT AFTER THE PRESS, and until then nothing in it can take
     the keyboard or be scrolled to. The browser says when it has a size again, which happy-dom never
     does, so that is stood in for */
  it('gets its question, and the keyboard on it, once it is put back', async () => {
    const waiting: (() => void)[] = []
    vi.stubGlobal(
      'ResizeObserver',
      class {
        private tell: () => void
        constructor(tell: () => void) {
          this.tell = tell
        }
        observe(el: Element) {
          if (el.matches('.paint-pet-guide')) waiting.push(this.tell)
        }
        unobserve() {}
        disconnect() {}
      },
    )
    await beside()
    const shell = screen.getByTestId('window')
    shell.style.display = 'none'
    const brought = vi.spyOn(Element.prototype, 'scrollIntoView').mockImplementation(() => {})
    await makeMinion()
    const asked = document.querySelector('.paint-pet-ask')
    expect(asked).not.toBeNull()
    expect([brought.mock.calls.length, document.activeElement === asked]).toEqual([0, false])

    shell.style.display = ''
    act(() => waiting.forEach((tell) => tell()))
    expect(brought.mock.contexts).toEqual([asked])
    expect(document.activeElement).toBe(asked)
  })

  /* ⚠️ the plane the windows lie on can be scrolled by a script and by nothing else, so a scroll that
     reaches it takes every title bar off the top for good */
  it('scrolls its own window to the guide and never the canvas behind it', async () => {
    await beside(BLANK)
    const plane = screen.getByTestId('plane')
    const body = document.querySelector('.cz-body')!
    vi.spyOn(Element.prototype, 'scrollIntoView').mockImplementation(function (this: Element) {
      for (let e = this.parentElement; e; e = e.parentElement) e.scrollTop = 209
    })
    await makeMinion()
    expect([body.scrollTop, plane.scrollTop, document.body.scrollTop]).toEqual([209, 0, 0])
  })
})
