/**
 * What a live table says over the game server, inside the `d` of the relay's `lab` frame, and how
 * fast a tab says it (docs/2026-11-23-lab-live-tables.md, step 6). Pure, so wire.test.ts can read
 * every body back, take each check away in turn, and play ten thousand sends against the relay's
 * windows without a socket.
 *
 * The relay reads none of it: `d` is a string of at most LAB_BYTES UTF-8 bytes, stamped on the way
 * through with the sending socket (`from`) and its account (`uid`), which are the only facts about
 * a frame the relay vouches for. Everything inside `d` is what a tab says, and useLiveTable
 * believes it only by its own rules.
 *
 * ⚠️ EVERY BODY SAYS ITS VERSION, ITS TOY AND ITS ROUND. A tab on an older build that meets `v: 2`
 * says "Reload to play together" (liveWords' REFUSED.version) rather than reading a body it cannot
 * know the shape of; a body for another toy is nobody's business at this table; and `r`, the
 * round's `n` from chairs.ts, is what lets a claim for the next round be kept apart from this
 * one's (referee.ts). `away` is about the socket, not a round, and says 0.
 *
 * ⚠️ `k` COUNTS PER SOCKET, so a toy drops a repeated input by the relay's `from` and `k`
 * together. One account's two tabs each count from 0, and a key by account would drop the second
 * tab's input as a repeat of the first's.
 *
 * ⚠️ `e` ON `go`, `snap` AND `out` IS THE EPOCH OF THE CLAIM THE SENDER RUNS THE ROUND UNDER, which
 * is how a receiver refuses a stale referee: one whose link came back after the role moved still
 * sends, at an older epoch.
 *
 * ⚠️ THE LIMITS ARE WRITTEN HERE, NEVER IMPORTED FROM labDoor.mjs. That file uses node's `Buffer`
 * and must not reach the client bundle; wire.test.ts imports it and holds these to it.
 *
 *
 * ⚠️ AND A TAB SENDS AT MOST OUT_HZ (20) FRAMES A SECOND, NOT THE FORTY labDoor.mjs's NOTE ALLOWS.
 * The relay charges every frame it forwards to the ROOM's window once, however many receive it,
 * and the room's window is 100 a second (LAB.roomHz). Four seated tabs at forty are 160, so at
 * forty the relay itself would drop an honest four-player table's moves without a word. At
 * twenty, four are 80, with 20 a second of headroom for the control frames and watchers' tells,
 * and one account's two tabs are 40, under its 50 (LAB.personHz). Twenty is still "under forty",
 * so nothing written about the relay becomes untrue.
 *
 * ⚠️ BUT PACING IS NOT THE RELAY'S WINDOW. The relay counts a sliding second by ARRIVAL, and
 * network jitter bunches frames a sender spaced evenly: four senders at twenty with 250 ms of
 * jitter can put about 100 into one relay second. The headroom is the margin, not slack, and the
 * first toy measures drops with real traffic (the doc's step 6, Left). And against the relay's
 * one window for every table (LAB.globalHz, 150) twenty a tab is seven and a half tabs: one
 * four-player table fits, two do not. That revisit is the first listed toy's.
 */
import type { Said } from './referee'

/** the version every body is written at */
export const BODY_V = 1
/** the most UTF-8 bytes a `lab` frame's `d` may carry: labDoor.mjs's LAB.bytes */
export const LAB_BYTES = 4096
/** the relay's window for one room, frames a second: labDoor.mjs's LAB.roomHz */
export const ROOM_HZ = 100
/** the most frames one tab sends a second (above: why twenty) */
export const OUT_HZ = 20

/** what rides inside a relay `lab` frame's `d`, as JSON */
export type Body =
  /* referee.ts's claim, as it was said: believed only by useLiveTable's rules */
  | { v: 1; g: string; r: number; t: 'ref'; said: Said; e: number; by: string }
  /* what a socket says of itself: hidden (true) or shown (false). Always round 0 */
  | { v: 1; g: string; r: number; t: 'away'; away: boolean }
  /* the referee's countdown, sent once, by the epoch-1 claimant; `e` is the epoch it runs under */
  | { v: 1; g: string; r: number; t: 'go'; e: number; ms: number }
  /* the referee's snapshot of the round, opaque here: the toy reads `s` */
  | { v: 1; g: string; r: number; t: 'snap'; e: number; k: number; s: unknown }
  /* a starter's input to the referee (sent with `to`), opaque here */
  | { v: 1; g: string; r: number; t: 'in'; k: number; i: unknown }
  /* the referee's game message to everybody, opaque here */
  | { v: 1; g: string; r: number; t: 'out'; e: number; k: number; o: unknown }

export type BodyKind = Body['t']

const MAX_ROUND = 1e6
const MAX_EPOCH = 1e6
const MAX_K = 1e9
/** the longest countdown a `go` may ask for */
const MAX_GO_MS = 60_000
const SAID: readonly Said[] = ['claim', 'tell', 'back']

const isWhole = (x: unknown, lo: number, hi: number): x is number =>
  Number.isInteger(x) && (x as number) >= lo && (x as number) <= hi
/** an account id as the relay stamps it, or '' for nobody (referee.ts's UNCLAIMED) */
const isBy = (x: unknown): x is string => typeof x === 'string' && x.length <= 64

/**
 * Every field each kind writes, in order, `v`, `g`, `r` and `t` first: writeBody writes these and
 * nothing else, so a toy that hands it an object with more in it sends only the body
 */
