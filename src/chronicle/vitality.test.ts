import { describe, expect, it } from 'vitest'
import { SEASON, daysFrom, seasonOf, vitalityByBranch, type Mark } from './vitality'
import type { ChronicleBranch } from './branches'

const b = (id: string, parent: string | null): ChronicleBranch => ({
  id,
  parent,
  name: id,
  description: '',
  keywords: [],
  synonyms: [],
  rootWords: [],
  private: true,
  hidden: true,
  sort: 0,
  colour: null,
  archived: false,
  filed: { activities: 0, goals: 0, routines: 0, notes: 0 },
})

const TODAY = '2026-12-21'
/** the day `n` days before TODAY, worked out by the calendar rather than by daysFrom */
const back = (n: number): string => {
  const d = new Date(2026, 11, 21 - n, 12)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

describe('calendar days', () => {
  it('counts dates, not hours, across the clock changes', () => {
    expect(daysFrom('2026-03-07', '2026-03-09')).toBe(2) /* spring forward in North America */
    expect(daysFrom('2026-10-31', '2026-11-02')).toBe(2) /* fall back */
    expect(daysFrom('2026-12-31', '2027-01-01')).toBe(1)
    expect(daysFrom('2024-02-28', '2024-03-01')).toBe(2)
    expect(daysFrom(TODAY, back(9))).toBe(-9)
  })
})

describe('the four seasons, at their edges', () => {
  it('never is spring: a bud', () => {
    expect(seasonOf({ lastDay: null, activeDays: 0 }, TODAY)).toBe('spring')
  })

  it('fresh and steady is summer; fresh and new is spring', () => {
    expect(seasonOf({ lastDay: TODAY, activeDays: SEASON.steadyDays }, TODAY)).toBe('summer')
    expect(seasonOf({ lastDay: TODAY, activeDays: SEASON.steadyDays - 1 }, TODAY)).toBe('spring')
  })

  it('fresh is today and the six days before; the seventh is autumn', () => {
    expect(seasonOf({ lastDay: back(6), activeDays: 5 }, TODAY)).toBe('summer')
    expect(seasonOf({ lastDay: back(7), activeDays: 5 }, TODAY)).toBe('autumn')
  })

  it('thirty days ago is still autumn; thirty-one is winter', () => {
    expect(seasonOf({ lastDay: back(30), activeDays: 1 }, TODAY)).toBe('autumn')
    expect(seasonOf({ lastDay: back(31), activeDays: 0 }, TODAY)).toBe('winter')
    expect(seasonOf({ lastDay: back(400), activeDays: 0 }, TODAY)).toBe('winter')
  })

  it('a day in the future reads as today, not as a negative age', () => {
    expect(seasonOf({ lastDay: '2027-06-01', activeDays: 4 }, TODAY)).toBe('summer')
  })
})

describe('the roll-up', () => {
  const rows = [b('fam', null), b('kids', 'fam'), b('nap', 'kids'), b('work', null)]

  it('a twig keeps every branch above it alive, and nothing beside it', () => {
    const marks: Mark[] = [0, 2, 5].map((n) => ({ branch: 'nap', day: back(n) }))
    const v = vitalityByBranch(rows, marks, TODAY)
    for (const id of ['nap', 'kids', 'fam']) {
      expect(v.get(id)).toEqual({ lastDay: TODAY, activeDays: 3 })
      expect(seasonOf(v.get(id)!, TODAY)).toBe('summer')
    }
    expect(v.get('work')).toEqual({ lastDay: null, activeDays: 0 })
  })

  it('counts a day once, however many things happened on it', () => {
    const marks: Mark[] = [
      { branch: 'kids', day: back(1) },
      { branch: 'nap', day: back(1) },
      { branch: 'kids', day: back(1) },
    ]
    expect(vitalityByBranch(rows, marks, TODAY).get('fam')).toEqual({
      lastDay: back(1),
      activeDays: 1,
    })
  })

  it('counts only the days in the window, today included', () => {
    const marks: Mark[] = [SEASON.windowDays - 1, SEASON.windowDays, 40].map((n) => ({
      branch: 'work',
      day: back(n),
    }))
    expect(vitalityByBranch(rows, marks, TODAY).get('work')).toEqual({
      lastDay: back(SEASON.windowDays - 1),
      activeDays: 1,
    })
  })

  it('ignores a mark for a branch it does not have, and reads a future mark as today', () => {
    const marks: Mark[] = [
      { branch: 'gone', day: TODAY },
      { branch: 'work', day: '2027-01-05' },
    ]
    const v = vitalityByBranch(rows, marks, TODAY)
    expect(v.has('gone')).toBe(false)
    expect(v.get('work')).toEqual({ lastDay: TODAY, activeDays: 1 })
  })
})
