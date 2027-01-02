import type { SupabaseClient } from '@supabase/supabase-js'
import { read, type Read } from '../lib/read'
import { peopleInGroup } from './groupFilter'
import type { Person } from './types'

/**
 * Who is in a circuit, to say who will see something before it is put there.
 *
 * ⚠️ THE MEMBERS, NOT THE BOARD'S PEOPLE. What lets somebody see a title is being in the circuit, and a
 * member need not have a row on its board. Named from those rows they would have been left out of the one
 * sentence that is there to name them.
 */
export type CircuitPeople = {
  /** whether you are one of them. Its people are shown to its people, so not, once you have left */
  you: boolean
  /** the others, by name */
  names: string[]
  /** the others there is no name for here: the directory leaves out a suspended account, for one */
  unnamed: number
}

/** A failure of either read is a failure: names missing from it would read as people not there. */
export async function loadCircuitPeople(
  sb: SupabaseClient,
  groupId: string,
  me: string,
): Promise<Read<CircuitPeople>> {
  const [members, directory] = await Promise.all([
    read<{ user_id: string }[]>(
      sb.from('circuit_group_members').select('user_id').eq('group_id', groupId),
    ),
    read<{ user_id: string; name: string | null; username?: string | null }[]>(
      sb.rpc('list_member_directory'),
    ),
  ])
  if (!members.ok) return members
  if (!directory.ok) return directory
  const called = new Map(
    directory.data.map((p) => [p.user_id, p.name?.trim() || p.username?.trim() || '']),
  )
  const others = members.data.map((m) => m.user_id).filter((id) => id !== me)
  const names = others.map((id) => called.get(id) ?? '').filter(Boolean)
  return {
    ok: true,
    data: {
      you: others.length < members.data.length,
      names: names.sort((a, b) => a.localeCompare(b)),
      unnamed: others.length - names.length,
    },
  }
}

/** "Al, Cy and 2 others" */
export function listed(names: string[], unnamed = 0): string {
  if (!names.length)
    return unnamed === 1
      ? '1 person whose name you can’t see'
      : `${unnamed} people whose names you can’t see`
  const all = unnamed ? [...names, `${unnamed} other${unnamed === 1 ? '' : 's'}`] : names
  return all.length === 1 ? all[0] : `${all.slice(0, -1).join(', ')} and ${all.at(-1)}`
}

/**
 * Whether a circuit's titles can be seen by anybody, signed in or not: every board in it is public.
 * circuit_group_is_public asks the same on the server, which the app may not. That one also holds a
 * young member's board back whatever it is set to, so this can say yes too often and never too seldom.
 */
export function everyBoardPublic(people: Person[], groupId: string): boolean {
  const there = peopleInGroup(people, groupId)
  return there.length > 0 && there.every((p) => p.visibility === 'public')
}
