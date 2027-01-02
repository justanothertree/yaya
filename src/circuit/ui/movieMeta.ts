// Movie rating vocabulary (mirrors the standalone app) + shared helpers.
import { useMemo } from 'react'
import { circuitStore, useCircuit } from '../store'
import { peekPersistedUserId } from '../../finance/auth'
import type { Movie } from '../types'
import { asSeen } from './asSeen'
import { isForYou, type You } from './raters'
import { scoreHsl } from './scoreWords'

/**
 * Every review with everybody's scores folded back onto it.
 *
 * ⚠️ THE MERGE HAS TO LIVE SOMEWHERE EVERY READER GOES THROUGH. Ratings are rows now, and a
 * review's own `ratings` map is empty for anybody signed in — so reading `state.movies` straight
 * out of the store and then doing `movie.ratings[someone.id]` finds nothing, silently. It does not
 * throw and it does not look broken; it looks like nobody has rated anything.
 *
 * ⚠️ WHICH IS EXACTLY WHAT HAPPENED, in three places at once. Movies.tsx did this merge
 * privately and its own comment claimed MovieDetail, MovieStats and MoviePersonProfile "keep doing
 * movie.ratings[rater.id] untouched" — true only of MovieDetail, which is handed a merged film as
 * a prop. The other two call useCircuit() themselves, as does MovieRate. All three read the raw
 * list, so a signed-in member got "No movie ratings yet." on their own profile, an empty Stats
 * page, and no ranking beside the score they were setting. The demo board was fine throughout,
 * because its ratings ride inside each seeded film — which is why this survived so long.
 *
 * ⚠️ The film's own map is the BASE and rows are laid over it, for that same reason: start
 * from `{}` and the public board empties.
 *
 * ⚠️ AND SIGNED IN, ONLY THE ONES FOR YOU (`isForYou`), here because every screen that lists titles or
 * counts them goes through here. The pool's list of everything did not, and named to an admin what other
 * people keep to themselves. It asks here which titles now, and takes no score from here.
 *
 * ⚠️ WITH OTHER PEOPLE'S SCORES LEFT OUT OF A TITLE YOU HAVE NOT RATED (`asSeen`), for the same reason: a
 * screen that has never heard of the rule keeps it. So these are to draw and to count, and never to save
 * from. A save starts from the store's own row, as the change of category in MovieDetail does.
 */
export function useMoviesWithRatings(): Movie[] {
  const state = useCircuit()
  const me = peekPersistedUserId()
  return useMemo(() => {
    const byMovie = new Map<string, Movie['ratings']>()
    for (const r of state.ratings ?? []) {
      const into = byMovie.get(r.movieId) ?? {}
      /* ⚠️ EVERY FIELD, because this is a projection and a field left out of it simply is not
         there — the same shape as a save that omits a column, with no error either. `picture`
         was the fourth and the rating editor read it from here. */
      into[r.userId] = { score: r.score, icons: r.icons, review: r.review, picture: r.picture }
      byMovie.set(r.movieId, into)
    }
    const merged = state.movies.map((m) => {
      const mine = byMovie.get(m.id)
      return mine ? { ...m, ratings: { ...m.ratings, ...mine } } : m
    })
    return me ? merged.filter((m) => isForYou(m, me)).map((m) => asSeen(m, me)) : merged
  }, [state.movies, state.ratings, me])
}

/**
 * Whether you may rate in this person's name.
 *
 * ⚠️ You may not, and the policies say so too: a rating row carries `user_id = auth.uid()`. The
 * board used to let anyone fill in anyone's column, which suited four people round one laptop
 * and is exactly how one person's write erased another's. Signed out there are no accounts at
 * all, so the demo stays fully playable.
 */
export function canRateAs(raterId: string): boolean {
  const me = peekPersistedUserId()
  return !me || raterId === me
}

/**
 * You, for the lists in raters.ts: null signed out, where there is nobody to be.
 *
 * ⚠️ THE ACCOUNT IS PEEKED FRESH ON EVERY RENDER, as canRateAs peeks it, so the column you are given
 * and the button in it are about the same person. `myName` is App's (useMe); without one you are
 * "You", which is what you are called until it has loaded and if it never does.
 */
export function useYou(myName?: string | null): You | null {
  const id = peekPersistedUserId()
  return useMemo(() => (id ? { id, name: myName || 'You' } : null), [id, myName])
}

