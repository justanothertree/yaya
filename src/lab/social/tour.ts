/**
 * The Lab tour: friends on the same call seeing each other on the Lab's toys, the way players see
 * each other on a board. Pure, so tour.test.ts can ask it without a call or a page —
 * docs/2026-11-22-lab-tour.md has the plan: everything here is a new reading of messages the call
 * already carries, and Follow's `fol` — one optional field on the `where` that already goes out,
 * so a leader can see who follows them (gate.ts's labWhere) — and only the party tour (bus.ts)
 * adds a kind of its own, `bus`.
 */

import type { PartyHere } from '../../party/party'
import type { CursorSkin } from '../../ui/cursorSkin'
import type { Refusal, Verdict } from './gate'
import { playedTogether, toysWith } from './ways'

/**
 * "with Ann", "with Ann and Bo", "with Ann, Bo and Cy", "with Ann, Bo and 2 more" — who is on your
 * toy, said in the line above it, so a phone player scrolled down to the stage can see who is
 * there without scrolling back up to the picker. Empty for nobody: a line that says "with nobody"
 * only states what the screen already does.
 */
export function withWords(names: readonly string[]): string {
  const n = names.length
  if (n === 0) return ''
  if (n === 1) return `with ${names[0]}`
  if (n <= 3) return `with ${names.slice(0, -1).join(', ')} and ${names[n - 1]}`
  return `with ${names[0]}, ${names[1]} and ${n - 2} more`
}

/** where somebody on the call is, as far as the tour may say */
export type Place =
  /** on the toy on your screen */
  | { at: 'with' }
  /** on a toy you can open too */
  | { at: 'toy'; toy: string }
  /** on a toy your Lab does not list — hidden by its owner, or from a newer build */
  | { at: 'other-toy' }
  /** on the Lab page with no toy said: their own gate is shut */
  | { at: 'lab' }
  /** on some other page; the nav's ring already says which, so the tour does not */
  | { at: 'away' }
  /** on the call and saying nothing: not sharing, a hidden tab, or a private page */
  | { at: 'quiet' }

/** somebody on the call, drawn as a token: their colour comes from their id (hueFor) */
export type Shadow = {
  id: string
  name: string
  skin?: CursorSkin
  speaking: boolean
  place: Place
  /** they follow you (their `where` says so, beside their toy): drawn on your screen and no other */
  followsMe: boolean
}

/** what the tour can show: nothing at all, a sentence about why not, or everybody's place */
export type Tour =
  | { why: Refusal | 'not-sharing'; names: string[] }
  | { why: null; me: string; people: Shadow[] }

/**
 * The tour as you may see it.
 *
 * ⚠️ PLACES ONLY UNDER THE TWO CONDITIONS THE PICKER'S DOTS ALREADY NEED: your gate allows (in a
 * call, the room's kind known and not the Lounge, friends loaded, everyone else present your
 * friend) and you are sharing — the party drops everything while you are not, so nobody sees more
 * than they show. When either fails it is the call's own names (the dock shows them already) and
 * the reason, and the gate's refusal comes first, because sharing would not open a shut gate.
 *
 * ⚠️ THE ROSTER IS THE LIST, AND IN ITS OWN ORDER. Somebody the party remembers but the call no
 * longer has is not drawn (onToysNow, the same rule); somebody on the call who says nothing is
 * drawn as quiet rather than left out, because "Ann is here and not sharing" is the true version of
 * that fact. The order is the roster's, never sorted by place: a chip that moved whenever somebody
 * changed toy would take a focused button with it.
 */
export function tourOf(a: {
  inCall: boolean
  onLabPage: boolean
  sharing: boolean
  verdict: Verdict
  /** your own id on the call */
  me: string | null
  /** everybody else on the call, in the call's order */
  roster: readonly { id: string; name: string; speaking: boolean }[]
  here: Readonly<Record<string, Pick<PartyHere, 'route' | 'sub' | 'skin' | 'fol'>>>
  /** the toy on your screen */
  myToy: string | null
  /** whether your Lab lists a toy, so Go can open it */
  openable: (toy: string) => boolean
}): Tour | null {
  if (!a.inCall || !a.onLabPage) return null
  const others = a.roster.filter((p) => p.id !== a.me)
  const names = others.map((p) => p.name.slice(0, 40))
  if (!a.verdict.allowed) return a.verdict.why === 'no-call' ? null : { why: a.verdict.why, names }
  if (!a.sharing || !a.me) return { why: 'not-sharing', names }
  const people = others.map((p): Shadow => {
    const h = a.here[p.id]
    return {
      id: p.id,
      name: p.name.slice(0, 40),
      ...(h?.skin ? { skin: h.skin } : {}),
      speaking: p.speaking,
      place: placeOf(h, a.myToy, a.openable),
      /* ⚠️ ONLY WHERE PLACES ARE DRAWN AT ALL — your gate open, you sharing, them on the roster —
         and only about you: "Bo follows Ann" is never drawn on Cy's screen, though Cy's party may
         hold it (a `where` reaches the whole channel; gate.ts's labWhere keeps that channel to
         friends of both) */
      followsMe: h?.route === 'lab' && !!h.sub && h.fol === a.me,
    }
  })
  return { why: null, me: a.me, people }
}

