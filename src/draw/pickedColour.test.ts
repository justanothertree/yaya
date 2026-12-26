import { describe, expect, it } from 'vitest'
import { pickedColour } from './pickedColour'
import { NONE } from './strokes'

/* one pixel as getImageData gives it: red, green, blue, and how solid */
const HALF_RED = [255, 0, 0, 128]
const NOTHING = [0, 0, 0, 0]

describe('the colour copied off the picture', () => {
  it('is the one you can see, on coloured paper', () => {
    /* half a red over blue is purple on the screen, with as much of the one as of the other */
    expect(pickedColour(HALF_RED, '#0000ff')).toBe('#80007f')
  })

  it('is the paper, where nothing is drawn on it', () => {
    /* it was Transparent, so the next stroke rubbed out */
    expect(pickedColour(NOTHING, '#2050c0')).toBe('#2050c0')
    expect(pickedColour(NOTHING, '#2050C0')).toBe('#2050c0')
  })

  it('is the ink, where it is solid, whatever is under it', () => {
    expect(pickedColour([18, 52, 86, 255], '#ffffff')).toBe('#123456')
    expect(pickedColour([18, 52, 86, 255], null)).toBe('#123456')
  })

  it('is Transparent on a page with no paper, and thin paint is the ink it was drawn in', () => {
    expect(pickedColour(NOTHING, null)).toBe(NONE)
    /* the faintest edge of a stroke is not a colour anybody can see */
    expect(pickedColour([255, 0, 0, 7], null)).toBe(NONE)
    expect(pickedColour(HALF_RED, null)).toBe('#ff0000')
  })

  it('takes a paper that is not a colour for no paper', () => {
    expect(pickedColour(NOTHING, 'none')).toBe(NONE)
    expect(pickedColour(HALF_RED, 'rebeccapurple')).toBe('#ff0000')
  })
})
