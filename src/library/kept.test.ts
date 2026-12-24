import { describe, expect, it } from 'vitest'
import counted from '../../supabase/tests/library-body-bytes.json?raw'
import {
  ACCOUNT_ITEM_BYTES,
  bodiesWanted,
  bodyBytes,
  fitsAccount,
  slotKey,
  type Slot,
} from './kept'

/* the real rule from library/cloud.ts: only the park's records merge */
const merges = (k: string) => k === 'wins'

const has = (...keys: string[]) => new Set(keys)

describe('which bodies a browser actually has to fetch', () => {
  /**
   * ⚠️ THE CASE THE WHOLE CHANGE EXISTS FOR. A browser that already has everything asks for one
   * body — the merged kind — and nothing else. Measured against the live account that made this
   * worth doing: `library_list` is 2,187,984 bytes, the index is 6,285, and the one merged body
   * is 569.
   */
  it('asks for nothing it already has', () => {
    const remote: Slot[] = [
      { kind: 'art', name: 'Dawn' },
      { kind: 'song', name: 'A tune' },
      { kind: 'pet', name: 'Clawbert' },
    ]
    const here = has(slotKey('art', 'Dawn'), slotKey('song', 'A tune'), slotKey('pet', 'Clawbert'))
    expect(bodiesWanted(remote, here, merges)).toEqual([])
  })

  it('asks for what is missing, and only that', () => {
    const remote: Slot[] = [
      { kind: 'art', name: 'Dawn' },
      { kind: 'art', name: 'Dusk' },
      { kind: 'song', name: 'A tune' },
    ]
    const here = has(slotKey('art', 'Dawn'))
    expect(bodiesWanted(remote, here, merges)).toEqual([
      { kind: 'art', name: 'Dusk' },
      { kind: 'song', name: 'A tune' },
    ])
  })

  /**
   * ⚠️ A MERGED KIND IS ASKED FOR EVEN WHEN IT IS ALREADY HERE, and this is the one that would
   * silently lose data if it were wrong. For a park record both copies are real — the other
   * machine's time may be the quicker one — so "I have one of those" settles nothing. Skipping it
   * would mean a best time set elsewhere never arrived, with nothing to notice.
   */
  it('always asks for a merged kind, even holding one by that name', () => {
    const remote: Slot[] = [
      { kind: 'wins', name: 'park' },
      { kind: 'art', name: 'Dawn' },
    ]
    const here = has(slotKey('wins', 'park'), slotKey('art', 'Dawn'))
    expect(bodiesWanted(remote, here, merges)).toEqual([{ kind: 'wins', name: 'park' }])
  })

  /**
   * ⚠️ THE NAME IS MATCHED THE WAY THE SERVER MATCHES IT. `library_bodies` compares
   * `lower(btrim(name))`, and the browser's local stores are keyed the same way — so a drawing
   * kept as "dawn" and stored on the account as "  Dawn  " is ONE thing. If these disagreed, the
   * body would be fetched, found missing locally, and pushed back over the copy that was already
   * there.
   */
  it('treats a name as the same thing whatever its case or padding', () => {
    const remote: Slot[] = [{ kind: 'art', name: '  DAWN  ' }]
    expect(bodiesWanted(remote, has(slotKey('art', 'dawn')), merges)).toEqual([])
  })

  /**
   * ⚠️ AND IT ASKS ONCE. The server stores a name as it was typed, so "Dawn" and "dawn" are two
   * rows and one slot; asking for both would fetch the same bytes twice, which is the thing this
   * whole change is about not doing.
   */
  it('asks once for two rows that are one slot', () => {
    const remote: Slot[] = [
      { kind: 'art', name: 'Dawn' },
      { kind: 'art', name: 'dawn' },
    ]
    expect(bodiesWanted(remote, has(), merges)).toHaveLength(1)
  })

  it('asks for everything on a browser holding nothing', () => {
    const remote: Slot[] = [
      { kind: 'art', name: 'Dawn' },
      { kind: 'song', name: 'A tune' },
      { kind: 'wins', name: 'park' },
    ]
    expect(bodiesWanted(remote, has(), merges)).toHaveLength(3)
  })

  it('has nothing to ask for when the account is empty', () => {
    expect(bodiesWanted([], has(slotKey('art', 'Dawn')), merges)).toEqual([])
  })

  /**
   * ⚠️ THE SAVING, ASSERTED AS A SHAPE RATHER THAN A NUMBER. The claim is not "it fetches 6 kB";
   * it is that what gets fetched is proportional to what is MISSING, not to what exists. A
   * hundred things on the account and two of them new is two bodies and one merged one — and it
   * stays three whether the account holds a hundred or a thousand.
   */
  it('scales with what is missing rather than with what is there', () => {
    const remote: Slot[] = [{ kind: 'wins', name: 'park' }]
    for (let i = 0; i < 100; i++) remote.push({ kind: 'art', name: `one-${i}` })
    const here = has(
      slotKey('wins', 'park'),
      ...Array.from({ length: 98 }, (_, i) => slotKey('art', `one-${i}`)),
    )
    const want = bodiesWanted(remote, here, merges)
    expect(want).toHaveLength(3)
    expect(want.filter((w) => w.kind === 'wins')).toHaveLength(1)
    expect(
      want
        .filter((w) => w.kind === 'art')
        .map((w) => w.name)
        .sort(),
    ).toEqual(['one-98', 'one-99'])
  })
})

