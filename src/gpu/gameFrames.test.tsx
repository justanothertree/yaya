// @vitest-environment happy-dom
/**
 * What the Lab's 2D games put on their canvas, frame by frame (CanvasStage.tsx): that a board
 * changed before the first move is the board on screen, that a tap lands where the board on screen
 * says it will, that two players at one keyboard each see the column they are on, and that a game
 * at rest paints nothing while a game in motion paints every frame.
 *
 * ⚠️ HAPPY-DOM HAS NO CANVAS, so the 2D context here is a stand-in that records every call, and
 * frames are stepped by hand through a queued requestAnimationFrame. A "picture" is everything
 * from one whole-canvas fill to the next, which is how each of these games starts a frame. What it
 * cannot show is a pixel: the expectations are about what was drawn and where, read off the calls.
 *
 * Every expectation comes from the world rather than from the drawing code's arithmetic: the
 * columns and rows a size button names, the dots an n-by-n board has, the colour the scoreboard
 * gives a player, the proportions of the arena chosen, a board that looks as it did before a ball
 * crossed it. The geometry a tap is aimed with is read back off the picture itself, so the test
 * shares no sum with the code that maps the tap.
 */
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { BonsaiDemo } from './BonsaiDemo'
import { DotsDemo } from './DotsDemo'
import { FourRowDemo } from './FourRowDemo'
import { LanderDemo } from './LanderDemo'
import { LevelsDemo } from './LevelsDemo'
import { PegDropDemo } from './PegDropDemo'
import { TimeTrialDemo } from './TimeTrialDemo'
import { TrailsDemo } from './TrailsDemo'
import { encode } from './bonsai'
import { ARENAS, COLOURS } from './trails'

/* Bonsai's redraw key is built from encode(); counting the calls is how a frame is asked whether
   it built one. The real function still runs. */
vi.mock('./bonsai', async (importOriginal) => {
  const real = await importOriginal<typeof import('./bonsai')>()
  return { ...real, encode: vi.fn(real.encode) }
})

/* ── the stand-in canvas ─────────────────────────────────────────────────────────────────── */

type Call = { fn: string; args: unknown[]; fill: unknown; stroke: unknown; alpha: unknown }
const rec = { calls: [] as Call[], queue: [] as FrameRequestCallback[], now: 1000 }
/** the canvas's box, in CSS pixels and (at a devicePixelRatio of 1) in backing pixels */
const W = 600
const H = 400

function recorder(canvas: HTMLCanvasElement) {
  const state: Record<string, unknown> = {
    canvas,
    fillStyle: '#000',
    strokeStyle: '#000',
    globalAlpha: 1,
    lineWidth: 1,
    font: '10px x',
    textAlign: 'start',
    textBaseline: 'alphabetic',
    lineCap: 'butt',
    lineJoin: 'miter',
    shadowBlur: 0,
    shadowColor: '#000',
  }
  const note = (fn: string, args: unknown[]) =>
    rec.calls.push({
      fn,
      args,
      fill: state.fillStyle,
      stroke: state.strokeStyle,
      alpha: state.globalAlpha,
    })
  return new Proxy(state, {
    get(t, p) {
      if (typeof p !== 'string') return undefined
      if (p in t) return t[p]
      if (p === 'measureText') return () => ({ width: 10 })
      if (p === 'getLineDash') return () => []
      if (p === 'createLinearGradient' || p === 'createRadialGradient')
        return (...args: unknown[]) => {
          note(p, args)
          return { addColorStop() {} }
        }
      return (...args: unknown[]) => note(p, args)
    },
    set(t, p, v) {
      t[p as string] = v
      return true
    },
  })
}