/** everybody who follows you: the one list behind every figure about it (the lead line, leadSaid) */
export const followersOf = (people: readonly Shadow[]) => people.filter((p) => p.followsMe)

/**
 * "Bo is following you.", "Bo and Cy are following you.", "Bo, Cy and 3 others are following you."
 *
 * ⚠️ NOTHING AT NOUGHT, AND NEVER "NOBODY IS FOLLOWING YOU": a friend on an older build follows
 * without saying so (its `where` has no `fol`), so a zero here would be a claim this screen cannot
 * make. It says who it knows follows, and only that.
 */
export const followersWords = (names: readonly string[]) =>
  names.length ? `${peopleWords(names)} ${names.length === 1 ? 'is' : 'are'} following you.` : ''

/** why a follower cannot come to a toy the owner hid: it is in no friend's Lab (catalog.ts's listed) */
const HIDDEN_WHY = "this toy is hidden, so it isn't in your friends' Labs."
/** followers who are not with you on a toy the owner hid: they cannot open it, so they wait */
const cantCome = (people: readonly Shadow[]) =>
  followersOf(people).filter((p) => p.place.at !== 'with')

/**
 * The leader's line in the strip: who follows them now, from followersOf.
 *
 * ⚠️ ON A TOY THE OWNER HID (`hidden`: not in `rollable`, so only an admin's Lab lists it), IT SAYS
 * WHO CANNOT COME. Evan, opening one, stranded every follower in silence: each waited on "a toy
 * that isn't in your Lab" and his own line said only that they followed (measured 29 Nov 2026,
 * docs/2026-11-22-lab-tour.md, "Bring friends"). A follower already with you came — an admin can
 * open it — so they are only following. Still nothing at nought.
 */
export function leadWords(people: readonly Shadow[], hidden = false): string {
  if (!hidden) return followersWords(followersOf(people).map((p) => p.name))
  const away = cantCome(people).map((p) => p.name)
  const came = followersOf(people)
    .filter((p) => p.place.at === 'with')
    .map((p) => p.name)
  const cant = away.length
    ? `${peopleWords(away)} ${away.length === 1 ? 'is' : 'are'} following you, but can't come: ${HIDDEN_WHY}`
    : ''
  return [followersWords(came), cant].filter(Boolean).join(' ')
}

/** what the leader's screen reader has been told about a hidden toy: which, and about whom */
export type CantComeHeard = { toy: string; ids: ReadonlySet<string> } | null

/**
 * The leader's screen reader on a toy the owner hid: "Josh can't follow you here: this toy is
 * hidden, so it isn't in your friends' Labs." — once per arrival, and once more for each follower
 * who starts following while you are there. `people` null is a strip not showing places a moment
 * (your tab hidden, your gate shut): that is not an arrival, so nothing is forgotten by it.
 */
export function cantComeSaid(
  heard: CantComeHeard,
  toy: string,
  hidden: boolean,
  people: readonly Shadow[] | null,
): { heard: CantComeHeard; text: string | null } {
  const here = heard && heard.toy === toy ? heard : { toy, ids: new Set<string>() }
  if (!hidden) return { heard: here === heard ? heard : { toy, ids: new Set() }, text: null }
  if (!people) return { heard: here, text: null }
  const fresh = cantCome(people).filter((p) => !here.ids.has(p.id))
  if (!fresh.length) return { heard: here, text: null }
  const names = fresh.map((p) => p.name)
  return {
    heard: { toy, ids: new Set([...here.ids, ...fresh.map((p) => p.id)]) },
    text: `${peopleWords(names)} can't follow you here: ${HIDDEN_WHY}`,
  }
}

/**
 * Whether the one you follow can see that you follow them now: exactly when your `where` says
 * `fol` (gate.ts's labWhere) — beside your toy, while they show theirs. followStep reaches `go`,
 * `offer` and the waits `with`, `unopenable`, `solo`, `settling` and `crossed` only once the
 * leader's toy is known, and stops or waits before it otherwise — so a follower waiting out a toy
 * they would each play alone is still seen following. ⚠️ AND NEVER FROM A HIDDEN TAB, which sends
 * `gone` and no `where` at all: followStep answers `with`, `unopenable` and `solo` before it asks
 * whether you are hidden, so that is asked here.
 */
export function leaderSees(s: FollowStep, hidden = false): boolean {
  if (hidden) return false
  if (s.do === 'go' || s.do === 'offer') return true
  if (s.do === 'stop') return false
  return (
    s.why === 'with' ||
    s.why === 'unopenable' ||
    s.why === 'solo' ||
    s.why === 'settling' ||
    s.why === 'crossed'
  )
}

/**
 * How long a friend has to be seen not following you before that means they stopped: a follower's
 * heartbeat — party.ts's HERE_MS, five seconds — and a second for the wire. Every `where` they send
 * while following says `fol`, so a stop that has lasted this long is one.
 */
export const LEAD_SETTLE_MS = 6000

