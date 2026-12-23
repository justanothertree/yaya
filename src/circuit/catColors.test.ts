import { describe, expect, it } from 'vitest'
import shared from '../../supabase/tests/hex-colour-cases.json?raw'
import { safeColor } from './catColors'

/**
 * ⚠️ THE SAME FILE IS PUT TO THE DATABASE. supabase/tests/a-colour-is-a-hex-colour.sql asks the
 * table's CHECK about every string in it (db-guards.yml), and this asks `safeColor`. They have to
 * agree, because the client sends a person's colour back on every edit of their grid: a string
 * the client lets through and the table refuses is an edit that cannot be saved. One list, two
 * askers, so neither rule can drift alone.
 */
type Case = { what: string; colour: string; ok: boolean }
const cases = JSON.parse(shared) as Case[]

describe("a person's colour, by the list the database is asked too", () => {
  it('arrived, with both kinds in it', () => {
    expect(cases.filter((c) => c.ok).length).toBeGreaterThanOrEqual(5)
    expect(cases.filter((c) => !c.ok).length).toBeGreaterThanOrEqual(15)
    for (const c of cases) expect(typeof c.colour, c.what).toBe('string')
  })

  it('lets through exactly the ones marked ok, unchanged', () => {
    for (const c of cases)
      expect(safeColor(c.colour, 'REFUSED'), c.what).toBe(c.ok ? c.colour : 'REFUSED')
  })

  it('refuses anything that is not text at all', () => {
    for (const c of [null, undefined, 7, {}, ['#7c6af7']])
      expect(safeColor(c, 'REFUSED')).toBe('REFUSED')
  })

  /* ⚠️ the grey it falls back to has to be a colour the table keeps, or a person with no colour
     has every grid edit refused: the client sends this back as their colour */
  it('falls back to a colour that is itself on the ok list', () => {
    const grey = safeColor(null)
    expect(cases.find((c) => c.colour === grey)?.ok).toBe(true)
  })
})