const FIELDS: { readonly [K in BodyKind]: readonly string[] } = {
  ref: ['said', 'e', 'by'],
  away: ['away'],
  go: ['e', 'ms'],
  snap: ['e', 'k', 's'],
  in: ['k', 'i'],
  out: ['e', 'k', 'o'],
}

/** a body's length as the relay measures it (`Buffer.byteLength(d, 'utf8')`), never `.length` */
export const bytesOf = (s: string) => new TextEncoder().encode(s).length

/**
 * Read `d` off the wire for toy `g`: a Body, 'version' when it is a later version than this build
 * reads, or null. Each check is a line of its own, so a test can take one away.
 *
 * ⚠️ 'version' IS ASKED BEFORE ANYTHING ELSE IS, because a later version may have changed
 * anything else — the toy's field included.
 */
export function readBody(d: string, g: string): Body | 'version' | null {
  let x: unknown
  try {
    x = JSON.parse(d)
  } catch {
    return null
  }
  if (!x || typeof x !== 'object' || Array.isArray(x)) return null
  const b = x as Partial<Record<string, unknown>>
  if (!Number.isInteger(b.v)) return null
  if ((b.v as number) > BODY_V) return 'version'
  if (b.v !== BODY_V) return null
  if (b.g !== g) return null
  if (!isWhole(b.r, 0, MAX_ROUND)) return null
  const r = b.r
  const head = { v: BODY_V, g, r } as const
  switch (b.t) {
    case 'ref':
      if (r < 1) return null
      if (!SAID.includes(b.said as Said)) return null
      if (!isWhole(b.e, 0, MAX_EPOCH)) return null
      if (!isBy(b.by)) return null
      return { ...head, t: 'ref', said: b.said as Said, e: b.e, by: b.by }
    case 'away':
      if (r !== 0) return null
      if (typeof b.away !== 'boolean') return null
      return { ...head, t: 'away', away: b.away }
    case 'go':
      if (r < 1) return null
      if (!isWhole(b.e, 1, MAX_EPOCH)) return null
      if (!isWhole(b.ms, 0, MAX_GO_MS)) return null
      return { ...head, t: 'go', e: b.e, ms: b.ms }
    case 'snap':
      if (r < 1) return null
      if (!isWhole(b.e, 1, MAX_EPOCH)) return null
      if (!isWhole(b.k, 0, MAX_K)) return null
      if (!('s' in b)) return null
      return { ...head, t: 'snap', e: b.e, k: b.k, s: b.s }
    case 'in':
      if (r < 1) return null
      if (!isWhole(b.k, 0, MAX_K)) return null
      if (!('i' in b)) return null
      return { ...head, t: 'in', k: b.k, i: b.i }
    case 'out':
      if (r < 1) return null
      if (!isWhole(b.e, 1, MAX_EPOCH)) return null
      if (!isWhole(b.k, 0, MAX_K)) return null
      if (!('o' in b)) return null
      return { ...head, t: 'out', e: b.e, k: b.k, o: b.o }
    default:
      return null
  }
}

/**
 * Write a body: its kind's fields and nothing else, or null when it would be over LAB_BYTES in
 * UTF-8 — the relay drops such a frame unsaid, so it is better never sent. What a toy puts in
 * `s`, `i` or `o` is the toy's to keep small; this refusing is the backstop.
 */
export function writeBody(b: Body): string | null {
  const src = b as unknown as Record<string, unknown>
  const out: Record<string, unknown> = { v: BODY_V, g: b.g, r: b.r, t: b.t }
  for (const f of FIELDS[b.t]) out[f] = src[f]
  const d = JSON.stringify(out)
  return bytesOf(d) > LAB_BYTES ? null : d
}

/* ── the outbox ──────────────────────────────────────────────────────────────────────────────── */

/**
 * One frame waiting to go: `ctl` frames (a claim, an away, a countdown) go ahead of game frames,
 * and a game frame with the `key` of one already waiting takes its place — the latest snapshot, or
 * the latest of an input a toy keys, is all anybody needs. `to` is an account let into the room,
 * or null for everybody.
 */
export type Queued = { key: string; ctl: boolean; to: string | null; d: string }
/** what a tab has sent in the last second, and what waits */
export type Outbox = { sent: readonly number[]; queue: readonly Queued[] }

export const EMPTY_OUTBOX: Outbox = Object.freeze({ sent: [], queue: [] })

/** queue a frame: control behind the control already waiting and ahead of every game frame */
export function enqueue(o: Outbox, f: Queued): Outbox {
  if (!f.ctl) {
    const at = o.queue.findIndex((q) => !q.ctl && q.key === f.key)
    if (at >= 0) return { sent: o.sent, queue: o.queue.map((q, i) => (i === at ? f : q)) }
    return { sent: o.sent, queue: [...o.queue, f] }
  }
  const firstGame = o.queue.findIndex((q) => !q.ctl)
  const cut = firstGame < 0 ? o.queue.length : firstGame
  return { sent: o.sent, queue: [...o.queue.slice(0, cut), f, ...o.queue.slice(cut)] }
}

/**
 * What may go now, and when to look again (null: nothing waits). The window is the relay's own
 * (labDoor.mjs's `rate`): a send `now - t < 1000` ago is still in it.
 */
export function drain(
  o: Outbox,
  now: number,
): { o: Outbox; send: Queued[]; nextAt: number | null } {
  const sent = o.sent.filter((t) => now - t < 1000)
  const queue = [...o.queue]
  const send: Queued[] = []
  while (queue.length > 0 && sent.length < OUT_HZ) {
    send.push(queue.shift()!)
    sent.push(now)
  }
  const nextAt = queue.length === 0 ? null : sent[0] + 1000
  return { o: { sent, queue }, send, nextAt }
}
