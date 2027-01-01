import { describe, expect, it } from 'vitest'
import { slotKey } from './kept'
import {
  due,
  known,
  noteChanges as noteChangesBy,
  outcomeOf,
  packOutbox,
  readOutbox,
  retryDelay,
  RETRIES,
  shouldPush,
  type Item,
  type Outbox,
  verdict,
} from './outbox'

const item = (kind: string, name: string, body: unknown = { v: 1 }): Item => ({ kind, name, body })
const rows = (...items: Item[]) => new Map(items.map((i) => [slotKey(i.kind, i.name), i]))
const box = (...e: Array<['put' | 'drop', string, string]>): Outbox =>
  new Map(e.map(([op, kind, name]) => [slotKey(kind, name), { op, kind, name }]))
/* a print as the body itself, so a test can read what was written down */
const print = (i: Item) => JSON.stringify(i.body)
const noteChanges = (
  ...[owed, before, now]: Parameters<typeof noteChangesBy> extends [...infer A, unknown] ? A : never
) => noteChangesBy(owed, before, now, print)
const ops = (b: Outbox) => [...b.values()].map((o) => `${o.op} ${o.kind}:${o.name}`).sort()

describe('what a change here owes the account', () => {
  it('owes a put for something new, and for something edited', () => {
    const before = rows(item('art', 'Dawn', { c: 1 }))
    const now = rows(item('art', 'Dawn', { c: 2 }), item('song', 'Tune'))
    expect(ops(noteChanges(new Map(), before, now).box)).toEqual(['put art:Dawn', 'put song:Tune'])
  })

  it('owes nothing for something that did not change', () => {
    const both = rows(item('art', 'Dawn'))
    const n = noteChanges(new Map(), both, rows(item('art', 'Dawn')))
    expect(n.box.size).toBe(0)
    expect(n.touched).toEqual([])
  })

  it('owes a drop for something deleted', () => {
    expect(ops(noteChanges(new Map(), rows(item('pet', 'Clawbert')), rows()).box)).toEqual([
      'drop pet:Clawbert',
    ])
  })

  it('keeps what was already owed', () => {
    const owed = box(['drop', 'art', 'Dusk'])
    expect(ops(noteChanges(owed, rows(), rows(item('art', 'Dawn'))).box)).toEqual([
      'drop art:Dusk',
      'put art:Dawn',
    ])
  })

  it('lets the latest intent for one thing win', () => {
    /* deleted and made again is a put; edited and then deleted is a drop */
    expect(
      ops(noteChanges(box(['drop', 'art', 'Dawn']), rows(), rows(item('art', 'Dawn'))).box),
    ).toEqual(['put art:Dawn'])
    expect(
      ops(noteChanges(box(['put', 'art', 'Dawn']), rows(item('art', 'Dawn')), rows()).box),
    ).toEqual(['drop art:Dawn'])
  })

  it('names every thing it touched, so a refusal can be asked about again', () => {
    const n = noteChanges(
      new Map(),
      rows(item('art', 'A'), item('art', 'B')),
      rows(item('art', 'B', 2)),
    )
    expect(n.touched.sort()).toEqual([slotKey('art', 'A'), slotKey('art', 'B')])
  })

  it('does not change the outbox it was given', () => {
    const owed = box(['drop', 'art', 'Dusk'])
    noteChanges(owed, rows(), rows(item('art', 'Dawn')))
    expect(ops(owed)).toEqual(['drop art:Dusk'])
  })
})

