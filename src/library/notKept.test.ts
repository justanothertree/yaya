import { beforeEach, describe, expect, it, vi } from 'vitest'
import schema from '../../supabase/migrations/00000000000000_baseline.sql?raw'
import {
  SAID,
  forgetNotKept,
  notKept,
  notKeptLine,
  notKeptLines,
  noteKept,
  noteNotKept,
  subscribeNotKept,
  whyNot,
  type NotKept,
} from './notKept'

beforeEach(() => forgetNotKept())

/**
 * ⚠️ THE WORDS ARE THE ONLY THING THAT TELLS THE REFUSALS APART — every one of them arrives as
 * the same error code — so they are read out of `library_put` itself, never typed in beside it.
 * (supabase/tests/library-body-bytes.sql asks the function as CI's database holds it, which is
 * what catches a later migration replacing it.)
 */
describe('the sentences the account refuses with', () => {
  const put = schema.slice(
    schema.indexOf('FUNCTION "public"."library_put"'),
    schema.indexOf('ALTER FUNCTION "public"."library_put"'),
  )
  const raised = [...new Set([...put.matchAll(/raise exception '([^']+)'/g)].map((m) => m[1]))]

  it('are the ones library_put raises', () => {
    expect(put.length, 'library_put was not found in the schema').toBeGreaterThan(500)
    for (const said of Object.values(SAID)) expect(raised, said).toContain(said)
  })

  /* a sentence added there later is a wall nobody here has decided how to describe */
  it('and it raises no other that is about the item or the account', () => {
    const notARefusal = ['not authenticated', 'unknown kind', 'needs a name', 'nothing to keep']
    expect(raised.filter((s) => !notARefusal.includes(s)).sort()).toEqual(
      Object.values(SAID).slice().sort(),
    )
  })

  it('each name a wall, and anything else is a plain refusal', () => {
    expect(whyNot(SAID.tooBig)).toBe('too-big')
    expect(whyNot(SAID.full)).toBe('full')
    expect(whyNot(SAID.paused)).toBe('paused')
    expect(whyNot('something the account has never said')).toBe('other')
    expect(whyNot('')).toBe('other')
  })
})

describe('what the account does not have', () => {
  it('is listed until it lands or goes, under the slot the account keys by', () => {
    noteNotKept('art', 'Dawn', 'too-big')
    noteNotKept('pet', 'Dawn', 'full')
    expect(notKept()).toEqual([
      { kind: 'art', name: 'Dawn', why: 'too-big' },
      { kind: 'pet', name: 'Dawn', why: 'full' },
    ])
    /* the account's slot ignores case and the space around a name, so this is the same item */
    noteKept('art', '  dawn ')
    expect(notKept()).toEqual([{ kind: 'pet', name: 'Dawn', why: 'full' }])
    /* and one kind's item is not another's */
    noteKept('art', 'Dawn')
    expect(notKept()).toHaveLength(1)
  })

  it('says so once: the same news twice is not news', () => {
    const heard = vi.fn()
    const stop = subscribeNotKept(heard)
    noteNotKept('art', 'Dawn', 'too-big')
    const first = notKept()
    noteNotKept('art', 'Dawn', 'too-big')
    expect(heard).toHaveBeenCalledTimes(1)
    /* the same array, or useSyncExternalStore would render for ever */
    expect(notKept()).toBe(first)

    noteNotKept('art', 'Dawn', 'full')
    expect(heard).toHaveBeenCalledTimes(2)
    expect(notKept()).toEqual([{ kind: 'art', name: 'Dawn', why: 'full' }])

    noteKept('art', 'Nothing by that name')
    expect(heard).toHaveBeenCalledTimes(2)
    noteKept('art', 'Dawn')
    expect(heard).toHaveBeenCalledTimes(3)

    stop()
    noteNotKept('art', 'Dusk', 'too-big')
    expect(heard).toHaveBeenCalledTimes(3)
  })

  it('is forgotten when nobody is signed in, and that is said once too', () => {
    const heard = vi.fn()
    noteNotKept('art', 'Dawn', 'too-big')
    noteNotKept('song', 'Reel', 'paused')
    const stop = subscribeNotKept(heard)
    forgetNotKept()
    expect(notKept()).toEqual([])
    expect(heard).toHaveBeenCalledTimes(1)
    forgetNotKept()
    expect(heard).toHaveBeenCalledTimes(1)
    stop()
  })
})

describe('how a room says it', () => {
  const art = (name: string, why: NotKept['why'] = 'too-big'): NotKept => ({
    kind: 'art',
    name,
    why,
  })

  it('says nothing at all when there is nothing to say', () => {
    expect(notKeptLine([])).toBeNull()
    expect(notKeptLines([])).toEqual([])
  })

  it('names the items, because a count alone cannot be acted on', () => {
    expect(notKeptLine([art('skrible')])).toBe(
      '1 of these is in this browser, not on your account — too big: skrible.',
    )
    expect(notKeptLine([art('skrible'), art('yayapaint')])).toBe(
      '2 of these are in this browser, not on your account — too big: skrible, yayapaint.',
    )
  })

  it('gives no reason when they do not share one, and stops at six names', () => {
    expect(notKeptLine([art('a'), art('b', 'full')])).toBe(
      '2 of these are in this browser, not on your account: a, b.',
    )
    const many = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].map((n) => art(n, 'full'))
    expect(notKeptLine(many)).toBe(
      '8 of these are in this browser, not on your account — your account is full: a, b, c, d, e, f and 2 more.',
    )
  })

  it('on the Account page, says each reason once with every kind by its plain name', () => {
    expect(
      notKeptLines([
        art('skrible'),
        { kind: 'pet', name: 'Clawbert', why: 'too-big' },
        { kind: 'song', name: 'Reel', why: 'full' },
        { kind: 'wins', name: 'park', why: 'paused' },
        { kind: 'look', name: 'Neon', why: 'other' },
      ]),
    ).toEqual([
      'In this browser, not on your account — too big: drawing “skrible”, minion “Clawbert”.',
      'In this browser, not on your account — your account is full: song “Reel”.',
      'In this browser, not on your account — your account is paused: park records “park”.',
      'In this browser, not on your account: look “Neon”.',
    ])
    const many = Array.from({ length: 11 }, (_, i) => art(`p${i}`))
    expect(notKeptLines(many)[0]).toMatch(/drawing “p7” and 3 more\.$/)
  })
})
