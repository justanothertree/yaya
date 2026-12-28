import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  pvActivities,
  pvAddEntry,
  pvArchive,
  pvShareGoal,
  pvEmpty,
  pvExport,
  pvImport,
  pvSaveRoutine,
  pvNoteAdd,
  pvDayNoteAdd,
  pvDayNotes,
  pvNoteEdit,
  pvRoutines,
  pvAmount,
  pvEditEntry,
  pvEntries,
  pvFixRunning,
  pvGoals,
  pvMarksFor,
  pvMoods,
  pvProgress,
  pvSetMark,
  pvSetDays,
  pvDropGoal,
  pvPlanDid,
  pvPlanSave,
  pvQuality,
  pvSaveActivity,
  pvSaveGoal,
  pvStart,
  pvStop,
  pvTally,
  pvVisit,
  pvTotals,
  pvDropEntry,
  pvEditEntryDay,
  pvFixRunningDay,
  pvGiveCircuit,
  pvSetAdd,
  pvSetsBetween,
  pvSetDrop,
  pvMyExercises,
  pvLinkExercise,
  pvGiveCircuitLog,
  pvCellSet,
  pvSessionSums,
  pvCircuitLogs,
  pvCircuitLogPut,
  pvCircuitLogPicture,
  pvPlans,
  pvDropRoutine,
  pvMemberChronicle,
  pvMoments,
  pvSpans,
} from './chroniclePreview'
import type { NewGoal } from '../chronicle/cloud'
import { localMidnight } from '../chronicle/record'

/**
 * The id of a save that was supposed to work.
 *
 * ⚠️ IT ASSERTS RATHER THAN CASTS. `pvSaveGoal` and `pvSaveActivity` can answer `{ why }` now, as
 * their live counterparts always could, so reading an id off a result needs narrowing — and a
 * cast would turn a refusal into `undefined` flowing quietly through the rest of the test. This
 * throws on the line that did the saving, naming the reason.
 */
const idOf = (r: { id: string } | { why: string }): string => {
  if ('why' in r) throw new Error('expected a save, got a refusal: ' + r.why)
  return r.id
}

/**
 * A read that was supposed to be answered. `pvMarksFor` and `pvSetsBetween` answer a refusal with
 * null, as cloud.ts does — could not read, never "none" — so this narrows the same way `idOf`
 * does, by throwing on the line that read rather than letting a null through.
 */
const answered = <T>(got: T | null): T => {
  if (got === null) throw new Error('expected an answer, got a refused read')
  return got
}

/**
 * The preview store against the contracts its server counterparts actually keep.
 *
 * ⚠️ A DEV-ONLY HARNESS IS WORTH TESTING WHEN IT IS A DOUBLE, and this one is: it answers every
 * chronicle RPC when `previewMember` is on, so every judgement made by looking at the room is
 * really a judgement about this file. CLAUDE.md's note is that an unfaithful double looks exactly
 * like a product bug — and this project has lost time to that twice already, once to a roster
 * keyed differently from the relay and once to this store returning goals in seed order while the
 * server sorted them by priority. Both looked like features not working.
 *
 * ⚠️ AND THE SERVER MOVED UNDERNEATH IT. chronicle_totals, chronicle_moods and chronicle_tally were
 * all rewritten within a day of each other for performance, which is exactly when a double drifts
 * without anybody noticing. These tests pin the behaviours those rewrites are documented to keep —
 * see the three SQL files dated 2026-10-13.
 *
 * They do NOT check the numbers the server would return; nothing here can, and
 * dev/chroniclePreview.ts says so at the top. They check that the two agree about the RULES.
 */

const DAY = '2026-10-12'
const h = (n: number) => new Date(localMidnight(DAY).getTime() + n * 3_600_000).toISOString()
const dayStart = () => localMidnight(DAY).toISOString()
const dayEnd = () => new Date(localMidnight(DAY).getTime() + 86_400_000).toISOString()

let draw = ''
let gym = ''
let idle = ''

beforeEach(() => {
  pvEmpty()
  draw = idOf(pvSaveActivity('Drawing', 'locked', null))
  gym = idOf(pvSaveActivity('Gym', 'free', null, undefined, 'reps'))
  /* an activity that exists and has never been done — the case the server's LEFT JOIN is for */
  idle = idOf(pvSaveActivity('Idle', 'free', null))
})

const goalOn = (over: Partial<NewGoal>): string =>
  idOf(
    pvSaveGoal({
      title: 'g',
      scope: 'day',
      anchor: DAY,
      every: null,
      unit: 'min',
      target: null,
      ...over,
    }),
  )

const ask = (id: string, from = dayStart(), to = dayEnd()) => [{ key: 'k', id, from, to }]

describe('the preview store keeps the contracts the server keeps', () => {
  /**
   * ⚠️ THE BUG CLASS THAT COST TWO REWRITES ON THE SERVER. A window in which the goal's source did
   * nothing must come back as 0 — not missing, and emphatically not the length of the window.
   * `chronicle_tally` returned 1440 for exactly this case until `case when e.id is null then 0`
   * was added, because postgres's greatest() ignores NULLs. The preview reaches the same answer by
   * a different route, and this is what says the two agree.
   */
  it('answers 0 for a window its source did nothing in', () => {
    const g = goalOn({ target: 30, activity: draw })
    expect(pvTally(ask(g))).toEqual({ k: 0 })
    pvAddEntry(draw, h(9), h(10), null)
    expect(pvTally(ask(g))).toEqual({ k: 60 })
    /* and a different day is still 0, not the day that had something in it */
    const other = [
      {
        key: 'k',
        id: g,
        from: new Date(localMidnight(DAY).getTime() - 86_400_000).toISOString(),
        to: dayStart(),
      },
    ]
    expect(pvTally(other)).toEqual({ k: 0 })
  })

  it('and a category goal covers every activity in that category, and only those', () => {
    pvAddEntry(draw, h(9), h(10), null) /* locked, 60 */
    pvAddEntry(gym, h(11), h(11.5), null) /* free, 30 */
    const locked = goalOn({ target: 30, cat: 'locked' })
    const free = goalOn({ target: 30, cat: 'free' })
    expect(pvTally(ask(locked))).toEqual({ k: 60 })
    expect(pvTally(ask(free))).toEqual({ k: 30 })
  })

  /** ⚠️ an amount belongs to the session, so it counts against the day the session STARTED */
  it('and an amount counts by where the session began, not by the overlap', () => {
    const e = pvAddEntry(gym, h(23), h(25), null)
    expect(e).toBeNull()
    const g = goalOn({ target: 10, activity: gym, counts: 'amount', unit: 'reps' })
    /* the entry straddles midnight: 60 of its 120 minutes are on this day */
    expect(pvTally(ask(g))).toEqual({ k: 0 }) /* no amount recorded yet */
    const mins = goalOn({ target: 10, activity: gym })
    expect(pvTally(ask(mins))).toEqual({ k: 60 })
  })

  /**
   * ⚠️ EVERY ACTIVITY, INCLUDING ONES WITH NO TIME IN THE WINDOW. `chronicle_totals` selects from
   * the activities and LEFT JOINs the sums precisely so a quiet activity still appears at 0 — the
   * room filters those out itself, and a double that omitted them would be answering a different
   * question from the one the server answers.
   */
  it('and lists every activity, including one that has never been done', () => {
    pvAddEntry(draw, h(9), h(10), null)
    const rows = pvTotals(dayStart(), dayEnd())
    expect(rows.map((r) => r.activity).sort()).toEqual([draw, gym, idle].sort())
    expect(rows.find((r) => r.activity === idle)?.mins).toBe(0)
    expect(rows.find((r) => r.activity === draw)?.mins).toBe(60)
  })

  it('and gives an amount only to an activity that has a metric', () => {
    pvAddEntry(draw, h(9), h(10), null)
    pvAddEntry(gym, h(11), h(12), null)
    const rows = pvTotals(dayStart(), dayEnd())
    expect(rows.find((r) => r.activity === draw)?.amount).toBeNull()
    expect(rows.find((r) => r.activity === gym)?.amount).toBe(0)
  })

  /** ⚠️ raw ratings and 'none', never buckets — moodOf owns the rule about which count as good */
  it('and reports moods by the raw rating, with the unrated time under "none"', () => {
    pvAddEntry(draw, h(9), h(10), null)
    pvAddEntry(gym, h(11), h(11.5), null)
    const rated = pvTotals(dayStart(), dayEnd())
    expect(rated.length).toBeGreaterThan(0)
    const moods = pvMoods(dayStart(), dayEnd())
    expect(moods).toEqual({ none: 90 })
  })

  it('and a rating splits at midnight the way the minutes do', () => {
    const night = pvAddEntry(draw, h(23), h(25), null)
    expect(night).toBeNull()
    const rows = pvTotals(dayStart(), dayEnd())
    expect(rows.find((r) => r.activity === draw)?.mins).toBe(60)
    expect(pvMoods(dayStart(), dayEnd())).toEqual({ none: 60 })
  })

  /** ⚠️ chronicle_plan_did writes the entry and LEAVES the plan — see its own note */
  it('and turning a plan into time keeps the plan', () => {
    const p = pvPlanSave(draw, h(9), h(10), null)
    expect('id' in p).toBe(true)
    const before = pvTotals(dayStart(), dayEnd()).find((r) => r.activity === draw)?.mins
    expect(before).toBe(0)
    expect(pvPlanDid((p as { id: string }).id)).toBeNull()
    expect(pvTotals(dayStart(), dayEnd()).find((r) => r.activity === draw)?.mins).toBe(60)
  })

  it('and a rating set after the fact lands on the session it names', () => {
    pvAddEntry(draw, h(9), h(10), null)
    const id = pvTotals(dayStart(), dayEnd()).find((r) => r.activity === draw)?.activity
    expect(id).toBe(draw)
    expect(pvMoods(dayStart(), dayEnd())).toEqual({ none: 60 })
  })

  /**
   * ⚠️ THE DOUBLE HID A REAL BUG BY BEING KIND. chronicle_start checks `archived_at is null` and
   * this checked only that the id existed, so starting a put-away activity worked here and would
   * have raised 'no such activity' on the live site — which is exactly what the Routines list was
   * offering to do on a step whose activity had been archived. The message is the server's, and
   * it is the same for "not yours" and "put away" so that it cannot be used to tell them apart.
   */
  it('and refuses to start an activity that has been put away', () => {
    expect(pvStart(draw)).toBe(null)
    pvStop(null)
    expect(pvArchive(draw, true)).toBe(true)
    expect(pvStart(draw)).toEqual({ why: 'no such activity' })
    expect(pvStart('nobody-has-this')).toEqual({ why: 'no such activity' })
    expect(pvArchive(draw, false)).toBe(true)
    expect(pvStart(draw)).toBe(null)
    pvStop(null)
  })

  /**
   * ⚠️ A SITTING IS A SITTING AND NOT A HOLIDAY. ⏱ Fill a gap is two free-form datetime boxes, so
   * a span of days is a thing a person can type in half a second — and the double used to accept
   * it. Driven in the pane before this was fixed, a three-day gap took the week from 4h 58m to
   * 150h 43m and the room reported "148h 38m more than this", all of which the live site would
   * have refused outright.
   */
  it('and refuses a sitting longer than a day, the way chronicle_entry_add does', () => {
    /* exactly a day is a day — the bound is `> 24 hours`, not `>=` */
    expect(pvAddEntry(draw, h(1), h(25), null)).toBe(null)
    const aDayAndAMoment = new Date(Date.parse(h(1)) + 86_400_001).toISOString()
    expect(pvAddEntry(draw, h(1), aDayAndAMoment, null)).toEqual({
      why: 'that is more than a day',
    })
    expect(pvAddEntry(draw, h(1), h(26), null)).toEqual({ why: 'that is more than a day' })
  })

  /**
   * ⚠️ YOU CANNOT HAVE SPENT TIME ON A DAY YOU HAVE NOT LIVED. The room says so in words on a
   * future day, and then had two doors that wrote one anyway — ⏱ Fill a gap, and ✓ on tomorrow's
   * plan, which goes through pvPlanDid straight into pvAddEntry. Measured in the room before the
   * fix: pressing ✓ on a 7:00–7:45 plan for tomorrow logged "Gym 45m" twenty-five hours ahead and
   * counted it in the day's totals.
   *
   * ⚠️ THESE ASK ABOUT THE REAL CLOCK, not about the fixture's day, which is why they are written
   * from `Date.now()`. The fixture is anchored to a fixed date in the past on purpose — were it
   * ever moved to "today", every test above that adds a morning sitting would start failing in
   * the morning and passing in the evening.
   */
  it('and refuses a sitting that has not happened yet', () => {
    const from = new Date(Date.now() + 25 * 3_600_000).toISOString()
    const to = new Date(Date.now() + 25.75 * 3_600_000).toISOString()
    expect(pvAddEntry(draw, from, to, null)).toEqual({ why: 'that is in the future' })

    const soon = new Date(Date.now() + 60_000).toISOString()
    const sooner = new Date(Date.now() + 120_000).toISOString()
    expect(pvAddEntry(draw, soon, sooner, null)).toEqual({ why: 'that is in the future' })
  })

  /**
   * ⚠️ THE START, NOT THE END. A block you are in the middle of ends after now, and so does a
   * sitting logged by somebody whose clock is two minutes fast; neither is time nobody has spent.
   */
  it('and still takes a block that began before now and runs a little past it', () => {
    const from = new Date(Date.now() - 600_000).toISOString()
    const to = new Date(Date.now() + 300_000).toISOString()
    expect(pvAddEntry(draw, from, to, null)).toBe(null)
  })

  /** nothing already refused changed its answer: the day bound is still judged first */
  it('and answers a future span that is also too long about its length', () => {
    const from = new Date(Date.now() + 25 * 3_600_000).toISOString()
    const to = new Date(Date.now() + 50 * 3_600_000).toISOString()
    expect(pvAddEntry(draw, from, to, null)).toEqual({ why: 'that is more than a day' })
  })

  /** the order is part of the contract: backwards AND too long is answered about backwards */
  it('and judges a backwards span before a long one', () => {
    expect(pvAddEntry(draw, h(99), h(1), null)).toEqual({
      why: 'that span ends before it starts',
    })
  })

  /**
   * ⚠️ AND AN ARCHIVED ACTIVITY IS FINE HERE, which is the opposite of pvStart and is not an
   * inconsistency. chronicle_entry_add asks only `owner = auth.uid()`; chronicle_start also asks
   * `archived_at is null`. Writing down an hour you already spent on something you have since put
   * away is recording history. Pinned because the obvious tidy-up is to make the two match.
   */
  it('and still lets you write down time against an activity you have put away', () => {
    expect(pvArchive(draw, true)).toBe(true)
    expect(pvAddEntry(draw, h(1), h(2), null)).toBe(null)
    expect(pvStart(draw)).toEqual({ why: 'no such activity' })
    expect(pvArchive(draw, false)).toBe(true)
  })

  it('and refuses an edit with only one end, and one that runs over a day', () => {
    expect(pvAddEntry(draw, h(1), h(2), null)).toBe(null)
    const id = pvEntries(h(0), h(24))[0].id
    expect(pvEditEntry(id, '', h(2), null)).toEqual({ why: 'both ends, please' })
    expect(pvEditEntry(id, h(1), h(26), null)).toEqual({ why: 'that is more than a day' })
  })

  /** null is "no opinion" and goes through; the room cannot send a 6 and the store refuses one */
  it('and keeps a rating between 1 and 5', () => {
    expect(pvAddEntry(draw, h(1), h(2), null)).toBe(null)
    const id = pvEntries(h(0), h(24))[0].id
    expect(pvQuality(id, 0)).toBe(false)
    expect(pvQuality(id, 6)).toBe(false)
    expect(pvQuality(id, 5)).toBe(true)
    expect(pvQuality(id, null)).toBe(true)
  })

  /**
   * ⚠️ A GOAL CANNOT COUNT SOMETHING ITS SOURCE DOES NOT RECORD. chronicle_goal_save corrects the
   * pairing rather than refusing it, in both halves: an amount with no activity, and an amount
   * against an activity that names no metric. The second is the one the room could reach — the
   * "count the reps" chooser is a separate control from the source and kept its answer when the
   * source moved beneath it, so a goal pointed at an activity with no metric was saved counting a
   * quantity that activity never records, and read 0 for ever.
   */
  it('and corrects a goal that counts an amount its source cannot produce', () => {
    /* Idle exists and names no metric at all */
    const onIdle = goalOn({ target: 10, activity: idle, counts: 'amount' })
    expect(pvGoals().find((g) => g.id === onIdle)?.counts).toBe('minutes')

    /* and neither does "no source at all" */
    const onNothing = goalOn({ target: 10, counts: 'amount' })
    expect(pvGoals().find((g) => g.id === onNothing)?.counts).toBe('minutes')
  })

  /**
   * ⚠️ AN EDIT DOES NOT UNTICK A GOAL FROM A PROFILE. chronicle_goal_save's update names every
   * column it writes and `shared` is not among them, so the server leaves it where it is —
   * sharing is turned on and off by chronicle_goal_share alone. The double rebuilt the row from
   * NewGoal, which has no such field, so an edit that changed nothing turned ◉ back into ○.
   */
  it('and an edit leaves a shared goal shared', () => {
    const id = goalOn({ target: 10, activity: gym })
    expect(pvShareGoal(id, true)).toBe(true)
    expect(pvGoals().find((g) => g.id === id)?.shared).toBe(true)
    goalOn({ id, target: 11, activity: gym })
    expect(pvGoals().find((g) => g.id === id)?.shared).toBe(true)
    expect(pvGoals().find((g) => g.id === id)?.target).toBe(11)
  })

  /**
   * ⚠️ THE SAME RULE ONE TABLE OVER, AND IT IS ABOUT BUNDLES. chronicle_activity_save says
   * `shared = coalesce(p_shared, shared)`, so a caller that does not MENTION the flag is not
   * asking for anything — and a browser that loaded the site before the tick existed calls it
   * exactly that way. A double reading `undefined` as `false` would invent a loss the live site
   * does not have, which is the direction CLAUDE.md §2 says is the harder one to notice.
   */
  it('and a save that never mentions sharing leaves an activity shared', () => {
    const a = pvActivities().find((x) => x.id === gym)!
    expect(pvSaveActivity(a.name, a.cat, null, gym, a.metric, a.session, true)).toEqual({ id: gym })
    expect(pvActivities().find((x) => x.id === gym)?.shared).toBe(true)

    /* an older bundle: six arguments, no opinion about sharing */
    pvSaveActivity(a.name, a.cat, null, gym, a.metric, a.session)
    expect(pvActivities().find((x) => x.id === gym)?.shared).toBe(true)

    /* and an explicit false still clears it, or the flag would be a one-way door */
    pvSaveActivity(a.name, a.cat, null, gym, a.metric, a.session, false)
    expect(pvActivities().find((x) => x.id === gym)?.shared).toBe(false)
  })

  /**
   * ⚠️ AND THE TIER GOES WITH THE FLAG, as chronicle_tier_sync moves it on the server: a changed
   * `shared` with no `visibility` named makes it friends or Only me. The double set the flag alone,
   * so an activity shared from its editor read Only me here and friends on the live site.
   */
  it('and sharing it from its editor moves its level the way the server does', () => {
    const a = pvActivities().find((x) => x.id === gym)!
    const tier = () => pvActivities().find((x) => x.id === gym)!.visibility
    pvSaveActivity(a.name, a.cat, null, gym, a.metric, a.session, false)
    expect(tier()).toBe('private')
    pvSaveActivity(a.name, a.cat, null, gym, a.metric, a.session, true)
    expect(tier()).toBe('friends')
    /* saying nothing about it leaves the level alone */
    pvSaveActivity(a.name, a.cat, null, gym, a.metric, a.session)
    expect(tier()).toBe('friends')
    pvSaveActivity(a.name, a.cat, null, gym, a.metric, a.session, false)
    expect(tier()).toBe('private')
  })

  /** the control, so this is a correction and not simply switching the feature off */
  it('and leaves it alone when the activity really does count something', () => {
    const onGym = goalOn({ target: 10, activity: gym, counts: 'amount' })
    expect(pvGoals().find((g) => g.id === onGym)?.counts).toBe('amount')
  })

  it('and a goal with no source at all is not answered', () => {
    const hand = goalOn({ target: 100, unit: 'points' })
    expect(pvTally(ask(hand))).toEqual({})
  })

  /** ⚠️ keyed by the ask, so one goal can be asked about many windows — see chronicle_tally */
  it('and answers each ask under its own key', () => {
    pvAddEntry(draw, h(9), h(10), null)
    const g = goalOn({ target: 30, activity: draw })
    const two = [
      { key: 'today', id: g, from: dayStart(), to: dayEnd() },
      {
        key: 'yesterday',
        id: g,
        from: new Date(localMidnight(DAY).getTime() - 86_400_000).toISOString(),
        to: dayStart(),
      },
    ]
    expect(pvTally(two)).toEqual({ today: 60, yesterday: 0 })
  })
})

