import { beforeEach, describe, expect, it } from 'vitest'
import {
  pvBranchArchive,
  pvBranchDrop,
  pvBranchMove,
  pvBranchReset,
  pvBranchSave,
  pvBranchSetPrivate,
  pvBranchesMine,
  pvFile,
  pvFiledMine,
} from './branchPreview'
import {
  pvDayNoteAdd,
  pvDayNotes,
  pvDropGoal,
  pvDropRoutine,
  pvGoals,
  pvNoteEdit,
  pvReseed,
  pvSaveActivity,
  pvSaveRoutine,
} from './chroniclePreview'
import { SAYS } from '../chronicle/branches'

/**
 * The preview's branches answer as the writers do. Each case is one the SQL tests ask of the real
 * functions (supabase/tests/chronicle-branch-writers.sql and chronicle-branch-set-private.sql), so
 * a workbench that agreed with itself and not with the server would go red here.
 */

const idOf = (r: { id: string } | { why: string }): string => {
  if ('why' in r) throw new Error(r.why)
  return r.id
}
const branch = (name: string) => pvBranchesMine().find((b) => b.name === name)!

/** a goal shared with chosen friends, from the seed: wider than Only me */
let shared = ''
/** an activity of nobody's but the owner's */
let journal = ''

beforeEach(() => {
  pvReseed()
  pvBranchReset()
  shared = pvGoals().find((g) => g.visibility !== 'private')!.id
  journal = idOf(pvSaveActivity('Branch test journal', 'free', null))
})

describe('the seed', () => {
  it('a small tree, every branch private and hidden, nothing filed', () => {
    const all = pvBranchesMine()
    expect(all.length).toBeGreaterThan(3)
    expect(all.every((b) => b.private && b.hidden)).toBe(true)
    expect(pvFiledMine()).toEqual([])
  })
})

describe('saving', () => {
  it('a new branch is private, its words tidied', () => {
    const id = idOf(pvBranchSave({ name: '  Trips ', keywords: ['Beach', 'beach', ' '] }))
    expect(pvBranchesMine().find((b) => b.id === id)).toMatchObject({
      name: 'Trips',
      keywords: ['beach'],
      private: true,
    })
  })

  it('refuses as the server does, in its words', () => {
    const kids = branch('Kids').id
    const a = idOf(pvBranchSave({ parent: kids, name: 'Three' }))
    const b = idOf(pvBranchSave({ parent: a, name: 'Four' }))
    expect(pvBranchSave({ parent: b, name: 'Five' })).toEqual({ why: SAYS.tooDeep })
    expect(pvBranchSave({ name: 'family' })).toEqual({ why: SAYS.sibling('family') })
    expect(pvBranchSave({ name: '' })).toEqual({ why: SAYS.noName })
    expect(pvBranchSave({ id: kids, parent: branch('Work').id })).toEqual({ why: SAYS.moveInstead })
  })

  it('null leaves a field alone and empty clears it', () => {
    const work = branch('Work').id
    pvBranchSave({ id: work, description: 'day job' })
    pvBranchSave({ id: work, name: 'Job' })
    expect(branch('Job')).toMatchObject({ description: 'day job', keywords: ['meeting'] })
    pvBranchSave({ id: work, keywords: [] })
    expect(branch('Job').keywords).toEqual([])
  })

  it('the 100th branch is allowed and the 101st is not, archived counted', () => {
    const have = pvBranchesMine().length
    for (let i = have; i < 100; i++) {
      const id = idOf(pvBranchSave({ name: `B${i}` }))
      if (i % 2) pvBranchArchive(id, true)
    }
    expect(pvBranchSave({ name: 'One more' })).toEqual({ why: SAYS.full })
  })
})

