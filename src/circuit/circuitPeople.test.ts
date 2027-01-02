import { describe, expect, it } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import { everyBoardPublic, listed, loadCircuitPeople } from './circuitPeople'
import type { Person } from './types'

/** Who will see a title before it goes into a circuit: read, or not known, and never guessed at. */
type Answer = { data: unknown; error: { message: string } | null }
const server = (members: Answer, directory: Answer) => {
  const asked: unknown[] = []
  const sb = {
    from: (table: string) => ({
      select: (cols: string) => ({
        eq: async (col: string, v: string) => (asked.push([table, cols, col, v]), members),
      }),
    }),
    rpc: async (fn: string) => (asked.push(fn), directory),
  }
  return { sb: sb as unknown as SupabaseClient, asked }
}
const rows = (...ids: string[]): Answer => ({
  data: ids.map((user_id) => ({ user_id })),
  error: null,
})
const knows = (...people: [string, string | null, string?][]): Answer => ({
  data: people.map(([user_id, name, username]) => ({ user_id, name, username })),
  error: null,
})
const broke: Answer = { data: null, error: { message: 'TypeError: Failed to fetch' } }

describe('the people of a circuit', () => {
  it('are named, without you, and the ones with no name to show are counted', async () => {
    const { sb, asked } = server(
      rows('cy', 'me', 'al', 'gone', 'blank'),
      knows(['al', 'Al'], ['cy', null, 'cyd'], ['blank', ' ', ' '], ['friend', 'Jo']),
    )
    expect(await loadCircuitPeople(sb, 'g-crew', 'me')).toEqual({
      ok: true,
      data: { you: true, names: ['Al', 'cyd'], unnamed: 2 },
    })
    expect(asked).toEqual([
      ['circuit_group_members', 'user_id', 'group_id', 'g-crew'],
      'list_member_directory',
    ])
  })

  /* the table shows a circuit's people to its people, so somebody who has left is answered with none */
  it('do not have you among them once you have left', async () => {
    const { sb } = server(rows(), knows(['al', 'Al']))
    expect(await loadCircuitPeople(sb, 'g-crew', 'me')).toEqual({
      ok: true,
      data: { you: false, names: [], unnamed: 0 },
    })
  })

  it('are not known when either read fails, which is not "nobody"', async () => {
    for (const [members, directory] of [
      [broke, knows(['al', 'Al'])],
      [rows('me', 'al'), broke],
    ])
      expect(await loadCircuitPeople(server(members, directory).sb, 'g', 'me')).toMatchObject({
        ok: false,
      })
  })
})

it('reads as a sentence does', () => {
  for (const [names, unnamed, said] of [
    [['Al'], 0, 'Al'],
    [['Al', 'Cy'], 0, 'Al and Cy'],
    [['Al', 'Bo', 'Cy'], 0, 'Al, Bo and Cy'],
    [['Al', 'Cy'], 1, 'Al, Cy and 1 other'],
    [['Al'], 3, 'Al and 3 others'],
    [[], 1, '1 person whose name you can’t see'],
    [[], 2, '2 people whose names you can’t see'],
  ] as const)
    expect(listed([...names], unnamed)).toBe(said)
})

describe('a circuit that anybody can see', () => {
  const person = (visibility: Person['visibility'], groupIds = ['g']): Person => ({
    id: `p-${visibility}-${groupIds.join()}`,
    name: 'x',
    color: '#888',
    exercises: [],
    colLabels: [],
    visibility,
    groupIds,
  })
  it('is one where every board is public, and there is one', () => {
    expect(everyBoardPublic([person('public'), person('private', ['h'])], 'g')).toBe(true)
    expect(everyBoardPublic([person('public'), person('members')], 'g')).toBe(false)
    expect(everyBoardPublic([person('public', ['h'])], 'g')).toBe(false)
  })
})
