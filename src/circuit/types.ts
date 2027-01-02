// The Circuit — domain model.
// Mirrors the standalone app's data so the port is faithful, and is shaped so the
// localStorage adapter today and a Supabase adapter later can both satisfy it.

export type ID = string

/**
 * Who can see a thing. One vocabulary shared by circuit boards, chat rooms and Snake
 * handles, matching the `visibility_tier` enum in Postgres. Circuit group sharing is a
 * separate mechanism layered on top — see docs/visibility-tiers-design.md.
 *
 * ⚠️ `certain` IS THE ONLY LEVEL WHOSE AUDIENCE IS NOT DERIVABLE FROM THE TIER. The other four
 * are a rule about a relationship — nobody, your friends, every member, everyone — so the tier
 * alone answers "can this person see it". `certain` is a rule about a LIST, held per item in
 * `visibility_certain` and asked through `can_see_item(owner, tier, kind, id)`. Anything that
 * decides visibility from the tier and nothing else will be wrong about exactly this one, which
 * is why the server's four-argument gate exists and why the two-argument `can_see` fails closed
 * on it. An empty list means nobody but the owner.
 *
 * It sits BELOW `friends`: the people on it must already be accepted friends.
 */
export type VisibilityTier = 'private' | 'certain' | 'friends' | 'members' | 'public'

/** A participant in the shared Circuit. */
export interface Person {
  id: ID
  name: string
  color: string
  /** Daily points goal; defaults to 100 if unset. */
  goal?: number
  /** Per-person exercise grid (column/row coords mirror the standalone layout). */
  exercises: Exercise[]
  /** Column header labels for this person's grid. */
  colLabels: string[]
  /** Auth user who owns this Circuit (server-set; null/undefined = unclaimed). Read-only
   *  on the client — set only when an admin approves a claim (admin_decide_person_claim);
   *  claim_person only asks. savePerson sends it back unchanged and never changes it. */
  ownerUserId?: string | null
  /** Who can see this Circuit — replaced the old is_public boolean. Server-set; changed
   *  only via set_person_visibility, never written by savePerson (same as ownerUserId). */
  visibility?: VisibilityTier
  /** Circuits (group ids) this person is shared into. Server-loaded; used to scope the
   *  board to one circuit. Empty/undefined in the signed-out demo. */
  groupIds?: ID[]
}

/** A circuit (group) the signed-in user belongs to — used by the board's circuit picker. */
export interface CircuitGroup {
  id: ID
  name: string
}

export interface Exercise {
  id: ID
  name: string
  /** reps | min | sec | mi | km | hr | other */
  unit: string
  /** points = raw value × mult */
  mult: number
  cat?: string
  tags?: string[]
  /** grid position */
  col: number
  row: number
}

export interface LogEntry {
  /** exercise id, or "__total__" for an imported day with no per-exercise breakdown */
  eid: ID
  val: number
}

export interface DayLog {
  id: ID
  personId: ID
  /** ISO date "YYYY-MM-DD" */
  date: string
  entries: LogEntry[]
  /**
   * ⚠️ DEAD, AND KEPT ONLY SO AN OLDER CACHED TAB STILL PARSES. Nothing has ever written this:
   * 708 logs on the live database and 0 with a value, no setter anywhere in the UI, and a
   * renderer in Feed.tsx that had no input. `picture` below supersedes it. Dropping the column
   * is a later step, the way the dead `votes` column was handled.
   *
   * It was also the wrong SHAPE: a URL into private R2 storage is signed for an hour, so a URL
   * kept in a row is a link that stops working with nothing to say it has.
   */
  img?: string | null
  /** a member_pictures id — resolved to a signed url when drawn, never stored as one */
  picture?: string | null
  /**
   * The part of each cell Chronicle's sessions hold, already added into `entries` — see
   * sessions.ts. Read-only here: a save sends totals, and the server stores the rest.
   */
  sessions?: LogEntry[]
}

export interface MovieReview {
  /** 0–4 sentiment index (really bad → loved it) */
  sentiment?: number | null
  /** 0–3 rewatch index (never → forever) */
  rewatch?: number | null
  /** recommend: yes | no | maybe */
  rec?: 'y' | 'n' | 'm' | null
  /** "tip of the cap" votes: soundtrack | plot | cinema | babes */
  tips?: string[]
  tags?: string[]
  note?: string
}

export interface MovieRating {
  /** 0–100, or null if unrated */
  score: number | null
  /** decorative "vibes" icon ids */
  icons?: string[]
  review?: MovieReview | null
  /** a member_pictures id — see Rating.picture, and useMoviesWithRatings, which carries it over */
  picture?: string | null
  /** They gave it a score, and it is not shown to you until you have given yours: see asSeen. ⚠️ For
   *  reading. It is put on where the board is drawn, and no row or save has it. */
  scoreHidden?: true
  /** The same, of a note, a photo or a vibe they left with no score */
  reviewHidden?: true
}

/**
 * One person's rating of one film, as a row.
 *
 * ⚠️ THIS USED TO LIVE INSIDE Movie.ratings, AND THAT LOST PEOPLE'S WRITING. The map held
 * everybody's ratings and rating a film rewrote the whole of it, so two people reviewing the
 * same thing inside one round trip meant the second save erased the first — not a tap, but a
 * score, icons, sentiment, rewatch, recommend, tips, tags and a written note. Reviewing at the
 * same time is the normal case here, so the storage had to stop hoping they miss each other.
 *
 * ⚠️ The FILM still has one shared row and one shared page. Only the individual ratings moved
 * out of a single rewritten blob into a row each. `id` is synthetic (`movie::user`) so a rating
 * fits the store's by-id model; the server's primary key is the pair.
 */
