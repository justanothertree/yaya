import { describe, expect, it } from 'vitest'
import { answerText, askKey, fieldMax, scrimMeansNo } from './askRules'

describe('what a typed answer is worth', () => {
  it('is the words, without the spaces round them', () => {
    expect(answerText('  Clawbert the Second ', false)).toBe('Clawbert the Second')
    expect(answerText(' wing 2 ', true)).toBe('wing 2')
  })

  it('is nobody answering, where a picture has to be called something', () => {
    expect(answerText('', false)).toBeNull()
    expect(answerText('   ', false)).toBeNull()
  })

  it('is no name at all, where a layer can go back to being Layer 2', () => {
    /* not null: null is Cancel, and a rename that read them alike could never clear a name */
    expect(answerText('', true)).toBe('')
    expect(answerText('  ', true)).toBe('')
  })
})

describe('how long an answer may be', () => {
  it('is the limit, for a new name', () => {
    expect(fieldMax(60, '')).toBe(60)
    expect(fieldMax(60, 'Rex')).toBe(60)
  })

  it('never cuts the name something already has', () => {
    /* ninety letters, from when the browser asked and had no limit */
    const old = 'the long afternoon by the river '.repeat(3).slice(0, 90)
    expect(old).toHaveLength(90)
    expect(fieldMax(60, old)).toBe(90)
  })

  it('is no limit where none was asked for', () => {
    expect(fieldMax(undefined, 'Rex')).toBeUndefined()
  })
})

describe('a press on the page behind the question', () => {
  it('is a no when it began and ended out there', () => {
    expect(scrimMeansNo(true, true)).toBe(true)
  })

  it('is not one when either end of it was in the box', () => {
    /* selecting the name by dragging, and letting go past the edge of the box */
    expect(scrimMeansNo(false, true)).toBe(false)
    /* and the other way: a slip onto the box before letting go */
    expect(scrimMeansNo(true, false)).toBe(false)
  })
})

describe('a key pressed in the box', () => {
  const pressed = (key: string, repeat = false) => askKey({ key, repeat })

  it('does nothing at all when it is the Enter that opened it, still held down', () => {
    expect(pressed('Enter', true)).toBe('swallow')
    expect(pressed('Enter')).toBe('keep')
  })

  it('reaches the window only when it is Escape or Tab', () => {
    expect(pressed('Escape')).toBe('pass')
    expect(pressed('Tab')).toBe('pass')
    /* the keys that walk between rooms, and the ones Paint deletes, undoes and samples on */
    for (const k of ['ArrowLeft', 'ArrowRight', 'Delete', 'Backspace', 'z', 'i', ' '])
      expect(pressed(k)).toBe('keep')
  })

  it('goes on typing when a letter is held', () => {
    expect(pressed('o', true)).toBe('keep')
  })
})
