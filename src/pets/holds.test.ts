// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { bakeSprite } from '../audio/artSprite'
import type { Drawing } from '../draw/strokes'
import { paintPet } from './paint'
import { rigOf } from './rig'

/**
 * A held frame, everywhere a creature or a picture plays that is not the room it was drawn in.
 *
 * ⚠️ ASKED OF WHAT GOT PAINTED. Every frame here is a line in a colour of its own, and the canvas
 * remembers the colours it was given — so the question is "what was up at half past", and there is
 * no arithmetic about ticks in it to agree with.
 */
const seen: string[] = []
const noting = (): CanvasRenderingContext2D => {
  const state: Record<string, unknown> = { strokeStyle: '', globalAlpha: 1 }
  return new Proxy(state, {
    get: (t, k: string) => {
      if (k === 'stroke') return () => void seen.push(String(t.strokeStyle))
      if (k === 'getTransform') return () => new DOMMatrix()
      return k in t ? t[k] : () => undefined
    },
    set: (t, k: string, v) => ((t[k] = v), true),
  }) as unknown as CanvasRenderingContext2D
}

beforeEach(() => {
  seen.length = 0
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
    () => noting() as unknown as ReturnType<HTMLCanvasElement['getContext']>,
  )
})
afterEach(() => vi.restoreAllMocks())

const RED = '#ff0000'
const GREEN = '#00ff00'
const BLUE = '#0000ff'
const on = (c: string, f?: number): Drawing['strokes'][number] => ({
  t: 'line',
  c,
  a: 1,
  w: 0.1,
  p: [0.1, 0.1, 0.9, 0.9],
  l: 0,
  f,
})
const creature = (over: Partial<Drawing>): Drawing => ({
  v: 1,
  name: 'pip',
  ratio: 1,
  bg: null,
  layers: ['body'],
  fps: 10,
  strokes: [on(RED, 0), on(GREEN, 1), on(BLUE, 2)],
  ...over,
})

describe('a creature with a held frame', () => {
  const upAt = (art: Drawing, tenths: number): string[] => {
    seen.length = 0
    paintPet(noting(), art, rigOf(art), 100, 100, { t: tenths / 10 + 0.05 })
    return [...new Set(seen)]
  }

  it('shows it for as long as it is held, then the rest, then round again', () => {
    const art = creature({ holds: { '0': 3 } })
    const shown = Array.from({ length: 7 }, (_, n) => upAt(art, n)[0])
    expect(shown).toEqual([RED, RED, RED, GREEN, BLUE, RED, RED])
    /* and one with nothing held plays as it always has */
    const plain = Array.from({ length: 4 }, (_, n) => upAt(creature({}), n)[0])
    expect(plain).toEqual([RED, GREEN, BLUE, RED])
  })

  it('and a frame that is a pose is in neither the loop nor its timing', () => {
    const art = creature({ holds: { '0': 2, '1': 5 }, poses: { '1': 'down' } })
    const shown = Array.from({ length: 6 }, (_, n) => upAt(art, n)[0])
    expect(shown).toEqual([RED, RED, BLUE, RED, RED, BLUE])
  })

  /**
   * ⚠️ ONE FRAME HELD FOR THREE TICKS IS STILL ONE FRAME. Asking how many TICKS there are takes this
   * creature off the rig that makes it breathe and shows it as a photograph of itself.
   */
  it('and one drawn frame with a pose still breathes, however long it is held', () => {
    const art = creature({
      strokes: [on(RED, 0), on(BLUE, 1)],
      poses: { '1': 'down' },
      holds: { '0': 3 },
    })
    const moved = vi.fn()
    paintPet(noting(), art, rigOf(art), 100, 100, { t: 1 }, moved)
    expect(moved).toHaveBeenCalled()
    /* the control: one with a loop to play is not on the rig */
    const played = vi.fn()
    paintPet(noting(), creature({}), rigOf(creature({})), 100, 100, { t: 1 }, played)
    expect(played).not.toHaveBeenCalled()
  })
})

describe('a picture in the visualiser', () => {
  it('is painted once for each frame and shown for as many ticks as it is held', () => {
    const sprite = bakeSprite(creature({ holds: { '1': 3 } }), 64)!
    expect(sprite.cells).toHaveLength(5)
    expect(new Set(sprite.cells).size).toBe(3)
    expect(sprite.cells[1]).toBe(sprite.cells[2])
    expect(sprite.cells[2]).toBe(sprite.cells[3])
    expect(seen).toEqual([RED, GREEN, BLUE])
  })
})
