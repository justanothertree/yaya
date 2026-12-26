// @vitest-environment happy-dom
/**
 * The second before the front door's pictures arrive, the moment they do, and the visit on which
 * they never do.
 *
 * The creatures, the park's ground and the measuring ahead of a press are in drawn.tsx, which is
 * fetched on its own, not in the first download (HomeMinion.tsx has why). Every other test file
 * here asks for it before its first test (`picturesFetched`) and so sees the page a second after
 * it is up. This is the file about the second before: what a visitor has while the file is on its
 * way, that nothing moves when it lands, and that a fetch which fails costs the pictures and
 * nothing else.
 *
 * ⚠️ EACH TEST GETS A PAGE THAT HAS NEVER FETCHED ANYTHING. A fetched component is fetched once
 * per page load and remembered, so "before it arrives" can only be seen once in a module's life.
 * `vi.resetModules()` gives each test its own life: the page, React and the testing library are
 * all imported again inside the test, together, so they are one React and not two.
 *
 * ⚠️ THE FILE THAT ARRIVES IS THE REAL ONE. `./drawn` is held at a door this file opens, and then
 * it is the module on disk: nothing about what it draws is stood in for. `poseRoom` and
 * `paintDrawing` are watched, not replaced, in the way landing.boot.test.tsx watches the first:
 * the park's painter is only written down, because happy-dom has no canvas to paint on.
 *
 * What this cannot say is that the box is the same to the pixel once a creature is drawn in it,
 * or how long the wait is on a real connection: both were measured in the Browser pane
 * (docs/2026-12-22-landing-front-door.md).
 */
import type { ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { petBox } from '../pets/rig'

const door = {
  /** settles when the file is let through */
  wait: Promise.resolve() as Promise<void>,
  /** whether it arrives when it is, or fails to */
  arrives: true,
  /** every drawing the painter was asked to measure, in order */
  measured: [] as unknown[],
  /** every drawing the stroke painter was asked to paint, in order */
  painted: [] as unknown[],
  /** the room a pose is said to need, where a test wants one it can see (see below) */
  room: undefined as { x: number; y: number } | undefined,
}

/**
 * The three things this file stands at the door of, put there again for each visit.
 *
 * ⚠️ `vi.doMock` INSIDE THE VISIT, NOT `vi.mock` AT THE TOP. `vi.resetModules()` forgets modules
 * and does not forget what a mock's factory answered: written as `vi.mock`, the first test that
 * let the file through settled the question for every test after it. The door stopped holding
 * anything, "never arrives" arrived, and the copy of drawn.tsx that turned up belonged to an
 * earlier test's page — measured: two tests red, one on a drawing that was equal to the right
 * one and was not it.
 *
 * ⚠️ AND ONE ANSWER CAN BE GIVEN FOR THE PAINTER, BECAUSE HERE ITS OWN IS NOUGHT. `poseRoom`
 * measures with a canvas, and with none it says a pose needs no room at all. So a test that is
 * about the measured room being the one used sets `door.room` to a number nothing else on the
 * page would arrive at. Without it, a creature padded by the written-down room for ever passed
 * every test in this file.
 */
function standAtTheDoor() {
  vi.doMock('./drawn', async () => {
    await door.wait
    if (!door.arrives) throw new Error('the pictures did not arrive')
    return vi.importActual('./drawn')
  })
  vi.doMock('../pets/paint', async () => {
    const real = await vi.importActual<typeof import('../pets/paint')>('../pets/paint')
    return {
      ...real,
      poseRoom: (...args: Parameters<typeof real.poseRoom>) => {
        door.measured.push(args[0])
        return door.room ?? real.poseRoom(...args)
      },
    }
  })
  vi.doMock('../draw/strokes', async () => {
    const real = await vi.importActual<typeof import('../draw/strokes')>('../draw/strokes')
    return {
      ...real,
      paintDrawing: (...args: Parameters<typeof real.paintDrawing>) => {
        door.painted.push(args[1])
      },
    }
  })
}

let idle: Array<() => void> = []
let tidy: (() => void) | undefined

const box: DOMRect = {
  x: 20,
  y: 40,
  left: 20,
  top: 40,
  right: 320,
  bottom: 220,
  width: 300,
  height: 180,
  toJSON: () => ({}),
}

/** a page load: nothing fetched, an idle queue run by hand, and everything on screen */
async function visit({ arrives = true } = {}) {
  vi.resetModules()
  standAtTheDoor()
  door.arrives = arrives
  door.measured.length = 0
  door.painted.length = 0
  door.room = undefined
  let open!: () => void
  door.wait = new Promise<void>((done) => (open = done))

  idle = []
  vi.stubGlobal('requestIdleCallback', (run: () => void) => idle.push(run))
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(box)
  /* a canvas that can be painted, for the park's ground only: a creature's own painter has
     nothing to draw on here, exactly as in every other file */
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (
    this: HTMLCanvasElement,
  ) {
    return (this.classList.contains('home-park-ground') ? {} : null) as never
  })

  const react = await import('react')
  const rtl = await import('@testing-library/react')
  const { EvanCook } = await import('../sections/EvanCook')
  const { HomeMinion } = await import('./HomeMinion')
  const { MinionParts } = await import('./MinionParts')
  const sample = await import('./sampleMinion')
  const { SAMPLE_PARK } = await import('./samplePark')

  /** one idle moment passes */
  const moment = () => rtl.act(() => idle.shift()?.())
  /** as many as it takes for nothing to be waiting */
  const settle = () => {
    for (let n = 0; idle.length && n < 80; n++) moment()
  }
  tidy = () => {
    rtl.cleanup()
    settle()
  }

  /** the room round the page: what a failure nobody caught would land on */
  class Room extends react.Component<{ children: ReactNode }, { broke: boolean }> {
    state = { broke: false }
    static getDerivedStateFromError() {
      return { broke: true }
    }
    render() {
      return this.state.broke ? <p>the room broke</p> : this.props.children
    }
  }

  return {
    rtl,
    EvanCook,
    HomeMinion,
    MinionParts,
    Room,
    sample,
    SAMPLE_PARK,
    moment,
    settle,
    /**
     * The file lands, or fails to, and React has heard.
     *
     * ⚠️ IT WAITS FOR THE FILE AND NOT FOR A TIME. It was 30ms, and on a busy machine the park's
     * ground was then not painted, twice in thirty-three runs of this folder and never by itself
     * (25 Dec 2026). Several pieces of the page ask for the file at once, and one that is answered
     * while it is still loading is handed a half of it, which throws, and the boundary round that
     * picture then gives it up for good: no wait after that would have brought it back.
     */
    land: () =>
      rtl.act(async () => {
        open()
        await import('./drawn').catch(() => {})
        await vi.dynamicImportSettled()
      }),
  }
}