describe('filing, as chronicle_file answers', () => {
  it('something shared into a private branch narrows, at once', () => {
    expect(pvFile('goal', shared, branch('Health').id, false)).toEqual({
      ok: true,
      branch: branch('Health').id,
      narrowed: true,
      widens: 0,
    })
    expect(branch('Health').filed.goals).toBe(1)
  })

  it('taking it out asks first, and changes nothing until confirmed', () => {
    const health = branch('Health').id
    pvFile('goal', shared, health, false)
    expect(pvFile('goal', shared, null, false)).toEqual({
      ok: false,
      branch: health,
      narrowed: false,
      widens: 1,
    })
    expect(pvFiledMine()).toEqual([{ kind: 'goal', id: shared, branch: health }])
    expect(pvFile('goal', shared, null, true)).toEqual({
      ok: true,
      branch: null,
      narrowed: false,
      widens: 1,
    })
    expect(pvFiledMine()).toEqual([])
  })

  it('between two private branches nothing is asked and nothing narrows', () => {
    pvFile('goal', shared, branch('Health').id, false)
    expect(pvFile('goal', shared, branch('Work').id, false)).toMatchObject({
      ok: true,
      narrowed: false,
      widens: 0,
    })
  })

  it('an Only me thing never asks and never narrows', () => {
    expect(pvFile('activity', journal, branch('Work').id, false)).toMatchObject({
      ok: true,
      narrowed: false,
    })
    expect(pvFile('activity', journal, null, false)).toMatchObject({ ok: true, widens: 0 })
  })

  it('nothing goes into an archived branch or under one; out of one is fine', () => {
    const fam = branch('Family').id
    pvFile('activity', journal, branch('Kids').id, false)
    pvBranchArchive(fam, true)
    expect(pvFile('goal', shared, branch('Kids').id, false)).toEqual({ why: SAYS.archived })
    expect(pvFile('activity', journal, null, false)).toMatchObject({ ok: true })
  })

  it('a day note can be filed; a missing thing cannot; nor can a kind that is not one', () => {
    pvDayNoteAdd('2026-12-20', 'a note for the tree')
    const note = pvDayNotes('2026-12-01', '2026-12-31').find(
      (n) => n.body === 'a note for the tree',
    )!.id
    expect(pvFile('note', note, branch('Music').id, false)).toMatchObject({ ok: true })
    expect(branch('Music').filed.notes).toBe(1)
    expect(pvFile('goal', 'gone', branch('Music').id, false)).toEqual({
      why: 'no such goal to file',
    })
    expect(pvFile('sitting' as 'note', 'x', null, false)).toEqual({
      why: 'only an activity, a goal, a routine or a day note can be filed',
    })
  })
})

describe('moving', () => {
  it('never opens anything: an open branch moved under a private one is private, inside and all', () => {
    const work = branch('Work').id
    const kid = idOf(pvBranchSave({ parent: work, name: 'Team' }))
    pvBranchSetPrivate(work, false, true)
    pvBranchSetPrivate(kid, false, true)
    expect(pvBranchMove(work, branch('Health').id)).toEqual({ private: true })
    expect(pvBranchesMine().find((b) => b.id === kid)).toMatchObject({
      private: true,
      hidden: true,
    })
    expect(pvBranchMove(work, null)).toEqual({ private: true })
  })

  it('refuses a loop and a fifth level', () => {
    expect(pvBranchMove(branch('Family').id, branch('Kids').id)).toEqual({ why: SAYS.insideItself })
    const a = idOf(pvBranchSave({ parent: branch('Fitness').id, name: 'Three' }))
    expect(pvBranchMove(branch('Family').id, a)).toEqual({ why: SAYS.tooDeepMove })
  })
})