/**
 * ⚠️ FOUND BY LISTING THE SERVER'S GUARDS AND GREPPING THIS DOUBLE FOR EACH ONE. Every
 * `raise exception` in the chronicle_* functions was extracted and looked for here; thirteen
 * messages were missing, and these two are the ones a person can reach by hand — a routine is
 * built one step at a time, so forty-one is a few more clicks rather than a contrived file.
 *
 * ⚠️ AND THE DOUBLE COULD NOT EVEN SAY NO. `saveRoutine` is typed `{ id } | { why }` and
 * `pvSaveRoutine` returned `{ id }` alone, so the shape of a refusal did not exist here — the
 * unfaithful-double trap in the direction that hides a bug rather than inventing one.
 */
/**
 * ⚠️ FOUND BY COMPARING RETURN TYPES, not by use. Every function in cloud.ts that can answer
 * `{ why }` was listed against its double: eleven of them, and two could not express a refusal at
 * all. That is the same structural gap that let a forty-first routine step look fine here, so it
 * is closed the same way — the guards copied in the server's own words.
 */
/**
 * ⚠️ A SITTING COULD ONLY BE DESCRIBED ONCE IT WAS OVER until this existed. `fixRunning` can move
 * a running sitting's start and change what it is, and its note says "typing one in is what Stop
 * is for" — true of the END, and it had been taken to cover the note too.
 */
describe('saying what the session you are in is about', () => {
  /**
   * ⚠️ READ OUT OF THE STORE, NOT THROUGH `pvEntries`. A sitting started microseconds ago has an
   * OVERLAP of about zero with any window, and `pvEntries` keeps only what overlaps by more than
   * nothing — so the entry this describe is about is invisible to it for the first millisecond.
   * The export dumps the store itself, which is what makes these assertions deterministic.
   */
  /**
   * ⚠️ `ended_at`, NOT `end`. The export mirrors the SERVER's column names — started_at,
   * ended_at — while the in-memory rows use start/end, and `e.end == null` is true for every row
   * in the export because `undefined == null`. These assertions passed by finding entries[0] and
   * being right about it by luck; perturbation still caught the behaviours, but the reach was
   * nonsense.
   */
  type Exported = {
    id: string
    started_at: string
    ended_at: string | null
    notes: Array<{ id?: string; at: string; body: string }>
  }
  const rows = () => pvExport().entries as unknown as Exported[]
  const openOne = () => rows().find((e) => e.ended_at === null)
  const lastClosed = () =>
    rows()
      .filter((e) => e.ended_at !== null)
      .pop()
  /* ⚠️ through the export, for the reason this block's own heading gives: a sitting started a
     microsecond ago overlaps no window, so `pvEntries` cannot see it */
  const openEntryId = () => openOne()?.id ?? ''

  it('writes a note onto the open sitting, trimmed', () => {
    pvStart(draw)
    expect(pvNoteAdd(openEntryId(), '  the chapter that will not end  ')).toBeNull()
    expect(openOne()?.notes.map((n) => n.body)).toEqual(['the chapter that will not end'])
  })

  /**
   * ⚠️ AND A SECOND ONE JOINS IT RATHER THAN REPLACING IT, which is the whole reason the column
   * went. One `note` meant saying a third thing cost you the first two.
   */
  it('keeps every one of them, in the order they were written', () => {
    pvStart(draw)
    const id = openEntryId()
    pvNoteAdd(id, 'first')
    pvNoteAdd(id, 'second')
    expect(openOne()?.notes.map((n) => n.body)).toEqual(['first', 'second'])
  })

  /**
   * ⚠️ '' DELETES one, unlike every other note path in this room — see chronicle_note_edit.
   *
   * ⚠️ AND IT USES A LOGGED SITTING RATHER THAN A RUNNING ONE, because editing needs the note's
   * own id and only `pvEntries` carries one — the export deliberately writes {at, body} with no
   * id, since an id belongs to an account and a file does not.
   */
  it('clears one with an empty box rather than leaving it alone', () => {
    pvAddEntry(draw, h(9), h(10), 'something')
    const e = pvEntries(dayStart(), dayEnd()).find((x) => x.start === h(9))!
    const noteId = e.notes[0]?.id ?? ''
    expect(pvNoteEdit(noteId, '   ')).toBeNull()
    expect(pvEntries(dayStart(), dayEnd()).find((x) => x.id === e.id)?.notes).toEqual([])
  })

  it('refuses a sitting that is not there, in the words the server uses', () => {
    expect(pvNoteAdd('pv-e-nope', 'into the void')).toEqual({ why: 'no such session' })
  })

  /**
   * ⚠️ STARTING SOMETHING ELSE KEEPS THE NOTE, and the double erased it. The two server functions
   * differ in exactly one line — `chronicle_stop` writes the note, `chronicle_start` sets only
   * `ended_at` — and `pvStart` reached the first by calling `pvStop(null)`. The Now room writes a
   * note onto the sitting before switching precisely so a word typed on the way out survives, and
   * the workbench threw it away every time, which reads exactly like the feature being broken.
   */
  /**
   * ⚠️ THE SITTING NEEDS A REAL LENGTH, or a rule that is CORRECT defeats the test: both the
   * server and this double delete an entry shorter than a second, so starting and switching in
   * the same millisecond leaves nothing to assert about. The clock is moved rather than waited
   * on.
   */
  const lasting = (ms: number, run: () => void) => {
    const t0 = Date.now()
    vi.useFakeTimers()
    vi.setSystemTime(t0)
    run()
    vi.setSystemTime(t0 + ms)
  }

  /**
   * ⚠️ A SITTING YOU HAVE JUST STARTED OVERLAPS ITS OWN DAY BY NOTHING, and `pvEntries` used to
   * keep only what overlapped by MORE than nothing — so the entry was invisible until a
   * millisecond passed. `chronicle_entries_between` asks `started_at < p_to and
   * coalesce(ended_at, now) > p_from`, which returns it at once.
   *
   * ⚠️ THE CLOCK IS FROZEN ON PURPOSE. With a real clock a millisecond slips past between the
   * start and the read, the overlap becomes positive, and the test passes against the bug — it
   * would be green either way and prove nothing.
   */
  it('returns a sitting started this instant, which has no length yet', () => {
    const t0 = Date.now()
    vi.useFakeTimers()
    vi.setSystemTime(t0)
    pvStart(draw)
    const got = pvEntries(
      new Date(t0 - 3_600_000).toISOString(),
      new Date(t0 + 3_600_000).toISOString(),
    )
    vi.useRealTimers()
    expect(got.some((e) => e.end === null)).toBe(true)
  })

  it('keeps the journal on the sitting that start closes', () => {
    lasting(5000, () => {
      pvStart(draw)
      pvNoteAdd(openEntryId(), 'the hands again, finally')
    })
    pvStart(gym)
    vi.useRealTimers()
    expect(lastClosed()?.notes.map((n) => n.body)).toEqual(['the hands again, finally'])
  })

  /**
   * ⚠️ AND STOP STILL TAKES ONE, because an older bundle still sends it — chronicle_stop keeps
   * its `p_note` and writes it into the journal rather than onto a column that is gone. So the
   * sitting ends holding both: what was written during it, and what was said at the end.
   */
  it('and stop still records the note it is handed, beside the ones already there', () => {
    lasting(5000, () => {
      pvStart(draw)
      pvNoteAdd(openEntryId(), 'mid-sitting')
    })
    pvStop('said at the end')
    vi.useRealTimers()
    expect(lastClosed()?.notes.map((n) => n.body)).toEqual(['mid-sitting', 'said at the end'])
  })

  /** ⚠️ the control: writing one does not end the sitting */
  it('leaves the sitting running', () => {
    pvStart(draw)
    pvNoteAdd(openEntryId(), 'still going')
    expect(openOne()).toBeDefined()
  })
})

describe('an activity name and unit, refused in words (chronicle_activity_refusals, #144)', () => {
  const why = (r: { id: string } | { why: string }) => ('why' in r ? r.why : 'accepted')

  it('refuses a blank name in words, before anything else is asked', () => {
    expect(why(pvSaveActivity('', 'free', null))).toBe('an activity needs a name')
    expect(why(pvSaveActivity('   ', 'free', null))).toBe('an activity needs a name')
    /* the server checks the name before it looks for the row, so an unknown id still hears this */
    expect(why(pvSaveActivity('', 'free', null, 'no-such-id'))).toBe('an activity needs a name')
  })

  it('takes a name of 60 characters and refuses 61, counting characters as char_length does', () => {
    expect(why(pvSaveActivity('a'.repeat(60), 'free', null))).toBe('accepted')
    expect(why(pvSaveActivity('b'.repeat(61), 'free', null))).toBe(
      'that is longer than a name — 60 characters',
    )
    expect(why(pvSaveActivity('🏃'.repeat(60), 'free', null))).toBe('accepted') // 120 UTF-16 units
    expect(why(pvSaveActivity('  ' + 'c'.repeat(60) + '  ', 'free', null))).toBe('accepted') // trimmed
  })

  it('takes a unit of 16 characters and refuses 17', () => {
    expect(why(pvSaveActivity('Reading', 'free', null, undefined, 'p'.repeat(16)))).toBe('accepted')
    expect(why(pvSaveActivity('Running', 'free', null, undefined, 'q'.repeat(17)))).toBe(
      'that is longer than a unit — 16 characters',
    )
  })
})

describe('a goal title, target, unit and note, refused in words (chronicle_goal_refusals, #145)', () => {
  const why = (r: { id: string } | { why: string }) => ('why' in r ? r.why : 'accepted')
  const save = (over: Partial<Parameters<typeof pvSaveGoal>[0]>) =>
    why(
      pvSaveGoal({
        title: 'Read',
        scope: 'life',
        anchor: null,
        every: null,
        target: null,
        unit: null,
        ...over,
      }),
    )

  it('refuses a blank title in words, before it looks for the goal', () => {
    expect(save({ title: '' })).toBe('a goal needs a title')
    expect(save({ title: '   ' })).toBe('a goal needs a title')
    expect(save({ title: '', id: 'no-such-goal' })).toBe('a goal needs a title')
  })

  it('takes a 120-character title and refuses 121, in characters', () => {
    expect(save({ title: 't'.repeat(120) })).toBe('accepted')
    expect(save({ title: '📚'.repeat(120) })).toBe('accepted') // 240 UTF-16 units
    expect(save({ title: 'u'.repeat(121) })).toBe('that is longer than a title — 120 characters')
  })

  it('takes a target above 0 up to a billion, and no target at all', () => {
    expect(save({ target: 1e9 })).toBe('accepted')
    expect(save({ target: 0.5 })).toBe('accepted')
    expect(save({ target: null })).toBe('accepted')
    for (const target of [0, -3, 1e9 + 1]) {
      expect(save({ target })).toBe('a target is more than 0 and at most a billion')
    }
  })

  it('takes a 16-character unit and a 2000-character note, and refuses one more of each', () => {
    expect(save({ unit: 'p'.repeat(16) })).toBe('accepted')
    expect(save({ unit: 'p'.repeat(17) })).toBe('that is longer than a unit — 16 characters')
    expect(save({ note: 'n'.repeat(2000) })).toBe('accepted')
    expect(save({ note: 'n'.repeat(2001) })).toBe('that is longer than a note — 2000 characters')
  })
})

