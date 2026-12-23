// @vitest-environment happy-dom
/**
 * The second before the front door's pictures arrive, the moment they do, and the visit on which
 * they never do.
 *
 * The creatures and the park's ground are in drawn.tsx, which is fetched on its own, not in the
 * first download (HomeMinion.tsx has why). Every other test file here asks for it before its
 * first test (`picturesFetched`) and so sees the page a second after it is up. This is the file
 * about the second before: what a visitor has while the file is on its way, what changes when it
 * lands, and that a fetch which fails costs the pictures and nothing else.
 *
 * ⚠️ EACH TEST GETS A PAGE THAT HAS NEVER FETCHED ANYTHING. A fetched component is fetched once
 * per page load and remembered, so "before it arrives" can only be seen once in a module's life.
 * `vi.resetModules()` gives each test its own life: the page, React and the testing library are
 * all imported again inside the test, together, so they are one React and not two.
 *
 * ⚠️ THE FILE THAT ARRIVES IS THE REAL ONE. `./drawn` is held at a door this file opens, and then
 * it is the module on disk: nothing about what it draws is stood in for. `poseRoom` is watched,
 * not replaced; the park's painter is only written down, because happy-dom has no canvas to
 * paint on.
 *
 * What this cannot say is that a creature's box is the same to the pixel once it is drawn in it,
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
 * earlier test's page.
 *
 * ⚠️ AND ONE ANSWER CAN BE GIVEN FOR THE PAINTER, BECAUSE HERE ITS OWN IS NOUGHT. `poseRoom`
 * measures with a canvas, and with none it says a pose needs no room at all — which is also what
 * a creature that had measured nothing would be padded by. So a test that is about the measured
 * room being the one used sets `door.room` to a number nothing else on the page would arrive at.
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

/** a page load: nothing fetched, and everything on screen */
async function visit({ arrives = true } = {}) {
  vi.resetModules()
  standAtTheDoor()
  door.arrives = arrives
  door.measured.length = 0
  door.painted.length = 0
  door.room = undefined
  let open!: () => void
  door.wait = new Promise<void>((done) => (open = done))

  /* a box for everything, so the park is measured and the creatures in it are rendered */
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
  tidy = () => rtl.cleanup()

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
    /** the file lands, or fails to, and React has heard */
    land: () =>
      rtl.act(async () => {
        open()
        await import('./drawn').catch(() => {})
        await new Promise((done) => setTimeout(done, 30))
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
const named = (canvases: Element[]) => canvases.map((c) => c.getAttribute('aria-label'))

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
    /* and the words, which are what the first download is for: the four switches among them */
    expect(container.querySelectorAll('h1').length).toBe(1)
    expect([...container.querySelectorAll('.lp-part')].map((b) => b.textContent)).toEqual([
      'tail wags',
      'wing flaps',
      'ear twitches',
      'eye blinks',
    ])
  })

  it('a switch pressed before the picture is here is still a switch', async () => {
    /* ⚠️ THE BUTTONS ARE IN THE FIRST DOWNLOAD AND THE PICTURE IS NOT, so there is a moment in
       which somebody can press `wing` over an empty box. It has to do what it says: the button
       is pressed, the waiting picture is renamed, and the creature that then arrives is the one
       with no wing. */
    const { rtl, MinionParts, sample, land } = await visit()
    const { container } = rtl.render(<MinionParts />)
    const wing = rtl.screen.getByRole('button', { name: /wing/ })
    expect(wing.getAttribute('aria-pressed')).toBe('true')
    rtl.fireEvent.click(wing)
    expect(wing.getAttribute('aria-pressed')).toBe('false')
    expect(named(waiting(container))).toEqual(['A sample minion with no wing'])
    expect(door.measured).toEqual([])
    await land()
    expect(named(drawn(container))).toEqual(['A sample minion with no wing'])
    /* and what was measured and drawn is that picture, not the whole creature */
    expect(door.measured).toContain(sample.hideLayers(sample.SAMPLE_MINION, ['wing']))
    expect(door.measured).not.toContain(sample.SAMPLE_MINION)
  })

  it('nothing has been measured or painted', async () => {
    const { rtl, EvanCook } = await visit()
    rtl.render(<EvanCook />)
    expect(door.measured).toEqual([])
    expect(door.painted).toEqual([])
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
})

describe('when the pictures arrive', () => {
  it('each creature is drawn where one was waiting, under the same name', async () => {
    const { rtl, EvanCook, sample, land } = await visit()
    const { container } = rtl.render(<EvanCook />)
    const names = named(waiting(container))
    expect(names.length).toBe(4)
    await land()
    expect(waiting(container).length).toBe(0)
    expect(named(drawn(container))).toEqual(names)
    /* and it is only now that anything has been measured */
    expect(door.measured).toContain(sample.SAMPLE_MINION)
    expect(door.measured).toContain(sample.SAMPLE_BOSS)
  })

  it('and the room round a drawn creature is the one that was measured for it', async () => {
    /* ⚠️ NOT THE NUMBER IT WAITED IN. `SAMPLE_ROOM` holds the box open until the painter is
       here; from then on the painter's own answer pads the creature, so a stale constant costs
       a pixel of movement once and never a wingtip outside its box. */
    const { rtl, HomeMinion, sample, land } = await visit()
    door.room = { x: 0.31, y: 0.17 }
    const { container } = rtl.render(<HomeMinion size={100} />)
    const wrap = container.querySelector('.home-minion') as HTMLElement
    const { w, h } = petBox(sample.SAMPLE_MINION, 100)
    /* waiting: the room written down */
    expect(wrap.style.padding).toBe(
      `${Math.round(h * sample.SAMPLE_ROOM.y)}px ${Math.round(w * sample.SAMPLE_ROOM.x)}px`,
    )
    await land()
    /* drawn: the room measured, which here is a number only this test could have given */
    const now = container.querySelector('.home-minion') as HTMLElement
    expect(drawn(container).length).toBe(1)
    expect(now.style.padding).toBe(`${Math.round(h * 0.17)}px ${Math.round(w * 0.31)}px`)
  })

  it('the park’s ground is painted, once for each park, from the sample park', async () => {
    const { rtl, EvanCook, SAMPLE_PARK, land } = await visit()
    rtl.render(<EvanCook />)
    expect(door.painted).toEqual([])
    await land()
    expect(door.painted).toEqual([SAMPLE_PARK, SAMPLE_PARK])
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
    expect(before.length).toBe(4)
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
  })
})
