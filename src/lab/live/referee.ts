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
 * ⚠️ THE ROLE IS CLAIMED BY THE LOWEST ID AMONG THE ROUND'S STARTERS WHO ARE LINKED AND NOT AWAY —
 * NEVER A WATCHER. Starters are the people the round began with (chairs.ts's `round.starters`), so
 * a watcher never referees however low their id, and a watcher who wanders off — following the bus
 * to another toy, which closes their link — changes nothing. Linked is the relay's word, not the
 * call's: a starter whose link is down cannot run anything. And away is what somebody has said of
 * themselves (a hidden tab, whose timers the browser slows to a crawl), so the role goes to
 * somebody whose game is actually running.
 *
 * ⚠️ THE ROLE CHANGES HANDS ONLY WHEN ITS HOLDER GOES, AND NEVER COMES BACK BY ITSELF. Every tab
 * holds the claim it believes (`Epoch`: a count and whose it is). When the holder's link closes or
 * they go away, the lowest starter left claims the next epoch (`handover`), and only they do. When
 * the old referee returns, nothing happens: the game is running on somebody else's screen, and
 * moving it back would cost the round a second handover for nothing. So `refereeOf` is asked only
 * when the role is free, never every tick.
 *
 * ⚠️ AND THE FIRST REFEREE IS A CLAIM LIKE EVERY LATER ONE, NEVER WORKED OUT IN SILENCE. A round's
 * start comes over the call and the links over the relay, so a tab can start a round before its
 * link has heard somebody arrive or leave. Each tab working out the first referee from its own
 * link gave two referees for the whole round: Cy, not yet told Bo had arrived, held Ann, while
 * everyone else held Bo, and no handover ever fired, because the one each tab held was still
 * there. So a round starts holding whatever claim to it the tab has heard, UNCLAIMED if none
 * (`startRound`), and the referee by its own link claims the next epoch. And the other way round:
 * the relay is quicker than the call, so that claim can reach a tab before the start does, and the
 * tab keeps it rather than starting again from nothing.
 *
 * ⚠️ AND A TAB WHOSE LINK OPENS TELLS THE ROOM WHAT IT HOLDS, AND WHOEVER HOLDS NEWER SAYS IT BACK
 * (`retell`, `hear`). A claim reaches the sockets in the room once, when it is made, and a tab
 * whose link was down then never hears it: the referee it holds is gone and the one who took over
 * is not it, so it follows nobody for the rest of the round. Worse, a referee whose link dropped
 * and came back after the role moved holds its own old claim, and by its own link the role is
 * still its own: two browsers would run the game. So the arrival tells the room what it holds,
 * UNCLAIMED included, which is how it asks; every tab holding newer says theirs back, to that
 * account alone (the relay's `to`, which it strips, so how a claim was said travels inside it,
 * `Said`); and a tab that comes to hold a claim from a back tells the room in turn, because a back
 * reached it alone, the room may be as far behind as it was, and whoever knew may have gone. A
 * claim is never answered: whoever made it told the room what it held when its link opened, and
 * was answered then. Answering claims as well turned nothing red but the test that says so, since
 * a claim reaches every socket in the room in order and a socket out of it asks when it opens.
 * What the relay drops past its rate windows, without a word, answering would not repair either:
 * a dropped claim reaches nobody to answer it. That is step 6's (the doc's step 5, Left).
 *
 * What that costs is bounded by the door, which lets eight sockets into a room however many are
 * on the call (labDoor.mjs's LAB): in a room that agrees, an arrival costs its tell, a back from
 * each of the seven others holding newer and one tell more, and a tab that blips holding what the
 * room holds costs its tell alone. The sweep that found the splits, what the rules cost there, and
 * the rules they replaced are in the doc's step 5.
 *
 * And what it does not avoid: an arrival works out whether the role is free before any back can
 * reach it, so a starter coming back to a room whose role moved while it was gone claims the next
 * epoch from what it last held, and with a lower id than the holder's it takes the role at that
 * epoch (`takes`): one handover more, on every tab alike (5.7). Waiting a back's round trip first
 * is a timer, and step 6's to weigh.
 *
 * ⚠️ TWO CLAIMS AT ONCE ARE SETTLED THE SAME WAY ON EVERY TAB (`takes`): the higher epoch, then the
 * lower id — room.ts's `newer`, imported, as chairs.ts imports `lowest`, so the three roles break
 * ties on ids one way. Two tabs can claim at once when their links disagree for a moment about who
 * is left; both claims reach everybody, and everybody, the two included, ends with the same one.
 * An epoch is one more than the claim it takes over from, the round's first being 1 — never a
 * clock, and never chairs.ts's seq.
 *
 * ⚠️ LINKED IS COUNTED BY SOCKET, AND SOMEBODY IS LINKED WHILE ANY SOCKET OF THEIRS IS. The relay
 * names sockets: `labin {who: [{from, uid}]}` on arriving, `lab-here {from, uid}`, `lab-gone
 * {from}` (labDoor.mjs). A tab that reloads opens a new socket, and the relay may let it in before
 * the old one's close lands; read by account, that close would make a referee who never left look
 * gone, and hand the round over from under them.
 *
 * ⚠️ AND MY OWN LINK IS IN THE ROOM FROM ITS LABIN UNTIL IT CLOSES, NOT FROM WHEN IT OPENS. Until
 * the relay says who is in the room, a link knows nobody in it, and counting myself linked there
 * makes me the only starter linked: whoever holds the role looks gone, and I claim it. The relay
 * double did exactly that for a round whose start landed between a socket opening and its labin,
 * and took the role from a referee who never left (the doc's step 5, Round 1). So the room before
 * my labin, and after my socket closes, is null (`linksAfter`), and nobody is linked in it, me
 * included (`linkedOf`): there is no way to ask about a link the room has not spoken to.
 */
import { lowest, newer } from '../social/room'
import type { Round } from './chairs'

/** a claim to referee a round, by `by`: epoch `e`, one more than the claim it took over from */
export type Epoch = { e: number; by: string }

/**
 * Who may claim the role while it is free, as a tab works it out from what its own link knows: of
 * the starters, the lowest id that is linked and not away, or null when there is none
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

/** a round nobody has claimed yet: what a tab holds until it hears a claim to it */
export const UNCLAIMED: Epoch = Object.freeze({ e: 0, by: '' })

/**
 * A round starting on my tab, holding whatever claim to it I have heard already (`heard`, or
 * UNCLAIMED): a claim travels over the relay and the start over the call, so the referee's claim
 * can land before the start does. If by my own link the role is free and mine, I claim it, one
 * epoch on, and say so to the room; anybody else waits to hear it.
 */
export function startRound(
  me: string,
  heard: Epoch,
  starters: Round['starters'],
  linked: ReadonlySet<string>,
  away: ReadonlySet<string>,
): { held: Epoch; claim: Epoch | null } {
  const claim = handover(me, heard, starters, linked, away)
  return { held: claim ?? heard, claim }
}

/**
 * How a claim was said, which travels with it: taking the role (`claim`, from startRound or
 * handover), what a tab holds told to the whole room (`tell`, from retell or from `hear`), or said
 * back to the one tab whose tell was older (`back`, from `hear`)
 */
export type Said = 'claim' | 'tell' | 'back'

/**
 * A claim heard from another socket, and what to say after it. I hold it if it wins (`takes`).
 * A `tell` older than mine gets mine `back`, to its teller's account alone: that tab is behind.
 * And a claim I come to hold from a `back` I `tell` the room, because a back reached me alone and
 * the room may be as far behind as I was. A `claim` is never answered: whoever made it told the
 * room what it held when its link opened, and was answered then.
 */
export function hear(
  held: Epoch,
  inc: Epoch,
  said: Said,
): { held: Epoch; say: 'tell' | 'back' | null } {
  if (takes(held, inc)) return { held: inc, say: said === 'back' ? 'tell' : null }
  return { held, say: said === 'tell' && takes(inc, held) ? 'back' : null }
}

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

/**
 * Every other socket let into the room, as its account: socket → uid. Null while my own link is
 * not in the room: no socket, or one whose labin has not come yet
 */
export type Links = ReadonlyMap<string, string> | null

/**
 * The room after a frame: labin starts it afresh (my link is in); the others add or take a
 * socket. A link that is not in the room hears nothing else before its labin, and stays out.
 * When my socket closes, the room is null again: the caller's, since no frame says so.
 */
export function linksAfter(links: Links, f: LinkFrame): Links {
  if (f.type === 'labin') return new Map(f.who.map((w) => [w.from, w.uid]))
  if (links === null) return null
  const next = new Map(links)
  if (f.type === 'lab-here') next.set(f.from, f.uid)
  else next.delete(f.from)
  return next
}

/** who is linked: nobody while my link is out of the room; in it, everybody in it and me */
export const linkedOf = (links: Links, me: string): Set<string> =>
  new Set(links === null ? [] : [me, ...links.values()])

/**
 * What to `tell` the room after a link frame: when my own link opens (`labin`), the claim I hold,
 * UNCLAIMED included, which is how an arrival asks; whoever holds a newer one says it back
 * (`hear`). Null for every other frame.
 */
export const retell = (held: Epoch, f: LinkFrame): Epoch | null =>
  f.type === 'labin' ? held : null
