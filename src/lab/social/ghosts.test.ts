import { describe, expect, it } from 'vitest'
import {
  ANSWER_MS,
  MAX_CALL_GHOSTS,
  answerAsk,
  answerDue,
  ghostNews,
  newBook,
  noNews,
  offerMine,
  prune,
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

  it('keeps a friend in their colour while others come and go, and gives a newcomer the lowest free', () => {
    /* the colour is the only thing tying a name in the legend to a bike on the canvas */
    const colours = (b: ReturnType<typeof newBook<string>>) => b.theirs.map((g) => [g.id, g.colour])
    let book = newBook<string>()
    book = receiveRun(book, 'ann', 'Ann', run({ run: 'ok', frames: 3000 }), 'trials', codec)
    book = receiveRun(book, 'bo', 'Bo', run({ run: 'ok', frames: 3100 }), 'trials', codec)
    expect(colours(book)).toEqual([
      ['ann', 0],
      ['bo', 1],
    ])
    /* Ann leaves the call; Bo, now the only one held, gets faster: Bo is still Bo's colour */
    book = prune(book, new Set(['bo']))
    book = receiveRun(book, 'bo', 'Bo', run({ run: 'ok', frames: 2900 }), 'trials', codec)
    expect(colours(book)).toEqual([['bo', 1]])
    /* and Cy, arriving, takes the colour Ann left */
    book = receiveRun(book, 'cy', 'Cy', run({ run: 'ok', frames: 3200 }), 'trials', codec)
    expect(colours(book)).toEqual([
      ['bo', 1],
      ['cy', 0],
    ])
  })

  it('a finish that goes out answers whoever was waiting: no second run inside ANSWER_MS', () => {
    const { book } = offerMine(newBook<string>(), 2470, 'ok', 0)
    /* an ask answered at once, and one more owing a trailing answer at ANSWER_MS */
    const owed = answerAsk(answerAsk(book, 2500).book, 3000)
    expect([owed.send, owed.wake]).toEqual([false, 2500 + ANSWER_MS])
    /* a faster finish goes out first: that run is the answer, and nothing is owed any more */
    const faster = offerMine(owed.book, 2400, 'ok', 3500)
    expect(faster.send).toBe(true)
    expect(answerDue(faster.book, 2500 + ANSWER_MS).send).toBe(false)
    /* the next ask inside ANSWER_MS of that finish waits for its own trailing answer */
    expect(answerAsk(faster.book, 3600).wake).toBe(3500 + ANSWER_MS)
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
    /* nobody there and nothing said yet is nothing to say, never an empty sentence */
    expect(ghostNews(noNews, [], time)).toEqual({ news: noNews, said: null })
    const first = ghostNews(noNews, [josh], time)
    expect(first.said).toBe("Josh's best run this call, 0:41.20, rides with you as a ghost.")
    /* the same list again — a re-render, a ghost redrawn — says nothing */
    expect(ghostNews(first.news, [josh], time)).toEqual({ news: first.news, said: null })
    /* Ann arrives: only Ann is told, whatever order the legend puts them in */
    const second = ghostNews(first.news, [ann, josh], time)
    expect(second.said).toBe("Ann's best run this call, 0:40.00, rides with you as a ghost.")
    /* Josh gets faster: his new time is told, Ann's is not repeated */
    const third = ghostNews(second.news, [{ ...josh, frames: 2310 }, ann], time)
    expect(third.said).toBe("Josh's best run this call, 0:38.50, rides with you as a ghost.")
    expect(ghostNews(third.news, [{ ...josh, frames: 2310 }, ann], time).said).toBe(null)
  })
  it('two runs arriving at once are one announcement, both named', () => {
    expect(ghostNews(noNews, [ann, josh], time).said).toBe(
      "Ann's best run this call, 0:40.00, rides with you as a ghost. Josh's best run this call, 0:41.20, rides with you as a ghost.",
    )
  })
  /*
   * ⚠️ A STATUS REGION IS READ LONG AFTER IT IS ANNOUNCED — a screen reader's cursor finds it in the
   * page — so a sentence left standing is a claim. On 77256a28 the region went on saying "Josh's
   * best run this call … rides with you as a ghost" after the legend had gone, in all four ways a
   * ghost stops being drawn: a stranger joining (the gate shut), sharing off, Josh leaving, the
   * call ending. Each of those reaches ghostNews as a list without him.
   */
  it('takes back a sentence about a friend no longer drawn, and says nothing when they come back', () => {
    const told = ghostNews(noNews, [josh], time)
    const gone = ghostNews(told.news, [], time)
    expect(gone.said).toBe('')
    /* the same run drawn again — the gate open again — is not news: the region stays empty */
    const back = ghostNews(gone.news, [josh], time)
    expect(back.said).toBe(null)
    /* and with nothing left to take back, going again says nothing at all */
    expect(ghostNews(back.news, [], time).said).toBe(null)
    /* back faster is news */
    expect(ghostNews(gone.news, [{ ...josh, frames: 2310 }], time).said).toBe(
      "Josh's best run this call, 0:38.50, rides with you as a ghost.",
    )
  })
  it('takes back a sentence naming two when either goes, and keeps one naming only who stayed', () => {
    const both = ghostNews(noNews, [ann, josh], time)
    expect(ghostNews(both.news, [ann], time).said).toBe('')
    expect(ghostNews(both.news, [josh], time).said).toBe('')
    /* Josh told first, then Ann: the region says Ann alone, so Josh going leaves it true */
    const annLast = ghostNews(ghostNews(noNews, [josh], time).news, [ann, josh], time)
    expect(annLast.said).toBe("Ann's best run this call, 0:40.00, rides with you as a ghost.")
    expect(ghostNews(annLast.news, [ann], time).said).toBe(null)
    expect(ghostNews(annLast.news, [josh], time).said).toBe('')
  })
})
