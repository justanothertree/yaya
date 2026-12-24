/**
 * The game-server link, as a machine: what a live table's link to the relay's Lab room is doing,
 * what it does next, and what its line says (docs/2026-11-23-lab-live-tables.md, step 6). Pure, so
 * link.test.ts can play a link's whole life on a fake clock, and useRelayLink.ts is only the
 * wiring: it feeds this the socket's events and the clock, and does what each answer says.
 *
 * A link is wanted while a live table has a code and its toy is on screen; it opens one socket at
 * a time to the room the code names (`lab:` + code), is let in or refused by the relay's door, and
 * says who else is in the room as the relay tells it (referee.ts's `linksAfter`). Its clock is the
 * caller's, `performance.now()`, and nothing here reads chairs.ts's `seq` as one.
 *
 *
 * ⚠️ EVERY SOCKET GOES THROUGH ONE GATE: SIX IN ANY MINUTE (backoff.ts's capAt). The relay lets an
 * address open thirty a minute, and past that refuses the whole household for the rest of it, the
 * park and Snake with it. So the first socket, a new code, a press of Try again, a refusal's
 * retry, a reload (useRelayLink keeps the times for the tab) and every try after a loss all ask
 * the same rule, and while it holds a socket back the line says so.
 *
 * ⚠️ A FIRST SOCKET THAT FAILS IS STILL WAKING THE RELAY, NOT A LOSS. Render's free plan sleeps
 * the relay, and a cold start takes 30 to 50 s. A visit's first socket that closes before the
 * door lets it in keeps the waking count running from when it began, tries again at the link's
 * usual pace (`wakeTry`, nextTry's rule over CONNECT_MS), and gives up "Couldn't reach the game
 * server" at 70 s, never "Lost the game server" at 60. Whether Render's proxy holds a sleeping
 * relay's upgrade or refuses it fast is unverified; either way the line is the same.
 *
 * ⚠️ AN `error` FRAME CLOSES THE SOCKET AT ONCE, never waiting for the close: Render's proxy eats
 * the relay's close frame, and a refused socket sits there looking open (ws-server.js's
 * connection gate says so). For the same reason a door that says nothing for LAB_DOOR_MS after
 * `welcome`, and a little more, is taken as `door-unavailable`, which is how the relay's own 40 s
 * ends. Only the Lab's refusals count: the relay's `msg-too-large` and `bad-message` keep their
 * socket open, so they are not refusals and change nothing here.
 *
 * ⚠️ A TRY LATE IN A LOSS GETS ONLY WHAT IS LEFT OF THE ROUND'S MINUTE. A socket opened at 50 s
 * of a loss may take 70 s to open; the round is lost at 60. So a try after a loss is bounded by
 * `lostAt + LOST_MS`, in `opening` and at the door alike.
 *
 * ⚠️ `gen` NUMBERS THE SOCKETS, and an event from any socket but the current one is ignored.
 * NetClient's `connect` closes its old socket, whose `onclose` still fires later; one NetClient
 * per socket (useRelayLink) and `gen` here are how a late close from the last socket never marks
 * the new one lost.
 *
 * What the link cannot see: a Lab room takes no ping (labDoor.mjs's `kindAllowed`), so a socket
 * that died without closing is found only when the browser reports it, and the relay's heartbeat
 * ends it on the other side in 30 to 60 s. A referee that goes quiet is the toy's to notice.
 */
import { CONNECT_MS, DELAYS, LOST_MS, capAt, linkLine, nextTry } from './backoff'
import {
  BACK_ON,
  CONNECTED,
  CONNECTING,
  DOOR_GAVE_UP,
  LOST,
  LOST_ROUND,
  REFUSED,
  UNREACHABLE,
  wakingWords,
  type Refusal,
} from './liveWords'
import { linksAfter, type LinkFrame } from './referee'

/** the relay's door asks about an arrival for this long: labDoor.mjs's LAB.doorMs */
export const LAB_DOOR_MS = 40_000
/**
 * More than the door's 40 s, from `welcome`: the relay's clock starts at the `auth` frame, which
 * NetClient sends after an awaited getSession that may refresh a token over the network. Firing
 * late costs seconds of "Connecting…"; firing early costs a socket and a retry.
 */
export const DOOR_SLACK_MS = 10_000
/**
 * How far back the link remembers the sockets it opened. The minute's six needs one minute; a
 * first socket's wake counts its tries over CONNECT_MS (70 s), so a minute would forget the
 * earliest and start the delays again too soon
 */
