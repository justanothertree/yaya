import { getSupabaseClient } from '../finance/client'
import { previewMember } from '../dev/previewMember'
import { calendarAt, todayISO } from '../circuit/dates'
import {
  COMMENT_PLACES,
  MADE_KINDS,
  MATCH_OUTCOMES,
  type MatchOutcome,
  type CommentPlace,
  type FeedEvent,
  type FeedKind,
  type FeedScope,
} from './event'

/**
 * The feed, fetched.
 *
 * ⚠️ ONE ROUND TRIP FOR EVERY KIND, which is the point of `feed_recent` existing at all. The
 * alternative — ask each room separately and stitch the answers here — puts the visibility rules
 * in the client, where they would be a second copy of every server-side decision. The server
 * merges; this file only translates.
 */

const KINDS: ReadonlySet<string> = new Set<FeedKind>([
  'sitting',
  'circuit_log',
  'rating',
  'snake_score',
  'snake_trophy',
  'comment',
  'made',
  'match',
])

/**
 * When an event happened, as this reader's calendar should file it.
 *
 * ⚠️ A WORKOUT IS A DAY, AND THE SERVER SENDS IT AS AN INSTANT. `circuit_logs.date` has no clock;
 * `get_member_activity` casts it to that date's UTC midnight, which west of UTC is the evening
 * before — so this morning's workout sat under "Yesterday". It is re-anchored to the logged day's
 * LOCAL midnight (`calendarAt`), and `at` itself is moved rather than a day field added beside it:
 * `mergeEvents` sorts by `at` and `groupByDay` buckets by it, and a day that disagreed with the
 * order would split one day into two headings. Every other kind carries a real clock.
 *
 * ⚠️ AND NEVER LATER THAN NOW, found in review. The day is the LOGGER's, and it can be ahead of
 * the reader's: a friend in London logs a 7am workout for Tue 1 Dec while it is 11pm on Mon 30 Nov
 * in California, and the row has already arrived. At 1 Dec's local midnight it sat in the reader's
 * future, and a newest-first feed opened with a "Tue, Dec 1" heading above Today. Held at now, it
 * is the newest thing under Today, which is where it was before any of this.
 */
const whenOf = (kind: string, at: string, now: number): string => {
  if (kind !== 'circuit_log') return at
  const day = calendarAt(at)
  return Date.parse(day) > now ? new Date(now).toISOString() : day
}

/**
 * One row from the RPC into one event.
 *
 * ⚠️ IT RETURNS NULL FOR ANYTHING IT DOES NOT RECOGNISE, rather than coercing. A row with no
 * `at` cannot be ordered and a row with an unknown `kind` has no sentence written for it, so
 * both would render as a blank line in the middle of the feed — which reads as missing data
 * when it is really a client that is older than its server. Dropping it is the honest failure.
 */
export function toEvent(r: Record<string, unknown>, now = Date.now()): FeedEvent | null {
  const kind = String(r.kind ?? '')
  if (!KINDS.has(kind)) return null
  const at = String(r.at ?? '')
  if (!at || Number.isNaN(Date.parse(at))) return null
  const id = String(r.id ?? '')
  if (!id) return null
  /* the same honest failure one level down: a comment from a place, or a made thing of a type,
     that this bundle has no words for is dropped rather than drawn as "Wrote something" */
  if (kind === 'comment' && !COMMENT_PLACES.has(String(r.on ?? ''))) return null
  if (kind === 'made' && !MADE_KINDS.has(String(r.detail ?? ''))) return null
  /* a match needs its toy and how it ended; a toy this bundle has not heard of is still named,
     by its id, as a note on one is */
  if (kind === 'match' && (typeof r.detail !== 'string' || !MATCH_OUTCOMES.has(String(r.outcome))))
    return null
  const match = kind === 'match'
  const text = (v: unknown) => (typeof v === 'string' && v !== '' ? v : null)
  const num = (v: unknown) => (v == null || v === '' ? null : Number(v))
  return {
    kind: kind as FeedKind,
    id,
    who: String(r.who ?? ''),
    name: String(r.name ?? r.who ?? ''),
    at: whenOf(kind, at, now),
    until: typeof r.until === 'string' ? r.until : null,
    detail: typeof r.detail === 'string' ? r.detail : null,
    score: num(r.score),
    colour: typeof r.colour === 'string' ? r.colour : null,
    amount: num(r.amount),
    metric: typeof r.metric === 'string' ? r.metric : null,
    items: Array.isArray(r.items) ? (r.items as FeedEvent['items']) : null,
    mine: r.mine === true,
    on: kind === 'comment' ? (String(r.on) as CommentPlace) : null,
    about: typeof r.about === 'string' ? r.about : null,
    aboutWho: typeof r.about_who === 'string' ? r.about_who : null,
    aboutMine: r.about_mine === true,
    ...(match
      ? {
          outcome: String(r.outcome) as MatchOutcome,
          how: text(r.how),
          result: text(r.result),
          other: text(r.other),
          otherWho: text(r.other_who),
          otherMine: r.other_mine === true,
        }
      : {}),
  }
}

