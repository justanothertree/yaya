// What of a title's ratings you are shown before you have given your own. Pure, and asked in one place:
// useMoviesWithRatings, where every Ratings screen gets its titles.
import type { Movie, MovieRating } from '../types'

/**
 * Other people's scores wait until you have given yours (Evan, 1 Jan 2027).
 *
 * To turn it off, make this false. Everybody's score, note and photo is then there to read as soon as
 * you can open the title, as it was before, and every line and word saying one is waiting goes with it.
 *
 * ⚠️ IT IS WHAT THE PAGE DRAWS, AND NOT A LOCK. The scores still come to your browser with the board.
 */
export const HIDE_UNTIL_RATED = true

/**
 * A title as it may be shown to you: whole once your own row has a score, and until then with everybody
 * else's rating down to who it is and whether there is a score in it.
 *
 * ⚠️ A NOTE WITH NO SCORE IS NOT A RATING OF YOURS, and adding the title, running its circuit or running
 * the site changes nothing. Your own row is never touched.
 */
export function asSeen(title: Movie, me: string, hide = HIDE_UNTIL_RATED): Movie {
  if (!hide || title.ratings[me]?.score != null) return title
  const ratings: Movie['ratings'] = {}
  for (const [who, r] of Object.entries(title.ratings))
    ratings[who] =
      who === me ? r : gaveScore(r) ? { score: null, scoreHidden: true } : { score: null }
  return { ...title, ratings }
}

/**
 * Whether somebody gave it a score, shown to you or not.
 *
 * ⚠️ WHAT COUNTS RATINGS ASKS THIS, and what compares them asks for the score. "3 of 4 rated" and "this
 * also deletes 3 ratings" are true whatever you may see, and an average of scores you may not is the
 * score by another road.
 */
export const gaveScore = (r?: MovieRating | null): boolean => r?.score != null || !!r?.scoreHidden

/** Whether it has a score you are not shown yet, which is when the page has to say so. */
export const holdsBack = (title: Movie): boolean =>
  Object.values(title.ratings).some((r) => r?.scoreHidden)