export const KEEP_TRIES_MS = 120_000
const MINUTE = 60_000
/** `door-unavailable` sockets in one run before "Couldn't check who's at this table." */
export const DOOR_TRIES = 3
/** `lab-busy` and `too-many-rooms`: retried every minute, this many times */
export const BUSY_TRIES = 5

/** a run of refusals with one code: how many, and when the first came */
type Run = { code: Refusal; n: number; start: number }

export type LinkState =
  | { k: 'off' }
  /* no socket yet: the next opens at `at`. `since` null: the minute's six is holding it (capAt).
     `since` a time: the visit's first socket opened then and failed fast, and the wake is still
     being counted from it */
  | { k: 'due'; at: number; since: number | null }
  /* a socket is opening. `first`: the visit's first, which may take CONNECT_MS from `since`; a try
     after a loss is bounded by what is left of the loss (`lostAt`), and a refusal's retry carries
     its run */
  | {
      k: 'opening'
      gen: number
      since: number
      until: number
      first: boolean
      lostAt: number | null
      run: Run | null
    }
  /* the relay said welcome: my socket id, and the door is asking about me until `until` */
  | {
      k: 'door'
      gen: number
      sock: string
      since: number
      until: number
      first: boolean
      lostAt: number | null
      run: Run | null
    }
  /* let in: everybody else in the room (referee.ts's Links, never null here), and which of them
     were there before me (my labin's `who`): an account's older sockets, for who runs its game */
  | {
      k: 'in'
      gen: number
      sock: string
      links: ReadonlyMap<string, string>
      before: ReadonlySet<string>
    }
  /* lost: trying again at `at` */
  | { k: 'lost'; lostAt: number; at: number }
  /* refused: `retryAt` null means not by itself */
  | { k: 'refused'; code: Refusal; at: number; retryAt: number | null; run: Run }
  /* given up: the visit's first socket never got in by CONNECT_MS (`unreachable`), a loss passed
     LOST_MS (`lost`), the door said door-unavailable DOOR_TRIES times (`door`), or this build has
     no game server to reach (`unset`, useRelayLink's) */
  | { k: 'gave-up'; why: 'unreachable' | 'lost' | 'door' | 'unset' }

/** the link: its state, the table code it is for, its socket count, and every socket's time */
export type Link = {
  s: LinkState
  code: string
  gen: number
  tries: readonly number[]
}

export const LINK_OFF: Link = Object.freeze({
  s: { k: 'off' as const },
  code: '',
  gen: 0,
  tries: [],
})

export type LinkEvent =
  /* the table's code, '' for none */
  | { e: 'want'; code: string }
  /* the toy gone, the gate shut, Play on your own */
  | { e: 'unwant' }
  /* the socket's own events (NetClient's onOpen, onMessage, onClose and onError) */
  | { e: 'open'; gen: number }
  | { e: 'frame'; gen: number; f: unknown }
  | { e: 'close'; gen: number }
  /* a body from a later build of the Lab: this one cannot play with it */
  | { e: 'version'; gen: number }
  /* the time the machine asked for (wakeAt) has come */
  | { e: 'tick' }
  /* Try again */
  | { e: 'retry' }
  /* the call's round left `on`: a link that gave up during it may come back */
  | { e: 'roundOver' }

/** what to do: open socket `gen` for `code`, close the current one, and what to pass on */
export type LinkAct = {
  open?: { gen: number; code: string }
  close?: true
  /* the relay said welcome to the socket now open */
  welcomed?: string
  /* who is in the room changed: the frame, for the table's referee rules */
  room?: LinkFrame
  /* a sentence for the status region: CONNECTED or BACK_ON */
  said?: string
}

/** what the line offers besides its words */
export type LinkButton = 'again' | 'alone' | 'reload'
/** the link line: its words, and its buttons */
export type LinkSays = { words: string; buttons: readonly LinkButton[] }

/**
 * What each refusal does: whether the link tries again by itself (`door`: at nextTry's pace,
 * DOOR_TRIES sockets; `minute`: once the minute is over; `busy`: every minute, BUSY_TRIES times;
 * `stay`: not until the code changes), and the button its line offers
 */
