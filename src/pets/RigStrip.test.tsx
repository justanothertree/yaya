// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Drawing, Stroke } from '../draw/strokes'
import { setMotionReduced } from '../ui/motion'

/**
 * The strip at the top of the minion guide, on its own: when the creature in it moves, and what
 * its four buttons say.
 *
 * ⚠️ EVERY BOX IN THIS ENVIRONMENT IS ZERO BY ZERO, AND THAT WOULD MAKE HALF OF THIS FILE A LIE.
 * happy-dom lays nothing out, so an unstubbed strip measures 0px wide, counts as out of sight and
 * stands still whatever the motion setting says — and "it stands still under reduced motion"
 * then passes with the whole feature deleted. So the strip is given a real box in a real guide
 * first, and every test that expects it to stop reads it MOVING before it does anything.
 */

/** what the strip asked PetView for, newest last — the canvas itself needs a browser */
const asked = vi.hoisted(
  () => [] as { art: unknown; size: number; energy?: number; label?: string }[],
)
vi.mock('./PetView', () => ({
  PetView: (p: { art: unknown; size: number; energy?: number; label?: string }) => {
    asked.push(p)
    return <span role="img" aria-label={p.label} />
  },
}))

const { RigStrip } = await import('./RigStrip')

/* a phone: a window 800px tall and the guide over its bottom half, scrolling inside itself */
const GUIDE = { top: 384, bottom: 800 }
/** where the strip's box starts, in client pixels — moved by the tests, as a scroll would */
let boxTop = 400
let guide: { current: HTMLDivElement }

beforeEach(() => {
  vi.useFakeTimers()
  asked.length = 0
  boxTop = 400
  guide = { current: document.createElement('div') }
  Object.defineProperty(window, 'innerHeight', { configurable: true, value: 800 })
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
    this: HTMLElement,
  ) {
    const at = this === guide.current ? GUIDE : { top: boxTop, bottom: boxTop + 76 }
    const width = this === guide.current ? 336 : 76
    return { ...at, width, height: at.bottom - at.top, left: 12, right: 12 + width } as DOMRect
  })
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.restoreAllMocks()
  localStorage.clear()
})

const ink = (l: number, x: number): Stroke => ({
  t: 'crayon',
  c: '#b5532a',
  a: 0.7,
  w: 0.05,
  p: [x, 0.2, x + 0.1, 0.5, x + 0.2, 0.4],
  l,
})

/**
 *   0  shell      drawn                                  a body
 *   1  left leg   drawn                                  a leg
 *   2  Head       empty                                  a head
 *   3  sword      drawn, and told to act like an arm     an arm
 *   4  right leg  drawn                                  a leg
 *   5  wing       empty                                  not a slot
 */
const creature: Drawing = {
  v: 1,
  name: 'Gristle',
  ratio: 1.25,
  bg: '#102030',
  layers: ['shell', 'left leg', 'Head', 'sword', 'right leg', 'wing'],
  acts: { 3: 'arm' },
  strokes: [ink(0, 0.4), ink(1, 0.2), ink(3, 0.6), ink(4, 0.5)],
}
const blank: Drawing = { ...creature, layers: ['shell'], acts: undefined, strokes: [] }

const show = (over: Partial<Parameters<typeof RigStrip>[0]> = {}) => {
  const pressed = vi.fn()
  const view = render(
    <RigStrip art={creature} layer={1} full={false} clip={guide} onSlot={pressed} {...over} />,
  )
  return { ...view, pressed }
}
const wait = (ms: number) => act(() => void vi.advanceTimersByTime(ms))
/** is the creature being asked to move, and what it is called while it is */
const creatureNow = () => {
  const p = asked.at(-1)!
  return [(p.energy ?? 1) > 0 ? 'moving' : 'still', p.label]
}
const MOVING = ['moving', 'your minion, moving']

