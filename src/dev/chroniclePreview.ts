import type { Goal, Scope } from '../chronicle/goal'
import type { Marked, MarkAt } from '../chronicle/marks'
import { SPANS_AT_ONCE } from '../chronicle/year'
import { today as todayISO } from '../chronicle/goal'
import {
  localMidnight,
  overlapMs,
  type Activity,
  type Entry,
  type Moods,
} from '../chronicle/record'
import type { MyExercise, NewGoal, Putback, Routine, Total } from '../chronicle/cloud'
import type { DayNote } from '../chronicle/journal'
import type { Plan } from '../chronicle/plan'
import { asNumeric, type ChronSet } from '../chronicle/sets'
import { fit, fitText, unitOf } from '../chronicle/units'
import { pvPictures } from './picturePreview'

// ── DEV-ONLY chronicle preview store ─────────────────────────────────────────
// Chronicle is members-only and keeps NO local copy — by design, see the long note at the top of
// chronicle/cloud.ts. The consequence nobody wrote down: dev/previewMember.ts flips the UI gate
// but never creates a Supabase session, so in the preview every chronicle RPC answers nothing and
// the room renders its empty state and only its empty state.
//
// That had already cost real work. A whole tick of 375px audits came back "0 undersized, 0
// off-edge, 0 clipped" against a room that contained a paragraph and two buttons, and a streak
// chip was called verified on the strength of the module exporting the function that makes it. It
// is the same shape as `.park-field` always being rendered: the room being there does not mean
// anything is in it. #dev-park exists because the park could not otherwise be walked, and this is
// the same debt one room over.
//
// WHAT IT PROVES: that the room renders — every state a goal and an entry can be in, laid out at
// every viewport, with the editors drivable and the empty states reachable.
//
// WHAT IT CANNOT PROVE: any number. The sums here are the BROWSER's arithmetic, so a figure that
// looks right in the preview says nothing about what `chronicle_minutes` would return for the
// same window. That question has two homes already and neither is this file: vitest over goal.ts
// and record.ts for the rules, and a simulated session in SQL for the server. An unfaithful
// double looks exactly like a product bug, so this one borrows `overlapMs` rather than writing a
// second opinion about what a span is worth, and otherwise answers only what it was told.
//
// What it is NOT: no login, no credentials, no Supabase session, no database access. Nothing here
// persists — a reload is a fresh seed, which is a feature: it is how an empty state gets looked
// at twice. Every name is invented; this file is committed to a public repo.
//
// Enable:  localStorage.setItem('dev_preview_member','1'); location.reload()

/** today's local midnight, shifted by whole days, at a given wall-clock time */
const at = (daysAgo: number, h: number, m = 0): Date => {
  const d = localMidnight(todayISO())
  /* ⚠️ setDate BEFORE setHours. The other order crosses a DST boundary and lands an hour out —
     the same trap the two guards in goal.ts are each written against. */
  d.setDate(d.getDate() - daysAgo)
  d.setHours(h, m, 0, 0)
  return d
}

/**
 * A finished session, `daysAgo` days back, starting at hour `h`.
 *
 * ⚠️ ON TODAY THE HOUR IS A CEILING, NOT THE TIME. A fixture is read at whatever o-clock it
 * happens to be, and "today at 19:00" is in the FUTURE for most of the day — which is not a
 * product bug but reads as several. It made the gap form look like it was defaulting to a span
 * the day did not contain, and it would make any "what have I done so far" reading wrong. So a
 * session on today is pulled back to fit before now, keeping its length.
 *
 * ⚠️ WHICH MEANS TODAY IS CRAMPED IN THE SMALL HOURS, and that is the honest trade: read at
 * 00:41 there are only 41 minutes for today to have happened in, so the seeded sessions pile up
 * against midnight and overlap. Everything still counts on the right day, which is what the
 * streak and the tallies need. Anything being judged on how a NORMAL day lays out wants reading
 * later in the day, or on one of the earlier ones, which are at their stated hours.
 */
const span = (
  id: string,
  activity: string,
  daysAgo: number,
  h: number,
  mins: number,
  amount: number | null = null,
  /* a seeded sitting's note is its first journal entry now — the column is gone */
  note: string | null = null,
  quality: number | null = null,
  /**
   * ⚠️ A SEEDED PHOTOGRAPH, BECAUSE WITHOUT ONE THE PHOTO PATH IS UNREACHABLE IN THE PANE. Every
   * sitting here had `picture: null`, so the editor's thumbnail branch never rendered and nothing
   * could be driven — a room with nothing in it passes every check there is (§2). The id has to
   * be one `pvPictures()` actually serves, since `seenPictures` resolves against that fixture.
   */
  picture: string | null = null,
): Entry => {
  let a = at(daysAgo, h)
  if (daysAgo === 0) {
    const latest = Date.now() - mins * 60_000
    if (a.getTime() > latest) a = new Date(Math.max(localMidnight(todayISO()).getTime(), latest))
  }
  return {
    id,
    activity,
    start: a.toISOString(),
    end: new Date(a.getTime() + mins * 60_000).toISOString(),
    notes: note?.trim()
      ? [
          {
            id: mint('pv-n'),
            at: new Date(a.getTime() + mins * 60_000).toISOString(),
            body: note.trim(),
          },
        ]
      : [],
    picture,
    amount,
    quality,
  }
}

const goal = (g: Partial<Goal> & { id: string; title: string; scope: Scope }): Goal => {
  const base: Goal = {
    anchor: null,
    every: null,
    /* ⚠️ private unless a fixture says otherwise, which is what the column's default does.
       Both, because `shared` cannot say `certain` -- the real row keeps them in step with a
       trigger and a CHECK, so a double that sets only one invents a state the server refuses. */
    shared: false,
    visibility: 'private',
    target: null,
    unit: null,
    progress: 0,
    done: false,
    note: null,
    sort: 0,
    activity: null,
    cat: null,
    counts: 'minutes',
    est: null,
    priority: 0,
    ...g,
  }
  /**
   * ⚠️ AND THE PARAGRAPH ABOVE WAS TRUE AND NOT ENFORCED, so every fixture it was written for
   * broke it. `goal({ shared: true })` spread the boolean over a default `visibility: 'private'`
   * and produced the exact row `chronicle_goals_tier_agrees` refuses — three of them, since the
   * tier column was added. Nothing noticed because every reader here asked for `shared`; the first
   * one to ask for `visibility` got "no goals at all" from a seed with three shared ones in it,
   * and the card's counts line vanished.
   *
   * So the pair is reconciled rather than described, the way `chronicle_tier_sync` does it on the
   * real table: the TIER decides, and `shared` is derived from it. A fixture naming only `shared`
   * is read as the tier `chronicle_goal_share` would have written for it, which is how that
   * function has always behaved — friends, or private.
   */
  const visibility = g.visibility ?? (g.shared ? 'friends' : base.visibility)
  return {
    ...base,
    visibility,
    shared: visibility === 'friends' || visibility === 'members' || visibility === 'public',
  }
}

/**
 * One window of one repeating goal, the way `chronicle_goal_marks` keeps it — see marks.ts.
 *
 * ⚠️ KEYED ON THE SCOPE AS WELL AS THE DATE, like the table, so a goal changed from daily to weekly
 * here stops reading a Sunday's tick as the week's, the same as it does there.
 */
type PvMark = {
  goal: string
  scope: Scope
  from: string
  starts: string
  ends: string
  progress: number
  doneAt: number | null
  setAt: number
}

type Store = {
  acts: Activity[]
  ents: Entry[]
  goals: Goal[]
  routines: Routine[]
  plans: Plan[]
  marks: PvMark[]
  /**
   * The moment the ROW says each goal was done — the server's `done_at`, which the double's Goal
   * keeps only as a boolean. A repeating goal's is what `chronicle_goal_marks_for` hands back as
   * `legacy`, so it is kept here by the same rule `chronicle_goal_progress` writes it by.
   */
  doneAt: Record<string, number>
  /**
   * Each goal's `created_at`, which the double's Goal does not carry and `chronicle_goals_mine`
   * sends as `made` once the weekday draft is applied — see Goal.made.
   */
  made: Record<string, number>
  /** `chronicle_goal_days`: a repeating daily goal's weekdays, one row per change */
  days: PvDays[]
  /** notes that belong to a day — `chronicle_notes` rows with no entry, see journal.ts */
  dayNotes: DayNote[]
  /** `chronicle_sets` — see sets.ts and the sets draft */
  sets: PvSet[]
  /**
   * The exercise lists of YOUR Circuit people, by person id — the part of `circuit_people` the
   * set writer reads. Another member's people are not here at all, which is the double's way of
   * saying the writer refuses them.
   */
  circuit: Record<string, PvExercise[]>
  /** `chronicle_exercise_links`: an exercise of yours counts toward one activity of yours */
  links: PvLink[]
  /**
   * The part of `circuit_logs` the goals read for a linked exercise — what was typed into the grid,
   * by date. ⚠️ ONLY YOUR OWN PEOPLE'S, and only for the goals: the double has no Circuit board.
   */
  circuitLogs: PvLog[]
}

type PvExercise = { id: string; name: string; unit?: string }
type PvLink = { person: string; exercise: string; activity: string; created: number }
type PvLog = {
  id: string
  person: string
  date: string
  entries: Array<{ eid: string; val: number }>
  /** the row's photograph, a member_pictures id — see circuitPreview.ts for why it is here */
  picture?: string | null
}

type PvSet = {
  id: string
  person: string | null
  exercise: string
  name: string
  entry: string | null
  on: string
  value: number
  created: number
  updated: number
  /** whether it is IN its sitting's amount — see ChronSet.counted */
  counted: boolean
}

type PvDays = { goal: string; from: string; days: number; setAt: number }

/**
 * The seed.
 *
 * ⚠️ CHOSEN TO LIGHT UP EVERY BRANCH, not to look like a plausible week. There is a goal at zero,
 * one part way, one exactly met, one past its target so the bar's clamp is visible, a tick-box
 * ticked and another not, a hand-moved number, a goal on a category, a goal counting an amount
 * rather than minutes, an archived activity, an auto one, and a timer that is running right now.
 * A tidy fixture exercises the happy path and nothing else.
 *
 * ⚠️ AND THE DRAWING DAYS HAVE A HOLE IN THEM — 0, 1, 2, 3 then 5, 6, no 4. So the streak is FOUR
 * while six windows in the last week were met, which is the one seed shape that can tell a run
 * from a count. Seven unbroken days agrees with both and distinguishes neither.
 */