export async function fetchFeed(
  fromISO: string,
  toISO: string,
  perMember = 40,
  scope: FeedScope = 'you_and_friends',
): Promise<FeedEvent[]> {
  /* the workbench's rows are stamped as the server stamps them, so they take the same translation */
  if (previewMember) {
    const now = Date.now()
    return previewFeed(scope).map((e) => ({ ...e, at: whenOf(e.kind, e.at, now) }))
  }
  const { data, error } = await getSupabaseClient().rpc('feed_recent', {
    p_from: fromISO,
    p_to: toISO,
    p_per_member: perMember,
    p_scope: scope,
  })
  if (error || !Array.isArray(data)) return []
  /* one clock for the whole answer, and never map's index as it: see whenOf */
  const now = Date.now()
  return (data as Array<Record<string, unknown>>)
    .map((r) => toEvent(r, now))
    .filter((e): e is FeedEvent => e !== null)
}

/**
 * The feed with something in it, for the workbenches.
 *
 * ⚠️ A FUNCTION RATHER THAN A CONSTANT, and that is not a style choice. CLAUDE.md records that
 * `previewMember.ts` shipped 2.78 kB of invented fixture to real users because a module-scope
 * call is a side effect rollup cannot prove pure — and that the second cause, a binding
 * re-exported across a chunk boundary, survives even an `import.meta.env.DEV` guard. Built
 * inside a function, the `Date` work happens only when a workbench asks, and there is no
 * populated array sitting at module scope for the bundler to carry.
 *
 * ⚠️ IT COVERS EVERY KIND AND BOTH SIDES OF `mine`, because the room has a branch for each and
 * a fixture that exercises four of five branches is how the fifth ships broken. The sitting with
 * an amount is deliberate too: `metric` is the one optional field the sentence changes shape for.
 */