describe('the switch, as chronicle_branch_set_private answers', () => {
  it('opening asks first, with what would start showing, and changes nothing unasked', () => {
    const health = branch('Health').id
    pvFile('goal', shared, health, false)
    pvFile('activity', journal, health, false)
    expect(pvBranchSetPrivate(health, false, false)).toEqual({
      ok: false,
      private: true,
      widens: 1,
    })
    expect(branch('Health').private).toBe(true)
    expect(pvBranchSetPrivate(health, false, true)).toEqual({ ok: true, private: false, widens: 1 })
    expect(branch('Health')).toMatchObject({ private: false, hidden: false })
    /* the branch inside stays private */
    expect(branch('Fitness')).toMatchObject({ private: true, hidden: true })
  })

  it('under a private branch nothing opens, asked or not', () => {
    const fit = branch('Fitness').id
    expect(pvBranchSetPrivate(fit, false, false)).toEqual({ ok: true, private: true, widens: 0 })
    expect(pvBranchSetPrivate(fit, false, true)).toEqual({ ok: true, private: true, widens: 0 })
    expect(branch('Fitness').private).toBe(true)
  })

  it('closing is immediate and closes everything inside', () => {
    const health = branch('Health').id
    const fit = branch('Fitness').id
    pvBranchSetPrivate(health, false, true)
    pvBranchSetPrivate(fit, false, true)
    expect(pvBranchSetPrivate(health, true, false)).toEqual({ ok: true, private: true, widens: 0 })
    expect(branch('Fitness')).toMatchObject({ private: true, hidden: true })
  })

  it('archiving changes no privacy, either way', () => {
    const music = branch('Music').id
    pvBranchSetPrivate(music, false, true)
    pvBranchArchive(music, true)
    expect(branch('Music')).toMatchObject({ private: false, archived: true })
    pvBranchArchive(music, false)
    expect(branch('Music').private).toBe(false)
  })
})

describe('dropping', () => {
  it('refuses a branch with branches inside', () => {
    expect(pvBranchDrop(branch('Family').id, true)).toEqual({ why: SAYS.hasChildren })
  })

  it('asks when a hidden branch holds something shared, then unfiles it', () => {
    const work = branch('Work').id
    pvFile('goal', shared, work, false)
    expect(pvBranchDrop(work, false)).toEqual({ ok: false, widens: 1 })
    expect(pvBranchesMine().some((b) => b.id === work)).toBe(true)
    expect(pvBranchDrop(work, true)).toEqual({ ok: true, widens: 1 })
    expect(pvBranchesMine().some((b) => b.id === work)).toBe(false)
    expect(pvFiledMine()).toEqual([])
  })

  it('an open branch drops without asking: nothing it holds is hidden', () => {
    const work = branch('Work').id
    pvBranchSetPrivate(work, false, true)
    pvFile('goal', shared, work, false)
    expect(pvBranchDrop(work, false)).toEqual({ ok: true, widens: 0 })
  })
})

describe('a thing that is gone', () => {
  it('is filed nowhere and counted nowhere, as when the filing is a column on its own row', () => {
    const work = branch('Work').id
    const goal = pvGoals().find((g) => !g.done)!.id
    const routine = idOf(pvSaveRoutine('Tidy', [{ activity: journal, mins: null }]))
    /* years back, further than any one read of the day notes goes, and filed all the same */
    pvDayNoteAdd('2020-02-03', 'an old day')
    pvDayNoteAdd('2020-02-04', 'an old day, kept')
    const [kept, note] = pvDayNotes('2020-02-01', '2020-03-01').map((n) => n.id)
    pvFile('goal', goal, work, true)
    pvFile('routine', routine, work, true)
    pvFile('activity', journal, work, true)
    pvFile('note', note, work, true)
    pvFile('note', kept, work, true)
    expect(branch('Work').filed).toEqual({ activities: 1, goals: 1, routines: 1, notes: 2 })

    pvDropGoal(goal)
    pvDropRoutine(routine)
    pvNoteEdit(note, '')
    /* the count is asked first: either read forgets what is gone, so the second always agrees */
    expect(branch('Work').filed).toEqual({ activities: 1, goals: 0, routines: 0, notes: 1 })
    expect(pvFiledMine()).toEqual([
      { kind: 'activity', id: journal, branch: work },
      { kind: 'note', id: kept, branch: work },
    ])
  })
})
