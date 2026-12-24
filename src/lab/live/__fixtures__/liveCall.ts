/**
 * The live tables' cast and rules, and the call between their tabs, in memory: what chairs.test.ts
 * plays whole tables over with chairs.ts's pure functions, and what the hook tests
 * (useLiveTable.hook.test.ts) seat their tabs with. Tests only.
 *
 * Lifted out of chairs.test.ts rather than copied, so the cast, the toys' rules and the rule of
 * delivery (everything goes to everybody alive on the call but its sender, in the order sent) are
 * written once for both. `table()` is the network of VALUES chairs.test.ts asks; a mounted hook
 * holds its own state, so it needs a network of LISTENERS instead, which is `partyCall` (in
 * liveCall.party.ts, since it needs React and this file must not).
 */
import { PACE_MS, act, captainOf, openChairs, present, receive, seatedHumans } from '../chairs'
import type { Ask, Chairs, Live, LiveRules } from '../chairs'

/*
 * The plan's cast, with the dev call's ids: Bo …0001 < Ann …0002 < Cy …0003 < Dee …0004 < Eve
 * …0005. Nobody sits in id order and nobody opens the toy in it, so no expectation here can pass
 * by sorting.
 */
export const BO = '00000000-0000-0000-0000-000000000001'
export const ANN = '00000000-0000-0000-0000-000000000002'
export const CY = '00000000-0000-0000-0000-000000000003'
export const DEE = '00000000-0000-0000-0000-000000000004'
export const EVE = '00000000-0000-0000-0000-000000000005'

export type Opts = { target: 200 | 300 | 500 }
export type Result = { won: 0 | 1; score: [number, number] }
export const readOpts = (x: unknown): Opts | null => {
  const o = x as Partial<Opts> | null
  return o && typeof o === 'object' && [200, 300, 500].includes(o.target as number)
    ? { target: o.target as Opts['target'] }
    : null
}
export const readResult = (x: unknown): Result | null => {
  const r = x as Partial<Result> | null
  return r &&
    typeof r === 'object' &&
    (r.won === 0 || r.won === 1) &&
    Array.isArray(r.score) &&
    r.score.length === 2 &&
    r.score.every((n) => Number.isInteger(n))
    ? { won: r.won, score: [r.score[0], r.score[1]] }
    : null
}
/* a card game for four, as Spades will be: a computer in a chair, and a watcher may take a
   computer's cards over mid-hand */
export const cards: LiveRules<Opts> = {
  sub: 'cards',
  n: 4,
  modes: ['versus', 'together'],
  levels: ['easy', 'fair', 'hard'],
  readOpts,
  fresh: { target: 300 },
  canStart: (c) =>
    c.chairs.filter((ch) => ch.id !== null || ch.cpu !== null).length >= 2
      ? null
      : 'Cards needs two players: take a chair, or add a computer.',
  takeMidRound: true,
  readResult,
}
/* the same table where nobody takes a chair mid-round, as Stackfall */
export const race: LiveRules<Opts> = { ...cards, sub: 'race', takeMidRound: false }
/* two chairs, one side and no computer, as Night crossing */
export const boat: LiveRules<Opts> = {
  ...cards,
  sub: 'boat',
  n: 2,
  modes: ['together'],
  levels: null,
  takeMidRound: false,
  canStart: (c) => (seatedHumans(c).length === 2 ? null : 'Boat needs a pilot and a keeper.'),
}

export type Sent = { from: string; body: Live }

/**
 * Several people on one toy and one call, and the wire between them: room.test.ts's network, with
 * a call roster beside who is on the toy, and a clock the host's pacing reads.
 */
export function table<O>(rules: LiveRules<O>, ids: string[], onCall: string[] = ids) {
  const tabs = new Map<string, Chairs<O>>()
  const wire: Sent[] = []
  /** everything anybody ever sent, in order */
  const log: Sent[] = []
  let now = 0
  let call = [...onCall]
  const send = (from: string, out: Live[]) => {
    for (const body of out) {
      wire.push({ from, body })
      log.push({ from, body })
    }
  }
  const set = (id: string, s: { table: Chairs<O>; out: Live[] }) => {
    tabs.set(id, s.table)
    send(id, s.out)
  }
  const t = {
    tabs,
    wire,
    log,
    get: (id: string) => tabs.get(id)!,
    now: () => now,
    open(id: string) {
      set(id, openChairs(rules, id))
    },
    /** who is on the call */
    call(ids: string[]) {
      call = [...ids]
    },
    /** everybody in `here` whose toy is open sees everybody in `here` on it */
    see(here: string[] = [...tabs.keys()]) {
      for (const id of here) if (tabs.has(id)) t.look(id, here)
    },
    /** one tab sees `here` on the toy */
    look(id: string, here: string[]) {
      set(id, present(t.get(id), here, call, now))
    },
    /** the clock, for everybody in `alive`: each sees who they saw */
    tick(alive: string[] = [...tabs.keys()]) {
      for (const id of alive) set(id, present(t.get(id), t.get(id).present, call, now))
    },
    /** deliver everything queued, to everyone alive but its sender, until the wire is quiet */
    flush(alive: string[] = [...tabs.keys()]) {
      for (let guard = 0; wire.length && guard < 5000; guard++) {
        const { from, body } = wire.shift()!
        for (const id of alive)
          if (id !== from && tabs.has(id)) set(id, receive(rules, t.get(id), from, body, now))
      }
    },
    /** a second on: everything delivered, anything held sent and delivered */
    settle(alive?: string[]) {
      t.flush(alive)
      now += PACE_MS
      t.tick(alive)
      t.flush(alive)
    },
    do(id: string, a: Ask<O>) {
      set(id, act(rules, t.get(id), a, now))
    },
    later(ms: number) {
      now += ms
    },
    /** every tab in `ids` holds the same table, and works out the same captain from it */
    agree(ids: string[] = [...tabs.keys()]) {
      const of = (id: string) => {
        const c = t.get(id)
        return JSON.stringify([
          c.seq,
          c.chairs,
          c.mode,
          c.opts,
          c.code,
          c.knew,
          c.round,
          captainOf(c),
        ])
      }
      return ids.every((id) => of(id) === of(ids[0]))
    },
    /** who sits where, as one tab holds it */
    who: (id: string) => t.get(id).chairs.map((ch) => ch.id),
    /** messages of one kind put on the wire since `from` (an index into the log) */
    sent: (kind: string, from = 0) => log.slice(from).filter((m) => m.body.t === kind).length,
  }
  for (const id of ids) t.open(id)
  return t
}
export type Net = ReturnType<typeof table<Opts>>