/**
 * The circuit the Add dialog starts on when you are not looking at one: the one of yours with the most
 * titles. It is where a title would go and not where one is put: the dialog says it, and you can change
 * it. A pool's winner does not come here, since that asks which board.
 *
 * It is here and not in AddMovie.tsx because a component file that also exports helpers breaks fast
 * refresh (see the same note atop visibilityLabels.ts).
 */
export function defaultMovieGroup(): string | undefined {
  const st = circuitStore.getState()
  /* ⚠️ ONLY A CIRCUIT YOU ARE IN. Titles you rated stay yours to see after you leave, so for somebody
     who left the most titles could be in that circuit, and the server refuses a new one there: with
     no circuit left they could add nothing at all. */
  const yours = new Set(st.groups?.map((g) => g.id))
  const counts = new Map<string, number>()
  for (const m of st.movies)
    if (m.groupId && yours.has(m.groupId)) counts.set(m.groupId, (counts.get(m.groupId) ?? 0) + 1)
  let best: string | undefined
  let bestN = 0
  for (const [g, n] of counts)
    if (n > bestN) {
      bestN = n
      best = g
    }
  return best ?? st.groups?.[0]?.id ?? undefined
}

/**
 * Where a title just added went, or null when the page says it already: it is in the circuit being shown,
 * or you are in one circuit and looking at everything.
 *
 * ⚠️ IT WAS SAVED, AND NOTHING ON THE PAGE CHANGED. The reviews can be showing one circuit, and a title
 * put anywhere else is not on them. One that looks lost is added again. Showing them all it is there, and
 * which of your circuits can see it is not.
 */
export function wentTo(m: Movie, viewGroup: string): string | null {
  const groups = circuitStore.getState().groups ?? []
  /* the choice can name a circuit you have left, and then it is not followed: see Ratings.tsx */
  const one = groups.some((g) => g.id === viewGroup)
  if (one ? m.groupId === viewGroup : groups.length < 2) return null
  const into = groups.find((g) => g.id === m.groupId)
  return into ? `“${m.title}” is in ${into.name}` : `“${m.title}” was added for just you`
}

export const MV_ICONS = [
  { id: 'pop', emoji: '🍿', label: 'Popcorn' },
  { id: 'boom', emoji: '💥', label: 'Boom' },
  { id: 'candy', emoji: '🍬', label: 'Candy' },
  { id: 'soda', emoji: '🥤', label: 'Soda' },
  { id: 'zzz', emoji: '😴', label: 'Snooze' },
  { id: 'star', emoji: '⭐', label: 'Star' },
  { id: 'fire', emoji: '🔥', label: 'Fire' },
] as const

export const SENTIMENT = [
  { e: '🤮', l: 'Really bad' },
  { e: '👎', l: 'Bad' },
  { e: '😐', l: 'Okay' },
  { e: '👍', l: 'Liked it' },
  { e: '😍', l: 'Loved it' },
] as const

export const REWATCH = [
  { v: 0, e: '🚯', l: 'Never again' },
  { v: 1, e: '🔂', l: 'Maybe once' },
  { v: 2, e: '🔁', l: 'A few times' },
  { v: 3, e: '♾️', l: 'Forever' },
] as const

export const REC = [
  { v: 'y' as const, e: '✅', l: 'Yes' },
  { v: 'm' as const, e: '🤷', l: 'Maybe' },
  { v: 'n' as const, e: '🚫', l: 'No' },
] as const

export const TIPS = [
  { id: 'soundtrack', e: '🎵', l: 'Soundtrack' },
  { id: 'plot', e: '📖', l: 'Plot' },
  { id: 'cinema', e: '🎥', l: 'Cinematography' },
  { id: 'babes', e: '💋', l: 'Babes' },
] as const

export const TAG_PRESETS = [
  'banger',
  'snoozer',
  'low key fire',
  'woke',
  '20 min too long',
  'gross',
  'horror',
  'comedy',
  'action',
  'drama',
  'sci-fi',
  'thriller',
  'romance',
  'documentary',
]

export function scoreColor(v: number | null | undefined): string {
  if (v == null) return 'var(--b1, rgba(127,127,127,0.2))'
  const { h, s, l } = scoreHsl(v)
  return `hsl(${h} ${s}% ${l}%)`
}
