import { useSyncExternalStore } from 'react'
import { SLOT } from './busWords'
import { busNow, labelOf, type BusNow } from './busNow'
import { inviteNow, type InviteNow } from './inviteNow'

/**
 * The one line above the toy (BusPanel's BusLine): the party tour's, or a follow's invite (Bring
 * friends, 30 Nov 2026) — one slot, one element, the same float and the same focus hand-off, so a
 * phone player at the stage has one place to look for "somebody wants you somewhere".
 *
 * ⚠️ IT READS busNow AND inviteNow AND NOTHING ELSE, SO THE LAB ROUND IT NEVER RE-RENDERS (the
 * rule BusLine was built on: a countdown ticking in it renders this line and no more).
 *
 * ⚠️ WHILE YOU FOLLOW SOMEBODY, THEIR INVITE WINS. A follower is never a rider — Follow hops off
 * the bus (TourStrip) and the bus ends a follow (useBus) — so the bus line a follower can see is
 * only ever somebody else's tour going by, and the one you chose to follow is who the slot is for.
 * An invite after a lapsed follow is not a follow: there the bus, which is happening now, wins,
 * and the invite has the slot whenever the bus has nothing to say.
 */
export type AboveLine = {
  from: 'bus' | 'invite'
  text: string
  /** floating under the nav: the bus's while it asks a rider something with a clock (busWords's
      pins), an invite's for its first 20 s */
  pin: boolean
  /** at most one; `key` keeps its element when its words change (busWords's SLOT) */
  button: { key: string; label: string; press: () => void } | null
}

export function aboveOf(bus: BusNow, inv: InviteNow): AboveLine | null {
  const line = bus.model?.above ?? null
  const invite = inv.invite
  if (invite && (inv.following || !line))
    return {
      from: 'invite',
      text: invite.text,
      pin: invite.pin,
      button: { key: 'join', label: invite.label, press: () => inviteNow.join(invite) },
    }
  if (!line) return null
  const b = line.buttons[0]
  const pending = bus.model?.pending ?? null
  return {
    from: 'bus',
    text: line.text,
    pin: line.pin,
    button: b ? { key: SLOT[b.act], label: labelOf(b, pending), press: () => busNow.act(b) } : null,
  }
}

export function useAboveLine(): AboveLine | null {
  const bus = useSyncExternalStore(busNow.subscribe, busNow.get, busNow.get)
  const inv = useSyncExternalStore(inviteNow.subscribe, inviteNow.get, inviteNow.get)
  return aboveOf(bus, inv)
}
