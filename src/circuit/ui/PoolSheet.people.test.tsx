// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Pool } from '../types'

/**
 * The people list in the pool sheet while it is loading (the owner's Ratings notes, 30 Dec 2026).
 *
 * It is two reads — who you could add, and who is in the pool — and the box drew nothing for
 * either. So it opened empty and the names popped in; and when the names won the race they came
 * unticked and greyed, which for that moment said nobody was in a pool that had people in it.
 */
type Answer = { data: unknown; error: unknown; status?: number }
const ok = (data: unknown): Answer => ({ data, error: null, status: 200 })
const refused: Answer = { data: null, error: { message: 'upstream timeout' }, status: 504 }

/** an answer the test releases when it chooses */
function held() {
  let release!: (a: Answer) => void
  const p = new Promise<Answer>((r) => (release = r))
  return { p, release }
}
let directory = held()
let people = held()
const asked: string[] = []
/* ONE client, as in the app: a new one each render is a new read each render */
const fake = {
  rpc: (fn: string) => {
    asked.push(fn)
    return fn === 'list_member_directory' ? directory.p : Promise.resolve(ok([]))
  },
  from: (table: string) => {
    asked.push(table)
    return { select: () => ({ eq: () => people.p }) }
  },
}
let client: typeof fake | null = fake
vi.mock('../store', () => ({ circuitStore: { savePool: vi.fn(), deletePool: vi.fn() } }))
vi.mock('../../finance/client', () => ({ getSupabaseClientOrNull: () => client }))
const { PoolSheet } = await import('./PoolSheet')

beforeEach(() => {
  directory = held()
  people = held()
  asked.length = 0
  client = fake
})
afterEach(cleanup)
const settle = () =>
  act(async () => {
    for (let i = 0; i < 20; i++) await Promise.resolve()
  })

const MINE: Pool = { id: 'p1', name: 'Lunch', audience: 'selected', ownerUserId: 'me' }
const ADA_AND_BO = ok([
  { user_id: 'ada', name: 'Ada', is_friend: true },
  { user_id: 'bo', name: 'Bo', is_friend: true },
])
const open = async (pool: Pool | null = MINE, meId: string | null = 'me') => {
  render(<PoolSheet pool={pool} meId={meId} onClose={() => {}} />)
  await settle()
}
const WAIT = 'Loading who you can add…'
const boxes = () => screen.queryAllByRole('checkbox') as HTMLInputElement[]
const box = (name: string) => screen.getByRole('checkbox', { name }) as HTMLInputElement

describe('the people list, while it is on its way', () => {
  it('says it is loading, and does not say there is nobody', async () => {
    await open()
    expect(screen.getByText(WAIT)).toBeTruthy()
    expect(boxes()).toHaveLength(0)
    expect(screen.queryByText(/Nobody to add yet/)).toBeNull()
  })

  it('goes on saying so with only the names in — a box has no right answer yet', async () => {
    await open()
    directory.release(ADA_AND_BO)
    await settle()
    expect(screen.getByText(WAIT)).toBeTruthy()
    expect(boxes()).toHaveLength(0)
  })

  it('then draws everybody once, already ticked or not', async () => {
    await open()
    directory.release(ADA_AND_BO)
    await settle()
    people.release(ok([{ user_id: 'ada' }]))
    await settle()
    expect(screen.queryByText(WAIT)).toBeNull()
    expect([box('Ada').checked, box('Bo').checked]).toEqual([true, false])
    expect([box('Ada').disabled, box('Bo').disabled]).toEqual([false, false])
  })

  it('says there is nobody only when that is the answer', async () => {
    await open()
    people.release(ok([]))
    directory.release(ok([]))
    await settle()
    expect(screen.getByText(/Nobody to add yet/)).toBeTruthy()
    expect(screen.queryByText(WAIT)).toBeNull()
  })

  it('a failed read ends the wait and is said, with nobody’s box to press', async () => {
    await open()
    directory.release(ADA_AND_BO)
    people.release(refused)
    await settle()
    expect(screen.queryByText(WAIT)).toBeNull()
    expect(screen.getByText(/Couldn.t load who is in this pool/)).toBeTruthy()
    expect(boxes().map((b) => b.disabled)).toEqual([true, true])
  })

  /* offline the two reads fail seconds apart, and the box said "Loading…" and "Couldn't load" of the
     same list for all of that time (review of PR 627, 30 Dec 2026) */
  it('stops saying so when the names have failed, whether or not the people are in', async () => {
    await open()
    directory.release(refused)
    await settle()
    expect(screen.getByText(/Couldn.t load who you can add/)).toBeTruthy()
    expect(screen.queryByText(WAIT)).toBeNull()
    /* and what is not known yet is not made up */
    expect(screen.queryByText(/Nobody to add yet/)).toBeNull()
    people.release(ok([{ user_id: 'ada' }]))
    await settle()
    expect(screen.queryByText(WAIT)).toBeNull()
    expect(screen.queryByText(/Couldn.t load who is in this pool/)).toBeNull()
  })

  it('waits for the directory alone on a pool that is still being made', async () => {
    await open(null)
    fireEvent.click(screen.getByRole('button', { name: /Only these people/ }))
    expect(screen.getByText(WAIT)).toBeTruthy()
    directory.release(ADA_AND_BO)
    await settle()
    expect(screen.queryByText(WAIT)).toBeNull()
    expect(boxes().map((b) => b.checked)).toEqual([false, false])
  })
})

describe('a pool kept in this browser', () => {
  const SANDBOX: Pool = { ...MINE, ownerUserId: null }

  it('asks the server nothing, and does not wait for it', async () => {
    await open(SANDBOX, null)
    expect(asked).toEqual([])
    expect(screen.queryByText(WAIT)).toBeNull()
    expect(screen.getByText(/Nobody to add yet/)).toBeTruthy()
  })

  /* with no client at all nothing ever answers, so a wait there would never end */
  it('does not wait when there is no server to ask', async () => {
    client = null
    await open(SANDBOX, null)
    expect(screen.queryByText(WAIT)).toBeNull()
    expect(screen.getByText(/Nobody to add yet/)).toBeTruthy()
  })
})

describe('somebody else’s pool', () => {
  const THEIRS: Pool = { ...MINE, ownerUserId: 'cy' }
  const GUEST_WAIT = 'Loading who is in it…'

  it('says the roster is loading for picked people', async () => {
    await open(THEIRS)
    expect(screen.getByText(GUEST_WAIT)).toBeTruthy()
    people.release(ok([{ user_id: 'ada' }]))
    await settle()
    expect(screen.queryByText(GUEST_WAIT)).toBeNull()
  })

  it('says nothing for a friends pool, which has nobody picked to list', async () => {
    await open({ ...THEIRS, audience: 'friends' })
    expect(screen.queryByText(GUEST_WAIT)).toBeNull()
  })
})
