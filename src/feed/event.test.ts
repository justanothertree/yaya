import { describe, expect, it, vi } from 'vitest'
import {
  dayKeyOf,
  eventKey,
  feedSentence,
  groupByDay,
  mergeEvents,
  oneMadePerDay,
  FEED_SCOPES,
  type FeedEvent,
  type FeedKind,
  type FeedScope,
} from './event'
import { previewFeed, toEvent } from './cloud'

/**
 * ⚠️ EVERY KIND, LISTED ONCE. A kind added to `FeedKind` and forgotten here is the failure this
 * file is for — the feed does not crash on one, it draws an empty row, which reads as missing
 * data rather than missing code. The annotation makes the compiler object before the test can.
 */
const KINDS: FeedKind[] = [
  'sitting',
  'circuit_log',
  'rating',
  'snake_score',
  'snake_trophy',
  'comment',
  'made',
  'match',
]

/** a local instant, built from parts so the test never depends on the runner's timezone */
const local = (y: number, mo: number, d: number, h: number, mi: number): string =>
  new Date(y, mo - 1, d, h, mi, 0, 0).toISOString()

const ev = (p: Partial<FeedEvent> & Pick<FeedEvent, 'kind' | 'id' | 'at'>): FeedEvent => ({
  who: 'sam',
  name: 'Sam',
  detail: 'Something',
  score: null,
  ...p,
})

describe('eventKey', () => {
  /**
   * The collision this is actually for: four tables mint their own ids, and a kudos keyed on a
   * bare id would put somebody's words about a workout under somebody else's film.
   */
  it('separates two kinds that share an id', () => {
    const a = eventKey({ kind: 'rating', id: 'same-id' })
    const b = eventKey({ kind: 'circuit_log', id: 'same-id' })
    expect(a).not.toBe(b)
  })

  it('gives one event one key, every time it is asked', () => {
    const e = { kind: 'sitting' as const, id: 'x' }
    expect(eventKey(e)).toBe(eventKey({ ...e }))
  })
})

describe('mergeEvents', () => {
  it('puts the newest first, across sources', () => {
    const old = ev({ kind: 'rating', id: 'r1', at: local(2026, 10, 1, 9, 0) })
    const mid = ev({ kind: 'sitting', id: 's1', at: local(2026, 10, 5, 9, 0) })
    const now = ev({ kind: 'snake_score', id: 'k1', at: local(2026, 10, 9, 9, 0) })
    const got = mergeEvents([old], [now], [mid]).map((e) => e.id)
    expect(got).toEqual(['k1', 's1', 'r1'])
  })

  it('keeps one copy when the same row arrives twice', () => {
    const e = ev({ kind: 'rating', id: 'r1', at: local(2026, 10, 1, 9, 0) })
    expect(mergeEvents([e], [{ ...e }])).toHaveLength(1)
  })

  it('keeps the copy that was passed first', () => {
    const first = ev({ kind: 'rating', id: 'r1', at: local(2026, 10, 1, 9, 0), detail: 'fresh' })
    const second = ev({ kind: 'rating', id: 'r1', at: local(2026, 10, 1, 9, 0), detail: 'stale' })
    expect(mergeEvents([first], [second])[0].detail).toBe('fresh')
  })

  /**
   * ⚠️ THE PROPERTY IS "THE READER SEES THE SAME ORDER", not "the sort is stable". Two events can
   * honestly share an instant — every workout logged on one day is stamped at that day's
   * midnight, because a log has a date and no clock — and if the tie goes to whichever room
   * answered first, the feed reshuffles under somebody's thumb on every refresh. So: same events,
   * sources in a different order, same list.
   */
  it('orders events sharing an instant the same way whatever order the rooms answer in', () => {
    const at = local(2026, 10, 5, 0, 0)
    const a = ev({ kind: 'rating', id: 'r1', at })
    const b = ev({ kind: 'circuit_log', id: 'c1', at })
    const c = ev({ kind: 'snake_score', id: 'k1', at })
    const one = mergeEvents([a], [b], [c]).map(eventKey)
    const two = mergeEvents([c], [a], [b]).map(eventKey)
    const three = mergeEvents([b, c, a]).map(eventKey)
    expect(two).toEqual(one)
    expect(three).toEqual(one)
  })

  it('answers an empty feed with an empty list rather than throwing', () => {
    expect(mergeEvents()).toEqual([])
    expect(mergeEvents([], [])).toEqual([])
  })
})

