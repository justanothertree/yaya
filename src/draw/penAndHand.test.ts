import { describe, expect, it } from 'vitest'
import { HAND_NEAR, penAndHand } from './penAndHand'

describe('penAndHand', () => {
  it('leaves fingers alone when there is no pen', () => {
    const g = penAndHand()
    expect(g.down(1, 'touch', 0)).toBe('draw')
    expect(g.down(2, 'touch', 40)).toBe('draw')
    expect(g.move(1, 'touch', 50)).toBe(false)
    expect(g.up(1, 60)).toBe(false)
    expect(g.up(2, 60)).toBe(false)
    expect(g.down(1, 'mouse', 70)).toBe('draw')
  })

  it('ignores a hand that comes down while the pen is drawing, all the way to its lifting', () => {
    const g = penAndHand()
    expect(g.down(5, 'pen', 0)).toBe('draw')
    expect(g.down(6, 'touch', 1000)).toBe('ignore')
    expect(g.move(6, 'touch', 1010)).toBe(true)
    expect(g.move(5, 'pen', 1010)).toBe(false)
    expect(g.up(6, 1100)).toBe(true)
    expect(g.up(5, 1200)).toBe(false)
  })

  it('gives the paper to the pen when the hand got there first', () => {
    const g = penAndHand()
    expect(g.down(6, 'touch', 0)).toBe('draw')
    expect(g.down(5, 'pen', 80)).toBe('takeover')
    expect(g.move(6, 'touch', 90)).toBe(true)
    expect(g.up(6, 200)).toBe(true)
  })

  it('keeps a resting hand a hand between one line and the next', () => {
    const g = penAndHand()
    g.down(5, 'pen', 0)
    g.down(6, 'touch', 10)
    g.up(5, 100)
    /* long after the pen has gone, the hand is still down and a second part of it touches */
    expect(g.move(6, 'touch', 5000)).toBe(true)
    expect(g.down(7, 'touch', 5000)).toBe('ignore')
    expect(g.up(6, 5100)).toBe(true)
    expect(g.up(7, 5100)).toBe(true)
    /* and once it has all been lifted, a finger is a finger */
    expect(g.down(8, 'touch', 5200)).toBe('draw')
  })

  it('takes a touch just after the pen was here for the hand, lifted or only passing over', () => {
    const g = penAndHand()
    g.down(5, 'pen', 0)
    g.up(5, 100)
    expect(g.down(6, 'touch', 100 + HAND_NEAR - 1)).toBe('ignore')
    g.up(6, 700)
    g.move(5, 'pen', 2000)
    expect(g.down(7, 'touch', 2010)).toBe('ignore')
    g.up(7, 2020)
    expect(g.down(8, 'touch', 2000 + HAND_NEAR)).toBe('draw')
  })

  it('lets fingers draw again after a pen that never said it had gone', () => {
    const g = penAndHand()
    g.down(5, 'pen', 0)
    expect(g.pen).toBe(5)
    g.lost(9000)
    expect(g.down(6, 'touch', 9000 + HAND_NEAR)).toBe('draw')
  })
})