/**
 * ⚠️ THE UNIT, AND THE NUMBERS ARE THE DATABASE'S, NOT THIS FILE'S. The account measures a body
 * as `octet_length(body::text)` on a jsonb column, and jsonb's text puts a space after every
 * comma between values and every colon after a key. `bodyBytes` counted the compact form, so a
 * packed drawing — nearly all numbers — measured about a fifth smaller here than there, and a
 * picture kept at 110 KB was refused by the account on every load (found live, 9 Dec 2026).
 *
 * Each `want` below was counted BY HAND from the spaced text in the comment beside it, and
 * supabase/tests/library-body-bytes.sql asks a real Postgres for the same numbers from the same
 * rows — so neither side is checked against its own sum.
 */
describe('how big a body is to the account', () => {
  const rows: Array<[string, string, number]> = [
    ['three numbers', '[1,2,3]', 9], // [1, 2, 3]
    ['an object and a list', '{"a":1,"b":[1,2]}', 21], // {"a": 1, "b": [1, 2]}
    ['one packed string', '{"z":"AAEC"}', 13], // {"z": "AAEC"}
    ['separators inside a string are not spaced', '{"n":"a,b:c"}', 14], // {"n": "a,b:c"}
    ['a quote and a backslash stay escaped', '["a\\"b\\\\c"]', 11], // ["a\"b\\c"]
    ['an emoji is four bytes', '{"n":"🎨"}', 13], // {"n": "🎨"}
    ['é is two bytes', '["é"]', 6], // ["é"]
    ['empty things', '{"a":[],"b":{}}', 18], // {"a": [], "b": {}}
    ['nested rows of numbers', '[[1,2],[3,4]]', 16], // [[1, 2], [3, 4]]
    ['a tiny number is written out in full', '[1e-7]', 11], // [0.0000001]
    ['so is a huge one', '[1e21]', 24], // [1000000000000000000000]
    ['with its digits', '[1.5e-7]', 12], // [0.00000015]
    ['true, false and null', '[true,false,null]', 19], // [true, false, null]
  ]
  it.each(rows)('%s', (_label, json, want) => {
    expect(bodyBytes(JSON.parse(json))).toBe(want)
  })

  it('what JSON leaves out is not counted', () => {
    /* a key whose value is undefined is not sent, so it has no colon and no comma to space */
    expect(bodyBytes({ a: 1, gone: undefined, b: 2 })).toBe(16) // {"a": 1, "b": 2}
  })

  it('a packed drawing is about a quarter bigger there than its compact text', () => {
    /* 400 numbers in rows of 40: one space per comma, which is very nearly one per number */
    const body = {
      s: Array.from({ length: 10 }, (_, r) => Array.from({ length: 40 }, (_, i) => r * 40 + i)),
    }
    const compact = JSON.stringify(body).length
    expect(bodyBytes(body)).toBe(compact + 1 + 9 + 10 * 39)
  })

  it('fits at the ceiling and not one byte past it', () => {
    /* {"z": "AAA…"} is the string and nine bytes round it */
    expect(fitsAccount({ z: 'A'.repeat(ACCOUNT_ITEM_BYTES - 9) })).toBe(true)
    expect(fitsAccount({ z: 'A'.repeat(ACCOUNT_ITEM_BYTES - 8) })).toBe(false)
  })
})

/**
 * ⚠️ THE NUMBERS IN THAT FILE ARE POSTGRES'S, NOT THIS MODULE'S. Each `bytes` is what
 * `octet_length(body::text)` answered for that body on a real database — the very expression
 * `library_put` and the table's CHECK both use — and supabase/tests/library-body-bytes.sql puts
 * the same file to CI's database on every run, so neither side can drift without one of the two
 * going red. A figure worked out here and pasted there would be `bodyBytes` agreeing with itself,
 * which is what the measure it replaces did for a year.
 */
describe('how big a body is to the account, as a real Postgres counted it', () => {
  const cases = JSON.parse(counted) as Array<{ what: string; body: unknown; bytes: number }>

  it('agrees on every body in the file', () => {
    /* an emptied file would agree about nothing and pass */
    expect(cases.length).toBeGreaterThanOrEqual(24)
    for (const c of cases) expect(bodyBytes(c.body), c.what).toBe(c.bytes)
  })

  it('and the file still holds the shapes that are easy to count wrong', () => {
    const texts = cases.map((c) => JSON.stringify(c.body))
    expect(
      texts.some((t) => /\de-\d/.test(t)),
      'a small number written with an exponent',
    ).toBe(true)
    expect(
      texts.some((t) => /\de\+\d/.test(t)),
      'a big one',
    ).toBe(true)
    expect(
      texts.some((t) => [...t].some((ch) => ch.codePointAt(0)! > 0x7f)),
      'a letter of more than one byte',
    ).toBe(true)
    expect(
      texts.some((t) => /"[^"]*[,:][^"]*"/.test(t)),
      'a comma or colon inside a string',
    ).toBe(true)
    expect(
      texts.some((t) => t.includes('\\\\"')),
      'a string that ends in a backslash',
    ).toBe(true)
  })
})