export const REFUSAL_POLICY: {
  readonly [R in Refusal]: { retry: 'door' | 'minute' | 'busy' | 'stay'; button: LinkButton | null }
} = {
  'door-unavailable': { retry: 'door', button: null },
  'rate-limited': { retry: 'minute', button: null },
  'lab-busy': { retry: 'busy', button: null },
  'too-many-rooms': { retry: 'busy', button: null },
  'lab-full': { retry: 'stay', button: null },
  'not-friends': { retry: 'stay', button: 'alone' },
  'members-only': { retry: 'stay', button: 'alone' },
  'too-many-places': { retry: 'stay', button: 'again' },
  'one-table': { retry: 'stay', button: 'reload' },
  'bad-room': { retry: 'stay', button: 'reload' },
  version: { retry: 'stay', button: 'reload' },
}

const isRefusal = (c: unknown): c is Refusal =>
  typeof c === 'string' && Object.prototype.hasOwnProperty.call(REFUSAL_POLICY, c)

/**
 * When a visit's first socket may try again after failing fast, asked at `now`: nextTry's rule,
 * with the wake's CONNECT_MS where a loss has LOST_MS — the next of DELAYS after the tries since
 * `since` (strictly after, as nextTry counts), through the minute's six — or null once that is at
 * or past `since + within`.
 */
export function wakeTry(
  tries: readonly number[],
  since: number,
  now: number,
  within: number = CONNECT_MS,
): number | null {
  const after = tries.filter((t) => t > since).length
  const at = capAt(tries, now + DELAYS[Math.min(after, DELAYS.length - 1)])
  return at >= since + within ? null : at
}

/** when the machine next wants a tick, or null */
export function wakeAt(s: LinkState): number | null {
  if (s.k === 'due' || s.k === 'lost') return s.at
  if (s.k === 'opening' || s.k === 'door') return s.until
  if (s.k === 'refused') return s.retryAt
  return null
}

/** everybody else in the room while my link is in it, as referee.ts's Links: null otherwise */
export const linksOf = (s: LinkState) => (s.k === 'in' ? s.links : null)

/** the socket the machine has open, by its number, or null */
export const genOf = (s: LinkState): number | null =>
  s.k === 'opening' || s.k === 'door' || s.k === 'in' ? s.gen : null

type Step = { l: Link; act: LinkAct }
const same = (l: Link): Step => ({ l, act: {} })
const to = (l: Link, s: LinkState, act: LinkAct = {}): Step => ({ l: { ...l, s }, act })

/** a socket opened now: its number, and its time kept with the others */
function opened(l: Link, now: number, s: Omit<Extract<LinkState, { k: 'opening' }>, 'gen' | 'k'>) {
  const gen = l.gen + 1
  const tries = [...l.tries.filter((t) => t > now - KEEP_TRIES_MS), now]
  return {
    l: { ...l, gen, tries, s: { k: 'opening' as const, gen, ...s } },
    act: { open: { gen, code: l.code } },
  }
}

/**
 * A visit's first socket — the first want, a new code, Try again, a link coming back once the
 * round is over — or a fast failure's next, `since` being when the wake began: through the
 * minute's six, now or at the moment it allows
 */
function openFirst(l: Link, now: number, since: number | null): Step {
  const at = capAt(l.tries, now)
  if (at > now) return to(l, { k: 'due', at, since })
  const from = since ?? now
  return opened(l, now, {
    since: from,
    until: from + CONNECT_MS,
    first: true,
    lostAt: null,
    run: null,
  })
}

/**
 * A try after a loss, or a refusal's retry, at the time its state was given: nextTry and refuse
 * asked the minute's six for it then, and no socket can open in between, so it is not asked again
 */
function openAgain(l: Link, now: number, lostAt: number | null, run: Run | null): Step {
  return opened(l, now, {
    since: now,
    until: Math.min(now + CONNECT_MS, lostAt === null ? Infinity : lostAt + LOST_MS),
    first: false,
    lostAt,
    run,
  })
}

/** a loss at `lostAt`: the next try at nextTry's time, or the round's minute is over */
function lose(l: Link, lostAt: number, now: number, act: LinkAct = {}): Step {
  const at = nextTry(l.tries, lostAt, now)
  return to(l, at === null ? { k: 'gave-up', why: 'lost' } : { k: 'lost', lostAt, at }, act)
}

