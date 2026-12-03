import { describe, expect, it } from 'vitest'
import { META } from '../catalog'
import { MATCH_TOYS } from '../matches/games'
import {
  GHOST_CALLS,
  LAB_IDS,
  LIVE_CALLS,
  SHARED_IN_CODE,
  callersOf,
} from './__fixtures__/sharedInCode'
import { ROOM_TOYS, routable } from './tour'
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
