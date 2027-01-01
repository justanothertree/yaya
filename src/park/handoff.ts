import { useLayoutEffect, useRef } from 'react'
import { petNowCalled } from '../library/renamed'
import { MINIONS_AT, parkAsked, parkWith } from '../nav/places'

/**
 * Both ends of a save's door into the park: what the map maker offers once a map is kept, and how
 * the park's gate takes somebody who arrives through a door (that one, or Save minion's — see
 * pets/madeNote.ts).
 *
 * ⚠️ EVERY DOOR ENDS AT THE GATE, AND NONE OF THEM WALKS IN. Asked for as one press from a save
 * to playing (live playtest, build 177d306, 22 Dec 2026), and it is one press to the gate with the
 * right minion and the right map already chosen. The last press stays the park's own, because the
 * park's own button is where three things are decided that a door cannot decide for somebody:
 * walking the shared park draws the creature on everybody else's screen; the park is members-only
 * and the gate is what says so, with the way to sign in beside it; and a creature too big for the
 * shared park is refused there in words. A door that walked in would have to copy all three, and
 * the copy would be the one that drifted.
 */

/** A door after a save: what it says and the hash it leads to. */
export type SaveDoor = { label: string; to: `#${string}` }

/**
 * The door beside "Kept …" in the map maker, for a map that landed in THIS browser.
 *
 * ⚠️ WITH NO MINION THERE IS NO GATE TO LEAD TO — nobody to walk in as, so the games room says to
 * make one first (NeedsMinion) where the park would be. A door that promised the park and opened
 * on that would be a press that did not do what it said, so this one says what is missing and
 * leads to the room where one is made.
 */
export const exploreNext = (map: string, minions: number): SaveDoor =>
  minions > 0
    ? { label: '🌳 Explore it now', to: parkWith({ map }) }
    : { label: '🐾 Make a minion to explore it', to: MINIONS_AT }

/** one name, the way both stores keep one of it: whatever its capitals */
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()

/**
 * What the gate should have chosen for a hash, out of what is actually here: the position of the
 * minion it names, and the map it names as this browser's store spells it. Null for each one the
 * hash does not name or that is not here.
 *
 * ⚠️ A NAME THAT IS NOT HERE IS IGNORED, NOT REPORTED. The hash stays in the address bar, so a
 * reload reads it again — after the minion was renamed, or the map deleted, or in a browser that
 * never had either. The gate as it would have been is the right answer to all of those, and a
 * sentence about a creature nobody can find would be about a link, not about the park.
 *
 * ⚠️ `maps` IS THIS BROWSER'S OWN MAPS, WHICHEVER ROOM MADE THEM: the map maker's, then the ones
 * drawn in Paint as named layers. "Which park" also lists other people's hosted parks, and those
 * are left out: walking into one is joining somebody, and an address must not choose that.
 *
 * ⚠️ THE NAME AS WRITTEN FIRST, THEN WHATEVER ITS CAPITALS. Inside one store the second is enough,
 * because a store keeps one of each name; between two it is not. "Harbour" drawn in Paint and
 * "harbour" from the map maker are two lines in the picker, and each has its own address.
 */
export function arrivalAt(
  hash: string,
  pets: readonly { name: string }[],
  maps: readonly { name: string }[],
): { pick: number | null; map: string | null } {
  const asked = parkAsked(hash)
  const walk = asked.walk
  const want = asked.map
  const called = (name: string) => pets.findIndex((p) => same(p.name, name))
  /* the door can be older than the name: the sync gives a minion another when the account has one */
  const at = walk === null ? -1 : called(walk) < 0 ? called(petNowCalled(walk)) : called(walk)
  const found =
    want === null
      ? undefined
      : (maps.find((m) => m.name === want) ?? maps.find((m) => same(m.name, want)))
  return { pick: at < 0 ? null : at, map: found?.name ?? null }
}