afterEach(() => {
  tidy?.()
  tidy = undefined
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  localStorage.clear()
})

const waiting = (root: ParentNode) => [...root.querySelectorAll('canvas.home-minion-wait')]
const drawn = (root: ParentNode) =>
  [...root.querySelectorAll('.home-minion canvas')].filter(
    (c) => !c.classList.contains('home-minion-wait'),
  )
/** what a waiting creature takes up: its box, and the room round it */
const room = (c: Element) =>
  [
    (c as HTMLElement).style.width,
    (c as HTMLElement).style.height,
    (c.parentElement as HTMLElement).style.padding,
  ].join(' / ')

describe('before the front door’s pictures have been fetched', () => {
  it('everything is there but the drawing: each picture has its box and its name', async () => {
    const { rtl, EvanCook } = await visit()
    const { container } = rtl.render(<EvanCook />)
    /* the one with switches, and the three who stand in the park */
    const boxes = waiting(container)
    expect(boxes.length).toBe(4)
    for (const c of boxes) {
      expect(c.getAttribute('role')).toBe('img')
      expect((c.getAttribute('aria-label') ?? '').length).toBeGreaterThan(8)
      expect(parseFloat((c as HTMLElement).style.width)).toBeGreaterThan(10)
    }
    /* two parks, each a named picture on its own grass */
    const parks = [...container.querySelectorAll('canvas.home-park-ground')]
    expect(parks.length).toBe(2)
    for (const c of parks) {
      expect((c.getAttribute('aria-label') ?? '').length).toBeGreaterThan(20)
      expect((c.parentElement as HTMLElement).style.background).not.toBe('')
    }
    /* and the words and the buttons, which are what the first download is for */
    expect(container.querySelectorAll('h1').length).toBe(1)
    expect(rtl.screen.getByRole('button', { name: 'wing flaps' })).toBeTruthy()
  })

  it('nothing has been measured or painted, and nothing is waiting its turn to be', async () => {
    const { rtl, EvanCook } = await visit()
    rtl.render(<EvanCook />)
    expect(door.measured).toEqual([])
    expect(door.painted).toEqual([])
    expect(idle.length).toBe(0)
  })

  it('a waiting creature takes up the box the rig will give it, at any size', async () => {
    const { rtl, HomeMinion, sample } = await visit()
    const sizes = [31, 57, 84, 100, 124, 132, 200]
    const { container } = rtl.render(
      <>
        {sizes.map((size) => (
          <HomeMinion key={size} size={size} />
        ))}
      </>,
    )
    const boxes = waiting(container) as HTMLElement[]
    expect(boxes.length).toBe(sizes.length)
    sizes.forEach((size, i) => {
      /* the rig's own answer, which the page has not fetched and this file has */
      const { w, h } = petBox(sample.SAMPLE_MINION, size)
      expect(boxes[i].style.width, `width at ${size}`).toBe(`${w}px`)
      expect(boxes[i].style.height, `height at ${size}`).toBe(`${h}px`)
    })
  })

  it('a part can be rubbed out already, and the picture’s name says so', async () => {
    const { rtl, MinionParts } = await visit()
    const { container } = rtl.render(<MinionParts />)
    const wing = rtl.screen.getByRole('button', { name: 'wing flaps' })
    rtl.fireEvent.click(wing)
    expect(wing.getAttribute('aria-pressed')).toBe('false')
    expect(waiting(container).map((c) => c.getAttribute('aria-label'))).toEqual([
      'A sample minion with no wing',
    ])
  })
})

