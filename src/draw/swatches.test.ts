// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NONE, RAINBOW, type Stroke } from './strokes'
import { coloursIn, loadRecent, pushRecent, readRecent, saveRecent } from './swatches'

/** a stroke in this colour, on a layer nobody would call the default */
const line = (c: string, over: Partial<Stroke> = {}): Stroke => ({
  t: 'crayon',
  c,
  a: 0.6,
  w: 0.03,
  l: 1,
  p: [0.1, 0.2, 0.3, 0.4],
  ...over,
})
const times = (n: number, c: string, over?: Partial<Stroke>) =>
  Array.from({ length: n }, () => line(c, over))

/**
 * A picture with one of everything: fourteen colours over three layers, some spelt in capitals, a
 * rainbow, a line of Transparent, a rubbed-out line still carrying the colour that was loaded, and
 * paper. ⚠️ THREE OF THE FOURTEEN HAVE TO GO beside the paper: the two used once, though they were
 * drawn before half the rest, and then the newest of six that tie. And the one used most is drawn
 * LAST, so an order by use would put it first.
 */
const PAPER = '#223344'
const EARLY = ['#a00000', '#a00001', '#A00002', '#a00003', '#a00004', '#a00005']
const LATER = ['#A00006', '#a00007', '#a00008', '#a00009', '#a0000a']
const ONCE = ['#0b0b0b', '#0c0c0c']
const MOST = '#Ffee00'
const RUBBED = '#c0ffee'
const PICTURE: Stroke[] = [
  ...EARLY.flatMap((c) => times(2, c, { l: 2 })),
  line(ONCE[0]),
  line(RAINBOW),
  line(NONE),
  line(RUBBED, { t: 'eraser' }),
  line(RUBBED, { t: 'eraser' }),
  line(RUBBED, { t: 'eraser' }),
  line(ONCE[1], { l: 0 }),
  /* the paper's own colour, drawn with as well */
  ...times(4, PAPER.toUpperCase()),
  ...LATER.flatMap((c) => times(3, c, { l: 0 })),
  ...times(9, MOST),
]

describe('the colours in a drawing', () => {
  it('is the paper and the ones used most, in the order they were first used', () => {
    expect(coloursIn(PICTURE, PAPER)).toEqual([
      PAPER,
      '#a00000',
      '#a00001',
      '#a00002',
      '#a00003',
      '#a00004',
      /* and not #a00005, used as much as the five before it and drawn after them */
      '#a00006',
      '#a00007',
      '#a00008',
      '#a00009',
      '#a0000a',
      '#ffee00',
    ])
  })

  it('has a place for one more with no paper, and then the paper’s colour is only paint', () => {
    const list = coloursIn(PICTURE, null)
    expect(list).toHaveLength(12)
    expect(list[0]).toBe('#a00000')
    expect(list).toContain(PAPER)
  })

  it('does not list what was rubbed out, Transparent or Rainbow', () => {
    const few = PICTURE.filter((s) => ![...EARLY, ...LATER].includes(s.c))
    expect(coloursIn(few, null)).toEqual([...ONCE, PAPER, '#ffee00'])
  })

  it('does not trade places while somebody draws', () => {
    const before = coloursIn(PICTURE, PAPER)
    /* five more lines in a colour that is already there */
    expect(coloursIn([...PICTURE, ...times(5, '#a00004')], PAPER)).toEqual(before)
  })

  it('is nothing for a blank page', () => {
    expect(coloursIn([], null)).toEqual([])
    expect(coloursIn([], PAPER)).toEqual([PAPER])
  })
})

describe('the colours you last drew with', () => {
  const ELEVEN = Array.from({ length: 11 }, (_, i) => `#b0000${i.toString(16)}`)

  it('keeps the newest ten, newest first', () => {
    const list = ELEVEN.reduce(pushRecent, [])
    expect(list).toEqual([...ELEVEN].reverse().slice(0, 10))
  })

  it('moves one you go back to, rather than listing it twice', () => {
    expect(pushRecent(['#111111', '#222222', '#333333'], '#333333')).toEqual([
      '#333333',
      '#111111',
      '#222222',
    ])
    expect(pushRecent(['#abcdef', '#222222'], '#222222')).toEqual(['#222222', '#abcdef'])
  })

  it('is the very same list when nothing changed, so nothing draws or saves again', () => {
    const list = ['#abcdef', '#222222']
    expect(pushRecent(list, '#ABCDEF')).toBe(list)
    expect(pushRecent(list, NONE)).toBe(list)
    expect(pushRecent(list, RAINBOW)).toBe(list)
  })
})

describe('kept on this browser', () => {
  beforeEach(() => localStorage.clear())

  it('comes back as it was put away', () => {
    const list = ['#ff8800', '#123456', '#c0ffee']
    saveRecent(list)
    expect(loadRecent()).toEqual(list)
  })

  it('is empty when there is nothing there, or nothing readable', () => {
    expect(loadRecent()).toEqual([])
    localStorage.setItem('paint_recent_v1', '{not json')
    expect(loadRecent()).toEqual([])
  })

  it('takes only colours out of whatever is there, each once', () => {
    expect(readRecent(['#FF8800', 7, null, 'red', '#ff8800', '#12345', '#0a0b0c'])).toEqual([
      '#ff8800',
      '#0a0b0c',
    ])
    expect(readRecent(ELEVEN_AND_MORE)).toHaveLength(10)
    for (const junk of [null, undefined, 'blue', 4, { 0: '#ff8800' }])
      expect(readRecent(junk)).toEqual([])
  })

  it('says nothing and carries on when the browser will not store it', () => {
    const setItem = vi.fn(() => {
      throw new Error('QuotaExceededError')
    })
    vi.stubGlobal('localStorage', { setItem })
    try {
      expect(() => saveRecent(['#ff8800'])).not.toThrow()
      expect(setItem).toHaveBeenCalled()
    } finally {
      vi.unstubAllGlobals()
    }
  })
})

const ELEVEN_AND_MORE = Array.from({ length: 30 }, (_, i) => `#d000${(i + 16).toString(16)}`)