function seed(): Store {
  const a = (
    id: string,
    name: string,
    cat: Activity['cat'],
    extra: Partial<Activity> = {},
  ): Activity => ({
    id,
    name,
    cat,
    colour: null,
    archived: false,
    shared: false,
    visibility: 'private',
    auto: false,
    metric: null,
    session: null,
    ...extra,
  })
  /**
   * ⚠️ A WEEKDAY GOAL WHOSE DAYS ARE COUNTED FROM TODAY, so it shows the same shapes whatever day
   * the workbench is opened on. It is for the days 0, 2, 4 and 5 back — today, and three days
   * whose weekdays differ from today's and from each other's — and the drawing seed above has
   * sittings on 0, 1, 2, 3, 5 and 6. So its row has met days it was for, met days it was NOT for
   * (§16f: those stay met and count), a day it was for and missed (4), and an off day with nothing
   * (8, the same weekday as 1). Its streak is FOUR under Evan's rule and would be TWO if met off
   * days were skipped, so the two readings cannot be confused on screen. Tomorrow is not one of
   * its days, so the Tomorrow tab shows the hiding. And it was made eight days ago, so its row is
   * nine cells where every other goal's is thirty-one (§16g).
   */
  const fourDays = [0, 2, 4, 5].reduce((m, back) => m | (1 << at(back, 12).getDay()), 0)
  const s: Store = {
    acts: [
      a('pv-draw', 'Drawing', 'locked', { session: 30, colour: '#8b5cf6' }),
      a('pv-write', 'Writing', 'locked', { metric: 'pages', colour: '#3d9ae5' }),
      a('pv-gym', 'Gym', 'free', { metric: 'reps', session: 60, colour: '#4caf50' }),
      /**
       * ⚠️ THREE OF THESE CARRY A COLOUR, AND DISHES DELIBERATELY DOES NOT. Every activity here
       * had `colour: null` until a round trip through the room's own export was checked field by
       * field and found the one column it could not have tested — which is the column with the
       * history: a restored file is the only way an activity can get a colour, and a rename used
       * to delete it (see docs/2026-10-13-chronicle-silent-erasures.sql). A fixture that leaves a
       * field at its default makes every save of that field a no-op, so losing it reads as a pass.
       * One row keeps the null so the absent case stays covered too.
       */
      a('pv-dish', 'Dishes', 'life'),
      /**
       * ⚠️ ONE DELIBERATELY LONG NAME, because several layout decisions in this room were made
       * against one and say so — the bar list's fixed name column ellipsing to "C." (Looking.tsx),
       * and the row whose buttons wrapped (index.css). The auto activity used to be that name and
       * is now called what the room is called, so the stress case lives on an ordinary activity
       * instead. A member really does write names this long.
       */
      a('pv-long', 'Writing the difficult chapter', 'locked', { metric: 'pages' }),
      /**
       * ⚠️ NAMED EXACTLY WHAT THE ROOM IS CALLED, because that is what the real one is named.
       * `pvVisit` finds its auto activity the way chronicle_visit does — one per room, matched on
       * `auto && name === room` — and the room's title is "Chronicle". This seed said "Chronicle
       * (on the site)", a clearer label and an unfaithful one: no match, so the first visit minted
       * a SECOND auto activity beside it. Two auto rows for one room cannot happen on the server,
       * so the double was inventing a state the product has no code to reach.
       */
      a('pv-site', 'Chronicle', 'free', { auto: true }),
      a('pv-old', 'Guitar', 'free', { archived: true }),
    ],
    ents: [
      /* one of today's sittings carries a photograph, so the editor's thumbnail, the full-size
         viewer and "Take it off" are all reachable in the pane */
      span('pv-e1', 'pv-draw', 0, 10, 35, null, null, 5, 'pv-pic1'),
      span('pv-e2', 'pv-draw', 1, 10, 42, null, 'the hands again', 2),
      span('pv-e3', 'pv-draw', 2, 9, 31),
      span('pv-e4', 'pv-draw', 3, 11, 50),
      /* no day 4 — see the note above */
      span('pv-e5', 'pv-draw', 5, 10, 38),
      span('pv-e6', 'pv-draw', 6, 10, 33),
      span('pv-e7', 'pv-write', 2, 14, 50, 4, null, 3),
      span('pv-e8', 'pv-write', 5, 15, 40, 3),
      span('pv-e9', 'pv-gym', 0, 7, 45, 60, null, 4),
      span('pv-e10', 'pv-gym', 3, 7, 40, 55),
      span('pv-e11', 'pv-dish', 0, 19, 12),
      /**
       * ⚠️ TWO SITTINGS OVER THE SAME MINUTES, which nothing in the seed had and which the room
       * has always allowed — none of the ten functions that write to `chronicle_entries` tests for
       * overlap, deliberately: a podcast while washing up is two activities at once.
       *
       * ⚠️ AND ITS ABSENCE HID A BUG FOR THE WHOLE OF THE WORKBENCH'S LIFE. "% of the day" was the
       * SUM of the sessions rather than the union of them, so it double-counted every shared
       * minute — but a seed with no overlap in it gives the sum and the union the same answer, so
       * the rail, the week grid and the month grid all read correctly here while the live site had
       * a day of work-plus-a-call-plus-music reading **70.8%** of a day holding **33.3%**.
       *
       * `pv-e21` sits wholly inside `pv-e1`, which is also the shape that tests the merge's own
       * guard: the shorter one must not shorten the longer.
       */
      span('pv-e21', 'pv-site', 0, 10, 15, null, 'reading while drawing', null),
      span('pv-e22', 'pv-dish', 0, 19, 20, null, null, null),
      /* ⚠️ a span that crosses midnight, because that is the one case where the two window rules
         disagree: the minutes split across both days and the amount does not. */
      span('pv-e12', 'pv-write', 4, 23, 90, 2),
      /* ⚠️ THE WEEK BEFORE, so the like-for-like comparison has something to compare with — and
         pv-e15 is deliberately LATE in its day: it falls inside last week but outside the stretch
         that has elapsed this week, so an implementation comparing against the whole previous
         window counts it and the correct one does not. The difference is visible on screen. */
      span('pv-e13', 'pv-draw', 9, 10, 45, null, null, 4),
      span('pv-e14', 'pv-write', 8, 14, 60, 5, null, 3),
      span('pv-e15', 'pv-gym', 7, 10, 50, 65),
      span('pv-e16', 'pv-dish', 8, 19, 20),
      /**
       * ⚠️ THREE SITTINGS FROM EARLIER YEARS, so the Years view has something to be a view OF.
       * Everything else in this seed is inside the last ten days, which makes a lifetime of one
       * year — and a one-row list cannot show whether the rows line up, whether the bar is scaled
       * against the biggest year or the total, or what an empty year does. `daysAgo` is counted
       * back from today, so these stay in the past whenever the seed is read.
       */
      span('pv-e17', 'pv-draw', 400, 10, 95, null, null, 4),
      span('pv-e18', 'pv-write', 430, 14, 140, 9, null, 3),
      span('pv-e19', 'pv-gym', 800, 7, 60, 40),
      /**
       * ⚠️ A SITTING THAT CROSSES MIDNIGHT, which `span` cannot make for TODAY: it clamps a
       * daysAgo-of-0 entry to local midnight, so for as long as the fixture has existed no seeded
       * session straddled a day. Three rules meet on this one row and none of them had a fixture
       * to meet on — `overlapMs` splits the ninety minutes into 60 yesterday and 30 today,
       * `amountIn` gives the four pages to yesterday alone because a quantity belongs to the
       * session rather than to the clock, and `straddles` names the day at whichever end is not
       * the day you are reading. Starting it the day BEFORE is what gets past the clamp.
       */
      span('pv-e20', 'pv-write', 1, 23, 90, 4, 'finished the chapter', 4),
      /**
       * The running one — no end. The stopwatch has no other way to be seen in the pane.
       *
       * ⚠️ AND NOT ON THE AUTO ACTIVITY, which is where this used to sit. The room writes
       * `pv-site` itself, so a hand-started sitting on it is the double count the Quick start
       * row has always refused — and the fixture was demonstrating a state the room no longer
       * allows. It showed, too: with a visit written inside the running sitting, Free Time read
       * 56m on a day holding 55.
       */
      {
        id: 'pv-run',
        activity: 'pv-draw',
        start: new Date(Date.now() - 7 * 60_000).toISOString(),
        end: null,
        notes: [],
        picture: null,
        amount: null,
        quality: null,
      },
    ],
    goals: [
      /**
       * ⚠️ A REPEATING TICK-BOX WHOSE ROW STILL SAYS DONE, which is the shape of every one the old
       * room ever ticked: `done` on the goal itself, from last night. Today it must read UNticked —
       * the reset the row could never perform — and that tick stays true of the night it was made.
       * Before marks, this goal read ticked on every day for ever.
       */
      goal({ id: 'pv-floss', title: 'Floss', scope: 'day', every: 1, done: true }),
      /**
       * ⚠️ TWO OF THESE ARE SHARED AND THE REST ARE NOT, because a fixture where every goal is
       * private makes the profile block's goals list untestable and one where they all are makes
       * the per-goal tick a no-op. Both switches have to be exercisable from the seed, or the
       * only thing the workbench can show is the empty case — which passes every check there is.
       */
      goal({
        id: 'pv-g1',
        title: '30 minutes drawing',
        scope: 'day',
        every: 1,
        target: 30,
        unit: 'minutes',
        activity: 'pv-draw',
        shared: true,
      }),
      /**
       * ⚠️ THE THIRD GLYPH STATE, WHICH NOTHING COULD SHOW UNTIL NOW. Every seeded goal was
       * `private` or `friends`, so ◍ — a goal shared with chosen friends — was a branch in the
       * Aims row that no preview could reach, on the one state whose button used to destroy
       * something. The list behind it is still unreachable here (CertainForItem reads Supabase
       * directly and there is no list store), and that is fine: the glyph is decided by the
       * TIER, which this row has.
       */
      goal({
        id: 'pv-g-certain',
        title: 'Swim on Tuesdays',
        scope: 'day',
        every: 1,
        target: 20,
        unit: 'minutes',
        visibility: 'certain',
      }),
      goal({
        id: 'pv-g-days',
        title: 'Draw on my four days',
        scope: 'day',
        every: 1,
        target: 30,
        unit: 'minutes',
        activity: 'pv-draw',
        sort: 4,
      }),
      /* ⚠️ a guess AND a flag, so the row shows both chips at once and they have to fit */
      goal({
        id: 'pv-g2',
        title: 'Ring the dentist',
        scope: 'day',
        anchor: todayISO(),
        sort: 1,
        est: 10,
        priority: 2,
      }),
      goal({
        id: 'pv-g3',
        title: 'Water the plants',
        scope: 'day',
        anchor: todayISO(),
        done: true,
        sort: 2,
      }),
      goal({
        id: 'pv-g4',
        title: 'Wash up every evening',
        scope: 'day',
        every: 1,
        target: 10,
        unit: 'minutes',
        activity: 'pv-dish',
        sort: 3,
      }),
      /* ⚠️ and one with a guess but no flag, and one flagged with NO guess — because the day's
         weight has to report what it could not count, and a seed where everything is estimated
         agrees with a version that silently ignores the gap */
      goal({
        id: 'pv-g5',
        title: 'Pack for the trip',
        est: 40,
        priority: 1,
        scope: 'day',
        /* ⚠️ at(-1, …) is TOMORROW — the only goal the Tomorrow view can show by itself */
        anchor: localISO(at(-1, 12)),
      }),
      /**
       * ⚠️ THE STATE THE SEED COULD NOT PRODUCE, which is why nothing caught the bug it is for.
       * Every other dated goal here is anchored to today or to tomorrow, so for six features the
       * workbench had no goal whose window had CLOSED — and `inScope` drops one of those out of
       * every list, with no stepper on the goals half to go back and find it. "Ring the plumber"
       * was in `myGoals()` and on no screen; it took exporting the file to see it at all.
       *
       * ⚠️ TWO OF THEM, BECAUSE LATE MEANS TWO DIFFERENT THINGS. A tick-box is still open — a
       * plumber you meant to ring on Tuesday is ringable on Wednesday, so the tick has to work.
       * A DERIVED one is settled: `share` measures over the anchor's window and no future minute
       * can land in a week that has ended, so it is listed to be seen and cleared, not finished.
       */
      /**
       * ⚠️ THE SEED HAD AN ARCHIVED ACTIVITY AND NOTHING POINTING AT IT, so the state that matters
       * did not exist. `pv-old` (Guitar) has been archived here from the start, and no goal was
       * counted from it — which is the same gap as the one below: the fixture held the ingredient
       * and never the dish. A derived goal on an archived activity can never gain another minute,
       * because `chronicle_start` refuses one with an `archived_at`, so this reads 0 / 120 every
       * week for ever and is the row the "· archived" chip exists for.
       */
      goal({
        id: 'pv-g14',
        title: 'Two hours of guitar',
        scope: 'week',
        every: 1,
        target: 120,
        unit: 'minutes',
        activity: 'pv-old',
      }),
      goal({
        id: 'pv-g12',
        title: 'Ring the plumber',
        scope: 'day',
        /* at(+1) is YESTERDAY — the opposite sign from pv-g5 above, and the whole point */
        anchor: localISO(at(1, 12)),
      }),
      goal({
        id: 'pv-g13',
        title: 'Ten hours locked in',
        scope: 'week',
        /* ten days back is a week that has ended whatever day a week is taken to start on */
        anchor: localISO(at(10, 12)),
        target: 600,
        unit: 'minutes',
        cat: 'locked',
      }),
      goal({
        id: 'pv-g6',
        title: 'Five hours locked in',
        scope: 'week',
        every: 1,
        target: 300,
        unit: 'minutes',
        cat: 'locked',
      }),
      goal({
        id: 'pv-g7',
        title: '20 pages',
        scope: 'month',
        anchor: todayISO(),
        target: 20,
        unit: 'pages',
        activity: 'pv-write',
        counts: 'amount',
      }),
      goal({
        id: 'pv-g8',
        title: 'Read ten books',
        scope: 'quarter',
        anchor: todayISO(),
        target: 10,
        unit: 'books',
        progress: 3,
        shared: true,
      }),
      goal({
        id: 'pv-g9',
        title: '20,000 reps',
        scope: 'year',
        anchor: todayISO(),
        target: 20000,
        unit: 'reps',
        activity: 'pv-gym',
        counts: 'amount',
      }),
      goal({ id: 'pv-g10', title: 'Learn to sail', scope: 'life', note: 'the boat comes later' }),
      /**
       * ⚠️ THE LONG ONE, AND SHARED, because both surfaces that draw a goal title give it a
       * fixed column and an ellipsis — the row in this room and the card on a profile — and a
       * fixture whose longest title is twenty-one characters tests neither. The column allows 120;
       * this is 71, which is what somebody actually writes when a goal is a whole job rather than
       * a word. It is also `done`, so the strike-through lands on a title that has to ellipse.
       */
      goal({
        id: 'pv-g11',
        title: 'Finish the back fence, including the gate and the post by the shed',
        scope: 'life',
        target: 4,
        unit: 'panels',
        progress: 4,
        done: true,
        sort: 1,
        shared: true,
      }),
    ],
    /**
     * ⚠️ FOUR PLANS THAT COVER THE THREE READINGS, because the comparison has three outcomes and a
     * fixture with one of them proves nothing: something planned and done (Drawing), something
     * planned and skipped (Writing), something still to come this evening (Gym), and — the one the
     * obvious implementation hides — a day that also held something nobody planned at all, which
     * the seeded Dishes session supplies for free.
     */
    plans: [
      {
        id: 'pv-p1',
        activity: 'pv-draw',
        start: at(0, 10).toISOString(),
        end: new Date(at(0, 10).getTime() + 60 * 60_000).toISOString(),
        note: null,
      },
      {
        id: 'pv-p2',
        activity: 'pv-write',
        start: at(0, 14).toISOString(),
        end: new Date(at(0, 14).getTime() + 90 * 60_000).toISOString(),
        note: 'the difficult chapter',
      },
      {
        id: 'pv-p3',
        activity: 'pv-gym',
        start: at(-1, 7).toISOString(),
        end: new Date(at(-1, 7).getTime() + 45 * 60_000).toISOString(),
        note: null,
      },
      {
        id: 'pv-p4',
        activity: 'pv-draw',
        start: at(-1, 10).toISOString(),
        end: new Date(at(-1, 10).getTime() + 30 * 60_000).toISOString(),
        note: null,
      },
    ],
    marks: [],
    /* Floss's tick from last night, under the old room: on the row, and nowhere else */
    doneAt: { 'pv-floss': at(1, 21, 30).getTime() },
    made: { 'pv-g-days': at(8, 9).getTime() },
    days: [
      { goal: 'pv-g-days', from: localISO(at(8, 9)), days: fourDays, setAt: at(8, 9).getTime() },
    ],
    /**
     * ⚠️ A NOTE WITH NO SESSION, written last night about last night — so the Journal has one row
     * that opens no sitting, and the workbench shows the door and the list holding both kinds.
     */
    dayNotes: [
      {
        id: 'pv-dn1',
        on: localISO(at(1, 12)),
        at: at(1, 21, 40).toISOString(),
        body: 'Slept badly. Skipped the run and walked instead.',
      },
      /**
       * ⚠️ THE TWO SHAPES THE DAY LOG HAS TO TELL APART (§15a): one written during the day it is
       * about, which has a time on that day, and one written the NEXT morning about the day
       * before, which does not — so the log shows it at the head of its day with the date it was
       * written. Today's is five past midnight so it is never in the future, whenever the
       * workbench is opened.
       */
      {
        id: 'pv-dn2',
        on: localISO(at(2, 12)),
        at: at(1, 9, 5).toISOString(),
        body: 'About the day before: the knee was fine after all.',
      },
      {
        id: 'pv-dn3',
        on: localISO(at(0, 12)),
        at: at(0, 0, 5).toISOString(),
        body: 'Up late. Writing this down so tomorrow knows why.',
      },
    ],
    routines: [
      {
        id: 'pv-r1',
        name: 'Morning',
        steps: [
          { activity: 'pv-dish', mins: 10 },
          { activity: 'pv-draw', mins: 30 },
          { activity: 'pv-write', mins: null },
        ],
      },
    ],
    /**
     * ⚠️ ONE SITTING WITH SETS, so the move dialog's sentence (§15c) can be seen at all: three
     * days ago's gym, 15 Quad Curl and 10 Bench. The Circuit's own workout line for today is a
     * different record (`circuit_logs`, read as a moment) and nothing reads these sets into the
     * log yet — that is step 2 — so the two never show the same reps twice.
     */
    /**
     * ⚠️ FOUR EXERCISES, ONE FOR EACH THING A LINK CAN BE: two in reps that Gym counts, one in
     * seconds that Gym cannot, and one in "other" that nothing can be compared with — so the
     * activity editor's three kinds of row all have something to show.
     */
    circuit: {
      'pv-person': [
        { id: 'pv-ex-quad', name: 'Quad Curl', unit: 'reps' },
        { id: 'pv-ex-bench', name: 'Bench', unit: 'reps' },
        { id: 'pv-ex-plank', name: 'Plank', unit: 'sec' },
        { id: 'pv-ex-what', name: 'Mystery move', unit: 'other' },
      ],
    },
    links: [
      {
        person: 'pv-person',
        exercise: 'pv-ex-quad',
        activity: 'pv-gym',
        created: at(10, 9).getTime(),
      },
      {
        person: 'pv-person',
        exercise: 'pv-ex-bench',
        activity: 'pv-gym',
        created: at(10, 9).getTime(),
      },
    ],
    /* a day of Quad Curl typed into the grid with no sitting, two days ago — what a Gym goal adds */
    circuitLogs: [
      {
        id: 'pv-cl1',
        person: 'pv-person',
        date: localISO(at(2, 12)),
        entries: [
          { eid: 'pv-ex-quad', val: 20 },
          { eid: 'pv-ex-plank', val: 90 },
        ],
      },
    ],
    sets: [
      {
        id: 'pv-s1',
        person: 'pv-person',
        exercise: 'pv-ex-quad',
        name: 'Quad Curl',
        entry: 'pv-e10',
        on: localISO(at(3, 7)),
        value: 15,
        created: at(3, 7, 20).getTime(),
        updated: at(3, 7, 20).getTime(),
        /* counted: pv-e10's 55 reps hold these 15 and the 10 below, and 30 counted by hand */
        counted: true,
      },
      {
        id: 'pv-s2',
        person: 'pv-person',
        exercise: 'pv-ex-bench',
        name: 'Bench',
        entry: 'pv-e10',
        on: localISO(at(3, 7)),
        value: 10,
        created: at(3, 7, 30).getTime(),
        updated: at(3, 7, 30).getTime(),
        counted: true,
      },
    ],
  }
  /* every other seeded goal was made two months ago, so its row is the full thirty-one */
  for (const g of s.goals) s.made[g.id] ??= at(60, 9).getTime()
  return s
}

/* ⚠️ the local calendar date of a Date, never toISOString().slice(0,10) — see dates.ts, which has
   a warning at the top of the file about exactly that: it is UTC, so it reads as tomorrow all
   evening for anybody behind it, and this seeds an anchor the Tomorrow view is checked against */
const localISO = (d: Date): string =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

const BLANK = 'dev_chron_blank'
const blank = (): Store => ({
  acts: [],
  ents: [],
  goals: [],
  routines: [],
  plans: [],
  marks: [],
  doneAt: {},
  made: {},
  days: [],
  dayNotes: [],
  sets: [],
  circuit: {},
  links: [],
  circuitLogs: [],
})

/** sessionStorage, which can throw — see the rule about every read of it being wrapped */
const asked = (): boolean => {
  try {
    return window.sessionStorage?.getItem(BLANK) === '1'
  } catch {
    return false
  }
}

/**
 * ⚠️ THE EMPTY CHOICE HAS TO SURVIVE THE RELOAD IT NEEDS. The first version of this had an
 * `empty()` that cleared the store in place — and a store the component had already read, so
 * nothing on screen changed, and the reload that would have shown the empty room re-seeded it.
 * A control that cannot do the thing it is named after is the same unfaithful-double problem this
 * file's header is about, one layer in. The flag lives in sessionStorage so the seed can consult
 * it on the way up, and in sessionStorage rather than localStorage so closing the tab forgets it.
 */
/**
 * ⚠️ BUILT ON FIRST USE, NOT AT MODULE SCOPE, and that is a bundle-size decision rather than a
 * performance one. `let S = seed()` is a statement-level call: rollup cannot prove it pure, so
 * it keeps the module for its side effect — and the whole seed, every invented name in it, was
 * measurably in the production bundle as unreachable dead weight. dev/previewMember.ts does not
 * leak, because everything in it is a plain literal assigned to an export nobody reaches. Behind
 * a function there is nothing to run at import time and the module drops out entirely. Measured
 * both ways: grep the built bundle for a string only this file contains.
 */
/**
 * The stand-in for a timestamp the double does not keep.
 *
 * ⚠️ A FIXED MOMENT RATHER THAN `new Date()`, so two exports of an unchanged store are the same
 * bytes — which is the property `chronicle_export` orders its lists for, and a harness that
 * churned on every call could not be used to check it.
 */
const EPOCH = new Date(0).toISOString()

let S: Store | undefined
const db = (): Store => (S ??= asked() ? blank() : seed())

/** ids for anything made in the preview, so they cannot collide with the seed's */
let next = 1
const mint = (p: string): string => `${p}-new-${next++}`

/**
 * ⚠️ CHARACTERS, NOT UTF-16 UNITS. Postgres's `length()` and `left()` count characters, and
 * `String.length` counts code units — so a note of 3,000 emoji is 3,000 to the server and 6,000
 * here, and the double refused what the site accepts. Counted the server's way wherever a limit
 * is written in characters.
 */
const chars = (t: string): number => [...t].length
/** Postgres's one-argument `btrim`: spaces only, where String#trim also takes tabs and newlines */
const btrim = (t: string): string => t.replace(/^ +| +$/g, '')
const leftChars = (t: string, n: number): string => [...t].slice(0, n).join('')
/* chronicle_activity_save's session length: 1 to 1440 minutes, or none */
const sessionMins = (m: number | null | undefined): number | null =>
  m == null || m <= 0 ? null : Math.min(m, 1440)

