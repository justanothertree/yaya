import { beforeEach, expect, it, vi } from 'vitest'
import type { CircuitAdapter } from './adapter'
import { emptyCircuitState, type CircuitState } from './types'

/**
 * Whose board the page is on, when who is signed in changes without the page being loaded again.
 *
 * ⚠️ ONE ADAPTER SERVED EVERYBODY WHO SIGNED IN ON A PAGE. It remembers the board it last loaded, so the
 * second person's own edits were made against the first one's.
 */
let signedIn: string | null = null
let hear: (event: string, session: { user: { id: string } } | null) => void = () => undefined
vi.mock('../finance/env', () => ({ hasFinanceSupabaseEnv: () => true }))
vi.mock('../finance/auth', () => ({
  peekPersistedUserId: () => signedIn,
  isAuthDenial: () => false,
  onAuthStateChange: (fn: typeof hear) => void (hear = fn),
}))
vi.mock('../dev/previewMember', () => ({ previewMember: null }))

const board = (title: string): CircuitState => ({
  ...emptyCircuitState(),
  movies: [{ id: 'm', title, ratings: {} }],
})
vi.mock('./publicData', () => ({
  bundledPublicBoard: () => board('the demo'),
  fetchPublicCircuit: async () => null,
}))
vi.mock('./localAdapter', () => ({
  createLocalAdapter: (seed: CircuitState) => ({
    load: async () => seed,
    subscribe: () => () => undefined,
  }),
}))
/** every adapter made, for whom, and its first load: answered when the test says so */
type Made = { of: string | null; land: () => void; fail: () => void }
const made: Made[] = []
vi.mock('./supabaseAdapter', () => ({
  clearCloudCache: () => undefined,
  createSupabaseAdapter: () => {
    const of = signedIn
    let land!: () => void
    let fail!: () => void
    const first = new Promise<CircuitState>((yes, no) => {
      land = () => yes(board(`${of}’s`))
      fail = () => no(new Error('signed out while the board was on its way'))
    })
    made.push({ of, land, fail })
    return {
      load: () => first,
      reload: () => first,
      subscribe: () => () => undefined,
    } as unknown as CircuitAdapter
  },
}))
const settle = async () => {
  for (let i = 0; i < 30; i++) await Promise.resolve()
}
const shown = async () => (
  await settle(),
  (await import('./store')).circuitStore.getState().movies.map((m) => m.title)
)

beforeEach(() => {
  vi.resetModules()
  made.length = 0
  signedIn = null
})

it('somebody signing in after somebody else has one of their own, and so does the first again', async () => {
  const { connectCircuit } = await import('./connect')
  await connectCircuit()
  expect(await shown()).toEqual(['the demo'])
  for (const who of ['zed', 'al', 'zed']) {
    signedIn = who
    hear('SIGNED_IN', { user: { id: who } })
    made.at(-1)!.land()
    expect(await shown()).toEqual([`${who}’s`])
    /* said again on every token refresh, and that is the same person */
    const many = made.length
    hear('TOKEN_REFRESHED', { user: { id: who } })
    expect(made).toHaveLength(many)
    signedIn = null
    hear('SIGNED_OUT', null)
    expect(await shown()).toEqual(['the demo'])
  }
  expect(made.map((m) => m.of)).toEqual(['zed', 'al', 'zed'])
})

/* two rooms ask for the board, and the first one's was for somebody who has gone. Its answer to that was
   the demo, over the board of whoever is here */
it('a board that fails for somebody who has gone is not answered with the demo', async () => {
  const { connectCircuit } = await import('./connect')
  signedIn = 'zed'
  const one = connectCircuit()
  signedIn = 'al'
  const two = connectCircuit()
  made[1].land()
  await two
  expect(await shown()).toEqual(['al’s'])
  made[0].fail()
  await one
  expect(await shown()).toEqual(['al’s'])
})

it('and one that fails for whoever is here still is', async () => {
  const { connectCircuit } = await import('./connect')
  signedIn = 'zed'
  const one = connectCircuit()
  made[0].fail()
  await one
  expect(await shown()).toEqual(['the demo'])
})
