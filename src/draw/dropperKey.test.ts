import { describe, expect, it } from 'vitest'
import { dropperKey, takesLetters, type DropperPress } from './dropperKey'

const press = (key: string, over: Partial<DropperPress> = {}): DropperPress => ({
  key,
  ctrlKey: false,
  metaKey: false,
  altKey: false,
  repeat: false,
  defaultPrevented: false,
  ...over,
})
const room = { armed: false, menuOpen: false, busy: false, mine: true }
const armed = { ...room, armed: true }

const PAGE = { tagName: 'BODY' }
const BUTTON = { tagName: 'BUTTON', type: 'button' }
/* the Size slider, which keeps the focus after it has been moved */
const SIZE = { tagName: 'INPUT', type: 'range' }
const TYPING = [
  { tagName: 'INPUT', type: 'text' },
  { tagName: 'INPUT', type: 'search' },
  { tagName: 'INPUT' },
  { tagName: 'TEXTAREA', type: 'textarea' },
  { tagName: 'SELECT', type: 'select-one' },
  { tagName: 'DIV', isContentEditable: true },
]

describe('the I key', () => {
  it('arms the dropper from the page, from a button, and from a slider somebody just moved', () => {
    for (const at of [PAGE, BUTTON, SIZE, null]) {
      expect(dropperKey(press('i'), at, room)).toBe('toggle')
      expect(dropperKey(press('i'), at, armed)).toBe('toggle')
    }
  })

  it('is the same key with Shift or Caps Lock', () => {
    expect(dropperKey(press('I'), PAGE, room)).toBe('toggle')
  })

  it('is a letter where somebody is typing, or picks from a list', () => {
    for (const at of TYPING) {
      expect(takesLetters(at)).toBe(true)
      expect(dropperKey(press('i'), at, room)).toBeNull()
    }
  })

  it('leaves the browser its own, and a held key counts once', () => {
    for (const held of ['ctrlKey', 'metaKey', 'altKey', 'repeat', 'defaultPrevented'] as const)
      expect(dropperKey(press('i', { [held]: true }), PAGE, room)).toBeNull()
  })

  it('is nobody’s while something else has the room, or a room beside this one does', () => {
    expect(dropperKey(press('i'), PAGE, { ...room, busy: true })).toBeNull()
    expect(dropperKey(press('i'), PAGE, { ...room, mine: false })).toBeNull()
  })

  it('leaves every other key alone', () => {
    for (const k of ['o', 'z', 'Delete', 'Enter', ' ', 'ArrowLeft'])
      expect(dropperKey(press(k), PAGE, armed)).toBeNull()
  })
})

describe('Escape', () => {
  it('puts the dropper down, with the focus on a slider too', () => {
    expect(dropperKey(press('Escape'), PAGE, armed)).toBe('off')
    expect(dropperKey(press('Escape'), SIZE, armed)).toBe('off')
  })

  it('is not the dropper’s when it is not armed, so the selection still gets it', () => {
    expect(dropperKey(press('Escape'), PAGE, room)).toBeNull()
  })

  it('belongs to an open menu first', () => {
    expect(dropperKey(press('Escape'), PAGE, { ...armed, menuOpen: true })).toBeNull()
  })

  it('belongs to the field somebody is typing in', () => {
    expect(dropperKey(press('Escape'), TYPING[0], armed)).toBeNull()
  })
})