/**
 * The range readers' two refusals — a range that ends before it starts, and one over 400 days —
 * as the EMPTY ANSWER cloud.ts turns them into. ⚠️ No caller asks for more today (the Journal stops
 * at 360 on purpose), which is the reason to keep it here: the next one that does would otherwise
 * work in the preview and come back empty on the site.
 */
const RANGE_MS = 400 * 86_400_000
const offRange = (fromISO: string, toISO: string): boolean => {
  const from = Date.parse(fromISO)
  const to = Date.parse(toISO)
  return !(to > from) || to - from > RANGE_MS
}

/* ── reads ──────────────────────────────────────────────────────────────────── */

/**
 * ⚠️ SORTED LIKE chronicle_goals_mine, because the ORDER is a server decision and the room
 * renders whatever order it is handed. This returned the seed array and the first flagged goal
 * duly rendered second — which looks exactly like the priority ordering not working, and it was
 * working: it had been proven in SQL minutes earlier. A double that gets the order wrong is the
 * "unfaithful double" trap, and this is the third time reading the server first has been the
 * answer.
 *
 * ⚠️ TWO KEYS AND NOT THE SERVER'S THREE, deliberately. `chronicle_goals_mine` orders by
 * `priority desc, sort, created_at`; `Array.prototype.sort` is stable, so goals that tie on the
 * first two keep the order they were inserted in — and the seed inserts them oldest-first, which
 * is what stands in for `created_at`. Adding a third comparator here would need a column the
 * preview's `Goal` does not carry, to re-derive an order it already has.
 */
export const pvGoals = (): Goal[] =>
  db()
    .goals.map((g) => ({
      ...g,
      made: db().made[g.id] ?? null,
      days: db()
        .days.filter((x) => x.goal === g.id)
        .sort((a, b) => a.from.localeCompare(b.from))
        .map((x) => ({ from: x.from, days: x.days })),
    }))
    .sort((a, b) => b.priority - a.priority || a.sort - b.sort)
export const pvActivities = (): Activity[] => db().acts.map((x) => ({ ...x }))
export const pvRoutines = (): Routine[] =>
  db().routines.map((r) => ({ ...r, steps: r.steps.map((s) => ({ ...s })) }))

export const pvEntries = (fromISO: string, toISO: string): Entry[] => {
  if (offRange(fromISO, toISO)) return []
  const from = Date.parse(fromISO)
  const to = Date.parse(toISO)
  const now = Date.now()
  /**
   * ⚠️ THE SERVER'S OWN TEST, NOT "OVERLAPS BY MORE THAN NOTHING". This read
   * `overlapMs(...) > 0`, and a sitting started a moment ago overlaps its own day by about zero
   * — so the entry you have JUST started was invisible until a millisecond passed.
   * `chronicle_entries_between` asks `started_at < p_to and coalesce(ended_at, now) > p_from`,
   * which returns it immediately.
   *
   * ⚠️ IT WENT FROM A FOOTNOTE TO A BUG WHEN THE Now ROOM ARRIVED. That room reloads the day the
   * instant it starts something, so the workbench answered with a log that did not contain the
   * running sitting and the screen said "Nothing running" about the thing it had just started.
   * Nothing was wrong with the room; the double was answering a different question from the one
   * the server answers.
   */
  return db()
    .ents.filter((e) => {
      const s = Date.parse(e.start)
      const t = e.end == null ? now : Date.parse(e.end)
      return s < to && t > from
    })
    .map((e) => ({ ...e }))
}

/**
 * What one goal's source is worth over one window.
 *
 * ⚠️ `overlapMs` RATHER THAN A SUBTRACTION, so the midnight-splitting rule is the project's own
 * and not a second guess at it — and the amount branch counts by the day the session STARTED,
 * which is the one place the two measures part company. See Entry.amount.
 */
function worth(g: Goal, fromISO: string, toISO: string): number {
  const from = Date.parse(fromISO)
  const to = Date.parse(toISO)
  const now = Date.now()
  const cat = new Map(db().acts.map((x) => [x.id, x.cat]))
  let total = 0
  for (const e of db().ents) {
    if (g.activity ? e.activity !== g.activity : g.cat ? cat.get(e.activity) !== g.cat : true)
      continue
    if (g.counts === 'amount') {
      const s = Date.parse(e.start)
      if (e.amount != null && s >= from && s < to) total += e.amount
    } else {
      total += overlapMs(e, from, to, now) / 60_000
    }
  }
  return total
}

/**
 * `chronicle_manual_amount`: what was typed into the grid for exercises linked to this activity,
 * on [fromDay, toDay) — every log row for a day, units that still agree, nothing with a sitting.
 */
const manualOf = (activity: string, fromDay: string, toDay: string): number =>
  db()
    .links.filter((l) => l.activity === activity && linkOk(l.person, l.exercise, l.activity))
    .reduce(
      (n, l) =>
        n +
        db()
          .circuitLogs.filter((g) => g.person === l.person && g.date >= fromDay && g.date < toDay)
          .flatMap((g) => g.entries)
          .filter((x) => x.eid === l.exercise && x.val > 0)
          .reduce((m, x) => m + x.val, 0),
      0,
    )

export const pvTally = (
  asks: Array<{
    id: string
    from: string
    to: string
    key?: string
    from_day?: string
    to_day?: string
  }>,
): Record<string, number> => {
  const out: Record<string, number> = {}
  for (const ask of asks) {
    const g = db().goals.find((x) => x.id === ask.id)
    /* ⚠️ A GOAL WITH NEITHER SOURCE IS NOT ANSWERED, as chronicle_tally's own join requires —
       it returned 0 for a hand-moved goal, which is a different claim from "I have nothing to
       say about that". The room never asks (tallyAsks skips them), so nothing was wrong on
       screen; the contract was. */
    if (!g || (!g.activity && !g.cat)) continue
    out[ask.key ?? ask.id] =
      worth(g, ask.from, ask.to) +
      (g.counts === 'amount' && g.activity && ask.from_day && ask.to_day
        ? manualOf(g.activity, ask.from_day, ask.to_day)
        : 0)
  }
  return out
}

/**
 * ⚠️ EVERY ACTIVITY, INCLUDING ONES WITH NO TIME IN THE WINDOW. This built its rows from the
 * ENTRIES, so a quiet activity simply was not in the answer — while `chronicle_totals` selects
 * from the activities and LEFT JOINs the sums precisely so that it appears at 0. The room filters
 * those out itself, so nothing on screen was wrong; the double was answering a different question
 * from the one the server answers, which is how a double starts producing false bugs.
 */
export const pvTotals = (fromISO: string, toISO: string): Total[] => {
  if (offRange(fromISO, toISO)) return []
  const from = Date.parse(fromISO)
  const to = Date.parse(toISO)
  const now = Date.now()
  const out = new Map<string, Total>(
    db().acts.map((a) => [
      a.id,
      {
        activity: a.id,
        name: a.name,
        cat: a.cat,
        auto: a.auto,
        colour: a.colour,
        mins: 0,
        metric: a.metric,
        /* only when there is a metric to total: a zero beside no unit reads as a bug */
        amount: a.metric ? 0 : null,
      },
    ]),
  )
  for (const e of db().ents) {
    const ms = overlapMs(e, from, to, now)
    if (ms <= 0) continue
    const row = out.get(e.activity)
    if (!row) continue
    row.mins += ms / 60_000
    const began = Date.parse(e.start)
    if (row.metric && e.amount != null && began >= from && began < to)
      row.amount = asNumeric((row.amount ?? 0) + e.amount)
  }
  /* chronicle_totals' own order: the most time first, and a tie — every activity at nothing, to
     begin with — by name */
  return [...out.values()].sort((x, y) => y.mins - x.mins || x.name.localeCompare(y.name))
}

/* ── writes ─────────────────────────────────────────────────────────────────── */

export const pvSaveGoal = (g: NewGoal): { id: string } | { why: string } => {
  const id = g.id ?? mint('pv-g')
  /**
   * ⚠️ SAID IN WORDS BEFORE THE TABLE SAYS IT IN ITS OWN, as chronicle_goal_save does since
   * `chronicle_goal_refusals` went live on 22 Nov 2026 (#145): straight after the suspension
   * check, so ahead of the two below. A null target, unit or note is not measured — the server's
   * `char_length(btrim(null))` is null, and a null note is "leave it alone".
   */
  if (btrim(g.title ?? '') === '') return { why: 'a goal needs a title' }
  if (chars(btrim(g.title)) > 120) return { why: 'that is longer than a title — 120 characters' }
  if (g.target != null && (g.target <= 0 || g.target > 1e9)) {
    return { why: 'a target is more than 0 and at most a billion' }
  }
  if (g.unit != null && chars(btrim(g.unit)) > 16) {
    return { why: 'that is longer than a unit — 16 characters' }
  }
  if (g.note != null && chars(btrim(g.note)) > 2000) {
    return { why: 'that is longer than a note — 2000 characters' }
  }
  /* ⚠️ the same two the server keeps, in its own words — see the note on pvSaveActivity */
  const was = db().goals.find((x) => x.id === id)
  const already = !!was
  if (g.id && !already) return { why: 'no such goal' }
  if (!already && db().goals.length >= ACCOUNT_GOALS) {
    return { why: 'that is 500 goals — finish or delete one' }
  }
  /* ⚠️ chronicle_goal_save's clean-up, all of it: an activity that is not yours becomes none, the
     text fields are trimmed and an empty one is none, the estimate is 1 to 10080 minutes or none,
     and the priority is clamped to 0-2 */
  const activity =
    g.activity != null && db().acts.some((a) => a.id === g.activity) ? g.activity : null
  const made = goal({
    ...g,
    id,
    title: g.title.trim(),
    unit: g.unit?.trim() || null,
    note: g.note?.trim() || null,
    /* ⚠️ null leaves the sort alone — chronicle_goal_save's rule, `coalesce(p_sort, sort)`. This
       said `?? 0` to match the old server, which reset a goal's place on every edit. The seed's
       goals carry sorts 1-3 deliberately, so the workbench is where that was visible at all. */
    sort: g.sort ?? was?.sort ?? 0,
    activity,
    cat: g.cat ?? null,
    est: g.est == null || g.est <= 0 ? null : Math.min(g.est, 10080),
    priority: Math.min(Math.max(g.priority ?? 0, 0), 2) as Goal['priority'],
    /**
     * ⚠️ AN AMOUNT NEEDS AN ACTIVITY THAT COUNTS ONE, which chronicle_goal_save corrects rather
     * than refuses — a goal with a nonsense pairing is still a goal somebody is writing down, so
     * it measures time instead. Both halves of the correction: no activity at all, and an
     * activity that names no metric. The second was the one a goal could be saved through, and it
     * made a goal that read 0 for ever against a source with minutes in it.
     */
    counts:
      g.counts === 'amount' &&
      db()
        .acts.find((a) => a.id === activity)
        ?.metric?.trim()
        ? 'amount'
        : 'minutes',
  })
  const i = db().goals.findIndex((x) => x.id === id)
  /* ⚠️ an edit keeps the progress and the tick, which live in their own columns and are not on
     the save path — the same division the server makes. Overwriting them here would make the
     preview's edit destroy a tick that the real one preserves. */
  if (i < 0) {
    db().goals.push(made)
    db().made[id] = Date.now()
  } else
    db().goals[i] = {
      ...made,
      progress: db().goals[i].progress,
      done: db().goals[i].done,
      /* ⚠️ and the note, for the same reason and a worse one: `saveGoal` does not send the field
         at all, so every edit used to arrive here as null and overwrite it. chronicle_goal_save
         reads null as "leave it alone" now; '' still clears. */
      note: g.note === undefined || g.note === null ? db().goals[i].note : g.note.trim() || null,
      /* ⚠️ AND WHETHER IT IS ON A PROFILE. chronicle_goal_save's update does not name the `shared`
         column at all, so the server keeps it; this rebuilt the row from NewGoal, which has no
         such field, so every edit here quietly unticked it. The ◉ beside a goal went back to ○
         on a save that changed nothing — a loss the real site does not have, which is the worst
         kind of infidelity because it looks exactly like a bug worth chasing. Sharing is turned
         on and off by chronicle_goal_share alone. */
      shared: db().goals[i].shared,
      /* ⚠️ AND THE TIER BESIDE IT. Keeping `shared` alone left the rebuilt row's `visibility` at
         private, the pair the table refuses: an edited shared goal read as unshared to anything
         that asks for the tier. */
      visibility: db().goals[i].visibility,
    }
  return { id }
}

/**
 * `chronicle_goal_days_set`, in its own words and in its own order — see the weekday draft.
 *
 * ⚠️ THE FORWARD-ONLY BOUND IS UTC'S YESTERDAY, as the server's is, not the member's: a double
 * that refused by local date would agree with the server everywhere but the hours either side of
 * midnight, which is exactly where somebody edits a schedule before bed.
 */
export const pvSetDays = (id: string, days: number, from: string): { why: string } | null => {
  if (!Number.isInteger(days) || days < 1 || days > 127) {
    return { why: 'a goal has to be for at least one day' }
  }
  const utcYesterday = new Date(Date.now() - DAY_MS).toISOString().slice(0, 10)
  if (!from || from < utcYesterday) return { why: 'a schedule change starts today or later' }
  const g = db().goals.find((x) => x.id === id && x.scope === 'day' && x.every != null)
  if (!g) return { why: 'no such repeating daily goal' }
  const row = db().days.find((x) => x.goal === id && x.from === from)
  if (row) Object.assign(row, { days, setAt: Date.now() })
  else db().days.push({ goal: id, from, days, setAt: Date.now() })
  return null
}

export const pvProgress = (id: string, progress: number, done: boolean): boolean => {
  const g = db().goals.find((x) => x.id === id)
  /* ⚠️ greatest(0, least(p, 1e9)), as chronicle_goal_progress stores it: a step below zero is 0 */
  if (g) Object.assign(g, { progress: Math.max(0, Math.min(progress, 1e9)), done })
  /* `done_at = case when p_done then coalesce(done_at, now()) else null end`, as the server says */
  if (g && done) db().doneAt[id] ??= Date.now()
  if (g && !done) delete db().doneAt[id]
  return !!g
}

const DAY_MS = 86_400_000

/**
 * `chronicle_goal_mark`, in its own words and in its own order — see the draft SQL.
 *
 * ⚠️ EVERY REFUSAL IS COPIED, because the room's behaviour on a refusal is the thing being
 * checked here. "That window has not started" is the one a person can meet, from a page left open
 * across midnight; a double that accepted it would show a tick the real site throws away.
 */
export const pvSetMark = (
  id: string,
  at: MarkAt,
  progress: number | null,
  done: boolean | null,
): { why: string } | null => {
  const g = db().goals.find((x) => x.id === id && x.every != null)
  if (!g) return { why: 'no such repeating goal' }
  const s = Date.parse(at.starts)
  const e = Date.parse(at.ends)
  if (!at.from || !Number.isFinite(s) || !Number.isFinite(e)) {
    return { why: 'that window does not make sense' }
  }
  if (s > Date.now() + 3_600_000) return { why: 'that window has not started' }
  /* chronicle_goal_marks_window_shape, which the writer reports in the same words */
  const drift = Math.abs(Date.parse(new Date(s).toISOString().slice(0, 10)) - Date.parse(at.from))
  if (!(e > s) || e > s + 367 * DAY_MS || drift > DAY_MS) {
    return { why: 'that window does not make sense' }
  }
  const clamp = (n: number) => Math.max(0, Math.min(n, 1e9))
  const m = db().marks.find((x) => x.goal === id && x.scope === g.scope && x.from === at.from)
  if (!m) {
    db().marks.push({
      goal: id,
      scope: g.scope,
      from: at.from,
      starts: at.starts,
      ends: at.ends,
      progress: clamp(progress ?? 0),
      doneAt: done ? Date.now() : null,
      setAt: Date.now(),
    })
    return null
  }
  /* null means "I am not talking about this" */
  if (progress != null) m.progress = clamp(progress)
  if (done != null) m.doneAt = done ? (m.doneAt ?? Date.now()) : null
  m.starts = at.starts
  m.ends = at.ends
  m.setAt = Date.now()
  return null
}

/** `chronicle_goal_marks_for`: the marks asked about, at each goal's current scope, and legacy. */
export const pvMarksFor = (asks: ReadonlyArray<{ id: string; from: string }>): Marked | null => {
  const out: Marked = { marks: {}, legacy: {} }
  /* the server raises past 1200 ('too many windows in one ask'), and the client turns any refusal
     into null — could not read, never "no marks", because the room writes from this answer */
  if (asks.length > 1200) return null
  for (const a of asks) {
    const g = db().goals.find((x) => x.id === a.id)
    if (!g) continue
    const m = db().marks.find((x) => x.goal === g.id && x.scope === g.scope && x.from === a.from)
    if (m) out.marks[`${g.id}@${a.from}`] = { progress: m.progress, done: m.doneAt != null }
    const was = db().doneAt[g.id]
    if (g.every != null && was != null) out.legacy[g.id] = was
  }
  return out
}

/** ⚠️ owner-scoped by construction here, the way the `owner = auth.uid()` clause does it there */
export const pvShareGoal = (id: string, on: boolean): boolean => {
  const g = db().goals.find((x) => x.id === id)
  if (!g) return false
  /**
   * ⚠️ THE TIER, AND `shared` FROM IT — what chronicle_goal_set_visibility writes (cloud.ts sends
   * friends or private) and chronicle_goals_tier_agrees pins. This set the boolean alone and left
   * `visibility` at private: a pair the table refuses, and a goal the profile's readers, which ask
   * for the tier, treated as unshared while the room showed it shared.
   */
  g.visibility = on ? 'friends' : 'private'
  g.shared = on
  return true
}