/** the socket ended without a refusal: closed, or its time ran out before it was let in */
function ended(l: Link, now: number, act: LinkAct = {}): Step {
  const s = l.s
  if (s.k === 'in') return lose(l, now, now, act)
  if (s.k !== 'opening' && s.k !== 'door') return same(l)
  if (s.first) {
    const at = wakeTry(l.tries, s.since, now)
    if (at === null) return to(l, { k: 'gave-up', why: 'unreachable' }, act)
    return to(l, { k: 'due', at, since: s.since }, act)
  }
  return lose(l, s.lostAt ?? now, now, act)
}

/** the door, or the relay, said no: what that code does (REFUSAL_POLICY) */
function refuse(l: Link, code: Refusal, now: number): Step {
  const s = l.s
  const prev = s.k === 'opening' || s.k === 'door' ? s.run : null
  const run: Run =
    prev !== null && prev.code === code
      ? { code, n: prev.n + 1, start: prev.start }
      : { code, n: 1, start: now }
  const act: LinkAct = { close: true }
  const refused = (retryAt: number | null) =>
    to(l, { k: 'refused', code, at: now, retryAt, run }, act)
  switch (REFUSAL_POLICY[code].retry) {
    case 'door': {
      if (run.n >= DOOR_TRIES) return to(l, { k: 'gave-up', why: 'door' }, act)
      const at = nextTry(l.tries, run.start, now)
      return at === null ? to(l, { k: 'gave-up', why: 'door' }, act) : refused(at)
    }
    case 'minute':
      return refused(capAt(l.tries, now + MINUTE))
    case 'busy':
      return refused(run.n > BUSY_TRIES ? null : capAt(l.tries, now + MINUTE))
    case 'stay':
      return refused(null)
  }
}

/** a frame off the current socket */
function heard(l: Link, f: unknown, now: number): Step {
  const s = l.s
  if (!f || typeof f !== 'object') return same(l)
  const m = f as Partial<Record<string, unknown>>
  if (m.type === 'error') return isRefusal(m.code) ? refuse(l, m.code, now) : same(l)
  if (s.k === 'opening') {
    if (m.type !== 'welcome' || typeof m.id !== 'string' || !m.id) return same(l)
    const until = Math.min(
      now + LAB_DOOR_MS + DOOR_SLACK_MS,
      s.lostAt === null ? Infinity : s.lostAt + LOST_MS,
    )
    return to(l, { ...s, k: 'door', sock: m.id, until }, { welcomed: m.id })
  }
  if (s.k === 'door') {
    if (m.type !== 'labin' || !Array.isArray(m.who)) return same(l)
    const who = (m.who as unknown[]).flatMap((w) => {
      const x = w as Partial<Record<string, unknown>> | null
      return x && typeof x.from === 'string' && typeof x.uid === 'string'
        ? [{ from: x.from, uid: x.uid }]
        : []
    })
    const labin: LinkFrame = { type: 'labin', who }
    return to(
      l,
      {
        k: 'in',
        gen: s.gen,
        sock: s.sock,
        links: linksAfter(null, labin)!,
        before: new Set(who.map((w) => w.from)),
      },
      { room: labin, said: s.lostAt === null ? CONNECTED : BACK_ON },
    )
  }
  if (s.k === 'in') {
    let room: LinkFrame
    if (m.type === 'lab-here' && typeof m.from === 'string' && typeof m.uid === 'string')
      room = { type: 'lab-here', from: m.from, uid: m.uid }
    else if (m.type === 'lab-gone' && typeof m.from === 'string')
      room = { type: 'lab-gone', from: m.from }
    else return same(l)
    const before = new Set(s.before)
    if (room.type === 'lab-gone') before.delete(room.from)
    return to(l, { ...s, links: linksAfter(s.links, room)!, before }, { room })
  }
  return same(l)
}

/** the time the machine asked for has come, or passed */
function ticked(l: Link, now: number): Step {
  const s = l.s
  switch (s.k) {
    case 'due':
      return now < s.at ? same(l) : openFirst(l, now, s.since)
    case 'opening':
      return now < s.until ? same(l) : ended(l, now, { close: true })
    case 'door':
      if (now < s.until) return same(l)
      /* a try late in a loss, at the door when the round's minute ran out: the round is lost */
      if (s.lostAt !== null && now >= s.lostAt + LOST_MS) return ended(l, now, { close: true })
      return refuse(l, 'door-unavailable', now)
    case 'lost':
      return now < s.at ? same(l) : openAgain(l, now, s.lostAt, null)
    case 'refused':
      return s.retryAt === null || now < s.retryAt ? same(l) : openAgain(l, now, null, s.run)
    default:
      return same(l)
  }
}