/**
 * Who the leader's screen reader has been told follows them, each with since when they have been
 * seen here not following (null: following, quiet, or not seen since your screen last showed
 * places). Kept by the caller and handed back.
 */
export type LeadHeard = ReadonlyMap<string, number | null>

/**
 * What the leader's screen reader hears: a follow starting, once — "Bo is following you." —
 * and nothing else. `people` null is a strip that may not show places, or a tab nobody is looking
 * at; `now` is when it is asked.
 *
 * ⚠️ STARTS, NEVER STOPS. A stop is said by the line going, and at the moment somebody boards your
 * tour their `where` drops `fol` before your state naming them arrives — a stop said then would be
 * about somebody who has just joined you. And a person gone QUIET is kept: a hidden tab says `gone`,
 * and its return is not a new follow. Somebody who left the call is let go at once, and so is
 * somebody who has been here and not following for LEAD_SETTLE_MS — so following again is said
 * again.
 * ⚠️ NOT LET GO SOONER, BECAUSE ONE WORD WITHOUT `fol` IS NOT A STOP. One person on the call from
 * two tabs is one id (party.ts keys `here` by sender), and Ann holds whichever tab spoke last: the
 * one following, then the one on Swarm, then the first again, every HERE_MS — measured on the dev
 * call, 28 Nov 2026, "Bo is following you." said every five seconds while he never stopped. So a
 * Stop and a Follow again inside LEAD_SETTLE_MS is one follow to the screen reader, while the line,
 * which shows what is true each moment, shows both.
 * ⚠️ AND NOTHING IS LET GO ON WHAT WAS HEARD WHILE YOU WERE NOT SHOWING. Your own tab hidden, your
 * gate shut a moment, your Lab left for another page: each makes every follower's `where` drop
 * `fol` for a beat, because they follow only somebody showing a toy — so every clock starts again
 * when your screen shows places again, and a follow carrying on is not said twice.
 */
export function leadSaid(
  heard: LeadHeard,
  people: readonly Shadow[] | null,
  now: number,
): { heard: LeadHeard; text: string | null } {
  /* seen here not following for long enough, while your screen showed places: a stop */
  const stopped = (since: number | null) => since !== null && now - since >= LEAD_SETTLE_MS
  const next = new Map<string, number | null>()
  const by = new Map((people ?? []).map((p) => [p.id, p]))
  for (const [id, since] of heard) {
    if (stopped(since)) continue
    if (!people) {
      next.set(id, null)
      continue
    }
    const p = by.get(id)
    /* left the call */
    if (!p) continue
    next.set(id, p.followsMe || p.place.at === 'quiet' ? null : (since ?? now))
  }
  const fresh = people ? followersOf(people).filter((p) => !next.has(p.id)) : []
  for (const p of fresh) next.set(p.id, null)
  const same = next.size === heard.size && [...next].every(([id, at]) => heard.get(id) === at)
  return {
    heard: same ? heard : next,
    text: fresh.length ? followersWords(fresh.map((p) => p.name)) : null,
  }
}

function placeOf(
  h: Pick<PartyHere, 'route' | 'sub'> | undefined,
  myToy: string | null,
  openable: (toy: string) => boolean,
): Place {
  if (!h) return { at: 'quiet' }
  if (h.route !== 'lab') return { at: 'away' }
  if (!h.sub) return { at: 'lab' }
  if (h.sub === myToy) return { at: 'with' }
  return openable(h.sub) ? { at: 'toy', toy: h.sub } : { at: 'other-toy' }
}

/** "Ann", "Ann and Bo", "Ann, Bo and Cy", "Ann, Bo, Cy and Dee", "Ann, Bo and 3 others" */
export function peopleWords(names: readonly string[]): string {
  const n = names.length
  if (n === 0) return ''
  if (n === 1) return names[0]
  if (n <= 4) return `${names.slice(0, -1).join(', ')} and ${names[n - 1]}`
  return `${names[0]}, ${names[1]} and ${n - 2} others`
}

/**
 * Why the tour cannot show places, in a sentence — the first time the gate's reason is said
 * anywhere. ⚠️ THE STRANGER SENTENCE NAMES NOBODY: "someone here is not your friend" is the
 * whole of what the screen may say, and the names beside it would say who.
 */
export function whyWords(why: Refusal | 'not-sharing', names: readonly string[]): string {
  switch (why) {
    case 'lounge':
      return 'Lounge calls never show which toy anyone is on.'
    case 'stranger':
      return "Someone in this call isn't on your friends list, so the Lab keeps toys to itself."
    case 'room-unknown':
      return "This call didn't say what kind of room it is, so the Lab keeps toys to itself."
    case 'friends-unknown':
      return 'Toys stay private until your friends list has loaded.'
    case 'alone':
      return 'Nobody else is in the call yet.'
    case 'no-call':
      return ''
    case 'not-sharing': {
      /* ⚠️ IT NAMES EVERYTHING THE SWITCH SHARES, AND WITH WHOM, because the switch is the call's
         (CallDock's 🫱), not the Lab's. Its audience is the CALL — everyone on it, and anyone who
         joins later — not the people named here: the pointer and the page go to the whole call,
         any window you open with them, and the toy only while everyone present is your friend
         (gate.ts). A sentence that said "share with them" about the friends here now would
         describe a smaller audience than the switch has. It ends with the call (together.ts). */
      const who = peopleWords(names)
      const lead = who ? `${who} ${names.length === 1 ? 'is' : 'are'} in the call. ` : ''
      return `${lead}Press 🫱 in the call bar to share with everyone on the call, including anyone who joins later: your pointer, the page you're on and anything you open, and which toy, while everyone here is your friend. It lasts until the call ends; you'll see theirs once they share too.`
    }
  }
}

