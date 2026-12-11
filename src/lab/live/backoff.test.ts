import { describe, expect, it } from 'vitest'
import relaySrc from '../../../server/ws-server.js?raw'
import doorSrc from '../../../server/lib/labDoor.mjs?raw'
import { WAKING_SAID } from './liveWords'
import { CONNECT_MS, DELAYS, LOST_MS, linkLine, nextTry } from './backoff'

/**
 * The game-server link's clock (backoff.ts), asked of the world it has to fit rather than of its
 * own constants. Three facts from outside this file decide it:
 *
 * - **The relay's connection gate**: an address may open CONN_BURST sockets in CONN_WINDOW_MS
 *   (server/ws-server.js), and past that it is told `rate-limited` for the rest of the window —
 *   the whole household with it, Snake and the park included. Read from the relay's own source.
 * - **One account's places**: LAB.tabs sockets across the relay (server/lib/labDoor.mjs), each of
 *   which may be a link reconnecting at once. Read from the door's own source.
 * - **A free relay's cold start**: 30–50 s measured (voiceSession.ts's loadIce, which waits 60 s
 *   for the same wake), and "up to a minute" in the words the link line says while it waits.
 *
 * ⚠️ A TRY IS A SOCKET OPENED, THE LINK'S FIRST ONE INCLUDED, and the window is any minute — not
 * the minute after a loss. A link that comes back and is lost again starts a new loss, and a rule
 * that counted only since the last loss would let a flapping relay take an address past its
 * gate (the sweep below flaps, which is the case that tells the two rules apart).
 */

/** a number from a line of the relay's source: `const NAME = Number(process.env.NAME || 30)` */
const relayConst = (name: string) => {
  const m = new RegExp(`const ${name} = Number\\(process\\.env\\.${name} \\|\\| (\\d+)\\)`).exec(
    relaySrc,
  )
  if (!m) throw new Error(`ws-server.js no longer says ${name} that way`)
  return Number(m[1])
}
const CONN_BURST = relayConst('CONN_BURST')
const CONN_WINDOW_MS = relayConst('CONN_WINDOW_MS')
const TABS = (() => {
  const m = /\n {2}tabs: (\d+),\n/.exec(doorSrc)
  if (!m) throw new Error('labDoor.mjs no longer says tabs that way')
  return Number(m[1])
})()

/** the most tries in any window of `ms` (half-open, [x, x + ms)) */
function busiest(tries: readonly number[], ms: number) {
  const t = [...tries].sort((a, b) => a - b)
  let most = 0
  for (let i = 0, j = 0; j < t.length; j++) {
    while (t[j] - t[i] >= ms) i++
    most = Math.max(most, j - i + 1)
  }
  return most
}