describe('dayKeyOf / groupByDay', () => {
  /**
   * ⚠️ MEASURED AGAINST THE LOCAL CLOCK, NOT AGAINST A SLICE OF THE STRING. `iso.slice(0, 10)` is
   * right for most of the day and wrong either side of midnight, and wrong here means a sitting
   * you did last night filed under tomorrow. The question is asked the way a person would ask
   * it: two things I did last night are on the same day; one after midnight is not.
   */
  it('puts two events either side of midnight in different days', () => {
    const before = ev({ kind: 'sitting', id: 'a', at: local(2026, 10, 5, 23, 59) })
    const after = ev({ kind: 'sitting', id: 'b', at: local(2026, 10, 6, 0, 1) })
    expect(dayKeyOf(before.at)).not.toBe(dayKeyOf(after.at))
    expect(groupByDay(mergeEvents([before, after]))).toHaveLength(2)
  })

  /**
   * ⚠️ THE TWO TESTS EITHER SIDE OF THIS ONE CANNOT FAIL ON A UTC RUNNER, which is where CI runs.
   * They build their instants from local parts, so where local IS UTC a string slice and a local
   * read agree exactly and the bug is invisible — a test that stops testing precisely in the
   * place nobody watches. This one carries its own offset instead: `01:00+14:00` is the previous
   * day everywhere from UTC-12 to UTC+13, so the slice and the truth disagree on any runner this
   * project will ever see.
   *
   * ⚠️ AND IT IS CHECKED THROUGH `Intl`, WHICH SHARES NO ARITHMETIC WITH THE FUNCTION. `en-CA`
   * formats as YYYY-MM-DD in local time; `dayKeyOf` reaches for getFullYear/getMonth/getDate.
   * Comparing the function against a second copy of its own sum would agree with it, including
   * when it is wrong — CLAUDE.md §2.
   */
  it('reads the local day even when the instant carries a far-away offset', () => {
    const iso = '2026-10-06T01:00:00+14:00'
    const viaIntl = new Date(iso).toLocaleDateString('en-CA')
    expect(dayKeyOf(iso)).toBe(viaIntl)
    expect(dayKeyOf(iso)).not.toBe(iso.slice(0, 10))
  })

  it('keeps a whole local day in one bucket, late evening included', () => {
    const morning = ev({ kind: 'sitting', id: 'a', at: local(2026, 10, 5, 7, 15) })
    const night = ev({ kind: 'rating', id: 'b', at: local(2026, 10, 5, 23, 45) })
    const days = groupByDay(mergeEvents([morning, night]))
    expect(days).toHaveLength(1)
    expect(days[0][1]).toHaveLength(2)
  })

  it('hands back days newest first, and each day newest first', () => {
    const d5a = ev({ kind: 'rating', id: 'a', at: local(2026, 10, 5, 8, 0) })
    const d5b = ev({ kind: 'rating', id: 'b', at: local(2026, 10, 5, 20, 0) })
    const d6 = ev({ kind: 'rating', id: 'c', at: local(2026, 10, 6, 8, 0) })
    const days = groupByDay(mergeEvents([d5a, d6, d5b]))
    expect(days.map(([k]) => k)).toEqual([dayKeyOf(d6.at), dayKeyOf(d5a.at)])
    expect(days[1][1].map((e) => e.id)).toEqual(['b', 'a'])
  })
})

/**
 * A workout is a DAY, not an instant.
 *
 * ⚠️ THE SERVER SENDS ONE AS AN INSTANT ANYWAY. `circuit_logs.date` is the local calendar day the
 * person logged against (todayISO), and `get_member_activity` hands it over as
 * `l.date::timestamptz` — that date's midnight in the database's zone, which is UTC:
 * `2026-12-01T00:00:00+00:00`. Read as an instant in New York that is 7pm on 30 November, so a
 * workout done this morning sat under "Yesterday" with an invented "7:00 PM" beside it.
 *
 * Every expectation is the date the person logged, written as a literal — never derived from the
 * function that files it.
 */
