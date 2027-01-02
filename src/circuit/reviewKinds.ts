// The review system is generic: a review is just a rated thing with a KIND tag. Movies
// were the first kind; food, beer, restaurants, games and more are the same mechanic —
// a title, per-person scores, and the rich rating (sentiment, rec, tags, note). Only the
// external-score field (RT%) and the "tip of the cap" votes are kept to what is watched.

export type ReviewKind = {
  id: string
  label: string
  plural: string
  emoji: string
  /** something you watch: it has a Rotten Tomatoes score, and a day it was watched on */
  watched?: true
}

export const REVIEW_KINDS: ReviewKind[] = [
  { id: 'movie', label: 'Movie', plural: 'Movies', emoji: '🎬', watched: true },
  { id: 'tv', label: 'TV show', plural: 'TV shows', emoji: '📺', watched: true },
  { id: 'food', label: 'Food', plural: 'Food', emoji: '🍔' },
  { id: 'beer', label: 'Beer', plural: 'Beers', emoji: '🍺' },
  { id: 'drink', label: 'Drink', plural: 'Drinks', emoji: '🥤' },
  { id: 'restaurant', label: 'Restaurant', plural: 'Restaurants', emoji: '🍽️' },
  { id: 'game', label: 'Game', plural: 'Games', emoji: '🎮' },
  { id: 'music', label: 'Music', plural: 'Music', emoji: '🎵' },
  { id: 'other', label: 'Other', plural: 'Other', emoji: '⭐' },
]

const fold = (s: string) => s.toLowerCase().replace(/\s+/g, ' ')
const BY_NAME = new Map(
  REVIEW_KINDS.flatMap((k) => [k.id, k.label, k.plural].map((name) => [fold(name), k] as const)),
)

/**
 * Categories are open-ended: the built-ins above are a starting set, not the whole world.
 * Anyone can review a thing under a category of their own ("soda", "hot sauce", "hike"), and
 * it becomes a real category the moment it's used.
 *
 * Note the two different unknowns. A MISSING kind is legacy data from when everything was a
 * movie, so it still reads as one. An unrecognised STRING is somebody's own category, and gets
 * its own label rather than being mislabelled a film.
 *
 * ⚠️ A BUILT-IN'S OWN NAME IS THE BUILT-IN, HOWEVER IT WAS TYPED. "TV" typed by hand, which was the only
 * way to say it before there was a TV show, would be a second chip beside it for one thing if it were
 * matched letter for letter. So what is saved is not what a category IS: compare `kindOf(x).id`, never
 * the saved text. "T.V." is nobody's name for a built-in, and stays its own: one title was filed under
 * it when this was written (1 Jan 2027), and none under "TV".
 */
export const kindOf = (id?: string | null): ReviewKind => {
  const raw = (id ?? '').trim()
  if (!raw) return REVIEW_KINDS[0]
  const known = BY_NAME.get(fold(raw))
  if (known) return known
  const label = raw.charAt(0).toUpperCase() + raw.slice(1)
  return { id: raw, label, plural: label, emoji: '⭐' }
}
export const kindEmoji = (id?: string | null): string => kindOf(id).emoji

/** the built-ins plus whatever categories the data actually contains, in a stable order */
export function kindsPresent(ids: Iterable<string>): ReviewKind[] {
  const out = new Map(REVIEW_KINDS.map((k) => [k.id, k]))
  for (const id of ids) {
    const k = kindOf(id)
    if (!out.has(k.id)) out.set(k.id, k)
  }
  return [...out.values()]
}
