import { describe, expect, it } from 'vitest'
import { META } from '../catalog'
import { MATCH_TOYS } from '../matches/games'
import {
  GHOST_CALLS,
  LAB_IDS,
  LIVE_CALLS,
  LIVE_TABLE_CALLS,
  LIVE_TABLE_IN_CODE,
  SHARED_IN_CODE,
  callersOf,
} from './__fixtures__/sharedInCode'
import { HELLO_RETRIES, LIVE_TOYS, ROOM_TOYS, routable, sendsFor } from './tour'
import { levelOf, playedTogether, toysWith, waysOf, type Way } from './ways'

/*
 * ways.ts is asked of the code, never trusted: each way a toy is shared is a fact another file
 * already states, and the registry must say exactly that — no more and no fewer, in each direction.
 * A way gained in the code and not here fails; a way written here that the code does not have fails.
 */
describe("each toy's shared level (ways.ts) is what the code does", () => {
  it('live: exactly the toys whose source opens a call table', () => {
    const { ids, unnamed } = callersOf(LIVE_CALLS)
    expect(unnamed).toEqual([])
    expect(ids.length).toBe(22)
    expect(toysWith('live').sort()).toEqual(ids)
  })

  it('turns: exactly the toys a match by turns can be played on', () => {
    /* games.test.ts ties MATCH_TOYS to lab-move's GAMES, which is tied to the server's own list */
    expect(toysWith('turns').sort()).toEqual(Object.keys(MATCH_TOYS).sort())
  })

  it("ghosts: exactly the toys whose source mounts a call's ghosts — Bike trials", () => {
    /* two real lists since 3 Dec 2026: the toys whose source calls useCallGhosts(, and the
       registry's — and the first is asked to be non-empty, or this would say [] equals [] again */
    const { ids, unnamed } = callersOf(GHOST_CALLS)
    expect(unnamed).toEqual([])
    expect(ids).toEqual(['trials'])
    expect(toysWith('ghosts').sort()).toEqual(ids)
  })

  it('names only toys the Lab has, each way once, best first, and levelOf the best', () => {
    const order: Way[] = ['live', 'turns', 'ghosts']
    expect(LAB_IDS.length).toBe(Object.keys(META).length)
    for (const id of LAB_IDS) {
      const w = waysOf(id)
      expect([id, w.length]).toEqual([id, new Set(w).size])
      expect([id, [...w]]).toEqual([id, order.filter((x) => w.includes(x))])
      expect([id, levelOf(id)]).toEqual([id, w[0] ?? 'none'])
      expect([id, playedTogether(id)]).toEqual([id, SHARED_IN_CODE.has(id)])
    }
    for (const way of order)
      for (const id of toysWith(way))
        expect([way, id, Object.hasOwn(META, id)]).toEqual([way, id, true])
    /* and an id that is no toy shares nothing, rather than throwing — including the names every
       object answers to, since an id can arrive off the call (a friend's `where`) */
    for (const id of ['no-such-toy', 'constructor', 'toString', '__proto__'])
      expect([id, waysOf(id), levelOf(id), playedTogether(id)]).toEqual([id, [], 'none', false])
  })

  it('the call tables (ROOM_TOYS) are the live toys', () => {
    expect([...ROOM_TOYS].sort()).toEqual(toysWith('live').sort())
  })

  it('routable is "shared" without Gust, which no tour may stop at', () => {
    const want = LAB_IDS.filter((id) => SHARED_IN_CODE.has(id) && id !== 'gust')
    expect(LAB_IDS.filter(routable)).toEqual(want)
  })
})

