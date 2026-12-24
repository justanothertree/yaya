import { beforeEach, describe, expect, it, vi } from 'vitest'
import { SAID, notKeptLine, notKeptLines, whyNot, type NotKept } from './notKept'

/* the list is module state, so every case starts from a page load's empty one */
let s: typeof import('./notKept')
beforeEach(async () => {
  vi.resetModules()
  s = await import('./notKept')
})

/**
 * Every migration, by file name — the order they are applied in.
 *
 * ⚠️ NOT THE BASELINE ALONE, WHICH IS WHAT THIS READ. A later migration that replaces library_put
 * — rewording "that one is too big to keep", or adding a fourth wall — would have left this green
 * while the account said something whyNot no longer recognised. And nothing else catches it: CI's
 * database is NOT production. db-guards builds it from the 4 Nov baseline dump with migrations
 * switched off (supabase/config.toml [db.migrations]), plus the few later files a step applies by
 * hand, so supabase/tests/library-body-bytes.sql only sees a later library_put if somebody adds a
 * step for it. The files are the closest thing the repository has to what production ran.
 *
 * ⚠️ AND A LOCAL RUN CAN BE READING AN OLD LIST. The glob is resolved when this file is
 * transformed, and vitest keeps transforms in node_modules/.vitest-cache keyed on this file's own
 * text — so a migration added since this file last changed is not seen until it does. Measured
 * 10 Dec 2026: a scratch migration rewording the sentence left this green, and the same run with
 * `--experimental.fsModuleCache=false` went red naming it. CI installs fresh, with no such cache.
 */
const migrations = import.meta.glob<string>('../../supabase/migrations/*.sql', {
  query: '?raw',
  import: 'default',
  eager: true,
})