/** where somebody is, in the words a chip uses under their name */
export function placeWords(place: Place, toyName: (toy: string) => string): string {
  switch (place.at) {
    case 'with':
      return 'with you'
    case 'toy':
      return `on ${toyName(place.toy)}`
    case 'other-toy':
      return "on a toy that isn't in your Lab"
    case 'lab':
      return 'in the Lab'
    case 'away':
      return 'elsewhere on the site'
    case 'quiet':
      return 'not showing where they are'
  }
}

/**
 * The phone's one line for the whole call: "Bo with you · Ann on Chess". Everybody who is saying
 * where they are, in the roster's order; the quiet are left to the open list, and when nobody else
 * is saying anything the line says so rather than going blank — an empty line under a heading
 * reads as a broken one.
 *
 * ⚠️ "QUIET" NEVER SAYS WHY. Not sharing, a hidden tab and a private page all look the same from
 * here, and must: party.ts makes a private page indistinguishable from switching sharing off, so
 * the words cannot claim "not sharing" about somebody who is.
 */
export function summaryOf(people: readonly Shadow[], toyName: (toy: string) => string): string {
  const said = people.filter((p) => p.place.at !== 'quiet')
  if (!said.length) return people.length ? 'Nobody else is showing where they are' : ''
  return said
    .map((p) => {
      const at = p.place
      if (at.at === 'with') return `${p.name} with you`
      if (at.at === 'toy') return `${p.name} on ${toyName(at.toy)}`
      if (at.at === 'other-toy') return `${p.name} on another toy`
      if (at.at === 'lab') return `${p.name} in the Lab`
      return `${p.name} elsewhere`
    })
    .join(' · ')
}

/**
 * The 22 toys with a call table (useLabRoom): arriving on one opens its room, which sends more than
 * a `where`. The toys ways.ts marks live — written there once, and held to every toy's source by
 * ways.test.ts, so a list nobody checks cannot drift the first time a toy gains a table.
 */
export const ROOM_TOYS: ReadonlySet<string> = new Set(toysWith('live'))
/**
 * The toys whose friends' best runs ride beside yours on a call (useCallGhosts): arriving on one
 * asks the call for them, which is one send more than the `where`. ways.ts marks them, and
 * ways.test.ts holds that to every toy's source.
 */
export const GHOST_TOYS: ReadonlySet<string> = new Set(toysWith('ghosts'))
/**
 * The toys with a live table (step 6's useLiveTable): the game itself runs in one tab and reaches
 * the others through the relay, and arriving on one seats you through the call. Hand-written, and
 * held to the sources by the census in ways.test.ts, which reads which toys call the table's hook.
 *
 * Empty in this build, so the live table ships dark. Spades is left off it until its own half
 * lands (6A, question 6): a toy goes on this list in the same commit as its call to the hook.
 */
export const LIVE_TOYS: ReadonlySet<string> = new Set<string>([])
/**
 * The toys a tour never stops at, each with its reason — the rule every reader of the wire asks:
 * the host refuses a roll that names one, and every reader a state that does (bus.ts's facesFit
 * and readState). What this build itself chooses asks `routable`, below, which is stricter.
 *
 * Evan, 27 Nov 2026: "Gust is not a tour stop; keep it out of online play." Its other online
 * surfaces never had it: no call table (ROOM_TOYS, held to the sources by ways.test.ts) and no
 * match by turns (matches/games.ts, and lab-move's own list).
 *
 * ⚠️ TAKING ONE OUT AGAIN IS A WIRE CHANGE: a tab on an older build refuses any state naming it, so
 * a tour that stopped there would stall on that tab until it reloads.
 */
export const NEVER_A_STOP: ReadonlyMap<string, string> = new Map([
  [
    'gust',
    'its puck lives on the GPU and its fluid differs by graphics card, so two machines would each see a different game',
  ],
])
/** whether a tour may stop at this toy: everywhere but NEVER_A_STOP */
export const mayStopAt = (toy: string) => !NEVER_A_STOP.has(toy)
/**
 * Whether this build takes the call to this toy: a stop that may be made, on a toy friends can play
 * together (ways.ts) — Evan, 29 Nov 2026: "Tours and following on a call skip toys with nothing
 * shared … and only route to shared ones." Asked by everything that CHOOSES a toy for the call: 🎲
 * Surprise us (surprise, below), the bus's dice (bus.ts's rollFaces) — and so the dice's own choice
 * and the guide's pick, which are only ever a face — and Follow (followStep's `solo`).
 *
 * ⚠️ NEVER BY WHAT READS THE WIRE, which asks mayStopAt alone: an older build on the same call
 * still rolls and stops at toys nobody shares, and a newer one refusing those states would stall.
 */