/** the link after an event at `now`, and what to do about it */
export function linkAfter(l: Link, ev: LinkEvent, now: number): Step {
  const s = l.s
  const gen = genOf(s)
  const closing: LinkAct = gen === null ? {} : { close: true }
  switch (ev.e) {
    case 'want': {
      if (ev.code === '') return to({ ...l, code: '' }, { k: 'off' }, closing)
      if (ev.code === l.code && s.k !== 'off') return same(l)
      /* a link per table visit: a new code is a new socket (labDoor.mjs's one-table) */
      const step = openFirst({ ...l, code: ev.code, s: { k: 'off' } }, now, null)
      return { l: step.l, act: { ...closing, ...step.act } }
    }
    case 'unwant':
      return to({ ...l, code: '' }, { k: 'off' }, closing)
    case 'retry':
      return s.k === 'gave-up' || s.k === 'refused' ? openFirst(l, now, null) : same(l)
    case 'roundOver':
      return s.k === 'gave-up' && s.why === 'lost' ? openFirst(l, now, null) : same(l)
    case 'tick':
      return ticked(l, now)
    case 'open':
      return same(l)
    case 'frame':
      return ev.gen === gen ? heard(l, ev.f, now) : same(l)
    case 'version':
      return ev.gen === gen ? refuse(l, 'version', now) : same(l)
    case 'close':
      return ev.gen === gen ? ended(l, now, { close: true }) : same(l)
  }
}

/**
 * What the link line says, if anything, from the state and the clock: its words, from
 * liveWords.ts, and its buttons. `roundOn`: a round I am in is being played, which is what makes
 * a link that gave up mid-loss say LOST_ROUND rather than UNREACHABLE. END_ROUND under LOST_ROUND
 * is the captain's alone, and the table adds it.
 */
export function lineOf(s: LinkState, now: number, roundOn: boolean): LinkSays | null {
  const says = (words: string, ...buttons: LinkButton[]): LinkSays => ({ words, buttons })
  const waking = (since: number) => {
    const line = linkLine(now - since)
    if (line === 'connecting') return says(CONNECTING)
    if (line === 'waking') return says(wakingWords(now - since))
    return says(UNREACHABLE, 'again', 'alone')
  }
  switch (s.k) {
    case 'off':
    case 'in':
      return null
    case 'due':
      return s.since === null ? says(REFUSED['rate-limited']) : waking(s.since)
    case 'opening':
    case 'door':
      if (s.run !== null) return says(REFUSED[s.run.code])
      if (!s.first) return says(LOST)
      return s.k === 'door' ? says(CONNECTING) : waking(s.since)
    case 'lost':
      return says(LOST)
    case 'refused': {
      const b = REFUSAL_POLICY[s.code].button
      return b === null ? says(REFUSED[s.code]) : says(REFUSED[s.code], b)
    }
    case 'gave-up':
      if (s.why === 'lost') return roundOn ? says(LOST_ROUND, 'again') : says(UNREACHABLE, 'again')
      if (s.why === 'door') return says(DOOR_GAVE_UP, 'again')
      if (s.why === 'unset') return says(UNREACHABLE, 'alone')
      return says(UNREACHABLE, 'again', 'alone')
  }
}

/** the sockets' times for sessionStorage: absolute (`performance.timeOrigin + t`), times only */
export const storedTries = (tries: readonly number[], origin: number) =>
  JSON.stringify(tries.map((t) => Math.round(origin + t)))

/**
 * The sockets' times read back on a page whose clock began at `origin`, at `now` on it: a reload
 * is the same tab's minute, so the times its last page opened still count. Anything unreadable is
 * nothing, and anything older than KEEP_TRIES_MS, or later than now, is dropped.
 */
export function readTries(raw: string | null, origin: number, now: number): number[] {
  let xs: unknown
  try {
    xs = JSON.parse(raw ?? '[]')
  } catch {
    return []
  }
  if (!Array.isArray(xs)) return []
  return xs
    .filter((x): x is number => typeof x === 'number' && Number.isFinite(x))
    .map((x) => x - origin)
    .filter((t) => t > now - KEEP_TRIES_MS && t <= now)
    .sort((a, b) => a - b)
}
