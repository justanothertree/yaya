import { hslToHex, readableOn } from '../../theme/customTheme'

/**
 * A 0 to 100 score as the rating dialog shows it: ten taps, a word, and a colour.
 *
 * ⚠️ NULL IS NOT 0 ANYWHERE IN HERE. No score yet is its own answer, and 0 is a real one: the worst.
 */

/** the score a tap on `n` of 10 gives */
export const tapScore = (n: number): number => n * 10

/**
 * Which of the ten a score lights: the nearest, and a half goes up, so 85 lights 9 and 84 lights 8.
 * There is no tap for 0, so 0 to 4 light the 1, which is the nearest there is.
 */
export const litTap = (score: number | null): number | null =>
  score == null ? null : Math.min(10, Math.max(1, Math.round(score / 10)))

/** a typed score as one that can be saved: the column is a whole number from 0 to 100 */
export const wholeScore = (typed: number): number => Math.min(100, Math.max(0, Math.round(typed)))

/**
 * The score in words. Each runs from its own score up to the next one's.
 *
 * ⚠️ THE FIVE GUT REACTIONS CUT THE SAME SCALE EVERY 20 (movieMeta's SENTIMENT), and no word here
 * crosses one of those lines: a 15 read as "bad" above a gut reaction of "Really bad" would be the
 * dialog disagreeing with itself.
 */
export const SCORE_WORDS = [
  { from: 0, say: 'really bad' },
  { from: 20, say: 'bad' },
  { from: 40, say: 'okay' },
  { from: 60, say: 'decent' },
  { from: 70, say: 'good' },
  { from: 80, say: 'really good' },
  { from: 90, say: 'excellent' },
  { from: 100, say: 'perfect' },
] as const

export const scoreWord = (score: number): string =>
  SCORE_WORDS.reduce<string>((say, w) => (score >= w.from ? w.say : say), SCORE_WORDS[0].say)

export const NO_SCORE = 'No score yet'

/** "82, really good" */
export const sayScore = (score: number | null): string =>
  score == null ? NO_SCORE : `${score}, ${scoreWord(score)}`

/** the colour of a score, red at 0 to green at 100: here, on the board and on every chip */
export const scoreHsl = (score: number) => ({ h: Math.round(score * 1.2), s: 60, l: 42 })

/**
 * The board's own colour for a score (scoreColor), and the ink that can be read on it.
 *
 * ⚠️ NOT ALWAYS WHITE, WHICH IS WHAT THE BOARD PUTS ON IT. The fill goes from red through yellow to
 * green, and from 40 up white on it is 2.4 to 3.1 to 1. In here the lit number is the answer.
 */
export function scoreInk(score: number): { fill: string; ink: string } {
  const { h, s, l } = scoreHsl(score)
  const fill = hslToHex({ h, s: s / 100, l: l / 100 })
  return { fill, ink: readableOn(fill) }
}