export const pvDropGoal = (id: string): boolean => {
  /* 'no such goal' is a refusal there, and false here */
  if (!db().goals.some((g) => g.id === id)) return false
  db().goals = db().goals.filter((g) => g.id !== id)
  /* `on delete cascade`, and the row's own done_at goes with the row */
  db().marks = db().marks.filter((m) => m.goal !== id)
  db().days = db().days.filter((x) => x.goal !== id)
  delete db().doneAt[id]
  delete db().made[id]
  return true
}

/**
 * What an account may hold, as the server counts it.
 *
 * ⚠️ AT MODULE SCOPE, WHICH IS WHAT "NAMED ONCE" HAS TO MEAN. These were declared inside
 * `pvImport`, so the import kept the ceilings and the two SAVE paths beside it could not even
 * see them — a constant private to one function is two constants waiting to disagree.
 *
 * `chronicle_activity_save` raises at 200 and `chronicle_goal_save` at 500. Both are counts of
 * OTHER ROWS, which is exactly why neither can be a CHECK constraint and why every write path
 * has to be taught them separately.
 */
const ACCOUNT_ACTS = 200
const ACCOUNT_GOALS = 500

export const pvSaveActivity = (
  name: string,
  cat: Activity['cat'],
  colour: string | null,
  id?: string,
  metric?: string | null,
  session?: number | null,
  shared?: boolean,
): { id: string } | { why: string } => {
  const made = id ?? mint('pv-a')
  const found = db().acts.find((x) => x.id === made)
  /**
   * ⚠️ IT CAN REFUSE NOW. `saveActivity` is typed `{ id } | { why }` and this returned `{ id }`
   * alone, so the shape of a refusal did not exist here — the same gap that let a forty-first
   * routine step look fine in the workbench. Found by comparing every cloud function that can
   * answer `{ why }` against its double; two of eleven could not.
   *
   * ⚠️ AN ID THAT IS NOT YOURS IS REFUSED, NOT CREATED. `chronicle_activity_save` updates
   * `where id = p_id and owner = auth.uid()` and raises when nothing came back; this created one
   * carrying the unknown id instead. The room never sends an id it did not read, so nothing
   * reached it — but a double that invents a row where the server refuses one is the direction
   * that hides a bug.
   */
  /**
   * ⚠️ SAID IN WORDS BEFORE THE TABLE SAYS IT IN ITS OWN, as chronicle_activity_save does since
   * `chronicle_activity_refusals` went live on 22 Nov 2026 (OPEN-DECISIONS, #144): checked straight
   * after the suspension check, so ahead of the ownership and clash checks below. Before it, the
   * live site showed the constraint's sentence — `violates check constraint
   * "chronicle_activities_name_check"` — and this double let the name through.
   */
  if (btrim(name ?? '') === '') return { why: 'an activity needs a name' }
  if (chars(btrim(name)) > 60) return { why: 'that is longer than a name — 60 characters' }
  if (metric != null && chars(btrim(metric)) > 16) {
    return { why: 'that is longer than a unit — 16 characters' }
  }
  if (id && !found) return { why: 'no such activity' }
  /**
   * ⚠️ THE NAME CLASH, in chronicle_activity_save's own words. `chronicle_activities` is
   * UNIQUE (owner, name) and the function now answers in sentences rather than letting the index
   * do it — so the double has to, or the workbench creates a second "Gym" the live site refuses,
   * which is the unfaithful-double direction that hides a bug.
   *
   * Matched exactly, like the index: the case-insensitive shortcut that the Now room had (and
   * that moved into Chronicle with it) is a client convenience which only ever picks an EXISTING
   * activity, and is a different rule on purpose.
   * `x.id !== made` is what lets an activity keep its own name through a rename.
   */
  const clash = db().acts.find((x) => x.name.trim() === name.trim() && x.id !== made)
  if (clash) {
    return clash.archived
      ? { why: `${name.trim()} is archived — bring it back in Chronicle` }
      : { why: `you already have one called ${name.trim()}` }
  }
  if (!found && db().acts.length >= ACCOUNT_ACTS) {
    return { why: 'that is 200 activities — archive one' }
  }
  if (found)
    Object.assign(found, {
      name: name.trim(),
      cat,
      /* ⚠️ null leaves the colour alone, '' clears it — chronicle_activity_save's rule. The room
         passes null here on every rename because it has no colour picker, so reading null as
         "clear it" meant a rename deleted whatever a restored file had put there. */
      colour: colour === null ? found.colour : colour.trim() || null,
      /* ⚠️ and the same rule for the metric, which sat under that comment disagreeing with it:
         `metric = case when p_metric is null then metric else … end`. The room always sends a
         string here, so this is the shape a future caller would fall into, not a live loss. */
      metric: metric == null ? found.metric : metric.trim() || null,
      /* ⚠️ the server's own words: `shared = coalesce(p_shared, shared)`. A caller that does not
         mention it is not asking for anything, and an older bundle does not mention it — so a
         double that read undefined as false would invent a loss the live site does not have. */
      shared: shared === undefined ? found.shared : shared,
      /* ⚠️ AND THE TIER MOVES WITH IT, as chronicle_tier_sync does on the server: when `shared`
         changes and `visibility` was not named, it becomes friends or Only me. This set `shared`
         alone, so an activity shared from its editor stayed Only me here and was friends on the
         live site — which hid exactly the thing the Root Bed's triage asks about (Part 4E). */
      visibility:
        shared === undefined || shared === found.shared
          ? found.visibility
          : shared
            ? 'friends'
            : 'private',
      /* ⚠️ THE SESSION IS DELIBERATELY NOT THAT RULE. null is its only way to say "clear", because
         the box is a number and `asMins('')` answers null — see the doc for why changing it needs
         the client to move first. The server agrees: `when p_session is null then null`. */
      session: sessionMins(session),
    })
  else
    db().acts.push({
      id: made,
      name: name.trim(),
      cat,
      colour: colour?.trim() || null,
      archived: false,
      shared: false,
      visibility: 'private',
      auto: false,
      metric: metric?.trim() || null,
      session: sessionMins(session),
    })
  return { id: made }
}

export const pvArchive = (id: string, archived: boolean): boolean => {
  const found = db().acts.find((x) => x.id === id)
  if (found) found.archived = archived
  return !!found
}

export const pvStop = (note: string | null): { why: string } | null => {
  const open = db().ents.find((e) => e.end == null)
  if (!open) return null
  const now = Date.now()
  /* ⚠️ under a second leaves no trace — the mis-press threshold, mirrored from chronicle_stop */
  if (now - Date.parse(open.start) < 1000) db().ents = db().ents.filter((e) => e !== open)
  else {
    open.end = new Date(now).toISOString()
    /* ⚠️ the server's own words: chronicle_stop writes the note it is handed into
       chronicle_notes now, and only onto the sitting that actually closed */
    const said = leftChars((note ?? '').trim(), 4000)
    if (said) open.notes = [...open.notes, { id: mint('pv-n'), at: open.end, body: said }]
  }
  return null
}

/** ⚠️ closes whatever was running, like chronicle_start — one open entry is a table invariant */
/**
 * ⚠️ IT REFUSES AN ARCHIVED ACTIVITY, AND THE WORDS ARE THE SERVER'S. chronicle_start checks
 * `archived_at is null` and raises 'no such activity' for both "not yours" and "put away", so
 * that the refusal cannot be used to tell those apart.
 *
 * The double used to check only that the id existed, and that is not a small infidelity: the
 * Routines list offered a ▶ on a step whose activity had been archived, which worked perfectly
 * here and would have answered "no such activity" on the live site. An unfaithful double does not
 * only invent bugs — it hides them, and this one hid a real one until the check was copied.
 */

export const pvStart = (activity: string): { why: string } | null => {
  const a = db().acts.find((x) => x.id === activity)
  if (!a || a.archived) return { why: 'no such activity' }
  /**
   * ⚠️ IT CLOSES THE OPEN SITTING ITSELF, AND DOES NOT TOUCH ITS NOTE. This called `pvStop(null)`,
   * and the two server functions differ in exactly that place:
   *
   *   chronicle_stop   set ended_at = …, note = nullif(btrim(coalesce(p_note,'')),'')
   *   chronicle_start  set ended_at = …                        ← and nothing else
   *
   * So starting something else KEEPS what you had written about the thing you were doing, and
   * this double erased it. It cost an hour: the room writes the note onto the sitting before
   * switching, precisely so a word typed on the way out is not lost, and the workbench threw it
   * away every time — which reads exactly like the feature not working. (That writer was the Now
   * room when this was written; it is `flushNote` in Timer.tsx now, and the rule is unchanged.)
   *
   * The sub-second rule stays, because both functions have it: a mis-press leaves no trace.
   */
  const open = db().ents.find((e) => e.end == null)
  if (open) {
    if (Date.now() - Date.parse(open.start) < 1000) db().ents = db().ents.filter((e) => e !== open)
    else open.end = new Date().toISOString()
  }
  db().ents.push({
    id: mint('pv-e'),
    activity,
    start: new Date().toISOString(),
    end: null,
    notes: [],
    picture: null,
    amount: null,
    quality: null,
  })
  return null
}

export const pvAddEntry = (
  activity: string,
  fromISO: string,
  toISO: string,
  note: string | null,
): { why: string } | null => {
  /**
   * ⚠️ chronicle_entry_add'S THREE CHECKS, IN ITS ORDER AND ITS WORDS. The order is part of the
   * contract: a span that is both backwards and four days long is answered about being backwards.
   *
   * ⚠️ AND NO ARCHIVED CHECK HERE, which looks like an inconsistency with pvStart and is not.
   * `chronicle_entry_add` asks only `owner = auth.uid()`, while `chronicle_start` also asks
   * `archived_at is null`. Writing down an hour you already spent on something you have since put
   * away is recording history; only STARTING a new sitting on it is refused. Copying the stricter
   * rule across would have invented a refusal the server does not make.
   */
  if (!toISO || !fromISO || Date.parse(toISO) <= Date.parse(fromISO))
    return { why: 'that span ends before it starts' }
  /* a sitting is a sitting and not a holiday — the server's bound is 24 hours */
  if (Date.parse(toISO) - Date.parse(fromISO) > 86_400_000)
    return { why: 'that is more than a day' }
  /**
   * ⚠️ AND NOT IN THE FUTURE — the start, not the end, the same check chronicle_running_fix has
   * always made. Two doors wrote a sitting nobody had sat: ⏱ Fill a gap, and ✓ on tomorrow's
   * plan, which goes through chronicle_plan_did straight into this function.
   *
   * ⚠️ LAST OF THE THREE, so that nothing already refused changes its answer — a span that is
   * both in the future and longer than a day is still answered about its length.
   */
  if (Date.parse(fromISO) > Date.now()) return { why: 'that is in the future' }
  if (!db().acts.some((x) => x.id === activity)) return { why: 'no such activity' }
  db().ents.push({
    id: mint('pv-e'),
    activity,
    /* ⚠️ chronicle_entry_add puts the note a caller hands it into chronicle_notes now, so an
       older bundle still records one — it just lands where notes live */
    /* ⚠️ STAMPED NOW, the column's default: chronicle_entry_add names no `at` for the note, so a
       note added with a past sitting says when it was written, not when the sitting ended */
    notes: note?.trim()
      ? [{ id: mint('pv-n'), at: new Date().toISOString(), body: leftChars(note.trim(), 4000) }]
      : [],
    start: fromISO,
    end: toISO,
    picture: null,
    amount: null,
    quality: null,
  })
  return null
}

export const pvDropEntry = (id: string): boolean => {
  /* 'no such entry' is a refusal there, and false here */
  if (!db().ents.some((e) => e.id === id)) return false
  db().ents = db().ents.filter((e) => e.id !== id)
  /* `on delete cascade`: the sitting takes what it counted with it */
  db().sets = db().sets.filter((x) => x.entry !== id)
  return true
}

export const pvEditEntry = (
  id: string,
  fromISO: string,
  toISO: string,
  /**
   * ⚠️ TAKEN AND IGNORED, WHICH IS chronicle_entry_edit's OWN BEHAVIOUR NOW. The signature stays
   * because a browser that loaded the site an hour ago still sends one; what changed is that
   * there is no longer a column for it to land in, and a journal entry is edited through
   * `pvNoteEdit`. An edit that silently appended would turn pressing Save twice into two copies.
   */
  _note: string | null,
  activity?: string | null,
): { why: string } | null => {
  const e = db().ents.find((x) => x.id === id)
  /**
   * ⚠️ THE SPAN IS JUDGED BEFORE THE ENTRY IS LOOKED FOR, because that is the order
   * chronicle_entry_edit judges them in — its `if not found` comes after the update, so a bad
   * span against an id that is not there is answered about the SPAN. The double used to answer
   * 'that entry is gone' first, and in its own words rather than the server's.
   */
  if (!fromISO || !toISO) return { why: 'both ends, please' }
  if (Date.parse(toISO) <= Date.parse(fromISO)) return { why: 'that span ends before it starts' }
  if (Date.parse(toISO) - Date.parse(fromISO) > 86_400_000)
    return { why: 'that is more than a day' }
  /* ⚠️ the same rule pvAddEntry keeps, because a rule only one of them keeps is one you get
     around by adding a legal sitting and then editing it forward */
  if (Date.parse(fromISO) > Date.now()) return { why: 'that is in the future' }
  /**
   * ⚠️ NULL LEAVES IT WHERE IT IS, and a named activity has to be one of yours — the same two
   * rules chronicle_entry_edit keeps. The second one matters more than it looks: the server
   * checks it because a foreign key would happily accept somebody else's activity, which would
   * leave you holding a row that points into another person's list and puts your minutes in
   * their totals. A double that accepted any uuid would make that look fine here.
   */
  if (activity != null && !db().acts.some((a) => a.id === activity))
    return { why: 'that is not one of your activities' }
  if (!e) return { why: 'no such entry' }
  /* ⚠️ null leaves the note alone, '' clears it — chronicle_entry_edit's rule, and the reason a
     caller that forgets this argument can no longer destroy what somebody wrote */
  Object.assign(e, {
    start: fromISO,
    end: toISO,
    /* ⚠️ THE EDITOR IGNORES IT, which is chronicle_entry_edit's own behaviour now. A journal
       entry is changed through pvNoteEdit; an edit that silently appended would turn pressing
       Save twice into two copies of the same sentence. */
    activity: activity ?? e.activity,
  })
  return null
}

/**
 * Correcting the one open sitting, the way `chronicle_running_fix` does it.
 *
 * ⚠️ IT KEEPS ALL FOUR OF THAT FUNCTION'S RULES, and three of them are refusals rather than
 * behaviour: there has to be something running, a start cannot be in the future or more than a
 * day ago, and an activity has to be one of yours. A double that accepted any of those would make
 * the room look as though it worked and leave the server to say no.
 */
export const pvFixRunning = (
  fromISO: string | null,
  activity: string | null,
): { why: string } | null => {
  const e = db().ents.find((x) => x.end == null)
  if (!e) return { why: 'nothing is running' }
  if (fromISO != null) {
    const when = Date.parse(fromISO)
    if (when > Date.now()) return { why: 'that is in the future' }
    if (Date.now() - when > 24 * 3_600_000) return { why: 'that is more than a day ago' }
  }
  if (activity != null && !db().acts.some((a) => a.id === activity))
    return { why: 'that is not one of your activities' }
  /* ⚠️ null leaves each one alone — the rule every save path in this module keeps */
  Object.assign(e, { start: fromISO ?? e.start, activity: activity ?? e.activity })
  return null
}

/* ── sets, in the sets draft's own words and order ─────────────────────────────────────── */

/** every local day on Earth is within one of UTC's — the writer's bound, in the writer's terms */
const nearStart = (day: string, startISO: string): boolean =>
  Math.abs(Date.parse(day + 'T00:00:00Z') - Date.parse(startISO.slice(0, 10) + 'T00:00:00Z')) <=
  86_400_000

const utcDay = (ms: number): string => new Date(ms).toISOString().slice(0, 10)

/** `chronicle_link_ok`: your person, its exercise, your activity, and units that normalise and agree */
const linkOk = (person: string | null, exercise: string, activity: string | null): boolean => {
  const ex = person ? db().circuit[person]?.find((x) => x.id === exercise) : undefined
  const act = activity ? db().acts.find((a) => a.id === activity) : undefined
  return !!ex && !!act && fit(ex.unit, act.metric).ok
}

const linkFor = (person: string | null, exercise: string): PvLink | undefined =>
  db().links.find((l) => l.person === person && l.exercise === exercise)

/** what a sitting's counted sets hold — the floor its count is held to */
const countedOf = (entry: string): number =>
  db().sets.reduce((n, x) => (x.entry === entry && x.counted ? n + x.value : n), 0)

/** a move between units takes the counted sets back out, and uncounts them */
const uncountIfUnitChanged = (entry: string, wasUnit: string | null) => {
  const e = db().ents.find((x) => x.id === entry)
  const now = unitOf(db().acts.find((a) => a.id === e?.activity)?.metric)
  if (!e || now === wasUnit) return
  const back = countedOf(entry)
  e.amount = asNumeric(Math.max(0, (e.amount ?? 0) - back)) || null
  for (const x of db().sets) if (x.entry === entry && x.counted) x.counted = false
}

const unitOfEntry = (entry: string): string | null =>
  unitOf(db().acts.find((a) => a.id === db().ents.find((x) => x.id === entry)?.activity)?.metric)

