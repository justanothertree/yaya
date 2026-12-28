/**
 * Takes `room` out of `rooms` under `roomId` — only if that name still holds THIS room and nobody
 * is in it. True when it did.
 *
 * ⚠️ FOR A REMOVAL DECIDED BEFORE AN AWAIT, OR BY SOMEBODY WHO DOES NOT OWN THE NAME. Deleting by
 * name is "remove whatever is called this now", and after an await that need not be the room the
 * decision was about: somebody may have walked into it, or it may have emptied, gone, and been made
 * again under the same name, each time with people in it. leaveLab asked the first half of this
 * from the start; the close handler's round save did not (#536).
 *
 * ⚠️ AND TODAY THAT GAP IS ZERO WIDE, which is why this is a guard and not a fix. A round is saved
 * and THEN its room removed only when the save has not started yet, and tryFinalize decides whether
 * to save before its first await — so when that path is taken nothing can arrive in between, and
 * when a save really is out the room was removed at once instead (scripts/relay-rooms.test.mjs,
 * "while its round is being saved"). One await added at the top of tryFinalize would open it, and
 * nothing would say so.
 *
 * Pure, and in its own file because ws-server.js opens a socket at import: see
 * server/lib/forgetRoom.test.mjs.
 */
export function forgetRoom(rooms, roomId, room) {
  if (rooms.get(roomId) !== room || room.clients.size > 0) return false
  rooms.delete(roomId)
  return true
}