/** a seeded generator (mulberry32), so a failing case can be run again */
function rng(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/**
 * One loss played out: `failsAfter` is how long each socket takes to be refused. Bounded, so a
 * rule that never gives up fails here rather than hanging the suite.
 */
function playLoss(tries: number[], lostAt: number, failsAfter: number) {
  let now = lostAt
  for (let i = 0; i < 50; i++) {
    const at = nextTry(tries, lostAt, now)
    if (at === null) return { gaveUp: true }
    tries.push(at)
    now = at + failsAfter
  }
  return { gaveUp: false }
}

describe('5.1 nextTry: when to try the game server again', () => {
  it('waits 1, 2, 4, 8, 15 and 15 s when each try fails at once, then gives up at 60 s', () => {
    const opened = 0
    const lostAt = 600_000 // long after the link's own first socket, so only the loss counts
    const tries = [opened]
    // refused the moment it is tried
    expect(playLoss(tries, lostAt, 0)).toEqual({ gaveUp: true })
    const gaps = tries.slice(1).map((t, i) => t - (i === 0 ? lostAt : tries[i]))
    expect(gaps).toEqual([1000, 2000, 4000, 8000, 15_000, 15_000])
    // every try inside the round's minute, and the one after the last would have been at it
    expect(tries.at(-1)! - lostAt).toBe(45_000)
    expect(tries.at(-1)! + 15_000 - lostAt).toBe(LOST_MS)
  })

  it('counts its delays from when a try fails, not from when it began', () => {
    // a relay that takes 5 s to refuse each socket: tries at 1, 8, 17, 30 and 50 s, then none
    const lostAt = 100_000
    const tries = [0]
    expect(playLoss(tries, lostAt, 5000)).toEqual({ gaveUp: true })
    expect(tries.slice(1).map((t) => (t - lostAt) / 1000)).toEqual([1, 8, 17, 30, 50])
  })

  it('never tries at or after 60 s of loss, however late it is asked', () => {
    expect(nextTry([0], 100_000, 100_000 + LOST_MS - 1001)).toBe(100_000 + LOST_MS - 1)
    expect(nextTry([0], 100_000, 100_000 + LOST_MS - 1000)).toBeNull()
    expect(nextTry([0], 100_000, 100_000 + LOST_MS + 5000)).toBeNull()
  })

  it('counts the socket that was lost as the link, never as a try, at any clock reading', () => {
    // the link's socket refused the moment it opened, both at one reading of the clock (a coarse
    // clock, or a relay turning the socket away at once): it is the loss, not a try after it,
    // so the first try is still 1 s on
    expect(nextTry([0], 0, 0)).toBe(1000)
    expect(nextTry([500], 500, 500)).toBe(1500)
    // and a try 1 ms after the loss is a try
    expect(nextTry([500, 501], 500, 501)).toBe(2501)
  })

  it('a link up for less than 15 s waits longer for its sixth try: its own socket is in the minute', () => {
    // every try refused at once, for links up 60, 15, 10 and 0.1 s and for none at all: the sixth
    // wait is 30 s less the time up, never under 15, and a link lost the moment it opened has
    // only five, its own socket being the minute's sixth
    const waits = (upMs: number) => {
      const lostAt = 1_000_000
      const tries = [lostAt - upMs]
      playLoss(tries, lostAt, 0)
      return tries.slice(1).map((t, i) => (t - (i === 0 ? lostAt : tries[i])) / 1000)
    }
    expect(waits(60_000)).toEqual([1, 2, 4, 8, 15, 15])
    expect(waits(15_000)).toEqual([1, 2, 4, 8, 15, 15])
    expect(waits(10_000)).toEqual([1, 2, 4, 8, 15, 20])
    expect(waits(100)).toEqual([1, 2, 4, 8, 15, 29.9])
    expect(waits(0)).toEqual([1, 2, 4, 8, 15])
  })

  it("holds a try back until the minute's sixth has aged out, after a link that flapped", () => {
    // five sockets in the last 40 s, the link back each time and lost again: the next is the
    // sixth of the minute and may go; the one after it waits for the first to be a minute old
    const lostAt = 1_000_000
    const tries = [960_000, 970_000, 980_000, 990_000, 995_000]
    expect(nextTry(tries, lostAt, lostAt)).toBe(lostAt + 1000)
    const six = [...tries, lostAt + 1000]
    expect(nextTry(six, lostAt, lostAt + 1000)).toBe(960_000 + CONN_WINDOW_MS)
  })
})

describe('5.1 nextTry, swept: no link opens more than six sockets in any minute', () => {
  /**
   * A link's whole life, many times over: opened, lost, trying again with sockets that take
   * anything from nothing to 20 s to fail, sometimes coming back for a while and being lost again
   * (a relay restarting twice, or flapping), sometimes never. Every socket it opens is recorded,
   * and every window of a minute across the whole life is counted.
   */
  function life(seed: number) {
    const r = rng(seed)
    let now = Math.floor(r() * 1e6)
    const tries = [now]
    const losses: { lostAt: number; tried: number[]; gaveUp: boolean }[] = []
    /** tries the minute's cap held back past their own delay */
    let capped = 0
    for (let episode = 0; episode < 12; episode++) {
      // linked for a while (0–40 s), or, after giving up, until Try again is pressed: either way a
      // new loss, and a press goes through nextTry like any other try
      now += Math.floor(r() * 40_000)
      const loss = { lostAt: now, tried: [] as number[], gaveUp: false }
      losses.push(loss)
      for (let i = 0; ; i++) {
        expect(i, `seed ${seed}: a loss that never ends`).toBeLessThan(50)
        const at = nextTry(tries, loss.lostAt, now)
        if (at === null) {
          loss.gaveUp = true
          break
        }
        expect(at).toBeGreaterThanOrEqual(now)
        if (at - now > DELAYS[Math.min(loss.tried.length, DELAYS.length - 1)]) capped++
        tries.push(at)
        loss.tried.push(at)
        if (r() < 0.25) {
          now = at + Math.floor(r() * 3000) // back
          break
        }
        now = at + Math.floor(r() * 20_000) // refused or timed out, 0–20 s on
      }
    }
    return { tries, losses, capped }
  }

  const SEEDS = 4000
  it(`holds over ${SEEDS} lives of twelve losses each`, () => {
    let sockets = 0
    let gaveUp = 0
    let most = 0
    let capped = 0
    for (let seed = 1; seed <= SEEDS; seed++) {
      const life1 = life(seed)
      sockets += life1.tries.length
      capped += life1.capped
      const b = busiest(life1.tries, CONN_WINDOW_MS)
      most = Math.max(most, b)
      expect(b, `seed ${seed}`).toBeLessThanOrEqual(6)
      for (const l of life1.losses) {
        // every try of a loss is inside its 60 s
        for (const t of l.tried) expect(t - l.lostAt, `seed ${seed}`).toBeLessThan(LOST_MS)
        if (l.gaveUp) gaveUp++
      }
    }
    // the sweep was not a sweep of nothing: measured on 10 Dec 2026, as on 4 Dec, 136,921 sockets,
    // 745 tries the cap held back past their own delay, and 14,912 losses given up on
    expect(sockets).toBeGreaterThan(SEEDS * 20)
    expect(most).toBe(6)
    expect(capped).toBeGreaterThan(SEEDS / 10)
    expect(gaveUp).toBeGreaterThan(SEEDS)
  })

  it("leaves an account's every place reconnecting at once under its address's gate", () => {
    // the relay's own numbers: a minute's window, and what one address may open in it
    expect(CONN_WINDOW_MS).toBe(60_000)
    let most = 0
    for (let seed = 1; seed <= 500; seed++) most = Math.max(most, busiest(life(seed).tries, 60_000))
    // four places (LAB.tabs) at the most any link opens, with room left for the household's
    // other people and the page that is not a table
    expect(most * TABS).toBeLessThan(CONN_BURST)
  })
})

describe('5.2 the connect timeout: a cold start of up to a minute is survived', () => {
  it('connects for 3 s, then counts while the relay wakes, and gives up at 70 s', () => {
    expect(linkLine(0)).toBe('connecting')
    expect(linkLine(2999)).toBe('connecting')
    expect(linkLine(3000)).toBe('waking')
  })

  it('is still waiting at the slowest cold start measured and at a whole minute', () => {
    // voiceSession's loadIce: "takes 30-50s to wake"; the words promise up to a minute
    expect(WAKING_SAID).toContain('up to a minute')
    expect(linkLine(30_000)).toBe('waking')
    expect(linkLine(50_000)).toBe('waking')
    expect(linkLine(60_000)).toBe('waking')
    expect(linkLine(CONNECT_MS - 1)).toBe('waking')
  })

  it('says it could not reach the game server at 70 s, not later', () => {
    expect(CONNECT_MS).toBe(70_000)
    expect(linkLine(70_000)).toBe('unreachable')
    expect(linkLine(600_000)).toBe('unreachable')
  })
})