describe('the creature in the strip', () => {
  it('moves while it can be seen', () => {
    show()
    expect(creatureNow()).toEqual(MOVING)
    /* 64 of the box's 76, so a swinging part has somewhere to go */
    expect(asked.at(-1)!.size).toBe(64)
    /* the very object it was handed: paint.ts remembers a pose's room by object, and a copy
       would have that worked out twice for every stroke */
    expect(asked.at(-1)!.art).toBe(creature)
  })

  it('stands still for somebody who asked for less motion, and says so', () => {
    show()
    expect(creatureNow()).toEqual(MOVING)

    /* the site's own switch, pressed with the guide already open */
    act(() => setMotionReduced(true))
    expect(creatureNow()).toEqual(['still', 'your minion'])
    expect(screen.getByRole('img').getAttribute('aria-label')).toBe('your minion')

    act(() => setMotionReduced(false))
    expect(creatureNow()).toEqual(MOVING)
  })

  /* ⚠️ a round trip, because the failure this guards against is the return: a pause whose resume
     signal never comes is a creature that has quietly died */
  it('stops when it is scrolled out of the guide, and starts again when it comes back', () => {
    show()
    wait(600)
    expect(creatureNow()).toEqual(MOVING)

    /* up under the guide's top edge, and still well inside the window */
    boxTop = 300
    wait(600)
    expect(creatureNow()[0]).toBe('still')

    boxTop = 400
    wait(600)
    expect(creatureNow()).toEqual(MOVING)
  })

  it("answers the guide's own scroll at once, without waiting for the half second", () => {
    show()
    expect(creatureNow()).toEqual(MOVING)
    boxTop = 300
    act(() => void guide.current.dispatchEvent(new Event('scroll')))
    expect(creatureNow()[0]).toBe('still')
  })

  it('leaves no timer running when the guide closes', () => {
    const { unmount } = show()
    expect(vi.getTimerCount()).toBe(1)
    unmount()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('is not there until something is drawn, and its box is', () => {
    const { container, rerender } = show({ art: blank, layer: 0 })
    expect(screen.queryByRole('img')).toBeNull()
    expect(container.querySelectorAll('.paint-rig-view')).toHaveLength(1)

    rerender(<RigStrip art={creature} layer={0} full={false} clip={guide} onSlot={() => {}} />)
    expect(screen.getAllByRole('img')).toHaveLength(1)
    expect(container.querySelectorAll('.paint-rig-view')).toHaveLength(1)
  })
})

const slots = () => screen.getAllByRole('button') as HTMLButtonElement[]
const named = (name: string) => screen.getByRole('button', { name }) as HTMLButtonElement
const filled = () =>
  slots()
    .filter((b) => b.getAttribute('aria-pressed') === 'true')
    .map((b) => b.textContent)

describe('the four slots', () => {
  it('say in words what each holds, and mark the one being drawn on', () => {
    show({ layer: 1 })
    expect(screen.getByRole('group', { name: 'Main parts' })).toBeTruthy()
    /* by the exact name a screen reader is given, in the order they are met */
    expect(slots()).toEqual([
      named('Body, drawn'),
      named('Head, not drawn'),
      named('Arms, drawn'),
      named('Legs, 2 drawn'),
    ])
    expect(slots().map((b) => b.getAttribute('aria-pressed'))).toEqual([
      'false',
      'false',
      'false',
      'true',
    ])
    /* and in marks, for whoever can see them */
    expect(slots().map((b) => b.textContent)).toEqual(['Body ✓', 'Head ○', 'Arms ✓', 'Legs ✓ 2'])
  })

  it('mark none of them while a wing is being drawn', () => {
    show({ layer: 5 })
    expect(slots()).toHaveLength(4)
    expect(filled()).toEqual([])
  })

  it('start with the body, and nothing drawn', () => {
    show({ art: blank, layer: 0 })
    expect(slots()).toEqual([
      named('Body, not drawn'),
      named('Head, not drawn'),
      named('Arms, not drawn'),
      named('Legs, not drawn'),
    ])
    expect(named('Body, not drawn').getAttribute('aria-pressed')).toBe('true')
    expect(filled()).toHaveLength(1)
  })

  it('hand back which one was pressed', () => {
    const { pressed } = show()
    fireEvent.click(named('Arms, drawn'))
    fireEvent.click(named('Head, not drawn'))
    expect(pressed.mock.calls).toEqual([['arm'], ['head']])
  })

  /* with every layer used, only a press that needs a NEW one has nowhere to go: the empty Head
     is still a place to stand, and so is anything drawn */
  it('switch off only the ones that would need another layer when there are none left', () => {
    show({ full: true })
    expect(slots().map((b) => b.disabled)).toEqual([false, false, false, false])
    cleanup()

    /* a body and one leg, and that is every layer there is */
    const two: Drawing = {
      ...creature,
      layers: ['shell', 'left leg'],
      acts: undefined,
      strokes: [ink(0, 0.4), ink(1, 0.2)],
    }
    show({ art: two, full: true })
    expect(slots().map((b) => [b.textContent?.slice(0, 4), b.disabled])).toEqual([
      ['Body', false],
      ['Head', true],
      ['Arms', true],
      ['Legs', false],
    ])
    cleanup()

    /* and with room for more, the same drawing has nothing switched off */
    show({ art: two, full: false })
    expect(slots().some((b) => b.disabled)).toBe(false)
  })
})