export const routable = (toy: string) => mayStopAt(toy) && playedTogether(toy)

/**
 * What one move onto a toy puts on the call, in sends. A plain toy: the `where` any pick sends. A
 * toy with a call table: that, the room's `hello`, and the host's `state` on seeing you arrive and
 * again in answer to the hello — measured on the dev call on 23 Nov 2026 as one `where`, a `hello`
 * and two `state`s (the dev build's StrictMode sends the hello twice, which production does not).
 * A toy with ghosts: the `where` and the ghosts' one ask (useCallGhosts). Its answers are other
 * people's sends, at most one each per ANSWER_MS however many arrive (ghosts.ts), and nobody has a
 * run to answer with on a toy the call has only just reached.
 */
export const sendsFor = (toy: string | undefined) =>
  sendsForIn(toy, { live: LIVE_TOYS, room: ROOM_TOYS, ghost: GHOST_TOYS })

/**
 * How many times a live table says its `hello` again when no table was held 3 s after the first.
 * Owned here, beside the count it costs, and imported by the hook, so the two cannot drift apart
 * (never the other way round: this module ships, and importing the hook from it would ship it).
 */
export const HELLO_RETRIES = 1
/**
 * The most one move onto a live-table toy puts on the call: the `where`, the chairs' `hello`, the
 * host's state on seeing me arrive and its state answering the hello (a call table's four), and
 * for each hello retry, the retry and the state answering it. The retry goes only when nothing
 * answered, so the usual move costs 4; settleMs is given the worst case, which is what keeps a
 * follower at 2.5 messages a second.
 */
export const LIVE_SENDS = 4 + 2 * HELLO_RETRIES

/** sendsFor's pure inside, with the sets passed in, so a test can ask a branch no toy is on yet */
export const sendsForIn = (
  toy: string | undefined,
  sets: { live: ReadonlySet<string>; room: ReadonlySet<string>; ghost: ReadonlySet<string> },
) =>
  !toy ? 1 : sets.live.has(toy) ? LIVE_SENDS : sets.room.has(toy) ? 4 : sets.ghost.has(toy) ? 2 : 1

/**
 * How long a leader's toy has to hold still before a follower is moved: one second for two people,
 * 400 ms more per person, times what a move there costs. A leader clicking through five toys moves
 * followers once.
 *
 * ⚠️ IT GROWS WITH THE CALL, AND WITH THE TOY, BECAUSE THE BILL DOES. Each send is delivered to
 * everybody else, which Realtime meters as N messages for N people. With a follower moved at most
 * once per settleMs(N, s) and a move costing s sends, each follower costs at most
 * s·N / (0.4·N·s) = 2.5 messages a second, whatever the call size and whatever the toy. A flat
 * second would cost 12 a second per follower at the call's cap of twelve, and 48 onto a call table.
 * The first version scaled by people alone and claimed 2.5 for every toy; a review counted the
 * room's handshake, and a measurement put it at four sends. tour.test.ts counts it from the rule.
 */
export const settleMs = (people: number, sends = 1) => Math.max(1000, 400 * people * sends)

/** pressing or typing inside a toy this recently is playing it, and a follow will not pull you out */
export const PLAY_HOLD_MS = 15_000

/**
 * What a move would throw away now, as one word: your seat, else the match you are viewing, else
 * nothing. ⚠️ THE SEAT FIRST WHEN THERE ARE BOTH, and that is a promise the press keeps: a Join
 * labelled for the seat leaves the match with it (useFollow's join asks this same question, so the
 * one button drawn is always one that can be pressed).
 */
export const leavesNow = (seated: boolean, inMatch: boolean): 'seat' | 'match' | undefined =>
  seated ? 'seat' : inMatch ? 'match' : undefined

export type FollowStep =
  /** the follow ends */
  | { do: 'stop'; why: 'left' | 'gate' | 'sharing' }
  /** the follow holds and nothing moves; `at` is when to ask again */
  | {
      do: 'wait'
      why: 'quiet' | 'away' | 'unsaid' | 'with' | 'unopenable' | 'hidden' | 'crossed'
      at?: number
    }
  /** the leader's toy settling until `at`; `stays`: what will hold you once it has (step 4) */
  | { do: 'wait'; why: 'settling'; at: number; stays?: 'seat' | 'match' }
  /** the leader is on a toy you would each play alone (routable): you stay, and the follow holds */
  | { do: 'wait'; why: 'solo'; toy: string; at?: undefined }
  /**
   * the leader moved and you stay, with a Go that keeps the follow. `already`: they did NOT move —
   * the toy is the one they were on when you pressed Follow (followStep's `atPress`), so the words
   * say where they are, never that they went there (bug d, Evan 10 Dec 2026)
   */
  | {
      do: 'offer'
      toy: string
      why: 'seat' | 'match' | 'playing' | 'offered'
      already?: true
    }
  /** move to the leader's toy, keeping the follow */
  | { do: 'go'; toy: string }

