import { beforeEach, describe, expect, it, vi } from 'vitest'

/* what circuit_public() answers, set by each test */
const served = vi.hoisted(() => ({ data: null as unknown, error: null as unknown }))
vi.mock('../finance/env', async (real) => ({
  ...(await real<typeof import('../finance/env')>()),
  hasFinanceSupabaseEnv: () => true,
}))
vi.mock('../finance/client', async (real) => ({
  ...(await real<typeof import('../finance/client')>()),
  getSupabaseClient: () => ({ rpc: async () => served }),
}))

import { fetchPublicCircuit } from './publicData'

const person = (id: string, color: unknown) => ({
  id,
  name: id,
  color,
  goal: 100,
  exercises: [],
  colLabels: [],
})

describe('the signed-out board', () => {
  beforeEach(() => {
    served.data = null
    served.error = null
  })

  /* ⚠️ the column is plain text and every place it is drawn is a `background:` — see safeColor.
     The member's board checks it in rowToPerson; this is the other reader of the same column. */
  it("draws a hex colour as it is and anything else as grey, like a member's board", async () => {
    served.data = {
      people: [
        person('teal', '#2ec4b6'),
        person('short', '#fA0'),
        person('pixel', 'url(https://a.example/px.gif)'),
        person('blend', 'red; background-image: url(https://a.example/x)'),
        person('none', null),
      ],
      logs: [],
    }
    const { state, live } = await fetchPublicCircuit()
    expect(live).toBe(true)
    const colour = Object.fromEntries(state.people.map((p) => [p.id, p.color]))
    expect(colour).toMatchObject({
      teal: '#2ec4b6',
      short: '#fA0',
      pixel: '#888',
      blend: '#888',
      none: '#888',
    })
    /* and nothing else about a person is touched on the way through */
    expect(state.people.find((p) => p.id === 'teal')).toMatchObject({ name: 'teal', goal: 100 })
  })

  it('falls back to the bundled board, not a live one, when the fetch fails', async () => {
    served.error = { message: 'nope' }
    const { live } = await fetchPublicCircuit()
    expect(live).toBe(false)
  })
})