/** a definition of library_put, however a dump or a person quotes and cases it */
const DEFINES =
  /create\s+(?:or\s+replace\s+)?function\s+(?:"?public"?\s*\.\s*)?"?library_put"?\s*\(/gi

/** The body of the LAST definition of library_put, from the last file that has one. */
function latestLibraryPut(): { file: string; body: string } {
  const file = Object.keys(migrations)
    .sort()
    .filter((f) => migrations[f].search(DEFINES) >= 0)
    .pop()
  if (!file) return { file: '(none)', body: '' }
  const text = migrations[file]
  const at = [...text.matchAll(DEFINES)].pop()!.index!
  /* the body is the dollar-quoted string after AS, whatever its tag: $$, $fn$, $function$ */
  const open = /\bas\s+(\$[A-Za-z0-9_]*\$)/i.exec(text.slice(at))
  if (!open) return { file, body: '' }
  const from = at + open.index + open[0].length
  return { file, body: text.slice(from, text.indexOf(open[1], from)) }
}

/**
 * ⚠️ THE WORDS ARE THE ONLY THING THAT TELLS THE REFUSALS APART — every one of them arrives as
 * the same error code — so they are read out of `library_put` itself, never typed in beside it,
 * and out of its latest definition (see `migrations` above for why not the baseline).
 */
describe('the sentences the account refuses with', () => {
  const { file, body: put } = latestLibraryPut()
  const raised = [...new Set([...put.matchAll(/raise exception '([^']+)'/g)].map((m) => m[1]))]

  it('are the ones library_put raises', () => {
    expect(put.length, `library_put was not found in ${file}`).toBeGreaterThan(500)
    for (const said of Object.values(SAID)) expect(raised, `${said} (${file})`).toContain(said)
  })

  /* a sentence added there later is a wall nobody here has decided how to describe */
  it('and it raises no other that is about the item or the account', () => {
    const notARefusal = ['not authenticated', 'unknown kind', 'needs a name', 'nothing to keep']
    expect(raised.filter((r) => !notARefusal.includes(r)).sort(), file).toEqual(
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
    s.noteNotKept('art', 'Dawn', 'too-big', 'u1')
    s.noteNotKept('pet', 'Dawn', 'full', 'u1')
    expect(s.notKept()).toEqual([
      { kind: 'art', name: 'Dawn', why: 'too-big' },
      { kind: 'pet', name: 'Dawn', why: 'full' },
    ])
    /* the account's slot ignores case and the space around a name, so this is the same item */
    s.noteKept('art', '  dawn ')
    expect(s.notKept()).toEqual([{ kind: 'pet', name: 'Dawn', why: 'full' }])
    /* and one kind's item is not another's */
    s.noteKept('art', 'Dawn')
    expect(s.notKept()).toHaveLength(1)
  })

  it('says so once: the same news twice is not news', () => {
    const heard = vi.fn()
    const stop = s.subscribeNotKept(heard)
    s.noteNotKept('art', 'Dawn', 'too-big', 'u1')
    const first = s.notKept()
    s.noteNotKept('art', 'Dawn', 'too-big', 'u1')
    expect(heard).toHaveBeenCalledTimes(1)
    /* the same array, or useSyncExternalStore would render for ever */
    expect(s.notKept()).toBe(first)

    s.noteNotKept('art', 'Dawn', 'full', 'u1')
    expect(heard).toHaveBeenCalledTimes(2)
    expect(s.notKept()).toEqual([{ kind: 'art', name: 'Dawn', why: 'full' }])

    s.noteKept('art', 'Nothing by that name')
    expect(heard).toHaveBeenCalledTimes(2)
    s.noteKept('art', 'Dawn')
    expect(heard).toHaveBeenCalledTimes(3)

    stop()
    s.noteNotKept('art', 'Dusk', 'too-big', 'u1')
    expect(heard).toHaveBeenCalledTimes(3)
  })

  /**
   * ⚠️ SIGNING OUT USED TO ERASE ALL OF IT, and nothing put it back: the sync that writes these
   * runs once a page load, and the watcher holds what it has already refused. So a member who
   * signed out and back in on one tab had three pictures still off the account and no line
   * naming any of them. Sign-out says nothing to this file now; only a sign-in does.
   */
  it('outlives a sign-out: the same member signing back in still has every line', () => {
    s.noteAccount('u1')
    s.noteNotKept('art', 'Mural', 'too-big', 'u1')
    s.noteNotKept('art', 'Dawn', 'full', 'u1')
    s.noteNotKept('song', 'Reel', 'paused', 'u1')
    const before = s.notKept()
    const heard = vi.fn()
    const stop = s.subscribeNotKept(heard)
    /* signed out, then the same account in again */
    s.noteAccount('u1')
    expect(s.notKept()).toBe(before)
    expect(heard).not.toHaveBeenCalled()
    stop()
  })

  it('a different member signing in keeps "too big", and nothing the last account said', () => {
    s.noteAccount('u1')
    s.noteNotKept('art', 'Mural', 'too-big', 'u1')
    s.noteNotKept('art', 'Dawn', 'full', 'u1')
    s.noteNotKept('song', 'Reel', 'paused', 'u1')
    s.noteNotKept('look', 'Neon', 'other', 'u1')
    const heard = vi.fn()
    const stop = s.subscribeNotKept(heard)
    s.noteAccount('u2')
    /* the body is the same body whoever is signed in; the rest was one account's answer */
    expect(s.notKept()).toEqual([{ kind: 'art', name: 'Mural', why: 'too-big' }])
    expect(heard).toHaveBeenCalledTimes(1)

    /* an answer still on its way from the last account is not news about this one */
    s.noteNotKept('art', 'Dusk', 'full', 'u1')
    s.noteNotKept('art', 'Big', 'too-big', 'u1')
    expect(s.notKept().map((i) => i.name)).toEqual(['Mural', 'Big'])
    /* and this account's own answer is */
    s.noteNotKept('art', 'Dusk', 'full', 'u2')
    expect(s.notKept().map((i) => `${i.name}:${i.why}`)).toEqual([
      'Mural:too-big',
      'Big:too-big',
      'Dusk:full',
    ])
    stop()
  })

  it('"too big" goes once the body fits; a reason about the account does not', () => {
    s.noteNotKept('art', 'Mural', 'too-big', 'u1')
    s.noteNotKept('art', 'Dawn', 'full', 'u1')
    s.noteFits('art', 'mural ')
    s.noteFits('art', 'Dawn')
    expect(s.notKept()).toEqual([{ kind: 'art', name: 'Dawn', why: 'full' }])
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