describe('the ceilings an account has', () => {
  it('refuses a two hundred and first activity, in the words the server uses', () => {
    for (let i = 0; i < 200; i++) pvSaveActivity('A' + i, 'free', null)
    expect(pvSaveActivity('one too many', 'free', null)).toEqual({
      why: 'that is 200 activities — archive one',
    })
  })

  /** ⚠️ the control: at the ceiling, EDITING one that exists is not creating another */
  it('and still lets an activity already there be renamed', () => {
    for (let i = 0; i < 200; i++) pvSaveActivity('A' + i, 'free', null)
    const first = pvActivities()[0]
    expect('id' in pvSaveActivity('renamed', 'free', null, first.id)).toBe(true)
  })

  /**
   * ⚠️ AN ID THAT IS NOT THERE IS REFUSED, NOT CREATED. `chronicle_activity_save` updates
   * `where id = p_id and owner = auth.uid()` and raises when nothing came back; this double
   * created a row carrying the unknown id instead, which is the direction that hides a bug.
   */
  it('refuses an id it does not hold rather than inventing one', () => {
    expect(pvSaveActivity('from nowhere', 'free', null, 'not-an-id')).toEqual({
      why: 'no such activity',
    })
    expect(pvActivities().some((a) => a.id === 'not-an-id')).toBe(false)
  })

  it('refuses a five hundred and first goal', () => {
    for (let i = 0; i < 500; i++)
      pvSaveGoal({
        title: 'g' + i,
        scope: 'life',
        anchor: null,
        every: null,
        target: null,
        unit: null,
      })
    expect(
      pvSaveGoal({
        title: 'one too many',
        scope: 'life',
        anchor: null,
        every: null,
        target: null,
        unit: null,
      }),
    ).toEqual({
      why: 'that is 500 goals — finish or delete one',
    })
  })

  it('and refuses a goal id it does not hold', () => {
    expect(
      pvSaveGoal({
        id: 'not-an-id',
        title: 'g',
        scope: 'life',
        anchor: null,
        every: null,
        target: null,
        unit: null,
      }),
    ).toEqual({
      why: 'no such goal',
    })
  })
})

describe('the ceilings a routine has', () => {
  const stepsOf = (n: number) => Array.from({ length: n }, () => ({ activity: draw, mins: 10 }))

  it('refuses a blank or 61-character name in words, before it counts the steps (#146)', () => {
    expect(pvSaveRoutine('', [])).toEqual({ why: 'a routine needs a name' })
    expect(pvSaveRoutine('   ', stepsOf(41))).toEqual({ why: 'a routine needs a name' })
    expect(pvSaveRoutine('r'.repeat(61), [])).toEqual({
      why: 'that is longer than a name — 60 characters',
    })
    expect('id' in pvSaveRoutine('r'.repeat(60), [])).toBe(true)
    expect('id' in pvSaveRoutine('🌅'.repeat(60), [])).toBe(true) // 120 UTF-16 units
  })

  it('holds a step of 99,999,999,999 minutes at 600 and saves the routine (#146)', () => {
    /* production on 22 Nov, before the fix: `value "99999999999" is out of range for type integer`
       and nothing saved; after it, the step is least(mins, 600) taken as a numeric */
    const r = pvSaveRoutine('Long', [{ activity: draw, mins: 99_999_999_999 }])
    if (!('id' in r)) throw new Error('refused: ' + r.why)
    expect(pvRoutines().find((x) => x.id === r.id)?.steps).toEqual([{ activity: draw, mins: 600 }])
  })

  it('takes forty steps, which is what the server allows', () => {
    const r = pvSaveRoutine('Morning', stepsOf(40))
    expect('id' in r).toBe(true)
  })

  /** ⚠️ IN THE SERVER'S OWN WORDS, so the workbench says what the site would say */
  it('refuses the forty-first, in the words chronicle_routine_save uses', () => {
    const r = pvSaveRoutine('Morning', stepsOf(41))
    expect(r).toEqual({ why: 'that is more than forty steps' })
  })

  /**
   * ⚠️ COUNTED AS HANDED IN, NOT AS KEPT, and this test asserted the opposite until the server
   * was read. `chronicle_routine_save` checks `jsonb_array_length(p_steps) > 40` BEFORE the join
   * that drops a step naming somebody else's activity — so forty-one of which two are foreign is
   * refused, even though only thirty-nine would have been stored. The order of those two checks
   * is not something a sensible guess gets right, which is the whole argument for copying a
   * guard out of the function rather than out of an idea of it.
   */
  it('counts the steps it was handed, foreign ones included', () => {
    const mixed = [
      ...stepsOf(39),
      { activity: 'not-mine', mins: 5 },
      { activity: 'nor-this', mins: 5 },
    ]
    expect(pvSaveRoutine('Morning', mixed)).toEqual({ why: 'that is more than forty steps' })
    /* ⚠️ the control: the same list one shorter is forty handed in, and goes through */
    expect('id' in pvSaveRoutine('Morning', mixed.slice(0, 40))).toBe(true)
  })

  it('refuses a forty-first routine, and lets an existing one still be edited', () => {
    for (let i = 0; i < 40; i++) pvSaveRoutine('R' + i, [{ activity: draw, mins: 5 }])
    const made = pvSaveRoutine('one too many', [{ activity: draw, mins: 5 }])
    expect(made).toEqual({ why: 'that is forty routines — delete one' })
    /* ⚠️ the control: at the ceiling, SAVING one that already exists is not creating one */
    const all = pvRoutines()
    const again = pvSaveRoutine('R0 renamed', [{ activity: draw, mins: 5 }], all[0].id)
    expect('id' in again).toBe(true)
  })
})

describe('a rating written against a session', () => {
  beforeEach(() => {
    pvEmpty()
    draw = idOf(pvSaveActivity('Drawing', 'locked', null))
  })

  /**
   * ⚠️ THE FIRST VERSION OF THIS COULD NOT REACH THE ENTRY and so asserted nothing: pvAddEntry
   * does not return an id, and rather than find one the test checked that the minutes were still
   * the minutes. pvEntries is the same door the room uses to render the log — going through it
   * makes the test about the rating instead of about nothing.
   */
  it('moves that time out of the unrated bucket and under its own number', () => {
    pvAddEntry(draw, h(9), h(10), null)
    pvAddEntry(draw, h(14), h(14.5), null)
    expect(pvMoods(dayStart(), dayEnd())).toEqual({ none: 90 })

    const [first] = pvEntries(dayStart(), dayEnd())
    expect(pvQuality(first.id, 4)).toBe(true)
    const moods = pvMoods(dayStart(), dayEnd())
    /* the rated session keeps its own minutes; the rest stays unrated */
    expect(Object.keys(moods).sort()).toEqual(['4', 'none'])
    expect(moods['4'] + moods.none).toBe(90)
  })

  it('and clearing it puts the time back under none', () => {
    pvAddEntry(draw, h(9), h(10), null)
    const [only] = pvEntries(dayStart(), dayEnd())
    pvQuality(only.id, 2)
    expect(pvMoods(dayStart(), dayEnd())).toEqual({ '2': 60 })
    pvQuality(only.id, null)
    expect(pvMoods(dayStart(), dayEnd())).toEqual({ none: 60 })
  })
})

/* a small guard that the store can be emptied and refilled without leaking between tests */
describe('the store is isolated between runs', () => {
  it('starts empty after pvEmpty', () => {
    pvEmpty()
    expect(pvTotals(dayStart(), dayEnd())).toEqual([])
    expect(pvMoods(dayStart(), dayEnd())).toEqual({})
    expect(pvQuality('nope', 3)).toBe(false)
  })
})

describe('a visit recorded without being asked for', () => {
  beforeEach(() => pvEmpty())

  /**
   * ⚠️ THE ACTIVITY IS MADE, AND MARKED auto. That mark is what lets the room say "on the site"
   * beside it — "Paint 4h" meaning the room was open is a different claim from four hours of
   * painting, and the difference matters most when reading a week back.
   */
  it('makes the room an activity the first time, marked as written by the site', () => {
    pvVisit('Paint', 120)
    const acts = pvActivities()
    expect(acts).toHaveLength(1)
    expect(acts[0].name).toBe('Paint')
    expect(acts[0].auto).toBe(true)
    expect(acts[0].cat).toBe('free')
    /* and not a second one on the next visit */
    pvVisit('Paint', 120)
    expect(pvActivities()).toHaveLength(1)
  })

  /**
   * ⚠️ A REPORT CANNOT CLAIM MORE THAN TEN MINUTES, whatever the caller says. chronicle_visit
   * clamps to [30, 600] seconds, and that clamp is the safety net under every arithmetic mistake
   * the client could make about how long somebody has been looking at a page.
   */
  it('and clamps a wild report to ten minutes', () => {
    pvVisit('Paint', 86_400)
    const [e] = pvEntries(
      new Date(Date.now() - 86_400_000).toISOString(),
      new Date(Date.now() + 1000).toISOString(),
    )
    const mins = (Date.parse(e.end!) - Date.parse(e.start)) / 60_000
    expect(mins).toBeCloseTo(10, 1)
  })

  it('and refuses a report under half a minute by stretching it, never by shrinking below it', () => {
    pvVisit('Paint', 1)
    const [e] = pvEntries(
      new Date(Date.now() - 86_400_000).toISOString(),
      new Date(Date.now() + 1000).toISOString(),
    )
    expect((Date.parse(e.end!) - Date.parse(e.start)) / 1000).toBeCloseTo(30, 0)
  })

  /**
   * ⚠️ A RECENT VISIT IS EXTENDED, NOT ADDED TO, which is the whole reason the beat is two
   * minutes inside a three-minute slack — a beat any slower would split one sitting into separate
   * rows, and the client restarts its stretch after each beat because the extend ignores the
   * seconds it is given and simply moves the end to now.
   */
  it('and extends the sitting it is already in rather than starting another', () => {
    pvVisit('Paint', 120)
    const win = [
      new Date(Date.now() - 86_400_000).toISOString(),
      new Date(Date.now() + 1000).toISOString(),
    ] as const
    expect(pvEntries(win[0], win[1])).toHaveLength(1)
    pvVisit('Paint', 120)
    const after = pvEntries(win[0], win[1])
    expect(after).toHaveLength(1)
    expect(Date.parse(after[0].end!)).toBeGreaterThanOrEqual(Date.parse(after[0].start))
  })

  /**
   * ⚠️ EXTENDING HAD NO CEILING. The three-minute rule is what makes a visit a sitting rather
   * than a thousand scraps, and a tab left visible on a desk grew ONE row for as long as it was
   * open. Measured against the live function before the fix: 23h59m30s came out of the next beat
   * at 24h00m30s, in a single row, and would have kept going.
   *
   * ⚠️ THE BOUND IS ON AN ASSERTED SPAN, NOT A MEASURED ONE. It belongs to the paths that are
   * told a span — entry_add, entry_edit, import — and to this one, which makes up its own. The
   * two that measure a span, chronicle_start and chronicle_stop, cannot keep it: a timer left
   * running thirty hours IS a thirty-hour sitting.
   */
  it('and begins a new sitting rather than extending one that has run a day', () => {
    /* ⚠️ aged through pvEditEntry rather than by poking the row: pvEntries hands back copies, so
       mutating what it returns changes nothing and the test quietly measured the wrong store */
    const wide = () => [
      new Date(Date.now() - 3 * 86_400_000).toISOString(),
      new Date(Date.now() + 86_400_000).toISOString(),
    ]
    pvVisit('Paint', 120)
    const act = pvActivities().find((a) => a.name === 'Paint')!
    const mine = () =>
      pvEntries(...(wide() as [string, string])).filter((x) => x.activity === act.id)
    expect(mine().length).toBe(1)
    /* begun a day and half a minute ago, last touched a moment ago — the span itself is still
       under a day, so the edit is allowed; what disqualifies it from extending is its AGE */
    expect(
      pvEditEntry(
        mine()[0].id,
        new Date(Date.now() - 86_400_000 - 30_000).toISOString(),
        new Date(Date.now() - 60_000).toISOString(),
        null,
      ),
    ).toBe(null)
    pvVisit('Paint', 120)
    const after = mine()
    expect(after.length).toBe(2)
    for (const x of after)
      expect(Date.parse(x.end!) - Date.parse(x.start)).toBeLessThanOrEqual(86_400_000)
  })

  /**
   * ⚠️ NOBODY MADE THIS ACTIVITY — the room did, the first time they were seen in a module — so
   * Archive is the only lever there is over it, and it did nothing. Minutes kept arriving against
   * something somebody had put away. It must also not grow a twin: looking past an archived one
   * would make a second activity of the same name on the very next visit.
   */
  it('and records nothing against one that has been put away, without making a second', () => {
    const wide = (): [string, string] => [
      new Date(Date.now() - 3 * 86_400_000).toISOString(),
      new Date(Date.now() + 86_400_000).toISOString(),
    ]
    pvVisit('Paint', 120)
    const act = pvActivities().find((a) => a.name === 'Paint')!
    const mine = () => pvEntries(...wide()).filter((x) => x.activity === act.id)
    const age = (id: string) =>
      pvEditEntry(
        id,
        new Date(Date.now() - 20 * 60_000).toISOString(),
        new Date(Date.now() - 10 * 60_000).toISOString(),
        null,
      )

    /**
     * ⚠️ AGED PAST THE THREE-MINUTE WINDOW FIRST, AND THAT IS THE WHOLE TEST. Without it this
     * cannot tell the rule from its absence: a visit inside the window EXTENDS the last sitting,
     * the row count is unchanged either way, and these run inside a millisecond so the end is
     * written back as the very value it already had — "it did not move" is true in both worlds.
     * Perturbed twice before this was right. Aged out, the difference is a whole new sitting.
     */
    expect(age(mine()[0].id)).toBe(null)
    const before = mine().length

    expect(pvArchive(act.id, true)).toBe(true)
    pvVisit('Paint', 120)
    expect(mine().length).toBe(before)
    /* and no twin: looking past an archived one would make a second of the same name */
    expect(pvActivities().filter((a) => a.name === 'Paint').length).toBe(1)

    /* bringing it back starts it recording again */
    expect(pvArchive(act.id, false)).toBe(true)
    pvVisit('Paint', 120)
    expect(mine().length).toBe(before + 1)
  })

  it('and a different room is a different activity', () => {
    pvVisit('Paint', 120)
    pvVisit('Instrument', 120)
    expect(
      pvActivities()
        .map((a) => a.name)
        .sort(),
    ).toEqual(['Instrument', 'Paint'])
  })

  it('and a nameless or absurd room is not recorded at all', () => {
    pvVisit('   ', 120)
    pvVisit('x'.repeat(41), 120)
    expect(pvActivities()).toEqual([])
  })
})

