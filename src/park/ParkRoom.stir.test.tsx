// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Drawing } from '../draw/strokes'
import type { MapDoc, Piece } from './mapDoc'

/**
 * What the park's two canvases are told to draw while you walk a stamped map — see stir.ts.
 *
 * stir.test.ts asks the arithmetic. This asks the WIRING, because that is where the three faults
 * nobody would find by reading a pure module live: a transform left set, which moves every stamp
 * drawn after the one that leaned; a bit of a tree left hanging over a field nobody is in; and
 * reduced motion being honoured in one of the two canvases and not the other.
 *
 * ⚠️ IT READS THE CALLS, NOT THE PIXELS. There is no 2D context here, so each canvas is handed one
 * that writes down what it was asked to do. That is enough to say where a stamp went and that the
 * next one was not dragged after it, and it says nothing about how any of it looks — see the
 * Browser-pane pass for that.
 *
 * ⚠️ AND THE FRAMES ARE DRIVEN BY HAND, unlike the engine test beside this one, whose
 * requestAnimationFrame never calls back on purpose. Sixteen milliseconds each, and
 * performance.now() is the same clock, because Scenery reads that one and the loop is handed the
 * other.
 */
vi.mock('../finance/client', () => ({
  getSupabaseClient: () => ({
    rpc: async (fn: string) => ({ data: null, error: { message: fn }, status: 500 }),
    auth: { getSession: async () => ({ data: { session: null }, error: null }) },
  }),
}))
vi.mock('./room', async (real) => ({
  ...(await real<typeof import('./room')>()),
  joinPark: () => null,
}))

type Call = [name: string, ...args: unknown[]]
/** everything each canvas has been told, in order */
let told = new WeakMap<HTMLCanvasElement, Call[]>()
const logOf = (cv: HTMLCanvasElement): Call[] => {
  let log = told.get(cv)
  if (!log) told.set(cv, (log = []))
  return log
}
/** answers any question with itself, so a gradient is a gradient and a pattern a pattern */
const anything: unknown = new Proxy(function () {}, {
  get: (_t, k) => (k === Symbol.toPrimitive ? () => 1 : anything),
  set: () => true,
  apply: () => anything,
})
const recorder = (cv: HTMLCanvasElement) => {
  const held: Record<string | symbol, unknown> = { canvas: cv }
  return new Proxy(held, {
    get: (_t, k) =>
      k in held
        ? held[k]
        : k === 'getImageData'
          ? (_x: number, _y: number, w: number, h: number) => ({
              width: w,
              height: h,
              data: new Uint8ClampedArray(w * h * 4),
            })
          : (...args: unknown[]) => {
              logOf(cv).push([String(k), ...args])
              return anything
            },
    set: (_t, k, v) => {
      held[k] = v
      return true
    },
  })
}

/**
 * ⚠️ KEPT BY ID, AND CANCELLED BY ID. The creature's own picture asks for frames too and cancels
 * the one it has whenever it is drawn again, so a stand-in whose cancel emptied the queue took the
 * park's loop down with it — nothing moved, and a swing that never happened looked exactly like
 * scenery that ignores one.
 */
let due = new Map<number, FrameRequestCallback>()
let asked = 0
let clock = 0
/** run the park for that many milliseconds, looking at it after every frame */
const run = async (ms: number, look: () => void = () => {}) => {
  for (let t = 0; t < ms; t += 16) {
    clock += 16
    const now = [...due.values()]
    due.clear()
    await act(async () => {
      for (const f of now) f(clock)
    })
    look()
  }
}

