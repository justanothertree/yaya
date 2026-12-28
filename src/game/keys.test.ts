import { describe, expect, it } from 'vitest'
import { readGameKey, STEP, WIRE_KEY, type Steer } from './keys'

/**
 * Which key is which, asked of every key the game takes and of the ones it must leave alone.
 *
 * The board only takes a key while it holds the keyboard; that is the handler's business in
 * manager.tsx and is not asked here. This is the question before it: is it one of ours at all.
 */
const STEERS: Steer[] = ['up', 'down', 'left', 'right']

describe('steering', () => {
  it('the arrows', () => {
    expect(readGameKey({ key: 'ArrowUp', code: 'ArrowUp' })).toBe('up')
    expect(readGameKey({ key: 'ArrowDown', code: 'ArrowDown' })).toBe('down')
    expect(readGameKey({ key: 'ArrowLeft', code: 'ArrowLeft' })).toBe('left')
    expect(readGameKey({ key: 'ArrowRight', code: 'ArrowRight' })).toBe('right')
  })

  it('WASD, lower case', () => {
    expect(readGameKey({ key: 'w', code: 'KeyW' })).toBe('up')
    expect(readGameKey({ key: 'a', code: 'KeyA' })).toBe('left')
    expect(readGameKey({ key: 's', code: 'KeyS' })).toBe('down')
    expect(readGameKey({ key: 'd', code: 'KeyD' })).toBe('right')
  })

  it('WASD, with Shift or Caps Lock', () => {
    expect(readGameKey({ key: 'W', code: 'KeyW' })).toBe('up')
    expect(readGameKey({ key: 'A', code: 'KeyA' })).toBe('left')
    expect(readGameKey({ key: 'S', code: 'KeyS' })).toBe('down')
    expect(readGameKey({ key: 'D', code: 'KeyD' })).toBe('right')
  })

  it('by the letter typed, not by where the key is', () => {
    /* an AZERTY keyboard: the key in QWERTY's W place types z, and w is down where Z was */
    expect(readGameKey({ key: 'z', code: 'KeyW' })).toBe(null)
    expect(readGameKey({ key: 'q', code: 'KeyA' })).toBe(null)
    expect(readGameKey({ key: 'w', code: 'KeyZ' })).toBe('up')
    expect(readGameKey({ key: 'a', code: 'KeyQ' })).toBe('left')
  })

  it('without a code at all', () => {
    expect(readGameKey({ key: 'ArrowUp' })).toBe('up')
    expect(readGameKey({ key: 'd' })).toBe('right')
  })
})

describe('Space', () => {
  it('as every browser sends it now', () => {
    expect(readGameKey({ key: ' ', code: 'Space' })).toBe('pause')
  })

  it('with no code, or an empty one', () => {
    expect(readGameKey({ key: ' ' })).toBe('pause')
    expect(readGameKey({ key: ' ', code: '' })).toBe('pause')
  })

  it("as the legacy 'Spacebar'", () => {
    expect(readGameKey({ key: 'Spacebar' })).toBe('pause')
    expect(readGameKey({ key: 'Spacebar', code: '' })).toBe('pause')
  })

  it('by the physical key when it types something else', () => {
    /* a no-break space from AltGr+Space, and a key the browser could not name */
    expect(readGameKey({ key: '\u00a0', code: 'Space' })).toBe('pause')
    expect(readGameKey({ key: 'Unidentified', code: 'Space' })).toBe('pause')
  })
})

describe('keys that are not the game’s', () => {
  it.each([
    ['e', 'KeyE'],
    ['E', 'KeyE'],
    ['q', 'KeyQ'],
    ['x', 'KeyX'],
    ['Tab', 'Tab'],
    ['Enter', 'Enter'],
    ['Escape', 'Escape'],
    ['Shift', 'ShiftLeft'],
    ['Control', 'ControlLeft'],
    ['PageDown', 'PageDown'],
    ['Home', 'Home'],
    ['1', 'Digit1'],
    ['', ''],
    ['Unidentified', ''],
  ])('%j (%s) is left alone', (key, code) => {
    expect(readGameKey({ key, code })).toBe(null)
    expect(readGameKey({ key })).toBe(null)
  })

  it('a longer string that only starts like one', () => {
    expect(readGameKey({ key: 'ww' })).toBe(null)
    expect(readGameKey({ key: 'Space' })).toBe(null)
    expect(readGameKey({ key: 'ArrowUpLeft' })).toBe(null)
    expect(readGameKey({ key: '  ' })).toBe(null)
  })
})

describe('a step', () => {
  it('is one cell, along one axis', () => {
    for (const d of STEERS) expect(Math.abs(STEP[d].x) + Math.abs(STEP[d].y), d).toBe(1)
  })

  it('up is toward the top of the screen, where y is smaller, and left is where x is', () => {
    /* the renderer draws a cell at y * cell, counted down from the top */
    expect(STEP.up.y).toBeLessThan(0)
    expect(STEP.down.y).toBeGreaterThan(0)
    expect(STEP.left.x).toBeLessThan(0)
    expect(STEP.right.x).toBeGreaterThan(0)
  })

  it('opposite ways cancel', () => {
    expect(STEP.up.x + STEP.down.x).toBe(0)
    expect(STEP.up.y + STEP.down.y).toBe(0)
    expect(STEP.left.x + STEP.right.x).toBe(0)
    expect(STEP.left.y + STEP.right.y).toBe(0)
  })
})

describe('what goes to the relay', () => {
  it('is the arrow for that direction, whichever key was pressed', () => {
    const sent = (key: string) => WIRE_KEY[readGameKey({ key }) as Steer]
    expect([sent('w'), sent('W'), sent('ArrowUp')]).toEqual(['ArrowUp', 'ArrowUp', 'ArrowUp'])
    expect([sent('s'), sent('S'), sent('ArrowDown')]).toEqual([
      'ArrowDown',
      'ArrowDown',
      'ArrowDown',
    ])
    expect([sent('a'), sent('A'), sent('ArrowLeft')]).toEqual([
      'ArrowLeft',
      'ArrowLeft',
      'ArrowLeft',
    ])
    expect([sent('d'), sent('D'), sent('ArrowRight')]).toEqual([
      'ArrowRight',
      'ArrowRight',
      'ArrowRight',
    ])
  })

  it('and reads back as the direction it was sent for', () => {
    for (const d of STEERS) expect(readGameKey({ key: WIRE_KEY[d] }), d).toBe(d)
  })
})
