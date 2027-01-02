/**
 * When the rating sheet may save, and when its form has to be filled again.
 *
 * ⚠️ A FORM IS AS GOOD AS THE BOARD IT WAS FILLED FROM. The sheet fills its fields once, when it
 * opens, from the rating the board holds — and Save writes all of them back, or deletes the
 * rating when they look empty. Opened while the board's ratings had failed to load, the form is
 * blank for a reason that has nothing to do with the rating. Holding Save only while the board
 * stayed unloaded was not enough: a Retry inside the sheet loaded the board and turned Save back
 * on over that same blank form (found in review, 28 Nov 2026).
 *
 * So the form remembers what it was filled from. One filled from a board that had not loaded is
 * filled again, from the loaded board, the moment it loads — and cannot save until it has been.
 * One filled from a loaded board is never refilled, so nothing the person typed is replaced.
 */
export type RateSeed = {
  /** the form's fields came from a board that had loaded */
  fromLoadedBoard: boolean
}

/** Save is open for a form filled from a loaded board, while the board is loaded. */
export function mayRateSave(seed: RateSeed, unloadedNow: boolean): boolean {
  return seed.fromLoadedBoard && !unloadedNow
}

/** A form filled from an unloaded board is filled again once the board has loaded. */
export function mustReseed(seed: RateSeed, unloadedNow: boolean): boolean {
  return !seed.fromLoadedBoard && !unloadedNow
}

/** What is in the form, as Save would write it. */
export type RateFields = {
  score: number | null
  icons: string[]
  sentiment: number | null
  rewatch: number | null
  rec: 'y' | 'n' | 'm' | null
  tips: string[]
  tags: string[]
  note: string
  picture: string | null
}

/**
 * How many things are in a rating besides its score: what "Add more" says is folded away in there.
 *
 * ⚠️ 0 IS AN ANSWER. "Really bad" and "Never again" are saved as 0, so each is asked for null. A vibe
 * stacked three times is one thing.
 */
export const extrasIn = (f: RateFields): number =>
  new Set(f.icons).size +
  (f.sentiment == null ? 0 : 1) +
  (f.rewatch == null ? 0 : 1) +
  (f.rec == null ? 0 : 1) +
  f.tips.length +
  f.tags.length +
  (f.note.trim() ? 1 : 0) +
  (f.picture ? 1 : 0)

/**
 * What pressing Save would do. The dialog says it beside Save, and Save does it, from this one answer.
 * `had` is whether there was a rating when the form was opened, and not whether there is one now.
 *
 * ⚠️ A PHOTOGRAPH IS CONTENT, as it is in the count above. Without it, attaching a picture and nothing
 * else counted as empty, so Save deleted the row and the attachment with it. A photo of the place you
 * ate is a rating of it.
 */
export type SaveDoes = 'saves' | 'saves with no score' | 'removes' | 'nothing'
export function whatSaveDoes(f: RateFields, had: boolean): SaveDoes {
  if (f.score != null) return 'saves'
  if (extrasIn(f)) return 'saves with no score'
  return had ? 'removes' : 'nothing'
}