/**
 * `chronicle_set_add`. ⚠️ THE NAME COMES FROM THE PERSON'S OWN LIST, never from the caller (§15b),
 * and the person and the sitting are checked by hand — the server's function cannot lean on
 * circuit_people's policies, so neither does this.
 */
export const pvSetAdd = (
  person: string,
  exercise: string,
  value: number,
  day: string,
  entry: string | null = null,
): { id: string } | { why: string } => {
  if (!(value > 0) || value > 1e9) return { why: 'that is not a number of anything' }
  const list = db().circuit[person]
  if (!list) return { why: 'no such person of yours' }
  const ex = list.find((x) => x.id === exercise)
  if (!ex || !ex.name.trim()) return { why: 'no such exercise' }
  if (entry != null) {
    const e = db().ents.find((x) => x.id === entry)
    if (!e) return { why: 'no such session' }
    if (!day || !nearStart(day, e.start)) {
      return { why: 'that is not the day that session starts on' }
    }
  } else if (!day || day > utcDay(Date.now() + 86_400_000)) {
    return { why: 'that day has not come yet' }
  }
  /* ⚠️ COUNTED ONLY WITH A SITTING, A LINK TO ITS ACTIVITY, AND UNITS THAT STILL AGREE — and then
     written through to its amount, as chronicle_set_add does in the same statement */
  const sit = entry != null ? db().ents.find((x) => x.id === entry) : undefined
  const counted =
    !!sit &&
    linkFor(person, exercise)?.activity === sit.activity &&
    linkOk(person, exercise, sit.activity)
  const id = mint('pv-s')
  const now = Date.now()
  db().sets.push({
    id,
    person,
    exercise,
    name: ex.name.trim().slice(0, 200),
    entry,
    on: day,
    value,
    created: now,
    updated: now,
    counted,
  })
  if (counted && sit) sit.amount = asNumeric(Math.min((sit.amount ?? 0) + value, 1e9))
  return { id }
}

/** `chronicle_set_drop`: gone, and exactly what it added to its sitting with it */
export const pvSetDrop = (id: string): { why: string } | null => {
  const x = db().sets.find((y) => y.id === id)
  if (!x) return { why: 'no such set' }
  const sit = x.counted ? db().ents.find((e) => e.id === x.entry) : undefined
  if (sit) sit.amount = asNumeric(Math.max(0, (sit.amount ?? 0) - x.value)) || null
  db().sets = db().sets.filter((y) => y.id !== id)
  return null
}

/** `chronicle_my_exercises`: every exercise on your own people, its units, and its link */
export const pvMyExercises = (): MyExercise[] =>
  Object.entries(db().circuit).flatMap(([person, list]) =>
    list.map((x) => {
      const l = linkFor(person, x.id)
      return {
        person,
        exercise: x.id,
        name: x.name,
        unit: x.unit ?? '',
        canon: unitOf(x.unit),
        activity: l?.activity ?? null,
        ok: l ? linkOk(person, x.id, l.activity) : null,
      }
    }),
  )

/** `chronicle_exercise_link`, in its own order and its own three refusals */
export const pvLinkExercise = (
  person: string,
  exercise: string,
  activity: string | null,
): { why: string } | null => {
  const list = db().circuit[person]
  if (!list) return { why: 'no such person of yours' }
  const ex = list.find((x) => x.id === exercise)
  if (!ex) return { why: 'no such exercise' }
  if (activity == null) {
    db().links = db().links.filter((l) => !(l.person === person && l.exercise === exercise))
    return null
  }
  const act = db().acts.find((a) => a.id === activity && !a.archived)
  if (!act) return { why: 'that is not one of your activities' }
  const why = fitText(fit(ex.unit, act.metric))
  if (why) return { why }
  db().links = db().links.filter((l) => !(l.person === person && l.exercise === exercise))
  db().links.push({ person, exercise, activity, created: Date.now() })
  return null
}

/**
 * The Circuit's side of the double: a person of YOURS with these exercises — what
 * `circuit_people` holds for an account-linked person. ⚠️ A SEAM FOR TESTS, because the double has
 * no Circuit of its own; replacing a list is how a rename or a deletion in the grid is shown.
 */
export const pvGiveCircuit = (person: string, exercises: PvExercise[]) => {
  db().circuit[person] = exercises.map((x) => ({ ...x }))
}

/** A day typed into the Circuit grid for one of YOUR people — the other half of the same seam. */
export const pvGiveCircuitLog = (
  person: string,
  date: string,
  entries: Array<{ eid: string; val: number }>,
) => {
  db().circuitLogs.push({
    id: mint('pv-cl'),
    person,
    date,
    entries: entries.map((x) => ({ ...x })),
  })
}

/** `chronicle_sets_between`: yours, half-open, with today's name looked up BY ID */
export const pvSetsBetween = (from: string, to: string): ChronSet[] | null =>
  /* chronicle_sets_between's own two refusals, on DATES: to before from, or over 400 days — as
     the null cloud.ts turns a refusal into, never the empty list, which would be "no sets" */
  !(to >= from) || Date.parse(to) - Date.parse(from) > RANGE_MS
    ? null
    : db()
        .sets.filter((x) => x.on >= from && x.on < to)
        .sort(
          (a, b) => a.on.localeCompare(b.on) || a.created - b.created || a.id.localeCompare(b.id),
        )
        .map((x) => ({
          id: x.id,
          entry: x.entry,
          person: x.person,
          exercise: x.exercise,
          name: x.name,
          now: (x.person && db().circuit[x.person]?.find((e) => e.id === x.exercise)?.name) || null,
          on: x.on,
          value: x.value,
          counted: x.counted,
        }))

/**
 * `chronicle_entry_edit_day`: the day is judged FIRST, then the sitting is edited by its own
 * rules, then its sets follow — and a refusal anywhere leaves both as they were, which the server
 * gets from being one transaction and this gets from mutating last.
 */
export const pvEditEntryDay = (
  id: string,
  fromISO: string,
  toISO: string,
  activity: string | null,
  day: string,
): { why: string } | null => {
  if (fromISO && (!day || !nearStart(day, fromISO))) {
    return { why: 'that is not the day that session starts on' }
  }
  const was = unitOfEntry(id)
  const no = pvEditEntry(id, fromISO, toISO, null, activity)
  if (no) return no
  for (const x of db().sets) {
    if (x.entry === id && x.on !== day) Object.assign(x, { on: day, updated: Date.now() })
  }
  uncountIfUnitChanged(id, was)
  return null
}

/** `chronicle_running_fix_day`, the same for the sitting still running */
export const pvFixRunningDay = (
  fromISO: string | null,
  activity: string | null,
  day: string,
): { why: string } | null => {
  const e = db().ents.find((x) => x.end == null)
  if (e && (!day || !nearStart(day, fromISO ?? e.start))) {
    return { why: 'that is not the day that session starts on' }
  }
  const was = e ? unitOfEntry(e.id) : null
  const no = pvFixRunning(fromISO, activity)
  if (no || !e) return no
  for (const x of db().sets) {
    if (x.entry === e.id && x.on !== day) Object.assign(x, { on: day, updated: Date.now() })
  }
  uncountIfUnitChanged(e.id, was)
  return null
}

export const pvAmount = (id: string, amount: number | null): boolean => {
  /* ⚠️ NOT BELOW ITS COUNTED SETS — chronicle_entry_amount's refusal, which a boolean cannot word.
     A negative meets that floor as 0, `greatest(coalesce(p_amount, 0), 0)`, since OPEN-DECISIONS
     21b went live on 22 Nov 2026: with nothing counted it passes, and with sets counted it is
     refused like a blank is. Before it, -4 was refused even with nothing counted. */
  if (Math.max(amount ?? 0, 0) < countedOf(id)) return false
  const e = db().ents.find((x) => x.id === id)
  /* `case when p_amount is null or p_amount < 0 then null else least(p_amount, 1e9) end` */
  if (e) e.amount = amount == null || amount < 0 ? null : Math.min(amount, 1e9)
  return !!e
}

/* ⚠️ 1 TO 5, as chronicle_entry_quality insists; null is "no opinion" and goes through. Nothing in
   the room can send a 6, which is the reason to refuse one here rather than a reason not to: a
   bound only the UI keeps is a bound that goes the day somebody builds a second way in. */
export const pvQuality = (id: string, quality: number | null): boolean => {
  if (quality != null && (quality < 1 || quality > 5)) return false
  const e = db().ents.find((x) => x.id === id)
  if (e) e.quality = quality
  return !!e
}

/** ⚠️ the OVERLAP, as chronicle_moods does — a rating is a property of the minutes, not of the
    session, so an hour either side of midnight is rated time on both days */
export const pvMoods = (fromISO: string, toISO: string): Moods => {
  if (offRange(fromISO, toISO)) return {}
  const from = Date.parse(fromISO)
  const to = Date.parse(toISO)
  const now = Date.now()
  const out: Moods = {}
  for (const e of db().ents) {
    const ms = overlapMs(e, from, to, now)
    if (ms <= 0) continue
    const k = e.quality == null ? 'none' : String(e.quality)
    out[k] = (out[k] ?? 0) + ms / 60_000
  }
  return out
}

/**
 * A stretch of time in a room, as `chronicle_visit` records it.
 *
 * ⚠️ THE THREE RULES THAT FUNCTION KEEPS, and all three matter to what the room shows:
 *  - the seconds are clamped to between 30 and 600, so one report can never claim more than ten
 *    minutes however long the caller thought it was;
 *  - the activity is found or made, named after the room and marked `auto`, which is what makes
 *    "Paint 4h" visibly a room that was open rather than four hours of painting;
 *  - a finished entry for it that ended under THREE MINUTES ago is EXTENDED rather than added to,
 *    which is why the beat is two minutes and why the client restarts its stretch after each one.
 */
export const pvVisit = (room: string, secs: number): void => {
  const name = room.trim()
  if (!name || name.length > 40) return
  const span = Math.min(Math.max(Math.round(secs) || 0, 30), 600)
  const now = Date.now()
  let act = db().acts.find((a) => a.auto && a.name === name)
  /**
   * ⚠️ FOUND EVEN WHEN ARCHIVED, AND THEN NOTHING IS RECORDED. Looking past an archived one would
   * make a SECOND activity of the same name on the next visit. And archiving is the only control
   * anybody has over this activity — nobody created it, the room did — so it has to mean
   * something: minutes used to keep arriving against something you had put away, every day, with
   * no way to stop them. Bring it back and recording resumes.
   */
  if (act?.archived) return
  if (!act) {
    act = {
      id: mint('pv-a'),
      name,
      cat: 'free',
      shared: false,
      visibility: 'private',
      colour: null,
      archived: false,
      auto: true,
      metric: null,
      session: null,
    }
    db().acts.push(act)
  }
  /**
   * ⚠️ AND A SITTING THAT HAS RUN A DAY IS LEFT ALONE, so the next beat begins a fresh one.
   * Extending on a three-minute gap is what makes a visit a sitting rather than a thousand
   * scraps, and it had no ceiling: a tab left visible on a desk grows ONE row for as long as it
   * is open. Measured against the live function before the fix — 23h59m30s went to 24h00m30s in
   * a single row.
   *
   * ⚠️ THE BOUND IS ON A SPAN SOMEBODY ASSERTS, NEVER ON ONE THE CLOCK MEASURED. Ten functions
   * write to chronicle_entries, and the day rule belongs to the three that are TOLD a span —
   * entry_add, entry_edit and import — plus this one, which synthesises its own. The two that
   * MEASURE one cannot keep it and must not: chronicle_start and chronicle_stop close a timer
   * with `ended_at = clock_timestamp()`, so a timer left running for thirty hours genuinely is a
   * thirty-hour sitting, and refusing it would throw away what somebody actually did.
   */
  const recent = db()
    .ents.filter(
      (e) =>
        e.activity === act.id &&
        e.end != null &&
        now - Date.parse(e.end) < 180_000 &&
        now - Date.parse(e.start) < 86_400_000,
    )
    .sort((a, b) => Date.parse(b.end!) - Date.parse(a.end!))[0]
  if (recent) recent.end = new Date(now).toISOString()
  else
    db().ents.push({
      id: mint('pv-e'),
      activity: act.id,
      picture: null,
      start: new Date(now - span * 1000).toISOString(),
      end: new Date(now).toISOString(),
      notes: [],
      amount: null,
      quality: null,
    })
}

/**
 * The whole account as one document, the way `chronicle_export` builds it.
 *
 * ⚠️ IT MIRRORS THE SERVER'S FIELD NAMES, NOT THIS MODULE'S. The double stores the shapes the
 * room reads — `start`, `end`, `cat` — while the file carries the column names, `started_at`,
 * `ended_at`, `archived_at`. A double that exported its own vocabulary would make the harness
 * agree with a file nobody will ever receive.
 *
 * ⚠️ AND EVERY LIST IS ORDERED, for the same reason the function orders them: two exports of
 * unchanged data should be the same bytes.
 */
export const pvExport = (): Record<string, unknown> => ({
  kind: 'chronicle',
  version: 1,
  at: new Date().toISOString(),
  activities: [...db().acts]
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((a) => ({
      id: a.id,
      name: a.name,
      cat: a.cat,
      colour: a.colour,
      /* the double keeps a boolean where the table keeps the moment it happened */
      archived_at: a.archived ? EPOCH : null,
      created_at: EPOCH,
      auto: a.auto,
      metric: a.metric,
      session_mins: a.session,
      shared: a.shared,
    })),
  entries: [...db().ents]
    .sort((x, y) => Date.parse(x.start) - Date.parse(y.start) || x.id.localeCompare(y.id))
    .map((e) => ({
      id: e.id,
      activity: e.activity,
      started_at: e.start,
      ended_at: e.end,
      /* ⚠️ `at` and `body`, with no id — the server's export writes exactly that, because an id
         is this account's and a file is not. Carrying one would invite the import to trust it. */
      notes: e.notes.map((n) => ({ at: n.at, body: n.body })),
      amount: e.amount,
      quality: e.quality,
      created_at: e.start,
    })),
  sets: [...db().sets]
    .sort((a, b) => a.on.localeCompare(b.on) || a.created - b.created || a.id.localeCompare(b.id))
    .map((x) => ({
      id: x.id,
      person: x.person,
      exercise: x.exercise,
      name: x.name,
      entry: x.entry,
      on_day: x.on,
      value: x.value,
      counted: x.counted,
      created_at: new Date(x.created).toISOString(),
      updated_at: new Date(x.updated).toISOString(),
    })),
  goals: [...db().goals]
    .sort((a, b) => a.sort - b.sort || a.id.localeCompare(b.id))
    .map((g) => ({
      id: g.id,
      title: g.title,
      scope: g.scope,
      anchor: g.anchor,
      repeat_every: g.every,
      target: g.target,
      unit: g.unit,
      progress: g.progress,
      /* `done` is a boolean here and a moment there, the same as `archived` above */
      done_at: g.done ? new Date(db().doneAt[g.id] ?? 0).toISOString() : null,
      note: g.note,
      sort: g.sort,
      activity: g.activity,
      cat: g.cat,
      counts: g.counts,
      est_mins: g.est,
      priority: g.priority,
      /* ⚠️ THE REAL MOMENT, not EPOCH: the import keeps it, and it is the day the goal began
         asking, so a restore that lost it would put back a goal that had asked about nothing */
      created_at: new Date(db().made[g.id] ?? 0).toISOString(),
      updated_at: EPOCH,
      days: db()
        .days.filter((x) => x.goal === g.id)
        .sort((a, b) => a.from.localeCompare(b.from))
        .map((x) => ({ from: x.from, days: x.days, set_at: new Date(x.setAt).toISOString() })),
      marks: db()
        .marks.filter((m) => m.goal === g.id)
        .sort((a, b) => a.scope.localeCompare(b.scope) || a.from.localeCompare(b.from))
        .map((m) => ({
          scope: m.scope,
          from: m.from,
          starts_at: m.starts,
          ends_at: m.ends,
          progress: m.progress,
          done_at: m.doneAt == null ? null : new Date(m.doneAt).toISOString(),
          set_at: new Date(m.setAt).toISOString(),
        })),
    })),
  /* before routines, where chronicle_export puts them */
  exercise_links: [...db().links]
    .sort((a, b) => a.person.localeCompare(b.person) || a.exercise.localeCompare(b.exercise))
    .map((l) => ({
      person: l.person,
      exercise: l.exercise,
      activity: l.activity,
      created_at: new Date(l.created).toISOString(),
    })),
  routines: [...db().routines]
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((r) => ({
      id: r.id,
      name: r.name,
      steps: r.steps,
      created_at: EPOCH,
      updated_at: EPOCH,
    })),
  /* no id, like a sitting's notes: an id is this account's and a file is not */
  day_notes: [...db().dayNotes]
    .sort(
      (a, b) => a.on.localeCompare(b.on) || a.at.localeCompare(b.at) || a.id.localeCompare(b.id),
    )
    .map((n) => ({ on_day: n.on, at: n.at, body: n.body })),
  plans: [...db().plans]
    .sort((a, b) => Date.parse(a.start) - Date.parse(b.start) || a.id.localeCompare(b.id))
    .map((p) => ({
      id: p.id,
      activity: p.activity,
      starts_at: p.start,
      ends_at: p.end,
      note: p.note,
      created_at: p.start,
    })),
})

