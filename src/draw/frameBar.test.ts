import { describe, expect, it } from 'vitest'
import { copyFits, frameLine, type FrameNow } from './frameBar'

/**
 * The sentence at the end of the frame bar, as somebody would read it off the screen.
 *
 * ⚠️ EVERY FIELD IS SET, because a line that is right about an empty drawing is right about nothing:
 * frame 3 of 5, with something behind it, a full frame before it and Select on.
 */
const at = (over: Partial<FrameNow> = {}): FrameNow => ({
  at: 2,
  reel: 5,
  lines: 40,
  own: 0,
  last: 6,
  selecting: false,
  behind: true,
  ...over,
})

describe('what the frame bar says', () => {
  it('is nothing on a frame with something on it', () => {
    expect(frameLine(at({ own: 3 }))).toBeNull()
    expect(frameLine(at({ own: 3, selecting: true }))).toBeNull()
  })

  it('names the empty frame by the number on the counter, and offers the frame before it', () => {
    expect(frameLine(at())).toBe('Frame 3 is empty. Draw on it, or press ⧉ From last.')
  })

  it('does not offer ⧉ From last where that button would do nothing', () => {
    expect(frameLine(at({ last: 0 }))).toBe('Frame 3 is empty. Draw on it.')
    expect(frameLine(at({ at: 0, last: 0 }))).toBe('Frame 1 is empty. Draw on it.')
  })

  it('says a drag would move the background everywhere, only when it would', () => {
    const all = 'What you see is behind every frame, so moving it moves it everywhere.'
    expect(frameLine(at({ selecting: true }))).toBe(`Frame 3 is empty. ${all}`)
    /* a brush in the hand moves nothing, and an empty page has nothing to move */
    expect(frameLine(at({ selecting: false }))).not.toContain('everywhere')
    expect(frameLine(at({ selecting: true, behind: false }))).not.toContain('everywhere')
  })

  it('says why both frame buttons are grey at sixty, and not at fifty-nine', () => {
    expect(frameLine(at({ reel: 59, own: 1 }))).toBeNull()
    expect(frameLine(at({ reel: 60, own: 1 }))).toBe('60 frames is the most a drawing holds.')
    expect(frameLine(at({ reel: 60 }))).toMatch(/^Frame 3 is empty\..*60 frames is the most/)
  })

  it('says a copy would be cut off, with the number it would come to', () => {
    expect(frameLine(at({ lines: 3990, own: 10 }))).toBeNull()
    expect(frameLine(at({ lines: 3990, own: 11 }))).toBe(
      'A copy would make 4001 lines. A drawing holds 4000.',
    )
    /* on an empty frame the copy is of the frame before, and is not offered in the same breath */
    expect(frameLine(at({ lines: 3999, last: 6 }))).toBe(
      'Frame 3 is empty. Draw on it. A copy would make 4005 lines. A drawing holds 4000.',
    )
  })

  it('and a drawing that is exactly full is still one that fits', () => {
    expect([copyFits(3999, 1), copyFits(4000, 1)]).toEqual([true, false])
  })
})