/**
 * What following somebody does now. A standing, local, opt-in choice: nobody is moved who did not
 * press Follow, and the leader gets no say in it (shared.ts and together.ts: sharing never makes
 * anybody follow). ⚠️ THE LEADER IS TOLD, AND ONLY THE LEADER (Evan, 26 Nov 2026): your `where`
 * says whom you follow while they show a toy (gate.ts's labWhere), their strip draws it, and you
 * are told they can see it (leaderSees) — the Lab's one exception to shared.ts's "never told", and
 * an audience of one. Checked in this order, and the order is the design:
 *
 * 1. STOP when the follow can no longer mean anything: the leader left the call, your gate shut, or
 *    you stopped sharing — the last two because the leader's toy is no longer yours to see.
 * 2. WAIT, holding the follow, while there is nowhere to go: the leader is quiet (a hidden tab sends
 *    `gone`, so a leader who alt-tabs would otherwise end every follower's tour), on another page,
 *    on the Lab with no toy said, already with you, on a toy your Lab does not list, on a toy you
 *    would each play alone (`solo`: nothing on it is shared, so going there would only move you —
 *    Evan, 29 Nov 2026, "only route to shared ones") — or your own tab is hidden, where a move
 *    would be a surprise waiting for you. ⚠️ `solo` is asked BEFORE a seat, a match or play,
 *    because there is nothing to offer: the follow row has a Stop and no Go, and the leader's own
 *    chip keeps its Go, which is your own pick and ends the follow.
 * 3. WAIT while the leader's toy settles (settleMs, scaled by what a move there costs) — saying
 *    what will hold you after it (`stays`: the seat before the match, as the invite's label does),
 *    so the row never promises "You'll follow" to somebody step 4 will keep (review, 1 Dec 2026).
 *    Never on the toy the leader was on at the press (`atPress`, below): nothing has moved there to
 *    settle, and the row would say "Amy is moving" about somebody standing still.
 * 4. OFFER, never move, when you are in something a move would throw away: a seat in an unfinished
 *    call-table game, or a match you are viewing (the address would be rebuilt without it).
 *    ⚠️ AFTER THE SETTLE (Bring friends, 30 Nov 2026), so a leader clicking through four toys is one
 *    offer and one sentence, not four (measured: four sentences to a seated follower in 600 ms).
 *    The press itself does not settle, so it still offers at once out of a seat.
 * 5. KEEP OFFERING a toy already offered this move: an offer is made once per leader move and you
 *    are never moved later for that toy — but its Join stays above the toy (inviteOf), so the
 *    choice is still yours. Not with Go without asking (`auto`): nothing holds you then but a seat
 *    or a match, so once the game is over you go.
 * 6. WAIT on a crossing: two people who pressed Follow on each other at once would otherwise swap
 *    toys for ever. If the leader has just arrived on the toy you just left for theirs, only the one
 *    whose id sorts first goes; the other waits a moment, and they meet on one toy.
 * 7. OFFER when you were playing the toy in the last 15 s — so a press is never answered by a jump.
 *    Not with `auto`, which is the person saying a jump is what they want.
 * 8. GO.
 *
 * `first` is the press itself: following somebody moves you at once, without settling or the play
 * rule (you pressed Follow; you are not mid-game in the sense that matters), but never out of a seat
 * or a match. It is spent on the first ask, whatever that answers — a press made while the leader is
 * away, or on a toy you would each play alone, is not a standing pass for their next toy minutes
 * later (useFollow): that one settles like any other move.
 *
 * ⚠️ AN OFFER ON THE TOY THE LEADER WAS ON AT THE PRESS IS NOT ABOUT A MOVE (bug d, Evan 10 Dec
 * 2026: "Follow says 'Amy went to Yacht' when Amy never moved"). Pressing Follow from a seat or a
 * match offers the leader's toy at once, and every offer read "Amy went to Yacht" — about somebody
 * who had been there all along. `atPress` is that toy, for as long as the leader names no other
 * (useFollow keeps it; going quiet and coming back is not naming another), and an offer on it says
 * so (`already`) on every ask, not only the first: a seat, a play or the offer itself can hold you
 * on a later ask too, and a flag spent with `first` would turn "is on" into "went to" the next time
 * anything was asked.
 */
