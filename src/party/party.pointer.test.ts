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
 * 15 a second would cost more than the toy's 8 — and nor does a press that began there, wherever
 * it is dragged until it ends. Off the stage otherwise, and over any other toy, nothing changes.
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
/**
 * A press that began on the stage, dragged on to (x, y). The stage's canvas captures the pointer
 * when it is pressed (CanvasStage.tsx), and a finger is captured by its first target anyway, so
 * every move of the press comes to the stage wherever the point goes: dispatched from it.
 */
function dragTo(x: number, y: number, pointerType: 'mouse' | 'touch') {
  world.now += 1000
  stage.dispatchEvent(
    new PointerEvent('pointermove', {
      bubbles: true,
      clientX: x + (step++ % 2) * 7,
      clientY: y,
      pointerType,
      pointerId: 1,
      buttons: 1,
    }),
  )
  for (const cb of world.frames.splice(0)) cb(world.now)
}
/** a drag from the middle of the stage down past its bottom edge (the stage ends at y 500) */
function dragOffStage(pointerType: 'mouse' | 'touch') {
  for (const y of [350, 450, 520, 560, 600]) dragTo(300, y, pointerType)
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

  it('a press that began on the stage is the game until it ends, dragged off the stage or not', () => {
    /* Air hockey's paddle dragged past the edge is still the paddle: the stage holds the pointer,
       and the game reads every move of the press. Sent as the page pointer it would go out at the
       page rate, the cost this exists to save, and draw a cursor beside the game */
    livePlay.set('stack')
    dragOffStage('mouse')
    expect(ptrs()).toEqual([])
    dragOffStage('touch')
    expect(ptrs()).toEqual([])
    // the press over, the same point off the stage is the page pointer again
    moveTo(heading, 300, 60)
    expect(ptrs()).toHaveLength(1)
    expect(ptrs()[0].sub).toBeUndefined()
  })

  it('a press that began off the stage and crosses it is quiet over it, the gate open or shut', () => {
    /* the other way round: a control beside the toy holds the pointer (a hold button, a slider),
       so the moves come to it while the point crosses the stage. Over the game nothing goes out,
       whatever holds the pointer: asked of the point, in flush */
    livePlay.set('stack')
    for (const x of [150, 290, 430]) moveTo(heading, x, 350)
    expect(ptrs()).toEqual([])
    world.gateOpen = false
    for (const x of [160, 300, 440]) moveTo(heading, x, 350)
    expect(ptrs()).toEqual([])
  })

  it('a page pointer still waiting for its frame is dropped when the pointer reaches the stage', () => {
    // off the stage, one sent; a second off it inside the page rate waits for a later frame, and
    // before that frame the pointer is on the stage I am playing: the wait is not sent late, as a
    // cursor parked beside the game
    livePlay.set('stack')
    moveTo(heading, 300, 60)
    expect(ptrs()).toHaveLength(1)
    const pointerAt = (el: HTMLElement, x: number, y: number) =>
      el.dispatchEvent(
        new PointerEvent('pointermove', {
          bubbles: true,
          clientX: x,
          clientY: y,
          pointerType: 'mouse',
          pointerId: 1,
        }),
      )
    world.now += 10
    pointerAt(heading, 340, 80)
    for (const cb of world.frames.splice(0)) cb(world.now) // too soon: back on a later frame
    world.now += 10
    pointerAt(stage, 300, 350)
    for (let i = 0; i < 10; i++) {
      world.now += 16
      for (const cb of world.frames.splice(0)) cb(world.now)
    }
    expect(ptrs()).toHaveLength(1)
  })

  it('the control: with no round on, the same drag off the stage goes out as the page pointer', () => {
    dragOffStage('mouse')
    // two over the stage as the toy's position, three off it as the page's, as on main
    expect(ptrs().map((b) => b.sub ?? 'page')).toEqual(['stack', 'stack', 'page', 'page', 'page'])
    world.sent.length = 0
    dragOffStage('touch')
    // a finger over the stage sends taps, not a trail; off it, the page pointer
    expect(ptrs().map((b) => b.sub ?? 'page')).toEqual(['page', 'page', 'page'])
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