/** the field these are drawn on: 1600 by 1000, so a creature stands 88px and the world is 4800 by 3000 */
const FIELD = { w: 1600, h: 1000 }
const at = (px: number, py: number) => ({
  x: 0.5 + (px - FIELD.w / 2) / 4800,
  y: 0.5 + (py - FIELD.h / 2) / 3000,
})
const stamp = (px: number, py: number, wide: number, over: Partial<Piece> = {}): Piece => ({
  art: 0,
  at: at(px, py),
  wide: wide / 4800,
  kind: 'flat',
  top: 0,
  ...over,
})
const picture = (name: string, c: string, ratio = 1): Drawing => ({
  v: 1,
  name,
  ratio,
  bg: null,
  strokes: [{ t: 'brush', c, a: 0.8, w: 0.03, p: [0.2, 0.3, 0.7, 0.9] }],
})
/**
 * You stand at 800, 500 facing right. The TREE is a hundred pixels off to that side, inside your
 * swing; the STUMP is as near and can be stood on; the FAR one is behind you and out of reach,
 * and is drawn last, so it is the one a transform left set would drag about.
 */
const TREE = { x: 900, y: 500, wide: 100 }
const STUMP = { x: 860, y: 540, wide: 90 }
const FAR = { x: 500, y: 300, wide: 140 }
const MEADOW: MapDoc = {
  v: 1,
  name: 'Meadow',
  palette: [picture('tree', '#2e7d32')],
  pieces: [
    stamp(TREE.x, TREE.y, TREE.wide),
    stamp(STUMP.x, STUMP.y, STUMP.wide, { top: 0.3 }),
    stamp(FAR.x, FAR.y, FAR.wide),
  ],
  ground: null,
  spawn: at(800, 500),
  block: null,
  doors: [],
}

const canvas = (cls: string) => document.querySelector<HTMLCanvasElement>(`canvas.${cls}`)!
/** the last time that canvas was drawn, from the moment it was wiped */
const lastPass = (cls: string): Call[] => {
  const log = logOf(canvas(cls))
  let from = 0
  log.forEach((c, i) => {
    if (c[0] === 'clearRect') from = i
  })
  return log.slice(from)
}
type Drawn = { plain: boolean; pic: unknown; box: number[]; m: number[]; after: unknown[] }
/** every stamp in that pass, in the order they were drawn, with the transform each was under */
const stamps = (): Drawn[] => {
  const out: Drawn[] = []
  let m = [1, 0, 0, 1, 0, 0]
  const pass = lastPass('park-scenery')
  pass.forEach((c, i) => {
    if (c[0] === 'setTransform') m = c.slice(1) as number[]
    if (c[0] !== 'drawImage') return
    out.push({
      plain: m.join() === '1,0,0,1,0,0',
      pic: c[1],
      box: c.slice(2) as number[],
      m: [...m],
      after: pass[i + 1] ?? [],
    })
  })
  return out
}
/** the bits in the air: where each was drawn, in the wave canvas's own 1280 by 800 */
const bits = () =>
  lastPass('park-swarm').filter((c) => c[0] === 'arc') as Array<[string, ...number[]]>

const near = (got: number[], want: number[]) => {
  expect(got).toHaveLength(want.length)
  got.forEach((v, i) => expect(Math.abs(v - want[i]), `${got} vs ${want}`).toBeLessThan(0.01))
}
const boxOf = (s: { x: number; y: number; wide: number }) => [
  s.x - s.wide / 2,
  s.y - s.wide / 2,
  s.wide,
  s.wide,
]

const walkIn = async () => {
  fireEvent.click(screen.getByRole('button', { name: /Walk into the park/ }))
  await run(48)
}
const arrive = async (map: MapDoc = MEADOW) => {
  const { saveMap } = await import('./maps')
  expect(saveMap(map)).toBeTruthy()
  const { ParkRoom } = await import('./ParkRoom')
  render(
    <ParkRoom pets={[{ name: 'Pebble', art: picture('Pebble', '#4a7c3f') }]} myName="me" authed />,
  )
  await run(16)
  fireEvent.change(screen.getByLabelText('Which park'), { target: { value: 'Meadow' } })
  await run(16)
  await walkIn()
}
/** press a key for a frame, then watch: F is the swing and E the first of your three casts */
const press = async (key: 'f' | 'e', ms: number, look: () => void = () => {}) => {
  fireEvent.keyDown(window, { key })
  await run(16, look)
  fireEvent.keyUp(window, { key })
  await run(ms - 16, look)
}