describe('what is sent', () => {
  it('sends the deletes first, because a delete makes room', () => {
    const owed = box(['put', 'art', 'Dawn'], ['drop', 'art', 'Dusk'], ['put', 'song', 'Tune'])
    const { send } = due(owed, rows(item('art', 'Dawn'), item('song', 'Tune')))
    expect(send.map((s) => s.op)).toEqual(['drop', 'put', 'put'])
  })

  it('sends a put with the body this machine has now', () => {
    const now = rows(item('art', 'Dawn', { c: 7 }))
    const [s] = due(box(['put', 'art', 'Dawn']), now).send
    expect(s.op === 'put' && s.item.body).toEqual({ c: 7 })
  })

  /**
   * ⚠️ NEVER DELETE FROM THE ACCOUNT WHAT THIS BROWSER STILL HOLDS. A drop for something that is
   * here again, whatever road it came back by, means the copy here is what the account should have.
   */
  it('sends what is here again rather than the delete that was owed for it', () => {
    const r = due(box(['drop', 'art', 'Dawn']), rows(item('art', 'Dawn')))
    expect(r.send).toEqual([{ key: slotKey('art', 'Dawn'), op: 'put', item: item('art', 'Dawn') }])
    expect(r.stale).toEqual([])
  })

  it('lets a put go, unsent, when the thing is no longer here', () => {
    const r = due(box(['put', 'art', 'Dawn']), rows())
    expect(r.send).toEqual([])
    expect(r.stale).toEqual([slotKey('art', 'Dawn')])
  })

  /* the copy left behind by something that took another name: until the new one is there, it is all
     the account has of it */
  it('holds a delete back for the put it comes after, and lets it go with that', () => {
    const left = (op: 'put' | 'drop'): Outbox =>
      new Map([
        ['art:rex', { op: 'drop', kind: 'art', name: 'Rex', after: 'art:rex 2' }],
        ['art:rex 2', { op, kind: 'art', name: 'Rex 2' }],
      ])
    const names = (b: Outbox, now: Map<string, Item>) => {
      const { send, stale } = due(b, now)
      return [send.map((s) => `${s.op} ${s.key}`), stale]
    }
    const here = rows(item('art', 'Rex 2', 1))
    expect(names(left('put'), here)).toEqual([['put art:rex 2'], []])
    /* taken: nothing is owed for it, or it was deleted by hand */
    const landed = left('put')
    landed.delete('art:rex 2')
    expect(names(landed, here)).toEqual([['drop art:rex'], []])
    expect(names(left('drop'), rows())).toEqual([['drop art:rex', 'drop art:rex 2'], []])
    /* gone while nobody was watching: the old one is all there is */
    expect(names(left('put'), rows())).toEqual([[], ['art:rex', 'art:rex 2']])
  })

  it('holds back what the account refused this visit, without forgetting it', () => {
    const owed = box(['put', 'art', 'Dawn'], ['put', 'art', 'Dusk'])
    const r = due(
      owed,
      rows(item('art', 'Dawn'), item('art', 'Dusk')),
      new Set([slotKey('art', 'Dawn')]),
    )
    expect(r.send.map((s) => s.key)).toEqual([slotKey('art', 'Dusk')])
    expect(r.stale).toEqual([])
  })

  it('matches a name the way the server does', () => {
    const r = due(box(['drop', 'art', '  DAWN ']), rows(item('art', 'dawn')))
    expect(r.send.map((s) => s.op)).toEqual(['put'])
  })
})

describe('how a send went', () => {
  it('is sent only when there was no error', () => {
    expect(outcomeOf(null)).toBe('sent')
    expect(outcomeOf(undefined)).toBe('sent')
  })

  it('is a failure when no answer came back', () => {
    expect(outcomeOf({ message: 'TypeError: Failed to fetch', code: '' })).toBe('failed')
    expect(outcomeOf({ message: 'upstream connect error', code: '503' })).toBe('failed')
    expect(outcomeOf(new Error('boom'))).toBe('failed')
  })

  it('is a refusal when the account said no with a reason about the thing', () => {
    for (const message of [
      'that one is too big to keep',
      'your library is full — delete something first',
      'your account is suspended',
    ])
      expect(outcomeOf({ message, code: 'P0001' })).toBe('refused')
  })

  it('is a failure, not a refusal, when the token was not there for a moment', () => {
    expect(outcomeOf({ message: 'not authenticated', code: 'P0001' })).toBe('failed')
  })
})

