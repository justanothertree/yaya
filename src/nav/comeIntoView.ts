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
 * door that is merely drawn again is not brought anywhere twice. Paint's minion guide is the other
 * thing brought here, and the top of its map maker, on the canvas and from effects of their own
 * (PaintRoom's guideRef and mapTop).
 *
 * ⚠️ IN A CANVAS WINDOW, ONLY THAT WINDOW SCROLLS. The browser scrolls every box round the door that
 * can be, and the plane the windows lie on is one that no hand can scroll back: every title bar went
 * off the top of it, where neither Tile nor Fit all reached them (measured in the Lab, 25 Dec 2026).
 * So everything outside the window is put back where it was.
 */
export function comeIntoView(door: Element | null): void {
  if (!door) return
  const behind: [Element, number, number][] = []
  for (let e = door.closest('.cz-body')?.parentElement; e; e = e.parentElement)
    behind.push([e, e.scrollTop, e.scrollLeft])
  door.scrollIntoView({ block: 'nearest' })
  for (const [e, top, left] of behind) {
    e.scrollTop = top
    e.scrollLeft = left
  }
}

/**
 * `then`, once `el` can be seen: now, or as soon as the browser gives it a size. Returns the way to
 * stop waiting.
 *
 * ⚠️ A MINIMISED CANVAS WINDOW IS PUT BACK A MOMENT AFTER THE PRESS THAT ASKED FOR IT, and until then a
 * scroll to anything in it, or a focus on it, does nothing and says nothing.
 */
export function whenShown(el: Element, then: () => void): () => void {
  /* no options: see CLAUDE.md §2. A browser too old to have it counts as seeing it */
  if (el.checkVisibility?.() !== false) {
    then()
    return () => {}
  }
  const seen = new ResizeObserver(() => {
    seen.disconnect()
    then()
  })
  seen.observe(el)
  return () => seen.disconnect()
}
