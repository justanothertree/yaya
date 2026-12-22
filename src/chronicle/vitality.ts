import { treeWalks, type ChronicleBranch } from './branches'

/**
 * How alive a branch looks: four seasons, read from when things in it last happened.
 *
 *   spring  a bud: nothing has happened here yet, or it has only just started again
 *   summer  in full leaf: something happened in the last 7 days, on at least 3 days of the last 28
 *   autumn  turning: the last thing was 7 to 30 days ago
 *   winter  bare: the last thing was more than 30 days ago
 *
 * ⚠️ IT IS A PICTURE, NEVER A SCORE. Nothing is counted against anybody, nothing nags, and the
 * season is not shown to anyone else: it is drawn from the owner's own record in the owner's own
 * room. A winter branch is a fact about the calendar, which is why the words are seasons and not
 * grades.
 *
 * ⚠️ A BRANCH LIVES IF ANY TWIG ON IT LIVES. What happened in a branch's branches counts for it, so
 * a busy "Kids" keeps "Family" green. The roll-up is `vitalityByBranch`.
 *
 * ⚠️ DAYS ARE CALENDAR DAYS, compared as dates and never as milliseconds: a span across a clock
 * change is 23 or 25 hours, and "8 days ago" must not depend on which.
 */

export type Season = 'spring' | 'summer' | 'autumn' | 'winter'

export const SEASON = {
  /** the last thing fewer than this many days ago is fresh: today and the six days before */
  freshDays: 7,
  /** the last thing at most this many days ago is turning, not bare */
  fadeDays: 30,
  /** days with something in the window that make it full leaf rather than a bud */
  steadyDays: 3,
  /** the window those days are counted in, today included */
  windowDays: 28,
} as const

/** Whole calendar days from `from` to `to`, both 'YYYY-MM-DD'. */
export function daysFrom(from: string, to: string): number {
  const at = (d: string) => {
    const [y, m, day] = d.split('-').map(Number)
    return Date.UTC(y, m - 1, day) / 86_400_000
  }
  return Math.round(at(to) - at(from))
}

export type Pulse = {
  /** the latest day anything happened, or null for never */
  lastDay: string | null
  /** distinct days with something in the window ending today */
  activeDays: number
}

/** The season for one branch's pulse, on `today`. A day in the future counts as today. */
export function seasonOf(p: Pulse, today: string): Season {
  if (p.lastDay == null) return 'spring'
  const ago = Math.max(0, daysFrom(p.lastDay, today))
  if (ago < SEASON.freshDays) return p.activeDays >= SEASON.steadyDays ? 'summer' : 'spring'
  if (ago <= SEASON.fadeDays) return 'autumn'
  return 'winter'
}

/** Something that happened in a branch on a day: a sitting of an activity filed there, a day note. */
export type Mark = { branch: string; day: string }

/**
 * Each branch's pulse, its branches' marks included. A mark for a branch that is not in `rows` is
 * ignored, and a mark after today counts as today, so a clock that is wrong cannot make the
 * window negative.
 *
 * ⚠️ EACH BRANCH'S WAY UP IS WALKED ONCE, NOT ONCE PER MARK. `ancestors` indexes the whole tree
 * every time it is asked, and a busy record is thousands of marks across a hundred branches:
 * measured on the stress tree (treeStress.fixture.ts), 1,459 marks took 28ms, every time the room
 * drew. Asking once per branch gives the same pulses (treeStress.test.ts compares them). Each day's
 * distance from today is worked out once for the same reason: a trunk branch collects every day of
 * the branches inside it, and a hundred branches asking about the same days was most of what was
 * left.
 */
export function vitalityByBranch(
  rows: readonly ChronicleBranch[],
  marks: readonly Mark[],
  today: string,
): Map<string, Pulse> {
  const days = new Map<string, Set<string>>(rows.map((r) => [r.id, new Set<string>()]))
  const walks = treeWalks(rows)
  const up = new Map<string, Set<string>[]>()
  const way = (id: string) => {
    let w = up.get(id)
    if (!w) {
      w = [id, ...walks.ancestors(id).map((a) => a.id)].map((at) => days.get(at)!)
      up.set(id, w)
    }
    return w
  }
  const agos = new Map<string, number>()
  const ago = (d: string) => {
    let n = agos.get(d)
    if (n === undefined) {
      n = daysFrom(d, today)
      agos.set(d, n)
    }
    return n
  }
  for (const m of marks) {
    if (!days.has(m.branch)) continue
    const day = ago(m.day) < 0 ? today : m.day
    for (const set of way(m.branch)) set.add(day)
  }
  const out = new Map<string, Pulse>()
  for (const [id, set] of days) {
    const sorted = [...set].sort()
    const lastDay = sorted.length ? sorted[sorted.length - 1] : null
    const activeDays = sorted.filter((d) => ago(d) < SEASON.windowDays).length
    out.set(id, { lastDay, activeDays })
  }
  return out
}