/**
 * A door, between being pressed and a gate taking it: the hash in the address bar, and whether
 * any gate has had it yet.
 *
 * ⚠️ A DOOR IS TAKEN ONCE, AND THE ADDRESS BAR IS NOT WHAT REMEMBERS THAT. The hash stays in the
 * bar after the gate has read it — the games room never writes one back (GamesRoom: "an ENTRANCE
 * here, not a mirror") — and the park is mounted afresh by presses that are no navigation at all:
 * back to Minions on the games bar, then The park. A gate that read the bar on every mount put the
 * door's choice back over one made by hand since, so somebody who arrived with their own map
 * chosen, switched to the shared park to meet friends and stepped out for a moment was alone on
 * their map again when they walked in; and on the canvas, where nothing rewrites the bar as people
 * move between windows, for the rest of the visit (found in review, 23 Dec 2026). It is the rule
 * gamesEntrance keeps for the landing hash, one room in: a fact about how somebody ARRIVED is
 * spent by the arrival.
 *
 * ⚠️ A HASHCHANGE IS A NEW ARRIVAL, WHATEVER IT SAYS — followHere sends one by hand when the bar
 * already holds the hash, so the same door pressed again is taken again. One listener for the
 * whole visit, bound when the first gate opens and never unbound, because the press that matters
 * most arrives while no gate is open to hear it: the door is pressed in Paint, and the park
 * mounts after. A reload starts this module again, so the bar is read once more then — as an
 * invite link is.
 */
let untaken = true
/** the gates open now — one at a time in practice; a set so nothing here depends on that */
const gates = new Set<() => void>()
let hearing = false

function hearDoors(): void {
  if (hearing) return
  hearing = true
  window.addEventListener('hashchange', () => {
    untaken = true
    if (!gates.size) return
    /* ⚠️ TAKEN BY BEING HEARD, not by being applied: a gate with somebody walking does nothing
       with it, and it must not be waiting for them at the next opening either */
    untaken = false
    for (const gate of gates) gate()
  })
}

/**
 * The park's gate, hearing a door: on the way in, and for as long as the room is open.
 *
 * ⚠️ NOT WHILE WALKING, EVER. "Swapping the world under somebody standing in it is the one thing
 * this room must never do" (ParkRoom, at the park list) — and the creature is the same promise:
 * who you walked in as is who everybody there is looking at. So an arrival that finds somebody on
 * the grass does nothing at all, and is not kept for later either: a choice that applied itself
 * the moment they left would be a choice nobody watched being made.
 *
 * ⚠️ HEARD ON A HASHCHANGE AS WELL AS ON THE WAY IN, because on the canvas the Games window is
 * already open beside Paint — nothing mounts, and a gate that only read the hash as it opened
 * would take the first door and ignore every one after it.
 *
 * ⚠️ AND ON THE WAY IN ONLY IF NO GATE HAS TAKEN IT YET — see `untaken` above. A gate opened
 * again with nothing pressed in between is the gate as anybody walking up to it finds it.
 *
 * ⚠️ AND NOT UNTIL THERE IS SOMEBODY TO WALK IN AS. With no minions the park draws nothing at all,
 * so there is no gate, and a room that took the door then would spend it on nobody. That is a real
 * moment and not only an empty browser: signed in on a new device, the park can be asked for before
 * the account's minions have arrived (App starts the library sync after sign-in is confirmed), and
 * the link that named one of them chose nobody. They arrive together — library/cloud.ts adopts
 * every row in one go — so the first render with any of them is the render with all of them. The
 * games room does not mount the park until then either (NeedsMinion stands in for it); this is the
 * floor under that, for whoever mounts it next.
 *
 * ⚠️ A LAYOUT EFFECT, so the gate is never painted with the newest minion chosen and then
 * corrected a frame later. And the room's latest state through a ref, so the gate is bound once
 * per opening rather than once per frame of a room that re-renders while somebody walks.
 */
export function useParkArrival(gate: {
  walking: boolean
  pets: readonly { name: string }[]
  /** this browser's own maps, from both makers — see arrivalAt */
  maps: readonly { name: string }[]
  setPick: (i: number) => void
  setMapPick: (name: string) => void
}): void {
  const now = useRef(gate)
  now.current = gate
  const open = gate.pets.length > 0
  useLayoutEffect(() => {
    if (!open) return
    const arrive = () => {
      const g = now.current
      if (g.walking) return
      const chosen = arrivalAt(window.location.hash, g.pets, g.maps)
      if (chosen.pick !== null) g.setPick(chosen.pick)
      if (chosen.map !== null) g.setMapPick(chosen.map)
    }
    hearDoors()
    gates.add(arrive)
    if (untaken) {
      untaken = false
      arrive()
    }
    return () => {
      gates.delete(arrive)
    }
  }, [open])
}