describe('when the pictures arrive', () => {
  it('nothing moves: every creature is still waiting, in the same box with the same name', async () => {
    const { rtl, EvanCook, land } = await visit()
    const { container } = rtl.render(<EvanCook />)
    const before = waiting(container).map((c) => `${c.getAttribute('aria-label')}: ${room(c)}`)
    expect(before.length).toBe(4)
    await land()
    /* the file is here, and the creatures have asked for their turns and not had them */
    expect(idle.length).toBeGreaterThan(0)
    expect(waiting(container).map((c) => `${c.getAttribute('aria-label')}: ${room(c)}`)).toEqual(
      before,
    )
    expect(drawn(container).length).toBe(0)
  })

  it('then each creature is drawn in its turn, and is measured only then', async () => {
    const { rtl, EvanCook, sample, land, settle } = await visit()
    const { container } = rtl.render(<EvanCook />)
    await land()
    expect(door.measured).toEqual([])
    settle()
    expect(waiting(container).length).toBe(0)
    expect(drawn(container).length).toBe(4)
    expect(door.measured).toContain(sample.SAMPLE_MINION)
    expect(door.measured).toContain(sample.SAMPLE_BOSS)
  })

  it('holds each box at the creature’s size, whatever its canvas says before it is painted', async () => {
    /* ⚠️ A CANVAS NOBODY HAS SIZED YET IS 300 BY 150, and the painter sizes its own a frame after
       it is put on the page. Step one's switches stand beside the creature, and for that frame
       they were pushed out of the picture (measured on the built page, 24 Dec 2026). happy-dom
       lays nothing out, so what is held is what holds the box: a size of its own, which is the
       size the creature was waited for in. */
    const { rtl, MinionParts, EvanCook, land, settle } = await visit()
    for (const what of [<MinionParts key="parts" />, <EvanCook key="page" />]) {
      const { container, unmount } = rtl.render(what)
      const size = (c: Element) => [(c as HTMLElement).style.width, (c as HTMLElement).style.height]
      const waitedIn = waiting(container).map(size)
      await land()
      settle()
      const boxes = drawn(container).map((c) => c.parentElement!)
      expect(waitedIn.length).toBeGreaterThan(0)
      expect(boxes.map(size)).toEqual(waitedIn)
      /* and the room round it is outside that size, as it was while the creature was waiting */
      for (const b of boxes) expect(b.style.boxSizing).toBe('content-box')
      unmount()
    }
  })

  it('and the room round a drawn creature is the one that was measured for it', async () => {
    /* ⚠️ NOT THE NUMBER IT WAITED IN. `SAMPLE_ROOM` holds the box open until the painter has had
       its turn; from then on the painter's own answer pads the creature, so a stale constant
       costs a pixel of movement once and never a wingtip outside its box. */
    const { rtl, HomeMinion, sample, land, settle } = await visit()
    door.room = { x: 0.31, y: 0.17 }
    const { container } = rtl.render(<HomeMinion size={100} />)
    const pad = () => (container.querySelector('.home-minion') as HTMLElement).style.padding
    const { w, h } = petBox(sample.SAMPLE_MINION, 100)
    const written = `${Math.round(h * sample.SAMPLE_ROOM.y)}px ${Math.round(w * sample.SAMPLE_ROOM.x)}px`
    /* waiting for the file, and then for its turn: the room written down, both times */
    expect(pad()).toBe(written)
    await land()
    expect(pad()).toBe(written)
    settle()
    /* drawn: the room measured, which here is a number only this test could have given */
    expect(drawn(container).length).toBe(1)
    expect(pad()).toBe(`${Math.round(h * 0.17)}px ${Math.round(w * 0.31)}px`)
  })

  it('the park’s ground is painted, once for each park, from the sample park', async () => {
    const { rtl, EvanCook, SAMPLE_PARK, land } = await visit()
    rtl.render(<EvanCook />)
    expect(door.painted).toEqual([])
    await land()
    expect(door.painted).toEqual([SAMPLE_PARK, SAMPLE_PARK])
  })

  it('a part rubbed out while it was on its way is rubbed out in the creature that arrives', async () => {
    const { rtl, MinionParts, sample, land, settle } = await visit()
    const { container } = rtl.render(<MinionParts />)
    rtl.fireEvent.click(rtl.screen.getByRole('button', { name: 'wing flaps' }))
    await land()
    settle()
    expect(drawn(container).map((c) => c.getAttribute('aria-label'))).toEqual([
      'A sample minion with no wing',
    ])
    expect(door.measured).toContain(sample.hideLayers(sample.SAMPLE_MINION, ['wing']))
  })

  it('and the pictures one press away are measured after it, not before', async () => {
    const { rtl, MinionParts, sample, land, settle } = await visit()
    rtl.render(<MinionParts />)
    /* the sheet is on screen from the first moment, and there is nothing yet to measure with */
    expect(door.measured).toEqual([])
    await land()
    settle()
    for (const name of ['tail', 'wing', 'ear', 'eye'])
      expect(door.measured, name).toContain(sample.hideLayers(sample.SAMPLE_MINION, [name]))
  })
})

