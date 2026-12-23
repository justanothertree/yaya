import { beforeEach, describe, expect, it } from 'vitest'
import { today } from '../chronicle/goal'
import {
  pvBranchExport,
  pvBranchImport,
  pvBranchReset,
  pvBranchSetPrivate,
  pvBranchesMine,
  pvFile,
  pvFiledMine,
} from './branchPreview'
import {
  pvActivities,
  pvDayNoteAdd,
  pvDayNotes,
  pvEmpty,
  pvExport,
  pvGoals,
  pvImport,
  pvReseed,
  pvRoutines,
} from './chroniclePreview'

/**
 * The preview's copy carries branches as the Part 4E draft makes the real one do. Each case is one
 * supabase/tests/chronicle-branch-travel.sql asks of chronicle_export and chronicle_import, so a
 * workbench that put a file back differently from the server would go red here.
 */

type Doc = Record<string, unknown>
const tomorrow = () => {
  const d = new Date(`${today()}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + 1)
  return d.toISOString().slice(0, 10)
}
const copy = (): Doc => pvBranchExport(pvExport())
const put = (doc: unknown) => pvBranchImport(doc, pvImport)
const rows = (doc: Doc, k: string) => doc[k] as Array<Record<string, unknown>>
const filedIn = (kind: string, id: string) =>
  pvFiledMine().find((f) => f.kind === kind && f.id === id)?.branch ?? null
const ok = (r: unknown) => {
  if (r && typeof r === 'object' && 'why' in r) throw new Error(String((r as { why: string }).why))
  return r
}

beforeEach(() => {
  pvReseed()
  pvBranchReset()
})

describe('a round trip', () => {
  it('brings every branch and every filing back, parents first, open and private as they were', () => {
    const act = pvActivities()[0].id
    const goal = pvGoals().find((g) => g.visibility !== 'private')!.id
    const routine = pvRoutines()[0].id
    ok(pvDayNoteAdd(today(), 'A note for the copy'))
    const note = pvDayNotes(today(), tomorrow()).find((n) => n.body === 'A note for the copy')!.id
    ok(pvFile('activity', act, 'pv-b-health', true))
    ok(pvFile('goal', goal, 'pv-b-kids', true))
    ok(pvFile('routine', routine, 'pv-b-fitness', true))
    ok(pvFile('note', note, 'pv-b-work', true))
    ok(pvBranchSetPrivate('pv-b-health', false, true))

    const one = copy()
    expect(rows(one, 'branches').map((b) => b.name)).toEqual([
      'Family',
      'Health',
      'Work',
      'Music',
      'Fitness',
      'Kids',
    ])
    expect(rows(one, 'activities').find((a) => a.id === act)!.branch).toBe('pv-b-health')
    expect(rows(one, 'goals').find((g) => g.id === goal)!.branch).toBe('pv-b-kids')
    expect(rows(one, 'routines').find((r) => r.id === routine)!.branch).toBe('pv-b-fitness')
    expect(rows(one, 'day_notes').find((n) => n.body === 'A note for the copy')!.branch).toBe(
      'pv-b-work',
    )

    pvEmpty()
    pvBranchReset()
    expect(pvBranchesMine()).toEqual([])
    const got = ok(put(one)) as Record<string, number>
    expect(got.branches).toBe(6)
    expect(got.held).toBe(0)

    const two = copy()
    expect(two.branches).toEqual(one.branches)
    for (const k of ['activities', 'goals', 'routines'])
      expect(rows(two, k).map((x) => [x.id, x.branch])).toEqual(
        rows(one, k).map((x) => [x.id, x.branch]),
      )
    expect(rows(two, 'day_notes').map((n) => [n.on_day, n.body, n.branch])).toEqual(
      rows(one, 'day_notes').map((n) => [n.on_day, n.body, n.branch]),
    )
    expect(pvBranchesMine().find((b) => b.name === 'Health')!.private).toBe(false)
    expect(pvBranchesMine().find((b) => b.name === 'Fitness')!.private).toBe(true)
  })
})

describe('hidden in the file, hidden here', () => {
  const doc = (branches: unknown[], acts: unknown[]): Doc => ({
    kind: 'chronicle',
    version: 1,
    branches,
    activities: acts,
  })
  const act = (id: string, branch: string | null) => ({
    id,
    name: `Copy ${id}`,
    cat: 'life',
    visibility: 'friends',
    shared: true,
    branch,
  })

  it('restores a thing Only me when its private branch did not come back, and says so', () => {
    /* "Family" is taken on the trunk already, so the file's private Family is refused */
    const got = ok(
      put(
        doc(
          [
            { id: 'x-shut', name: 'Family', private: true },
            { id: 'x-open', name: 'Health', private: false },
            { id: 'x-under', name: 'Under', private: false, parent: 'x-shut' },
          ],
          [
            act('h-shut', 'x-shut'),
            act('h-open', 'x-open'),
            act('h-under', 'x-under'),
            act('h-stray', 'x-nowhere'),
          ],
        ),
      ),
    ) as Record<string, number>
    expect(got.branches).toBe(0)
    expect(got.held).toBe(3)
    const vis = (id: string) => pvActivities().find((a) => a.id === id)!.visibility
    expect(vis('h-shut')).toBe('private')
    expect(vis('h-under')).toBe('private')
    expect(vis('h-stray')).toBe('private')
    /* it was in an OPEN branch, so unfiled it shows exactly as much as it did */
    expect(vis('h-open')).toBe('friends')
    for (const id of ['h-shut', 'h-open', 'h-under', 'h-stray'])
      expect(filedIn('activity', id)).toBe(null)
  })

  it('holds a hidden thing whose branch is still here but has been opened since, and files it there', () => {
    /* Health is yours, open now; the file had it private */
    ok(pvBranchSetPrivate('pv-b-health', false, true))
    /* Work is yours and still private; the file had it open */
    const got = ok(
      put(
        doc(
          [
            { id: 'pv-b-health', name: 'Health', private: true },
            { id: 'pv-b-work', name: 'Work', private: false },
          ],
          [act('o-opened', 'pv-b-health'), act('o-shut', 'pv-b-work')],
        ),
      ),
    ) as Record<string, number>
    expect(got).toMatchObject({ branches: 0, held: 1, activities: 2 })
    const vis = (id: string) => pvActivities().find((a) => a.id === id)!.visibility
    expect(vis('o-opened')).toBe('private')
    expect(filedIn('activity', 'o-opened')).toBe('pv-b-health')
    /* hidden by its branch here, so nothing to hold */
    expect(vis('o-shut')).toBe('friends')
    expect(filedIn('activity', 'o-shut')).toBe('pv-b-work')
  })

  it('files a thing whose branch came back, and holds nothing', () => {
    const got = ok(
      put(doc([{ id: 'x-new', name: 'Garden', private: true }], [act('g-1', 'x-new')])),
    ) as Record<string, number>
    expect(got).toMatchObject({ branches: 1, held: 0, activities: 1 })
    expect(filedIn('activity', 'g-1')).toBe('x-new')
    expect(pvActivities().find((a) => a.id === 'g-1')!.visibility).toBe('friends')
  })
})

describe("the writer's rules", () => {
  it('nests four deep and no deeper, from a file listed children first', () => {
    pvEmpty()
    pvBranchReset()
    const chain = [5, 4, 3, 2, 1].map((n) => ({
      id: `d${n}`,
      name: `Deep ${n}`,
      private: false,
      ...(n > 1 ? { parent: `d${n - 1}` } : {}),
    }))
    const got = ok(put({ kind: 'chronicle', version: 1, branches: chain })) as Record<
      string,
      number
    >
    expect(got.branches).toBe(4)
    expect(pvBranchesMine().map((b) => b.name)).not.toContain('Deep 5')
  })

  it('tidies word lists, keeps a child of a private branch private, and reads no flag as private', () => {
    pvEmpty()
    pvBranchReset()
    ok(
      put({
        kind: 'chronicle',
        version: 1,
        branches: [
          { id: 't', name: 'Terms', keywords: ['  Gym ', 'gym', '', 'Swim'] },
          { id: 'p', name: 'Shut', private: true },
          { id: 'pc', name: 'Open inside', private: false, parent: 'p' },
          { id: 'a', name: 'Old', archived_at: '2026-01-01T00:00:00Z' },
          { id: 'ac', name: 'Inside old', parent: 'a' },
          42,
        ],
      }),
    )
    const b = (name: string) => pvBranchesMine().find((x) => x.name === name)!
    expect(b('Terms').keywords).toEqual(['gym', 'swim'])
    expect(b('Terms').private).toBe(true)
    expect(b('Open inside').private).toBe(true)
    /* the writer would refuse to grow it; a restore puts it back as it was */
    expect(b('Inside old')).toBeTruthy()
  })

  it('opens a branch only for the JSON value false, and refuses a word list past fifty', () => {
    pvEmpty()
    pvBranchReset()
    const got = ok(
      put({
        kind: 'chronicle',
        version: 1,
        branches: [
          { id: 'o', name: 'Said so', private: false },
          { id: 's', name: 'Said the word', private: 'false' },
          { id: 'w', name: 'Wordy', synonyms: Array.from({ length: 51 }, () => 'a') },
          { id: 'f', name: 'Fifty', root_words: Array.from({ length: 50 }, () => 'b') },
        ],
      }),
    ) as Record<string, number>
    const b = (name: string) => pvBranchesMine().find((x) => x.name === name)
    expect(b('Said so')?.private).toBe(false)
    expect(b('Said the word')?.private).toBe(true)
    expect(b('Wordy')).toBeUndefined()
    expect(b('Fifty')?.rootWords).toEqual(['b'])
    expect(got.branches).toBe(3)
    expect(got.skipped).toBe(1)
  })

  it('stops at the hundredth branch', () => {
    pvEmpty()
    pvBranchReset()
    const many = Array.from({ length: 101 }, (_, i) => ({ id: `m${i}`, name: `Many ${i}` }))
    const got = ok(put({ kind: 'chronicle', version: 1, branches: many })) as Record<string, number>
    expect(got.branches).toBe(100)
    expect(got.skipped).toBe(1)
  })
})

describe('a file from before branches', () => {
  it('puts things back unfiled at their own level, and says nothing about branches', () => {
    const got = ok(
      put({
        kind: 'chronicle',
        version: 1,
        activities: [{ id: 'old-1', name: 'From an old file', cat: 'life', shared: true }],
      }),
    ) as Record<string, number>
    expect(got).toMatchObject({ activities: 1, branches: 0, held: 0 })
    expect(pvActivities().find((a) => a.id === 'old-1')!.visibility).toBe('friends')
    expect(filedIn('activity', 'old-1')).toBe(null)
  })
})