/**
 * Every source file of the site that is not a test or a test's fixture, `.ts` and `.tsx`, as text:
 * what the census's reach is asked of. The census proper reads only the toys (`callersOf`); this
 * is the check that the same reading finds a caller where one exists, so its empty answer is about
 * the toys, not about a reader that sees nothing.
 *
 * ⚠️ AND A CALLER THE CENSUS DID NOT COUNT IS ONE IT MISSED, WHEREVER IT IS. This read `.tsx` only
 * and set every file under src/gpu/ aside as the census's own, so a toy whose call to the hook sat
 * in a helper — a `.ts` hook, or a src/gpu file that is not a registered *Demo.tsx, the shape a
 * Spades dealer split into files would have — played at a live table with LIVE_TOYS empty and the
 * census green (the review planted both: 92 green). What is set aside now is exactly the files
 * `callersOf` counted, and every other caller must be the dev probe table.
 */
const EVERY_SOURCE = import.meta.glob(
  [
    '../../**/*.{ts,tsx}',
    '!../../**/*.test.{ts,tsx}',
    '!../../**/*.d.ts',
    '!../../**/__fixtures__/**',
  ],
  { query: '?raw', import: 'default', eager: true },
) as Record<string, string>

describe('the census: LIVE_TOYS is the toys whose source calls the live table', () => {
  it('LIVE_TOYS is exactly the toys whose source calls useLiveTable(, and every caller is a toy', () => {
    const { ids, unnamed } = callersOf(LIVE_TABLE_CALLS)
    expect(unnamed).toEqual([])
    expect([...LIVE_TOYS].sort()).toEqual(ids)
    expect([...LIVE_TABLE_IN_CODE].sort()).toEqual(ids)
  })

  it('its reach: every caller in the site is a toy the census counted, or the dev probe table', () => {
    /* the glob's keys are relative to this file: each read back as a path from the repository */
    const files = Object.keys(EVERY_SOURCE).map((k) => [
      new URL(k, 'file:///src/lab/social/').pathname.slice(1),
      k,
    ])
    /* the glob sees the site, not a corner of it: the toys, the sections, the dev harnesses, the
       hook's own folder, and plain modules as well as components */
    expect(files.length).toBeGreaterThan(800)
    for (const dir of ['src/gpu/', 'src/sections/', 'src/dev/', 'src/lab/social/', 'src/lab/live/'])
      expect([dir, files.some(([f]) => f.startsWith(dir))]).toEqual([dir, true])
    for (const f of [
      'src/lab/social/tour.ts',
      'src/lab/live/useLiveTable.ts',
      'src/gpu/backgammon.ts',
    ])
      expect([f, files.some(([g]) => g === f)]).toEqual([f, true])
    const counted = new Set(callersOf(LIVE_TABLE_CALLS).files)
    const callers = files
      .filter(([, k]) => LIVE_TABLE_CALLS.some((c) => EVERY_SOURCE[k].includes(c)))
      .map(([f]) => f)
      .filter((f) => !counted.has(f))
    expect(callers).toEqual(['src/dev/LiveProbe.tsx'])
  })

  it('a toy is at a live table or at a call table, never both', () => {
    for (const id of LIVE_TOYS) expect([id, ROOM_TOYS.has(id)]).toEqual([id, false])
    for (const id of callersOf(LIVE_TABLE_CALLS).ids)
      expect([id, callersOf(LIVE_CALLS).ids.includes(id)]).toEqual([id, false])
  })

  it('what a move onto each toy costs on the call is the counting rule, read from its source', () => {
    const live = new Set(callersOf(LIVE_TABLE_CALLS).ids)
    const room = new Set(callersOf(LIVE_CALLS).ids)
    const ghost = new Set(callersOf(GHOST_CALLS).ids)
    const rule = (id: string) =>
      live.has(id) ? 4 + 2 * HELLO_RETRIES : room.has(id) ? 4 : ghost.has(id) ? 2 : 1
    for (const id of LAB_IDS) expect([id, sendsFor(id)]).toEqual([id, rule(id)])
    /* and the rule is asked of more than one answer: a census over toys that all cost 1 says little */
    expect(new Set(LAB_IDS.map(rule)).size).toBeGreaterThanOrEqual(3)
  })
})