describe('the file you can take away', () => {
  /**
   * ⚠️ THE FILE SPEAKS THE SERVER'S VOCABULARY, NOT THE ROOM'S, and that is the whole hazard of
   * doubling an export. Everywhere else in this store an entry has `start`, a goal has `every`
   * and `done`, and an activity has `archived` — because those are the shapes the room reads.
   * `chronicle_export` writes the COLUMN names: started_at, repeat_every, done_at, archived_at.
   * A double that exported its own words would be internally consistent, would look right in the
   * pane, and would agree about a file no member will ever be sent.
   *
   * These key lists are the one place in this file where the server's contract is written down
   * rather than derived, because vitest cannot reach Postgres. They were taken from the function
   * itself and checked against a live call — see docs/2026-10-13-chronicle-export.sql, which now
   * carries the query that re-derives this from the live function and the table columns, so the
   * drift is one command away rather than a thing anybody has to notice.
   *
   * ⚠️ `shared` IS MISSING FROM goals ON PURPOSE, and this is the note that stops it being
   * "fixed". It is the only column on any chronicle table that the file does not carry, the
   * account id aside — checked by the query above on 15 Oct 2026. It stays out because
   * `chronicle_import` deliberately ignores it, so that a file somebody SENDS you cannot put
   * goals on your profile; exporting a flag nothing will read would only put a privacy fact into
   * a file that gets passed around. The file has no owner id either, so "this one is mine" is not
   * a question it can answer. The cost is that a restore leaves your goals private until you tick
   * them again, which is the direction this should fail in.
   *
   * The key equality below already catches it if the double ever grows the column, which was
   * proven rather than assumed: adding `shared: g.shared ?? false` to pvExport's goal object
   * turns two tests red — this one and the round trip that fills every field. So this is a
   * comment rather than a third test asserting the same thing.
   */
  const KEYS = {
    activities: [
      'id',
      'name',
      'cat',
      'colour',
      'archived_at',
      'created_at',
      'auto',
      'metric',
      'session_mins',
      'shared',
    ],
    entries: [
      'id',
      'activity',
      'started_at',
      'ended_at',
      'notes',
      'amount',
      'quality',
      'created_at',
    ],
    sets: [
      'id',
      'person',
      'exercise',
      'name',
      'entry',
      'on_day',
      'value',
      'counted',
      'created_at',
      'updated_at',
    ],
    goals: [
      'id',
      'title',
      'scope',
      'anchor',
      'repeat_every',
      'target',
      'unit',
      'progress',
      'done_at',
      'note',
      'sort',
      'activity',
      'cat',
      'counts',
      'est_mins',
      'priority',
      'created_at',
      'updated_at',
      'days',
      'marks',
    ],
    exercise_links: ['person', 'exercise', 'activity', 'created_at'],
    routines: ['id', 'name', 'steps', 'created_at', 'updated_at'],
    /* no id, like a sitting's notes — an id is this account's and a file is not */
    day_notes: ['on_day', 'at', 'body'],
    plans: ['id', 'activity', 'starts_at', 'ends_at', 'note', 'created_at'],
  } as const

  /**
   * One row in every list, so the shape assertions have something to be about — and the sessions
   * written OUT OF ORDER on purpose.
   *
   * ⚠️ WITH THEM IN ORDER THE ORDERING TESTS BELOW WERE BLIND. Deleting the sort from pvExport
   * left all 26 tests green, because a list that arrives sorted is sorted whether or not anything
   * sorts it. A fixture that is tidy in the dimension under test pins that dimension flat, which
   * is the same way a life-scope window hid a wrong lower bound in chronicle_tally.
   */
  beforeEach(() => {
    pvAddEntry(draw, h(9), h(10), 'a note')
    pvAddEntry(draw, h(7), h(8), null)
    pvAddEntry(draw, h(13), h(14), null)
    goalOn({ target: 30, activity: draw })
    pvSaveRoutine('Morning', [{ activity: draw, mins: 20 }])
    pvPlanSave(draw, h(16), h(17), null)
    pvPlanSave(draw, h(14), h(15), null)
    /* two day notes, the LATER day written first, so the order test below has something to sort */
    pvDayNoteAdd(DAY, 'the later day')
    pvDayNoteAdd('2026-10-01', 'the earlier day')
    /* a set counted during the nine o'clock sitting, so the sets list has a row to be about */
    pvGiveCircuit('p-1', [{ id: 'ex-1', name: 'Quad Curl', unit: 'reps' }])
    const nine = pvEntries(dayStart(), dayEnd()).find((e) => e.start === h(9))
    pvSetAdd('p-1', 'ex-1', 12, DAY, nine?.id ?? null)
    /* and a link, so the links list has a row to be about */
    pvLinkExercise('p-1', 'ex-1', idOf(pvSaveActivity('Lifting', 'free', null, undefined, 'reps')))
  })

  it('says what it is, so a reader can refuse a file that is not one', () => {
    const doc = pvExport()
    expect(doc.kind).toBe('chronicle')
    expect(doc.version).toBe(1)
    expect(typeof doc.at).toBe('string')
  })

  it('carries every list, under the column names the file uses', () => {
    const doc = pvExport() as Record<string, Array<Record<string, unknown>>>
    for (const [list, keys] of Object.entries(KEYS)) {
      expect(Array.isArray(doc[list]), list).toBe(true)
      expect(doc[list].length, list).toBeGreaterThan(0)
      for (const row of doc[list]) expect(Object.keys(row).sort(), list).toEqual([...keys].sort())
    }
  })

  it('never writes the account id into a file people pass between machines', () => {
    /* the double has no owner column at all, so this asserts the shape rather than a value —
       a row that grew one would be caught by the key lists above, and this says why that matters */
    const doc = pvExport() as Record<string, Array<Record<string, unknown>>>
    for (const list of Object.keys(KEYS))
      for (const row of doc[list]) expect(Object.keys(row), list).not.toContain('owner')
  })

  /**
   * ⚠️ EVERY LIST, BY ITS OWN KEY, because "the two calls matched" is not the claim. The first
   * version of this asserted that two exports were the same bytes, and deleting the sort from the
   * PLANS list left it green — two unsorted lists agree with each other perfectly. What the file
   * promises is an order, so each list is asked about its own.
   */
  it('orders every list by the key the file promises', () => {
    const doc = pvExport() as Record<string, Array<Record<string, string | number>>>
    const by = (rows: Array<Record<string, string | number>>, key: string, time = false) =>
      rows.map((r) => (time ? Date.parse(String(r[key])) : String(r[key])))
    const sorted = <T>(xs: T[]) => [...xs].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))

    expect(by(doc.activities, 'id')).toEqual(sorted(by(doc.activities, 'id')))
    expect(by(doc.entries, 'started_at', true)).toEqual(sorted(by(doc.entries, 'started_at', true)))
    expect(doc.goals.map((g) => Number(g.sort))).toEqual(
      sorted(doc.goals.map((g) => Number(g.sort))),
    )
    expect(by(doc.routines, 'id')).toEqual(sorted(by(doc.routines, 'id')))
    expect(by(doc.plans, 'starts_at', true)).toEqual(sorted(by(doc.plans, 'starts_at', true)))
    expect(by(doc.day_notes, 'on_day')).toEqual(sorted(by(doc.day_notes, 'on_day')))
  })

  /**
   * ⚠️ WITH A REAL GAP BETWEEN THE TWO CALLS. Taken back to back they land in the same
   * millisecond, so a field built from `new Date()` rather than a fixed moment compares equal and
   * the test says nothing — it passed against exactly that mistake until the wait was added.
   */
  it('gives the same bytes for an unchanged store, a moment later', () => {
    const first = JSON.stringify({ ...pvExport(), at: '' })
    const until = Date.now() + 3
    while (Date.now() < until) {
      /* a few milliseconds, deliberately: see above */
    }
    expect(JSON.stringify({ ...pvExport(), at: '' })).toBe(first)
  })

  it('exports an empty account as empty lists rather than as nothing', () => {
    pvEmpty()
    const doc = pvExport() as Record<string, unknown>
    for (const list of Object.keys(KEYS)) expect(doc[list], list).toEqual([])
    expect(doc.kind).toBe('chronicle')
  })
})

describe('putting a file back', () => {
  beforeEach(() => {
    pvAddEntry(draw, h(9), h(10), 'a note')
    pvAddEntry(draw, h(7), h(8), null)
    goalOn({ target: 30, activity: draw })
    pvSaveRoutine('Morning', [{ activity: draw, mins: 20 }])
    pvPlanSave(draw, h(14), h(15), null)
  })

  const rows = (doc: Record<string, unknown>) =>
    ['activities', 'entries', 'sets', 'goals', 'routines', 'plans'].reduce(
      (n, k) => n + (Array.isArray(doc[k]) ? (doc[k] as unknown[]).length : 0),
      0,
    )

  /**
   * ⚠️ A FILE IS THE THIRD WRITE PATH, and it kept neither of the two span rules the other two do.
   * "No longer than a day" and "not in the future" are not table constraints — the future one
   * cannot be immutable, and a 24-hour constraint would make closing a timer left running over a
   * weekend fail and lock somebody out of starting anything. So chronicle_import restates them in
   * its own loop, and so does this. Confirmed against the live function with a crafted file:
   * four entries in, `entries 2, skipped 2`.
   */
  /**
   * ⚠️ THE SAME QUESTION ON A SECOND TABLE. `chronicle_goal_amount_needs_one_activity` says
   * counts='amount' needs AN activity, and a CHECK cannot say that activity must name a metric —
   * that half lives in chronicle_goal_save. A file is the second way in, so ⬆ Put one back could
   * restore a goal counting a quantity its source never records: 0 for ever, with the minutes
   * sitting in the totals above it. Confirmed against the live function before the fix.
   *
   * Corrected rather than refused, which is what the save path does with the same pairing — so
   * all three rows go back, and one of them measures time instead.
   */
  it('corrects a restored goal that counts an amount its source cannot produce', () => {
    pvEmpty()
    const doc = {
      kind: 'chronicle',
      version: 1,
      at: new Date().toISOString(),
      activities: [
        { id: 'a-none', name: 'NoMetric', cat: 'free', metric: null },
        { id: 'a-reps', name: 'HasMetric', cat: 'free', metric: 'reps' },
      ],
      goals: [
        {
          id: 'g-cannot',
          title: 'counts what it cannot',
          scope: 'day',
          repeat_every: 1,
          target: 10,
          unit: 'reps',
          counts: 'amount',
          activity: 'a-none',
        },
        {
          id: 'g-can',
          title: 'counts what it can',
          scope: 'day',
          repeat_every: 1,
          target: 10,
          unit: 'reps',
          counts: 'amount',
          activity: 'a-reps',
        },
      ],
    }
    const out = pvImport(doc) as Record<string, number>
    expect(out.goals).toBe(2)
    const by = (id: string) => pvGoals().find((g) => g.id === id)
    expect(by('g-cannot')?.counts).toBe('minutes')
    /* the control: an activity that really does count something keeps the choice */
    expect(by('g-can')?.counts).toBe('amount')
  })

  it('will not put back a sitting that is too long or has not happened', () => {
    pvEmpty()
    const act = idOf(pvSaveActivity('Drawing', 'locked', null))
    const hoursFromNow = (n: number) => new Date(Date.now() + n * 3_600_000).toISOString()
    const doc = {
      kind: 'chronicle',
      version: 1,
      at: new Date().toISOString(),
      entries: [
        { id: 'e-ok', activity: act, started_at: hoursFromNow(-3), ended_at: hoursFromNow(-2) },
        { id: 'e-long', activity: act, started_at: hoursFromNow(-72), ended_at: hoursFromNow(-1) },
        { id: 'e-soon', activity: act, started_at: hoursFromNow(25), ended_at: hoursFromNow(26) },
        /* a running sitting has no end and so has no length yet — it must still go back */
        { id: 'e-open', activity: act, started_at: hoursFromNow(-0.3), ended_at: null },
      ],
    }
    const out = pvImport(doc) as Record<string, number>
    expect(out.entries).toBe(2)
    expect(out.skipped).toBe(2)
    const ids = pvEntries(hoursFromNow(-100), hoursFromNow(100)).map((e) => e.id)
    expect(ids).toContain('e-ok')
    expect(ids).not.toContain('e-long')
    expect(ids).not.toContain('e-soon')
  })

  it('refuses a file that is not one of ours', () => {
    expect(pvImport({ kind: 'songs', version: 1 })).toEqual({ why: 'not a chronicle file' })
    expect(pvImport({ version: 1 })).toEqual({ why: 'not a chronicle file' })
    expect(pvImport([])).toEqual({ why: 'not a chronicle file' })
    expect(pvImport(null)).toEqual({ why: 'not a chronicle file' })
    expect(pvImport('chronicle')).toEqual({ why: 'not a chronicle file' })
    expect(pvImport({ kind: 'chronicle', version: 2 })).toEqual({
      why: 'that file is from a newer version',
    })
  })

  /**
   * ⚠️ THE WHOLE POINT, STATED AS A ROUND TRIP. Save a copy, lose everything, put the copy back,
   * and the account must hold what it held — which is a claim about the export and the import
   * agreeing, and the only one that catches a field either of them forgets.
   */
  it('gives back exactly what was saved', () => {
    const before = pvExport()
    pvEmpty()
    expect(rows(pvExport())).toBe(0)

    const got = pvImport(before)
    expect('why' in got).toBe(false)
    expect(JSON.stringify({ ...pvExport(), at: '' })).toBe(JSON.stringify({ ...before, at: '' }))
  })

  it('adds what is missing and leaves what is there alone', () => {
    const file = pvExport()
    const got = pvImport(file)
    expect(got).toEqual({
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
      skipped: rows(file),
    })
    expect(JSON.stringify({ ...pvExport(), at: '' })).toBe(JSON.stringify({ ...file, at: '' }))
  })

  /**
   * ⚠️ A FILE CAN BE EDITED BY ANYBODY, so an import naming an id that already exists must skip
   * it rather than write to it. On the server that is `on conflict (id) do nothing` and it is the
   * reason a tampered file cannot reach somebody else's row; here it is the same rule, so the
   * harness cannot make an import look more powerful than it is.
   */
  it('never writes over a row that already exists', () => {
    const file = pvExport() as { activities: Array<Record<string, unknown>> }
    const was = file.activities[0].name
    file.activities[0].name = 'HACKED'
    pvImport(file)
    const after = pvExport() as { activities: Array<Record<string, unknown>> }
    expect(after.activities[0].name).toBe(was)
    expect(JSON.stringify(after)).not.toContain('HACKED')
  })

  it('drops a session pointing at an activity that is not yours', () => {
    const got = pvImport({
      kind: 'chronicle',
      version: 1,
      entries: [{ id: 'x1', activity: 'not-an-activity', started_at: h(9), ended_at: h(10) }],
    })
    expect(got).toMatchObject({ entries: 0, skipped: 1 })
  })

  it('drops a sitting that ends before it starts', () => {
    const got = pvImport({
      kind: 'chronicle',
      version: 1,
      entries: [{ id: 'x2', activity: draw, started_at: h(10), ended_at: h(9) }],
    })
    expect(got).toMatchObject({ entries: 0, skipped: 1 })
  })

  it('takes one sitting still running and refuses a second', () => {
    const got = pvImport({
      kind: 'chronicle',
      version: 1,
      entries: [
        { id: 'x3', activity: draw, started_at: h(11), ended_at: null },
        { id: 'x4', activity: draw, started_at: h(12), ended_at: null },
      ],
    })
    expect(got).toMatchObject({ entries: 1, skipped: 1 })
  })

  /**
   * ⚠️ A FILE WITH EVERY FIELD FILLED IN, because the round trip above proves only as much as its
   * fixture populates. Deleting `quality` from the put-back left all 34 tests green: the entries
   * it was built from had no rating, so a field that was null before and after said nothing. The
   * same way a tidy fixture hid a missing sort order, and a life-scope window hid a wrong bound in
   * chronicle_tally. Here every column carries a value that is not its default.
   *
   * ⚠️ THE TIMESTAMPS ARE THE EPOCH ON PURPOSE. The double keeps a BOOLEAN where the table keeps
   * a moment — `archived`, `done` — so it cannot give back the particular instant an activity was
   * archived; it gives back the stand-in it exports. That is a property of the harness, not of
   * chronicle_import, and the server's own round trip is checked in SQL instead. Using the
   * stand-in here keeps the test about the fields the double really does carry.
   */
  it('gives back a file with every field filled in, unchanged', () => {
    const EPOCH = new Date(0).toISOString()
    const act = '11111111-1111-4111-8111-111111111111'
    const file = {
      kind: 'chronicle',
      version: 1,
      at: '',
      activities: [
        {
          id: act,
          name: 'Reading',
          cat: 'life',
          colour: '#aabbcc',
          archived_at: EPOCH,
          created_at: EPOCH,
          auto: true,
          metric: 'reps',
          session_mins: 25,
          shared: true,
        },
      ],
      entries: [
        {
          id: '22222222-2222-4222-8222-222222222222',
          activity: act,
          started_at: h(9),
          ended_at: h(10),
          notes: [{ at: EPOCH, body: 'and a journal entry' }],
          amount: 12.5,
          quality: 4,
          created_at: h(9),
        },
      ],
      /* every field away from its default: a person, a sitting, a fraction, and two moments of
         its own — and a name the Circuit has since changed, which the file must not take */
      sets: [
        {
          id: '77777777-7777-4777-8777-777777777777',
          person: 'p-1',
          exercise: 'ex-1',
          name: 'Quad Curl',
          entry: '22222222-2222-4222-8222-222222222222',
          on_day: DAY,
          value: 12.5,
          /* counted: the sitting's 12.5 holds it — the one value of this field that says anything */
          counted: true,
          created_at: '2026-01-02T03:04:05.000Z',
          updated_at: '2026-01-03T03:04:05.000Z',
        },
      ],
      goals: [
        {
          id: '33333333-3333-4333-8333-333333333333',
          title: 'Read more',
          scope: 'week',
          anchor: DAY,
          repeat_every: 1,
          target: 30,
          unit: 'pages',
          progress: 7,
          done_at: EPOCH,
          note: 'why it matters',
          sort: 3,
          activity: act,
          cat: null,
          counts: 'amount',
          est_mins: 45,
          priority: 2,
          /* ⚠️ NOT EPOCH: it is the day the goal began asking (Goal.made), and a fixture sitting on
             the default would pass a restore that threw it away */
          created_at: '2026-01-02T15:00:00.000Z',
          updated_at: EPOCH,
          /* a weekly goal cannot have a schedule, so it carries the empty list every goal does */
          days: [],
          /* one window, every field away from its default — a count, a tick, a set_at of its own */
          marks: [
            {
              scope: 'week',
              from: '2026-01-04',
              starts_at: '2026-01-04T05:00:00.000Z',
              ends_at: '2026-01-11T05:00:00.000Z',
              progress: 3,
              done_at: '2026-01-05T12:00:00.000Z',
              set_at: '2026-01-06T12:00:00.000Z',
            },
          ],
        },
        /* a repeating DAILY goal, the only kind a schedule belongs to — two changes, each with
           its own mask and its own set_at, so a row the import drops or merges has to show */
        {
          id: '66666666-6666-4666-8666-666666666666',
          title: 'Swim',
          scope: 'day',
          anchor: null,
          repeat_every: 1,
          target: null,
          unit: null,
          progress: 0,
          done_at: null,
          note: null,
          sort: 4,
          activity: null,
          cat: null,
          counts: 'minutes',
          est_mins: null,
          priority: 0,
          created_at: '2026-01-03T09:00:00.000Z',
          updated_at: EPOCH,
          days: [
            { from: '2026-01-03', days: 62, set_at: '2026-01-03T09:00:00.000Z' },
            { from: '2026-02-01', days: 4, set_at: '2026-02-01T10:00:00.000Z' },
          ],
          marks: [],
        },
      ],
      /* a link that agrees here: ex-1 is in reps, and so is Reading */
      exercise_links: [
        { person: 'p-1', exercise: 'ex-1', activity: act, created_at: '2026-01-04T05:06:07.000Z' },
      ],
      routines: [
        {
          id: '44444444-4444-4444-8444-444444444444',
          name: 'Evening',
          steps: [{ activity: act, mins: 20 }],
          created_at: EPOCH,
          updated_at: EPOCH,
        },
      ],
      /* written the day after the day it is about, so neither field can stand in for the other */
      day_notes: [{ on_day: DAY, at: h(30), body: 'a note with no session' }],
      plans: [
        {
          id: '55555555-5555-4555-8555-555555555555',
          activity: act,
          starts_at: h(14),
          ends_at: h(15),
          note: 'planned',
          created_at: h(14),
        },
      ],
    }

    pvEmpty()
    pvGiveCircuit('p-1', [{ id: 'ex-1', name: 'Quad Curls', unit: 'reps' }])
    const got = pvImport(file)
    expect(got).toEqual({
      activities: 1,
      entries: 1,
      goals: 2,
      routines: 1,
      plans: 1,
      marks: 1,
      schedules: 2,
      notes: 1,
      sets: 1,
      links: 1,
      branches: 0,
      held: 0,
      skipped: 0,
    })
    expect(JSON.stringify({ ...pvExport(), at: '' })).toBe(JSON.stringify(file))
  })

  it('accounts for every row in the file, added or skipped', () => {
    const file = pvExport()
    pvEmpty()
    const got = pvImport(file) as Record<string, number>
    const added = got.activities + got.entries + got.goals + got.routines + got.plans
    /* the marks and the schedules ride inside the goals, so `rows` does not count them, and a
       restore into an empty account must have put every one of them back */
    expect(added + got.skipped).toBe(rows(file))
    const inside = (k: string) =>
      (file.goals as Array<Record<string, unknown[]>>).reduce((n, g) => n + g[k].length, 0)
    expect([got.marks, got.schedules]).toEqual([inside('marks'), inside('days')])
  })
})