describe('a workout lands on the day it was logged', () => {
  const ROW = {
    kind: 'circuit_log',
    id: 'l1',
    who: 'sam',
    name: 'Sam',
    at: '2026-12-01T00:00:00+00:00',
    detail: null,
    score: 10,
  }

  it("files this morning's workout under today, west of UTC, apart from last night", () => {
    vi.stubEnv('TZ', 'America/New_York')
    try {
      const log = toEvent(ROW)!
      /* 01:00 UTC on the 1st is 8pm on 30 November in New York: last night, a real instant */
      const eve = ev({ kind: 'sitting', id: 's1', at: '2026-12-01T01:00:00Z' })
      const days = groupByDay(mergeEvents([log, eve]))
      expect(days.map(([k, rows]) => [k, rows.map((e) => e.id)])).toEqual([
        ['2026-12-01', ['l1']],
        ['2026-11-30', ['s1']],
      ])
    } finally {
      vi.unstubAllEnvs()
    }
  })

  /* ⚠️ A ROW THAT ARRIVES, that is. East of UTC the server holds a workout back until its UTC
     midnight has passed (feed_recent keeps `at < now`), so in Sydney this morning's workout is
     missing until 11am — a server gap no client can reach, named in the PR rather than covered
     here. What this asks is that a row which does arrive is filed on its logged day. */
  it('is the logged day in every zone, for a row that arrives', () => {
    for (const tz of [
      'Pacific/Honolulu',
      'America/Los_Angeles',
      'America/New_York',
      'UTC',
      'Europe/Berlin',
      'Asia/Kolkata',
      'Pacific/Auckland',
      'Pacific/Kiritimati',
    ]) {
      vi.stubEnv('TZ', tz)
      try {
        const log = toEvent(ROW)!
        /* asked through Intl, which shares no arithmetic with dayKeyOf or the fix */
        expect(new Date(log.at).toLocaleDateString('en-CA'), tz).toBe('2026-12-01')
        expect(dayKeyOf(log.at), tz).toBe('2026-12-01')
      } finally {
        vi.unstubAllEnvs()
      }
    }
  })

  /* found in review: the logger's day can be ahead of the reader's. A friend in London logs a
     7am workout against Tue 1 Dec while it is still 11pm on Mon 30 Nov in California, and the
     row has already arrived. Filed at 1 Dec's local midnight it was in the reader's future, and
     the newest-first feed opened with a "Tue, Dec 1" heading above Today. */
  it('never files a workout in the reader’s future', () => {
    vi.stubEnv('TZ', 'America/Los_Angeles')
    try {
      const now = Date.parse('2026-12-01T07:00:00Z') /* 11pm on 30 Nov in California */
      const log = toEvent(ROW, now)!
      expect(Date.parse(log.at)).toBeLessThanOrEqual(now)
      expect(new Date(log.at).toLocaleDateString('en-CA')).toBe('2026-11-30')
      /* and a workout for a day already begun here is still that day */
      const later = Date.parse('2026-12-01T20:00:00Z')
      expect(new Date(toEvent(ROW, later)!.at).toLocaleDateString('en-CA')).toBe('2026-12-01')
    } finally {
      vi.unstubAllEnvs()
    }
  })

  it('leaves every other kind at the instant the server sent', () => {
    vi.stubEnv('TZ', 'America/New_York')
    try {
      for (const kind of KINDS.filter((k) => k !== 'circuit_log' && k !== 'match')) {
        const e = toEvent({ ...ROW, kind, on: 'lab', detail: kind === 'made' ? 'art' : 'x' })
        expect(e?.at, kind).toBe('2026-12-01T00:00:00+00:00')
      }
    } finally {
      vi.unstubAllEnvs()
    }
  })
})

describe('feedSentence', () => {
  it('writes a sentence for every kind', () => {
    for (const kind of KINDS) {
      const line = feedSentence(ev({ kind, id: 'x', at: local(2026, 10, 5, 9, 0), score: 12 }))
      expect(line.length, kind).toBeGreaterThan(0)
      /* the raw token is a column value, never something to show somebody */
      expect(line, kind).not.toContain(kind)
    }
  })

  /** a sitting's duration is most of what it says, so the sentence has to carry it */
  it('says how long a sitting was', () => {
    const line = feedSentence(
      ev({
        kind: 'sitting',
        id: 's',
        at: local(2026, 10, 5, 9, 0),
        until: local(2026, 10, 5, 10, 30),
        detail: 'Guitar',
      }),
    )
    expect(line).toContain('Guitar')
    expect(line).toContain('1h 30m')
  })

  it('says the amount when the activity counted something', () => {
    const line = feedSentence(
      ev({
        kind: 'sitting',
        id: 's',
        at: local(2026, 10, 5, 9, 0),
        until: local(2026, 10, 5, 9, 30),
        detail: 'Reading',
        amount: 40,
        metric: 'pages',
      }),
    )
    expect(line).toContain('40 pages')
  })

  /**
   * An open sitting has no end — the chronicle refuses to hand one to a friend at all, and this
   * says so rather than rendering "NaN" if one ever reaches the feed by another road.
   */
  it('still writes a sentence for a sitting with no end', () => {
    const line = feedSentence(
      ev({ kind: 'sitting', id: 's', at: local(2026, 10, 5, 9, 0), detail: 'Walk' }),
    )
    expect(line).toContain('Walk')
    expect(line).not.toMatch(/NaN|Invalid/)
  })
})

