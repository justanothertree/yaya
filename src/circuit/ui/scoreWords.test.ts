import { describe, expect, it } from 'vitest'
import {
  SCORE_WORDS,
  litTap,
  sayScore,
  scoreInk,
  scoreWord,
  tapScore,
  wholeScore,
} from './scoreWords'
import { SENTIMENT, scoreColor } from './movieMeta'
import { contrast, hslToHex } from '../../theme/customTheme'

/**
 * The score's two rulers and its words (Evan, 1 Jan 2027): ten taps over a 0 to 100 score, and a
 * number said in words that fit a film, a beer and a song alike.
 */
const EVERY = Array.from({ length: 101 }, (_, n) => n)

describe('the row of ten', () => {
  it('sets ten times what is on it, 1 to 10', () => {
    expect([1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(tapScore)).toEqual([
      10, 20, 30, 40, 50, 60, 70, 80, 90, 100,
    ])
  })

  it('lights the nearest one, and a half goes up', () => {
    expect([0, 4, 5, 14, 15, 82, 85, 94, 95, 100].map(litTap)).toEqual([
      1, 1, 1, 1, 2, 8, 9, 9, 10, 10,
    ])
  })

  it('lights nothing for no score, which is not the same as 0', () => {
    expect(litTap(null)).toBeNull()
    expect(litTap(0)).toBe(1)
  })

  it('never lights one that is not the nearest of the ten', () => {
    for (const s of EVERY) {
      const off = Math.abs(litTap(s)! * 10 - s)
      for (let n = 1; n <= 10; n++) expect(off).toBeLessThanOrEqual(Math.abs(n * 10 - s))
    }
  })
})

describe('a typed score', () => {
  /* the column is a whole number from 0 to 100, and refuses anything else */
  it('is a whole number from 0 to 100', () => {
    expect([-5, 0, 7.4, 82.5, 100, 150].map(wholeScore)).toEqual([0, 0, 7, 83, 100, 100])
  })
})

describe('the score in words', () => {
  it('covers 0 to 100 with no gap and no overlap', () => {
    expect(SCORE_WORDS[0].from).toBe(0)
    const starts = SCORE_WORDS.map((w) => w.from)
    expect(starts).toEqual([...new Set(starts)].sort((a, b) => a - b))
    expect(starts[starts.length - 1]).toBeLessThanOrEqual(100)
    /* each word is one unbroken run of scores, and every one of them is reached */
    const runs = EVERY.map((s) => scoreWord(s)).filter((w, i, all) => w !== all[i - 1])
    expect(runs).toEqual(SCORE_WORDS.map((w) => w.say))
    expect(new Set(runs).size).toBe(runs.length)
  })

  it('says each end and each step', () => {
    expect([0, 19, 20, 39, 40, 59, 60, 69, 70, 79, 80, 82, 89, 90, 99, 100].map(scoreWord)).toEqual(
      [
        'really bad',
        'really bad',
        'bad',
        'bad',
        'okay',
        'okay',
        'decent',
        'decent',
        'good',
        'good',
        'really good',
        'really good',
        'really good',
        'excellent',
        'excellent',
        'perfect',
      ],
    )
  })

  /* five reactions over the same 0 to 100, a fifth each. A 15 that said "bad" beside a gut reaction
     of "Really bad" would be the dialog disagreeing with itself. */
  it('agrees with the gut reactions, which cut the same scale in five', () => {
    const goes: Record<string, string[]> = {
      'Really bad': ['really bad'],
      Bad: ['bad'],
      Okay: ['okay'],
      'Liked it': ['decent', 'good'],
      'Loved it': ['really good', 'excellent', 'perfect'],
    }
    expect(Object.keys(goes)).toEqual(SENTIMENT.map((s) => s.l))
    for (const s of EVERY) {
      const gut = SENTIMENT[Math.min(4, Math.floor(s / 20))].l
      expect(goes[gut], `${s} beside ${gut}`).toContain(scoreWord(s))
    }
  })

  it('is about any kind of thing: nothing to watch, play, hear or taste in it', () => {
    for (const { say } of SCORE_WORDS)
      expect(say).not.toMatch(/watch|film|movie|play|song|listen|tast|drink|eat/i)
  })

  it('says the number and the word together, and no score as no score', () => {
    expect(sayScore(82)).toBe('82, really good')
    expect(sayScore(0)).toBe('0, really bad')
    expect(sayScore(null)).toBe('No score yet')
  })
})

describe('the number on its colour', () => {
  /* they were two sums, and the number in a dialog could be another colour from the one on the board */
  it('is the one the board and its chips have, red at 0 and green at 100', () => {
    expect([0, 50, 100].map(scoreColor)).toEqual([
      'hsl(0 60% 42%)',
      'hsl(60 60% 42%)',
      'hsl(120 60% 42%)',
    ])
    for (const s of EVERY) {
      const [h, sat, l] = scoreColor(s).match(/\d+/g)!.map(Number)
      expect([s, scoreInk(s).fill]).toEqual([s, hslToHex({ h, s: sat / 100, l: l / 100 })])
    }
  })

  /* the low is 24, a brown where neither black nor white does better than 4.39; every other score but
     two clears 4.5. White on all of them, as the board has it, goes down to 2.4. */
  it('is readable at every score', () => {
    for (const s of EVERY) {
      const { fill, ink } = scoreInk(s)
      expect(contrast(ink, fill), String(s)).toBeGreaterThan(s >= 23 && s <= 25 ? 4.38 : 4.5)
    }
  })
})
