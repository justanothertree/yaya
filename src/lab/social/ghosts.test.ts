import { describe, expect, it } from 'vitest'
import {
  ANSWER_MS,
  MAX_CALL_GHOSTS,
  answerAsk,
  answerDue,
  ghostNews,
  newBook,
  offerMine,
  readGhostWire,
  receiveRun,
  type GhostCodec,
  type GhostWire,
} from './ghosts'

/*
 * The book's edges that a call of two cannot reach: what the wire reader refuses, a full call, a
 * codec that refuses, and an ask with nothing to answer. useCallGhosts.hook.test.ts asks the rest on
 * mounted pages.
 */
const run = (over: Partial<Extract<GhostWire, { act: 'run' }>> = {}) =>
  ({
    act: 'run',
    toy: 'trials',
    v: 1,
    course: 'quarry',
    frames: 2470,
    every: 3,
    run: 'AAAA',
    ...over,
  }) as Extract<GhostWire, { act: 'run' }>
/** a codec that believes a run of 'ok' and nothing else */
const codec: GhostCodec<string> = {
  course: 'quarry',
  every: 3,
  read: (text, frames) => (text === 'ok' ? `ghost of ${frames}` : null),
}

describe('a ghost message off the call', () => {
  it('is read only in the two shapes this build sends', () => {
    expect(readGhostWire({ act: 'ask', toy: 'trials', v: 1 })).toEqual({
      act: 'ask',
      toy: 'trials',
      v: 1,
    })
    expect(readGhostWire({ ...run(), extra: 'dropped' })).toEqual(run())
    for (const bad of [
      null,
      'ask',
      42,
      [],
      { act: 'ask', toy: 'trials' },
      { act: 'ask', toy: 'trials', v: 2 },
      { act: 'ask', toy: 'Trials!', v: 1 },
      { act: 'boo', toy: 'trials', v: 1 },
      { ...run(), course: 7 },
      { ...run(), run: ['A'] },
      { ...run(), frames: 2470.5 },
      { ...run(), frames: '2470' },
      { ...run(), every: null },
    ])
      expect([bad, readGhostWire(bad)]).toEqual([bad, null])
  })
})

describe('the book', () => {
  it('holds eleven friends at most, while a friend already held may still get faster', () => {
    let book = newBook<string>()
    for (let k = 0; k < MAX_CALL_GHOSTS + 1; k++)
      book = receiveRun(
        book,
        `f${k}`,
        `F${k}`,
        run({ run: 'ok', frames: 3000 + k }),
        'trials',
        codec,
      )
    expect(book.theirs.map((g) => g.id)).toEqual(
      Array.from({ length: MAX_CALL_GHOSTS }, (_, k) => `f${k}`),
    )
    book = receiveRun(book, 'f3', 'F3', run({ run: 'ok', frames: 100 }), 'trials', codec)
    expect(book.theirs.find((g) => g.id === 'f3')).toMatchObject({ frames: 100, colour: 3 })
  })

  it("holds only this toy's runs on this course, whatever the caller already checked", () => {
    const none = newBook<string>()
    /* the hook filters the toy before it asks; the book must not lean on that */
    expect(
      receiveRun(none, 'josh', 'Josh', run({ run: 'ok', toy: 'timetrial' }), 'trials', codec),
    ).toBe(none)
    expect(
      receiveRun(none, 'josh', 'Josh', run({ run: 'ok', course: 'canyon' }), 'trials', codec),
    ).toBe(none)
    expect(
      receiveRun(none, 'josh', 'Josh', run({ run: 'ok' }), 'trials', codec).theirs,
    ).toHaveLength(1)
  })

  it('keeps nothing the codec refuses, and cuts a long name to forty characters', () => {
    const none = newBook<string>()
    expect(receiveRun(none, 'josh', 'Josh', run({ run: 'no' }), 'trials', codec)).toBe(none)
    const long = 'J'.repeat(55)
    expect(
      receiveRun(none, 'josh', long, run({ run: 'ok' }), 'trials', codec).theirs[0],
    ).toMatchObject({ name: 'J'.repeat(40), ghost: 'ghost of 2470' })
  })

  it('answers no ask without a run of its own, and nothing is due without one', () => {
    const none = newBook<string>()
    expect(answerAsk(none, 0)).toEqual({ book: none, send: false, wake: null })
    expect(answerDue({ ...none, due: 5 }, 10).send).toBe(false)
    /* with one: at once, then once more ANSWER_MS after, however many ask between */
    const { book } = offerMine(none, 2470, 'ok', 0)
    const a = answerAsk(book, 100)
    expect([a.send, a.wake]).toEqual([false, ANSWER_MS])
    const b = answerAsk(a.book, 900)
    expect([b.send, b.wake, b.book]).toEqual([false, ANSWER_MS, a.book])
    expect(answerDue(b.book, ANSWER_MS - 1).send).toBe(false)
    expect(answerDue(b.book, ANSWER_MS).send).toBe(true)
  })
})

describe('what a screen reader is told (ghostNews)', () => {
  /* trials.ts's clock, written out here so the test does not borrow the code's own sum */
  const time = (frames: number) => `0:${(frames / 60).toFixed(2).padStart(5, '0')}`
  const josh = { id: 'josh', name: 'Josh', frames: 2472 }
  const ann = { id: 'ann', name: 'Ann', frames: 2400 }
  it("tells each friend's run once, and again only when that friend beats it", () => {
    const first = ghostNews(new Set(), [josh], time)
    expect(first.said).toBe("Josh's best run this call, 0:41.20, rides with you as a ghost.")
    /* the same list again — a re-render, a ghost redrawn — says nothing */
    expect(ghostNews(first.told, [josh], time)).toEqual({ told: first.told, said: null })
    /* Ann arrives: only Ann is told, whatever order the legend puts them in */
    const second = ghostNews(first.told, [ann, josh], time)
    expect(second.said).toBe("Ann's best run this call, 0:40.00, rides with you as a ghost.")
    /* Josh gets faster: his new time is told, Ann's is not repeated */
    const third = ghostNews(second.told, [{ ...josh, frames: 2310 }, ann], time)
    expect(third.said).toBe("Josh's best run this call, 0:38.50, rides with you as a ghost.")
    expect(ghostNews(third.told, [{ ...josh, frames: 2310 }, ann], time).said).toBe(null)
    /* nobody there is nothing to say, never an empty sentence */
    expect(ghostNews(third.told, [], time).said).toBe(null)
  })
  it('two runs arriving at once are one announcement, both named', () => {
    expect(ghostNews(new Set(), [ann, josh], time).said).toBe(
      "Ann's best run this call, 0:40.00, rides with you as a ghost. Josh's best run this call, 0:41.20, rides with you as a ghost.",
    )
  })
})