/**
 * The scope strip.
 *
 * ⚠️ THE ORDER IS THE FEATURE, not presentation. `FeedRoom` starts on `you_and_friends` and the
 * server defaults to it too, so "the narrow one is first" is the statement that the quieter room
 * is the one you land in. Reversing the array would move everybody into a feed of the whole site
 * without a single line of the component changing, which is the kind of thing that wants a test
 * rather than a convention.
 */
describe('feed scopes', () => {
  it('offers exactly the two the server accepts', () => {
    expect(FEED_SCOPES.map((s) => s.id)).toEqual(['you_and_friends', 'all_members'])
  })

  it('puts the narrower one first, because that is the one people land in', () => {
    expect(FEED_SCOPES[0].id).toBe('you_and_friends')
  })

  it('names each one in words, never by its database value', () => {
    for (const s of FEED_SCOPES) {
      expect(s.label.trim()).not.toBe('')
      expect(s.label).not.toBe(s.id)
    }
  })

  it('has no duplicate ids, so a tab cannot shadow another', () => {
    const ids: FeedScope[] = FEED_SCOPES.map((s) => s.id)
    expect(new Set(ids).size).toBe(ids.length)
  })
})

/**
 * Comments and things made — docs/applied/2026-11-14-feed-made-and-comments.DRAFT.sql, not applied yet.
 * The server sends where a comment was left and on whose; the words are written here, once.
 */
describe('a comment and a thing made, in words', () => {
  const at = local(2026, 11, 14, 9, 0)
  const comment = (p: Partial<FeedEvent>) =>
    feedSentence(ev({ kind: 'comment', id: 'c', at, detail: 'Nice one', ...p }))

  it('says where a comment was left, on whose, and quotes the preview', () => {
    expect(comment({ on: 'workout', about: 'Marlow' })).toBe(
      "Commented on Marlow's workout: “Nice one”",
    )
    expect(comment({ on: 'guestbook', about: 'Quill', aboutWho: 'quill' })).toBe(
      "Signed Quill's guestbook: “Nice one”",
    )
  })

  it('says "your" when the workout or the guestbook is yours', () => {
    expect(comment({ on: 'workout', about: 'You', aboutMine: true })).toBe(
      'Commented on your workout: “Nice one”',
    )
    expect(comment({ on: 'guestbook', about: 'Sam', aboutMine: true })).toMatch(
      /^Signed your guestbook/,
    )
  })

  it("names a Lab toy from the Lab's own list, and by its id when the list is older", () => {
    expect(comment({ on: 'lab', about: 'fluid' })).toBe('Left a note on Fluid: “Nice one”')
    expect(comment({ on: 'lab', about: 'a-toy-from-next-week' })).toMatch(
      /^Left a note on a-toy-from-next-week/,
    )
  })

  /**
   * ⚠️ A LAB NOTE CAN CARRY A RECORDED RESULT, AND IT ARRIVES AS A MARKER IN THE WORDS. The card is
   * the comment's last line (lab/recorded.ts), and `feed_preview` joins lines with a space — so
   * the preview below is exactly what the server sends for "Great game" + a Bowling card. It was
   * quoted whole: "⟦recorded bowling⟧" on everybody's Feed.
   */
  it('takes a recorded result out of a Lab note, and says it was recorded', () => {
    const lab = (detail: string) => comment({ on: 'lab', about: 'bowling', detail })
    expect(lab('Great game ⟦recorded bowling⟧ Bowling: 212 pins')).toBe(
      'Left a note on Bowling: “Great game” · 🏆 Bowling: 212 pins · recorded',
    )
    // a card with no words is the result alone, never an empty quote
    expect(lab('⟦recorded bowling⟧ Bowling: 212 pins')).toBe(
      'Left a note on Bowling · 🏆 Bowling: 212 pins · recorded',
    )
    // a card the 80-character cut went through is dropped, and the words before it stay
    expect(
      lab('I spent the whole evening on this one, and I finally got over 200!! ⟦recorded b…'),
    ).toBe(
      'Left a note on Bowling: “I spent the whole evening on this one, and I finally got over 200!!”',
    )
  })

  it('leaves a workout or guestbook comment as it was written, marker or not', () => {
    /* those bodies are never scrubbed, so a bracket there is somebody's own words */
    expect(comment({ on: 'workout', about: 'Marlow', detail: '⟦recorded bowling⟧ hi' })).toBe(
      "Commented on Marlow's workout: “⟦recorded bowling⟧ hi”",
    )
    expect(comment({ on: 'guestbook', about: 'Quill', detail: '⟦recorded bowling⟧ hi' })).toBe(
      "Signed Quill's guestbook: “⟦recorded bowling⟧ hi”",
    )
  })

  it('says what was made and whose page it went on', () => {
    const made = (detail: string, mine = false) =>
      feedSentence(ev({ kind: 'made', id: 'm', at, detail, mine }))
    expect(made('art')).toBe('Put a drawing on their page')
    expect(made('song', true)).toBe('Put a song on your page')
    expect(made('pet')).toBe('Put a pet on their page')
    expect(made('looks')).toBe('Put a look on their page')
  })
})

