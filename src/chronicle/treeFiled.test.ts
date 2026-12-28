import { describe, expect, it } from 'vitest'
import type { Filing } from './branches'
import type { Goal } from './goal'
import type { Activity } from './record'
import { filedHere, inWords, whichShow, type FiledLeaf } from './treeFiled'

/**
 * What a branch's panel lists. The rule under test is that nothing filed is ever left out of it,
 * because opening and dropping a branch ask about everything in it, put away or not.
 */
const goal = (id: string, more: Partial<Goal> = {}): Goal =>
  ({
    id,
    title: `title ${id}`,
    scope: 'day',
    anchor: '2026-12-20',
    every: null,
    target: null,
    unit: null,
    shared: false,
    visibility: 'private',
    done: false,
    ...(more as object),
  }) as Goal
const act = (id: string, more: Partial<Activity> = {}): Activity => ({
  id,
  name: `name ${id}`,
  cat: 'free',
  colour: null,
  archived: false,
  auto: false,
  metric: null,
  shared: false,
  visibility: 'private',
  session: null,
  ...more,
})
const at = (kind: Filing['kind'], id: string, branch: string | null = 'b1'): Filing => ({
  kind,
  id,
  branch,
})

const GOALS = [
  goal('g-open'),
  goal('g-wide', { visibility: 'friends' }),
  goal('g-done', { done: true, visibility: 'members' }),
  goal('g-again', { done: true, every: 1, anchor: null }),
]
const ACTS = [
  act('a-live'),
  act('a-old', { archived: true, visibility: 'public' }),
  act('a-site', { auto: true }),
]
/* the order the room builds its names in: activities, goals, routines, notes */
const NAMES = new Map<string, string>([
  ...ACTS.map((a) => [`activity:${a.id}`, a.name] as const),
  ...GOALS.map((g) => [`goal:${g.id}`, g.title] as const),
  ['routine:r1', 'Morning'],
  ['note:n2', 'the newer note'],
  ['note:n1', 'the older note'],
])
/* the server's order: by kind, then by id */
const FILINGS: Filing[] = [
  at('activity', 'a-live'),
  at('activity', 'a-old'),
  at('activity', 'a-site'),
  at('goal', 'g-again'),
  at('goal', 'g-done'),
  at('goal', 'g-open'),
  at('goal', 'g-wide'),
  at('goal', 'g-elsewhere', 'b2'),
  at('note', 'n1'),
  at('note', 'n2'),
  at('note', 'n-unread'),
  at('routine', 'r1'),
]
const all = () => filedHere({ filings: FILINGS, goals: GOALS, acts: ACTS }, NAMES, 'b1')
const one = (id: string) => all().find((l) => l.id === id)!

describe('what is filed on a branch', () => {
  it('is every filing on it, and none from another', () => {
    const want = FILINGS.filter((f) => f.branch === 'b1').map((f) => f.id)
    expect(
      all()
        .map((l) => l.id)
        .sort(),
    ).toEqual([...want].sort())
  })

  it('lists what is live first, then what is put away; each kind together, in its own order', () => {
    expect(all().map((l) => l.id)).toEqual([
      'n2',
      'n1',
      'n-unread',
      'g-open',
      'g-wide',
      'g-again',
      'r1',
      'a-live',
      'a-site',
      'g-done',
      'a-old',
    ])
  })

  it('says a finished goal and an archived activity are, and that nothing else is', () => {
    const away = Object.fromEntries(
      all()
        .filter((l) => l.away)
        .map((l) => [l.id, l.away]),
    )
    expect(away).toEqual({ 'g-done': 'Finished', 'a-old': 'Archived' })
  })

  it('a repeating goal ticked in the old room is not finished', () => {
    expect(one('g-again').away).toBe('')
  })

  it('whose own level reaches somebody is wide, put away or not', () => {
    expect(
      all()
        .filter((l) => l.wide)
        .map((l) => l.id),
    ).toEqual(['g-wide', 'g-done', 'a-old'])
  })

  it('says which would be in the Root Bed once taken out: live, yours, and read', () => {
    expect(
      all()
        .filter((l) => l.waits)
        .map((l) => l.id),
    ).toEqual(['n2', 'n1', 'g-open', 'g-wide', 'r1', 'a-live'])
  })

  it('keeps what no list named, under its kind, and never calls it shared', () => {
    const blind = filedHere({ filings: FILINGS, goals: [], acts: [] }, new Map(), 'b1')
    expect(blind).toHaveLength(all().length)
    const said = new Set(blind.map((l) => `${l.kind}: ${l.name}`))
    expect([...said].sort()).toEqual([
      'activity: An activity',
      'goal: A goal',
      'note: A day note',
      'routine: A routine',
    ])
    for (const l of blind) expect(l).toMatchObject({ known: false, wide: false, waits: false })
    expect(one('n-unread')).toMatchObject({ name: 'A day note', known: false })
    expect(one('g-open').known).toBe(true)
  })
})

describe('naming what would start showing', () => {
  const wide = (name: string): FiledLeaf => ({
    kind: 'goal',
    id: name,
    name,
    wide: true,
    away: '',
    waits: true,
    known: true,
  })
  const quiet = { ...wide('quiet'), wide: false }

  it('names the shared ones and nothing else', () => {
    expect(whichShow([wide('Run'), quiet, wide('Guitar')], 2)).toBe('Run and Guitar')
  })

  it('names nothing when the server counted a different number', () => {
    expect(whichShow([wide('Run'), quiet], 2)).toBe('')
    expect(whichShow([wide('Run'), wide('Guitar')], 1)).toBe('')
  })

  it('reads as a sentence at every length', () => {
    expect(inWords([])).toBe('')
    expect(inWords(['a'])).toBe('a')
    expect(inWords(['a', 'b'])).toBe('a and b')
    expect(inWords(['a', 'b', 'c'])).toBe('a, b and c')
    expect(inWords(['a', 'b', 'c', 'd'])).toBe('a, b, c and 1 more')
    expect(inWords(['a', 'b', 'c', 'd', 'e', 'f'])).toBe('a, b, c and 3 more')
  })
})