describe('when to ask again', () => {
  it('waits longer each time', () => {
    const waits = Array.from({ length: RETRIES }, (_, i) => retryDelay(i)!)
    for (let i = 1; i < waits.length; i++) expect(waits[i]).toBeGreaterThanOrEqual(waits[i - 1])
    expect(waits[waits.length - 1]).toBeGreaterThan(waits[0])
  })

  it('starts soon and never waits more than five minutes', () => {
    expect(retryDelay(0)!).toBeLessThanOrEqual(10_000)
    for (let i = 0; i < RETRIES; i++) expect(retryDelay(i)!).toBeLessThanOrEqual(5 * 60_000)
  })

  it('stops asking on a timer after a bounded number of tries', () => {
    expect(retryDelay(RETRIES)).toBeNull()
    expect(retryDelay(RETRIES + 100)).toBeNull()
    expect(retryDelay(-1)).toBeNull()
    expect(retryDelay(Number.NaN)).toBeNull()
  })
})

/**
 * ⚠️ A SEND WENT OVER WHATEVER HAD THE NAME. A list that did not load, a minion saved as Rex, and the
 * account's own Rex was replaced by it.
 */
describe('whether a send may go over what the account has', () => {
  it('goes when nothing is there, and a delete of nothing has nothing to do', () => {
    expect(verdict([], null, 'mine')).toBe('send')
    expect(verdict(['was'], null, null)).toBe('level')
  })

  it('goes over anything that came from here: the copy before it, or one sent and never heard about', () => {
    expect(verdict(['was', 'sent'], 'was', 'mine')).toBe('send')
    expect(verdict(['was', 'sent'], 'sent', 'mine')).toBe('send')
    expect(verdict(['was'], 'was', null)).toBe('send')
  })

  it('goes nowhere near anything else', () => {
    expect(verdict(['was'], 'theirs', 'mine')).toBe('theirs')
    expect(verdict(['was'], 'theirs', null)).toBe('theirs')
  })

  it('has nothing to do when the same thing is there, whether or not it was sent from here', () => {
    expect(verdict([], 'mine', 'mine')).toBe('level')
    expect(verdict(['was', 'mine'], 'mine', 'mine')).toBe('level')
  })

  it('knows nothing from an entry written down before any of this was', () => {
    const [old] = readOutbox('[{"op":"drop","kind":"pet","name":"Rex"}]').values()
    expect(verdict(old.ours, 'theirs', null)).toBe('theirs')
    expect(verdict(old.ours, 'theirs', 'mine')).toBe('theirs')
  })
})

