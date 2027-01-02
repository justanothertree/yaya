import type { MovieRating } from './types'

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
 * ⚠️ AND THE BOARD THIS DEVICE KEPT IS ONE THAT HAS NOT LOADED. It is drawn first on every visit while
 * the real one is on its way, and it counted as loaded: a rating given on a phone since was not on it,
 * and Save wrote the old one back over it (review, 2 Jan 2027).
 *
 * So the form remembers what it was filled from, and cannot save until a board has loaded. If the rating
 * is the same there, the form is as good as if it had been filled from that, and keeps what was typed.
 * If not it is filled again, all but what the person has given in it meanwhile: see `withSaved`. One
 * filled from a loaded board is never refilled.
 */
export type RateSeed = {
  /** the form's fields came from a board that had loaded, or that says the same of this rating */
  fromLoadedBoard: boolean
  /** the rating they came from, as text */
  from: string
  /** how many times it has been filled again */
  again: number
}

/** Save is open for a form filled from a loaded board, while the board is loaded. */
export function mayRateSave(seed: RateSeed, unloadedNow: boolean): boolean {
  return seed.fromLoadedBoard && !unloadedNow
}

/** What a form not filled from a loaded board is, now one has loaded with `saved` on it; or null. */
export function afterLoad(seed: RateSeed, unloadedNow: boolean, saved: string): RateSeed | null {
  if (seed.fromLoadedBoard || unloadedNow) return null
  return {
    fromLoadedBoard: true,
    from: saved,
    again: seed.again + (saved === seed.from ? 0 : 1),
  }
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

/** A rating as the form holds it. */
export const fieldsOf = (r: MovieRating | undefined): RateFields => ({
  score: r?.score ?? null,
  icons: r?.icons ?? [],
  sentiment: r?.review?.sentiment ?? null,
  rewatch: r?.review?.rewatch ?? null,
  rec: r?.review?.rec ?? null,
  tips: r?.review?.tips ?? [],
  tags: r?.review?.tags ?? [],
  note: r?.review?.note ?? '',
  picture: r?.picture ?? null,
})

/** One part of the form below, by the same rule. */
export function part<T>(was: T, now: T, saved: T): T {
  const same = (a: T, b: T) => JSON.stringify(a) === JSON.stringify(b)
  if (same(now, was)) return saved
  if (same(saved, was)) return now
  /* a note of one line break looks empty, and is saved as no note */
  const nothing = typeof now === 'string' ? !now.trim() : now == null
  return nothing ? saved : now
}

/**
 * The form once `saved` has turned out to be there, under one filled from `was` that now reads `now`.
 *
 * Each part as it was saved, unless this form gave it something else. ⚠️ TAKEN OFF IS NOT SOMETHING
 * ELSE, WHERE WHAT WAS SAVED HAD CHANGED. What was taken off was the old one, and nobody at this form has
 * seen the new: a note written on a phone is not wiped by clearing the one from last week.
 */
export function withSaved(was: RateFields, now: RateFields, saved: RateFields): RateFields {
  /* a list is as many parts as there are different things in it, and a part is how often it is there:
     one tap on a vibe here is not about the ones that were put on with a phone */
  const each = (w: string[], n: string[], s: string[]) => {
    const times = (list: string[], x: string) => list.filter((y) => y === x).length || null
    const left = new Map<string, number>()
    for (const x of [...s, ...n]) left.set(x, part(times(w, x), times(n, x), times(s, x)) ?? 0)
    return [...s, ...n].filter((x) => {
      const more = left.get(x)!
      left.set(x, more - 1)
      return more > 0
    })
  }
  return {
    score: part(was.score, now.score, saved.score),
    icons: each(was.icons, now.icons, saved.icons),
    sentiment: part(was.sentiment, now.sentiment, saved.sentiment),
    rewatch: part(was.rewatch, now.rewatch, saved.rewatch),
    rec: part(was.rec, now.rec, saved.rec),
    tips: each(was.tips, now.tips, saved.tips),
    tags: each(was.tags, now.tags, saved.tags),
    note: part(was.note, now.note, saved.note),
    picture: part(was.picture, now.picture, saved.picture),
  }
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