export function followStep(a: {
  onRoster: boolean
  gateOpen: boolean
  sharing: boolean
  leader: Pick<PartyHere, 'route' | 'sub'> | undefined
  myToy: string | null
  openable: (toy: string) => boolean
  hidden: boolean
  seated: boolean
  inMatch: boolean
  first: boolean
  /** when the leader's toy last changed, and now, on one clock */
  since: number
  now: number
  /** you and everybody else on the call */
  people: number
  /** when you last pressed or typed inside the toy */
  lastPlay: number
  /** the toy already offered for this leader move */
  offered: string | null
  /**
   * the toy your last move IN THIS FOLLOW took you away from, and when. ⚠️ NEVER ONE MADE WHILE
   * FOLLOWING SOMEBODY ELSE (useFollow drops it when you press Follow): kept across a switch, a
   * friend who had stood on that toy all along read as "you swapped places", and then as having
   * "went to" it (bug d, Evan 10 Dec 2026)
   */
  left?: { toy: string; at: number } | null
  /** the leader's toy when you pressed Follow, while they have named no other since: an offer on
      it is `already` (above) */
  atPress?: string
  /** whether your id sorts before the leader's: on a crossing, the first one goes */
  goesFirst?: boolean
  /** Go without asking (following.ts's followAuto): playing and an earlier offer do not hold you */
  auto?: boolean
}): FollowStep {
  if (!a.onRoster) return { do: 'stop', why: 'left' }
  if (!a.gateOpen) return { do: 'stop', why: 'gate' }
  if (!a.sharing) return { do: 'stop', why: 'sharing' }
  const h = a.leader
  if (!h) return { do: 'wait', why: 'quiet' }
  if (h.route !== 'lab') return { do: 'wait', why: 'away' }
  if (!h.sub) return { do: 'wait', why: 'unsaid' }
  const toy = h.sub
  if (toy === a.myToy) return { do: 'wait', why: 'with' }
  if (!a.openable(toy)) return { do: 'wait', why: 'unopenable' }
  if (!routable(toy)) return { do: 'wait', why: 'solo', toy }
  if (a.hidden) return { do: 'wait', why: 'hidden' }
  const settle = settleMs(a.people, sendsFor(toy))
  if (!a.first && toy !== a.atPress) {
    const ready = a.since + settle
    if (a.now < ready) {
      const stays = leavesNow(a.seated, a.inMatch)
      return { do: 'wait', why: 'settling', at: ready, ...(stays ? { stays } : {}) }
    }
  }
  const offer = (why: Extract<FollowStep, { do: 'offer' }>['why']): FollowStep =>
    toy === a.atPress ? { do: 'offer', toy, why, already: true } : { do: 'offer', toy, why }
  if (a.seated) return offer('seat')
  if (a.inMatch) return offer('match')
  if (a.offered === toy && !a.auto) return offer('offered')
  if (a.left && a.left.toy === toy && !a.goesFirst) {
    const until = a.left.at + 2 * settle
    if (a.now < until) return { do: 'wait', why: 'crossed', at: until }
  }
  if (!a.first && !a.auto && a.now - a.lastPlay < PLAY_HOLD_MS) return offer('playing')
  return { do: 'go', toy }
}

/**
 * How long an invite floats under the nav (BusLine's `is-pinned`) before it sits in its own place
 * above the toy: long enough to be seen by somebody playing at the stage, short enough that it does
 * not cover the top of their game for the rest of it. A game ending under it floats it again.
 */
export const INVITE_PIN_MS = 20_000

/**
 * Join, above the toy (Bring friends, Evan 29 Nov 2026: "when I open a specific toy on a call,
 * followers get a one-tap 'Join Evan in <toy>'"). Drawn in BusLine's slot by useAboveLine.
 */
export type Invite = {
  toy: string
  /** the line's words: "👣 Evan went to Chess", or "👣 Evan is on Chess" when Evan did not move */
  text: string
  /** the button's: "Join Evan in Chess", or what pressing it leaves */
  label: string
  /** what the press leaves — your seat, or the match you are viewing — and nothing else */
  leaves?: 'seat' | 'match'
  /** floating under the nav, for INVITE_PIN_MS: never over a seat or a match */
  pin: boolean
  /** said once, through the strip's one status region */
  said: string
  /** made after a follow you ended yourself: the press follows again, then moves */
  lapsed?: true
}

/** the label of a Join: what it does, and what it leaves when it leaves something */
function joinLabel(name: string, toy: string, leaves: Invite['leaves']) {
  return leaves === 'seat'
    ? `Leave my game and join ${name}`
    : leaves === 'match'
      ? `Leave this match and join ${name}`
      : `Join ${name} in ${toy}`
}

/**
 * The invite for a follow's offer, or null. Only the four offers — a seat, a match, playing, a toy
 * offered already — and nothing else: a wait has nothing to press (the leader quiet, away, unsaid,
 * on a toy you cannot open), a settle or a crossing resolves itself in seconds and would only
 * flash, and a hidden tab is never asked.
 *
 * ⚠️ THE LABEL IS ABOUT NOW, NOT ABOUT THE OFFER. `seated` and `inMatch` are read at the moment of
 * asking: an offer made while you were playing, asked again after you sat down, says it leaves your
 * game — and the press itself checks again (useFollow's join), because a label is only true at the
 * moment it was drawn.
 * ⚠️ AND NEVER TO A TOY NOBODY SHARES (routable): followStep waits there (`solo`), and the invite
 * asks for itself, so an offer from anywhere else cannot invite you to play alone.
 */
export function inviteOf(
  s: FollowStep | null,
  a: {
    name: string
    toyName: (toy: string) => string
    seated: boolean
    inMatch: boolean
    /** when the offer was made, or the game under it ended: it floats from then */
    madeAt: number
    now: number
  },
): Invite | null {
  if (!s || s.do !== 'offer' || !routable(s.toy)) return null
  const t = a.toyName(s.toy)
  /* where the leader is, when they did not move (followStep's `already`) */
  const news = `${a.name} ${s.already ? 'is on' : 'went to'} ${t}`
  const leaves = leavesNow(a.seated, a.inMatch)
  const label = joinLabel(a.name, t, leaves)
  const why =
    leaves === 'seat'
      ? "You're in a game here, so you stayed"
      : leaves === 'match'
        ? "You're watching a match here, so you stayed"
        : 'You stayed'
  return {
    toy: s.toy,
    text: `👣 ${news}`,
    label,
    ...(leaves ? { leaves } : {}),
    pin: !leaves && a.now < a.madeAt + INVITE_PIN_MS,
    said: `${news}. ${why}: ${label} is above the toy.`,
  }
}