describe('what is written down about what was here before', () => {
  const ours = (b: Outbox) => [...b.values()][0].ours

  it('is the copy before the change and the one after it', () => {
    const was = rows(item('art', 'Dawn', 1))
    expect(ours(noteChanges(new Map(), was, rows(item('art', 'Dawn', 2))).box)).toEqual(['1', '2'])
    expect(ours(noteChanges(new Map(), was, rows()).box)).toEqual(['1'])
    expect(ours(noteChanges(new Map(), rows(), was).box)).toEqual(['1'])
  })

  it('is the first and the latest of them, when there was no network for a long time', () => {
    const many = Array.from({ length: 100 }, (_, i) => String(i))
    const kept = known(many.slice(0, 60), many.slice(40))!
    expect([kept.length, kept[0], kept[1], kept.at(-1)]).toEqual([24, '0', '77', '99'])
    expect(known(undefined, [])).toBeUndefined()
  })

  /* the first is what the account has, and the last is what is owed */
  it('and one that comes round again is the last, and the first stays the first', () => {
    expect(known(['a', 'b', 'c'], ['c', 'b'])).toEqual(['a', 'c', 'b'])
    expect(known(['a', 'b'], ['b', 'a'])).toEqual(['a', 'b', 'a'])
    expect(known(['a', 'b', 'a'], ['a', 'c'])).toEqual(['a', 'b', 'c'])
    expect(known(['a'], ['a', 'a'])).toEqual(['a'])
    let ours = known(['a', 'b'], ['b', 'a'])
    for (let i = 0; i < 60; i++) ours = known(ours, [`${i}`, `${i + 1}`])
    expect([ours!.length, ours![0], ours!.at(-1)]).toEqual([24, 'a', '60'])
  })

  /* ⚠️ the account may be holding any of them: the first, or one sent whose answer was lost */
  it('is every copy since the account last answered, through edits, a delete and a remake', () => {
    const at = (n: number) => rows(item('art', 'Dawn', n))
    let owed: Outbox = new Map()
    owed = noteChanges(owed, at(1), at(2)).box
    owed = noteChanges(owed, at(2), at(3)).box
    owed = noteChanges(owed, at(3), rows()).box
    owed = noteChanges(owed, rows(), at(4)).box
    expect(ours(owed)).toEqual(['1', '2', '3', '4'])
    expect(ours(readOutbox(packOutbox(owed)))).toEqual(['1', '2', '3', '4'])
  })
})

describe('whether sync pushes this machine’s copy', () => {
  const ask = (p: Partial<Parameters<typeof shouldPush>[0]>) =>
    shouldPush({ theyHaveIt: false, merged: false, same: false, ...p })

  it('pushes what the account does not have', () => {
    expect(ask({})).toBe(true)
  })

  it('leaves an add-only thing the account already has', () => {
    expect(ask({ theyHaveIt: true })).toBe(false)
  })

  it('pushes a merged kind only when ours is different', () => {
    expect(ask({ theyHaveIt: true, merged: true })).toBe(true)
    expect(ask({ theyHaveIt: true, merged: true, same: true })).toBe(false)
  })
})

describe('an outbox written down and read back', () => {
  /* every field away from its default: both ops, several kinds, a name with case and padding */
  const full = box(
    ['drop', 'art', '  Dawn Light '],
    ['put', 'song', 'Tune'],
    ['put', 'wins', 'park'],
    ['drop', 'pet', 'Clawbert'],
  )

  it('comes back exactly', () => {
    const back = readOutbox(packOutbox(full))
    expect([...back.entries()]).toEqual([...full.entries()])
  })

  it('with what it knows of the account, and what it is waiting for', () => {
    const left: Outbox = new Map([
      [
        'art:rex',
        { op: 'drop', kind: 'art', name: 'Rex', ours: ['1', '2'], after: 'art:rex 2' } as const,
      ],
    ])
    expect([...readOutbox(packOutbox(left)).values()]).toEqual([...left.values()])
  })

  it('keys each entry from its own kind and name, not from what it was stored under', () => {
    const back = readOutbox(JSON.stringify([{ op: 'drop', kind: 'art', name: 'DAWN' }]))
    expect([...back.keys()]).toEqual([slotKey('art', 'dawn')])
  })

  it('leaves out anything that is not an op on a named thing', () => {
    const raw = JSON.stringify([
      { op: 'drop', kind: 'art', name: 'Dawn' },
      { op: 'erase', kind: 'art', name: 'Dusk' },
      { op: 'put', kind: '', name: 'Dusk' },
      { op: 'put', kind: 'art', name: '   ' },
      { op: 'put', kind: 'art' },
      null,
      'put art:Dusk',
    ])
    expect(ops(readOutbox(raw))).toEqual(['drop art:Dawn'])
  })

  it('reads nothing from nothing, and from garbage', () => {
    expect(readOutbox(null).size).toBe(0)
    expect(readOutbox('{not json').size).toBe(0)
    expect(readOutbox('{"op":"drop"}').size).toBe(0)
  })
})
