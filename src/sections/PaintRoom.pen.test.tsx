// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { HAND_NEAR } from '../draw/penAndHand'
import { paintSession } from '../draw/session'

/**
 * A pen and the hand holding it, on the paper itself.
 *
 * src/draw/penAndHand.test.ts asks the rule. This asks the room, because the rule was never the
 * bug: the room did not look at what kind of pointer it had been given.
 */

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

type Kind = 'pen' | 'touch' | 'mouse'
let paper: HTMLCanvasElement
const held = new Set<number>()

beforeEach(async () => {
  held.clear()
  const { container } = render(<PaintRoom viewer={VISITOR} />)
  await settle()
  paper = container.querySelector<HTMLCanvasElement>('.paint-canvas')!
  /* a hundred pixels each way, so a place on the screen reads as a hundredth of the paper */
  paper.getBoundingClientRect = () => new DOMRect(0, 0, 100, 100)
  paper.setPointerCapture = (id) => void held.add(id)
  paper.releasePointerCapture = (id) => void held.delete(id)
  paper.hasPointerCapture = (id) => held.has(id)
})
afterEach(() => {
  cleanup()
  paintSession.keep({ strokes: [], bg: null, hidden: [], layerNames: [] })
})

const at = (kind: Kind, pointerId: number, x: number, y: number) => ({
  pointerId,
  pointerType: kind,
  /* ⚠️ as a browser says it: the first of each KIND is primary, so a hand beside a pen is too */
  isPrimary: pointerId % 10 === 1,
  clientX: x,
  clientY: y,
  button: 0,
})
const down = (k: Kind, id: number, x: number, y: number) =>
  fireEvent.pointerDown(paper, at(k, id, x, y))
const move = (k: Kind, id: number, x: number, y: number) =>
  fireEvent.pointerMove(paper, at(k, id, x, y))
const up = (k: Kind, id: number, x: number, y: number) => {
  held.delete(id)
  fireEvent.pointerUp(paper, at(k, id, x, y))
}

/** what is on the paper, each line as the hundredths it passes through */
const lines = async () => {
  await settle()
  return (paintSession.restore()?.strokes ?? []).map((s) =>
    s.p.map((n) => Math.round(n * 100)).join(' '),
  )
}

const PEN = 11
const HAND = 21

describe('a pen, and the hand holding it', () => {
  it('a hand that comes down half way through a line leaves the line alone', async () => {
    down('pen', PEN, 10, 10)
    move('pen', PEN, 20, 20)
    down('touch', HAND, 80, 90)
    move('touch', HAND, 82, 92)
    move('pen', PEN, 30, 30)
    up('touch', HAND, 82, 92)
    move('pen', PEN, 40, 40)
    up('pen', PEN, 40, 40)
    expect(await lines()).toEqual(['10 10 20 20 30 30 40 40'])
  })

  it('a hand already down gives way to the pen and leaves no mark', async () => {
    down('touch', HAND, 80, 90)
    move('touch', HAND, 85, 95)
    down('pen', PEN, 10, 10)
    move('touch', HAND, 86, 96)
    move('pen', PEN, 20, 20)
    up('touch', HAND, 86, 96)
    move('pen', PEN, 30, 30)
    up('pen', PEN, 30, 30)
    expect(await lines()).toEqual(['10 10 20 20 30 30'])
  })

  it('a hand that touched in two places was moving the paper, and stops', async () => {
    down('touch', HAND, 70, 80)
    down('touch', 22, 90, 95)
    down('pen', PEN, 10, 10)
    move('pen', PEN, 20, 20)
    move('touch', 22, 60, 60)
    move('pen', PEN, 30, 30)
    up('pen', PEN, 30, 30)
    expect(await lines()).toEqual(['10 10 20 20 30 30'])
  })

  it('a pen that left without saying so does not shut the fingers out', async () => {
    down('pen', PEN, 10, 10)
    move('pen', PEN, 20, 20)
    /* the browser has let go of it, and no lift ever came */
    held.delete(PEN)
    await act(() => new Promise<void>((r) => setTimeout(r, HAND_NEAR + 50)))
    down('touch', HAND, 50, 50)
    up('touch', HAND, 50, 50)
    await act(() => new Promise<void>((r) => setTimeout(r, HAND_NEAR + 50)))
    down('touch', HAND, 60, 60)
    move('touch', HAND, 70, 70)
    up('touch', HAND, 70, 70)
    expect((await lines()).at(-1)).toBe('60 60 70 70')
  })

  it('the browser taking the hand away does not end the line either', async () => {
    down('pen', PEN, 10, 10)
    down('touch', HAND, 80, 90)
    fireEvent.pointerCancel(paper, at('touch', HAND, 80, 90))
    move('pen', PEN, 20, 20)
    up('pen', PEN, 20, 20)
    expect(await lines()).toEqual(['10 10 20 20'])
  })
})

describe('a pen held over the paper without touching it', () => {
  it('leaves a finger to draw, and adds nothing to its line', async () => {
    move('pen', PEN, 50, 50)
    down('touch', HAND, 10, 10)
    move('touch', HAND, 20, 20)
    move('pen', PEN, 52, 52)
    move('touch', HAND, 30, 30)
    up('touch', HAND, 30, 30)
    expect(await lines()).toEqual(['10 10 20 20 30 30'])
  })

  it('leaves two fingers to move the paper closer', async () => {
    const zoom = () => document.body.textContent!.match(/(\d+\.\d)×/)![1]
    expect(zoom()).toBe('1.0')
    move('pen', PEN, 50, 50)
    down('touch', HAND, 40, 40)
    down('touch', 22, 60, 60)
    move('pen', PEN, 52, 52)
    move('touch', 22, 80, 80)
    up('touch', 22, 80, 80)
    up('touch', HAND, 40, 40)
    expect(zoom()).toBe('2.0')
    expect(await lines()).toEqual([])
  })

  it('takes the paper back from the hand when it lands', async () => {
    move('pen', PEN, 12, 12)
    down('touch', HAND, 80, 90)
    move('touch', HAND, 85, 95)
    move('pen', PEN, 11, 11)
    down('pen', PEN, 10, 10)
    move('touch', HAND, 86, 96)
    move('pen', PEN, 20, 20)
    up('pen', PEN, 20, 20)
    up('touch', HAND, 86, 96)
    expect(await lines()).toEqual(['10 10 20 20'])
  })
})

describe('with no pen about', () => {
  it('a finger still draws, and so does a mouse', async () => {
    down('touch', HAND, 10, 10)
    move('touch', HAND, 20, 20)
    up('touch', HAND, 20, 20)
    down('mouse', 1, 50, 50)
    move('mouse', 1, 60, 60)
    up('mouse', 1, 60, 60)
    expect(await lines()).toEqual(['10 10 20 20', '50 50 60 60'])
  })

  it('two fingers still move the paper rather than drawing', async () => {
    down('touch', HAND, 10, 10)
    move('touch', HAND, 20, 20)
    down('touch', 22, 60, 60)
    move('touch', 22, 80, 80)
    up('touch', 22, 80, 80)
    up('touch', HAND, 20, 20)
    expect(await lines()).toEqual([])
  })
})
