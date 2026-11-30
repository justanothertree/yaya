/**
 * Whether the Lab may tell a call which toy you are on, and later where your pointer is on it.
 *
 * ⚠️ FRIENDS ONLY, AND CHECKED BY THE SENDER (Evan, 13 Nov). A call's channel admits more than
 * friends — the Lounge, a circuit, a profile owner's friends who are not each other's — and a
 * broadcast reaches everybody on the channel, so the only place "friends only" can be kept is
 * before anything is sent. The rule: everyone else present is an accepted friend of yours. A
 * circuit-mate counts only if they are a friend as well; the Lounge never counts.
 *
 * ⚠️ IT FAILS CLOSED. Not in a call, a room whose kind was never said, friends not loaded yet or
 * failed to load, nobody else there: each is "not allowed", never "nobody objected". The party's
 * own page-and-pointer sharing is unchanged by this; this gates only what the Lab adds.
 *
 * Pure, so gate.test.ts asks it every case without a call.
 */

import type { RoomKind } from '../../voice/voiceSession'
import type { PartyHere } from '../../party/party'
export type { RoomKind }
export type Refusal =
  | 'no-call'
  | 'room-unknown'
  | 'lounge'
  | 'friends-unknown'
  | 'alone'
  | 'stranger'
export type Verdict = { allowed: true } | { allowed: false; why: Refusal }

export function labShareAllowed(a: {
  inCall: boolean
  roomKind: RoomKind | null
  /** everyone else in the call, by user id */
  present: readonly string[]
  /** your accepted friends' user ids, or undefined while unknown */
  friends: ReadonlySet<string> | undefined
}): Verdict {
  if (!a.inCall) return { allowed: false, why: 'no-call' }
  if (!a.roomKind) return { allowed: false, why: 'room-unknown' }
  if (a.roomKind === 'lounge') return { allowed: false, why: 'lounge' }
  if (!a.friends) return { allowed: false, why: 'friends-unknown' }
  if (!a.present.length) return { allowed: false, why: 'alone' }
  if (!a.present.every((id) => a.friends!.has(id))) return { allowed: false, why: 'stranger' }
  return { allowed: true }
}

/**
 * A toy id as it may arrive from somebody else's client: the shape the lab_demos table itself
 * enforces (`^[a-z0-9][a-z0-9-]{0,39}$`), and nothing more. The Lab shows only a toy it can find
 * in its own list, so a well-formed id that names nothing is simply never drawn — this keeps the
 * 133-toy catalog out of the site's main bundle, where the party lives.
 */
export const isToyId = (v: unknown): v is string =>
  typeof v === 'string' && /^[a-z0-9][a-z0-9-]{0,39}$/.test(v)

/**
 * Somebody on the call, by id, as it may arrive from somebody else's client: a member's uuid, or
 * the dev call's `dev-xxxxxx`. Only ever compared with ids the call itself gave, so the shape is
 * all that is checked.
 */
export const isPeerId = (v: unknown): v is string =>
  typeof v === 'string' && /^[A-Za-z0-9-]{1,64}$/.test(v)

/**
 * What a `where` may say about the Lab (party.ts's announceHere): the toy, and whom you follow —
 * the toy only while your own gate allows, and whom you follow only beside it and only while the
 * one you follow is showing theirs.
 *
 * ⚠️ FOLLOW IS TOLD TO THE LEADER, AND THIS IS THE RULE THAT KEEPS IT TO THEM (Evan, 26 Nov 2026:
 * "a leader can see who is following them"). A `where` reaches the whole channel, so the audience
 * of `fol` cannot be narrowed at the far end — only by when it is said. Said only beside your toy,
 * your gate is open: everybody present is YOUR friend. Said only while the leader's own latest
 * `where` names a toy, THEIR gate was open when they said it: everybody present is theirs too. So
 * whom you follow reaches only people who are friends of both of you — a Cy who is your friend
 * and not the leader's never hears it, because the leader's gate is shut while Cy is there and
 * their `where` names no toy. And the follower's own sentence, "Ann can see that you're
 * following", is true exactly when this says `fol` (tour.ts's leaderSees asks the same).
 */
export function labWhere(a: {
  route: string
  /** your Lab's gate (labSocial.allowed) */
  allowed: boolean
  /** the toy on your screen */
  toy: string | null
  /** whom you follow, or null */
  following: string | null
  /** what the one you follow last said of themselves, as the party holds it */
  leader: Pick<PartyHere, 'route' | 'sub'> | undefined
}): { sub?: string; fol?: string } {
  if (a.route !== 'lab' || !a.allowed || !a.toy) return {}
  const shows = a.leader?.route === 'lab' && !!a.leader.sub
  return a.following && shows ? { sub: a.toy, fol: a.following } : { sub: a.toy }
}

/**
 * The Lab's facts about a sender, from what they said: a `where` (`said`) says them outright, and
 * a pointer sample (`said` undefined) says neither and keeps what is known — as it keeps their
 * skin, because a `ptr` arrives fifteen times a second and would otherwise wipe both. A page that
 * is not the Lab has neither.
 *
 * ⚠️ `fol` ONLY BESIDE A TOY, ON THE LAB, NAMING SOMEBODY ELSE: that is the only shape the sender's
 * own rule (labWhere) produces, and anything else is a client that has been rewritten. And a
 * `where` without `fol` clears it: that is how a follow stopping arrives.
 */
export function labFacts(
  known: { sub?: string; fol?: string } | undefined,
  from: string,
  route: string,
  said?: { sub?: unknown; fol?: unknown },
): { sub?: string; fol?: string } {
  if (route !== 'lab') return {}
  if (!said)
    return {
      ...(known?.sub ? { sub: known.sub } : {}),
      ...(known?.sub && known.fol ? { fol: known.fol } : {}),
    }
  const sub = isToyId(said.sub) ? said.sub : undefined
  const fol = sub && isPeerId(said.fol) && said.fol !== from ? said.fol : undefined
  return { ...(sub ? { sub } : {}), ...(fol ? { fol } : {}) }
}

/**
 * Who to draw on which toy: the people the party says are on a Lab toy, kept only while your own
 * gate allows and only while they are still in the call.
 *
 * ⚠️ THE CALL'S ROSTER IS THE LIST, AND THE PARTY ONLY ADDS WHERE. Somebody who has left the call
 * has left every toy, and a `where` from an id that never joined the call is never drawn at all.
 * The roster drops a person on their `bye` — the Leave button, or a tab closed — and leaving
 * tells the party nothing (leave() sends the call a `bye` and the party no `gone`), so without
 * this a friend who hung up stayed on their toy until the party's 16 s sweep.
 *
 * ⚠️ A CRASH IS NOT FASTER, AND THIS USED TO SAY IT WAS. A crashed tab sends no `bye`, and WebRTC
 * never reports it closed — voiceSession marks it reconnecting and keeps it on the roster for the
 * rest of the call — so it still leaves a toy at the party's 16 s sweep, as before. The faster drop
 * once measured for it belonged to the dev call, which expired silent tabs (labCall.ts says so).
 * useLabRoom has always asked it this way; the picker dots and the roster link did not.
 */
export function onToysNow<T extends { id: string; sub?: string }>(
  lab: readonly T[] | undefined,
  roster: ReadonlySet<string>,
  allowed: boolean,
): T[] {
  if (!allowed) return []
  return (lab ?? []).filter((p) => !!p.sub && roster.has(p.id))
}
