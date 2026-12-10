/**
 * Who runs a round's play: the REFEREE, the third of a live table's three roles (chairs.ts names
 * the other two), and who is linked to the game server, which is what it is chosen from
 * (docs/2026-11-23-lab-live-tables.md, step 5). Pure, so referee.test.ts can play a round over an
 * in-memory relay with people leaving, blipping and coming back, and nothing here sends a frame.
 *
 * In Stackfall, Light trails, Night crossing and Air hockey a seated friend's browser runs the
 * game and the others send it their input, over the relay's friends-only Lab room. Spades has no
 * browser referee: the relay deals and plays its computers (Evan's answer of 26 Nov 2026, option
 * B), so no browser ever holds another seat's cards.
 *
 *
 * ⚠️ THE REFEREE IS THE LOWEST ID AMONG THE ROUND'S STARTERS WHO ARE LINKED AND NOT AWAY — NEVER A
 * WATCHER. Starters are the people the round began with (chairs.ts's `round.starters`), so a watcher
 * never referees however low their id, and a watcher who wanders off — following the bus to another
 * toy, which closes their link — changes nothing. Linked is the relay's word, not the call's: a
 * starter whose link is down cannot run anything. And away is what somebody has said of themselves
 * (a hidden tab, whose timers the browser slows to a crawl), so the role goes to somebody whose
 * game is actually running.
 *
 * ⚠️ THE ROLE CHANGES HANDS ONLY WHEN ITS HOLDER GOES, AND NEVER COMES BACK BY ITSELF. Every tab
 * holds the claim it believes (`Epoch`: a count and whose it is). When the holder's link closes or
 * they go away, the lowest starter left claims the next epoch (`handover`), and only they do. When
 * the old referee returns, nothing happens: the game is running on somebody else's screen, and
 * moving it back would cost the round a second handover for nothing. So `refereeOf` is asked only
 * when the role is free, never every tick.
 *
 * ⚠️ TWO CLAIMS AT ONCE ARE SETTLED THE SAME WAY ON EVERY TAB (`takes`): the higher epoch, then the
 * lower id — room.ts's `newer`, imported, as chairs.ts imports `lowest`, so the three roles break
 * ties on ids one way. Two tabs can claim at once when their links disagree for a moment about who
 * is left; both claims reach everybody, and everybody, the two included, ends with the same one.
 * An epoch is a count of handovers within one round, never a clock and never chairs.ts's seq.
 *
 * ⚠️ LINKED IS COUNTED BY SOCKET, AND SOMEBODY IS LINKED WHILE ANY SOCKET OF THEIRS IS. The relay
 * names sockets: `labin {who: [{from, uid}]}` on arriving, `lab-here {from, uid}`, `lab-gone
 * {from}` (labDoor.mjs). A tab that reloads opens a new socket, and the relay may let it in before
 * the old one's close lands; read by account, that close would make a referee who never left look
 * gone, and hand the round over from under them.
 */
import { lowest, newer } from '../social/room'
import type { Round } from './chairs'

/** a claim to referee a round: the `e`th handover in it, by `by` */
export type Epoch = { e: number; by: string }

/**
 * The round's referee, as every tab works it out from what its own link knows: of the starters,
 * the lowest id that is linked and not away, or null when there is none
 */
export function refereeOf(
  starters: Round['starters'],
  linked: ReadonlySet<string>,
  away: ReadonlySet<string>,
): string | null {
  const can = starters.filter((id): id is string => id !== null && linked.has(id) && !away.has(id))
  return can.length === 0 ? null : lowest(can[0], can.slice(1))
}

/** whether a claim I hear replaces the one I hold: a higher epoch, then on one epoch a lower id */
export const takes = (held: Epoch, inc: Epoch) => newer(inc.e, inc.by, held.e, held.by)

/**
 * Whether I take the role over now: the referee I hold is no longer linked, or is away, and of
 * the starters left I am the one. Null otherwise — and always null for an away referee coming
 * back, whose role somebody else now holds.
 */
export function handover(
  me: string,
  held: Epoch,
  starters: Round['starters'],
  linked: ReadonlySet<string>,
  away: ReadonlySet<string>,
): Epoch | null {
  if (linked.has(held.by) && !away.has(held.by)) return null
  return refereeOf(starters, linked, away) === me ? { e: held.e + 1, by: me } : null
}

/** what the relay says about who is in a Lab room (labDoor.mjs's frames) */
export type LinkFrame =
  | { type: 'labin'; who: readonly { from: string; uid: string }[] }
  | { type: 'lab-here'; from: string; uid: string }
  | { type: 'lab-gone'; from: string }

/** every other socket let into the room, as its account: socket → uid */
export type Links = ReadonlyMap<string, string>

/** the room after a frame: labin starts it afresh (a new link), the others add or take one socket */
export function linksAfter(links: Links, f: LinkFrame): Links {
  if (f.type === 'labin') return new Map(f.who.map((w) => [w.from, w.uid]))
  const next = new Map(links)
  if (f.type === 'lab-here') next.set(f.from, f.uid)
  else next.delete(f.from)
  return next
}

/** who is linked: everybody with a socket in the room, and me while my own link is up */
export const linkedOf = (links: Links, me: string | null): Set<string> =>
  new Set(me === null ? links.values() : [me, ...links.values()])