export function previewFeed(scope: FeedScope = 'all_members'): FeedEvent[] {
  const ago = (mins: number) => new Date(Date.now() - mins * 60_000).toISOString()
  /* ⚠️ THE STAND-IN NARROWS, because a double that ignores the control under test makes the
     control look broken when it works and working when it is broken. Tolliver is deliberately
     not a friend here, so "You + friends" drops their row and "All members" keeps it -- the same
     person who appears in the circles card as a membership whose friendship has ended. */
  const friends = new Set(['preview-you', 'marlow', 'quill'])
  const all: FeedEvent[] = [
    {
      kind: 'sitting',
      id: 'pv-f-1',
      who: 'preview-you',
      name: 'You',
      at: ago(90),
      until: ago(45),
      detail: 'Guitar',
      score: null,
      colour: '#7c6af7',
      mine: true,
    },
    {
      kind: 'circuit_log',
      id: 'pv-f-2',
      who: 'marlow',
      name: 'Marlow',
      /* ⚠️ AS THE SERVER SENDS IT — a logged day cast to UTC midnight, never a full instant. The
         stand-in used to stamp a real one, so the workbench could not show the day going wrong */
      at: `${todayISO()}T00:00:00+00:00`,
      detail: 'The Crew',
      score: 118,
      items: [
        { name: 'Push-ups', unit: 'reps', val: 40, points: 40 },
        { name: 'Run', unit: 'km', val: 5, points: 78 },
      ],
    },
    {
      kind: 'rating',
      id: 'pv-f-3',
      who: 'quill',
      name: 'Quill',
      at: ago(420),
      detail: 'Mistfall Hunter',
      score: 94,
    },
    {
      kind: 'sitting',
      id: 'pv-f-4',
      who: 'marlow',
      name: 'Marlow',
      at: ago(1_500),
      until: ago(1_440),
      detail: 'Reading',
      score: null,
      colour: '#46b17b',
      amount: 38,
      metric: 'pages',
    },
    {
      kind: 'snake_trophy',
      id: 'pv-f-5',
      who: 'tolliver',
      name: 'Tolliver',
      at: ago(2_900),
      detail: 'Longest run',
      score: 2140,
    },
    {
      kind: 'snake_score',
      id: 'pv-f-6',
      who: 'preview-you',
      name: 'You',
      at: ago(4_300),
      detail: 'Classic',
      score: 870,
      mine: true,
    },
    /* the three places a comment is left, both sides of "your", one preview the server cut at 80
       characters -- the longest a row ever has to hold -- and one carrying a recorded result */
    {
      kind: 'comment',
      id: 'workout:pv-f-7',
      who: 'marlow',
      name: 'Marlow',
      at: ago(150),
      detail: 'Strong finish — that last kilometre looked like it hurt, and you kept the pace…',
      score: null,
      on: 'workout',
      about: 'You',
      aboutMine: true,
    },
    {
      kind: 'comment',
      id: 'guestbook:pv-f-8',
      who: 'quill',
      name: 'Quill',
      at: ago(600),
      detail: 'Love the new banner!',
      score: null,
      on: 'guestbook',
      about: 'Tolliver',
      aboutWho: 'tolliver',
    },
    {
      kind: 'comment',
      id: 'lab:pv-f-9',
      who: 'preview-you',
      name: 'You',
      at: ago(1_000),
      detail: 'More colours, please',
      score: null,
      on: 'lab',
      about: 'fluid',
      mine: true,
    },
    /* a Lab note carrying a recorded result, exactly as feed_preview flattens "Great game" + a
       Bowling card -- the line break gone, the marker in the middle of the one line */
    {
      kind: 'comment',
      id: 'lab:pv-f-18',
      who: 'quill',
      name: 'Quill',
      at: ago(700),
      detail: 'Great game ⟦recorded bowling⟧ Bowling: 212 pins',
      score: null,
      on: 'lab',
      about: 'bowling',
    },
    /* made: three of somebody else's drawings in one sitting, which the room folds into one row
       (oneMadePerDay), and one of yours */
    {
      kind: 'made',
      id: 'pv-f-10',
      who: 'quill',
      name: 'Quill',
      at: ago(300),
      detail: 'art',
      score: null,
    },
    {
      kind: 'made',
      id: 'pv-f-12',
      who: 'quill',
      name: 'Quill',
      at: ago(305),
      detail: 'art',
      score: null,
    },
    {
      kind: 'made',
      id: 'pv-f-13',
      who: 'quill',
      name: 'Quill',
      at: ago(320),
      detail: 'art',
      score: null,
    },
    {
      kind: 'made',
      id: 'pv-f-11',
      who: 'preview-you',
      name: 'You',
      at: ago(2_000),
      detail: 'song',
      score: null,
      mine: true,
    },
    /* matches: a win named to a friend of both, a draw against you, a win together, and one whose
       other player this reader may not know -- the line reads "a friend" */
    {
      kind: 'match',
      id: 'pv-f-14',
      who: 'marlow',
      name: 'Marlow',
      at: ago(240),
      detail: 'reversi',
      score: null,
      outcome: 'won',
      how: 'played',
      result: '40–24',
      other: 'Quill',
      otherWho: 'quill',
    },
    {
      kind: 'match',
      id: 'pv-f-15',
      who: 'quill',
      name: 'Quill',
      at: ago(800),
      detail: 'chess',
      score: null,
      outcome: 'drew',
      how: 'played',
      otherMine: true,
      other: 'Preview',
      otherWho: 'preview-you',
    },
    {
      kind: 'match',
      id: 'pv-f-16',
      who: 'preview-you',
      name: 'You',
      at: ago(1_200),
      detail: 'pool',
      score: null,
      outcome: 'together',
      how: 'played',
      other: 'Marlow',
      otherWho: 'marlow',
      mine: true,
    },
    {
      kind: 'match',
      id: 'pv-f-17',
      who: 'tolliver',
      name: 'Tolliver',
      at: ago(3_100),
      detail: 'chess',
      score: null,
      outcome: 'won',
      how: 'resigned',
    },
  ]
  return scope === 'all_members' ? all : all.filter((e) => e.mine || friends.has(e.who))
}
