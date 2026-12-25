/**
 * Which visit to the Instrument room this is, for work that can outlast one.
 *
 * ⚠️ THE ROOM STOPS THE LOOP AS IT GOES, AND THAT WAS NOT ENOUGH (21 Dec 2026). A stem bounce and a
 * song export both play the song themselves and put the transport back when they finish, and both
 * finish after the room has gone. Measured: leaving three seconds into a three-part bounce played
 * the rest of it over the home page, and a loop that had been playing before it was started again
 * with nothing on screen to stop it.
 *
 * A number rather than an "is the room open" flag, because somebody can leave and be back before
 * the work notices, and the visit that asked for it is over either way.
 */
let visit = 0

export const roomVisit = () => visit

/** the room is closing: nothing it started may start the song again */
export function leaveRoom() {
  visit++
}