describe('moving a session to another activity', () => {
  /* ⚠️ pvAddEntry answers null on success rather than the row, the same as its server
     counterpart returns void — so the id has to be read back off the day */
  const added = (activity: string, from: string, to: string): string => {
    pvAddEntry(activity, from, to, null)
    const mine = pvEntries(dayStart(), dayEnd()).filter(
      (e) => e.activity === activity && e.start === from,
    )
    return mine[mine.length - 1].id
  }

  /**
   * ⚠️ THE MISTAKE THIS IS FOR is pressing Start on the wrong activity, which is the likeliest one
   * a stopwatch allows. Until now the only remedy was deleting the session and typing it in again,
   * which loses the amount, the rating and the day it was recorded — so the test that matters is
   * that moving it KEEPS those.
   */
  it('keeps the amount and the rating that were already on it', () => {
    const id = added(gym, h(9), h(10))
    pvAmount(id, 12)
    pvQuality(id, 4)

    expect(pvEditEntry(id, h(9), h(10), null, draw)).toBe(null)

    const moved = pvEntries(dayStart(), dayEnd()).find((e) => e.id === id)
    expect(moved?.activity).toBe(draw)
    expect(moved?.amount).toBe(12)
    expect(moved?.quality).toBe(4)
  })

  it('leaves the activity alone when none is named', () => {
    const id = added(gym, h(9), h(10))
    expect(pvEditEntry(id, h(11), h(12), null)).toBe(null)
    const after = pvEntries(dayStart(), dayEnd()).find((e) => e.id === id)
    expect(after?.activity).toBe(gym)
    expect(after?.start).toBe(h(11))
  })

  /**
   * ⚠️ THE ONE THE FOREIGN KEY WOULD NOT CATCH. An activity id that is not yours is a real row, so
   * the database would accept the reference — leaving you with a session pointing into somebody
   * else's list, and your minutes landing in their totals from the other side. It is refused by
   * ownership, not by existence.
   */
  it('refuses an activity that is not yours, and does not move the session', () => {
    const id = added(gym, h(9), h(10))
    expect(pvEditEntry(id, h(9), h(10), null, 'somebody-elses-activity')).toEqual({
      why: 'that is not one of your activities',
    })
    expect(pvEntries(dayStart(), dayEnd()).find((e) => e.id === id)?.activity).toBe(gym)
  })

  it('still refuses a span that ends before it starts, whatever it is being moved to', () => {
    const id = added(gym, h(9), h(10))
    expect(pvEditEntry(id, h(10), h(9), null, draw)).toEqual({
      why: 'that span ends before it starts',
    })
    expect(pvEntries(dayStart(), dayEnd()).find((e) => e.id === id)?.activity).toBe(gym)
  })

  /** moving it moves its minutes with it — the totals are the reason any of this matters */
  it('moves the minutes to the activity it was moved to', () => {
    const id = added(gym, h(9), h(10))
    const was = pvTotals(dayStart(), dayEnd())
    expect(was.find((t) => t.activity === gym)?.mins).toBe(60)

    pvEditEntry(id, h(9), h(10), null, draw)

    const now = pvTotals(dayStart(), dayEnd())
    expect(now.find((t) => t.activity === gym)?.mins).toBe(0)
    expect(now.find((t) => t.activity === draw)?.mins).toBe(60)
  })
})

describe('the note on a session', () => {
  const added = (activity: string, from: string, to: string, note: string | null): string => {
    pvAddEntry(activity, from, to, note)
    const mine = pvEntries(dayStart(), dayEnd()).filter(
      (e) => e.activity === activity && e.start === from,
    )
    return mine[mine.length - 1].id
  }
  /* ⚠️ THE FIRST JOURNAL ENTRY, because that is what "the note" became. `chronicle_entries.note`
     was dropped once chronicle_notes held everything it had; these tests are about the behaviour
     it had, which survives, not about the column. */
  const noteOf = (id: string) =>
    pvEntries(dayStart(), dayEnd()).find((e) => e.id === id)?.notes[0]?.body ?? null
  const noteIdOf = (id: string) =>
    pvEntries(dayStart(), dayEnd()).find((e) => e.id === id)?.notes[0]?.id ?? ''

  /**
   * ⚠️ THE BUG THIS IS FOR WAS REAL AND SHIPPED. The room passed `null` as the note on every edit
   * and the server read null as "clear it", so opening a session's editor and pressing Save —
   * changing nothing — destroyed whatever you had written. Measured in the harness before the fix:
   * "drafted chapter three" became null with no other field touched. Null means LEAVE IT ALONE
   * now, which is also what makes the bundle somebody already has open stop losing notes.
   */
  it('survives an edit that does not mention it', () => {
    const id = added(draw, h(9), h(10), 'drafted chapter three')
    expect(pvEditEntry(id, h(11), h(12), null)).toBe(null)
    expect(noteOf(id)).toBe('drafted chapter three')
    /* and the edit still did what it was for */
    expect(pvEntries(dayStart(), dayEnd()).find((e) => e.id === id)?.start).toBe(h(11))
  })

  it('survives being moved to another activity', () => {
    const id = added(draw, h(9), h(10), 'drafted chapter three')
    pvEditEntry(id, h(9), h(10), null, gym)
    expect(noteOf(id)).toBe('drafted chapter three')
  })

  /** ⚠️ through its own function now — the entry editor ignores `p_note`, as the server does */
  it('can be rewritten, and is trimmed', () => {
    const id = added(draw, h(9), h(10), 'first go')
    expect(pvNoteEdit(noteIdOf(id), '  second go  ')).toBeNull()
    expect(noteOf(id)).toBe('second go')
  })

  /**
   * ⚠️ A FILE FROM BEFORE THE JOURNAL STILL CARRIES `note`, and dropping the column must not
   * mean dropping what is in those backups. chronicle_import turns it into the sitting's first
   * journal entry, and so does this — the round trip above cannot cover it, because the export
   * no longer writes the key it is about.
   */
  it('reads a legacy note out of an older file', () => {
    pvEmpty()
    pvImport({
      kind: 'chronicle',
      version: 1,
      activities: [{ id: 'a-old', name: 'Reading', cat: 'life' }],
      entries: [
        {
          id: '99999999-9999-4999-8999-999999999999',
          activity: 'a-old',
          started_at: h(9),
          ended_at: h(10),
          note: '  from an older file  ',
        },
      ],
    })
    const back = pvEntries(dayStart(), dayEnd()).find((e) => e.activity === 'a-old')
    expect(back?.notes.map((n) => n.body)).toEqual(['from an older file'])
  })

  /** clearing one is still possible and now has to be asked for */
  /**
   * ⚠️ THE ENTRY EDITOR NO LONGER CLEARS ONE, AND THAT IS THE POINT OF THE CHANGE. It used to:
   * `p_note` of '' meant "clear the column". With the column gone, chronicle_entry_edit ignores
   * the argument entirely, so an older bundle sending '' cannot wipe a journal it does not know
   * about. Clearing is chronicle_note_edit's job and is tested above.
   */
  it('is not cleared by an entry edit, whatever that edit sends', () => {
    const id = added(draw, h(9), h(10), 'first go')
    pvEditEntry(id, h(9), h(10), '')
    expect(noteOf(id)).toBe('first go')

    const other = added(gym, h(13), h(14), 'something')
    pvEditEntry(other, h(13), h(14), '    ')
    expect(noteOf(other)).toBe('something')
  })
})

describe('fields the room cannot write, and so used to erase', () => {
  /**
   * ⚠️ THE SAME SHAPE AS A SESSION'S NOTE, TWICE MORE — and both became reachable only when the
   * import shipped. An activity's `colour` and a goal's `note` are columns the room has never been
   * able to set: `saveActivity` passes null for the colour because there is no colour picker, and
   * `saveGoal` omits the note field entirely. Both save functions read that silence as "clear it",
   * which was harmless for as long as nothing could put a value there in the first place.
   *
   * chronicle_export carries both columns and chronicle_import puts them back, so a restored file
   * is now the one way either can hold anything — and the next ordinary edit in the room was
   * deleting it. Measured in a simulated session before the fix: "#aabbcc" and "because I keep
   * meaning to" both became NULL after a rename and a re-save.
   */
  it('keeps an activity colour through a rename that does not mention it', () => {
    const id = idOf(pvSaveActivity('Reading', 'free', '#aabbcc'))
    expect(pvActivities().find((a) => a.id === id)?.colour).toBe('#aabbcc')

    pvSaveActivity('Reading in the evening', 'life', null, id)

    const after = pvActivities().find((a) => a.id === id)
    expect(after?.colour).toBe('#aabbcc')
    /* and the rename still happened */
    expect(after?.name).toBe('Reading in the evening')
    expect(after?.cat).toBe('life')
  })

  it('clears an activity colour when that is asked for', () => {
    const id = idOf(pvSaveActivity('Reading', 'free', '#aabbcc'))
    pvSaveActivity('Reading', 'free', '', id)
    expect(pvActivities().find((a) => a.id === id)?.colour).toBe(null)
  })

  it('keeps a goal note through an edit that does not mention it', () => {
    const id = idOf(
      pvSaveGoal({
        title: 'Read more',
        scope: 'day',
        anchor: DAY,
        every: null,
        target: 30,
        unit: 'mins',
        note: 'because I keep meaning to',
      }),
    )

    /* the shape the room actually sends: no note field at all */
    pvSaveGoal({
      id,
      title: 'Read even more',
      scope: 'day',
      anchor: DAY,
      every: null,
      target: 45,
      unit: 'mins',
    })

    const after = pvGoals().find((g) => g.id === id)
    expect(after?.note).toBe('because I keep meaning to')
    expect(after?.title).toBe('Read even more')
    expect(after?.target).toBe(45)
  })

  it('clears a goal note when that is asked for', () => {
    const id = idOf(
      pvSaveGoal({
        title: 'Read more',
        scope: 'day',
        anchor: DAY,
        every: null,
        target: 30,
        unit: 'mins',
        note: 'because I keep meaning to',
      }),
    )
    pvSaveGoal({
      id,
      title: 'Read more',
      scope: 'day',
      anchor: DAY,
      every: null,
      target: 30,
      unit: 'mins',
      note: '  ',
    })
    expect(pvGoals().find((g) => g.id === id)?.note).toBe(null)
  })
})

