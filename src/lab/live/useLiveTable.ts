import {
  useCallback,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react'
import { myPeerId, onParty, sendParty, voiceSession } from '../../voice/voiceSession'
import { party } from '../../party/party'
import { usePartyHere } from '../../party/whereEveryone'
import { labSocial } from '../social/social'
import { rosterNow, sharingNow } from '../social/where'
import { heldSeat } from '../social/held'
import { HELLO_RETRIES } from '../social/tour'
import { useAway } from './away'
import {
  PACE_MS,
  act as chairsAct,
  dueAt,
  isHost,
  openChairs,
  present,
  receive,
  type Ask,
  type Chairs,
  type LiveRules,
  type Round,
  type Step,
} from './chairs'
import { lineOf, type LinkSays } from './link'
import { livePlay } from './livePlay'
import { liveSeats } from './liveSeats'
import { startingSaid, type View } from './liveWords'
import {
  UNCLAIMED,
  handover,
  hear,
  linkedOf,
  retell,
  startRound,
  takes,
  type Epoch,
  type LinkFrame,
  type Said,
} from './referee'
import { useRelayLink, type RelayLink } from './useRelayLink'
import type { Body } from './wire'

/**
 * A live table, wired: chairs.ts on the call's `live` party kind, referee.ts on the game server's
 * Lab room (useRelayLink), and the stores the rest of the site reads while somebody plays one —
 * heldSeat, livePlay and liveSeats (docs/2026-11-23-lab-live-tables.md, step 6). A toy calls it
 * with its rules and, if it plays a round, its referee's hooks (`LiveGame`); LiveTable lays out
 * what it says.
 *
 * The call side is useLabRoom.ts's shape, which is already in production: live only in a call,
 * sharing, with everybody present a friend; a table opened by its hello, told who is on the toy
 * and on the call, and ticked at `dueAt` and every 5 s. The relay side runs referee.ts's rules on
 * what the link hears, each believed by a rule of its own (`believeRef`, `believeGame`).
 *
 * Nothing lists a toy that calls this yet (tour.ts's LIVE_TOYS is empty), so in production
 * nothing imports it and none of it ships.
 *
 *
 * ⚠️ THE HELLO GOES AGAIN ONCE, 3 s AFTER THE FIRST, WHILE THIS TAB HOLDS NO TABLE AND SOMEBODY
 * ELSE IS ON THE TOY (HELLO_RETRIES, owned by tour.ts so the cost of a move counts it). A hello
 * that lands before its sender's presence is owed by nobody (the doc's step 4, Left), and the
 * retry is the only repair. No hello goes on each arrival: a host's `present` tells the table to
 * the whole call when anybody arrives, which already reaches a waiting tab.
 *
 * ⚠️ ▶ START LOCKS FOR 2 s AFTER A PRESS, or until the round it asked for lands. The captain's
 * second press in the second before a handed-on start is paid starts the round twice (the doc's
 * step 4, Left), and it is the likely press: they never saw the round start.
 *
 * ⚠️ A CLAIM, A TELL OR A BACK IS BELIEVED ONLY BY ITS OWN RULE, and the arrival's UNCLAIMED tell
 * (`{e: 0, by: ''}`) is believed, because that is how an arrival asks who holds the role
 * (referee.ts's retell) and `hear` answers it with a back, sent to the relay-stamped uid of the
 * tell, never to anything the body names. A game body — `go`, `snap`, `out` — is believed only
 * from the account holding the claim for the round on, at that claim's epoch: a referee whose link
 * came back after the role moved still sends, at an older epoch, and is refused.
 *
 * ⚠️ ONE ACCOUNT'S TWO TABS BOTH HOLD THE CLAIM, AND ONLY ONE RUNS: THE OLDEST OF THEM IN THE ROOM
 * THAT IS NOT AWAY, UNTIL IT LEAVES OR HIDES. Seniority is what each tab can read without asking:
 * a socket in my own labin's `who` is older than mine, one that arrives as `lab-here` is newer.
 * Socket ids are random, so "the lowest id" would hand a running game to a reload, which has no
 * snapshot. A change of runner inside my account is a local handover: the new runner resumes from
 * the latest snapshot it has heard, like everybody else. With none heard, the game has begun once
 * the `go` this tab believed is over, or, believing none, once this tab has followed another
 * socket of mine this round; a move then has nothing to resume from and the round is reported
 * lost, as when another account takes over with no snapshot. Before that it is a first run: under
 * the `go` it believed, or, believing none and having followed no socket of mine, with a `go` of
 * its own (OPEN-DECISIONS 35c). A tab that hides while it runs, with no other socket of mine to
 * take the round, keeps its game and goes on in place when shown again, as after its own link
 * blips. ⚠️ ONE EDGE: WITH NOBODY ELSE'S ACCOUNT IN THE ROOM (one person alone with computers),
 * the relay forwards nothing between that person's tabs (labDoor.mjs's reachesAnother), so no away
 * and no snapshot crosses, and each visible tab runs its own copy, which is never reported lost:
 * with nothing paused and no snapshot it is a first run, whatever the countdown, and with one
 * heard before the others left it resumes from that one. The call takes the
 * first `over`. Once anybody else is let in, only the oldest keeps running.
 *
 * ⚠️ A TAB WHOSE LINK HAS JUST COME INTO THE ROOM HANDS NOTHING OVER FOR BACK_WAIT_MS (1 s). That
 * is the timer referee.ts leaves to step 6 ("waiting a back's round trip first"), and the code
 * says it is owed: what a tab holds at its labin may be stale, a claim made while its link was out
 * never reached it, and its lower id wins an equal epoch. Claiming at once from UNCLAIMED sent a
 * second `go` and started the round again for everybody; from a referee who had gone, it rewound
 * the score to this tab's last snapshot. A round's own start claims at once as before.
 *
 * ⚠️ AWAY IS STATE, SAID AGAIN LIKE THE CLAIM: after my labin, whenever somebody arrives, and every
 * 10 s while a round is on. A socket that was not in the room when it was said, or whose copy the
 * relay dropped past a window, would otherwise count a hidden starter as present for the rest of
 * the round and hand the role to somebody who will never run it. The holder re-tells its claim on
 * the same beat, which is what repairs a claim the relay dropped.
 *
 * ⚠️ A TAB WHOSE OWN LINK GIVES UP ENDS THE ROUND ON ITS OWN SCREEN ONLY, AND REPORTS NOTHING.
 * Its friends may be playing on with another referee. It says LOST_ROUND with Try again and lets
 * go of heldSeat and livePlay. A round whose referee cannot resume it — a claim with no snapshot,
 * or a toy that says it cannot — is reported stopped (`lost`), and one whose step throws is
 * reported `broke`; either way every tab reads it, because the rules handed to chairs.ts read a
 * stopped result before the toy's own.
 *
 * ⚠️ heldSeat, livePlay AND liveSeats ARE EACH SET BY ONE EFFECT AND CLEARED IN ITS OWN CLEANUP, in
 * the same turn, never after an await or a timer: livePlay left set off the toy kept a pointer
 * quiet on the next page (the doc's step 5). heldSeat holds from the call's start while I am a
 * starter; livePlay from the moment this tab believes the round has a referee — the claim it holds
 * has an epoch, or it heard the round's `go` — which a remounted toy learns again within one round
 * trip of its new link's labin (its UNCLAIMED tell is answered with a back), never from the
 * one-shot `go`. Between a remount and that answer the pointer goes out as it does on main, for
 * about a second plus the link's own wait.
 *
 * And every clock here is `performance.now()`. Nothing reads chairs.ts's seq as a time.
 */

/** the link opens once the toy has been on screen this long, so a cold relay wakes while people sit */
export const LINK_AFTER_MS = 1500
/** a hello unanswered this long goes again, HELLO_RETRIES times */
export const HELLO_AGAIN_MS = 3000
/** the holder re-tells its claim, and every tab says its away, this often while a round is on */
export const BEAT_MS = 10_000
/**
 * A tab whose link has just come into the room, holding no claim to the round on, waits this long
 * before it claims: one back's round trip, so a referee somebody already holds reaches it first
 */
export const BACK_WAIT_MS = 1000
/** the countdown the round's first referee asks for */
export const GO_MS = 3000
/** ▶ Start does nothing for this long after a press, unless the round it asked for lands first */
export const START_LOCK_MS = 2 * PACE_MS
/**
 * Somebody who leaves my call is not named as off it for this long: a tab that closes says `bye`
 * on the call a moment before its socket leaves the game server's room
 */
export const OFF_CALL_GRACE_MS = 3000
/** names are cut to this, as liveWords' View says */
const NAME_MAX = 40

export type Stopped = 'broke' | 'lost'
/**
 * a round reported stopped rather than finished: every tab says why (ROUND_BROKE, or LOST_ROUND or
 * ROUND_LOST_HERE as LiveTable decides from its own link)
 */
export function readStopped(x: unknown): { stopped: Stopped } | null {
  const r = x as Partial<Record<string, unknown>> | null
  if (!r || typeof r !== 'object' || Array.isArray(r)) return null
  if (Object.keys(r).length !== 1) return null
  return r.stopped === 'broke' || r.stopped === 'lost' ? { stopped: r.stopped } : null
}

export type LiveGame = {
  /**
   * The toy's referee starts running the round on this tab: the round's first run (`snap` null),
   * which a sibling tab of my account taking over in the countdown also is, and so is each tab's
   * own copy while nobody else's account is in the room unless a snapshot was heard before they
   * left (then it resumes from that one); or the game moving here — a claim after
   * the round's first, or a sibling tab taking over once the game has begun — with the latest
   * snapshot heard. A move with no snapshot heard is not called at all: the round is reported
   * stopped, so a toy should snapshot from its first step and regularly after. Nor is a tab that
   * hid or lost its link and runs again with the game never having left it: its game goes on in
   * place. False: it cannot resume, and the round is reported stopped
   */
  onClaim?: (round: number, snap: unknown | null) => boolean
  /** every game body believed: `from` is the relay's socket id, `uid` its account */
  onBody?: (b: Body, from: string, uid: string) => void
  /** the round's report as the call took it, once per round on every tab that saw it on */
  onOver?: (round: number, result: unknown) => void
}

/** what a toy sends: the hook writes the version, the toy, the round, the epoch and the count */
export type GameOut = { t: 'snap'; s: unknown } | { t: 'in'; i: unknown } | { t: 'out'; o: unknown }

export type LiveTableView<O> = {
  /** the gate: in a call, sharing, everybody present a friend */
  live: boolean
  /** the gate shut under an open table (GATE_CLOSED) */
  gateShut: boolean
  table: Chairs<O> | null
  act: (a: Ask<O>) => void
  names: Readonly<Record<string, string>>
  view: View
  link: RelayLink
  /** the link line now (link.ts's lineOf), LOST_ROUND while my round is on */
  line: LinkSays | null
  /** who is linked to the game server's room: nobody while my link is out of it, me included */
  linked: ReadonlySet<string>
  away: ReadonlySet<string>
  /** the claim this tab holds for the round on */
  referee: Epoch | null
  runsHere: boolean
  /** the round on has a referee this tab believes: its claim has an epoch, or it heard its `go` */
  begun: boolean
  /** the countdown, from the referee's `go`, if this tab heard it or sent it */
  starting: { at: number; ms: number } | null
  /** ▶ Start was pressed and its round has not landed: "Starting…", and presses do nothing */
  startLocked: boolean
  /** the latest sentence for the one polite region, `n` counting each time */
  said: { words: string; n: number } | null
  /** accounts in the game server's room that are not on my call */
  offCall: string[]
  stopped: Stopped | null
  send: (b: GameOut, to?: string | null, key?: string) => void
  /** the referee's step: a throw reports the round stopped (`broke`) once, and stepping stops */
  runStep: (fn: () => void) => void
  /** the captain, under LOST_ROUND: end the round for everybody */
  endRound: () => void
}

type RefBody = Extract<Body, { t: 'ref' }>
type GameBody = Extract<Body, { t: 'go' | 'snap' | 'out' }>

/**
 * Whether a claim, a tell or a back is believed, for the round on with these starters. Each rule is
 * a line of its own, so a test can take one away. ⚠️ AND NO LINE IS HERE THAT NO TEST CAN TAKE
 * AWAY: an epoch-0 claim or back never wins against anything a tab holds (`takes`: UNCLAIMED's ''
 * is the lowest id there is) and says nothing back (`hear`), so it needs no rule of its own; nor
 * does a `by` of '', which the starters' line already refuses.
 */
export function believeRef(b: RefBody, uid: string, starters: Round['starters']): boolean {
  /* a claim is its claimant's own word: the relay's stamp must be its `by` */
  if (b.said === 'claim' && uid !== b.by) return false
  /* an arrival asking who holds the role: it tells what it holds, UNCLAIMED (referee.ts's retell) */
  if (b.said === 'tell' && b.e === 0 && b.by === '') return true
  /* a tell at epoch 0 naming somebody would be answered with a back, for nothing */
  if (b.e < 1) return false
  /* the role is a starter's; '' is never one, so this also refuses a claim or tell naming nobody */
  return starters.includes(b.by)
}

/** whether a `go`, `snap` or `out` is the referee's: the claim's account, at its epoch, this round */
export function believeGame(
  b: GameBody,
  uid: string,
  held: { n: number; ep: Epoch } | null,
  round: Round,
): boolean {
  if (round.phase !== 'on') return false
  if (b.r !== round.n) return false
  if (held === null || held.n !== round.n) return false
  if (uid !== held.ep.by) return false
  if (b.e !== held.ep.e) return false
  return true
}

/** what the relay side keeps between frames */
type Ref = {
  held: { n: number; ep: Epoch } | null
  /**
   * claims to a round I have not started: round → claimant → the highest epoch they claimed. Each
   * kept only from a socket of the claimant's own account (the relay's `uid` is an account), so a
   * claimant is an account in the room, at most eight (labDoor.mjs's LAB), and only this round and
   * the next are kept
   */
  heard: Map<number, Map<string, number>>
  /** socket → what it said of itself */
  away: Map<string, boolean>
  hidden: boolean
  running: boolean
  /** running because nobody else's account was in the room */
  alone: boolean
  /** the socket my account's game runs on, as far as this tab can tell; null: not settled */
  runner: string | null
  /**
   * the round in which this tab followed another socket of mine, with somebody else in the room,
   * whether or not that socket had started the game yet (OPEN-DECISIONS 35c); kept by round,
   * since `runner` is reset at a round's start, at a claim and at every claim heard
   */
  sibling: number
  /**
   * `round:epoch` of a game this tab was running when its own link dropped or it hid, with no
   * other socket of mine to take it: still here, so it goes on from where it was if this tab runs
   * again holding the same claim and nobody else's snapshot has been heard since, and no other
   * socket of mine has taken the game — rather than counting down again (a first claim) or
   * rewinding to its own last snapshot
   */
  paused: string | null
  snap: { n: number; s: unknown } | null
  go: { n: number; at: number; ms: number } | null
  /** the socket the counter `k` counts for */
  kSock: string | null
  k: number
  /** rounds this tab reported over for, and rounds whose over the toy was told */
  reported: Set<number>
  told: Set<number>
  /** the round whose step threw here */
  broke: number
  said: { words: string; n: number } | null
  /** the last of the link's own sentences passed on */
  linkSaid: number
  /**
   * when my link's last labin came, while its back wait runs; null before the first and once the
   * wait has ended
   */
  inAt: number | null
}

const humans = (starters: Round['starters']) => starters.filter((s): s is string => s !== null)

export function useLiveTable<O>(rules: LiveRules<O>, game?: LiveGame): LiveTableView<O> {
  const sub = rules.sub
  const here = usePartyHere()
  const verdict = useSyncExternalStore(labSocial.subscribe, labSocial.get, labSocial.get)
  const sharing = useSyncExternalStore(party.subscribe, sharingNow, sharingNow)
  const roster = useSyncExternalStore(voiceSession.subscribe, rosterNow, rosterNow)
  const hidden = useAway()
  const me = myPeerId()
  const live = verdict.allowed && sharing && !!me
  const onCall = useMemo(() => new Set(roster ? roster.split(',') : []), [roster])
  /* when each account left my call, while it is inside OFF_CALL_GRACE_MS of it */
  const leftCall = useRef(new Map<string, number>())
  const wasOnCall = useRef<ReadonlySet<string>>(onCall)
  useMemo(() => {
    const now = performance.now()
    for (const u of wasOnCall.current) if (!onCall.has(u)) leftCall.current.set(u, now)
    for (const u of onCall) leftCall.current.delete(u)
    wasOnCall.current = onCall
  }, [onCall])
  /* ⚠️ ON THIS TOY AND STILL ON THE CALL, as useLabRoom: the party remembers somebody up to 16 s */
  const ids = (here.lab ?? [])
    .filter((p) => p.sub === sub && onCall.has(p.id))
    .map((p) => p.id)
    .join(',')
  /* names of everybody seen on this toy, kept after they go and cut to 40 */
  const seen = useRef<Record<string, string>>({})
  const names = useMemo(() => {
    for (const p of here.lab ?? [])
      if (p.sub === sub) seen.current[p.id] = p.name.slice(0, NAME_MAX)
    return { ...seen.current }
  }, [here, sub])

  /* ⚠️ A STOPPED RESULT IS READ BEFORE THE TOY'S OWN, the same on every tab of this build */
  const full = useMemo<LiveRules<O>>(
    () => ({ ...rules, readResult: (x) => readStopped(x) ?? rules.readResult(x) }),
    [rules],
  )
  const rulesRef = useRef(full)
  rulesRef.current = full
  const gameRef = useRef(game)
  gameRef.current = game
  const idsRef = useRef(ids)
  idsRef.current = ids

  const tableRef = useRef<Chairs<O> | null>(null)
  const [table, setTable] = useState<Chairs<O> | null>(null)
  const [gateShut, setGateShut] = useState(false)
  const [, bump] = useReducer((n: number) => n + 1, 0)
  const take = useCallback((s: Step<O>) => {
    tableRef.current = s.table
    setTable(s.table)
    for (const body of s.out) sendParty('live', body)
  }, [])

  /* the hello's retry: how many are left, and when the first went */
  const hello = useRef({ left: HELLO_RETRIES, at: 0 })

  // open the table when it becomes live, and listen while it is
  useEffect(() => {
    if (!live || !me) return
    setGateShut(false)
    hello.current = { left: HELLO_RETRIES, at: performance.now() }
    take(openChairs(rulesRef.current, me))
    const off = onParty((m) => {
      if (m.kind !== 'live' || !tableRef.current) return
      const s = receive(rulesRef.current, tableRef.current, m.from, m.body, performance.now())
      if (s.table !== tableRef.current || s.out.length) take(s)
    })
    return () => {
      off()
      /* the gate shut, or the call went, under an open table: said, and the table is gone (on an
         unmount this set is nobody's) */
      if (tableRef.current) setGateShut(true)
      tableRef.current = null
      setTable(null)
    }
  }, [live, me, take])

  // who else is on this toy and on the call, and the clock that frees a chair held too long
  useEffect(() => {
    if (!live) return
    const tell = () => {
      const c = tableRef.current
      if (!c) return
      take(present(c, ids ? ids.split(',') : [], [...onCall], performance.now()))
    }
    tell()
    const t = setInterval(tell, 5000)
    return () => clearInterval(t)
  }, [live, ids, onCall, take])

  // whatever the table holds for the pace goes out when it is due
  const due = table ? dueAt(table) : null
  useEffect(() => {
    if (due === null) return
    const t = setTimeout(
      () => {
        const c = tableRef.current
        if (c) take(present(c, c.present, c.roster, performance.now()))
      },
      Math.max(0, due - performance.now()),
    )
    return () => clearTimeout(t)
  }, [due, take])

  // the hello again, while nobody has handed this tab a table and somebody else is on the toy
  const unanswered = !!table && table.seq === 0 && !isHost(table) && table.present.length > 0
  useEffect(() => {
    if (!unanswered || hello.current.left <= 0) return
    const at = hello.current.at + HELLO_AGAIN_MS * (HELLO_RETRIES - hello.current.left + 1)
    const t = setTimeout(
      () => {
        const c = tableRef.current
        if (!c || c.seq !== 0 || isHost(c) || hello.current.left <= 0) return
        hello.current.left--
        sendParty('live', { v: 1, sub: c.sub, t: 'hello' })
      },
      Math.max(0, at - performance.now()),
    )
    return () => clearTimeout(t)
  }, [unanswered])

  // ▶ Start's lock
  const lock = useRef<{ n: number; until: number } | null>(null)
  const [, relock] = useReducer((n: number) => n + 1, 0)
  const startLocked =
    lock.current !== null &&
    (table?.round.n ?? 0) < lock.current.n &&
    performance.now() < lock.current.until
  useEffect(() => {
    if (!startLocked || !lock.current) return
    const t = setTimeout(relock, Math.max(0, lock.current.until - performance.now()))
    return () => clearTimeout(t)
  }, [startLocked])

  const doAct = useCallback(
    (a: Ask<O>) => {
      const c = tableRef.current
      if (!live || !c) return
      const now = performance.now()
      if (a.t === 'start') {
        const l = lock.current
        if (l && c.round.n < l.n && now < l.until) return
        lock.current = { n: a.n, until: now + START_LOCK_MS }
        relock()
      }
      take(chairsAct(rulesRef.current, c, a, now))
    },
    [live, take],
  )

  /* ── the game server ────────────────────────────────────────────────────────────────────── */

  // the link opens once the toy has been on screen LINK_AFTER_MS, watchers too
  const [shown, setShown] = useState(false)
  useEffect(() => {
    const t = setTimeout(() => setShown(true), LINK_AFTER_MS)
    return () => clearTimeout(t)
  }, [])
  const code = live && shown && table && table.code !== '' ? table.code : null
  const link = useRelayLink(code, sub)
  const linkRef = useRef(link)
  linkRef.current = link

  const R = useRef<Ref>(null as unknown as Ref)
  if (R.current === null)
    R.current = {
      held: null,
      heard: new Map(),
      away: new Map(),
      hidden,
      running: false,
      alone: false,
      runner: null,
      sibling: 0,
      paused: null,
      snap: null,
      go: null,
      kSock: null,
      k: 0,
      reported: new Set(),
      told: new Set(),
      broke: 0,
      said: null,
      linkSaid: 0,
      inAt: null,
    }
  const meRef = useRef(me)
  meRef.current = me

  /* the uids every one of whose sockets in the room has said it is away; mine too */
  const awayNow = useCallback((): Set<string> => {
    const r = R.current
    const mine = meRef.current
    const room = linkRef.current.peek()
    const socks = new Map<string, string[]>()
    for (const [s, u] of room.links ?? []) socks.set(u, [...(socks.get(u) ?? []), s])
    const out = new Set<string>()
    for (const [u, ss] of socks)
      if (u !== mine && ss.every((s) => r.away.get(s) === true)) out.add(u)
    if (mine && r.hidden && (socks.get(mine) ?? []).every((s) => r.away.get(s) === true))
      out.add(mine)
    return out
  }, [])

  const sayRef = useCallback(
    (said: Said, ep: Epoch, to: string | null = null) => {
      const r = R.current
      if (!r.held) return
      linkRef.current.send({ v: 1, g: sub, r: r.held.n, t: 'ref', said, e: ep.e, by: ep.by }, to)
    },
    [sub],
  )
  const sayAway = useCallback(() => {
    linkRef.current.send({ v: 1, g: sub, r: 0, t: 'away', away: R.current.hidden })
  }, [sub])
  const say = useCallback((words: string) => {
    const r = R.current
    r.said = { words, n: (r.said?.n ?? 0) + 1 }
  }, [])

  /** report the round over on the call, once */
  const report = useCallback(
    (n: number, result: unknown) => {
      const r = R.current
      const c = tableRef.current
      if (!c || r.reported.has(n) || c.round.phase !== 'on' || c.round.n !== n) return
      r.reported.add(n)
      take(chairsAct(rulesRef.current, c, { t: 'over', n, result }, performance.now()))
    },
    [take],
  )

  /** what this tab renders from the relay side: a change of it re-renders */
  const shape = useRef('')
  const settle = useCallback(() => {
    const r = R.current
    const c = tableRef.current
    const mine = meRef.current
    const room = linkRef.current.peek()
    const show = () => {
      const now = `${r.held?.n}:${r.held?.ep.e}:${r.held?.ep.by}:${r.running}:${r.go?.n}:${r.broke}:${r.said?.n}`
      if (now !== shape.current) {
        shape.current = now
        bump()
      }
    }
    /* ⚠️ A ROUND HELD FOR THE PACE HAS NOT BEGUN (chairs.ts's `told`): the host's own table reads
       `on` up to PACE_MS before anybody hears it, and a referee claiming there counts down to
       nobody — its `go` lands before the round does, and no rule believes it */
    if (!c || !mine || c.round.phase !== 'on' || c.round.n > c.told) {
      r.running = false
      return show()
    }
    const n = c.round.n
    const starters = c.round.starters
    const linked = linkedOf(room.links, mine)
    const away = awayNow()
    if (r.held?.n !== n) {
      /* a round starting on my tab, holding the claim to it I have heard that wins among its
         starters. ⚠️ CHOSEN ONLY NOW, WHEN THE STARTERS ARE KNOWN: choosing as each arrived let a
         watcher's own claim at e=1 with a lower id displace the referee's, and the start then
         fell back to UNCLAIMED and followed nobody until the referee's beat */
      let from = UNCLAIMED
      for (const [by, e] of r.heard.get(n) ?? [])
        if (starters.includes(by) && takes(from, { e, by })) from = { e, by }
      for (const k of [...r.heard.keys()]) if (k <= n) r.heard.delete(k)
      const s = startRound(mine, from, starters, linked, away)
      r.held = { n, ep: s.held }
      r.running = r.alone = false
      r.runner = null
      if (r.snap?.n !== n) r.snap = null
      if (s.claim) sayRef('claim', s.claim)
    } else if (r.inAt === null || performance.now() - r.inAt >= BACK_WAIT_MS) {
      /* ⚠️ NO HANDOVER IN THE SECOND AFTER MY LABIN. A claim made while my link was out of the
         room never reached me, so what I hold may be stale: UNCLAIMED, if I was out when the round
         began, or a referee who has since gone. The tell my labin sent is how I ask, and the back
         from whoever holds newer is on its way. Claiming first took the role with my lower id over
         the claim everybody else held (`takes`, same epoch): from UNCLAIMED that claim had no
         snapshot, so it was a first one, a second `go`, and the round started again from nothing
         on every tab (measured: Dee's countdown moved 3 s on and the score went from 3 back to 1,
         from a one-second blip); from a gone referee it resumed from my last snapshot, from
         before my link dropped, and the score went back. Waiting costs a round whose role is
         really free one second more, and the timer set at the labin settles once it is over */
      const claim = handover(mine, r.held.ep, starters, linked, away)
      if (claim) {
        r.held = { n, ep: claim }
        r.runner = null
        sayRef('claim', claim)
      }
    }

    /* who runs: of my account's sockets in the room, the oldest that is not away, until it goes */
    const held = r.held
    const ours = held.ep.by === mine && held.ep.e >= 1 && r.broke !== n
    const sock = room.sock
    const links = room.links ?? new Map<string, string>()
    const up = (s: string) => links.has(s) && r.away.get(s) !== true
    const olders = [...room.before].filter((s) => links.get(s) === mine)
    const newers = [...links.keys()].filter((s) => links.get(s) === mine && !room.before.has(s))
    const others = [...links.values()].some((u) => u !== mine)
    /* following another socket of mine that has said it is shown: my account's game is on it,
       so whatever this tab paused is not the game any more. ⚠️ SAID, NOT MERELY UP: back in the
       room every away is forgotten until it is said again, so for a round trip a hidden sibling
       reads as up and is followed while my paused game is still the only one. Let go then, it
       came back when the sibling's away did, as a move: lost with no snapshot heard, rewound to
       the last one with some */
    const seen = (s: string) => {
      if (r.away.get(s) === false) r.paused = null
    }
    /* follow another socket of mine. Only with somebody else in the room: alone, the relay
       carries nothing between my tabs, and each runs a copy of its own */
    const toSibling = (s: string) => {
      r.runner = s
      r.sibling = n
      seen(s)
    }
    if (!ours || sock === null || r.hidden) {
      if (!ours) {
        r.runner = null
        r.paused = null
      } else if (r.running) {
        const next = olders.find(up) ?? newers.find(up)
        if (next !== undefined && others) toSibling(next)
        else {
          /* ⚠️ A GAME THAT STOPS HERE WITH NO OTHER SOCKET OF MINE TO TAKE IT IS STILL IN
             MEMORY: my link dropped under it, or my tab hid with no other socket of mine able to
             take the round. It waits, and goes on in place if this tab runs it again under the
             same claim; another account taking the round on changes the claim, which lets go of
             it. A tab that hid and came back used to claim again from nothing, its score back at
             0 (Evan's audit, catch 2) */
          r.runner = next ?? null
          r.paused = `${n}:${held.ep.e}`
        }
      }
      r.running = false
      return show()
    }
    if (r.running) {
      if (r.alone && others) {
        /* somebody else let in: only the oldest of mine keeps running */
        r.alone = false
        const older = olders.find(up)
        if (older !== undefined) {
          r.running = false
          r.runner = older
        }
      }
      return show()
    }
    if (others) {
      if (r.runner !== null && r.runner !== sock && up(r.runner)) {
        seen(r.runner)
        return show()
      }
      const older = olders.find(up)
      if (older !== undefined) {
        toSibling(older)
        return show()
      }
    }
    /* this tab runs the round from here */
    r.running = true
    r.alone = !others
    r.runner = sock
    const g = gameRef.current
    /* ⚠️ THE EPOCH DOES NOT SAY WHETHER THE GAME HAS BEGUN. A move inside my account claims
       nothing, so it stays at 1, and with no snapshot heard yet this tab read the move as the
       round's first run: the toy started again from nothing in the middle of play, and nothing
       was reported or said. A tab that had not believed the `go` sent a second one as well, and
       every tab counted down again (Evan's audit, catch 2). So the game has begun once the `go`
       this tab believed is over, or, believing none, once this tab has followed another socket
       of mine this round, which may not have started it yet (OPEN-DECISIONS 35c). A move with
       nothing to resume from is then lost, as when another account takes over. ⚠️ NEVER WITH
       NOBODY ELSE IN THE ROOM: then nothing crosses between my tabs, each runs a copy of its own,
       and a tab that starts running is starting its own copy, not taking the game over. Counted
       as begun there, a tab left alone when the only other account blipped or closed its toy
       reported lost the round my other tab was still playing */
    const go = r.go?.n === n ? r.go : null
    const begun = others && (go ? performance.now() >= go.at + go.ms : r.sibling === n)
    const fresh = held.ep.e === 1 && r.snap === null && !begun
    if (r.paused === `${n}:${held.ep.e}`) {
      /* my own link came back, or my tab was shown again, with nobody else having taken the
         round: the game never left */
      r.paused = null
    } else if (fresh) {
      if (r.go?.n !== n) {
        r.go = { n, at: performance.now(), ms: GO_MS }
        linkRef.current.send({ v: 1, g: sub, r: n, t: 'go', e: held.ep.e, ms: GO_MS })
        say(startingSaid(GO_MS / 1000))
      }
      if (g?.onClaim?.(n, null) === false) report(n, { stopped: 'lost' })
    } else {
      /* ⚠️ THE GAME MOVED HERE: it resumes from the latest snapshot heard, or it is lost */
      const ok = r.snap !== null && g?.onClaim?.(n, r.snap.s) !== false
      if (!ok) report(n, { stopped: 'lost' })
    }
    show()
  }, [awayNow, report, say, sayRef, sub])

  /* the settle at the end of BACK_WAIT_MS after a labin, which nothing else may render for.
     ⚠️ IT ENDS THE WAIT ITSELF, NEVER BY ASKING THE CLOCK: a timer can fire early by the clock it
     is compared with (setTimeout(1000) measured 999.90 ms in Chromium, 999.22 in Node), and the
     settle it made then refused the handover, with nothing else due until the next beat */
  const backWait = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(
    () => () => {
      if (backWait.current !== null) clearTimeout(backWait.current)
    },
    [],
  )

  // what the link hears: who is in the room, and the bodies
  useEffect(() => {
    const offRoom = link.onRoom((f: LinkFrame) => {
      const r = R.current
      const c = tableRef.current
      if (f.type === 'labin') {
        r.away.clear()
        r.inAt = performance.now()
        if (backWait.current !== null) clearTimeout(backWait.current)
        backWait.current = setTimeout(() => {
          backWait.current = null
          R.current.inAt = null
          settle()
        }, BACK_WAIT_MS)
        /* my link is in: tell what I hold for the round on, UNCLAIMED included, which is how an
           arrival asks; and say my away again */
        if (c?.round.phase === 'on' && r.held?.n === c.round.n) {
          const t = retell(r.held.ep, f)
          if (t) sayRef('tell', t)
        }
        sayAway()
      } else if (f.type === 'lab-here') sayAway()
      else r.away.delete(f.from)
      settle()
    })
    const offBody = link.onBody((b, from, uid) => {
      const r = R.current
      const c = tableRef.current
      if (!c) return
      const round = c.round
      const on = round.phase === 'on'
      if (b.t === 'away') {
        r.away.set(from, b.away)
        return settle()
      }
      if (b.t === 'ref') {
        if (on && b.r === round.n && r.held?.n === round.n) {
          if (!believeRef(b, uid, round.starters)) return
          const was = r.held.ep
          const h = hear(was, { e: b.e, by: b.by }, b.said)
          if (h.held !== was) {
            r.held = { n: round.n, ep: h.held }
            r.runner = null
          }
          /* ⚠️ a back goes to the account the relay says told it, never to the `by` it named */
          if (h.say === 'back') sayRef('back', h.held, uid)
          else if (h.say === 'tell') sayRef('tell', h.held)
          return settle()
        }
        /* a claim to a round I have not started yet: kept until I start it, the next round's or
           the one my own table holds for the pace */
        if (b.r !== round.n + 1 && !(on && b.r === round.n)) return
        /* ⚠️ ONLY ITS CLAIMANT'S OWN WORD, WHATEVER WAS SAID AND AT ANY EPOCH. Nothing here can
           check a frame against the starters or what I hold, and `takes` ranks a higher epoch
           first, so a tell or back from anybody else naming anybody was kept ahead of the real
           claim (Evan's audit, catch 1): {5, Ann} from a watcher blinded the tab to Ann's game
           until her beat; {2, Ann} sent to Ann herself, or {1, Dee} naming a starter who is away,
           made her start holding a claim she never made and report the round lost. An epoch test
           does not close it and drops a real handover claim at e=2 to a slow tab. What this
           refuses with it is a third party's honest relay of somebody's claim: the one repair
           when the relay had dropped that claim to me, or when my link was out of the room as
           it was made and my start then claims at once (the doc's step 6, For Evan 33;
           OPEN-DECISIONS 35a, 35g) */
        if (uid !== b.by) return
        /* each claimant's highest epoch; one of 0 is UNCLAIMED's, kept by nobody */
        const by = r.heard.get(b.r) ?? new Map<string, number>()
        if (b.e > (by.get(b.by) ?? 0)) r.heard.set(b.r, by.set(b.by, b.e))
        return
      }
      if (b.t === 'in') {
        if (!on || b.r !== round.n || !r.running) return
        if (!round.starters.includes(uid)) return
        return gameRef.current?.onBody?.(b, from, uid)
      }
      if (!believeGame(b, uid, r.held, round)) return
      if (b.t === 'go') {
        r.go = { n: round.n, at: performance.now(), ms: b.ms }
        say(startingSaid(Math.ceil(b.ms / 1000)))
        settle()
      } else if (b.t === 'snap') {
        /* heard from another tab, so the game went on without this one's copy */
        r.snap = { n: round.n, s: b.s }
        r.paused = null
      }
      gameRef.current?.onBody?.(b, from, uid)
    })
    return () => {
      offRoom()
      offBody()
    }
  }, [link, settle, sayAway, sayRef, say])

  // my own away: said to the room as it happens
  useEffect(() => {
    const r = R.current
    if (r.hidden === hidden) return
    r.hidden = hidden
    if (linkRef.current.peek().sock !== null) sayAway()
    settle()
  }, [hidden, sayAway, settle])

  // after every render: a sentence the link said, a round starting, a handover, who runs
  useEffect(() => {
    const r = R.current
    const ls = link.said
    if (ls && ls.n !== r.linkSaid) {
      r.linkSaid = ls.n
      say(ls.words)
    }
    settle()
  })

  // the beat, while a round is on and my link is in: the holder re-tells, everybody says away
  const roundOn = table?.round.phase === 'on'
  const inRoom = link.state.k === 'in'
  useEffect(() => {
    if (!roundOn || !inRoom) return
    const t = setInterval(() => {
      const r = R.current
      if (r.running && r.held) sayRef('tell', r.held.ep)
      sayAway()
    }, BEAT_MS)
    return () => clearInterval(t)
  }, [roundOn, inRoom, sayRef, sayAway])

  // a round that left `on`: a link that gave up during it comes back by itself; the toy is told
  const n = table?.round.n ?? 0
  const phase = table?.round.phase
  const wasOn = useRef(false)
  useEffect(() => {
    if (phase === 'on') {
      wasOn.current = true
      return
    }
    if (!wasOn.current) return
    wasOn.current = false
    linkRef.current.roundOver()
  }, [phase, n])
  useEffect(() => {
    const r = R.current
    const c = tableRef.current
    if (!c || c.round.phase !== 'over' || r.held?.n !== c.round.n || r.told.has(c.round.n)) return
    r.told.add(c.round.n)
    gameRef.current?.onOver?.(c.round.n, c.round.result)
  }, [phase, n])

  /* ── what the rest of the site reads ───────────────────────────────────────────────────── */

  const r = R.current
  const stopped: Stopped | null = !table
    ? null
    : table.round.phase === 'over'
      ? (readStopped(table.round.result)?.stopped ?? null)
      : table.round.phase === 'on' && r.broke === table.round.n
        ? 'broke'
        : null
  const starter = !!me && !!table && roundOn && table.round.starters.includes(me)
  const holding = live && starter && stopped === null && link.state.k !== 'gave-up'
  const heldNow = r.held && table && r.held.n === table.round.n ? r.held.ep : null
  const begun = !!table && roundOn && ((heldNow?.e ?? 0) >= 1 || r.go?.n === table.round.n)
  const playing = holding && begun
  const seated = live && table && roundOn ? humans(table.round.starters) : null
  const seatedKey = seated ? seated.join(',') : null

  useEffect(() => {
    if (!holding) return
    heldSeat.set(sub)
    return () => heldSeat.clear(sub)
  }, [holding, sub])
  useEffect(() => {
    if (!playing) return
    livePlay.set(sub)
    return () => livePlay.clear(sub)
  }, [playing, sub])
  useEffect(() => {
    if (seatedKey === null) return
    liveSeats.set(sub, seatedKey ? seatedKey.split(',') : [])
    return () => liveSeats.clear(sub)
  }, [seatedKey, sub])

  const links = link.links
  const linked = useMemo(() => (me ? linkedOf(links, me) : new Set<string>()), [links, me])
  const away = awayNow()
  /* ⚠️ NOT SOMEBODY WHO HAS JUST LEFT THE CALL: their socket follows them out of the room a moment
     later, and naming them in that moment says aloud that a friend who closed a tab is "connected
     to this game but isn't on the call" (measured on the stub, every close) */
  const nowMs = performance.now()
  const offCallNow = [...new Set(links?.values() ?? [])].filter((u) => {
    if (u === me || onCall.has(u)) return false
    const left = leftCall.current.get(u)
    return left === undefined || nowMs - left >= OFF_CALL_GRACE_MS
  })
  const offKey = offCallNow.join(',')
  const offCall = useMemo(() => (offKey ? offKey.split(',') : []), [offKey])
  /* and a name kept back is shown once the grace is over, if they are still in the room */
  const graceEnds = [...new Set(links?.values() ?? [])]
    .map((u) => leftCall.current.get(u))
    .filter((t): t is number => t !== undefined && nowMs - t < OFF_CALL_GRACE_MS)
  const nextGrace = graceEnds.length ? Math.min(...graceEnds) + OFF_CALL_GRACE_MS : null
  useEffect(() => {
    if (nextGrace === null) return
    const t = setTimeout(bump, Math.max(0, nextGrace - performance.now()))
    return () => clearTimeout(t)
  }, [nextGrace])
  const view = useMemo<View>(
    () => ({ me: me ?? '', name: (id: string) => names[id] ?? null }),
    [me, names],
  )

  const send = useCallback(
    (b: GameOut, to: string | null = null, key?: string) => {
      const c = tableRef.current
      const rr = R.current
      const sock = linkRef.current.peek().sock
      if (!c || c.round.phase !== 'on' || !rr.held || rr.held.n !== c.round.n || sock === null)
        return
      if (rr.kSock !== sock) {
        rr.kSock = sock
        rr.k = 0
      }
      const head = { v: 1, g: sub, r: c.round.n } as const
      if (b.t === 'in') {
        const ref = to ?? rr.held.ep.by
        if (ref === '') return
        /* ⚠️ NEVER ADDRESSED TO MY OWN ACCOUNT: a frame that reaches only its sender's own tabs is
           dropped by the relay without a word (labDoor.mjs's reachesAnother), so the moves of an
           account's second tab, while its first runs the round, went nowhere. To the room it
           reaches my running tab too, and every other tab drops an `in` it does not run */
        linkRef.current.send(
          { ...head, t: 'in', k: rr.k++, i: b.i },
          ref === meRef.current ? null : ref,
          key,
        )
        return
      }
      /* only the tab that runs the round speaks for its referee */
      if (!rr.running) return
      const e = rr.held.ep.e
      linkRef.current.send(
        b.t === 'snap'
          ? { ...head, t: 'snap', e, k: rr.k++, s: b.s }
          : { ...head, t: 'out', e, k: rr.k++, o: b.o },
        to,
        key,
      )
      if (b.t === 'snap') rr.snap = { n: c.round.n, s: b.s }
    },
    [sub],
  )
  const runStep = useCallback(
    (fn: () => void) => {
      const rr = R.current
      const c = tableRef.current
      if (!c || !rr.running || rr.broke === c.round.n) return
      try {
        fn()
      } catch {
        rr.broke = c.round.n
        rr.running = false
        report(c.round.n, { stopped: 'broke' })
        settle()
      }
    },
    [report, settle],
  )
  const endRound = useCallback(() => {
    const c = tableRef.current
    if (c && c.round.phase === 'on') report(c.round.n, { stopped: 'lost' })
  }, [report])

  return {
    live,
    /* ⚠️ SHUT FROM THE RENDER THE GATE SHUTS IN, not from the effect's cleanup a render later: in
       between, neither live nor shut, LiveTable drew nothing, so its region went and a new one came
       back with GATE_CLOSED already in it, which a screen reader does not announce (found on the
       stub). `table` is still the open one in that render; the cleanup clears it */
    gateShut: gateShut || (!live && table !== null),
    table,
    act: doAct,
    names,
    view,
    link,
    line: lineOf(link.state, performance.now(), starter),
    linked,
    away,
    referee: heldNow,
    runsHere: r.running && roundOn,
    begun,
    starting: r.go && table && r.go.n === table.round.n ? { at: r.go.at, ms: r.go.ms } : null,
    startLocked,
    said: r.said,
    offCall,
    stopped,
    send,
    runStep,
    endRound,
  }
}