beforeEach(() => {
  rec.calls = []
  rec.queue = []
  localStorage.clear()
  HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement) {
    return this.classList.contains('lab-canvas') ? recorder(this) : null
  } as never
  HTMLCanvasElement.prototype.getBoundingClientRect = function () {
    return { left: 0, top: 0, right: W, bottom: H, width: W, height: H, x: 0, y: 0, toJSON() {} }
  }
  for (const [prop, size] of [
    ['clientWidth', W],
    ['clientHeight', H],
  ] as const)
    Object.defineProperty(HTMLElement.prototype, prop, {
      configurable: true,
      get() {
        return (this as HTMLElement).classList?.contains('lab-canvas') ? size : 0
      },
    })
  window.requestAnimationFrame = (cb) => rec.queue.push(cb)
  window.cancelAnimationFrame = () => {}
  ;(globalThis as unknown as { Path2D: unknown }).Path2D = class {
    moveTo() {}
    lineTo() {}
    closePath() {}
    arc() {}
    rect() {}
    bezierCurveTo() {}
    quadraticCurveTo() {}
  }
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

/** step `n` animation frames, `gapMs` apart */
const frames = (n: number, gapMs = 16) => {
  for (let i = 0; i < n; i++) {
    rec.now += gapMs
    const q = rec.queue
    rec.queue = []
    act(() => q.forEach((cb) => cb(rec.now)))
  }
}
const whole = (c: Call) =>
  (c.fn === 'fillRect' || c.fn === 'clearRect') &&
  c.args[0] === 0 &&
  c.args[1] === 0 &&
  c.args[2] === W &&
  c.args[3] === H
/** the pictures begun since call `from`, each as the calls that drew it */
const pictures = (from = 0) => {
  const out: Call[][] = []
  for (const c of rec.calls.slice(from)) {
    if (whole(c)) out.push([])
    out[out.length - 1]?.push(c)
  }
  return out
}
/** the picture on the canvas now: the last one begun since the start */
const onScreen = () => pictures().at(-1) ?? []
const arcs = (p: Call[]) => p.filter((c) => c.fn === 'arc')
/** a touch on the canvas at a point in its backing pixels (the box is the same size) */
const tap = (x: number, y: number) =>
  fireEvent.pointerDown(screen.getByRole('img'), {
    pointerId: 1,
    pointerType: 'touch',
    clientX: x,
    clientY: y,
  })
/** the colour each scoreboard card is edged in: what the page tells you each player is */
const scoreColours = () =>
  [...document.querySelectorAll<HTMLElement>('.dice-score')].map(
    (d) => /#[0-9a-f]{6}/i.exec(d.getAttribute('style') ?? '')?.[0]?.toLowerCase() ?? '',
  )
const sameColour = (a: unknown, b: string) => String(a).toLowerCase() === b

/* ── a board changed before the first move (audit games-b-1) ──────────────────────────────── */

describe('a board changed before the first move is the board on screen', () => {
  it('Four in a row: a wider grid shows its columns, and a tap on the last one drops there', () => {
    render(<FourRowDemo />)
    frames(3)
    const wide = screen.getByRole('button', { name: /^Wide/ })
    const [cols, rows] = /(\d+)×(\d+)/
      .exec(wide.textContent ?? '')!
      .slice(1)
      .map(Number)
    // the grid it starts on is not the one being chosen, or there would be nothing to change
    expect(arcs(onScreen()).filter((c) => c.args[5] === true)).not.toHaveLength(cols * rows)

    fireEvent.click(wide)
    frames(3)
    // a hole is cut out of the frame for every space in the grid
    const holes = arcs(onScreen()).filter((c) => c.args[5] === true)
    expect(holes).toHaveLength(cols * rows)
    const across = [...new Set(holes.map((h) => h.args[0] as number))].sort((a, b) => a - b)
    expect(across).toHaveLength(cols)

    // touch the right-most column of the grid on screen; your disc falls down that column
    const mine = scoreColours()[0]
    tap(across[cols - 1], H / 2)
    frames(2)
    const discs = arcs(onScreen()).filter((c) => sameColour(c.fill, mine))
    expect(discs.length).toBeGreaterThan(0)
    expect(discs[0].args[0]).toBeCloseTo(across[cols - 1], 6)
  })

  it('Dots and boxes: a smaller board shows its dots, and a tap on its last line draws it', () => {
    render(<DotsDemo />)
    frames(3)
    const group = screen.getByRole('group', { name: 'Board size' })
    const three = within(group).getByRole('button', { name: '3 by 3 boxes' })
    expect(three.getAttribute('aria-pressed')).toBe('false')
    const n = 3
    // n boxes across take n + 1 dots, and as many down
    expect(arcs(onScreen())).not.toHaveLength((n + 1) ** 2)

    fireEvent.click(three)
    frames(3)
    const dots = arcs(onScreen())
    expect(dots).toHaveLength((n + 1) ** 2)

    // touch halfway between the bottom row's last two dots: the line between them is drawn
    const bottom = Math.max(...dots.map((d) => d.args[1] as number))
    const row = dots
      .filter((d) => d.args[1] === bottom)
      .map((d) => d.args[0] as number)
      .sort((a, b) => a - b)
    tap((row[n - 1] + row[n]) / 2, bottom)
    frames(2)
    expect(screen.getByRole('group', { name: /^The board/ }).getAttribute('aria-label')).toContain(
      `Now on: Across from row ${n + 1}, column ${n} to row ${n + 1}, column ${n + 1}, already drawn.`,
    )
  })

  it('Light trails: a new arena, layout or number of rivals shows before the first ride', () => {
    render(<TrailsDemo />)
    frames(3)
    /** the arena's floor: the first thing drawn after the whole-canvas fill */
    const floor = () => onScreen().find((c, i) => i > 0 && c.fn === 'fillRect')!
    /** the riders: each a white square on the floor */
    const riders = () => onScreen().filter((c) => c.fn === 'fillRect' && c.fill === '#ffffff')
    /** the blocks: squares in no rider's colour and no trail's (a banner is wide, not square) */
    const blocks = () =>
      onScreen().filter(
        (c) =>
          c.fn === 'fillRect' &&
          c.args[2] === c.args[3] &&
          c.fill !== '#ffffff' &&
          !(COLOURS as readonly string[]).includes(String(c.fill)),
      )

    const large = within(screen.getByRole('group', { name: 'Arena size' })).getByRole('button', {
      name: 'Large',
    })
    const [across, down] = ARENAS.large
    const shape = (c: Call) => (c.args[2] as number) / (c.args[3] as number)
    expect(shape(floor())).not.toBeCloseTo(across / down, 3)
    fireEvent.click(large)
    frames(3)
    expect(shape(floor())).toBeCloseTo(across / down, 3)

    expect(blocks()).toHaveLength(0)
    fireEvent.click(screen.getByRole('button', { name: 'Pillars' }))
    frames(3)
    expect(blocks().length).toBeGreaterThan(0)

    expect(riders()).toHaveLength(2)
    fireEvent.click(screen.getByRole('button', { name: '3 rivals' }))
    frames(3)
    // you, and three
    expect(riders()).toHaveLength(4)
  })
})

/* ── two players at one keyboard (audit games-b-2) ─────────────────────────────────────────── */

describe('Four in a row, two players at one keyboard', () => {
  it('each player sees the column they are on, and their disc waiting above it', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    render(<FourRowDemo />)
    frames(2)
    fireEvent.click(screen.getByRole('button', { name: 'Two players' }))
    frames(2)
    const grid = screen.getByRole('group', { name: /^The grid/ })
    const [first, second] = scoreColours()
    expect(first).not.toBe(second)

    /** the column the grid's label says the keyboard is on, from 1 */
    const named = () => Number(/Column (\d+)/.exec(grid.getAttribute('aria-label') ?? '')![1])
    /** what the picture shows for the column you are on: the disc waiting, and the frame round it */
    const cursor = (colour: string) => {
      const p = onScreen()
      const holes = arcs(p).filter((c) => c.args[5] === true)
      const xs = [...new Set(holes.map((h) => h.args[0] as number))].sort((a, b) => a - b)
      const top = Math.min(...holes.map((h) => h.args[1] as number))
      const x = xs[named() - 1]
      const waiting = arcs(p).filter(
        (c) => sameColour(c.fill, colour) && (c.args[1] as number) < top && c.args[0] === x,
      )
      const framed = p.filter(
        (c) =>
          c.fn === 'strokeRect' &&
          (c.args[0] as number) < x &&
          x < (c.args[0] as number) + (c.args[2] as number),
      )
      return { waiting: waiting.length, framed: framed.length }
    }

    fireEvent.keyDown(grid, { key: 'ArrowRight' })
    frames(2)
    expect(cursor(first)).toEqual({ waiting: 1, framed: 1 })

    fireEvent.keyDown(grid, { key: 'Enter' })
    frames(2)
    act(() => {
      vi.advanceTimersByTime(1000)
    })
    frames(2)
    expect(document.querySelector('.mc-line')?.textContent).toBe('Player 2’s turn.')

    fireEvent.keyDown(grid, { key: 'ArrowLeft' })
    frames(2)
    expect(cursor(second)).toEqual({ waiting: 1, framed: 1 })
  })
})