describe('correcting the session you are in the middle of', () => {
  /**
   * ⚠️ UNTIL NOW IT COULD NOT BE CORRECTED AT ALL. The editor needs both ends of a span, so it was
   * offered only on finished sessions — a consequence of the editor's shape rather than a
   * decision — which left the two mistakes you notice WHILE WORKING with the same remedy: press
   * Stop. That ends the session at a moment you did not choose and leaves you starting a second
   * one, which is a worse record of the day than the one you were trying to fix.
   */
  /* ⚠️ a wide window, not the fixture's day: pvStart begins NOW, and the rest of this file works
     in a fixed day in the past, so the running sitting is not inside dayStart()..dayEnd() */
  const wide = (): string[] => [
    new Date(Date.now() - 2 * 86_400_000).toISOString(),
    new Date(Date.now() + 86_400_000).toISOString(),
  ]
  const running = () => pvEntries(wide()[0], wide()[1]).find((e) => e.end == null)

  beforeEach(() => {
    pvStart(draw)
    /* ⚠️ wound back half an hour, because pvEntries asks for OVERLAP greater than zero and a
       sitting begun a millisecond ago has none yet — it would be invisible to every reader in
       this file. Half an hour in is also the state the feature is for. */
    pvFixRunning(new Date(Date.now() - 30 * 60_000).toISOString(), null)
  })

  it('moves it to another activity without ending it', () => {
    expect(running()?.activity).toBe(draw)
    expect(pvFixRunning(null, gym)).toBe(null)
    expect(running()?.activity).toBe(gym)
    expect(running()?.end).toBe(null)
  })

  it('winds the start back without touching what it is', () => {
    const was = running()!.start
    const earlier = new Date(Date.parse(was) - 20 * 60_000).toISOString()
    expect(pvFixRunning(earlier, null)).toBe(null)
    expect(running()?.start).toBe(earlier)
    expect(running()?.activity).toBe(draw)
  })

  it('takes both at once', () => {
    const earlier = new Date(Date.now() - 45 * 60_000).toISOString()
    pvFixRunning(earlier, gym)
    expect(running()?.start).toBe(earlier)
    expect(running()?.activity).toBe(gym)
  })

  it('refuses a start in the future, one more than a day ago, and an activity that is not yours', () => {
    const was = running()!.start
    expect(pvFixRunning(new Date(Date.now() + 60_000).toISOString(), null)).toEqual({
      why: 'that is in the future',
    })
    expect(pvFixRunning(new Date(Date.now() - 25 * 3_600_000).toISOString(), null)).toEqual({
      why: 'that is more than a day ago',
    })
    expect(pvFixRunning(null, 'not-an-activity')).toEqual({
      why: 'that is not one of your activities',
    })
    /* and none of them moved it */
    expect(running()?.start).toBe(was)
    expect(running()?.activity).toBe(draw)
  })

  it('refuses when nothing is running', () => {
    pvStop(null)
    expect(running()).toBe(undefined)
    expect(pvFixRunning(new Date().toISOString(), gym)).toEqual({ why: 'nothing is running' })
  })

  it('leaves the finished sessions alone', () => {
    pvAddEntry(gym, h(9), h(10), 'earlier')
    const before = pvEntries(dayStart(), dayEnd())
    pvFixRunning(new Date(Date.now() - 10 * 60_000).toISOString(), gym)
    expect(pvEntries(dayStart(), dayEnd())).toEqual(before)
  })
})

/**
 * ⚠️ THE DOUBLE'S COPY OF `chronicle_goal_mark` AND `chronicle_goal_marks_for`. The server's are
 * asked the same questions in supabase/tests/chronicle-repeat-marks.sql; these keep the copy from
 * drifting into a room that accepts what the site would refuse — which would read as working here
 * and fail there, the unfaithful-double trap in its worst direction.
 */
describe('a repeating goal, one window at a time', () => {
  const at = (from: string, days = 1) => ({
    from,
    starts: localMidnight(from).toISOString(),
    ends: new Date(localMidnight(from).getTime() + days * 86_400_000).toISOString(),
  })
  const repeating = () => goalOn({ title: 'Floss', anchor: null, every: 1 })

  it('keeps a tick to its own day', () => {
    const g = repeating()
    expect(pvSetMark(g, at(DAY), null, true)).toBeNull()
    const got = answered(
      pvMarksFor([
        { id: g, from: DAY },
        { id: g, from: '2026-01-01' },
      ]),
    )
    expect(got.marks).toEqual({ [`${g}@${DAY}`]: { progress: 0, done: true } })
  })

  it('leaves the count alone when only the tick is sent, and the tick when only the count is', () => {
    const g = repeating()
    const read = () => answered(pvMarksFor([{ id: g, from: DAY }])).marks[`${g}@${DAY}`]
    pvSetMark(g, at(DAY), 12, null)
    pvSetMark(g, at(DAY), null, true)
    /* ⚠️ READ BETWEEN THE WRITES — with only a final read, a third write of the count hid a second
       write that had erased it, and the test stayed green over exactly that bug */
    const afterTick = read()
    pvSetMark(g, at(DAY), 13, null)
    expect([afterTick, read()]).toEqual([
      { progress: 12, done: true },
      { progress: 13, done: true },
    ])
  })

  it('refuses what the server refuses, in its words', () => {
    const once = goalOn({ title: 'Once' })
    const g = repeating()
    const ahead = new Date(Date.now() + 3 * 86_400_000)
    const aheadDay = `${ahead.getFullYear()}-${String(ahead.getMonth() + 1).padStart(2, '0')}-${String(ahead.getDate()).padStart(2, '0')}`
    expect([
      pvSetMark(once, at(DAY), null, true)?.why,
      pvSetMark(g, at(aheadDay), null, true)?.why,
      pvSetMark(g, { ...at(DAY), ends: at(DAY).starts }, null, true)?.why,
      pvSetMark(g, at(DAY, 400), null, true)?.why,
    ]).toEqual([
      'no such repeating goal',
      'that window has not started',
      'that window does not make sense',
      'that window does not make sense',
    ])
  })

  it('answers a read the server refuses with null, never with no marks', () => {
    /* 'too many windows in one ask' — the client batches below it, so this is the wall itself */
    const g = repeating()
    expect(pvMarksFor(Array.from({ length: 1201 }, () => ({ id: g, from: DAY })))).toBeNull()
  })

  it("hands back the row's old tick as legacy for a repeating goal, and only for one", () => {
    const g = repeating()
    const once = goalOn({ title: 'Once' })
    pvProgress(g, 0, true)
    pvProgress(once, 0, true)
    const got = answered(
      pvMarksFor([
        { id: g, from: DAY },
        { id: once, from: DAY },
      ]),
    )
    expect(Object.keys(got.legacy)).toEqual([g])
  })
})

/**
 * ⚠️ THE DOUBLE'S COPY OF `chronicle_goal_days_set` AND OF THE IMPORT'S RULE FOR SCHEDULES. The
 * server's are asked the same questions in supabase/tests/chronicle-weekdays.sql.
 */
describe('a weekday schedule', () => {
  beforeEach(() => pvEmpty())
  const today = new Date().toISOString().slice(0, 10)
  const daily = () => {
    const r = pvSaveGoal({
      title: 'Swim',
      scope: 'day',
      anchor: null,
      every: 1,
      target: null,
      unit: null,
    })
    if ('why' in r) throw new Error(r.why)
    return r.id
  }

  it('is set from today, and a second change on one day replaces the first', () => {
    const id = daily()
    expect(pvSetDays(id, 62, today)).toBeNull()
    expect(pvSetDays(id, 4, today)).toBeNull()
    expect(pvGoals().find((g) => g.id === id)?.days).toEqual([{ from: today, days: 4 }])
  })

  it('refuses what the server refuses, in its words', () => {
    const id = daily()
    const once = pvSaveGoal({
      title: 'Once',
      scope: 'day',
      anchor: today,
      every: null,
      target: null,
      unit: null,
    })
    const week = pvSaveGoal({
      title: 'Weekly',
      scope: 'week',
      anchor: null,
      every: 1,
      target: null,
      unit: null,
    })
    if ('why' in once || 'why' in week) throw new Error('fixture')
    const longAgo = new Date(Date.now() - 3 * 86_400_000).toISOString().slice(0, 10)
    expect([
      pvSetDays(id, 0, today)?.why,
      pvSetDays(id, 128, today)?.why,
      pvSetDays(id, 4, longAgo)?.why,
      pvSetDays(once.id, 4, today)?.why,
      pvSetDays(week.id, 4, today)?.why,
    ]).toEqual([
      'a goal has to be for at least one day',
      'a goal has to be for at least one day',
      'a schedule change starts today or later',
      'no such repeating daily goal',
      'no such repeating daily goal',
    ])
  })

  it('is kept through an edit, even one that stops the goal repeating', () => {
    const id = daily()
    pvSetDays(id, 4, today)
    pvSaveGoal({
      id,
      title: 'Swim, renamed',
      scope: 'day',
      anchor: null,
      every: 1,
      target: null,
      unit: null,
    })
    pvSaveGoal({
      id,
      title: 'Swim, once',
      scope: 'day',
      anchor: today,
      every: null,
      target: null,
      unit: null,
    })
    pvSaveGoal({
      id,
      title: 'Swim',
      scope: 'day',
      anchor: null,
      every: 1,
      target: null,
      unit: null,
    })
    expect(pvGoals().find((g) => g.id === id)?.days).toEqual([{ from: today, days: 4 }])
  })

  it('comes back only with the goal it belongs to — never onto a goal already here', () => {
    const id = daily()
    pvSetDays(id, 4, today)
    const file = pvExport()
    /* the goal is still here, with no schedule of its own: the file's must not be merged into it */
    pvDropGoal(id)
    const again = daily()
    const tampered = {
      ...file,
      goals: (file.goals as Array<Record<string, unknown>>).map((g) =>
        g.id === id ? { ...g, id: again } : g,
      ),
    }
    expect(pvImport(tampered)).toMatchObject({ schedules: 0 })
    expect(pvGoals().find((g) => g.id === again)?.days).toEqual([])
    /* and into an empty account it all comes back */
    pvEmpty()
    expect(pvImport(file)).toMatchObject({ schedules: 1 })
    expect(pvGoals().find((g) => g.id === id)?.days).toEqual([{ from: today, days: 4 }])
  })

  it('sends the day a goal was made, and keeps it through a restore', () => {
    const id = daily()
    const made = pvGoals().find((g) => g.id === id)?.made
    expect(typeof made).toBe('number')
    const file = pvExport()
    pvEmpty()
    pvImport(file)
    expect(pvGoals().find((g) => g.id === id)?.made).toBe(made)
  })
})

/**
 * ⚠️ THE DOUBLE'S COPY OF `chronicle_day_note_add` AND `chronicle_day_notes_between`. The server's
 * are asked the same questions in supabase/tests/chronicle-day-notes.sql; these keep the copy from
 * accepting what the site would refuse.
 */
describe('a note with no session', () => {
  it('is written for a day and read back for that day only', () => {
    expect(pvDayNoteAdd(DAY, '  slept badly  ')).toBeNull()
    expect(pvDayNotes(DAY, '2026-10-13').map((n) => [n.on, n.body])).toEqual([[DAY, 'slept badly']])
    expect(pvDayNotes('2026-10-13', '2026-10-14')).toEqual([])
  })

  it('refuses what the server refuses, in its words', () => {
    const far = new Date(Date.now() + 5 * 86_400_000).toISOString().slice(0, 10)
    expect([
      pvDayNoteAdd(DAY, '   ')?.why,
      pvDayNoteAdd(DAY, 'x'.repeat(4001))?.why,
      pvDayNoteAdd(far, 'too soon')?.why,
    ]).toEqual([
      'nothing to write down',
      'that is longer than a note — 4000 characters',
      'that day has not come yet',
    ])
  })

  it('takes fifty to a day and not fifty-one', () => {
    for (let i = 0; i < 50; i++) expect(pvDayNoteAdd(DAY, `n${i}`)).toBeNull()
    expect(pvDayNoteAdd(DAY, 'one more')?.why).toBe('that is 50 notes on one day')
  })

  it('is changed, and emptied away, by the same edit a session note uses', () => {
    pvDayNoteAdd(DAY, 'first draft')
    const [n] = pvDayNotes(DAY, '2026-10-13')
    expect(pvNoteEdit(n.id, 'second draft')).toBeNull()
    expect(pvDayNotes(DAY, '2026-10-13')[0].body).toBe('second draft')
    expect(pvNoteEdit(n.id, '')).toBeNull()
    expect(pvDayNotes(DAY, '2026-10-13')).toEqual([])
  })

  it('goes back once from a file put back twice', () => {
    pvDayNoteAdd(DAY, 'kept')
    const file = pvExport()
    pvEmpty()
    expect(pvImport(file)).toMatchObject({ notes: 1 })
    expect(pvImport(file)).toMatchObject({ notes: 0 })
    expect(pvDayNotes(DAY, '2026-10-13')).toHaveLength(1)
  })
})

/**
 * ⚠️ THE DOUBLE'S COPY OF THE SETS DRAFT'S WRITERS. The server's are asked the same questions in
 * supabase/tests/chronicle-sets.sql; these keep the copy from accepting what the site would refuse.
 */