/** the one invite after a lapsed follow, once lapsedInviteOf says `invite` */
export function lapsedInvite(
  toy: string,
  a: {
    name: string
    toyName: (toy: string) => string
    seated: boolean
    inMatch: boolean
    madeAt: number
    now: number
  },
): Invite {
  const t = a.toyName(toy)
  const leaves = leavesNow(a.seated, a.inMatch)
  const label = joinLabel(a.name, t, leaves)
  return {
    toy,
    text: `👣 ${a.name} opened ${t}`,
    label,
    ...(leaves ? { leaves } : {}),
    pin: !leaves && a.now < a.madeAt + INVITE_PIN_MS,
    said: `${a.name} opened ${t}. ${label} is above the toy.`,
    lapsed: true,
  }
}

export type LapseStep =
  /** the lapse is over: nothing more will come of it */
  | { do: 'forget' }
  /** nothing to invite you to yet; `at` is when to ask again */
  | { do: 'wait'; at?: number }
  | { do: 'invite'; toy: string }

/**
 * One invite after a follow that LAPSED — ended by your own pick, or by leaving the Lab, never by
 * Stop, the bus, the gate, sharing or the leader leaving (useFollow): the next time the leader
 * settles on a different toy you can open and play together, "👣 Evan opened Hearts" with Join,
 * which follows again. Josh, 29 Nov 2026, had picked a toy himself, and from then on nothing on
 * his screen said where Evan went.
 *
 * ONE: once invited, the invite stands while the leader stays, and the lapse is forgotten the
 * moment they name another toy — a follow you ended is not a standing subscription to their every
 * move. Gone quiet or away is not naming another toy, as in a follow (useFollow's lastNamed). The
 * toy they were on when the follow lapsed is never invited to: you left it.
 * Every guard is followStep's, and the same settle.
 * ⚠️ AND AN INVITE MADE IS ASKED AGAIN, NOT ONLY KEPT (review, 1 Dec 2026): your Lab can stop
 * listing its toy after it was made — the catalog answering after mount — and a Join to a toy your
 * Lab does not list opened its first toy under an address naming the other. It waits while that
 * lasts and stands again, still the one invite, if the toy comes back. (`routable` is not asked
 * again: it belongs to the toy, and this build's answer for it cannot change.)
 */
export function lapsedInviteOf(a: {
  onRoster: boolean
  gateOpen: boolean
  sharing: boolean
  leader: Pick<PartyHere, 'route' | 'sub'> | undefined
  myToy: string | null
  openable: (toy: string) => boolean
  /** your own tab */
  hidden: boolean
  /** the leader's toy when the follow lapsed */
  declined: string | undefined
  /** the toy already invited to, once there is one */
  invited: string | null
  /** when the leader's toy last changed, and now, on one clock */
  since: number
  now: number
  people: number
}): LapseStep {
  if (!a.onRoster || !a.gateOpen || !a.sharing) return { do: 'forget' }
  const h = a.leader
  if (!h || h.route !== 'lab' || !h.sub) return { do: 'wait' }
  const toy = h.sub
  if (toy === a.myToy) return { do: 'wait' }
  if (a.invited !== null) {
    if (toy !== a.invited) return { do: 'forget' }
    return a.hidden || !a.openable(toy) ? { do: 'wait' } : { do: 'invite', toy }
  }
  if (toy === a.declined || !a.openable(toy) || !routable(toy) || a.hidden) return { do: 'wait' }
  const ready = a.since + settleMs(a.people, sendsFor(toy))
  if (a.now < ready) return { do: 'wait', at: ready }
  return { do: 'invite', toy }
}

/**
 * 🎲 Surprise us: a toy chosen at random for the call to go to — any toy your Lab lists that friends
 * can play together (routable), except the one on screen, from the kind brought forward when a
 * filter is set, or from all of them when that kind has none. Null when there is nowhere else to
 * go. `rand` is a parameter so a test can seed it; the button passes Math.random.
 *
 * It is a pick like any other, so it ends your own follow and anybody following you comes along —
 * which is the point: the dice are how a leader takes the call somewhere nobody chose.
 */
export function surprise(
  ids: readonly string[],
  current: string,
  kindOf: (id: string) => string | undefined,
  filter: string,
  rand: () => number,
): string | null {
  const others = ids.filter((id) => id !== current && routable(id))
  if (!others.length) return null
  const kind = filter === 'all' ? others : others.filter((id) => kindOf(id) === filter)
  const pool = kind.length ? kind : others
  return pool[Math.min(pool.length - 1, Math.floor(rand() * pool.length))]
}