export interface Rating {
  id: ID
  movieId: ID
  /** the account that rated it — keyed by user now, never by circuit_people.id */
  userId: string
  score: number | null
  icons?: string[]
  review?: MovieReview | null
  /** a member_pictures id. Set only through circuit_rating_picture, never by saveRating. */
  picture?: string | null
}

export const ratingId = (movieId: ID, userId: string): ID => `${movieId}::${userId}`

export interface Movie {
  id: ID
  title: string
  /** review category — 'movie' (default/legacy), 'food', 'beer', 'restaurant', … */
  kind?: string
  /** ISO date experienced */
  date?: string
  /** Rotten Tomatoes string, e.g. "94%" — movie-only */
  rt?: string
  /**
   * Everyone's ratings of this film, keyed by ACCOUNT.
   *
   * ⚠️ ASSEMBLED FOR READING, NEVER WRITTEN BACK. The rows live in `CircuitState.ratings`; this
   * map is folded together for the screens that do `movie.ratings[rater.id]`, without the scores you
   * are not shown yet (see useMoviesWithRatings). Writing it back is what used to
   * erase other people's reviews, so `movieToRow` no longer sends the column at all.
   */
  ratings: Record<ID, MovieRating>
  /** Circuit (group) this film belongs to. Null is in none: it is for whoever added it, and the
   *  server also sends it to an admin (see `isForYou`). Undefined in the signed-out demo. */
  groupId?: string | null
  /** the account that added it, null when that was not recorded. The server stamps it, so it is never
   *  sent: on one just added here it is what the server will say. Undefined where it is not known: a
   *  board kept from before this was read, or the signed-out demo. */
  createdBy?: string | null
}

/**
 * Who a pool is for.
 *
 * ⚠️ NOT a VisibilityTier, on purpose. That vocabulary runs private → friends → members →
 * public, and a pool has no business being visible to "anyone with an account" or to the open
 * internet: it is four people deciding where to eat. The two overlapping-but-different values
 * would be a standing invitation to pass one where the other was meant.
 */
export type PoolAudience = 'just_me' | 'friends' | 'selected'

/**
 * A pool: a named set of options, and the people it is shared with.
 *
 * ⚠️ THIS REPLACED CIRCUIT GATING. A pool used to be "the watchlist rows tagged with this
 * circuit id", so sharing one with two friends meant first creating a fitness board and getting
 * them to join it — an audience mechanism inherited from the thing the feature was built beside
 * rather than chosen for it. `name` and `people` live server-side; `people` is loaded only for
 * pools you can see, and only ever holds people you could already reach.
 */
export interface Pool {
  id: ID
  name: string
  audience: PoolAudience
  /** the account that made it — only they can rename it, re-aim it or delete it */
  ownerUserId?: string | null
}

/**
 * One person being up for one option.
 *
 * ⚠️ A ROW, not an entry in an array on the option. `WatchlistItem.votes` was a jsonb array
 * rewritten whole on every tap, so two people voting at the same moment meant the second write
 * erased the first — in a feature whose entire point is several people acting at once. The id
 * is synthetic (`item::user`) purely so a vote fits the store's by-id model; the server's
 * primary key is the pair itself.
 */
export interface PoolVote {
  id: ID
  itemId: ID
  userId: string
}

export const voteId = (itemId: ID, userId: string): ID => `${itemId}::${userId}`

export interface WatchlistItem {
  id: ID
  title: string
  rt?: string
  /** what kind of thing this pool holds (movie, food, game…) — see reviewKinds */
  kind?: string
  /** The pool this option is in. */
  poolId?: string | null
  /** Legacy circuit tag, kept for anything not yet moved into a pool (see Movie.groupId). */
  groupId?: string | null
}

export interface CircuitState {
  people: Person[]
  logs: DayLog[]
  movies: Movie[]
  watchlist: WatchlistItem[]
  /** Circuits the signed-in user belongs to (server-loaded). Empty in the demo. */
  groups?: CircuitGroup[]
  /**
   * Whether the server has ANSWERED about circuits yet.
   *
   * ⚠️ BECAUSE `groups: []` MEANS TWO DIFFERENT THINGS. `emptyCircuitState` starts it empty and
   * the adapter replaces the whole state when its load resolves, so "a member with no circuits"
   * and "a member whose circuits have not arrived" are the same value — and an empty state that
   * says "you are not in a circuit yet" would say it to everybody for the length of a round trip.
   * Telling somebody they have nothing, briefly and wrongly, every time they open the room is a
   * worse bug than the one the empty state fixes.
   *
   * Optional, like `pools` and for the same reason: an older cached board deserialises unchanged
   * and simply reads as "not answered", which is the safe way round — no empty state rather than
   * a wrong one.
   */
  groupsLoaded?: boolean
  /**
   * The reads the last load could not get, when it could not get them all — and then the board
   * around this is the one from BEFORE that load, never a blank made of the failure. See
   * boardLoad.ts. Absent on every board that loaded whole, and so on every board ever cached.
   */
  loadFailed?: string[]
  /**
   * This is the board this device kept from last time, with the one asked for still on its way. ⚠️ A
   * rating on it can be an old one, and the rating dialog writes back all of what it was filled from, so
   * Save waits. Never on the kept copy itself.
   */
  kept?: true
  /** Pools you own or are in. Optional so older cached boards deserialise unchanged. */
  pools?: Pool[]
  votes?: PoolVote[]
  /** One row per person per film. Folded into Movie.ratings for rendering. */
  ratings?: Rating[]
}

export const emptyCircuitState = (): CircuitState => ({
  people: [],
  logs: [],
  movies: [],
  watchlist: [],
  groups: [],
  pools: [],
  votes: [],
  ratings: [],
})