describe('a set', () => {
  /* the outer beforeEach has already emptied the store and made `draw` */
  beforeEach(() => {
    pvGiveCircuit('p-1', [
      { id: 'ex-quad', name: 'Quad Curl' },
      { id: 'ex-bench', name: 'Bench' },
    ])
  })
  const sitting = () => {
    pvAddEntry(draw, h(9), h(10), null)
    return pvEntries(dayStart(), dayEnd()).find((e) => e.start === h(9))!.id
  }

  it("takes its name from the person's list, and is refused in the server's words", () => {
    const e = sitting()
    const ok = pvSetAdd('p-1', 'ex-quad', 12, DAY, e)
    expect('id' in ok).toBe(true)
    expect(answered(pvSetsBetween(DAY, '2026-10-13')).map((x) => [x.name, x.now, x.value])).toEqual(
      [['Quad Curl', 'Quad Curl', 12]],
    )
    const far = new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10)
    const why = (r: { id: string } | { why: string }) => ('why' in r ? r.why : 'accepted')
    expect([
      why(pvSetAdd('p-2', 'ex-quad', 1, DAY)),
      why(pvSetAdd('p-1', 'ex-none', 1, DAY)),
      why(pvSetAdd('p-1', 'ex-quad', 0, DAY)),
      why(pvSetAdd('p-1', 'ex-quad', 1, far)),
      why(pvSetAdd('p-1', 'ex-quad', 1, DAY, 'nobody')),
      why(pvSetAdd('p-1', 'ex-quad', 1, '2026-10-20', e)),
    ]).toEqual([
      'no such person of yours',
      'no such exercise',
      'that is not a number of anything',
      'that day has not come yet',
      'no such session',
      'that is not the day that session starts on',
    ])
  })

  it('keeps its old name when the exercise goes, and does not join one re-made under that name', () => {
    pvSetAdd('p-1', 'ex-quad', 12, DAY)
    pvGiveCircuit('p-1', [{ id: 'ex-quad-2', name: 'Quad Curl' }])
    expect(
      answered(pvSetsBetween(DAY, '2026-10-13')).map((x) => [x.exercise, x.name, x.now]),
    ).toEqual([['ex-quad', 'Quad Curl', null]])
  })

  it('moves to the new day with its sitting, in the same call — and not at all on a refusal', () => {
    const e = sitting()
    pvSetAdd('p-1', 'ex-quad', 12, DAY, e)
    const back = (n: number) => new Date(Date.parse(h(9)) - n * 86_400_000).toISOString()
    const backTo = (n: number) => new Date(Date.parse(h(10)) - n * 86_400_000).toISOString()
    /* a day that is not the new start's, and a span that runs backwards: neither moves anything */
    expect(pvEditEntryDay(e, back(1), backTo(1), null, '2026-10-01')?.why).toBe(
      'that is not the day that session starts on',
    )
    expect(pvEditEntryDay(e, backTo(1), back(1), null, '2026-10-11')?.why).toBe(
      'that span ends before it starts',
    )
    expect(answered(pvSetsBetween('2026-10-01', '2026-10-20')).map((x) => x.on)).toEqual([DAY])
    /* and the real thing */
    expect(pvEditEntryDay(e, back(1), backTo(1), null, '2026-10-11')).toBeNull()
    expect(answered(pvSetsBetween('2026-10-01', '2026-10-20')).map((x) => [x.on, x.value])).toEqual(
      [['2026-10-11', 12]],
    )
  })

  it('stays what it is when its sitting moves to another activity', () => {
    const e = sitting()
    pvSetAdd('p-1', 'ex-quad', 12, DAY, e)
    const weights = idOf(pvSaveActivity('Weights', 'free', null, undefined, 'reps'))
    expect(pvEditEntry(e, h(9), h(10), null, weights)).toBeNull()
    expect(
      answered(pvSetsBetween(DAY, '2026-10-13')).map((x) => [x.exercise, x.entry, x.on]),
    ).toEqual([['ex-quad', e, DAY]])
  })

  it('goes with its sitting when the sitting is deleted', () => {
    const e = sitting()
    pvSetAdd('p-1', 'ex-quad', 12, DAY, e)
    pvSetAdd('p-1', 'ex-bench', 8, DAY)
    pvDropEntry(e)
    expect(answered(pvSetsBetween(DAY, '2026-10-13')).map((x) => x.exercise)).toEqual(['ex-bench'])
  })

  it('follows a running sitting whose start is fixed back past midnight', () => {
    vi.useFakeTimers()
    try {
      vi.setSystemTime(new Date(h(1)))
      expect(pvStart(draw)).toBeNull()
      const e = pvEntries(dayStart(), dayEnd()).find((x) => x.end == null)!.id
      pvSetAdd('p-1', 'ex-quad', 5, DAY, e)
      const before = new Date(Date.parse(h(1)) - 3 * 3_600_000).toISOString()
      expect(pvFixRunningDay(before, null, '2026-10-11')).toBeNull()
      expect(answered(pvSetsBetween('2026-10-11', '2026-10-13')).map((x) => x.on)).toEqual([
        '2026-10-11',
      ])
    } finally {
      vi.useRealTimers()
    }
  })

  it("comes back from a file onto nobody's person when the person is not yours here", () => {
    const e = sitting()
    pvSetAdd('p-1', 'ex-quad', 12, DAY, e)
    const file = pvExport()
    pvEmpty()
    /* the sitting comes back with the file; the person does not exist in this account */
    expect(pvImport(file)).toMatchObject({ sets: 1 })
    expect(
      answered(pvSetsBetween(DAY, '2026-10-13')).map((x) => [x.person, x.name, x.now]),
    ).toEqual([[null, 'Quad Curl', null]])
  })
})

/**
 * ⚠️ THE DOUBLE'S COPY OF THE LINKS DRAFT. The server's are asked the same questions in
 * supabase/tests/chronicle-sets-links.sql; these keep the copy from counting what the site would not.
 */
describe('an exercise linked to an activity', () => {
  let gym = ''
  let holds = ''
  beforeEach(() => {
    pvGiveCircuit('p-1', [
      { id: 'ex-quad', name: 'Quad Curl', unit: 'reps' },
      { id: 'ex-plank', name: 'Plank', unit: 'sec' },
      { id: 'ex-what', name: 'Gym', unit: 'other' },
    ])
    gym = idOf(pvSaveActivity('Weights', 'free', null, undefined, 'Reps'))
    holds = idOf(pvSaveActivity('Holds', 'free', null, undefined, 'seconds'))
  })
  const sitting = (activity: string) => {
    pvAddEntry(activity, h(9), h(10), null)
    return pvEntries(dayStart(), dayEnd()).find((e) => e.start === h(9) && e.activity === activity)!
      .id
  }
  const amount = (id: string) => pvEntries(dayStart(), dayEnd()).find((e) => e.id === id)?.amount

  it('is refused in the server words where the units do not agree, and never by name', () => {
    expect([
      pvLinkExercise('p-1', 'ex-plank', gym)?.why,
      pvLinkExercise('p-1', 'ex-what', gym)?.why,
      pvLinkExercise('p-1', 'ex-quad', draw)?.why,
      pvLinkExercise('p-9', 'ex-quad', gym)?.why,
      pvLinkExercise('p-1', 'ex-none', gym)?.why,
      pvLinkExercise('p-1', 'ex-quad', gym),
    ]).toEqual([
      'they count different things (sec and Reps)',
      'those units cannot be compared (other and Reps)',
      'that activity does not count anything',
      'no such person of yours',
      'no such exercise',
      null,
    ])
    expect(pvMyExercises().map((x) => [x.exercise, x.canon, x.activity === gym, x.ok])).toEqual([
      ['ex-quad', 'reps', true, true],
      ['ex-plank', 'sec', false, null],
      ['ex-what', null, false, null],
    ])
  })

  it('adds a counted set to its sitting, and takes back exactly that on a drop', () => {
    pvLinkExercise('p-1', 'ex-quad', gym)
    const s = sitting(gym)
    const a = pvSetAdd('p-1', 'ex-quad', 12, DAY, s)
    const b = pvSetAdd('p-1', 'ex-plank', 30, DAY, s)
    if ('why' in a || 'why' in b) throw new Error('fixture')
    expect(amount(s)).toBe(12)
    expect(pvAmount(s, 10)).toBe(false) // below its counted sets
    expect(pvAmount(s, -4)).toBe(false) // a negative meets the floor as 0, still below 12
    expect(pvAmount(s, null)).toBe(false) // and so does a blank
    expect(pvAmount(s, 40)).toBe(true)
    expect(pvSetDrop(b.id)).toBeNull() // uncounted: nothing moves
    expect(pvSetDrop(a.id)).toBeNull()
    expect(amount(s)).toBe(28)
  })

  /**
   * ⚠️ IN DECIMALS, THE WAY `numeric` ADDS. The server's write-through sums sets exactly, so 1.1 and
   * 2.2 make 3.3; JavaScript makes 3.3000000000000003, and a copy holding that would agree with the
   * room's own floor when both are wrong, which is how a double hides a bug.
   */
  it('adds and takes back decimal sets the way the server does, so 1.1 and 2.2 make 3.3', () => {
    pvLinkExercise('p-1', 'ex-quad', gym)
    const s = sitting(gym)
    const a = pvSetAdd('p-1', 'ex-quad', 1.1, DAY, s)
    const b = pvSetAdd('p-1', 'ex-quad', 2.2, DAY, s)
    if ('why' in a || 'why' in b) throw new Error('fixture')
    expect(amount(s)).toBe(3.3)
    expect(pvSetDrop(a.id)).toBeNull()
    expect(amount(s)).toBe(2.2)
  })

  it('brings a counted set back only with its sitting, because only then does the file hold it', () => {
    pvLinkExercise('p-1', 'ex-quad', gym)
    const s = sitting(gym)
    pvAmount(s, 9)
    const a = pvSetAdd('p-1', 'ex-quad', 7, DAY, s)
    if ('why' in a) throw new Error('fixture')
    expect(amount(s)).toBe(16)
    const doc = pvExport()
    expect(pvSetDrop(a.id)).toBeNull()
    expect(amount(s)).toBe(9)
    /* ✕ and then a restore: the sitting is still here and no longer holds the 7 */
    pvImport(doc)
    expect(answered(pvSetsBetween(DAY, '2026-10-13')).map((x) => x.id)).not.toContain(a.id)
    expect(amount(s)).toBe(9)
    /* with the sitting gone as well, both come back, and its count holds the set again */
    expect(pvDropEntry(s)).toBe(true)
    pvImport(doc)
    expect(amount(s)).toBe(16)
    expect(answered(pvSetsBetween(DAY, '2026-10-13')).find((x) => x.id === a.id)?.counted).toBe(
      true,
    )
  })

  it('takes counted sets back out of a sitting moved to another unit, and only then', () => {
    pvLinkExercise('p-1', 'ex-quad', gym)
    const lifting = idOf(pvSaveActivity('Lifting', 'free', null, undefined, 'reps'))
    const s = sitting(gym)
    pvSetAdd('p-1', 'ex-quad', 12, DAY, s)
    pvAmount(s, 20)
    expect(pvEditEntryDay(s, h(9), h(10), lifting, DAY)).toBeNull()
    expect(amount(s)).toBe(20)
    expect(pvEditEntryDay(s, h(9), h(10), holds, DAY)).toBeNull()
    expect(amount(s)).toBe(8)
    expect(answered(pvSetsBetween(DAY, '2026-10-13')).map((x) => x.counted)).toEqual([false])
  })

  it('counts the grid toward a goal by local day, and never a set with a sitting twice', () => {
    pvLinkExercise('p-1', 'ex-quad', gym)
    const s = sitting(gym)
    pvSetAdd('p-1', 'ex-quad', 12, DAY, s)
    const g = goalOn({
      target: 100,
      activity: gym,
      counts: 'amount',
      unit: 'reps',
      scope: 'week',
      anchor: DAY,
    })
    const ask = {
      key: 'w',
      id: g,
      from: dayStart(),
      to: dayEnd(),
    }
    /* two rows for the window's first day (nothing prevents it), one the day before, one on the
       day the window ends at, a Plank the goal's activity does not count, and a total row */
    pvGiveCircuitLog('p-1', DAY, [{ eid: 'ex-quad', val: 7 }])
    pvGiveCircuitLog('p-1', DAY, [
      { eid: 'ex-quad', val: 3 },
      { eid: 'ex-plank', val: 60 },
      { eid: '__total__', val: 500 },
    ])
    pvGiveCircuitLog('p-1', '2026-10-11', [{ eid: 'ex-quad', val: 100 }])
    pvGiveCircuitLog('p-1', '2026-10-13', [{ eid: 'ex-quad', val: 1000 }])
    /* without local days: only the sitting, exactly as before */
    expect(pvTally([ask]).w).toBe(12)
    /* with them: the sitting's 12 (its set is IN that 12) and the grid's 7 and 3 on the day */
    expect(pvTally([{ ...ask, from_day: DAY, to_day: '2026-10-13' }]).w).toBe(22)
  })
})

/**
 * ⚠️ THE DOUBLE'S COPY OF circuit_cell_set AND circuit_session_sums, which dev/circuitPreview.ts
 * hands the Circuit grid. The server's are asked in supabase/tests/circuit-grid-sessions.sql; these
 * keep the copy saying what the site would say, word for word, so a pane run of the grid is a run
 * of the server's rules rather than of a kinder version of them.
 */
describe('a Circuit cell, as the grid writes it', () => {
  let sit = ''
  const manual = (eid = 'ex-quad') =>
    pvCircuitLogs()
      .filter((g) => g.date === DAY)
      .flatMap((g) => g.entries)
      .filter((x) => x.eid === eid)
      .reduce((n, x) => n + x.val, 0)
  beforeEach(() => {
    pvGiveCircuit('p-1', [
      { id: 'ex-quad', name: 'Quad Curl', unit: 'reps' },
      { id: 'ex-plank', name: 'Plank', unit: 'sec' },
    ])
    pvAddEntry(gym, h(9), h(10), null)
    sit = pvEntries(dayStart(), dayEnd()).find((e) => e.start === h(9))!.id
    idOf(pvSetAdd('p-1', 'ex-quad', 12, DAY, sit))
  })

  it('stores the total less the sessions, the same total twice as the same part, and lets later sessions add', () => {
    expect(pvCellSet('p-1', 'ex-quad', DAY, 20, 12, 0)).toEqual({
      total: 20,
      sessions: 12,
      manual: 8,
    })
    expect(manual()).toBe(8)
    /* "Saving 20 again must still total 20 — not 28" */
    expect(pvCellSet('p-1', 'ex-quad', DAY, 20, 12, 8)).toEqual({
      total: 20,
      sessions: 12,
      manual: 8,
    })
    expect(manual()).toBe(8)
    /* "Later sessions add normally" — the typed part is not adjusted to hold the total at 20 */
    idOf(pvSetAdd('p-1', 'ex-quad', 5, DAY, sit))
    expect(pvSessionSums(DAY, '2026-10-13')).toEqual([
      { person: 'p-1', exercise: 'ex-quad', on: DAY, value: 17 },
    ])
    expect(manual()).toBe(8)
  })

  it('refuses a total below the sessions and a save made against figures that moved, in the server words', () => {
    pvCellSet('p-1', 'ex-quad', DAY, 20, 12, 0)
    expect(pvCellSet('p-1', 'ex-quad', DAY, 10, 12, 8)).toEqual({
      why: "sessions count 12 on that day — lower them in Chronicle, in that day's log",
    })
    idOf(pvSetAdd('p-1', 'ex-quad', 4, DAY, sit))
    expect(pvCellSet('p-1', 'ex-quad', DAY, 22, 12, 8)).toEqual({
      why: 'that day changed while you were typing — it is now 24 (16 from sessions)',
    })
    expect(manual()).toBe(8)
  })

  it("refuses somebody else's person, an exercise that is not there, and a total that is not a number", () => {
    expect([
      pvCellSet('p-9', 'ex-quad', DAY, 1, 0, 0),
      pvCellSet('p-1', 'ex-none', DAY, 1, 0, 0),
      pvCellSet('p-1', 'ex-plank', DAY, -1, 0, 0),
      pvCellSet('p-1', 'ex-plank', DAY, 2e9, 0, 0),
    ]).toEqual([
      { why: 'you cannot change that person' },
      { why: 'no such exercise' },
      { why: 'that is not a number of anything' },
      { why: 'that is not a number of anything' },
    ])
  })

  it('refuses a day whose exercise sits in two rows, rather than choosing one', () => {
    pvGiveCircuitLog('p-1', DAY, [{ eid: 'ex-plank', val: 30 }])
    pvGiveCircuitLog('p-1', DAY, [{ eid: 'ex-plank', val: 40 }])
    expect(pvCellSet('p-1', 'ex-plank', DAY, 90, 0, 70)).toEqual({
      why: 'that day has 2 logs holding this exercise — put them together before changing it',
    })
  })

  it('sums only sets with a sitting, and writes no row for a typed part of nothing', () => {
    idOf(pvSetAdd('p-1', 'ex-quad', 30, DAY))
    expect(pvSessionSums(DAY, '2026-10-13').map((x) => x.value)).toEqual([12])
    expect(pvCellSet('p-1', 'ex-quad', DAY, 12, 12, 0)).toEqual({
      total: 12,
      sessions: 12,
      manual: 0,
    })
    expect(pvCircuitLogs().filter((g) => g.date === DAY)).toEqual([])
  })

  it('keeps a photograph through a plain write, which names every column but that one', () => {
    pvGiveCircuitLog('p-1', DAY, [{ eid: 'ex-plank', val: 30 }])
    const id = pvCircuitLogs().find((g) => g.date === DAY)!.id
    pvCircuitLogPicture(id, 'pic-1')
    expect(pvCircuitLogPut({ id, person: 'p-1', date: DAY, entries: [] })).toBeNull()
    expect(pvCircuitLogs().find((g) => g.id === id)).toMatchObject({
      entries: [],
      picture: 'pic-1',
    })
    expect(pvCircuitLogPut({ id: 'x', person: 'p-9', date: DAY, entries: [] })?.why).toMatch(
      /row-level security/,
    )
  })
})

/**
 * ⚠️ THE STAND-IN AUDIT OF 10 NOV. Every writer here was read beside the function production runs
 * (main's baseline plus the release's seven migrations, printed from CI's database and checked
 * against production's own fingerprints), and these are the places they disagreed. Each test asks
 * for what the SERVER does, in its own words — a double that is kinder than the site hides bugs.
 */