/**
 * Putting a file back, the way `chronicle_import` does it.
 *
 * ⚠️ WHAT THIS MIRRORS IS THE RULES, NOT THE TABLE. Add-only by id, the file's own `owner` ignored
 * because there isn't one, an activity reference that resolves to nothing dropped rather than
 * stored, activities inserted before anything that points at them, and a refusal for a file that
 * is not one of ours. What it CANNOT mirror is the check constraints — a goal's unit accompanying
 * its target, a category being one of three words — because those live in the table and copying
 * them here would be a second set of rules that drifts from it. The one exception is the pair the
 * room can produce by itself and would otherwise look broken about: a sitting that ends before it
 * starts, and a second sitting left running when the table allows exactly one.
 */
export const pvImport = (doc: unknown): Putback | { why: string } => {
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) return { why: 'not a chronicle file' }
  const d = doc as Record<string, unknown>
  if (d.kind !== 'chronicle') return { why: 'not a chronicle file' }
  if (Number(d.version ?? 0) > 1) return { why: 'that file is from a newer version' }

  const list = (k: string): Array<Record<string, unknown>> =>
    Array.isArray(d[k]) ? (d[k] as Array<Record<string, unknown>>) : []
  /* ⚠️ THE MARKS AND THE SCHEDULES RIDE INSIDE THE GOALS, and the server's outer wall counts
     them too — a file of one goal carrying a million schedule rows is not a file of one row */
  const inside = (k: string) =>
    list('goals').reduce((n, g) => n + (Array.isArray(g[k]) ? (g[k] as unknown[]).length : 0), 0)
  const total =
    ['activities', 'entries', 'sets', 'goals', 'routines', 'plans', 'day_notes'].reduce(
      (n, k) => n + list(k).length,
      0,
    ) +
    inside('marks') +
    inside('days')
  if (total > 50_000) return { why: 'that file is too big to put back in one go' }

  const out: Putback = {
    activities: 0,
    entries: 0,
    goals: 0,
    routines: 0,
    plans: 0,
    marks: 0,
    schedules: 0,
    notes: 0,
    sets: 0,
    links: 0,
    branches: 0,
    held: 0,
    skipped: 0,
  }
  /** the goals THIS import created — the only ones a schedule may arrive with */
  const fresh = new Set<string>()
  /** the sittings THIS import created — the only ones whose count holds what the file's sets say */
  const freshEntries = new Set<string>()
  /**
   * What an account may hold, as the server counts it.
   *
   * ⚠️ NAMED RATHER THAN TYPED IN TWICE. `chronicle_activity_save` raises at 200 and
   * `chronicle_goal_save` at 500, and both are counts of other rows, which is exactly why neither
   * can be a CHECK constraint and why the import had to be taught them separately.
   */

  const str = (v: unknown): string | null => (typeof v === 'string' && v ? v : null)
  const numOr = (v: unknown, fallback: number): number =>
    typeof v === 'number' ? v : typeof v === 'string' && v !== '' ? Number(v) : fallback

  /* activities first, so everything below can be checked against them */
  for (const a of list('activities')) {
    const id = str(a.id)
    /**
     * ⚠️ THE CEILINGS THE SERVER KEEPS, kept here too — see ACCOUNT_ACTS and ACCOUNT_GOALS.
     * Neither is a CHECK, because both count other rows and a constraint cannot; so each lived
     * in one save function and the import was the way round it. A double that lets a file in
     * that the live room refuses is the "unfaithful double" trap in the direction that HIDES a
     * bug: the workbench would have shown two hundred and five activities going in happily.
     */
    if (!id || db().acts.length >= ACCOUNT_ACTS || db().acts.some((x) => x.id === id)) {
      out.skipped++
      continue
    }
    db().acts.push({
      id,
      name: String(a.name ?? ''),
      cat: (a.cat === 'locked' || a.cat === 'life' ? a.cat : 'free') as Activity['cat'],
      colour: str(a.colour),
      /* ⚠️ THE SERVER'S OWN READING, which is `chronicle_tier_from_file`: a file carrying a
         `visibility` lets the tier decide, an older file carrying only `shared` lets the boolean
         decide, and an unrecognised value falls back to the boolean rather than refusing the
         row. Clamped at `friends` because the chronicle tables cap there. The two fields are
         then kept in step the way the trigger keeps them, so the double cannot hold a row the
         table would refuse. A file's `certain` LIST is not restored here, and cannot be: the
         harness has no friendships to check a username against. */
      ...(() => {
        const vis =
          a.visibility === 'private' || a.visibility === 'certain' || a.visibility === 'friends'
            ? a.visibility
            : a.visibility === 'members' || a.visibility === 'public'
              ? ('friends' as const)
              : a.shared === true
                ? ('friends' as const)
                : ('private' as const)
        return { visibility: vis, shared: vis === 'friends' }
      })(),
      archived: a.archived_at != null,
      auto: a.auto === true,
      metric: str(a.metric),
      session: a.session_mins == null ? null : numOr(a.session_mins, 0) || null,
    })
    out.activities++
  }

  for (const r of list('routines')) {
    const id = str(r.id)
    if (!id || db().routines.some((x) => x.id === id)) {
      out.skipped++
      continue
    }
    db().routines.push({
      id,
      name: String(r.name ?? ''),
      steps: Array.isArray(r.steps) ? (r.steps as Routine['steps']) : [],
    })
    out.routines++
  }

  const ours = (activity: unknown): string | null => {
    const id = str(activity)
    return id && db().acts.some((x) => x.id === id) ? id : null
  }

  for (const e of list('entries')) {
    const id = str(e.id)
    const act = ours(e.activity)
    const start = str(e.started_at)
    const end = str(e.ended_at)
    /* ⚠️ the two the table would refuse and the room can produce: a span that runs backwards, and
       a second sitting still running where exactly one is allowed */
    const backwards = start != null && end != null && Date.parse(end) <= Date.parse(start)
    const secondOpen = end == null && db().ents.some((x) => x.end == null)
    /**
     * ⚠️ AND THE TWO THE TABLE CANNOT HOLD. "No longer than a day" and "not in the future" live in
     * chronicle_entry_add and chronicle_entry_edit rather than in a constraint — the future one
     * cannot be immutable, and a 24-hour constraint would make chronicle_stop fail to close a
     * timer somebody left running over a weekend. So a file was the third write path that kept
     * neither, and chronicle_import restates them in its own loop. This matches it.
     *
     * ⚠️ A RUNNING ENTRY HAS NO END and so has no length yet, which is why `tooLong` asks for one.
     */
    const tooLong = start != null && end != null && Date.parse(end) - Date.parse(start) > 86_400_000
    const notYet = start != null && Date.parse(start) > Date.now()
    if (
      !id ||
      !act ||
      !start ||
      backwards ||
      secondOpen ||
      tooLong ||
      notYet ||
      db().ents.some((x) => x.id === id)
    ) {
      out.skipped++
      continue
    }
    db().ents.push({
      id,
      activity: act,
      /* ⚠️ a picture id from a file belongs to the account that took it — chronicle_import keeps
         one only when the row exists and is the importer's, and the double has no way to own
         somebody else's, so a restored sitting arrives without one */
      picture: null,
      start,
      end,
      /* ⚠️ A FILE FROM BEFORE THE JOURNAL still carries `note`, and dropping the column must not
         mean dropping what is in those backups — chronicle_import turns it into the sitting's
         first journal entry, and so does this. */
      /* ⚠️ ONLY ON THE ROWS THAT WENT IN — the push above is skipped for an entry the store
         already holds, so a note can never be hung on the copy that was already there. The
         server says the same thing with `if found then`. A file with no `notes` key is an older
         file and reads as none. */
      notes: [
        ...(String(e.note ?? '').trim()
          ? [
              {
                id: mint('pv-n'),
                at: String(e.ended_at ?? e.started_at ?? new Date().toISOString()),
                body: String(e.note).trim().slice(0, 4000),
              },
            ]
          : []),
        ...(Array.isArray(e.notes) ? (e.notes as Array<Record<string, unknown>>) : []),
      ]
        .map((n) => ({
          id: mint('pv-n'),
          at: String(n.at ?? new Date().toISOString()),
          body: String(n.body ?? '').trim(),
        }))
        .filter((n) => n.body !== '' && n.body.length <= 4000),
      amount: e.amount == null ? null : numOr(e.amount, 0),
      quality: e.quality == null ? null : numOr(e.quality, 0),
    })
    freshEntries.add(id)
    out.entries++
  }

  /**
   * The sets, after the sittings they hang off, as `chronicle_import` puts them back: a sitting
   * that is yours or none, a number of something, a day that has come, a name — and add, never
   * replace. ⚠️ A PERSON THAT IS NOT YOURS HERE BECOMES NONE, and the set keeps its exercise id and
   * its name: it is never re-attached to an exercise by matching names (§15b).
   */
  for (const x of list('sets')) {
    const id = str(x.id)
    const exercise = str(x.exercise)
    const name = typeof x.name === 'string' ? x.name.trim() : ''
    const on = str(x.on_day)
    const value = numOr(x.value, 0)
    const entry = str(x.entry)
    if (
      !id ||
      !exercise ||
      !name ||
      !on ||
      on > new Date(Date.now() + 86_400_000).toISOString().slice(0, 10) ||
      !(value > 0) ||
      value > 1e9 ||
      (entry != null && !db().ents.some((e) => e.id === entry)) ||
      /* ⚠️ A COUNTED SET ONLY COMES BACK WITH ITS SITTING: ✕ takes its value out of the count,
         so a sitting that is still here no longer holds it, and the next ✕ would take it twice */
      (entry != null && x.counted === true && !freshEntries.has(entry)) ||
      db().sets.some((y) => y.id === id)
    ) {
      out.skipped++
      continue
    }
    const person = str(x.person)
    const created = Date.parse(String(x.created_at ?? ''))
    const updated = Date.parse(String(x.updated_at ?? ''))
    db().sets.push({
      /* counted only WITH a sitting: the file's amount already holds it */
      counted: entry != null && x.counted === true,
      id,
      person: person && db().circuit[person] ? person : null,
      exercise,
      name: name.slice(0, 200),
      entry,
      on,
      value,
      created: Number.isFinite(created) ? created : Date.now(),
      updated: Number.isFinite(updated) ? updated : Date.now(),
    })
    out.sets++
  }

  for (const g of list('goals')) {
    const id = str(g.id)
    if (
      !id ||
      db().goals.length >= ACCOUNT_GOALS ||
      db().goals.some((x) => x.id === id) ||
      (g.activity != null && !ours(g.activity))
    ) {
      out.skipped++
      continue
    }
    db().goals.push({
      id,
      title: String(g.title ?? ''),
      scope: String(g.scope ?? 'day') as Goal['scope'],
      anchor: str(g.anchor),
      every: g.repeat_every == null ? null : numOr(g.repeat_every, 0) || null,
      target: g.target == null ? null : numOr(g.target, 0),
      unit: str(g.unit),
      /* ⚠️ THIS USED TO SAY "an imported goal is NOT shared, whatever the file says —
         chronicle_import does not carry the column", AND THAT STOPPED BEING TRUE IN A DIFFERENT
         FILE. The server carries `shared` and `visibility` on a restored goal now (it was a
         setting silently lost on every put-back, fixed 3 Nov), so the double was pinning a field
         the real room restores — an unfaithful double in the direction that HIDES a bug, where
         nothing looks wrong. Same reading as the activities above: the server's
         `chronicle_tier_from_file`. */
      ...(() => {
        const vis =
          g.visibility === 'private' || g.visibility === 'certain' || g.visibility === 'friends'
            ? g.visibility
            : g.visibility === 'members' || g.visibility === 'public'
              ? ('friends' as const)
              : g.shared === true
                ? ('friends' as const)
                : ('private' as const)
        return { visibility: vis, shared: vis === 'friends' }
      })(),
      progress: numOr(g.progress, 0),
      done: g.done_at != null,
      note: str(g.note),
      sort: numOr(g.sort, 0),
      activity: ours(g.activity),
      cat: (g.cat === 'locked' || g.cat === 'free' || g.cat === 'life'
        ? g.cat
        : null) as Goal['cat'],
      /**
       * ⚠️ AN AMOUNT NEEDS AN ACTIVITY THAT COUNTS ONE, and the table knows only half of that.
       * `chronicle_goal_amount_needs_one_activity` says counts='amount' needs AN activity; it
       * cannot say the activity must name a metric, and that half lives in chronicle_goal_save.
       * A file is the second way in and kept only the table's half, so ⬆ Put one back could
       * restore a goal counting a quantity its source never records — one that reads 0 for ever
       * with the minutes sitting in the totals above it.
       *
       * ⚠️ CORRECTED, NOT REFUSED, which is what the save path does with the same pairing: the
       * goal is still a goal somebody wrote down, it just measures time instead.
       */
      counts:
        g.counts === 'amount' &&
        db()
          .acts.find((a) => a.id === ours(g.activity))
          ?.metric?.trim()
          ? 'amount'
          : 'minutes',
      est: g.est_mins == null ? null : numOr(g.est_mins, 0) || null,
      priority: (numOr(g.priority, 0) || 0) as Goal['priority'],
    })
    /* the row's own moment, kept — it is what `legacy` is read from */
    const doneMs = Date.parse(String(g.done_at ?? ''))
    if (Number.isFinite(doneMs)) db().doneAt[id] = doneMs
    /* `coalesce(created_at, now())`, which is what keeps the day a restored goal began asking */
    const madeMs = Date.parse(String(g.created_at ?? ''))
    db().made[id] = Number.isFinite(madeMs) ? madeMs : Date.now()
    fresh.add(id)
    out.goals++
  }

  /**
   * The schedules, as `chronicle_import` puts them back: ONLY for a goal this same import created,
   * so a goal already here keeps the history it has — interleaving a file's rows into it would
   * re-judge days already judged. The writer's shape rules are kept too: a repeating daily goal,
   * a mask of 1 to 127. Add, never replace.
   */
  for (const g of list('goals')) {
    if (!Array.isArray(g.days)) continue
    const id = str(g.id)
    const goal = db().goals.find((x) => x.id === id && x.scope === 'day' && x.every != null)
    for (const x of g.days as Array<Record<string, unknown>>) {
      const from = str(x.from)
      const days = numOr(x.days, 0)
      if (
        !id ||
        !fresh.has(id) ||
        !goal ||
        !from ||
        !Number.isInteger(days) ||
        days < 1 ||
        days > 127 ||
        db().days.some((y) => y.goal === id && y.from === from)
      ) {
        out.skipped++
        continue
      }
      const set = Date.parse(String(x.set_at ?? ''))
      db().days.push({ goal: id, from, days, setAt: Number.isFinite(set) ? set : Date.now() })
      out.schedules++
    }
  }

  /**
   * The marks, after every goal, as `chronicle_import` does it: the goal must be yours and
   * repeating, the window must have begun, and a window already there is kept — add, never
   * replace. A goal the account already had still gets its missing windows back.
   */
  for (const g of list('goals')) {
    if (!Array.isArray(g.marks)) continue
    const goal = db().goals.find((x) => x.id === str(g.id) && x.every != null)
    for (const m of g.marks as Array<Record<string, unknown>>) {
      const scope = str(m.scope) as Scope | null
      const from = str(m.from)
      const starts = str(m.starts_at)
      const ends = str(m.ends_at)
      if (
        !goal ||
        !scope ||
        !from ||
        !starts ||
        !ends ||
        Date.parse(starts) > Date.now() + 3_600_000 ||
        db().marks.some((x) => x.goal === goal.id && x.scope === scope && x.from === from)
      ) {
        out.skipped++
        continue
      }
      const done = Date.parse(String(m.done_at ?? ''))
      const set = Date.parse(String(m.set_at ?? ''))
      db().marks.push({
        goal: goal.id,
        scope,
        from,
        starts,
        ends,
        progress: Math.max(0, Math.min(numOr(m.progress, 0), 1e9)),
        doneAt: Number.isFinite(done) ? done : null,
        setAt: Number.isFinite(set) ? set : Date.now(),
      })
      out.marks++
    }
  }

  /**
   * The day notes, as `chronicle_import` puts them back: a day that has come, fifty to a day, and
   * skipped when the same day, moment and words are already here — a file put back twice must not
   * write a journal twice, and with no id there is nothing else to know it by.
   */
  for (const n of list('day_notes')) {
    const on = str(n.on_day)
    const body = typeof n.body === 'string' ? n.body.trim() : ''
    const at = str(n.at) ?? new Date().toISOString()
    const limit = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10)
    if (
      !on ||
      !body ||
      body.length > 4000 ||
      on > limit ||
      db().dayNotes.filter((x) => x.on === on).length >= 50 ||
      db().dayNotes.some((x) => x.on === on && x.at === at && x.body === body)
    ) {
      out.skipped++
      continue
    }
    db().dayNotes.push({ id: mint('pv-dn'), on, at, body })
    out.notes++
  }

  /**
   * The links, as `chronicle_import` puts them back: only where they agree HERE — your person, your
   * activity, units that normalise and match. One that does not is skipped, never guessed into place.
   */
  for (const l of list('exercise_links')) {
    const person = str(l.person)
    const exercise = str(l.exercise)
    const activity = str(l.activity)
    if (
      !person ||
      !exercise ||
      !activity ||
      !linkOk(person, exercise, activity) ||
      linkFor(person, exercise)
    ) {
      out.skipped++
      continue
    }
    const made = Date.parse(String(l.created_at ?? ''))
    db().links.push({
      person,
      exercise,
      activity,
      created: Number.isFinite(made) ? made : Date.now(),
    })
    out.links++
  }

  for (const p of list('plans')) {
    const id = str(p.id)
    const act = ours(p.activity)
    const start = str(p.starts_at)
    if (!id || !act || !start || db().plans.some((x) => x.id === id)) {
      out.skipped++
      continue
    }
    db().plans.push({ id, activity: act, start, end: str(p.ends_at), note: str(p.note) })
    out.plans++
  }

  return out
}

