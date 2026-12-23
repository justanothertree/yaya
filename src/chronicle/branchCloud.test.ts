import { beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * The branch wrappers: what each sends, and what each does with an answer, above all a failed or
 * half answer. The client is a stand-in that answers as each test says; what the server would
 * have said is supabase/tests/chronicle-branch-writers.sql's question, not this file's.
 */
type Answer = { data: unknown; error: unknown }
const FAILED: Answer = { data: null, error: { message: 'TypeError: Failed to fetch' } }
let answer: (name: string, args: Record<string, unknown>) => Answer = () => FAILED
const asked: { name: string; args: Record<string, unknown> }[] = []
const fake = {
  rpc(name: string, args: Record<string, unknown> = {}) {
    asked.push({ name, args })
    return Promise.resolve(answer(name, args))
  },
}
vi.mock('../finance/client', () => ({ getSupabaseClient: () => fake }))

const cloud = await import('./branchCloud')

beforeEach(() => {
  asked.length = 0
  answer = () => FAILED
})

/** a row as chronicle_branches_mine sends it, every field away from its default */
const row = (over: Record<string, unknown> = {}) => ({
  id: 'b1',
  parent: 'b0',
  name: 'Kids',
  description: 'the small ones',
  keywords: ['school'],
  synonyms: ['children'],
  rootWords: ['nap'],
  private: false,
  hidden: false,
  sort: 3,
  colour: '#3a7d44',
  archived: true,
  filed: { activities: 1, goals: 2, routines: 3, notes: 4 },
  ...over,
})

describe('reading the tree', () => {
  it('a failed read is null, never an empty tree', async () => {
    expect(await cloud.myBranches()).toBeNull()
    expect(await cloud.myFilings()).toBeNull()
    answer = () => ({ data: { not: 'a list' }, error: null })
    expect(await cloud.myBranches()).toBeNull()
  })

  it('an empty tree is an empty list', async () => {
    answer = () => ({ data: [], error: null })
    expect(await cloud.myBranches()).toEqual([])
  })

  it('carries every field across', async () => {
    answer = () => ({ data: [row({ parent: null })], error: null })
    expect(await cloud.myBranches()).toEqual([{ ...row({ parent: null }) }])
  })

  it('reads a missing privacy as private, and a missing hidden from the walk', async () => {
    answer = () => ({
      data: [
        row({ id: 'top', parent: null, private: undefined, hidden: undefined }),
        row({ id: 'kid', parent: 'top', private: false, hidden: undefined }),
      ],
      error: null,
    })
    const got = (await cloud.myBranches())!
    expect(got.map((b) => [b.id, b.private, b.hidden])).toEqual([
      ['top', true, true],
      ['kid', false, true],
    ])
  })

  it('a malformed count is nought, and a row without an id is dropped without shifting the rest', async () => {
    answer = () => ({
      data: [
        { name: 'no id' },
        row({
          id: 'x',
          parent: null,
          hidden: undefined,
          private: false,
          filed: { activities: 'lots', goals: -2 },
        }),
      ],
      error: null,
    })
    const [x] = (await cloud.myBranches())!
    expect(x.id).toBe('x')
    expect(x.hidden).toBe(false)
    expect(x.filed).toEqual({ activities: 0, goals: 0, routines: 0, notes: 0 })
  })

  it('filings: only the four kinds, only filed things', async () => {
    answer = () => ({
      data: [
        { kind: 'activity', id: 'a', branch: 'b1' },
        { kind: 'sitting', id: 's', branch: 'b1' },
        { kind: 'goal', id: 'g', branch: null },
        { kind: 'note', id: 'n', branch: 'b2' },
      ],
      error: null,
    })
    expect(await cloud.myFilings()).toEqual([
      { kind: 'activity', id: 'a', branch: 'b1' },
      { kind: 'note', id: 'n', branch: 'b2' },
    ])
  })
})

describe('what each write sends', () => {
  it('a save: undefined goes as null, which leaves a field alone; empty goes as empty, which clears it', async () => {
    answer = () => ({ data: 'new-id', error: null })
    expect(await cloud.saveBranch({ id: 'b1', description: '', keywords: [] })).toEqual({
      id: 'new-id',
    })
    expect(asked[0]).toEqual({
      name: 'chronicle_branch_save',
      args: {
        p_id: 'b1',
        p_parent: null,
        p_name: null,
        p_description: '',
        p_keywords: [],
        p_synonyms: null,
        p_root_words: null,
        p_colour: null,
        p_sort: null,
      },
    })
  })

  it('a refusal is the server’s sentence, word for word', async () => {
    answer = () => ({ data: null, error: { message: 'branches nest at most 4 deep' } })
    expect(await cloud.saveBranch({ parent: 'deep', name: 'x' })).toEqual({
      why: 'branches nest at most 4 deep',
    })
  })

  it('filing sends confirm false unless told, and reads ok only from a clear true', async () => {
    answer = () => ({ data: { ok: 'yes', branch: 'b1', narrowed: 1, widens: '1' }, error: null })
    expect(await cloud.fileThing('activity', 'a', 'b1')).toEqual({
      ok: false,
      branch: 'b1',
      narrowed: false,
      widens: 1,
    })
    expect(asked[0].args).toEqual({
      p_kind: 'activity',
      p_id: 'a',
      p_branch: 'b1',
      p_confirm: false,
    })
    answer = () => ({ data: { ok: true, branch: null, narrowed: false, widens: 1 }, error: null })
    expect(await cloud.fileThing('goal', 'g', null, true)).toEqual({
      ok: true,
      branch: null,
      narrowed: false,
      widens: 1,
    })
    expect(asked[1].args.p_confirm).toBe(true)
  })

  it('an empty answer to a write is a refusal, not a success', async () => {
    answer = () => ({ data: null, error: null })
    expect(cloud.isWhy(await cloud.fileThing('activity', 'a', 'b1'))).toBe(true)
    expect(cloud.isWhy(await cloud.dropBranch('b1'))).toBe(true)
    expect(cloud.isWhy(await cloud.setBranchPrivate('b1', false))).toBe(true)
    expect(cloud.isWhy(await cloud.saveBranch({ name: 'x' }))).toBe(true)
  })

  it('the switch reads a missing privacy as private', async () => {
    answer = () => ({ data: { ok: true, widens: 0 }, error: null })
    expect(await cloud.setBranchPrivate('b1', false, true)).toEqual({
      ok: true,
      private: true,
      widens: 0,
    })
    expect(asked[0]).toEqual({
      name: 'chronicle_branch_set_private',
      args: { p_id: 'b1', p_private: false, p_confirm: true },
    })
  })

  it('a move reads anything but a clear false as private', async () => {
    answer = () => ({ data: false, error: null })
    expect(await cloud.moveBranch('b1', null)).toEqual({ private: false })
    answer = () => ({ data: null, error: null })
    expect(await cloud.moveBranch('b1', 'b0', 4)).toEqual({ private: true })
    expect(asked[1].args).toEqual({ p_id: 'b1', p_parent: 'b0', p_sort: 4 })
  })

  it('archive and drop', async () => {
    answer = () => ({ data: null, error: null })
    expect(await cloud.archiveBranch('b1', true)).toBeNull()
    expect(asked[0]).toEqual({
      name: 'chronicle_branch_archive',
      args: { p_id: 'b1', p_archived: true },
    })
    answer = () => ({ data: { ok: false, widens: 2 }, error: null })
    expect(await cloud.dropBranch('b1')).toEqual({ ok: false, widens: 2 })
    expect(asked[1].args).toEqual({ p_id: 'b1', p_confirm: false })
  })
})