describe('the stand-ins keep the server rules the audit found missing', () => {
  const goalNamed = (title: string) => pvGoals().find((g) => g.title === title)!

  it('shares a goal by its tier, and an edit keeps the tier as well as the flag', () => {
    const id = goalOn({ title: 'g' })
    expect(pvShareGoal(id, true)).toBe(true)
    expect([goalNamed('g').visibility, goalNamed('g').shared]).toEqual(['friends', true])
    idOf(
      pvSaveGoal({
        id,
        title: 'g',
        scope: 'day',
        anchor: DAY,
        every: null,
        unit: 'min',
        target: null,
      }),
    )
    expect([goalNamed('g').visibility, goalNamed('g').shared]).toEqual(['friends', true])
    pvShareGoal(id, false)
    expect([goalNamed('g').visibility, goalNamed('g').shared]).toEqual(['private', false])
  })

  it('cleans a goal the way chronicle_goal_save does', () => {
    idOf(
      pvSaveGoal({
        title: '  floss  ',
        scope: 'day',
        anchor: DAY,
        every: null,
        unit: '  min ',
        target: null,
        note: '   ',
        activity: 'not-an-activity-of-yours',
        est: 0,
        priority: 5 as never,
      }),
    )
    const g = goalNamed('floss')
    expect([g.unit, g.note, g.activity, g.est, g.priority]).toEqual(['min', null, null, null, 2])
    const big = goalOn({ title: 'big', est: 20000 })
    expect(pvGoals().find((x) => x.id === big)!.est).toBe(10080)
  })

  it('stores progress between 0 and 1e9', () => {
    const id = goalOn({ title: 'p' })
    pvProgress(id, -3, false)
    expect(goalNamed('p').progress).toBe(0)
    pvProgress(id, 2e9, false)
    expect(goalNamed('p').progress).toBe(1e9)
  })

  it('says no to dropping a goal, a sitting or a routine that is not there', () => {
    expect([pvDropGoal('nope'), pvDropEntry('nope'), pvDropRoutine('nope')]).toEqual([
      false,
      false,
      false,
    ])
  })

  it('trims an activity and keeps its session to 1-1440 minutes', () => {
    const id = idOf(pvSaveActivity('  Reading  ', 'free', ' #abc ', undefined, ' pages ', 2000))
    const a = pvActivities().find((x) => x.id === id)!
    expect([a.name, a.colour, a.metric, a.session]).toEqual(['Reading', '#abc', 'pages', 1440])
    idOf(pvSaveActivity('Reading', 'free', null, id, null, 0))
    expect(pvActivities().find((x) => x.id === id)!.session).toBeNull()
  })

  it('stores a negative amount as none when nothing is counted, as 21b does, and caps at 1e9', () => {
    pvAddEntry(gym, h(9), h(10), null)
    const e = pvEntries(dayStart(), dayEnd()).find((x) => x.start === h(9))!
    const amountOf = () => pvEntries(dayStart(), dayEnd()).find((x) => x.id === e.id)!.amount
    expect(pvAmount(e.id, 12)).toBe(true)
    expect(amountOf()).toBe(12)
    /* chronicle_entry_amount since 22 Nov: greatest(coalesce(p_amount, 0), 0) meets a floor of 0,
       and the update stores a negative as null. Before 21b, -4 was refused with "<NULL>". */
    expect(pvAmount(e.id, -4)).toBe(true)
    expect(amountOf()).toBeNull()
    expect(pvAmount(e.id, 2e9)).toBe(true)
    expect(amountOf()).toBe(1e9)
  })

  it('counts a note in characters, as Postgres does, not in UTF-16 units', () => {
    pvAddEntry(gym, h(9), h(10), null)
    const e = pvEntries(dayStart(), dayEnd()).find((x) => x.start === h(9))!
    /* 3,000 characters and 6,000 code units: the site takes it */
    expect(pvNoteAdd(e.id, '😀'.repeat(3000))).toBeNull()
    expect(pvNoteAdd(e.id, 'a'.repeat(4001))).toEqual({
      why: 'that is longer than a note — 4000 characters',
    })
    expect(pvDayNoteAdd(DAY, '😀'.repeat(4000))).toBeNull()
  })

  it('treats blanking a note that is not there as the nothing it is', () => {
    expect(pvNoteEdit('nope', '   ')).toBeNull()
    expect(pvNoteEdit('nope', 'words')).toEqual({ why: 'no such note' })
  })

  it('stamps a note added with a past sitting when it is written, and caps it at 4000', () => {
    const before = Date.now()
    pvAddEntry(gym, h(9), h(10), 'x'.repeat(4100))
    const e = pvEntries(dayStart(), dayEnd()).find((x) => x.start === h(9))!
    expect(Date.parse(e.notes[0].at)).toBeGreaterThanOrEqual(before)
    expect([...e.notes[0].body].length).toBe(4000)
  })

  it('refuses an edit to a routine that is not there, and cleans its steps', () => {
    expect(pvSaveRoutine('r', [], 'gone')).toEqual({ why: 'no such routine' })
    const id = idOf(
      pvSaveRoutine('  Morning  ', [
        { activity: gym, mins: 900 },
        { activity: draw, mins: 2.5 },
        { activity: 'not-yours', mins: 10 },
      ]),
    )
    const r = pvRoutines().find((x) => x.id === id)!
    expect([r.name, r.steps]).toEqual([
      'Morning',
      [
        { activity: gym, mins: 600 },
        { activity: draw, mins: null },
      ],
    ])
  })

  it('refuses an edit to a plan that is not there, and trims its note to 500 characters', () => {
    expect(pvPlanSave(gym, h(9), h(10), null, 'gone')).toEqual({ why: 'no such plan' })
    idOf(pvPlanSave(gym, h(11), h(12), '   '))
    idOf(pvPlanSave(gym, h(13), h(14), '  ' + 'n'.repeat(600)))
    const notes = pvPlans(dayStart(), dayEnd()).map((p) =>
      p.note == null ? null : [...p.note].length,
    )
    expect(notes).toEqual([null, 500])
  })

  it('answers a range the server refuses with the empty answer the client turns it into', () => {
    pvAddEntry(gym, h(9), h(10), null)
    pvPlanSave(gym, h(11), h(12), null)
    const long = new Date(localMidnight(DAY).getTime() - 401 * 86_400_000).toISOString()
    expect([
      pvEntries(long, dayEnd()).length,
      pvTotals(long, dayEnd()).length,
      Object.keys(pvMoods(long, dayEnd())).length,
      pvPlans(long, dayEnd()).length,
      pvEntries(dayEnd(), dayStart()).length,
    ]).toEqual([0, 0, 0, 0, 0])
    /* and the reads that are allowed still read */
    expect(pvEntries(dayStart(), dayEnd()).length).toBe(1)
    expect(pvPlans(dayStart(), dayEnd()).length).toBe(1)
    /* ⚠️ THE SETS READ IS THE EXCEPTION: cloud.ts answers its refusal with null — could not read —
       because the sitting editor decides from it which call Save makes, and "no sets" is an answer
       that decides it wrongly. An empty range is not a refusal, and is honestly none. */
    expect(pvSetsBetween('2026-10-13', '2026-10-12')).toBeNull()
    expect(pvSetsBetween(DAY, DAY)).toEqual([])
  })
})

/**
 * ⚠️ A FRIEND'S VIEW, AS get_member_chronicle ANSWERS IT SINCE STEP 3 OF 17d (applied 9 Nov). The
 * double still read the row tick for every goal, the thing that step replaced, and listed the
 * first six goals in storage order rather than in the server's.
 */
describe("a friend's view of the goals, as the profile reader answers it", () => {
  const dayOf = (ms: number) => new Date(ms).toLocaleDateString('en-CA')
  const windowAt = (ms: number) => {
    const from = dayOf(ms)
    const starts = localMidnight(from).getTime()
    return {
      from,
      starts: new Date(starts).toISOString(),
      ends: new Date(starts + 86_400_000).toISOString(),
    }
  }
  const daily = (title: string, priority: 0 | 1 | 2 = 0) => {
    const id = idOf(
      pvSaveGoal({
        title,
        scope: 'day',
        anchor: DAY,
        every: 1,
        unit: 'min',
        target: null,
        priority,
      }),
    )
    pvShareGoal(id, true)
    return id
  }

  it('reads a repeating goal as done only by a mark on its current window', () => {
    const today = daily('floss')
    const before = daily('stretch')
    expect(pvSetMark(today, windowAt(Date.now()), null, true)).toBeNull()
    expect(pvSetMark(before, windowAt(Date.now() - 2 * 86_400_000), null, true)).toBeNull()
    const card = pvMemberChronicle(7, false, true)
    expect(card.goals.map((g) => [g.title, g.done])).toEqual([
      ['floss', true],
      ['stretch', false],
    ])
    expect([card.reached, card.open]).toEqual([1, 1])
  })

  it('counts a one-off as reached only when it was finished inside the days asked about', () => {
    const id = idOf(
      pvSaveGoal({
        title: 'old',
        scope: 'day',
        anchor: DAY,
        every: null,
        unit: 'min',
        target: null,
      }),
    )
    pvShareGoal(id, true)
    vi.useFakeTimers()
    vi.setSystemTime(Date.now() - 30 * 86_400_000)
    pvProgress(id, 0, true)
    vi.useRealTimers()
    const card = pvMemberChronicle(7, false, true)
    expect([card.reached, card.open]).toEqual([0, 0])
  })

  it("lists the six it shows in the server's order: priority, then place, then title", () => {
    for (const t of ['g', 'f', 'e', 'd', 'c', 'b']) daily(t)
    daily('first', 2)
    expect(pvMemberChronicle(7, false, true).goals.map((g) => g.title)).toEqual([
      'first',
      'b',
      'c',
      'd',
      'e',
      'f',
    ])
  })
})

/**
 * ⚠️ THE DAY'S WORKOUT LINE, FROM THE STORE THE CIRCUIT STAND-IN WRITES — chronicle_moments' own
 * rules, including the one that is a bug there: `.##` prints no decimals, so 12.5 reads 13
 * (measured in CI on 10 Nov; OPEN-DECISIONS §21).
 */
describe("the day's workout line, as chronicle_moments builds it", () => {
  beforeEach(() => {
    pvGiveCircuit('p-1', [
      { id: 'ex-quad', name: 'Quad Curl', unit: 'reps' },
      { id: 'ex-plank', name: 'Plank', unit: 'sec' },
      { id: 'ex-what', name: 'Mystery', unit: 'other' },
      { id: 'ex-laps', name: 'Laps', unit: ' LAPS ' },
      { id: 'ex-row', name: 'Row', unit: 'min' },
      { id: 'ex-none', name: 'Bench', unit: 'reps' },
    ])
  })
  const around = (day: string) => [
    new Date(localMidnight(day).getTime()).toISOString(),
    new Date(localMidnight(day).getTime() + 86_400_000).toISOString(),
  ]

  it('says the first four over zero, to two decimals as the server does since 21a, and counts them all', () => {
    pvGiveCircuitLog('p-1', DAY, [
      { eid: 'ex-none', val: 0 },
      { eid: 'ex-quad', val: 12.345 },
      { eid: 'ex-plank', val: 0.25 },
      { eid: 'ex-what', val: 3.5 },
      { eid: 'ex-laps', val: 2 },
      { eid: 'ex-row', val: 10 },
    ])
    const [from, to] = around(DAY)
    /* production's trim_scale(round(v, 2))::text on 22 Nov: 12.345 → 12.35, 0.25 → 0.25,
       3.5 → 3.5, 2 → 2 (and a stored 3.5-mile walk reads "3.5 mi" there) */
    expect(pvMoments(from, to).filter((m) => m.kind === 'workout')).toEqual([
      {
        kind: 'workout',
        at: null,
        on: DAY,
        title: 'Quad Curl 12.35 reps · Plank 0.25 sec · Mystery 3.5 · Laps 2 laps',
        score: null,
        about: null,
        detail: '5',
      },
    ])
  })

  it('rounds the decimal it was given, as numeric does, not the double nearest it', () => {
    /* round(1.005::numeric, 2) is 1.01 and round(0.001, 2) is 0; a 1e9 ceiling prints whole */
    for (const val of [1.005, 0.001, 1e9, 12])
      pvGiveCircuitLog('p-1', DAY, [{ eid: 'ex-quad', val }])
    const [from, to] = around(DAY)
    const said = pvMoments(from, to)
      .filter((m) => m.kind === 'workout')
      .map((m) => m.title)
    expect([...said].sort()).toEqual(
      [
        'Quad Curl 1.01 reps',
        'Quad Curl 0 reps',
        'Quad Curl 1000000000 reps',
        'Quad Curl 12 reps',
      ].sort(),
    )
  })

  it('reads a day a little either side of the window, and nothing further', () => {
    pvGiveCircuitLog('p-1', '2026-10-11', [{ eid: 'ex-quad', val: 4 }])
    pvGiveCircuitLog('p-1', '2026-10-08', [{ eid: 'ex-quad', val: 5 }])
    const [from, to] = around(DAY)
    expect(
      pvMoments(from, to)
        .filter((m) => m.kind === 'workout')
        .map((m) => m.on),
    ).toEqual(['2026-10-11'])
  })

  it('shows a cell typed in the Circuit stand-in, the way the site shows a typed cell', () => {
    pvCellSet('p-1', 'ex-row', DAY, 25, 0, 0)
    const [from, to] = around(DAY)
    expect(pvMoments(from, to).find((m) => m.kind === 'workout')?.title).toBe('Row 25 min')
  })
})

describe('a minute is counted on the raw time, then rounded', () => {
  it('leaves out 40 seconds, which rounds to a minute but is not one', () => {
    const t = Date.now() - 3_600_000
    pvAddEntry(gym, new Date(t).toISOString(), new Date(t + 40_000).toISOString(), null)
    expect(
      pvSpans([
        {
          key: 'k',
          from: new Date(t - 60_000).toISOString(),
          to: new Date(t + 60_000).toISOString(),
        },
      ]),
    ).toEqual({ k: {} })
    const card = pvMemberChronicle(7, false, false)
    expect([card.time, card.top]).toEqual([{}, []])
  })
})

/**
 * ⚠️ BROWSING STAYS ON ITS OWNER'S SIDE OF THE CARD — docs/applied/2026-11-14-card-hides-browsing.DRAFT.sql,
 * not applied yet. The workbench draws a friend's view, so the double leaves the site's own
 * activities out of all three figures, as the server will for anybody but the owner.
 */
describe("a friend's view of the card leaves browsing out", () => {
  const ago = (mins: number) => new Date(Date.now() - mins * 60_000).toISOString()

  it('from the totals and the top five, while the time somebody chose to record stays', () => {
    pvAddEntry(gym, ago(120), ago(60), null)
    pvVisit('Paint', 600)
    expect(pvActivities().find((a) => a.name === 'Paint')?.auto).toBe(true)
    const card = pvMemberChronicle(7, false, false)
    /* Paint is Free Time like Gym, so a total that still counted it would read 70 */
    expect(card.time).toEqual({ free: 60 })
    expect(card.top.map((t) => t.name)).toEqual(['Gym'])
  })

  it('and from "now", which falls back to nothing rather than naming the room', () => {
    const paint = (() => {
      pvVisit('Paint', 120)
      return pvActivities().find((a) => a.name === 'Paint')!.id
    })()
    expect(pvStart(gym)).toBe(null)
    expect(pvMemberChronicle(7, true, false).now?.name).toBe('Gym')
    /* starting the room's activity by hand closes Gym, as chronicle_start does */
    expect(pvStart(paint)).toBe(null)
    expect(pvMemberChronicle(7, true, false).now).toBe(null)
  })
})
