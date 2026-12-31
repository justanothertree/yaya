import {
  Suspense,
  lazy,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { moveTab } from '../ui/tabStrip'
import { buzz } from '../ui/haptics'
import { useFresh } from '../ui/useFresh'
import {
  finished,
  arrange,
  settledFor,
  type Settled,
  derived,
  inScope,
  lateIn,
  pastIn,
  offOn,
  rowOf,
  streakAsks,
  streakFrom,
  lastDay,
  reached,
  repeats,
  homeFor,
  ideaTitle,
  profileGlyph,
  tallyAsks,
  weight,
  share,
  startFor,
  today as todayISO,
  tomorrow as tomorrowISO,
  windowKey,
  windowOf,
  type Goal,
  type Scope,
} from '../chronicle/goal'
import {
  dropGoal,
  marksFor,
  myActivities,
  myGoals,
  setMark,
  setProgress,
  shareGoal,
  startTimer,
  tally,
} from '../chronicle/cloud'
import {
  asOf,
  bumpTo,
  markAsks,
  markOpen,
  NO_MARKS,
  tickTo,
  type HandWrite,
  type Marked,
  type MarkAt,
} from '../chronicle/marks'
import { CATS, countText, spanText, type Activity } from '../chronicle/record'
import { daysText, maskOn } from '../chronicle/weekdays'
import { Timer } from '../chronicle/Timer'
import { latestOnly } from '../chronicle/latest'
import { dayAsked } from '../chronicle/dayLink'
import { TREE_OPEN, treeAsked } from '../chronicle/treeLink'
import { Friends } from '../chronicle/Friends'
import { Sharing } from '../chronicle/Sharing'
import { Looking } from '../chronicle/Looking'
import { MonthGrid } from '../chronicle/MonthGrid'
import { Rail } from '../chronicle/Rail'
import { Lifetime } from '../chronicle/Lifetime'
import { GoalForm } from '../chronicle/GoalForm'
import { useGoalForm } from '../chronicle/useGoalForm'
import { useWide } from '../chronicle/useWide'
import { Modal } from '../circuit/ui/Modal'
import { Toast } from '../circuit/ui/Toast'
import { showToast } from '../circuit/toast'
import { CouldNotLoad } from '../ui/CouldNotLoad'

/**
 * Chronicle — what you are aiming at, at every cadence.
 *
 * Step 1 of docs/2026-10-12-chronicle-design.md: the goals and the horizons. No timer and no
 * record yet — those are step 2, and this is worth having without them.
 *
 * ⚠️ THE VIEWS HOLD NO RULES. Every one of them is the same question — `inScope(goal, scope, on)`
 * — asked with a different scope and day, which is the whole reason the window lives on the goal.
 * Six views that each knew their own dates would be six planners that agreed most of the time.
 */
type View = {
  id: string
  label: string
  /**
   * What the tab itself says. ⚠️ SHORTER THAN `label`, because four tabs and a More have to fit a
   * phone's width (#298) and "This week" is the one that did not; the panel's own line and the
   * goal form still say the whole thing.
   */
  short: string
  /**
   * A horizon that goes behind More ▾ once there are two of them — see `tabs` in the room.
   * Month, year and years: the ones you look at now and then rather than every day.
   */
  far?: true
  scope: Scope
  when: () => string
  blurb: string
  /**
   * Always on the strip, even empty.
   *
   * ⚠️ SIX TABS FOR ONE GOAL. Measured on the live account: **1 goal, and six horizons to look
   * for it in** — the strip scrolled 362px at 375, so half of it was off-screen, and five of the
   * six were furniture. Three sizes of thinking carry it: today, this week, and the things that
   * take years.
   *
   * ⚠️ AND THE OTHER THREE ARE HIDDEN RATHER THAN DELETED, which is the difference between this
   * and the `quarter` removal above. That one was safe because no goal could have the scope; a
   * goal CAN be a month or a year, and a goal takes the scope of the tab it was added from — so
   * deleting the tab would strand anything already in it, unreachable and uneditable. A tab with
   * something in it always shows. You cannot make a new month goal; you can always see an old one.
   */
  core?: true
}

/**
 * ⚠️ TODAY AND TOMORROW ARE THE SAME SCOPE, DIFFERENT DAYS, which is why this is a list of views
 * rather than a list of scopes. A repeating daily goal appears in both, correctly — that is what
 * "daily" means — while a one-off anchored to tomorrow appears only in the second.
 *
 * ⚠️ AND `quarter` IS GONE, ANSWERED BY EVAN: "not worth a tab". It was only ever here because
 * the table allows the scope, and a scope the database accepts with no view to show it is a goal
 * somebody can create and never see again.
 *
 * ⚠️ WHICH IS WHY REMOVING IT IS SAFE RATHER THAN A SHORTCUT, and worth saying precisely. A goal
 * takes the scope of the TAB it is added from, so with no quarter tab the room can no longer make
 * one. The check constraint still accepts the word, deliberately: narrowing it would strand an
 * older file's goal on import instead of merely hiding it, and widening it again if the answer
 * ever changes is one statement where restoring the type and the window maths would not be. That
 * leaves exactly one door — importing a file that already contains a quarter goal — and there is
 * no such goal in any account today. If one ever arrives it is invisible rather than lost: the
 * row keeps its scope, and putting the tab back is this entry.
 */
/**
 * ⚠️ FIVE NOW, AND ONE IS SOMEBODY ELSE'S. Day, Aims, Journal and Tree are all about you; Friends
 * is a window onto other people's records, which is why it is a place of its own rather than a
 * strip inside the Day. Nothing of theirs appears without three separate opt-ins on their side —
 * see docs/2026-10-23-chronicle-friends-timeline.sql. The Journal is a way into the others: each
 * row opens its sitting on the Day half. The Tree is the newest, and holds what the others made.
 */
type Half = 'day' | 'aims' | 'journal' | 'friends' | 'tree'

/**
 * The questions the room answers, which used to be answered at once.
 *
 * ⚠️ THE HINT IS THE HALF OF THIS THAT EARNS ITS PLACE. "Day" and "Aims" are two words I chose,
 * and the room's own blurb had to explain what "two halves" meant because the halves were not
 * labelled — so the label gets the short word and the line under it gets the question, in the
 * words somebody would use asking it.
 */
const HALVES: Array<[Half, string, string]> = [
  ['day', 'Day', 'what you are doing'],
  ['aims', 'Aims', 'what you are aiming at'],
  /**
   * ⚠️ FOURTH, AND BEFORE FRIENDS, because it is about you. Every note already existed; the only
   * way to read one was to find its sitting in a day's log and open it, so "where are my notes"
   * had no answer on screen. See src/chronicle/JournalList.tsx.
   */
  ['journal', 'Journal', 'what you wrote'],
  ['friends', 'Friends', 'what they have been up to'],
  /**
   * ⚠️ LAST, AND ONLY WHERE `TREE_OPEN` SAYS SO, which is everywhere since 30 Dec 2026
   * (OPEN-DECISIONS §72b). Filtered out below rather than added here conditionally, so the list
   * reads the same either way and turning the tree off is still that one line.
   */
  ['tree', 'Tree', 'where it all grows'],
]
const SHOWN = TREE_OPEN ? HALVES : HALVES.filter(([id]) => id !== 'tree')

/**
 * The tree, fetched only where `TREE_OPEN` says there is one.
 *
 * ⚠️ LOADED BEHIND THE GATE, NOT MERELY HIDDEN BEHIND IT. This was a plain import with
 * `TREE_OPEN && <TreeOfLife />` under it, and that folds the PAGE out of a production build and
 * leaves the rest in: TreeCanopy's limbs are `memo(...)` calls at module scope, which a bundler
 * cannot prove do nothing and so keeps, and `tree.css` is an import for its effect, which ships
 * with any module still in the graph. Found on 24 Dec 2026: the heading "Your branches" was in 0
 * chunks, which is what every check had asked, while the Chronicle chunk held the picture's leaf
 * shapes and the Chronicle stylesheet held all of tree.css. With the import itself inside the
 * folded branch there is no path to any of it.
 *
 * ⚠️ AND WITH THE GATE OPEN THE SAME LINE IS WHAT KEEPS THE TREE OUT OF CHRONICLE'S OWN FILES. It is
 * fetched when somebody opens the Tree half and not before, so everybody who comes for the
 * stopwatch does not download a picture first. `treeGate.test.ts` keeps it written this way; the
 * proof is a grep of `dist/` for a string from the page, the PICTURE and the STYLESHEET (the
 * release checklist has the three): in the build, and not in the files Chronicle opens with.
 */
const TreeOfLife = TREE_OPEN
  ? lazy(() => import('../chronicle/TreeOfLife').then((m) => ({ default: m.TreeOfLife })))
  : null

const VIEWS: View[] = [
  {
    id: 'today',
    label: 'Today',
    short: 'Today',
    scope: 'day',
    when: todayISO,
    blurb: 'What today is for.',
    core: true,
  },
  {
    id: 'tomorrow',
    label: 'Tomorrow',
    short: 'Tomorrow',
    scope: 'day',
    when: tomorrowISO,
    blurb: 'Decided now, so tomorrow does not have to be.',
  },
  {
    id: 'week',
    label: 'This week',
    short: 'Week',
    scope: 'week',
    when: todayISO,
    blurb: 'Sunday to Saturday.',
    core: true,
  },
  {
    id: 'month',
    label: 'This month',
    short: 'Month',
    far: true,
    scope: 'month',
    when: todayISO,
    blurb: 'The calendar month.',
  },
  {
    id: 'year',
    label: 'This year',
    short: 'Year',
    far: true,
    scope: 'year',
    when: todayISO,
    blurb: 'The whole year.',
  },
  {
    id: 'life',
    label: 'Years',
    short: 'Years',
    far: true,
    scope: 'life',
    core: true,
    when: todayISO,
    blurb: 'No date on it — the things that take as long as they take.',
  },
]

const niceDate = (iso: string) =>
  new Date(iso + 'T12:00').toLocaleDateString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  })