/**
 * One "made" row per person, per kind, per day: Evan's cap of 14 Nov 2026 on step 3.
 *
 * ⚠️ WRITTEN FROM WHAT HAPPENED, NOT FROM THE FUNCTION'S SUM: three drawings went up, so the row
 * says three, and it is the last of them, because that is the one somebody would find on the
 * page. Each expectation is a sentence a reader would see, or the id of the row they would see.
 */
describe('one thing made per person, kind and day', () => {
  const made = (id: string, at: string, p: Partial<FeedEvent> = {}) =>
    ev({ kind: 'made', id, at, detail: 'art', ...p })

  it('folds three drawings put up on one day into the newest, which says three', () => {
    const rows = oneMadePerDay(
      mergeEvents([
        made('m1', local(2026, 11, 14, 9, 0)),
        made('m2', local(2026, 11, 14, 13, 0)),
        made('m3', local(2026, 11, 14, 21, 30)),
      ]),
    )
    expect(rows.map((e) => e.id)).toEqual(['m3'])
    expect(feedSentence(rows[0])).toBe('Put 3 drawings on their page')
  })

  it('says one thing in the singular, and counts nothing', () => {
    const rows = oneMadePerDay([made('m1', local(2026, 11, 14, 9, 0))])
    expect(rows[0].count).toBeUndefined()
    expect(feedSentence(rows[0])).toBe('Put a drawing on their page')
  })

  it('keeps a row for each kind of thing and for each person', () => {
    const at = local(2026, 11, 14, 9, 0)
    const rows = oneMadePerDay([
      made('a', at),
      made('b', at, { detail: 'song' }),
      made('c', at, { who: 'quill', name: 'Quill' }),
    ])
    expect(rows.map((e) => [e.id, feedSentence(e)])).toEqual([
      ['a', 'Put a drawing on their page'],
      ['b', 'Put a song on their page'],
      ['c', 'Put a drawing on their page'],
    ])
  })

  it('starts again after midnight', () => {
    const rows = oneMadePerDay(
      mergeEvents([
        made('late', local(2026, 11, 14, 23, 50)),
        made('early', local(2026, 11, 15, 0, 10)),
      ]),
    )
    expect(rows.map((e) => e.id)).toEqual(['early', 'late'])
  })

  /**
   * ⚠️ THE DAY IS THE READER'S, which is the reason this lives in the client at all. On a UTC
   * runner local and UTC days agree and this could not fail, so it is asked in New York: 6pm and
   * 9pm on the 14th there are the 14th and the 15th in UTC. The premise is checked with a string
   * slice, which shares no arithmetic with `dayKeyOf`.
   */
  it("counts the reader's own day, not the server's", () => {
    vi.stubEnv('TZ', 'America/New_York')
    try {
      const evening = local(2026, 11, 14, 18, 0)
      const night = local(2026, 11, 14, 21, 0)
      expect(evening.slice(0, 10)).not.toBe(night.slice(0, 10))
      const rows = oneMadePerDay(mergeEvents([made('a', evening), made('b', night)]))
      expect(rows.map((e) => [e.id, e.count])).toEqual([['b', 2]])
    } finally {
      vi.unstubAllEnvs()
    }
  })

  it('leaves every other kind where it was', () => {
    const rows = oneMadePerDay(
      mergeEvents([
        made('m1', local(2026, 11, 14, 9, 0)),
        ev({ kind: 'comment', id: 'c1', at: local(2026, 11, 14, 10, 0), on: 'lab' }),
        made('m2', local(2026, 11, 14, 11, 0)),
        ev({ kind: 'rating', id: 'r1', at: local(2026, 11, 14, 12, 0) }),
      ]),
    )
    expect(rows.map((e) => e.id)).toEqual(['r1', 'm2', 'c1'])
  })

  it('names every kind in the plural', () => {
    const at = local(2026, 11, 14, 9, 0)
    const many = (detail: string, mine = false) =>
      feedSentence(ev({ kind: 'made', id: 'm', at, detail, mine, count: 2 }))
    expect(many('song', true)).toBe('Put 2 songs on your page')
    expect(many('art')).toBe('Put 2 drawings on their page')
    expect(many('pet')).toBe('Put 2 pets on their page')
    expect(many('looks')).toBe('Put 2 looks on their page')
  })
})

