import { describe, expect, it, vi } from 'vitest'
import type { Drawing } from '../draw/strokes'
import type { MapDoc } from './mapDoc'

/**
 * Which maps are on my account (the Supabase failure audit, mapsCloud.ts:132). A failed read was
 * returned as `[]`, and in the park `[]` is an offer to overwrite: every map in this browser read as
 * "not on your account", so '⇪ Share this map' — park_map_put, which replaced by name — was offered
 * beside a map the account held a newer copy of, and a host's door said a map was not there.
 */
type Answer = { data: unknown; error: unknown; status?: number }
let answer: Answer = { data: null, error: null }
/** what each call sent, so a test can read what the server was asked */
const sent: Array<{ fn: string; args: unknown }> = []
const fake = {
  rpc: (fn: string, args?: unknown) => {
    sent.push({ fn, args })
    return Promise.resolve(answer)
  },
}
vi.mock('../finance/client', () => ({ getSupabaseClient: () => fake }))

const { myPublished, onAccount, heldAs, saveMapToAccount } = await import('./mapsCloud')
const { packMapDoc } = await import('./maps')

const row = { id: 'm1', name: 'Meadow', bytes: 2048, updated_at: '2026-12-01T00:00:00Z' }

describe('the maps on my account', () => {
  it('is the list when the server answers', async () => {
    answer = { data: [row], error: null, status: 200 }
    expect(await myPublished()).toEqual({ ok: true, data: [row] })
  })

  it('is an empty list only when the server says there are none', async () => {
    answer = { data: [], error: null, status: 200 }
    expect(await myPublished()).toEqual({ ok: true, data: [] })
  })

  it('is a failure when the read fails — never "nothing on your account"', async () => {
    answer = { data: null, error: { message: 'TypeError: Failed to fetch' }, status: 0 }
    expect(await myPublished()).toMatchObject({ ok: false, transient: true })
  })

  it('is a failure when the answer is not a list', async () => {
    answer = { data: { nope: true }, error: null, status: 200 }
    expect(await myPublished()).toMatchObject({ ok: false })
  })
})

describe('whether one map is on the account', () => {
  const answered = { ok: true as const, data: ['Meadow'] }

  it('is yes or no only from an answer', () => {
    expect(onAccount(answered, 'Meadow')).toBe(true)
    expect(onAccount(answered, 'Hollow')).toBe(false)
  })

  it('is "nobody knows" — never "no" — while the list is loading or after it failed', () => {
    /* `false` offers Share, which writes over the account's copy, and turns a host's door away */
    expect(onAccount(null, 'Meadow')).toBeNull()
    expect(onAccount({ ok: false, why: 'Failed to fetch', transient: true }, 'Meadow')).toBeNull()
  })
})

/**
 * Keeping a map on the account names the copy it may replace (park_map_put_expecting,
 * supabase/migrations/20261211201305_park_map_put_expecting.sql). park_map_put replaced by name, so a phone's
 * Keep landing between a press's read and its write was gone over, and nothing in the browser could
 * tell which copy a write had made.
 */
const art: Drawing = {
  v: 1,
  name: 'rock',
  ratio: 1,
  bg: null,
  strokes: [{ t: 'brush', c: '#4a7c3f', a: 1, w: 0.02, p: [0.1, 0.1, 0.9, 0.9] }],
}
const doc = (name: string): MapDoc => ({
  v: 1,
  name,
  palette: [art],
  pieces: [{ art: 0, at: { x: 0.3, y: 0.6 }, wide: 0.1, kind: 'flat', top: 0 }],
  ground: null,
  spawn: { x: 0.2, y: 0.8 },
  block: null,
  doors: [],
})

describe('keeping a map on the account', () => {
  /* the list's own stamps: six digits after the second and an offset, as the server writes them */
  const STAMP = '2026-12-01T09:00:00.123456+00:00'
  const OTHER = '2026-12-02T09:00:00.654321+00:00'
  const listed = [
    { id: 'm1', name: 'Meadow', bytes: 2048, updated_at: STAMP },
    { id: 'm2', name: 'meadow', bytes: 2048, updated_at: OTHER },
  ]

  it('names the copy by the list’s own string, all six digits of it', async () => {
    /* through a Date it would be "…09:00:00.123Z": a moment the server holds no copy at, so every
       press would be refused as a lost race */
    sent.length = 0
    answer = { data: '2026-12-03T10:00:00.000001+00:00', error: null, status: 200 }
    await saveMapToAccount(doc('Meadow'), heldAs(listed, 'Meadow'))
    expect(sent).toHaveLength(1)
    expect(sent[0].fn).toBe('park_map_put_expecting')
    expect(sent[0].args).toEqual({
      p_name: 'Meadow',
      p_body: packMapDoc(doc('Meadow')),
      p_expected: '2026-12-01T09:00:00.123456+00:00',
    })
  })

  it('takes the copy of exactly that name, as the server finds it', () => {
    /* "meadow" is another map to the server, whose key is exact; padding is trimmed on both sides */
    expect(heldAs(listed, 'Meadow')).toBe(STAMP)
    expect(heldAs(listed, ' Meadow ')).toBe(STAMP)
    expect(heldAs(listed, 'meadow')).toBe(OTHER)
    expect(heldAs(listed, 'MEADOW')).toBeNull()
    expect(heldAs([], 'Meadow')).toBeNull()
  })

  it('answers with the stamp the server wrote, exactly as it wrote it', async () => {
    answer = { data: '2026-12-03T10:00:00.000001+00:00', error: null, status: 200 }
    expect(await saveMapToAccount(doc('Meadow'), null)).toEqual({
      ok: true,
      at: '2026-12-03T10:00:00.000001+00:00',
    })
  })

  it('is lost, with what the account holds now, when the server says the copy is not there', async () => {
    const refused = (details: string): Answer => ({
      data: null,
      error: {
        code: 'PT409',
        message: 'that map changed on your account since it was read',
        details,
        hint: 'read your maps again',
      },
      status: 409,
    })
    answer = refused('2026-12-03T10:00:00.000002+00:00')
    expect(await saveMapToAccount(doc('Meadow'), STAMP)).toMatchObject({
      ok: false,
      lost: true,
      held: '2026-12-03T10:00:00.000002+00:00',
    })
    /* deleted since it was read */
    answer = refused('none')
    expect(await saveMapToAccount(doc('Meadow'), STAMP)).toMatchObject({
      ok: false,
      lost: true,
      held: null,
    })
  })

  it('is a sentence, never a lost race, for every other refusal', async () => {
    /* a rule the server keeps, a server without the function yet, and a request that never got
       there: none of them says the account holds another copy */
    for (const error of [
      { code: 'P0001', message: 'that is sixteen maps already — delete one first' },
      {
        code: 'PGRST202',
        message:
          'Could not find the function public.park_map_put_expecting(p_body, p_expected, p_name) in the schema cache',
      },
      { message: 'TypeError: Failed to fetch' },
    ]) {
      answer = { data: null, error, status: 400 }
      expect(await saveMapToAccount(doc('Meadow'), STAMP)).toEqual({
        ok: false,
        why: error.message,
        lost: false,
      })
    }
  })
})