/**
 * What a goal that has gone past was for, in words.
 *
 * ⚠️ THE WINDOW'S OWN FIRST DAY, NOT THE ANCHOR, and the first version of this got it wrong in
 * the room: a week goal anchored to Mon 5 Oct read "the week of Mon, Oct 5" while its window —
 * the one `share` measures over — was Sun 4 Oct to Sat 10 Oct. A goal made in here always anchors
 * to `windowOf(...).from`, so the two agree and the mistake is invisible; an imported one can
 * carry any day inside its window, and then the chip names a day the goal was never about. This
 * is the same shape as a unit written in a comment instead of computed.
 *
 * ⚠️ AND THE CADENCE DECIDES THE WORDS. An anchor is a date, but a MONTH goal was not about the
 * 1st and a YEAR goal was not about January 1st — naming a weekday for either is a precision the
 * goal never had. Each scope says as much as it meant and no more.
 */
const wasFor = (g: Goal): string => {
  /* `late` has already established this is a one-off with an anchor, so the window is real */
  const from = (g.anchor ? windowOf(g.scope, g.anchor)?.from : null) ?? g.anchor
  if (!from) return 'earlier'
  const d = new Date(from + 'T12:00')
  const say = (o: Intl.DateTimeFormatOptions) => d.toLocaleDateString(undefined, o)
  switch (g.scope) {
    case 'week':
      return `the week of ${say({ month: 'short', day: 'numeric' })}`
    case 'month':
      return say({ month: 'long', year: 'numeric' })
    case 'quarter':
      return `the quarter from ${say({ month: 'short', year: 'numeric' })}`
    case 'year':
      return say({ year: 'numeric' })
    default:
      return niceDate(from)
  }
}