/* ── at rest and in motion (audit games-b-5, games-a-4) ────────────────────────────────────── */

describe('a game at rest paints nothing, and a game in motion paints every frame', () => {
  it('Level maker: a still room is not painted again until a move changes it', () => {
    render(<LevelsDemo />)
    frames(5)
    let m = rec.calls.length
    frames(60)
    expect(pictures(m)).toHaveLength(0)

    // a turn spent waiting is a move: the count goes up, and the room is painted for it
    const room = document.querySelector<HTMLElement>('.lv-room')!
    m = rec.calls.length
    fireEvent.keyDown(room, { key: ' ' })
    frames(3)
    expect(document.querySelector('.lv-room .lab-score')?.textContent).toMatch(/^1 moves/)
    expect(pictures(m)).toHaveLength(1)
    m = rec.calls.length
    frames(60)
    expect(pictures(m)).toHaveLength(0)
  })

  it('Peg drop: a ball is painted every frame it falls, and the board after it is as before', () => {
    render(<PegDropDemo />)
    // a landing rings a bell, and there is no audio here
    fireEvent.click(screen.getByRole('button', { name: 'Sound' }))
    frames(5)
    const empty = onScreen()
    expect(empty.length).toBeGreaterThan(0)
    let m = rec.calls.length
    frames(60)
    expect(pictures(m)).toHaveLength(0)

    m = rec.calls.length
    fireEvent.click(screen.getByRole('button', { name: /Drop/ }))
    frames(30)
    expect(pictures(m)).toHaveLength(30)
    // and on until it has landed, faded and the slot it lit has gone dark: a few seconds at most
    frames(600)
    m = rec.calls.length
    frames(60)
    expect(pictures(m)).toHaveLength(0)
    const strip = (p: Call[]) => p.map((c) => [c.fn, c.args, c.fill, c.alpha])
    expect(strip(onScreen())).toEqual(strip(empty))
  })

  it('Lander: waiting, nothing is painted; flying, every frame; come down, nothing again', () => {
    render(<LanderDemo />)
    frames(5)
    let m = rec.calls.length
    frames(60)
    expect(pictures(m)).toHaveLength(0)

    fireEvent.click(screen.getByRole('button', { name: /Launch/ }))
    m = rec.calls.length
    frames(30, 33)
    expect(pictures(m)).toHaveLength(30)
    // let it fall, engine off, until it is down one way or the other
    const line = () => document.querySelector('.mc-line')?.textContent ?? ''
    for (let i = 0; i < 3000 && /^Flying/.test(line()); i++) {
      m = rec.calls.length
      frames(1, 33)
    }
    expect(line()).toMatch(/^(Landed|Crashed)/)
    // the frame it came down in shows it down
    expect(pictures(m)).toHaveLength(1)
    m = rec.calls.length
    frames(60)
    expect(pictures(m)).toHaveLength(0)
  })

  it('Time trial: paused, nothing is painted; driving, every frame; paused again, nothing', () => {
    render(<TimeTrialDemo />)
    frames(5)
    let m = rec.calls.length
    frames(60)
    expect(pictures(m)).toHaveLength(0)

    fireEvent.click(screen.getByRole('button', { name: '▶ Drive' }))
    m = rec.calls.length
    frames(30)
    expect(pictures(m)).toHaveLength(30)

    // paused, it is painted once more, to say so, and then left
    fireEvent.click(screen.getByRole('button', { name: '⏸ Pause' }))
    m = rec.calls.length
    frames(60)
    expect(pictures(m)).toHaveLength(1)
    expect(
      pictures(m)[0].some((c) => c.fn === 'fillText' && /^Paused/.test(String(c.args[0]))),
    ).toBe(true)
  })

  it('Bonsai: a swaying tree is painted every frame without building a key it never reads', () => {
    render(<BonsaiDemo />)
    frames(5)
    const built = vi.mocked(encode)
    built.mockClear()
    const m = rec.calls.length
    frames(60)
    expect(pictures(m)).toHaveLength(60)
    expect(built).not.toHaveBeenCalled()
  })

  it('Bonsai held still: a tree is painted once, and again when it grows', () => {
    localStorage.setItem('reduce_motion_v1', '1')
    render(<BonsaiDemo />)
    frames(5)
    let m = rec.calls.length
    frames(60)
    expect(pictures(m)).toHaveLength(0)
    m = rec.calls.length
    fireEvent.click(screen.getByRole('button', { name: /Grow a season/ }))
    frames(3)
    expect(pictures(m)).toHaveLength(1)
  })
})