/**
 * ⚠️ IT CAN REFUSE NOW, AND COULD NOT BEFORE. `saveRoutine` is typed `{ id } | { why }` and this
 * returned `{ id }` only — so the double could not express a refusal the live function makes,
 * which is the unfaithful-double trap in the direction that HIDES a bug: the workbench accepted
 * a forty-first step and a forty-first routine, and the site answers both with an error.
 *
 * Found by listing every `raise exception` in the chronicle functions and grepping this file for
 * each message. Thirteen were missing; these two are the ones a person can reach by hand.
 */
export const pvSaveRoutine = (
  name: string,
  steps: Array<{ activity: string; mins: number | null }>,
  id?: string,
): { id: string } | { why: string } => {
  const made = id ?? mint('pv-r')
  /**
   * ⚠️ COUNTED AS HANDED IN, BEFORE THE FOREIGN STEPS GO — and this file had it the other way
   * round for about ten minutes. `chronicle_routine_save` asks
   * `jsonb_array_length(p_steps) > 40` as its THIRD line, before the join that drops a step
   * naming somebody else's activity. So forty-one steps of which two are foreign is refused by
   * the server and would have been accepted here. Reading the function rather than reasoning
   * about it is the only thing that caught it; the order of two checks is not something a
   * sensible guess gets right.
   */
  /* ⚠️ THE NAME, IN WORDS, FIRST — chronicle_routine_save since `chronicle_routine_refusals` went
     live on 22 Nov 2026 (#146), straight after its suspension check. Before it the live site
     showed `violates check constraint "chronicle_routines_name_check"` and this let it through. */
  if (btrim(name ?? '') === '') return { why: 'a routine needs a name' }
  if (chars(btrim(name)) > 60) return { why: 'that is longer than a name — 60 characters' }
  if (steps.length > 40) return { why: 'that is more than forty steps' }
  /* ⚠️ a step naming an activity that is not yours is dropped, as chronicle_routine_save does */
  const mine = steps
    .filter((s) => db().acts.some((x) => x.id === s.activity))
    /* and each step is a whole number of minutes up to 600, or none */
    .map((s) => ({
      activity: s.activity,
      mins:
        s.mins != null && Number.isInteger(s.mins) && s.mins >= 0 ? Math.min(s.mins, 600) : null,
    }))
  const r = db().routines.find((x) => x.id === made)
  /* ⚠️ an edit to a routine that is not there is refused, never made under the id it named */
  if (id && !r) return { why: 'no such routine' }
  if (!r && db().routines.length >= 40) {
    return { why: 'that is forty routines — delete one' }
  }
  if (r) Object.assign(r, { name: name.trim(), steps: mine })
  else db().routines.push({ id: made, name: name.trim(), steps: mine })
  return { id: made }
}

export const pvPlans = (fromISO: string, toISO: string): Plan[] => {
  if (offRange(fromISO, toISO)) return []
  const from = Date.parse(fromISO)
  const to = Date.parse(toISO)
  return db()
    .plans.filter((p) => Date.parse(p.start) < to && Date.parse(p.end ?? p.start) > from)
    .sort((a, b) => a.start.localeCompare(b.start))
    .map((p) => ({ ...p }))
}

export const pvPlanSave = (
  activity: string,
  fromISO: string,
  toISO: string,
  note: string | null,
  id?: string,
): { id: string } | { why: string } => {
  if (Date.parse(toISO) <= Date.parse(fromISO)) return { why: 'that span ends before it starts' }
  if (Date.parse(toISO) - Date.parse(fromISO) > 86_400_000)
    return { why: 'that is more than a day' }
  if (!db().acts.some((a) => a.id === activity)) return { why: 'no such activity' }
  const made = id ?? mint('pv-p')
  const had = db().plans.find((p) => p.id === made)
  /* chronicle_plan_save's own: a trimmed note of up to 500 characters or none, an edit to a plan
     that is not there refused rather than made, and 5000 plans at most */
  const said = note?.trim() ? leftChars(note.trim(), 500) : null
  if (id && !had) return { why: 'no such plan' }
  if (!had && db().plans.length >= 5000) return { why: 'that is 5000 plans' }
  if (had) Object.assign(had, { activity, start: fromISO, end: toISO, note: said })
  else db().plans.push({ id: made, activity, start: fromISO, end: toISO, note: said })
  return { id: made }
}

export const pvPlanDrop = (id: string): boolean => {
  db().plans = db().plans.filter((p) => p.id !== id)
  return true
}

/** ⚠️ the plan stays, as chronicle_plan_did leaves it — see the note on planDid */
export const pvPlanDid = (id: string): { why: string } | null => {
  const p = db().plans.find((x) => x.id === id)
  if (!p || p.end == null) return { why: 'no such plan' }
  return pvAddEntry(p.activity, p.start, p.end, p.note)
}

export const pvDropRoutine = (id: string): boolean => {
  /* 'no such routine' is a refusal there, and false here */
  if (!db().routines.some((r) => r.id === id)) return false
  db().routines = db().routines.filter((r) => r.id !== id)
  return true
}

/**
 * Empty the store, or re-seed it, from the console.
 *
 * ⚠️ THE EMPTY STATES ARE THE HALF THAT IS NEVER SEEN. A seeded room shows eleven goals and a
 * full day; the sentences somebody reads on their first visit are only reachable by clearing it,
 * and the other way to reach a first visit — a fresh origin on :4173 — has no preview harness at
 * all, because the harness is DEV-only.
 *
 * Both reload, because the room reads its data once on mount: setting a module variable under a
 * component that has already read it changes nothing on screen, which is a trap worth not leaving
 * lying around in a file whose whole job is to be looked through.
 *
 * In the pane:  window.__chron.empty()   /   window.__chron.seed()
 */
const remember = (on: boolean): void => {
  try {
    if (on) window.sessionStorage?.setItem(BLANK, '1')
    else window.sessionStorage?.removeItem(BLANK)
  } catch {
    /* private window, blocked site data — the reload below just re-seeds, which is the default */
  }
}

export const pvEmpty = (): void => {
  S = blank()
  remember(true)
}

export const pvReseed = (): void => {
  S = seed()
  remember(false)
}

if (import.meta.env.DEV && typeof window !== 'undefined')
  (window as unknown as { __chron: unknown }).__chron = {
    empty: () => {
      pvEmpty()
      location.reload()
    },
    seed: () => {
      pvReseed()
      location.reload()
    },
  }

/**
 * The seed, shaped the way get_member_chronicle shapes it — so a chronicle block on a profile can
 * be LOOKED at in the workbench.
 *
 * ⚠️ WITHOUT THIS THE BLOCK RENDERS ITS EMPTY STATE AND AN AUDIT OF IT PASSES, which is the
 * trap CLAUDE.md names: previewMember makes no session, so the RPC answers nothing and a card
 * saying "Nothing recorded lately" looks exactly like a card that works. Every figure here comes
 * off the same store the room itself uses, so what the workbench draws is what the SQL would.
 */
export const pvMemberChronicle = (
  askedDays = 7,
  live = false,
  wantsGoals = false,
): {
  days: number
  time: Partial<Record<'locked' | 'free' | 'life', number>>
  top: Array<{ name: string; cat: string; colour: string | null; mins: number }>
  now: { name: string; cat: string; colour: string | null; mins: number } | null
  goals: Array<{ title: string; target: number | null; unit: string | null; done: boolean }>
  reached: number
  open: number
} => {
  /* clamped the same way the SQL clamps it, so the double cannot show a span the server would not */
  const days = Math.min(Math.max(Math.round(askedDays) || 7, 1), 90)
  const to = Date.now()
  const from = to - days * 86_400_000
  /* ⚠️ BROWSING IS LEFT OUT, as `(v_target = v_viewer or not a.auto)` leaves it out of each of the
     server's three queries (docs/applied/2026-11-14-card-hides-browsing.DRAFT.sql). The viewer here is a
     friend — see `reachesAFriend` — so the owner's half of that rule never applies. A sitting
     whose activity is not in this map is skipped here and in "now" below, before any figure is
     made from it, as the server's join drops it. */
  const catOf = new Map(
    db()
      .acts.filter((a) => !a.auto)
      .map((a) => [a.id, a]),
  )
  const mins = new Map<string, number>()
  for (const e of db().ents) {
    if (!catOf.has(e.activity)) continue
    const s0 = Date.parse(e.start)
    const e0 = e.end == null ? to : Date.parse(e.end)
    /* the same overlap the SQL takes: clamped to the window, never negative */
    const over = Math.max(0, Math.min(e0, to) - Math.max(s0, from)) / 60_000
    if (over <= 0) continue
    mins.set(e.activity, (mins.get(e.activity) ?? 0) + over)
  }
  const time: Partial<Record<'locked' | 'free' | 'life', number>> = {}
  for (const [id, m] of mins) {
    const a = catOf.get(id)
    if (!a) continue
    time[a.cat] = (time[a.cat] ?? 0) + m
  }
  for (const k of Object.keys(time) as Array<'locked' | 'free' | 'life'>) {
    /* ⚠️ the floor on the RAW minutes, then the rounding — `where t.mins >= 1` before round() */
    const raw = time[k] ?? 0
    if (raw >= 1) time[k] = Math.round(raw)
    else delete time[k]
  }
  const top = [...mins]
    /* the floor on the raw minutes, as `having … >= 1` is; the order on the rounded ones */
    .filter(([, m]) => m >= 1)
    .map(([id, m]) => {
      const a = catOf.get(id)
      return {
        name: a?.name ?? '?',
        cat: a?.cat ?? 'free',
        colour: a?.colour ?? null,
        mins: Math.round(m),
      }
    })
    .sort((x, y) => y.mins - x.mins || x.name.localeCompare(y.name))
    .slice(0, 5)
  /* ⚠️ the running sitting, and only when asked for — the double must refuse it the same way the
     SQL does, or the opt-in is untested where it is easiest to look at */
  const open = live ? db().ents.find((e) => e.end == null && catOf.has(e.activity)) : undefined
  const openAct = open ? catOf.get(open.activity) : undefined
  return {
    days,
    time,
    top,
    now:
      open && openAct
        ? {
            name: openAct.name,
            cat: openAct.cat,
            colour: openAct.colour ?? null,
            mins: Math.round((to - Date.parse(open.start)) / 60_000),
          }
        : null,
    /* ⚠️ BOTH switches, the way the SQL does it — the block must ask AND the goal must reach the
       viewer. A double honouring only one makes the other untestable where it is easiest to look */
    goals: wantsGoals
      ? db()
          .goals.filter(reachesAFriend)
          /* the six it shows are the first six in ITS order: priority, then place, then title */
          .sort(
            (a, b) => b.priority - a.priority || a.sort - b.sort || a.title.localeCompare(b.title),
          )
          .slice(0, 6)
          .map((g) => ({ title: g.title, target: g.target, unit: g.unit, done: doneNow(g, to) }))
      : [],
    /* ⚠️ THE COUNTS TAKE THE SAME FILTER AS THE LIST, because the server does and because it did
       not until 3 Nov 2026. `get_member_chronicle` counted every goal the owner had, so somebody
       whose only goal was Only me told each of their friends they had one on the go; a double
       still counting them all would hide that in the one place this card can be looked at without
       an account. Deliberately NOT gated on `wantsGoals` — that switch governs titles, and the
       counts have never answered to it. */
    reached: db().goals.filter(
      (g) =>
        reachesAFriend(g) &&
        (g.every == null ? g.done && (db().doneAt[g.id] ?? 0) >= from : doneNow(g, to)),
    ).length,
    open: db().goals.filter((g) => reachesAFriend(g) && !doneNow(g, to)).length,
  }
}

/**
 * Whether a goal reads as done on a friend's view right now — get_member_chronicle's rule since
 * the profile reader was applied (17d step 3, 9 Nov).
 *
 * ⚠️ A REPEATING GOAL IS DONE ONLY BY A MARK ON ITS CURRENT WINDOW, at its current scope. The
 * double read the old row tick for every goal, which is the very thing step 3 replaced: a daily
 * goal ticked on Monday read done to friends for ever. A one-off is still its own row.
 */
const doneNow = (g: Goal, at: number): boolean =>
  g.every == null
    ? g.done
    : db().marks.some(
        (m) =>
          m.goal === g.id &&
          m.scope === g.scope &&
          m.doneAt != null &&
          Date.parse(m.starts) <= at &&
          Date.parse(m.ends) > at,
      )

/**
 * Whether a goal reaches the person looking, for a double that has no idea who that is.
 *
 * ⚠️ THE VIEWER IS MODELLED AS A FRIEND, which is who the profile preview shows the page to, and
 * the one reading that makes both switches exercisable from the seed. It is `visibility` and not
 * `shared` because the two are only equal by a CHECK constraint today — `chronicle_goals_tier_
 * agrees` pins `shared` to the three open tiers — and a double built on the derived column would
 * agree with the server right up until somebody changes which column is derived.
 *
 * ⚠️ `certain` READS AS HIDDEN HERE, AND THAT IS FAITHFUL RATHER THAN LAZY. The harness has no
 * list store at all: `CertainForItem` talks to Supabase directly, so every preview list is empty,
 * and an empty list reaches nobody on the server either. What it does mean is that the workbench
 * cannot show a goal shared with certain friends — a real gap, not a passing one, and worth
 * knowing before concluding from this room that the tier does nothing.
 *
 * One further divergence, which cannot be closed from here: the server counts `reached` only for
 * goals finished INSIDE the window, and the preview Goal carries `done` as a boolean with no
 * timestamp to compare.
 */
const reachesAFriend = (g: Goal): boolean =>
  g.visibility === 'friends' || g.visibility === 'members' || g.visibility === 'public'

/** the earliest sitting in the seed, so the Years view has a real span to draw */
export const pvSince = (): number | null => {
  const ts = db().ents.map((e) => Date.parse(e.start))
  return ts.length ? Math.min(...ts) : null
}

/**
 * ⚠️ THE SAME OVERLAP THE SQL TAKES, clamped to each window and never negative — a double that
 * attributed a sitting by where it STARTED would disagree with the server at exactly the boundary
 * the windows exist to get right.
 */
export const pvSpans = (
  asks: Array<{ key: string; from: string; to: string }>,
): Record<string, Partial<Record<'locked' | 'free' | 'life', number>>> => {
  /**
   * ⚠️ IT REFUSES THE SAME NUMBER THE SERVER REFUSES, and answering any number is how this
   * hid a live bug: `spanTotals` sent `chronicle_spans` one window per year with no batching,
   * and the server raises "too many at once" above 120. In the workbench the Years view worked
   * perfectly, because this double happily answered two thousand asks; on the site the refusal
   * was swallowed and the view drew every year empty.
   *
   * It throws rather than returning nothing, because with `spanTotals` batching correctly this
   * can only fire if that batching is removed — so it is a tripwire for a regression, not a
   * state the room can reach.
   */
  if (asks.length > SPANS_AT_ONCE) throw new Error('too many at once')
  const catOf = new Map(db().acts.map((a) => [a.id, a.cat]))
  const now = Date.now()
  const out: Record<string, Partial<Record<'locked' | 'free' | 'life', number>>> = {}
  for (const a of asks) {
    const f = Date.parse(a.from)
    const t = Date.parse(a.to)
    const mins: Partial<Record<'locked' | 'free' | 'life', number>> = {}
    for (const e of db().ents) {
      const cat = catOf.get(e.activity)
      if (!cat) continue
      const s0 = Date.parse(e.start)
      const e0 = e.end == null ? now : Date.parse(e.end)
      const over = Math.max(0, Math.min(e0, t) - Math.max(s0, f)) / 60_000
      if (over <= 0) continue
      mins[cat] = (mins[cat] ?? 0) + over
    }
    for (const k of Object.keys(mins) as Array<'locked' | 'free' | 'life'>) {
      /* ⚠️ the floor on the RAW minutes, then the rounding — chronicle_spans' `having … >= 1` */
      const raw = mins[k] ?? 0
      if (raw >= 1) mins[k] = Math.round(raw)
      else delete mins[k]
    }
    out[a.key] = mins
  }
  return out
}

