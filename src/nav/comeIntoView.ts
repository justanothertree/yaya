/**
 * A door that answers a press, brought to the person who pressed it — given to the door as its
 * `ref`.
 *
 * ⚠️ THE ANSWER TO A PRESS CAN LAND OFF THE SCREEN IT WAS PRESSED ON. Measured on a 360x800 phone
 * (22 Dec 2026): Keep the map is in the bar at the top of the map maker, at y142, and what it
 * says — with "Explore it now" beside it — is drawn under the field, at about y880 on a screen
 * whose last 72px are under the nav. The paint note has the same shape, by its layout and not yet
 * by measurement: it is the last line of a panel that sits under the board, and Save minion is
 * pressed at the top of that panel or on the bar pinned above the nav. And "Stamp it on a map" is
 * at the top of the gallery menu a Keep opens, which hangs upwards and can reach above the screen
 * (PaintNote's StampDoor). A door nobody can see is not one press from anything (found in
 * review, 23 Dec 2026).
 *
 * ⚠️ `nearest`, SO A DOOR ALREADY ON SCREEN MOVES NOTHING, and instant, as the chat list's
 * refusal line is (ChatList): this is the page showing the answer to a press, not an animation,
 * so there is no reduced-motion question to ask. How close to the pinned bars it may stop is
 * `.next-door`'s scroll-margin, in index.css.
 *
 * ⚠️ ONLY ON A DOOR A PRESS HAS JUST DRAWN — "a page must not scroll itself because something
 * failed to load" (ChatList again). A ref is called when its element is mounted, and for these
 * doors that is the commit that answers the save; one function for the life of the page, so a
 * door that is merely drawn again is not brought anywhere twice.
 */
export function comeIntoView(door: Element | null): void {
  door?.scrollIntoView({ block: 'nearest' })
}
