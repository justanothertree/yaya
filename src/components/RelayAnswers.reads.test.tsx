// @vitest-environment happy-dom
import { act, cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * The two admin screens that read the relay's admin gate, when that gate could not check. The
 * relay used to answer a Supabase blip with 403 "admin only": the usage card blamed Cloudflare
 * ("not permitted"), and ImportPanel parsed the 403 body as the relay's health and threw during
 * render, replacing the whole Admin page with the error screen (Supabase failure audit,
 * ImportPanel.tsx:216, UsagePanel.tsx:102). The relay now says 503 "could not check".
 */
let relay: { status: number; body: unknown } = { status: 200, body: {} }
vi.mock('../finance/client', () => ({
  getSupabaseClient: () => ({
    auth: {
      getSession: async () => ({ data: { session: { access_token: 't' } }, error: null }),
    },
    /* the picture totals are an object, not a list: refused here, which that card reads as none */
    rpc: async (fn: string) =>
      fn === 'admin_picture_totals'
        ? { data: null, error: { message: 'not in this test' } }
        : { data: [], error: null },
  }),
}))
vi.mock('../finance/portfolio', () => ({
  fetchRecentReviews: async () => [],
  setSymbolDesignation: async () => {},
}))
vi.mock('../voice/voiceSession', () => ({
  voiceSession: { relayBase: () => 'https://relay.example.test', turnUsage: () => ({}) },
}))

const settle = () =>
  act(async () => {
    for (let i = 0; i < 20; i++) await Promise.resolve()
  })

beforeEach(() => {
  globalThis.fetch = (async () =>
    new Response(JSON.stringify(relay.body), { status: relay.status })) as typeof fetch
})
afterEach(cleanup)

describe('ImportPanel’s relay check', () => {
  it('a refusal or a "could not check" is not taken for the relay’s health', async () => {
    const { ImportPanel } = await import('./ImportPanel')
    for (const answer of [
      { status: 503, body: { error: 'could not check' } },
      { status: 403, body: { error: 'admin only' } },
    ]) {
      relay = answer
      expect(() => render(<ImportPanel />)).not.toThrow()
      await settle()
      expect(screen.getByText(/Drop a Robinhood or Cash App export here/)).toBeTruthy()
      cleanup()
    }
  })
})

describe('the usage card', () => {
  it('a gate that could not check is said as that, not blamed on Cloudflare', async () => {
    relay = { status: 503, body: { error: 'could not check' } }
    const { UsagePanel } = await import('./UsagePanel')
    render(<UsagePanel />)
    await settle()
    expect(screen.queryByText(/Couldn.t reach Cloudflare/)).toBeNull()
    expect(screen.getByText(/Couldn.t check you.re the admin/)).toBeTruthy()
  })
})
