// @vitest-environment happy-dom
/**
 * 5.11: while I play a live round, my pointer and my taps do not go out over that toy — and
 * everything else the party sends goes on as before. Driven through party.ts's real listeners and
 * its real `flush`, with the frame and the clock in the test's hands, and read where the party
 * hands a message to the call (`sendParty`, the only thing faked, with the gate's answer).
 *
 * ⚠️ WHY: AT A LIVE TABLE THE POINTER IS PLAYING. In Air hockey it is the paddle, in Stackfall the
 * piece, and the game already shows every friend where it is, through the relay. The party's copy
 * would be the same movement a second time, as eight Supabase messages a second to each friend
 * (meter.ts's count), and a cursor drawn over the game on their screens. So over the toy I am
 * playing nothing goes out at all — not the toy's position and not the page's either, which at
 * 15 a second would cost more than the toy's 8. Off the toy, and over any other, nothing changes.
 *
 * Events are dispatched from the element under the point, as a real one would be, with
 * `pointerId: 1` (CLAUDE.md §2).
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

const world = vi.hoisted(() => ({
  sent: [] as { kind: string; body: Record<string, unknown> }[],
  gateOpen: true,
  now: 10_000,
  frames: [] as FrameRequestCallback[],
}))
vi.mock('../voice/voiceSession', () => ({
  onParty: () => () => {},
  sendParty: (kind: string, body: Record<string, unknown>) => world.sent.push({ kind, body }),
  voiceSession: {
    getState: () => ({ inCall: true, roomKind: 'dm', peers: [] }),
    subscribe: () => () => {},
  },
}))
vi.mock('../lab/social/social', () => ({
  labSocial: {
    get: () => ({ allowed: world.gateOpen }),
    allowed: () => world.gateOpen,
    subscribe: () => () => {},
  },
}))

import { livePlay } from '../lab/live/livePlay'
import { party } from './party'

/** a box that says where it is, as a laid-out element would */
function placed(el: HTMLElement, left: number, top: number, width: number, height: number) {
  el.getBoundingClientRect = () =>
    ({
      left,
      top,
      width,
      height,
      right: left + width,
      bottom: top + height,
      x: left,
      y: top,
      toJSON: () => ({}),
    }) as DOMRect
  return el
}

let heading: HTMLElement
let stage: HTMLElement
let stop: () => void

beforeAll(() => {
  vi.spyOn(performance, 'now').mockImplementation(() => world.now)
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => world.frames.push(cb))
  // the Lab with Stackfall on screen: the content column, a heading, and the toy's stage
  location.hash = '#lab?demo=stack'
  const content = placed(document.createElement('main'), 0, 0, 1000, 3000)
  content.id = 'content'
  heading = placed(document.createElement('h1'), 0, 0, 1000, 120)
  const toy = document.createElement('div')
  toy.className = 'lab-toy'
  stage = placed(document.createElement('div'), 100, 200, 400, 300)
  stage.className = 'lab-stage'
  toy.append(stage)
  content.append(heading, toy)
  document.body.append(content)
  stop = party.start()
  party.setSharing(true)
})
afterAll(() => {
  party.setSharing(false)
  stop()
  vi.unstubAllGlobals()
})

beforeEach(() => {
  const sub = livePlay.get()
  if (sub !== null) livePlay.clear(sub)
  world.gateOpen = true
  world.sent.length = 0
})

let step = 0
/** a mouse moving to (x, y) over `el`, a second after the last, and the frame that follows */
function moveTo(el: HTMLElement, x: number, y: number) {
  world.now += 1000
  // never the same spot twice, so no sample is skipped for having barely moved (MIN_MOVE)
  const dx = (step++ % 2) * 7
  el.dispatchEvent(
    new PointerEvent('pointermove', {
      bubbles: true,
      clientX: x + dx,
      clientY: y,
      pointerType: 'mouse',
      pointerId: 1,
    }),
  )
  for (const cb of world.frames.splice(0)) cb(world.now)
}
/** a finger landing at (x, y) on `el` */
function tapAt(el: HTMLElement, x: number, y: number) {
  world.now += 1000
  el.dispatchEvent(
    new PointerEvent('pointerdown', {
      bubbles: true,
      clientX: x,
      clientY: y,
      pointerType: 'touch',
      pointerId: 1,
    }),
  )
}
const ptrs = () => world.sent.filter((m) => m.kind === 'ptr').map((m) => m.body)
const taps = () => world.sent.filter((m) => m.kind === 'tap').map((m) => m.body)
/** five moves across the stage, and a tap in its middle */
function playOverStage() {
  for (const x of [150, 220, 290, 360, 430]) moveTo(stage, x, 350)
  tapAt(stage, 300, 350)
}

describe("5.11 a live round's toy gets no pointer and no taps from me", () => {
  it('the control: with no round on, both go out over the stage, the pointer as a toy position', () => {
    playOverStage()
    expect(ptrs()).toHaveLength(5)
    expect(ptrs().every((b) => b.sub === 'stack' && typeof b.tx === 'number')).toBe(true)
    expect(taps()).toEqual([{ route: 'lab', sub: 'stack', tx: 0.5, ty: 0.5 }])
  })

  it('while I play Stackfall live, nothing goes out over its stage: no pointer, no tap', () => {
    livePlay.set('stack')
    playOverStage()
    expect(ptrs()).toEqual([])
    expect(taps()).toEqual([])
  })

  it('off the stage the page pointer still goes out, as it always has', () => {
    livePlay.set('stack')
    for (const x of [100, 300, 500]) moveTo(heading, x, 60)
    expect(ptrs()).toHaveLength(3)
    expect(ptrs().every((b) => b.route === 'lab' && b.sub === undefined)).toBe(true)
    // and back onto the stage, quiet again
    moveTo(stage, 300, 350)
    expect(ptrs()).toHaveLength(3)
  })

  it('both come back the moment the round is over for me', () => {
    livePlay.set('stack')
    playOverStage()
    livePlay.clear('stack')
    playOverStage()
    expect(ptrs()).toHaveLength(5)
    expect(ptrs().every((b) => b.sub === 'stack')).toBe(true)
    expect(taps()).toHaveLength(1)
  })

  it('a round on another toy quiets only that toy', () => {
    livePlay.set('hockey')
    playOverStage()
    expect(ptrs()).toHaveLength(5)
    expect(taps()).toHaveLength(1)
  })

  it('with the gate shut by a stranger, the stage still sends nothing while I play', () => {
    // the gate closing ends the table, but until the table hears so the paddle must not go out
    // as a page position instead — at 15 a second, to a call with somebody nobody vouched for
    world.gateOpen = false
    livePlay.set('stack')
    playOverStage()
    expect(ptrs()).toEqual([])
    expect(taps()).toEqual([])
    // the control: shut, and no round on, a pointer over the stage goes out as a page position
    livePlay.clear('stack')
    moveTo(stage, 300, 350)
    expect(ptrs()).toHaveLength(1)
    expect(ptrs()[0].sub).toBeUndefined()
  })
})