beforeEach(() => {
  vi.resetModules()
  localStorage.clear()
  told = new WeakMap()
  due = new Map()
  clock = 5000
  vi.stubGlobal('devicePixelRatio', 1)
  vi.spyOn(performance, 'now').mockImplementation(() => clock)
  vi.stubGlobal('requestAnimationFrame', (f: FrameRequestCallback) => {
    due.set(++asked, f)
    return asked
  })
  vi.stubGlobal('cancelAnimationFrame', (id: number) => {
    due.delete(id)
  })
  const made = new WeakMap<HTMLCanvasElement, unknown>()
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (
    this: HTMLCanvasElement,
  ) {
    if (!made.has(this)) made.set(this, recorder(this))
    return made.get(this) as never
  })
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
    left: 0,
    top: 0,
    width: FIELD.w,
    height: FIELD.h,
  } as DOMRect)
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('a stamped map, drawn', () => {
  it('leans what may lean about its own foot, and leaves the next stamp where it was', async () => {
    await arrive()
    const leans = new Set<number>()
    await run(400, () => {
      const [tree, stump, far] = stamps()
      for (const [drawn, s] of [
        [tree, TREE],
        [far, FAR],
      ] as const) {
        /* drawn from its foot, and its foot is the middle of the bottom of the box it had */
        expect(drawn.box).toEqual(
          [-s.wide / 2, -s.wide, s.wide, s.wide].map((v) => expect.closeTo(v, 2)),
        )
        near([drawn.m[4], drawn.m[5]], [s.x, s.y + s.wide / 2])
        /* leaning, not squashed, and by no more than 3.5% of its height — these are all too small
           to meet the limit in creatures, which the big one further down is here for */
        near([drawn.m[0], drawn.m[1], drawn.m[3]], [1, 0, 1])
        expect(Math.abs(drawn.m[2])).toBeLessThanOrEqual(0.035)
        leans.add(drawn.m[2])
        /* ⚠️ and put back before anything else is drawn */
        expect(drawn.after).toEqual(['setTransform', 1, 0, 0, 1, 0, 0])
      }
      /* the one you can stand on is drawn exactly where it always was */
      expect(stump.plain).toBe(true)
      near(stump.box, boxOf(STUMP))
    })
    /* two stamps over twenty-five frames, and neither was ever drawn the same way twice */
    expect(leans.size).toBe(50)
  })

  /**
   * ⚠️ THE SHAPE OF THE PICTURE, WHICH NOTHING ELSE IN THIS FILE COULD SEE. Every other picture here
   * is as tall as it is wide, and the park used to draw them all so. A tree 120 across and 0.4 as
   * wide as it is tall is 300 tall; a fence 300 across and three times as wide as it is tall is 100.
   */
  const SHAPED: MapDoc = {
    ...MEADOW,
    palette: [picture('oak', '#2e7d32', 0.4), picture('fence', '#6d4c41', 3)],
    pieces: [stamp(1000, 400, 120), stamp(500, 700, 300, { art: 1 })],
  }
  const OAK = { x: 1000, y: 400, w: 120, h: 300 }
  const FENCE = { x: 500, y: 700, w: 300, h: 100 }

  it('each in the shape it was drawn, and leaning about the foot of that shape', async () => {
    await arrive(SHAPED)
    let most = 0
    await run(1760, () => {
      const drawn = stamps()
      expect(drawn).toHaveLength(2)
      ;[OAK, FENCE].forEach((s, i) => {
        near(drawn[i].box, [-s.w / 2, -s.h, s.w, s.h])
        /* its foot is the middle of the bottom of the picture, and stays there */
        near([drawn[i].m[4], drawn[i].m[5]], [s.x, s.y + s.h / 2])
      })
      most = Math.max(most, Math.abs(drawn[0].m[2]) * OAK.h)
    })
    /* and how far it leans is limited by how tall it is drawn: 0.07 of a creature is 6.16px */
    expect(most).toBeLessThan(6.17)
    expect(most).toBeGreaterThan(6)
  })

  it('and the same shapes, plainly, with less motion asked for', async () => {
    localStorage.setItem('reduce_motion_v1', '1')
    await arrive(SHAPED)
    const drawn = stamps()
    expect(drawn).toHaveLength(2)
    ;[OAK, FENCE].forEach((s, i) => {
      expect(drawn[i].plain).toBe(true)
      near(drawn[i].box, [s.x - s.w / 2, s.y - s.h / 2, s.w, s.h])
    })
  })

  /* ⚠️ A SHADOW LIES ON THE GRASS. Under a square stamp it is 0.72 of it across and a third of that
     deep, just above the foot; scaled by the height, the one under a tall tree was a ball. */
  it('and the shadow under one you can stand on is flat, and by its foot', async () => {
    await arrive({
      ...SHAPED,
      pieces: [stamp(1000, 400, 120, { top: 0.3 }), stamp(500, 700, 300, { art: 1, top: 0.3 })],
    })
    const [oak, fence] = lastPass('park-scenery')
      .filter((c) => c[0] === 'ellipse')
      .map((c) => c.slice(1, 5) as number[])
    /* across, down, and its two radii: 120 wide with its foot at 550, and 100 tall with it at 750 */
    near(oak, [1000, 550 - 19.2, 43.2, 14.4])
    near(fence, [500, 750 - 16, 108, 12])
  })

  /* off the screen means its own picture is off the screen, and not the square it used to be in */
  it('and each is dropped when its own edge has left the screen, and not before', async () => {
    const at = async (ratio: number, wide: number, y: number) => {
      await arrive({
        ...MEADOW,
        palette: [picture('thing', '#2e7d32', ratio)],
        pieces: [stamp(1000, y, wide)],
      })
      const n = stamps().length
      cleanup()
      vi.resetModules()
      localStorage.clear()
      return n
    }
    /* 300 tall with its middle off the top, its foot 10px on and then 10px off */
    expect(await at(0.4, 120, -140)).toBe(1)
    expect(await at(0.4, 120, -160)).toBe(0)
    /* 100 tall, the same: a square as wide as it is would still have been 90px on */
    expect(await at(3, 300, -40)).toBe(1)
    expect(await at(3, 300, -60)).toBe(0)
  })

  it('rocks the one your swing reaches, sheds bits off it, and settles', async () => {
    await arrive()
    let least = 1
    let most = 0
    await press('f', 700, () => {
      const [tree, stump, far] = stamps()
      least = Math.min(least, tree.m[3])
      most = Math.max(most, bits().length)
      /* its foot does not move while it is rocking either */
      near([tree.m[4], tree.m[5]], [TREE.x, TREE.y + TREE.wide / 2])
      expect(tree.after).toEqual(['setTransform', 1, 0, 0, 1, 0, 0])
      /* the one behind you only sways, and the one you can stand on does not move at all */
      near([far.m[0], far.m[3]], [1, 1])
      expect(stump.plain).toBe(true)
      /* what is in the air came off the two that were hit, on a canvas that is 1280 wide for a
         field that is 1600. The furthest any gets from between them is 89px, and 126 if across is
         scaled by the canvas's width rather than its height */
      for (const [, x, y] of bits())
        expect(Math.hypot(x / 0.8 - 880, y / 0.8 - 520)).toBeLessThan(100)
    })
    /* fourteen percent shorter on contact, and a frame of it may already have gone by */
    expect(least).toBeLessThan(0.9)
    expect(least).toBeGreaterThan(0.85)
    /* six off each */
    expect(most).toBe(12)
    await run(300)
    expect(stamps()[0].m[3]).toBe(1)
    expect(bits()).toEqual([])
  })

  /**
   * ⚠️ A STAMP BIG ENOUGH TO MEET ITS LIMITS, WHICH NOTHING ELSE IN THIS FILE IS. Under two
   * creatures tall a lean is a fraction of the stamp and no limit is reached, so for all three
   * above "how tall is it in creatures" could be out by any factor and nothing would move by a
   * pixel. This is the map maker's starting size, six creatures: with PARK_TALL left out of that
   * sum it sways 18px instead of 6.
   *
   * ⚠️ AND YOU ARE STANDING ON IT, A CREATURE PAST ITS MIDDLE, SWINGING OUTWARD. It goes the way
   * you swung; it used to go the other way, because its middle was behind you.
   */
  it('a big one ripples, and goes the way you swung from on top of it', async () => {
    const WIDE = 6 * 88
    await arrive({ ...MEADOW, pieces: [stamp(800 - 88, 500, WIDE)] })
    /* how far the top is to the right of where it stands, in pixels of the 1600px field */
    const top = () => -stamps()[0].m[2] * WIDE
    let idle = 0
    /* half a sway, so it is at one end of its lean or the other at least once */
    await run(1760, () => (idle = Math.max(idle, Math.abs(top()))))
    expect(idle).toBeLessThan(6.17)
    expect(idle).toBeGreaterThan(6)

    const tops: number[] = []
    const seen: number[][] = []
    await press('f', 400, () => {
      if (!bits().length) return
      tops.push(top())
      seen.push(bits().map(([, x]) => x))
    })
    /* thrown right, by a third of a creature and never the whole of one */
    expect(tops[0]).toBeGreaterThan(20)
    expect(Math.max(...tops.map(Math.abs))).toBeLessThan(42)
    /* and every bit of it is further right than it began */
    expect(seen[0]).toHaveLength(6)
    seen[8].forEach((x, i) => expect(x).toBeGreaterThan(seen[0][i]))
  })

  /**
   * ⚠️ THE COUNT HAS TO GET BACK TO THE SHARE. stir.test.ts asks what a crowd of any size does
   * when it is told how many there are; only this asks whether it is ever told. With the line that
   * remembers the count gone, every map in this file but this one draws exactly the same.
   */
  it('on a full screen only some of them sway, and the rest are drawn plainly', async () => {
    const crowd = Array.from({ length: 400 }, (_, i) =>
      stamp(80 + (i % 25) * 60, 50 + Math.floor(i / 25) * 60, 40),
    )
    await arrive({ ...MEADOW, pieces: crowd })
    await run(32)
    const drawn = stamps()
    expect(drawn).toHaveLength(400)
    const swaying = drawn.filter((s) => !s.plain).length
    expect(swaying).toBeGreaterThan(100)
    expect(swaying).toBeLessThanOrEqual(175)
  })

  it('one with frames of its own plays them and does not sway, until it is hit', async () => {
    const fire: Drawing = {
      ...picture('fire', '#e65100'),
      fps: 12,
      strokes: [0, 1].map((f) => ({ t: 'brush', c: '#e65100', a: 0.8, w: 0.03, f, p: [f, 1] })),
    }
    await arrive({
      ...MEADOW,
      palette: [...MEADOW.palette, fire],
      pieces: [stamp(TREE.x, TREE.y, TREE.wide, { art: 1 }), stamp(FAR.x, FAR.y, FAR.wide)],
    })
    const frames = new Set<unknown>()
    await run(400, () => {
      const [burning, still] = stamps()
      frames.add(burning.pic)
      expect(burning.plain).toBe(true)
      near(burning.box, boxOf(TREE))
      /* the control: something on this map is swaying */
      expect(still.plain).toBe(false)
    })
    expect(frames.size).toBe(2)
    let least = 1
    await press('f', 300, () => (least = Math.min(least, stamps()[0].m[3])))
    expect(least).toBeLessThan(0.9)
  })

  /**
   * ⚠️ THE NULL CONTROL. With less motion asked for, the park has to be told to draw exactly what
   * it was told before any of this existed: three blits, one transform, and nothing in the air.
   */
  it('with less motion asked for, draws every stamp plainly, swing or no swing', async () => {
    localStorage.setItem('reduce_motion_v1', '1')
    await arrive()
    fireEvent.click(screen.getByRole('button', { name: /hitboxes/ }))
    let swinging = 0
    let casting = 0
    const plainly = () => {
      if (document.querySelector('.park-box.is-hit')) swinging++
      if (document.querySelector('.park-one.is-casting')) casting++
      const pass = lastPass('park-scenery')
      expect(pass.filter((c) => c[0] === 'setTransform')).toEqual([])
      const drawn = pass.filter((c) => c[0] === 'drawImage')
      expect(drawn).toHaveLength(3)
      ;[TREE, STUMP, FAR].forEach((s, i) => near(drawn[i].slice(2) as number[], boxOf(s)))
      expect(bits()).toEqual([])
    }
    await press('f', 700, plainly)
    await press('e', 1600, plainly)
    /* the control on the control: both blows really were out, or "nothing moved" says nothing */
    expect(swinging).toBeGreaterThan(3)
    expect(casting).toBeGreaterThan(20)
  })

  it('a cast rocks it too, but not while it is still only a mark on the grass', async () => {
    await arrive()
    let early = 1
    await press('e', 240, () => {
      early = Math.min(early, stamps()[0].m[3])
      expect(bits()).toEqual([])
    })
    expect(document.querySelector('.park-one.is-casting')).toBeTruthy()
    expect(early).toBe(1)
    let least = 1
    let most = 0
    await run(1700, () => {
      least = Math.min(least, stamps()[0].m[3])
      most = Math.max(most, bits().length)
    })
    expect(least).toBeLessThan(0.9)
    expect(most).toBeGreaterThanOrEqual(6)
  })

  /**
   * ⚠️ THE BIGGEST STAMP IS TWO SCREENS TALL, so you can stand near its edge with its middle a
   * whole screen away. What you knock off it is at your feet and has to be drawn there.
   */
  it('draws what you knock off a rug whose middle is off the screen', async () => {
    await arrive({ ...MEADOW, pieces: [stamp(800, 1500, 24 * 88)] })
    let most = 0
    await press('f', 400, () => {
      const seen = bits()
      most = Math.max(most, seen.length)
      /* two creatures of you, or thereabouts: 88px each, on a canvas four fifths the size */
      for (const [, x, y] of seen)
        expect(Math.hypot(x / 0.8 - 800, y / 0.8 - 500)).toBeLessThan(88 * 3)
    })
    expect(most).toBe(6)
  })

  it('stops at once when the switch is thrown while bits are in the air', async () => {
    await arrive()
    await press('f', 200)
    expect(bits().length).toBeGreaterThan(0)
    const { setMotionReduced } = await import('../ui/motion')
    await act(async () => setMotionReduced(true))
    await run(32)
    expect(bits()).toEqual([])
    expect(stamps().every((s) => s.plain)).toBe(true)
    /* and nothing was saved up for when it is switched back */
    await act(async () => setMotionReduced(false))
    await run(32)
    expect(bits()).toEqual([])
    expect(stamps()[0].m[3]).toBe(1)
  })

  it('leaves nothing hanging over the field when you walk out, or when you walk back in', async () => {
    await arrive()
    await press('f', 200)
    expect(bits().length).toBeGreaterThan(0)
    fireEvent.click(screen.getByRole('button', { name: /Leave/ }))
    await run(16)
    /* wiped, and nothing drawn since */
    expect(lastPass('park-swarm')).toEqual([['clearRect', 0, 0, 1280, 800]])
    /* straight back in, before the bits would have run out by themselves */
    fireEvent.click(screen.getByRole('button', { name: /Walk into the park/ }))
    await run(32)
    expect(document.querySelector('.park-scenery')).toBeTruthy()
    expect(bits()).toEqual([])
    expect(stamps()[0].m[3]).toBe(1)
  })
})
