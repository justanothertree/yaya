import { loungeIdOf, loungePresenceName, type LoungeId, type LoungeName } from './loungeName'

/**
 * Who a call announces you as — the second half of "the Lounge never gets your real name".
 *
 * ⚠️ A CALL HAS TWO MOUTHS, AND BOTH SPOKE THE REAL NAME IN THE LOUNGE. Voice sends the name it
 * joined with to everybody in the call (its `hello` and `here`), and App's voice presence tracks a
 * name on the call's room for every member's room list and bell ("In the call: …"). Chat gave the
 * first the real name and App gave the second the FULL real name, so a Lounge alias held in the
 * Lounge's strip and fell apart the moment somebody pressed Call (found in review, 28 Nov 2026).
 *
 * So the call joins with the Lounge name in the Lounge — or does not join, while that name is not
 * known — and presence carries whatever name the call joined with.
 */
export function callNameFor(
  kind: 'lounge' | 'dm' | 'circuit' | undefined,
  lounge: LoungeName,
  /** null while it has not answered — the call is held in a room that would announce it */
  realName: string | null,
): string | null {
  return kind === 'lounge' ? loungePresenceName(lounge) : realName
}

/**
 * Why a Call button is held, in words that fit the room — or null when it can go. ⚠️ The words
 * used to be "Your Lounge name has not loaded yet" everywhere, written when only the Lounge could
 * hold a call; Chat now holds a DM's or a circuit's until your own name has answered, so the
 * Lounge is named only in the Lounge (found in review).
 */
export function heldBecause(
  /* any room a call can be in — a profile's call included */
  kind: string | undefined,
  myName: string | null,
  meId: string | null,
): string | null {
  if (myName !== null && meId !== null) return null
  return kind === 'lounge' ? 'Your Lounge name has not loaded yet' : 'Your name has not loaded yet'
}

/** The name presence carries for the call's room: the one the call joined with, when there is one. */
export function presenceNameInCall(
  voice: { inCall: boolean; myName: string | null },
  realName: string,
): string {
  return voice.inCall && voice.myName ? voice.myName : realName
}

/**
 * Who a call IS, on the wire — the `from` on its hello, offer, ice and every party message.
 *
 * ⚠️ A NAME IS NOT THE ONLY THING A CHANNEL SHOWS. With the alias held everywhere, the Lounge still
 * published the account behind it twice over: presence was keyed by the account id, and the call
 * stamped it on everything it sent. So a Lounge call is in as the id `my_lounge_presence_id()`
 * issued — or is not in at all while that id is not known, because the only stand-in there is to
 * reach for is the account id. Every other room is among people who know who you are.
 */
export function callIdFor(
  kind: 'lounge' | 'dm' | 'circuit' | undefined,
  lounge: LoungeId,
  realId: string,
): string | null {
  return kind === 'lounge' ? loungeIdOf(lounge) : realId
}

/**
 * The key voice presence carries for the call's room: the id the call joined with. Only that room
 * is ever tracked, so with no call the key is never shown to anybody.
 */
export function presenceKeyInCall(
  voice: { inCall: boolean; myId: string | null },
  realId: string | null,
): string | null {
  return voice.inCall && voice.myId ? voice.myId : realId
}