/**
 * A finished match, as the server's row arrives and as the line reads (step 3 of the matches
 * plan). The row is the one `feed_recent` builds in docs/applied/2026-11-16-feed-finished-matches.DRAFT.sql,
 * every field something other than its default, so a field the reader drops shows up as a failure.
 */
describe('a finished match', () => {
  const at = local(2026, 11, 16, 9, 0)
  const ROW = {
    kind: 'match',
    id: '10000000-0000-4000-8000-000000000002',
    who: 'seedfriend',
    name: 'Bo',
    at,
    detail: 'reversi',
    score: null,
    outcome: 'won',
    how: 'resigned',
    result: '24–12',
    other: 'Ann',
    other_who: 'seedowner',
    other_mine: true,
    mine: true,
  }

  it('keeps every field the server sends', () => {
    expect(toEvent(ROW)).toMatchObject({
      kind: 'match',
      id: ROW.id,
      who: 'seedfriend',
      name: 'Bo',
      at,
      detail: 'reversi',
      outcome: 'won',
      how: 'resigned',
      result: '24–12',
      other: 'Ann',
      otherWho: 'seedowner',
      otherMine: true,
      mine: true,
    })
  })

  it('drops a row with no toy or an ending it has no words for, rather than guessing', () => {
    expect(toEvent({ ...ROW, detail: null })).toBeNull()
    expect(toEvent({ ...ROW, outcome: 'lost' })).toBeNull()
    expect(toEvent({ ...ROW, outcome: undefined })).toBeNull()
  })

  it("reads a row whose other player is not this reader's to know as nobody named", () => {
    const e = toEvent({ ...ROW, other: null, other_who: null, other_mine: false })!
    expect([e.other, e.otherWho, e.otherMine]).toEqual([null, null, false])
    expect(feedSentence(e)).toBe('Beat a friend at Reversi · 24–12, by resignation')
  })

  it('says who it was against, at what, and how it ended', () => {
    const line = (p: Partial<FeedEvent>) =>
      feedSentence(ev({ kind: 'match', id: 'm', at, detail: 'chess', outcome: 'won', ...p }))
    expect(line({ other: 'Quill', how: 'played' })).toBe('Beat Quill at Chess')
    expect(line({ other: 'Quill', otherMine: true })).toBe('Beat you at Chess')
    expect(line({ other: 'Quill', how: 'timeout' })).toBe('Beat Quill at Chess · on time')
    expect(line({ outcome: 'drew', other: 'Quill', result: '32–32' })).toBe(
      'Drew with Quill at Chess · 32–32',
    )
    expect(line({ outcome: 'together', other: 'Marlow', detail: 'pool' })).toBe(
      'Beat the computer with Marlow at Pool',
    )
    expect(line({ detail: 'a-game-from-next-week' })).toBe('Beat a friend at a-game-from-next-week')
  })

  it('is in the workbench feed in every shape the room draws', () => {
    const rows = previewFeed('all_members').filter((e) => e.kind === 'match')
    expect(new Set(rows.map((e) => e.outcome))).toEqual(new Set(['won', 'drew', 'together']))
    expect(rows.some((e) => e.otherMine)).toBe(true)
    expect(rows.some((e) => e.other == null)).toBe(true)
  })
})