export function Chronicle({
  authed = false,
  keysOff = false,
}: {
  authed?: boolean
  /** a game pinned over the page has the keyboard — see `keysOff` on Timer */
  keysOff?: boolean
} = {}) {
  const [goals, setGoals] = useState<Goal[] | null>(null)
  /**
   * Whether the goals AND the record's answer for them have both arrived at least once.
   *
   * ⚠️ BOTH, because `load` sets the goals before it awaits the tally — so there is a render in
   * which every derived goal reads 0 and looks unfinished. A snapshot taken there would file
   * nothing as done, and the arrival sort below would quietly never happen for the goals the
   * record answers for, which are most of the ones that finish themselves.
   */
  const [loaded, setLoaded] = useState(false)
  const [view, setView] = useState('today')
  /**
   * Which half of the room is on screen.
   *
   * ⚠️ THIS IS NOT A HORIZON, and keeping the two apart is the whole point. `view` asks how far
   * ahead you are thinking — today, this week, this year — and the strip for it belongs to the
   * aims half alone, because it governs which goals are listed and which grid is drawn and
   * nothing else. `half` asks which question you are here for: what am I doing, or what am I
   * aiming at. The complaint that produced this change was that the room "looks messy and
   * confusing once you start using it", and it was right: both questions were answered at once,
   * on one screen carrying **73 controls**. It was 38 and 37 after that split; after #298 (14 Nov
   * 2026, 375, a timer running) the four halves are 18, 21, 16 and 7 — see the note on `show` in
   * Timer, which keeps the dated figures in one place.
   *
   * ⚠️ AND THAT FIGURE WAS 86 UNTIL IT WAS MEASURED PROPERLY, which is worth the line because
   * the wrong one was the whole justification for this change. 86 is what
   * `querySelectorAll('button, input, …').length` returns, and this room has three `<details>`
   * folds holding 30 controls between them. A closed fold's contents pass every cheap visibility
   * test there is — `display`, `visibility`, `offsetParent`, a non-zero `getBoundingClientRect()`
   * — because Chrome hides them on the UA's `::details-content` pseudo-element, which no
   * ancestor's computed style reveals. `checkVisibility()` is the only one that knows. The same
   * blind spot was in `scripts/mobile-audit.js`, which this found and which is fixed there.
   *
   * ⚠️ AND THE DAY HALF IS THE DEFAULT, because the stopwatch is what people open this room to
   * use. A room that opens on its goals makes you take a step before you can start working.
   */
  /**
   * Which half the room opens on.
   *
   * ⚠️ AIMS, NOT DAY, AND THAT IS THE ANSWER TO "I DON'T KNOW WHAT EXISTS". The flow asked for is
   * _open Chronicle → see what's due → check it off or start its timer_, and Day is about what you
   * are DOING — it never mentioned what you meant to do, so the first step of the flow was a tap
   * nothing on screen suggested taking.
   *
   * ⚠️ AND IT COSTS NOTHING, which is the only reason it is a one-line change rather than a
   * layout. The stopwatch is in NEITHER half — see the note on `show` in Timer — so opening here
   * still shows the timer's bar — the clock and Stop, or ▶ Start something — with the horizon
   * strip and today's goals under it instead of the day log. Every step of that flow is on one
   * screen for the first time.
   *
   * What moves a tab away is the sitting-down half: the day log, the totals, the week strip, the
   * rail, plans, routines and the activity list. `Day` is the first button in the strip.
   */
  /**
   * A day a link asked for, `#chronicle?day=` — the Circuit's "change them there". ⚠️ IT OPENS THE
   * DAY HALF, because that is where a day's sittings are, and the room otherwise starts on its aims.
   * Read again on a hash change, so a second link works while the room is already open.
   */
  const [asked, setAsked] = useState<string | null>(() => dayAsked(window.location.hash))
  const [half, setHalf] = useState<Half>(() =>
    asked ? 'day' : TREE_OPEN && treeAsked(window.location.hash) ? 'tree' : 'aims',
  )
  useEffect(() => {
    const onHash = () => {
      /* the tree's address names no branch, and nothing else is read from it (treeLink.ts) */
      if (TREE_OPEN && treeAsked(window.location.hash)) return setHalf('tree')
      const d = dayAsked(window.location.hash)
      if (!d) return
      setAsked(d)
      setHalf('day')
    }
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [])
  const [say, setSay] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  /**
   * What the record says, for the goals that have a source.
   *
   * ⚠️ FETCHED SEPARATELY RATHER THAN FOLDED INTO THE GOAL LIST, because the two answer different
   * questions and change at different times: the list changes when you edit a goal, the tally
   * changes every time the timer runs. Keeping them apart means stopping a timer refreshes the
   * numbers without re-reading every goal.
   */
  const [got, setGot] = useState<Record<string, number>>({})
  /**
   * What you said about each window of each repeating goal you move by hand — see marks.ts. The
   * goal row's own `done` and `progress` are one window's worth and stop being read for these.
   */
  const [marked, setMarked] = useState<Marked>(NO_MARKS)
  /**
   * Whether the latest marks read answered.
   *
   * ⚠️ A FAILED READ IS NOT "NO MARKS". `marked` keeps what the room last knew, and while this is
   * false a repeating goal's tick, − and + send nothing — see `bumpTo` — because the window's real
   * count is not on screen and 0 ± 1 would be written over it.
   */
  const [marksRead, setMarksRead] = useState(true)
  const [retrying, setRetrying] = useState(false)
  /**
   * The run of windows behind each repeating goal.
   *
   * ⚠️ ITS OWN FETCH, SEPARATE FROM THE TALLY, because the two are asked about different things:
   * the tally is one window per goal and changes whenever the timer runs, while a streak is thirty
   * windows per goal and only changes when a window flips. Folding them together would mean a
   * thirty-fold query every time somebody stopped a stopwatch.
   */
  const [runs, setRuns] = useState<Record<string, number>>({})
  const [acts, setActs] = useState<Activity[]>([])
  /**
   * The activity the stopwatch is in, as the Timer below reports it — see its `onRunning`.
   *
   * ⚠️ NOT FETCHED HERE. The open sitting is in the Timer's own day log, and asking the server a
   * second time would be two answers to one question with no rule about which is right.
   */
  const [runningAct, setRunningAct] = useState<string | null>(null)
  /* ⚠️ a counter rather than a callback chain: the rail reads its own two sums, and everything
     that could change them — starting, stopping, filling a gap, an edit, a plan — already ends in
     the same `load()` the goals half uses. One number to watch beats five places to remember. */
  const [beat, setBeat] = useState(0)

  /**
   * Late goals you have ticked while looking at this view, kept on screen.
   *
   * ⚠️ BECAUSE FINISHING ONE OTHERWISE MADE IT DISAPPEAR MID-CLICK. A late goal is listed for
   * being unfinished, so the tick that finishes it removes its own row — and since a done goal
   * anchored to a window that has closed is in no list at all, a mis-tick put it permanently out
   * of reach. Measured in the room: the row went, the badge fell 2 to 1, nothing was said, and
   * there was no longer anywhere to untick it.
   *
   * Everywhere else in this room a ticked goal stays put with a line through it, so this is the
   * existing behaviour rather than a new idea. It is per-view and per-visit on purpose: leaving
   * the tab is the moment the finished work rolls off, which is what a dated goal is supposed to
   * do once it is done.
   */
  const [kept, setKept] = useState<string[]>([])

  /** whether the room has the width for its side rail — see useWide */
  const wide = useWide()
  /**
   * The goal whose ⋯ is open (#298).
   *
   * ⚠️ ONE ⋯ IN PLACE OF ✎ ○ ✕. Three buttons on every goal, on a line of their own at 375, were
   * most of why Aims → Today carried 49 controls and showed two goals on the first screen. They
   * are the things you do to a goal now and then; the tick, − and +, and ▶ are what you do to it
   * every day, and those stay on the row.
   */
  const [goalSheet, setGoalSheet] = useState<string | null>(null)
  /** the More ▾ list of the further horizons */
  const [farOpen, setFarOpen] = useState(false)
  /* bumped to open Sharing from a goal shared with chosen friends — see `ask` on Sharing */
  const [askSharing, setAskSharing] = useState(0)

  /**
   * ⚠️ THE STRIP AND ITS PANEL ARE NAMED, which is the half `role="tablist"` needs that cannot be
   * supplied by a keyboard handler. A tab announces "3 of 6, selected" and then has to say which
   * element holds the answer; six strips on this site said it and none of them did.
   */
  const tabsId = useId()
  const panelId = `${tabsId}-panel`
  /**
   * ⚠️ THE DAY IS A DEPENDENCY, read on every render. Every view's window comes from the clock, and
   * a memo keyed only on the data kept yesterday's counts on the strip all morning for a page left
   * open overnight — "Today 0" over a floss that is due — until something else happened to reload.
   * The same shape as `Settled` (a new day is an arrival), one memo over.
   */
  const day = todayISO()
  /** how many of each view has something in it, so the strip says where the work is */
  const counts = useMemo(() => {
    const out: Record<string, number> = {}
    for (const x of VIEWS) {
      const when = x.when()
      /* ⚠️ THE LATE ONES COUNT TOO, or the strip reads 0 over a tab that has rows in it. They
         are unfinished work in that window's list, which is the only thing this number means. */
      /* ⚠️ EACH VIEW JUDGES A REPEATING GOAL BY ITS OWN WINDOW — today's floss on Today,
         tomorrow's on Tomorrow — which is what `asOf` gives it; the row's one flag would be the
         same answer on every tab, which is the defect marks.ts exists to end */
      out[x.id] = (goals ?? [])
        .map((g) => asOf(g, marked.marks, when, marked.legacy))
        .filter(
          (g) =>
            (inScope(g, x.scope, when) && !finished(g, got, when)) ||
            lateIn(g, got, x.scope, when, day),
        ).length
    }
    return out
  }, [goals, got, marked, day])

  /**
   * The horizons actually on the strip: the three core ones, plus any that holds something.
   *
   * ⚠️ IT DEPENDS ON `counts`, WHICH IS WHY IT SITS HERE AND NOT BESIDE `VIEWS`. A tab appears
   * the moment a goal lands in it and goes again when that goal is finished — which is right,
   * and means the strip is never showing a window with nothing to say.
   */
  const shown = useMemo(() => VIEWS.filter((x) => x.core || (counts[x.id] ?? 0) > 0), [counts])
  /**
   * ⚠️ AND IF THE OPEN TAB STOPS BEING SHOWN, THE PANEL HAS TO FOLLOW. Finishing the last month
   * goal while looking at This month would otherwise leave the body of a window with no tab
   * above it and no way back — the strip would simply have one fewer button and the room would
   * look broken rather than tidy.
   */
  useEffect(() => {
    if (shown.length && !shown.some((x) => x.id === view)) setView(shown[0].id)
  }, [shown, view])

  /**
   * The tabs actually drawn, and what goes behind More ▾ (#298).
   *
   * ⚠️ TWO OR MORE FAR ONES GO BEHIND IT; ONE STAYS A TAB. Six horizons in a strip that scrolled
   * sideways was half a strip off-screen on a phone, so month, year and years — the ones you look
   * at now and then — share a menu. But on most days only Years has anything to show, and a menu
   * holding one item is a tap that buys nothing, so a lone far horizon is simply a tab, as before.
   *
   * ⚠️ AND THE OPEN ONE IS ALWAYS A TAB. A panel has to be labelled by the tab that opened it, and
   * a strip that did not show where you are would leave This month's goals under no heading at all.
   */
  const far = useMemo(() => shown.filter((x) => x.far), [shown])
  const tabs = useMemo(() => {
    if (far.length < 2) return shown
    const near = shown.filter((x) => !x.far)
    const there = far.find((x) => x.id === view)
    return there ? [...near, there] : near
  }, [shown, far, view])
  /* what More ▾ holds that is not already a tab, and so what its count is about */
  const behind = far.length < 2 ? [] : far.filter((x) => x.id !== view)
  const viewAt = tabs.findIndex((x) => x.id === view)
  /**
   * ⚠️ THE OPEN TAB IS SCROLLED INTO THE STRIP. Picking This year from More ▾ adds it as a fifth
   * tab, and five do not fit a phone — measured at 375, the chosen tab sat at 241–298px of a
   * 260px strip, under the fade at its edge, so the room changed and the strip did not show where
   * to. Scrolled by hand rather than with `scrollIntoView`, which may move the page as well.
   */
  const stripRef = useRef<HTMLDivElement | null>(null)
  /* ⚠️ and the fade at its edge goes once nothing is past it — it says "there is more", and at
     the end of the strip that is untrue, and it dims the very tab just scrolled to */
  const atEnd = (strip: HTMLElement) => {
    strip.dataset.end = String(strip.scrollLeft + strip.clientWidth >= strip.scrollWidth - 1)
  }
  useEffect(() => {
    const strip = stripRef.current
    const on = strip?.querySelector<HTMLElement>('[aria-selected="true"]')
    if (!strip || !on) return
    const s = strip.getBoundingClientRect()
    const r = on.getBoundingClientRect()
    /* 24px is the fade the strip's mask draws over its last stretch */
    if (r.right > s.right - 24) strip.scrollLeft += r.right - s.right + 24
    else if (r.left < s.left) strip.scrollLeft -= s.left - r.left
    atEnd(strip)
  }, [view, half, tabs])

  /** which streak fetch is the current one — see the note in `load` about late answers */
  const runSeq = useRef(0)

  /* ⚠️ the newest load speaks, not the last to answer — see chronicle/latest.ts */
  const [loads] = useState(latestOnly)
  const load = useCallback(async () => {
    const ticket = loads.start()
    if (!authed) {
      setGoals([])
      setLoaded(true)
      return
    }
    const [mine, a] = await Promise.all([myGoals(), myActivities()])
    if (!loads.current(ticket)) return
    /**
     * ⚠️ THE MARKS ARE SET WITH THE GOALS, NOT AFTER THEM. A repeating tick-box reads its done
     * state from its mark, so goals painted before their marks arrive would draw every one of them
     * unticked for the length of a round trip and then flip — after every tick, since a tick
     * reloads. The tally can arrive later; a meter filling in is not a box changing its mind.
     */
    const mk = await marksFor(markAsks(mine, [todayISO(), tomorrowISO()]))
    if (!loads.current(ticket)) return
    setGoals(mine)
    if (mk) setMarked(mk)
    setMarksRead(mk !== null)
    setActs(a)
    /**
     * ⚠️ EVERY DERIVED GOAL, NOT JUST THE ONES ON SCREEN. Asking per view would mean the counts on
     * the window strip were right for the window you were looking at and zero everywhere else —
     * and the strip's whole job is to say where the work is before you go there.
     */
    /* ⚠️ DEDUPED ON THE KEY, which is now the identity of the question rather than of the goal:
       a repeating daily goal is two different asks here — today's window and tomorrow's — and
       collapsing them to one was the bug windowKey is named after */
    const asks = [
      ...new Map(
        [todayISO(), tomorrowISO()].flatMap((d) => tallyAsks(mine, d)).map((x) => [x.key, x]),
      ).values(),
    ]
    const got = asks.length ? await tally(asks) : {}
    if (!loads.current(ticket)) return
    setGot(got)
    setLoaded(true)
    /**
     * ⚠️ THE STREAKS ARE NOT AWAITED, and that is a measured decision rather than a style one.
     * A streak asks about THIRTY-ONE windows per repeating goal, so ten of them is 310 questions
     * in one call. Timed against a year of a heavy user — 2,196 sessions over 19 activities —
     * that call takes **617ms**, and twenty asks take 42ms.
     *
     * `load()` is what every write waits on — `after()` calls it when you tick a goal, stop a
     * timer, edit a span. Awaiting the streaks inside it would put six tenths of a second in
     * front of every one of those, for a number that only decorates a chip. Letting it land on
     * its own turns the cost into "the flames appear a moment later" instead of "the room pauses
     * after every tap".
     *
     * ⚠️ THOSE FIGURES ARE THE ONES AFTER THE FIX, and this note used to say otherwise. The
     * function answered each ask with its own scan of the record, which was **2.75 seconds** for
     * the same 310; `chronicle_tally_one_pass` made it one pass on 13 Oct and this comment went
     * on claiming the old number — "it still costs the database the same", with a pointer to the
     * evidence "for whoever finishes it", two days after it was finished. The decision above is
     * unchanged and the reason for it is not: 617ms in front of every tap is still worth moving
     * out of the way, but it is a choice about feel rather than a workaround for a slow query.
     * See docs/2026-10-13-chronicle-tally-cost.sql, which is now the record of how it was done.
     *
     * ⚠️ AND THE ANSWER IS DROPPED IF THE GOALS HAVE MOVED ON. Without that, a slow streak reply
     * can land after a later load has already replaced the goals, painting runs for rows that are
     * no longer there — the same guard `Looking` uses for its own late answers.
     */
    const back = streakAsks(mine, todayISO())
    if (!back.length) {
      setRuns({})
      return
    }
    const mark = ++runSeq.current
    void tally(back).then((r) => {
      if (mark === runSeq.current) setRuns(r)
    })
  }, [authed, loads])

  useEffect(() => {
    void load()
  }, [load])

  /* Retry on a marks read that failed: the same load every write ends in */
  const retryMarks = async () => {
    setRetrying(true)
    try {
      await load()
    } finally {
      setRetrying(false)
    }
  }

  /* leaving the tab is when finished work from a closed window rolls off — see `kept` */
  useEffect(() => {
    setKept([])
  }, [view])

  const v = shown.find((x) => x.id === view) ?? shown[0] ?? VIEWS[0]
  const on = v.when()
  const win = windowOf(v.scope, on)
  /** the goal form — see useGoalForm */
  const goalForm = useGoalForm({ goals, acts, v, on, busy, setBusy, setSay, setKept, load })
  const { setAdding, setFixing, fillGoalForm, openAdd } = goalForm

  /**
   * Every goal as it stands in the window on screen — see `asOf`. A one-off comes through as it
   * is; a repeating goal carries THIS window's tick and count rather than the row's.
   *
   * ⚠️ EVERY LIST AND FIGURE BELOW READS THIS, NOT `goals`, which is the point of naming it. The
   * list, the late list, the Done snapshot and the "N left" line under the heading are four answers
   * about one set of rows; one of them reading the raw goals would be a line saying "1 left" over a
   * floss that is ticked, which is exactly the shape CLAUDE.md §2 warns about.
   */
  const goalsOn = useMemo(
    () => (goals ?? []).map((g) => asOf(g, marked.marks, on, marked.legacy)),
    [goals, marked, on],
  )

  /* ⚠️ memoised on the list and the view, because `inScope` runs per goal per render and the
     filter is the only work this component does that grows with somebody's history */
  /**
   * ⚠️ AND A REPEATING DAILY GOAL ON ONE OF ITS OFF DAYS IS LISTED WHEN IT WAS DONE ANYWAY — an
   * extra swim, or a tick made before an edit left today out. Evan's rule is that a schedule never
   * erases an earned completion, and a finished row disappearing from the list the moment its
   * schedule changed would look exactly like the completion being erased. `kept` holds it through
   * an untick, so the row does not vanish from under the thumb that pressed it — the same reason
   * late goals are kept.
   */
  const mine = useMemo(
    () =>
      goalsOn.filter(
        (g) =>
          inScope(g, v.scope, on) ||
          (v.scope === 'day' && offOn(g, on) && (finished(g, got, on) || kept.includes(g.id))),
      ),
    [goalsOn, got, kept, v.scope, on],
  )

  /**
   * The goals whose own window has closed with them unfinished — see `late` in goal.ts.
   *
   * ⚠️ A SECOND LIST RATHER THAN A WIDER FIRST ONE. `mine` is what this window is for, and
   * mixing a thing you failed to do last Tuesday into it would make the list stop answering
   * that question. They are drawn under a heading of their own, below, each one saying what it
   * was for — so the window's own work is still the first thing on the screen.
   */
  const overdue = useMemo(
    () =>
      goalsOn.filter(
        (g) => pastIn(g, v.scope, on, todayISO()) && (!finished(g, got, on) || kept.includes(g.id)),
      ),
    [goalsOn, got, v.scope, on, kept],
  )

  /**
   * Which of this window's goals were already finished when you arrived at it — see `arrange`.
   *
   * ⚠️ A SNAPSHOT, TAKEN ONCE PER ARRIVAL, which is why the effect reads the goals and the tally
   * without depending on them. Depending on them would re-sort the list on every tick, which is
   * the row moving out from under the thumb that `arrange` exists to prevent. Leaving the tab and
   * coming back — or leaving the room — is the arrival that sorts again.
   *
   * ⚠️ A LAYOUT EFFECT, so the list is never painted in the unsorted order first. With a plain
   * effect the finished goals drew at the top for one frame and then dropped to the bottom, which
   * is a row moving under somebody's eye on the very first look.
   */
  const [settled, setSettled] = useState<Settled | null>(null)
  /* ⚠️ AND A NEW DAY IS AN ARRIVAL TOO — see `Settled` for what leaving `on` out of this did */
  useLayoutEffect(() => {
    if (!loaded) return
    setSettled((was) =>
      was && was.view === view && was.on === on
        ? was
        : { view, on, ids: new Set(mine.filter((g) => finished(g, got, on)).map((g) => g.id)) },
    )
    /* eslint-disable-next-line react-hooks/exhaustive-deps */
  }, [view, loaded, on])
  const order = useMemo(
    () => arrange(mine, overdue, settledFor(settled, view, on)),
    [mine, overdue, settled, view, on],
  )

  /**
   * Goals finished while you watch: the row fills, and the phone buzzes if that is turned on.
   *
   * ⚠️ NOT THE ONES ALREADY DONE WHEN YOU ARRIVE. `useFresh` takes its first look once the room
   * has loaded (the tally with it), and again on every new horizon or day, so only a goal that
   * becomes finished on this screen counts — a tick, a + that reaches the target, or the record
   * filling one after a Stop.
   */
  const filledIds = useMemo(
    () => [...mine, ...overdue].filter((g) => finished(g, got, on)).map((g) => g.id),
    [mine, overdue, got, on],
  )
  const filled = useFresh(loaded ? filledIds : [], `${view}|${on}|${loaded}`, () => buzz('done'))

  /**
   * Write one window of a repeating goal, and show it at once.
   *
   * ⚠️ THE ROOM IS TOLD BEFORE THE RELOAD, so the box changes under the thumb that pressed it
   * rather than a round trip later. A refusal undoes nothing because nothing was assumed: the mark
   * is only set locally once the server has said yes, and the refusal goes to the toast — the one
   * a person can meet is a page left open across midnight, ticking a window that has not begun.
   */
  const mark = async (g: Goal, at: MarkAt, progress: number | null, done: boolean | null) => {
    const bad = await setMark(g.id, at, progress, done)
    if (bad) {
      showToast(bad.why.charAt(0).toUpperCase() + bad.why.slice(1))
      return
    }
    const key = windowKey(g.id, at.from)
    setMarked((m) => ({
      ...m,
      marks: {
        ...m.marks,
        [key]: { progress: progress ?? g.progress, done: done ?? g.done },
      },
    }))
  }

  /* a repeating goal's window through its mark, anything else through the row — see HandWrite */
  const send = async (g: Goal, w: HandWrite) => {
    if (w.at !== null) await mark(g, w.at, w.progress, w.done)
    else await setProgress(g.id, w.progress, w.done)
  }

  const bump = async (g: Goal, by: number) => {
    if (busy) return
    /* ⚠️ a repeating goal's count is this window's, from the mark — see `asOf`; a one-off's is
       the row's, which is its only window */
    const w = bumpTo(g, on, by, marksRead)
    if (!w) return
    setBusy(true)
    await send(g, w)
    setBusy(false)
    await load()
  }

  /**
   * Start the activity a goal counts, from the row that names it.
   *
   * ⚠️ IT GOES THROUGH `chronicle_start` LIKE EVERY OTHER WAY IN, which is what makes one tap
   * safe while something else is running: the function closes the open sitting, deletes a
   * mis-press under a second, and opens the next, so the record stays continuous and there is
   * nothing to tidy up afterwards. Switching is the same call as starting.
   *
   * ⚠️ AND IT REFUSES THE ONE YOU ARE ALREADY IN, which that same function would not: pressing
   * Start on the running activity closes your sitting and opens a fresh one, splitting what you
   * are doing in two with nothing on screen to say it happened. `startFor` carries the flag and
   * the row draws a word instead of a button.
   *
   * The clock at the top of this half is the confirmation, so nothing is said on success; a
   * refusal has no other voice and goes to the toast.
   */
  const startAt = async (from: { activity: string; name: string; running: boolean }) => {
    if (busy || from.running) return
    setBusy(true)
    const bad = await startTimer(from.activity)
    setBusy(false)
    if (bad) {
      showToast(bad.why.charAt(0).toUpperCase() + bad.why.slice(1))
      return
    }
    buzz('start')
    /* the stopwatch is the Timer's, and `beat` is how this room tells it the record moved */
    setBeat((n) => n + 1)
    await load()
  }

  const tick = async (g: Goal) => {
    if (busy) return
    const w = tickTo(g, on, marksRead)
    if (!w) return
    /* ⚠️ BEFORE THE WRITE, not after: `load()` replaces the goals and the row is re-filtered on
       that render, so an id remembered afterwards arrives too late to keep anything on screen */
    if (pastIn(g, v.scope, on, todayISO()) || offOn(g, on)) {
      setKept((k) => (k.includes(g.id) ? k : [...k, g.id]))
    }
    setBusy(true)
    await send(g, w)
    setBusy(false)
    await load()
  }

  /**
   * Put one goal on the profile, or take it off.
   *
   * ⚠️ IT SHOWS NOTHING ON ITS OWN. The chronicle block has to be asking for goals as well, so a
   * member who ticks this and has no block — or a block that does not want goals — has published
   * nothing. Said in the title rather than left to be discovered.
   */
  /**
   * ⚠️ IT NARROWS FROM `certain`, NEVER WIDENS. `!g.shared` was the old toggle, and on a goal at
   * `certain` the boolean is already false — so pressing it asked for `shared = true`, which the
   * tier sync turns into `friends` and the drop trigger then strips the list from. One press,
   * from "three chosen friends" to "every friend", on a control whose label said "put this on
   * your profile". Anything that is already on the profile comes off; only `private` goes on.
   */
  const putOnProfile = async (g: Goal) => {
    setBusy(true)
    await shareGoal(g.id, g.visibility === 'private')
    setBusy(false)
    await load()
  }

  const remove = async (g: Goal) => {
    if (!window.confirm(`Delete “${g.title}”?`)) return
    setBusy(true)
    await dropGoal(g.id)
    setBusy(false)
    await load()
  }

  /**
   * What a visitor sees. Reachable only by a shared link — chronicle is `nav: member` in
   * places.ts, which explains there why it has no demo: a page of invented goals teaches nobody
   * anything. So this is a description and a door, and deliberately nothing else.
   *
   * ⚠️ IT SAID "A PLANNER" FOR EIGHT STEPS AFTER IT STOPPED BEING ONE. This copy was written at
   * step 1, when the room really was only the horizons — and it stayed while the stopwatch, the
   * record, the routines, the plans and the ratings were built on top of it. The room's own blurb
   * three lines below says "Two halves"; the pitch outside the door still said one. A sentence
   * that describes a feature is a thing a later feature can make untrue, and nothing fails when
   * it does.
   *
   * ⚠️ AND "Sign in to use it." WAS NOT A LINK. Every other members-only room pairs that sentence
   * with the house's `<a href="#signin" className="btn">` — the Circuit and Investments both do.
   * This told somebody to do something and gave them no way to do it, which is worse than saying
   * nothing: they are already on the one page that cannot help them.
   */
  if (!authed) {
    return (
      <section className="card">
        <h2 className="section-title">Chronicle</h2>
        <p className="muted">
          Two halves: a stopwatch for what you are doing, and what you are aiming at — today, this
          week, this year, and the things that take years. Point a goal at an activity and it fills
          itself in as you work.
        </p>
        <p className="muted">
          It lives in your account rather than in this browser, so it is on your phone too.
        </p>
        <a href="#signin" className="btn">
          Sign in
        </a>
      </section>
    )
  }

  /**
   * One goal's row — the same tick, meter, chips and ⋯ wherever it is drawn.
   *
   * ⚠️ ONE RENDERER FOR THREE PLACES — the window's own goals, the late ones under "From before",
   * and the Done fold. A second copy of this block would be the place where those quietly drift
   * apart; it used to be one map with the headings emitted at its boundaries, and the fold is why
   * it is a function now. `isLate` is the one thing the row cannot work out for itself.
   */
  const goalRow = (g: Goal, isLate: boolean) => {
    const s = share(g, got, on)
    const done = finished(g, got, on)
    const auto = derived(g)
    const have = reached(g, got, on)
    /**
     * ⚠️ FREE, WHICH IS THE WHOLE REASON IT EXISTS. `streakAsks` already fetches
     * thirty-one windows for every repeating goal and the chip throws all but the run
     * away — the room was paying for a month of history and showing one number. These
     * are the same answers, read instead of discarded: no query, no state, no load.
     */
    /* ⚠️ THE ROW, NOT THE RECORD: windows from before the goal was made are left
                       off, and a day the schedule leaves out is `off` unless it was met — see
                       `rowOf`. The chip's number below is read from the same row, so the two can
                       never disagree about which days counted. */
    const marks = rowOf(g, runs, on)
    const act = g.activity ? acts.find((a) => a.id === g.activity) : null
    const from = g.activity
      ? (act?.name ?? 'an activity')
      : g.cat
        ? (CATS.find(([c]) => c === g.cat)?.[1] ?? g.cat)
        : null
    /* ⚠️ "from Writing · pages" rather than just "from Writing", because two goals on
                 one activity — an hour a day AND four pages a day — are otherwise identical on
                 screen while measuring completely different things */
    const fromWhat = auto && g.counts === 'amount' && act?.metric ? act.metric : null
    /* an activity that has been archived; a category source cannot be, so `cat` is never
                 gone and only a goal pointing at an activity can say this */
    const srcGone = !!act?.archived
    /* what ▶ on this row would start, and whether it is already going — the rule
                 and its three refusals are in `startFor` */
    const canStart = startFor(g, acts, runningAct)
    /* ⚠️ TOMORROW'S FLOSS CANNOT BE TICKED TODAY — the writer refuses a window that
                       has not begun — so the controls say so rather than offering a press that
                       would only come back as a refusal */
    /* only where there IS a box or a ± — a goal the record counts has nothing to
                       press, and "opens tomorrow" on it was a line about a control it never had */
    const notYet = !auto && !markOpen(g, on, todayISO())
    /* ⚠️ and a repeating goal whose marks could not be read has nothing it may send — see
       `bumpTo`; the room says why above the list */
    const held = !auto && tickTo(g, on, marksRead) === null
    return (
      <li
        key={g.id}
        className={'chron-goal' + (done ? ' is-done' : '') + (filled.has(g.id) ? ' is-filled' : '')}
      >
        <div className="chron-goal-top">
          {/**
           * ⚠️ THE TITLE AND ITS CHIPS WRAP AMONG THEMSELVES, AND THE BUTTONS KEEP A COLUMN. They
           * were all siblings in one wrapping row, so a goal with two chips — "urgent" and "~10m" —
           * sent its ⋯ to a line of its own under an empty space, a row twice the height it needed.
           * Measured at 375 on the first build of #298. The same cure as a log row's facts.
           */}
          <span className="chron-goal-what">
            {s == null ? (
              <label className="chron-tick">
                <input
                  type="checkbox"
                  checked={g.done}
                  disabled={notYet || held}
                  onChange={() => void tick(g)}
                />
                <span>{g.title}</span>
              </label>
            ) : (
              <span className="chron-name">{g.title}</span>
            )}
            {/* ⚠️ "every day" rather than "repeats": the useful half of the fact is the
                        cadence and the room already knows it, so a chip saying only that a thing
                        repeats is a label that raises the question it should answer */}
            {repeats(g) ? (
              <span className="chron-chip">
                {g.scope === 'day' ? daysText(maskOn(g.days ?? [], on)) : `every ${g.scope}`}
              </span>
            ) : null}
            {/* ⚠️ said, because a row on a list it is not due on needs a reason
                                to be there — it was done anyway, or before today was left out */}
            {offOn(g, on) ? (
              <span className="muted chron-notyet">
                not due {v.id === 'tomorrow' ? 'tomorrow' : 'today'}
              </span>
            ) : null}
            {notYet ? <span className="muted chron-notyet">opens tomorrow</span> : null}
            {/**
             * ⚠️ A CADENCE THE ROOM HAS NO VIEW FOR SAYS SO. `homeFor` lists a quarter goal
             * under the year, because the year is the nearest cadence left and the
             * alternative — which is what happened — is a goal in no list at all. But an
             * unlabelled quarter goal sitting among the year's would be a quiet lie about
             * what it is, and the member needs to know in order to edit it into something
             * the room does show.
             */}
            {!repeats(g) && homeFor(g.scope) !== g.scope ? (
              <span
                className="chron-chip"
                title={`A ${g.scope} goal, listed here because the room has no ${g.scope} view`}
              >
                this {g.scope}
              </span>
            ) : null}
            {/**
             * ⚠️ WHAT IT WAS FOR, because the row is in a window it does not belong to.
             * The heading says these are from before; only this says from WHEN, and
             * without it a goal under Today looks like a goal for today that the room has
             * decided to shout about.
             */}
            {isLate ? (
              <span
                className="chron-chip is-late"
                title={`Not finished, and the ${g.scope} it was for has ended`}
              >
                was for {wasFor(g)}
              </span>
            ) : null}
            {/**
             * ⚠️ FLAGGED ONLY WHEN IT IS FLAGGED. Ordinary is the overwhelming majority, and
             * a chip reading "ordinary" on every row would be noise that makes the two that
             * matter harder to find rather than easier — which is the opposite of what a
             * priority is for. The order already puts these at the top; the chip says why.
             */}
            {g.priority > 0 ? (
              <span
                className={'chron-chip is-pri' + (g.priority === 2 ? ' is-now' : '')}
                title={g.priority === 2 ? 'Urgent' : 'Important'}
              >
                {g.priority === 2 ? 'urgent' : 'important'}
              </span>
            ) : null}
            {/* ⚠️ "~20m" with the tilde, because it is a guess and a bare "20m" beside a
                        row that also carries real measured minutes reads as one of them */}
            {g.est != null ? (
              <span className="chron-chip is-est" title="How long you thought it would take">
                ~{spanText(g.est * 60_000)}
              </span>
            ) : null}
            {/**
             * ⚠️ TWO IN A ROW IS THE FLOOR, because "a streak of 1" is just "done", and a
             * badge that appears the first time you do anything teaches nobody that it
             * means anything. It earns its place on the second window.
             */}
            {(() => {
              const run = streakFrom(marks)
              return run >= 2 ? (
                <span className="chron-chip is-run" title={`${run} ${g.scope}s in a row`}>
                  🔥 {run}
                </span>
              ) : null
            })()}
            {/* ⚠️ a derived goal says WHERE its number comes from, because a number that
                        moves on its own and does not say why reads as a bug rather than a feature */}
            {/**
             * ⚠️ AND IT SAYS WHEN THAT SOURCE IS ARCHIVED, which is the same lesson
             * `readRoutine` was written for one surface over: an archived activity can
             * never gain another minute, because `chronicle_start` refuses one with an
             * `archived_at`. So a derived goal pointing at one reads 0 / 30 for ever and
             * the room said nothing — the only clue was a number that had stopped
             * moving, which reads as a bug in the counting rather than a consequence of
             * something you did on purpose.
             *
             * ⚠️ IN THE TEXT, NOT ONLY THE TITLE. A tooltip does not exist on a phone,
             * and this is the whole explanation for the row; the title carries the
             * advice, the chip carries the fact.
             */}
            {from ? (
              <span
                className={'chron-chip is-auto' + (srcGone ? ' is-gone' : '')}
                title={
                  srcGone
                    ? `${from} is archived — this cannot move again until you bring it back, or point the goal somewhere else`
                    : undefined
                }
              >
                from {from}
                {fromWhat ? ' · ' + fromWhat : ''}
                {srcGone ? ' · archived' : ''}
              </span>
            ) : null}
            {/**
             * ⚠️ A WORD RATHER THAN A SECOND ▶. Pressing Start on the activity you are
             * already in is a real call that closes your sitting and opens a new one, so
             * the row must not offer it — and the fact is worth saying anyway: it is the
             * only thing on this half tying the clock at the top to the goal it is
             * filling. The chip takes the ▶'s place rather than sitting beside it.
             */}
            {canStart?.running ? (
              <span className="chron-chip is-going" title={`${canStart.name} is running now`}>
                running
              </span>
            ) : null}
          </span>
          {/**
           * ⚠️ ⋯ AND, ON A GOAL THAT COUNTS AN ACTIVITY, ▶ — AND THEY MOVE AS ONE, the way a log
           * row's facts do. Loose siblings of a wrapping row split across lines: at 375 "Water the
           * plants" once put two buttons on the title's line and left the third alone on the next.
           */}
          <span className="chron-goal-do">
            {/**
             * ⚠️ THE ROW THAT KNOWS WHAT TO DO CAN NOW DO IT. A goal counting an
             * activity named that activity in a chip and offered no way to begin it:
             * the switch tiles are on the other half, so "work out 20 minutes a day"
             * and the twenty minutes lived on two screens. One tap starts it, or
             * switches to it from whatever else is running — `chronicle_start` makes
             * both the same call and leaves no trace of a mis-press.
             */}
            {canStart && !canStart.running ? (
              <button
                className="btn btn-ghost chron-x chron-go"
                onClick={() => void startAt(canStart)}
                disabled={busy}
                /* ⚠️ THE SAME WORDS IN BOTH. `aria-label` wins over `title` as the
                                     name, so a reader heard "Start Dishes" about a button whose own
                                     tooltip said Switch — and switching is the thing it does that
                                     needs saying, because something else is about to stop. */
                aria-label={runningAct ? `Switch to ${canStart.name}` : `Start ${canStart.name}`}
                title={runningAct ? `Switch to ${canStart.name}` : `Start ${canStart.name}`}
              >
                ▶
              </button>
            ) : null}
            {/**
             * ⚠️ ONE ⋯ FOR CHANGE, YOUR PROFILE AND DELETE — see `goalSheet`. The sheet says each in
             * words, which matters most for the middle one: whether other people read the title of
             * something you wrote about your own life was a ◍/◉/○ glyph explained by a tooltip, and a
             * tooltip does not exist on a phone.
             */}
            <button
              type="button"
              className="btn btn-ghost chron-x chron-more"
              aria-haspopup="dialog"
              aria-label={`${g.title}: change it, your profile, or delete it`}
              onClick={() => setGoalSheet(g.id)}
            >
              ⋯
            </button>
          </span>
        </div>
        {/**
         * ⚠️ UNDER THE TITLE, NOT BESIDE IT. Everything else on that row is a chip or a
         * number — a cadence, a flag, a bar — and a sentence wedged among them would
         * either push them off the end or be clipped to a word. This is the only part of
         * a goal that can be prose, so it gets its own line and wraps.
         */}
        {g.note ? <p className="muted chron-goal-why">{g.note}</p> : null}
        {s != null && (
          <div className="chron-meter">
            <div className="chron-bar">
              <i style={{ width: `${Math.round(s * 100)}%` }} />
            </div>
            <span className="chron-num">
              {/* ⚠️ rounded for reading, and the raw value is never shown: minutes come
                            back as a fraction of a minute from the overlap sum, and "29.983 / 30"
                            is a number that looks broken rather than nearly done.
                            ⚠️ AND GROUPED, by countText — the seed's own "20,000 reps" read
                            "180 / 20000 reps" here, the same number twice in two notations.
                            `g.target!` is safe because `s != null` IS "target is a positive
                            number" — see share(), which TypeScript cannot narrow through. */}
              {countText(auto ? Math.round(have) : have)} / {countText(g.target!)} {g.unit}
            </span>
            {/* ⚠️ NO PLUS AND MINUS ON A DERIVED GOAL. There is nothing to press — the
                          record is the number — and buttons that looked like they moved it would
                          either lie or fight the next tally. */}
            {!auto && (
              <>
                <button
                  className="btn btn-ghost"
                  disabled={notYet || held}
                  aria-label={`One less for ${g.title}`}
                  onClick={() => void bump(g, -1)}
                >
                  −
                </button>
                <button
                  className="btn btn-ghost"
                  disabled={notYet || held}
                  aria-label={`One more for ${g.title}`}
                  onClick={() => void bump(g, 1)}
                >
                  +
                </button>
              </>
            )}
          </div>
        )}

        {/**
         * ⚠️ ONE MARK PER WINDOW ALREADY FETCHED — see marksOf. The chip says "🔥 4"; this
         * says which four, and what the month around them looked like. It costs no query.
         *
         * ⚠️ IT IS NOT A CONTROL, so it carries no touch target and nothing to press. A
         * month of history you can tap is a month of history somebody taps by accident
         * while scrolling.
         *
         * ⚠️ AND IT IS READ ALOUD AS A SENTENCE. Thirty-one `<i>`s are thirty-one pieces
         * of nothing to a screen reader, so the row is aria-hidden and the count sits
         * beside it in sr-only text — the same division the tick-boxes use.
         */}
        {marks.length > 0 && (
          <>
            <div className="chron-marks" aria-hidden>
              {marks.map((m, i) => (
                <i key={i} className={'is-' + m} />
              ))}
            </div>
            <span className="sr-only">
              {marks.filter((m) => m === 'met').length} of the last {marks.length} {g.scope}s
              reached
            </span>
          </>
        )}
      </li>
    )
  }

  return (
    <section className="card chron">
      {/* ⚠️ ONE LINE, THE CIRCUIT'S SHAPE, and it is not the blurb coming back (see below). A
          newcomer could not tell from the name what the room is for (OPEN-DECISIONS §30d,
          decided 4 Dec); the Circuit says it in a subtitle on the title line, and so does this.
          `.cz-subtitle` hides it on a phone, where the title line is chrome before content.
          The heading's own bottom margin moves to the row, so the room below does not shift. */}
      <div
        style={{
          display: 'flex',
          alignItems: 'baseline',
          gap: '0.75rem',
          flexWrap: 'wrap',
          marginBottom: 'var(--sp-2)',
        }}
      >
        <h2 className="section-title" style={{ margin: 0 }}>
          Chronicle
        </h2>
        <span className="muted cz-subtitle" style={{ fontSize: '0.85rem' }}>
          Time what you do. Aim at what matters.
        </span>
      </div>

      {/**
       * ⚠️ THE ROOM HAS TO SAY WHAT IT IS, and it did not. Reported plainly by the person who
       * asked for it and watched it get built — "i am not sure how most of it works yet" — which
       * is as clear a signal as a room can give. Every word in it was mine: scope, source,
       * repeats, and three category names he had never used.
       *
       * ⚠️ TWO SENTENCES, AND THE LONG VERSION LIVES IN A COMMENT. The page gets the shortest true
       * thing; docs/2026-10-12-chronicle-design.md gets the reasoning.
       *
       * ⚠️ AND IT IS ONE OF A PAIR — the signed-out blurb above says the same thing to somebody
       * who cannot see this. They drifted the day the Years view shipped: that commit added "and
       * the things that take years" to the signed-out one and left this one ending at "this
       * year", so the room that HAS the tab was the one not mentioning it. A horizon added here
       * is two sentences to change, not one.
       *
       * ⚠️ AND IT LOST A SENTENCE THE DAY THE HALVES GOT LABELS. It opened "Two halves. The
       * stopwatch below… The tabs under it…", which was a diagram in words because neither half
       * had a name on screen. They do now, so the blurb names them instead of describing where
       * they sit — and "the tabs under it" had stopped being true the moment the horizon strip
       * moved inside Aims. The signed-out one claims no layout, so it still reads correctly.
       */}
      {/**
       * ⚠️ THE PARAGRAPH IS GONE, AND THE STRIP BELOW ALREADY SAID IT. It explained that Day is
       * the stopwatch, Aims is what you are aiming at and Friends is other people — which is
       * word for word what the three buttons under it carry on their own faces. Fifty words
       * repeating three labels, folded or not: "id rather the ui just be simple and easy that
       * doesnt need tons of reading to make sense".
       *
       * ⚠️ FOLDING IT WAS NOT ENOUGH, which is the useful half of this. A fold makes a wall of
       * text cheaper to skip; it does not make it worth reading, and it leaves a handle on screen
       * advertising homework. The question a fold answers is "where do I put this?" and the
       * question here was "does this need to exist?" — it did not, because the thing it described
       * is visible.
       *
       * ⚠️ WHAT IT DID SAY AND THE STRIP DOES NOT is that a numbered goal can point at an
       * activity and fill itself in. That is one fact, it belongs where goals are, and the Aims
       * half has a blurb of its own per horizon — so it is said there or not at all, rather than
       * to everybody on arrival.
       */}
      {/**
       * ⚠️ THE TIMER COMES FIRST, which is what this comment claimed while the element sat below
       * the window strip — the layout and the sentence disagreed and the sentence was the one I
       * had read. A running clock is the one thing in this room that is true regardless of which
       * horizon you are looking at, so a session you forgot to stop must not be able to hide
       * behind a tab.
       *
       * ⚠️ AND THE DAY IT WRITES INTO FOLLOWS THE VIEW only for Today and Tomorrow, because those
       * are the two views that name a day. The longer windows show the record for today.
       */}
      {/**
       * ⚠️ THE TIMER AND THE RAIL ARE ONE ROW at a width that has room for it, which is the shape
       * the HTML app has and this did not. Below 900px the rail drops under the timer rather than
       * squeezing it — a 15rem column beside a stopwatch on a phone is two things too narrow to
       * read instead of one of each.
       */}
      {/**
       * ⚠️ THE ROOM'S OWN NAV, above the body rather than inside the timer, because the strip
       * governs the whole room and the timer is one of the things it governs. It sits over
       * `chron-body` so that in the day half the order is strip → day → stopwatch → log, and in
       * the aims half strip → stopwatch → horizon strip → goals: the stopwatch under the strip
       * either way, which is the one thing that must not move.
       */}
      {/**
       * ⚠️ NOT A TABLIST, and the horizon strip below it is. A tab needs a panel, and the day
       * half's panel is six blocks inside `Timer` with no element of its own to point an
       * `aria-controls` at — inventing one to satisfy the pattern would be a wrapper that exists
       * for a screen reader and lies to it about what it holds. Two pressed buttons is what this
       * is, so that is what it says.
       */}
      <div className={'chron-halves' + (SHOWN.length > 4 ? ' is-five' : '')}>
        {SHOWN.map(([id, label, hint]) => {
          /**
           * ⚠️ WHAT IS DUE, ON THE BUTTON THAT LEADS TO IT. This is the Today tab's own count,
           * moved up one level: the same `counts` the horizon strip draws, never a second sum,
           * because two numbers for one question is how they come to disagree.
           *
           * ⚠️ IT WAS WRITTEN FOR A ROOM THAT OPENED ON DAY, and it keeps its job now that the
           * room opens here — see the note on `half`. It was the only thing telling the Day half
           * that anything was due; it is now what keeps saying so once you leave this one, which
           * is the same sentence pointed the other way.
           *
           * ⚠️ AND IT IS ABSENT AT ZERO RATHER THAN READING 0, which CLAUDE.md §2 is otherwise
           * suspicious of — a figure that vanishes hides work instead of reporting it. It is
           * right here because the number counts UNFINISHED things: nothing due and everything
           * done are the same news, and the tab is still there to say which.
           */
          const due = id === 'aims' ? (counts['today'] ?? 0) : 0
          return (
            <button
              key={id}
              aria-pressed={half === id}
              className={'btn' + (half === id ? ' is-on' : ' btn-ghost')}
              onClick={() => setHalf(id)}
            >
              <span className="chron-half-top">
                <span className="chron-half-name">{label}</span>
                {due > 0 ? (
                  <span className="chron-due" title={`${due} not finished today`}>
                    {due}
                    {/* ⚠️ OR THE BUTTON IS ANNOUNCED AS "AIMS 3", which is a number with no noun
                        on it. `.sr-only` here is the absolute-clip kind, so it costs no layout. */}
                    <span className="sr-only"> not finished today</span>
                  </span>
                ) : null}
              </span>
              <small>{hint}</small>
            </button>
          )
        })}
      </div>

      {/* ⚠️ THE SIDE COLUMN ONLY WHERE IT IS DRAWN. It was reserved whenever an activity existed,
          so every half but Day had 15rem of nothing beside the stopwatch at a desktop width */}
      <div className={'chron-body' + (half === 'day' && wide && acts.length ? '' : ' is-alone')}>
        <div className="chron-main">
          <Timer
            day={v.scope === 'day' ? on : todayISO()}
            beat={beat}
            onChange={() => {
              setBeat((n) => n + 1)
              void load()
            }}
            show={half}
            openDay={asked}
            keysOff={keysOff}
            onRunning={setRunningAct}
            onShow={setHalf}
            onIdea={(text) => {
              /* today, because an idea written down is usually a thing to do soon — and the form
                 says "Add to today", so where it will land is never a guess */
              setHalf('aims')
              setView('today')
              openAdd(ideaTitle(text))
            }}
          />
        </div>
        {/**
         * ⚠️ THE SAME RULE AS THE WEEK GRID ABOVE: a rail reading 0%, 0m, 0m and "0% of the day"
         * beside a room nobody has used yet is four zeros where one instruction belongs. The big
         * number is the most prominent thing on the screen, and for a new member it would be a
         * verdict on a day they have not had a chance to spend.
         */}
        {/* ⚠️ FROM 900px ONLY. Narrower, the same rail is the first line of the Day half, folded —
            see the summary in Timer — rather than a block at the foot of it */}
        {half === 'day' && wide && acts.length > 0 && (
          <Rail day={v.scope === 'day' ? on : todayISO()} acts={acts} tick={beat} />
        )}
      </div>

      {/* ⚠️ the counts are UNFINISHED work, not totals — a strip of totals tells you how much you
          have written down, which is not a thing anybody needs to know at a glance */}
      {/**
       * ⚠️ THE WHOLE AIMS HALF, strip and panel together, because the strip is the panel's own
       * filter rather than a second navigation. Splitting them would leave a horizon chooser on
       * screen with nothing on screen for it to choose between.
       */}
      {TreeOfLife && half === 'tree' && (
        <Suspense fallback={null}>
          <TreeOfLife />
        </Suspense>
      )}

      {half === 'friends' && (
        <>
          {/* ⚠️ THE SWITCH SITS ABOVE THE LIST IT GOVERNS. This is the screen that is empty
              because sharing is off, so it is the screen that must be able to turn it on — the
              old empty state named three switches in prose and linked to none of them. */}
          <Sharing authed={authed} ask={askSharing} />
          <Friends authed={authed} />
        </>
      )}

      {half === 'aims' && (
        <>
          <div className="chron-strip-row">
            <div
              className="chron-strip"
              role="tablist"
              aria-label="How far ahead"
              ref={stripRef}
              onScroll={(e) => atEnd(e.currentTarget)}
            >
              {tabs.map((x, i) => (
                <button
                  key={x.id}
                  role="tab"
                  id={`${tabsId}-${i}`}
                  aria-selected={view === x.id}
                  aria-controls={panelId}
                  /**
                   * ⚠️ ONE TAB STOP FOR THE WHOLE STRIP, which is the contract `role="tablist"` takes
                   * on. Six buttons meant six stops on the way past, and the arrow keys — the thing a
                   * tablist tells a screen reader to expect — did nothing at all. Declaring the role
                   * and not keeping it is worse than six plain buttons, because the announcement
                   * promises a behaviour that is not there.
                   */
                  tabIndex={view === x.id ? 0 : -1}
                  className={'btn chron-tab' + (view === x.id ? ' is-on' : ' btn-ghost')}
                  onKeyDown={(e) =>
                    moveTab(e, i, tabs.length, (n) => {
                      setView(tabs[n].id)
                      setAdding(false)
                    })
                  }
                  onClick={() => {
                    setView(x.id)
                    setAdding(false)
                  }}
                >
                  {x.short}
                  {counts[x.id] ? <span className="chron-count">{counts[x.id]}</span> : null}
                </button>
              ))}
            </div>
            {/**
             * ⚠️ OUTSIDE THE TABLIST, BECAUSE IT IS NOT A TAB. A tablist promises arrow keys between
             * panels; this opens a list of them. Its count is the unfinished work behind it, the
             * same `counts` the tabs show, so a month goal due is still said on the strip.
             */}
            {behind.length > 0 && (
              <button
                type="button"
                className="btn btn-ghost chron-tab chron-far"
                aria-haspopup="dialog"
                aria-label={`More: ${behind.map((x) => x.label.toLowerCase()).join(', ')}`}
                onClick={() => setFarOpen(true)}
              >
                More
                {behind.reduce((n, x) => n + (counts[x.id] ?? 0), 0) > 0 ? (
                  <span className="chron-count">
                    {behind.reduce((n, x) => n + (counts[x.id] ?? 0), 0)}
                  </span>
                ) : null}
              </button>
            )}
          </div>

          {/**
           * ⚠️ ONE PANEL FOR SIX WINDOWS, because the element is reused rather than swapped: every
           * window draws the same blurb, the same weight line and the same list from different data,
           * so there is one box here and the label follows the open tab.
           *
           * ⚠️ AND IT ENDS BEFORE `YourCopy`. What belongs to the window goes inside; what is about
           * the whole record does not — see the note down there, which was already saying so about a
           * tab body that had no element to be outside of.
           */}
          <div id={panelId} role="tabpanel" aria-labelledby={`${tabsId}-${viewAt}`}>
            {/**
             * ⚠️ ＋ ADD SITS BESIDE THE WINDOW IT ADDS TO (#298). It was at the foot of the list, so
             * the longer the list the further the way to add to it — and on a phone with a few goals
             * it was off the first screen entirely. The button names the window to a screen reader;
             * on screen the line it sits on already does.
             */}
            <div className="chron-head">
              <p className="muted chron-blurb">
                {v.blurb}
                {win && v.scope !== 'life' ? (
                  <>
                    {' '}
                    <span className="chron-win">
                      {v.scope === 'day'
                        ? niceDate(win.from)
                        : /* ⚠️ lastDay, not `win.to` — the end is exclusive, so naming it would tell
                       somebody their month runs to the 1st of the next one. The arithmetic lives in
                       goal.ts where it is tested; it was briefly here, done with toISOString, which
                       is the UTC trap dates.ts opens with a warning about. */
                          `${niceDate(win.from)} – ${niceDate(lastDay(win))}`}
                    </span>
                  </>
                ) : null}
              </p>
              {!goalForm.adding && (
                <button
                  type="button"
                  className="btn chron-add-go"
                  aria-label={`Add to ${v.label.toLowerCase()}`}
                  onClick={() => openAdd('')}
                >
                  ＋ Add
                </button>
              )}
            </div>

            {/* ⚠️ ABOVE THE "N left" LINE, because that line, the strip's counts and every repeating
                row are read from the marks this could not load — see `marksRead` */}
            {goals !== null && !marksRead ? (
              <CouldNotLoad
                what="progress on your repeating goals"
                onRetry={() => void retryMarks()}
                retrying={retrying}
              />
            ) : null}
            {/**
             * ⚠️ IT SAYS WHAT IT COULD NOT COUNT, and that is the whole reason this is two sentences
             * rather than one number. An estimate is optional, so the minutes are a FLOOR — "about 50m"
             * on a day with three unguessed things in it is not a fifty-minute day, and showing the
             * total alone would understate it silently, which is worse than not showing it. See
             * `weight`, whose answer deliberately has no single figure in it.
             *
             * ⚠️ AND IT IS ABSENT WHEN THERE IS NOTHING TO SAY. An empty window already has its own
             * sentence below, and "0 left" under a heading is a line that only ever states the obvious.
             */}
            {(() => {
              const w = weight(goalsOn, got, v.scope, on, todayISO())
              if (!w.left) return null
              const parts = [`${w.left} left`]
              if (w.mins > 0) parts.push(`about ${spanText(w.mins * 60_000)}`)
              if (w.vague > 0)
                parts.push(w.mins > 0 ? `${w.vague} unguessed` : `none of them guessed at`)
              return <p className="muted chron-weight">{parts.join(' · ')}</p>
            })()}

            {goals === null ? (
              <p className="muted" aria-busy>
                Loading…
              </p>
            ) : (
              <>
                {/**
                 * ⚠️ SEVEN EMPTY TABS IS NOT AN EMPTY STATE. With nothing made yet the room was a strip
                 * of windows over "Nothing here yet", which says where you are and not what to do — and
                 * the two things to do are in two different places, one of them above this list. So
                 * while there is nothing at all, the room says the steps in order and stops pretending
                 * the tabs are useful.
                 *
                 * ⚠️ AND IT GOES AWAY FOR GOOD once anything exists, like the instrument's start row:
                 * scaffolding that never leaves is how a room gets cluttered by the help it needed once.
                 */}
                {/* the form opens where its button is — at the top, under the window's own line */}
                <GoalForm form={goalForm} v={v} acts={acts} busy={busy} />
                {!goals.length && !acts.length ? (
                  <ol className="chron-first">
                    <li>
                      <strong>Name something you do.</strong> Press ＋ New activity up there —
                      "Drawing", "Dishes", "Work". Each one is Locked In, Free Time or Life.
                    </li>
                    <li>
                      <strong>Press Start when you begin it</strong>, Stop when you are done. That
                      is the record, and it keeps running if you close the tab.
                    </li>
                    <li>
                      <strong>Then aim at something.</strong> Press ＋ Add — a tick-box, or a number
                      like 30 minutes. Point a number at an activity and you never have to tick it.
                    </li>
                  </ol>
                ) : null}
                <ul className="chron-list">
                  {/* ⚠️ ONE MAP OVER BOTH LISTS, not two lists with two row renderers. A late goal is an
                ordinary goal that wants the same tick, meter, editor and ✕ as any other — a second
                copy of this block would be the place where those four quietly drift apart. The
                heading is emitted at the boundary instead. */}
                  {order.open.map((g) => goalRow(g, false))}
                  {/* ⚠️ AN <li> BECAUSE IT LIVES IN A <ul>: a heading between two list items is
                      not a child a list may have. It keeps its text for a screen reader, which is
                      the only thing saying why these rows are not part of the window above. */}
                  {order.late.length > 0 ? <li className="chron-before">From before</li> : null}
                  {order.late.map((g) => goalRow(g, true))}
                </ul>
                {/**
                 * ⚠️ WHAT WAS ALREADY DONE WHEN YOU ARRIVED, FOLDED (#298's first answer). These
                 * sat at the foot of the list under a "Done" heading, struck through, which on a
                 * day going well was most of the list and pushed the open goals' neighbours off the
                 * first screen. The fold says how many and which, so nothing is hidden that the
                 * line itself does not name.
                 *
                 * ⚠️ ONLY THE ONES DONE BEFORE YOU GOT HERE — see `arrange`. A goal you tick now
                 * stays where it is, struck through, until you leave the tab: a row that jumped into
                 * a fold under the thumb that ticked it would be the row moving `arrange` exists
                 * to prevent.
                 */}
                {order.done.length > 0 && (
                  <details className="chron-fold chron-done-fold">
                    <summary>
                      <span className="chron-fold-name">
                        {v.id === 'today' ? 'Done today' : 'Done'} · {order.done.length}
                        <small>{order.done.map((g) => g.title).join(', ')}</small>
                      </span>
                    </summary>
                    <ul className="chron-list">{order.done.map((g) => goalRow(g, false))}</ul>
                  </details>
                )}

                {!mine.length && !overdue.length && <p className="muted">Nothing here yet.</p>}

                {/**
                 * ⚠️ LOOKING BACK, FOR THE WINDOWS WHERE IT IS THE ONLY WAY TO SEE ANYTHING. Today and
                 * Tomorrow have the Timer log above, entry by entry with the times on them, which is
                 * strictly more than a total — showing both would be one day said twice. A week, a
                 * month, a quarter and a year have no other view at all, which was the biggest hole in
                 * the room: it recorded a life and could not show it back.
                 *
                 * ⚠️ AND NOT FOR Years, which has no window to add up: all-time totals are a different
                 * question, and `chronicle_totals` caps a range at 400 days, so answering it with THIS
                 * component would mean quietly showing a year and calling it everything. Years asks that
                 * different question properly a few lines down — see `Lifetime`, which is why this note
                 * says "not for Years" rather than "nothing for Years".
                 */}
                {/**
                 * ⚠️ THE CALENDAR BEFORE THE BARS, and only for the month. The bars say WHAT the month
                 * held; the calendar says WHICH DAYS, and that is the question you are asking when you
                 * open a month — whether the habit held, where the gaps are. The week has its own grid
                 * above, at hour resolution, so a second one here would be the same days twice; a year
                 * in day cells would be 365 specks.
                 */}
                {/**
                 * ⚠️ AND NOT BEFORE THERE IS ANYTHING, the same rule as the rail and the week grid. A
                 * new member opening This month met a 35-cell calendar with nothing in a single one of
                 * them, sitting between "Nothing here yet." above it and "Nothing recorded this month
                 * yet." below — an empty grid framed by two sentences already saying so, on the one
                 * screen where the three-step instruction is what somebody actually needs.
                 *
                 * ⚠️ THE SENTENCE UNDERNEATH STAYS, which is the half that was always doing the work.
                 * This hides a chart of nothing, not the fact that there is nothing.
                 */}
                {v.scope === 'month' && acts.length > 0 && <MonthGrid on={on} beat={beat} />}
                {/**
                 * ⚠️ AND YEARS GETS ITS OWN. Until this existed, Years was the only horizon with not one
                 * word about the record in it — its goals and nothing else, which is a strange silence
                 * for the view whose whole subject is the things that take years. `chronicle_spans` asks
                 * the question `chronicle_totals` cannot: every year somebody has, each as its own
                 * window, computed in the client because a year begins at local midnight.
                 */}
                {v.scope === 'life' && <Lifetime beat={beat} />}
                {win && v.scope !== 'day' && v.scope !== 'life' ? (
                  <Looking win={win} label={v.label} scope={v.scope} on={on} beat={beat} />
                ) : null}
                {say && <p className="chron-say">{say}</p>}
              </>
            )}
          </div>
        </>
      )}

      {/**
       * A goal's ⋯: change it, your profile, delete it — the three that were ✎ ○ ✕ on its row.
       *
       * ⚠️ THE PROFILE LINE READS THE TIER, NOT `shared`, AND THE THIRD STATE IS NOT A TOGGLE — see
       * `profileGlyph`, which holds the rule with a test. A goal at `certain` has `shared = false`
       * by check constraint, and pressing a quick on/off there once set it private (which deletes
       * the chosen list, correctly) and a second press widened it to every friend: measured on
       * production, certain·1 → private·0 → friends·0. So `certain` opens Sharing, the one control
       * that can say all three levels and show the list — and opens its fold, now it has one.
       *
       * ⚠️ AND PUTTING ONE ON THE PROFILE SHOWS NOTHING BY ITSELF: the profile's Chronicle block
       * has to be showing goals too. Said on the button, because it is the whole caveat.
       */}
      {(() => {
        const g = goalSheet ? (goals ?? []).find((x) => x.id === goalSheet) : null
        if (!g) return null
        const prof = profileGlyph(g.visibility)
        const close = () => setGoalSheet(null)
        return (
          <Modal title={g.title} onClose={close}>
            <div className="chron-sheet">
              <button
                type="button"
                className="btn btn-ghost chron-sheet-act"
                onClick={() => {
                  close()
                  setFixing(g.id)
                  setAdding(true)
                  fillGoalForm(g)
                }}
              >
                <span>✎ Change</span>
                <small>its name, number, days and source</small>
              </button>
              <button
                type="button"
                className="btn btn-ghost chron-sheet-act"
                disabled={busy}
                onClick={() => {
                  close()
                  if (prof.press === 'open-sharing') {
                    setHalf('friends')
                    setAskSharing((n) => n + 1)
                  } else void putOnProfile(g)
                }}
              >
                <span>
                  {prof.glyph}{' '}
                  {prof.press === 'open-sharing'
                    ? 'On your profile for the friends you chose'
                    : prof.press === 'unshare'
                      ? 'Take it off your profile'
                      : 'Put it on your profile'}
                </span>
                <small>
                  {prof.press === 'open-sharing'
                    ? 'change who, in Sharing ▸'
                    : prof.press === 'unshare'
                      ? 'it is on your profile now'
                      : 'shows if your Chronicle block shows goals'}
                </small>
              </button>
              <button
                type="button"
                className="btn btn-ghost chron-sheet-act chron-danger"
                onClick={() => {
                  close()
                  void remove(g)
                }}
              >
                <span>✕ Delete</span>
              </button>
            </div>
          </Modal>
        )
      })()}

      {farOpen && (
        <Modal title="Further ahead" onClose={() => setFarOpen(false)}>
          <div className="chron-sheet">
            {far.map((x) => (
              <button
                key={x.id}
                type="button"
                className={'btn btn-ghost chron-sheet-act' + (view === x.id ? ' is-on' : '')}
                aria-pressed={view === x.id}
                onClick={() => {
                  setView(x.id)
                  setAdding(false)
                  setFarOpen(false)
                }}
              >
                <span>{x.label}</span>
                <small>{counts[x.id] ? `${counts[x.id]} not finished` : x.blurb}</small>
              </button>
            ))}
          </div>
        </Modal>
      )}

      {/**
       * ⚠️ THE ROOM HAD NO TOAST, so every message it sent went nowhere. `<Toast/>` is mounted per
       * room — the Circuit, Ratings, the Instrument and Account each mount their own — and this
       * one never did, which nothing noticed while the room had nothing to say. Putting a file
       * back does: a file that is not ours, or one the account already holds, changes nothing on
       * screen, so the sentence is the ONLY feedback there is. Found by watching for it rather
       * than by reading the code, which showed a perfectly ordinary showToast call.
       */}
      <Toast />
    </section>
  )
}