describe('if the pictures never arrive', () => {
  it('the page is the same page with empty boxes, and the room round it is untouched', async () => {
    const said = vi.spyOn(console, 'error').mockImplementation(() => {})
    const { rtl, EvanCook, Room, land } = await visit({ arrives: false })
    const { container } = rtl.render(
      <Room>
        <EvanCook />
      </Room>,
    )
    const before = waiting(container).map((c) => `${c.getAttribute('aria-label')}: ${room(c)}`)
    await land()
    /* the fetch did fail, and was heard — or everything below is the page before it tried */
    expect(said).toHaveBeenCalled()
    expect(rtl.screen.queryByText('the room broke')).toBeNull()
    expect(container.querySelectorAll('h1').length).toBe(1)
    expect(waiting(container).map((c) => `${c.getAttribute('aria-label')}: ${room(c)}`)).toEqual(
      before,
    )
    expect(drawn(container).length).toBe(0)
    /* the parks keep their grass and their names */
    expect(container.querySelectorAll('canvas.home-park-ground').length).toBe(2)
    expect(door.painted).toEqual([])
    /* and nothing is left waiting on a file that is not coming */
    expect(idle.length).toBe(0)
  })

  it('and the switches still do what they say', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const { rtl, MinionParts, land } = await visit({ arrives: false })
    const { container } = rtl.render(<MinionParts />)
    await land()
    const tail = rtl.screen.getByRole('button', { name: 'tail wags' })
    rtl.fireEvent.click(tail)
    expect(tail.getAttribute('aria-pressed')).toBe('false')
    expect(waiting(container).map((c) => c.getAttribute('aria-label'))).toEqual([
      'A sample minion with no tail',
    ])
  })
})