// ── friends' timeline ────────────────────────────────────────────────────────────────────────
// Invented people doing invented things, like everything else in this file. It exists because
// the real one cannot be reached here at all: chronicle_friends_log needs a session, two accounts
// and an accepted friendship, and `previewMember` has none of the three. Without this the Friends
// half renders its empty state and only its empty state — which, per the note at the top of this
// file, is a room that passes every check there is.
//
// ⚠️ IT KEEPS THE SERVER'S RULES RATHER THAN ITS OWN. No row carries a note or a rating and every
// row has an end, because those are the two promises the live function makes; a double that
// handed over a note would make the workbench disagree with the site about what sharing MEANS,
// which is the unfaithful-double direction that hides a bug rather than inventing one.
// ⚠️ EVERY HOUR HERE IS EARLY IN THE DAY ON PURPOSE. Both this and the live function stop at
// `now` — a sitting cannot have finished in the future — so a fixture hour of 19 simply vanishes
// from the workbench for most of a working day, which reads as a bug in the filter rather than as
// the filter doing its job. Measured: six rows seeded, five rendered, at ten past one.
const FRIEND_LOG: ReadonlyArray<{
  who: string
  name: string
  activity: string
  cat: 'locked' | 'free' | 'life'
  colour: string | null
  daysAgo: number
  hour: number
  mins: number
  amount: number | null
  metric: string | null
}> = [
  {
    who: 'wren',
    name: 'Wren',
    activity: 'Running',
    cat: 'life',
    colour: '#4ade80',
    daysAgo: 0,
    hour: 7,
    mins: 42,
    amount: 6.1,
    metric: 'km',
  },
  {
    who: 'wren',
    name: 'Wren',
    activity: 'Thesis',
    cat: 'locked',
    colour: '#60a5fa',
    daysAgo: 0,
    hour: 10,
    mins: 95,
    amount: 3,
    metric: 'pages',
  },
  {
    who: 'mo',
    name: 'Mo',
    activity: 'Pottery',
    cat: 'free',
    colour: '#f472b6',
    daysAgo: 0,
    hour: 6,
    mins: 70,
    amount: null,
    metric: null,
  },
  {
    who: 'wren',
    name: 'Wren',
    activity: 'Thesis',
    cat: 'locked',
    colour: '#60a5fa',
    daysAgo: 1,
    hour: 9,
    mins: 140,
    amount: 5,
    metric: 'pages',
  },
  {
    who: 'mo',
    name: 'Mo',
    activity: 'Running',
    cat: 'life',
    colour: '#4ade80',
    daysAgo: 1,
    hour: 18,
    mins: 28,
    amount: 4,
    metric: 'km',
  },
  {
    who: 'wren',
    name: 'Wren',
    activity: 'Pottery',
    cat: 'free',
    colour: '#f472b6',
    daysAgo: 3,
    hour: 14,
    mins: 55,
    amount: null,
    metric: null,
  },
]

/** the shape `friendsLog` returns — kept here rather than imported, so cloud.ts owns the type */
export const pvFriendsLog = (fromISO: string, toISO: string) => {
  const from = Date.parse(fromISO)
  const to = Date.parse(toISO)
  return FRIEND_LOG.map((r) => {
    const a = at(r.daysAgo, r.hour)
    return {
      who: r.who,
      name: r.name,
      activity: r.activity,
      cat: r.cat,
      colour: r.colour,
      start: a.toISOString(),
      end: new Date(a.getTime() + r.mins * 60_000).toISOString(),
      picture: null,
      amount: r.amount,
      metric: r.metric,
    }
  })
    .filter((r) => Date.parse(r.start) < to && Date.parse(r.end) > from)
    .sort((x, y) => Date.parse(y.start) - Date.parse(x.start) || x.who.localeCompare(y.who))
}

// ── moments ──────────────────────────────────────────────────────────────────────────────────
// Invented ratings, like everything else here. The live `chronicle_moments` reads circuit_ratings
// joined to circuit_movies, both of which need a session, so without this the Day half would show
// a log and never a moment — and a room with nothing in it passes every check there is.
const MOMENTS: ReadonlyArray<{
  hoursAgo: number
  title: string
  score: number
  about: string
}> = [
  { hoursAgo: 3, title: 'The Quiet Shore', score: 82, about: 'film' },
  { hoursAgo: 7, title: 'Mistfall Hunter', score: 94, about: 'game' },
  { hoursAgo: 28, title: 'Paper Lanterns', score: 61, about: 'film' },
]

/**
 * `trim_scale(round(v, 2))::text`, the way chronicle_moments prints a workout's number since
 * OPEN-DECISIONS 21a went live on 22 Nov 2026 (`chronicle_moments_decimals`): up to two decimals,
 * none that are zero, so 3.5 is "3.5", 0.25 "0.25", 12.345 "12.35" and 12 "12". Before it, the
 * format was `FM999999990.##`, which prints no decimals at all, and a 3.5-mile walk read "4 mi".
 *
 * ⚠️ ROUNDED ON THE DECIMAL TEXT, NOT ON A DOUBLE. The server casts `(en->>'val')`, the number's
 * own text, to `numeric`, which is exact and rounds half away from zero: 1.005 becomes 1.01.
 * `Math.round(v * 100) / 100` gives 1, because the double nearest 1.005 is a little below it.
 * Values here are all at least 0 (pvMoments keeps only those over zero) and at most 1e9, so the
 * hundredths fit a plain number exactly.
 */
const momentNumber = (v: number): string => {
  const text = /e/i.test(String(v)) ? v.toFixed(20) : String(v)
  const [whole, frac = ''] = text.replace(/^-/, '').split('.')
  const hundredths = Number(whole + (frac + '00').slice(0, 2)) + ((frac[2] ?? '0') >= '5' ? 1 : 0)
  const decimals = String(hundredths % 100)
    .padStart(2, '0')
    .replace(/0+$/, '')
  return String(Math.floor(hundredths / 100)) + (decimals ? '.' + decimals : '')
}

/**
 * `chronicle_moments`: the day's workouts from YOUR people's typed days, and the ratings.
 *
 * ⚠️ THE WORKOUTS COME FROM THE STORE NOW. They were two invented rows, "because the live ones need
 * a circuit" — and since the Circuit stand-in writes `circuitLogs` (dev/circuitPreview.ts), a cell
 * typed in the preview's grid never reached this line while on the site it does. Built the
 * server's way: the first four entries over zero as "name number unit" (the unit lowercased, and
 * left off when it is blank or "other"), the count of all of them beside it, a window widened by a
 * day each side, and the server's order — the undated workouts first, by title, then the ratings
 * newest first. The ratings stay invented: there is no ratings store here.
 */
export const pvMoments = (fromISO: string, toISO: string) => {
  const to = Date.parse(toISO) || Date.now()
  const from = Math.max(Date.parse(fromISO) || to - 86_400_000, to - 366 * 86_400_000)
  if (from >= to) return []
  const utcDay = (ms: number) => new Date(ms).toISOString().slice(0, 10)
  const lo = utcDay(from - 86_400_000)
  const hi = utcDay(to + 86_400_000)
  const worked = db()
    .circuitLogs.filter((g) => db().circuit[g.person] && g.date >= lo && g.date <= hi)
    .map((g) => {
      const list = db().circuit[g.person] ?? []
      const held = g.entries.filter((x) => Number(x.val) > 0)
      const said = held.slice(0, 4).map((x) => {
        const ex = list.find((d) => d.id === x.eid)
        const unit = (ex?.unit ?? '').trim().toLowerCase()
        return (
          (ex?.name.trim() || 'something') +
          ' ' +
          momentNumber(Number(x.val)) +
          (unit && unit !== 'other' ? ' ' + unit : '')
        )
      })
      return {
        kind: 'workout' as const,
        at: null as string | null,
        on: g.date,
        title: said.join(' · '),
        score: null as number | null,
        about: null as string | null,
        detail: String(held.length) as string | null,
      }
    })
    .filter((x) => x.title.trim() !== '')
    .sort((x, y) => x.title.localeCompare(y.title))
  const rated = MOMENTS.map((m) => ({
    kind: 'rating' as const,
    at: new Date(Date.now() - m.hoursAgo * 3_600_000).toISOString() as string | null,
    on: null as string | null,
    title: m.title,
    score: m.score as number | null,
    about: m.about as string | null,
    detail: null as string | null,
  }))
    .filter((m) => {
      const t = Date.parse(m.at!)
      return t >= from && t < to
    })
    .sort((x, y) => Date.parse(y.at!) - Date.parse(x.at!) || x.title.localeCompare(y.title))
  return [...worked, ...rated].slice(0, 400)
}

/** the journal, in the double — the same three rules the server keeps */
/** `chronicle_day_note_add`, in its words and order */
export const pvDayNoteAdd = (day: string, body: string): { why: string } | null => {
  const text = body.trim()
  if (!text) return { why: 'nothing to write down' }
  if (chars(text) > 4000) return { why: 'that is longer than a note — 4000 characters' }
  /* UTC's date plus one, as the server bounds it, since it does not know the zone */
  const limit = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10)
  if (!day || day > limit) return { why: 'that day has not come yet' }
  if (db().dayNotes.filter((n) => n.on === day).length >= 50) {
    return { why: 'that is 50 notes on one day' }
  }
  db().dayNotes.push({ id: mint('pv-dn'), on: day, at: new Date().toISOString(), body: text })
  return null
}

/** `chronicle_day_notes_between`: `[from, to)` by day, newest day first; a refusal reads as none */
export const pvDayNotes = (from: string, to: string): DayNote[] => {
  const days = (Date.parse(to) - Date.parse(from)) / 86_400_000
  if (!(days > 0) || days > 400) return []
  return db()
    .dayNotes.filter((n) => n.on >= from && n.on < to)
    .sort(
      (a, b) => b.on.localeCompare(a.on) || b.at.localeCompare(a.at) || a.id.localeCompare(b.id),
    )
    .map((n) => ({ ...n }))
}

/** whether a day note is still there, however old: pvDayNotes only ever reads 400 days of them */
export const pvHasDayNote = (id: string): boolean => db().dayNotes.some((n) => n.id === id)

export const pvNoteAdd = (entry: string, body: string): { why: string } | null => {
  const text = body.trim()
  if (!text) return { why: 'nothing to write down' }
  if (chars(text) > 4000) return { why: 'that is longer than a note — 4000 characters' }
  const e = db().ents.find((x) => x.id === entry)
  /* ⚠️ the server checks the session is YOURS; the double has one owner, so the only version of
     that check it can keep is that the session exists — and it must keep it, or the workbench
     would accept a note the live site refuses */
  if (!e) return { why: 'no such session' }
  if (e.notes.length >= 50) return { why: 'that is 50 notes on one session' }
  e.notes = [...e.notes, { id: mint('pv-n'), at: new Date().toISOString(), body: text }]
  return null
}

export const pvNoteEdit = (id: string, body: string): { why: string } | null => {
  const text = body.trim()
  /* the server refuses this on edit as well as on add; the double accepted it */
  if (chars(text) > 4000) return { why: 'that is longer than a note — 4000 characters' }
  /* a day note is the same row in the same table, so the same edit reaches it */
  const d = db().dayNotes.findIndex((n) => n.id === id)
  if (d >= 0) {
    db().dayNotes = text
      ? db().dayNotes.map((n) => (n.id === id ? { ...n, body: text } : n))
      : db().dayNotes.filter((n) => n.id !== id)
    return null
  }
  for (const e of db().ents) {
    const at = e.notes.findIndex((n) => n.id === id)
    if (at < 0) continue
    /* ⚠️ empty deletes, which is chronicle_note_edit's own rule */
    e.notes = text
      ? e.notes.map((n) => (n.id === id ? { ...n, body: text } : n))
      : e.notes.filter((n) => n.id !== id)
    return null
  }
  /* an emptied note is a delete there, and deleting what is not there is not an error */
  return text ? { why: 'no such note' } : null
}

/**
 * ⚠️ BOTH HALVES CHECKED, IN THE SERVER'S WORDS. chronicle_entry_picture refuses a session that
 * is not yours and a picture that is not yours, with 'no such session' and 'no such picture';
 * the double has one owner, so the version of those checks it can keep is that each exists — and
 * it must keep them, or the workbench would accept what the live site refuses.
 */
export const pvEntryPicture = (entry: string, picture: string | null): { why: string } | null => {
  const e = db().ents.find((x) => x.id === entry)
  if (!e) return { why: 'no such session' }
  if (picture !== null && !pvPictures().some((p: { id: string }) => p.id === picture)) {
    return { why: 'no such picture' }
  }
  e.picture = picture
  return null
}

/* ── the Circuit grid's half ─────────────────────────────────────────────────── */

/**
 * The same `circuit` and `circuitLogs` the goals read, now handed to the Circuit board too — see
 * dev/circuitPreview.ts. ⚠️ ONE STORE FOR BOTH ROOMS, on purpose: a cell typed in the grid is the
 * manual part a Gym goal adds, and a set counted in Chronicle is the session part the cell shows.
 * Two copies would agree with each other by construction and prove nothing about either.
 */
export const pvCircuitPeople = (): Array<{ id: string; exercises: PvExercise[] }> =>
  Object.entries(db().circuit).map(([id, list]) => ({ id, exercises: list.map((x) => ({ ...x })) }))

export const pvCircuitLogs = (): PvLog[] =>
  db().circuitLogs.map((g) => ({ ...g, entries: g.entries.map((x) => ({ ...x })) }))

/**
 * A plain write to `circuit_logs`, the path the grid takes for a day the server has no sessions
 * to protect in. ⚠️ ONLY THE COLUMNS THE CALLER NAMES — `logToRow` never sends `picture`, and an
 * upsert leaves an unnamed column as it was, so this keeps it.
 */
export const pvCircuitLogPut = (row: {
  id: string
  person: string
  date: string
  entries: Array<{ eid: string; val: number }>
}): { why: string } | null => {
  if (!db().circuit[row.person]) {
    return { why: 'new row violates row-level security policy for table "circuit_logs"' }
  }
  const was = db().circuitLogs.find((g) => g.id === row.id)
  const entries = row.entries.map((x) => ({ eid: x.eid, val: Number(x.val) || 0 }))
  if (was) Object.assign(was, { person: row.person, date: row.date, entries })
  else db().circuitLogs.push({ id: row.id, person: row.person, date: row.date, entries })
  return null
}

/** A delete under RLS: somebody else's row is not an error, it is zero rows. */
export const pvCircuitLogDrop = (id: string): void => {
  db().circuitLogs = db().circuitLogs.filter((g) => !(g.id === id && db().circuit[g.person]))
}

/** A photograph on a day — the seam `circuit_log_picture` would be, for the one check that needs it. */
export const pvCircuitLogPicture = (id: string, picture: string | null): boolean => {
  const g = db().circuitLogs.find((x) => x.id === id)
  if (!g) return false
  g.picture = picture
  return true
}

/** `circuit_session_sums`: sets counted during a sitting, summed per cell, while you own the person */
export const pvSessionSums = (
  from: string,
  to: string,
): Array<{ person: string; exercise: string; on: string; value: number }> => {
  const sums = new Map<string, { person: string; exercise: string; on: string; value: number }>()
  for (const x of db().sets) {
    if (x.entry == null || !x.person || !db().circuit[x.person]) continue
    if (x.on < from || x.on >= to) continue
    const k = `${x.person}|${x.on}|${x.exercise}`
    const hit = sums.get(k)
    if (hit) hit.value += x.value
    else sums.set(k, { person: x.person, exercise: x.exercise, on: x.on, value: x.value })
  }
  return [...sums.values()].sort(
    (a, b) =>
      a.person.localeCompare(b.person) ||
      a.on.localeCompare(b.on) ||
      a.exercise.localeCompare(b.exercise),
  )
}

/**
 * `circuit_cell_set`, IN ITS OWN ORDER AND ITS OWN WORDS — docs/2026-11-09-circuit-grid-sessions
 * .DRAFT.sql. A total in; `total − sessions` stored as the manual part; a total below the sessions
 * refused, saying how much they count and where to change them; a save made against figures that
 * have since moved refused with the figures as they are now. ⚠️ THE PRE-CONVERSION BODY: nobody in
 * the double is converted, so the manual part lives in the logs, as it does for everybody until a
 * cutover runs.
 */
export const pvCellSet = (
  person: string,
  exercise: string,
  day: string,
  total: number,
  seenSessions: number,
  seenManual: number,
): { why: string } | { total: number; sessions: number; manual: number } => {
  const list = db().circuit[person]
  if (!list) return { why: 'you cannot change that person' }
  if (!day || !exercise?.trim()) return { why: 'which day, and which exercise?' }
  if (!list.some((x) => x.id === exercise)) return { why: 'no such exercise' }
  if (total == null || !(total >= 0) || total > 1e9) {
    return { why: 'that is not a number of anything' }
  }
  const sessions = db()
    .sets.filter(
      (x) => x.person === person && x.exercise === exercise && x.on === day && x.entry != null,
    )
    .reduce((n, x) => n + x.value, 0)
  const rows = db().circuitLogs.filter((g) => g.person === person && g.date === day)
  const holding = rows.filter((g) => g.entries.some((x) => x.eid === exercise)).length
  const manual = rows
    .flatMap((g) => g.entries)
    .filter((x) => x.eid === exercise && x.val > 0)
    .reduce((n, x) => n + x.val, 0)
  if (holding > 1) {
    return {
      why: `that day has ${holding} logs holding this exercise — put them together before changing it`,
    }
  }
  if (seenSessions !== sessions || seenManual !== manual) {
    return {
      why: `that day changed while you were typing — it is now ${sessions + manual} (${sessions} from sessions)`,
    }
  }
  if (total < sessions) {
    return {
      why: `sessions count ${sessions} on that day — lower them in Chronicle, in that day's log`,
    }
  }
  const v = total - sessions
  /* the row holding this exercise first, then by id — the server's own order */
  let row = [...rows].sort(
    (a, b) =>
      Number(b.entries.some((x) => x.eid === exercise)) -
        Number(a.entries.some((x) => x.eid === exercise)) || a.id.localeCompare(b.id),
  )[0]
  if (!row) {
    if (v === 0) return { total, sessions, manual: 0 }
    row = { id: `l-${person}-${day}`, person, date: day, entries: [] }
    db().circuitLogs.push(row)
  }
  row.entries = [
    ...row.entries.filter((x) => x.eid !== exercise),
    ...(v > 0 ? [{ eid: exercise, val: v }] : []),
  ]
  return { total, sessions, manual: v }
}
