import { useSyncExternalStore } from 'react'
import { comeIntoView } from '../nav/comeIntoView'
import { followHere } from '../nav/followHere'
import { pets, subscribePets } from '../pets/pets'
import { exploreNext } from './handoff'

/**
 * The door beside "Kept …" in the map maker: to the park's gate, with that map chosen.
 *
 * ⚠️ "A MAP IS MADE TO BE WALKED" (PaintRoom, at the maker's close button), and until this it was
 * walked by closing the maker, going to Games, then Minions, then The park, and finding the map in
 * a list — the journey the Minions room was built to shorten, still four presses long at its far
 * end (live playtest, build 177d306, 22 Dec 2026). The maker draws this only for a map whose copy
 * in THIS browser landed; what it says and where it leads is exploreNext, in handoff.ts, where it
 * can be asked without a page.
 *
 * ⚠️ THE MINIONS ARE READ LIVE, so somebody who makes their first one in another window finds the
 * door changed when they come back to this one, rather than still being sent to make a minion
 * they already have.
 *
 * ⚠️ A LINK THROUGH followHere, LIKE THE PAINT NOTE'S, and for the same reason: on the canvas the
 * bar very often names Games already, and only App being told brings that window forward.
 *
 * ⚠️ AND IT COMES TO WHOEVER PRESSED KEEP. On a wide page the maker says what happened under the
 * field, with Keep the map above it; on a phone that was a screen and more apart, measured at
 * 360x800 with the button at y142 and this door at about y880, so the press changed nothing anybody
 * could see. The phone puts the field first now and the bar under the tools, which leaves this door
 * straight under the bar Keep is in, and it still has to be on the screen. See comeIntoView.
 */
export function ExploreDoor({ map }: { map: string }) {
  const minions = useSyncExternalStore(subscribePets, pets, pets)
  const door = exploreNext(map, minions.length)
  return (
    <a
      ref={comeIntoView}
      className="btn next-door"
      href={door.to}
      onClick={(e) => followHere(door.to, e)}
    >
      {door.label}
    </a>
  )
}
