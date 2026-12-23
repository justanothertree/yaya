import type { Note } from './madeNote'
import { comeIntoView } from '../nav/comeIntoView'
import { followHere } from '../nav/followHere'

/**
 * The paint room's note: a sentence, at most one link inside it, and at most one thing to do next
 * after it.
 *
 * ⚠️ ITS OWN COMPONENT SO THE LINK CAN BE PRESSED IN A TEST without mounting the whole paint
 * room, and the link is the part that was broken. (The room can be mounted in happy-dom —
 * PaintRoom.errand.test.tsx does — but it is the slow way to ask about one sentence.)
 *
 * @param onStamp opens the map maker holding the picture a `stamp` door names. The room's to
 *   give, because the map maker is the room's own state and not a place with an address — and
 *   the room's to withhold: while its gallery menu is open the door is drawn there instead (see
 *   StampDoor).
 */
export function PaintNote({ note, onStamp }: { note: Note; onStamp?: (id: string) => void }) {
  const link = note.link
  const next = note.next
  return (
    <p className="muted paint-note" role="status">
      {note.text}
      {/* ⚠️ A LINK IN A SENTENCE, so it is the sentence's size rather than a button's — the
          prose exclusion the audit makes. It is the room the sentence names, and the
          sentence was already telling people to walk there by hand.

          ⚠️ AND IT BRINGS THE GAMES WINDOW FORWARD WHEREVER THE ADDRESS BAR STANDS — on the
          canvas the bar often names Games already, and a link there changed nothing the canvas
          could see. A modified press is the browser's: a new tab, a new window. See followHere. */}
      {link && (
        <a href={link.to} onClick={(e) => followHere(link.to, e)}>
          {link.label}
        </a>
      )}
      {note.then}
      {/* ⚠️ THE NEXT THING IS A BUTTON, AND THE LINK ABOVE IS NOT, because they are different
          kinds of thing: the link is a word in the sentence, and this is what somebody presses
          to carry on — so it is a button's size, under a thumb as well as a pointer (.next-door).

          ⚠️ A PLACE GOES THROUGH followHere LIKE THE LINK DOES, never a bare hash write: the bar
          may already name Games, and only App being told brings that window forward. A picture
          to stamp is the room's own to open, and with nobody to open it the door is not drawn —
          a button that does nothing is worse than no button.

          ⚠️ AND THE PARK'S DOOR COMES TO WHOEVER PRESSED SAVE. This note is the last line of the
          tools, under the board on a phone, and Save minion is pressed well above it — see
          comeIntoView. */}
      {next && 'to' in next && (
        <>
          {' '}
          <a
            ref={comeIntoView}
            className="btn next-door"
            href={next.to}
            onClick={(e) => followHere(next.to, e)}
          >
            {next.label}
          </a>
        </>
      )}
      {next && 'stamp' in next && onStamp && (
        <>
          {' '}
          <StampDoor note={note} onStamp={onStamp} />
        </>
      )}
    </p>
  )
}

/**
 * "Stamp it on a map", the door a clean Keep offers — on its own, so it can be drawn where the
 * Keep's result is actually on screen.
 *
 * ⚠️ THE KEEP OPENS THE GALLERY, AND THE GALLERY HANGS OVER THE NOTE. The menu opens upwards from
 * the row Keep is in (`.paint-gallery`: absolute, `bottom: calc(100% + 6px)`, the row's whole
 * width on a phone), and on a phone the note is the line directly above that row — so the press
 * that drew this door in the note also covered it, for the four seconds it lasts. With the tools
 * hidden, or in fullscreen, the note is not drawn at all. So the paint room draws the door at the
 * top of that menu while the menu is open, above the picture just kept, and in the note only
 * while it is not: one door, wherever the Keep's answer is (found in review, 23 Dec 2026, from
 * the stylesheet and the markup; not yet looked at in a pane).
 *
 * Nothing for a note that offers no picture to stamp, so the room can hand it whatever it holds.
 *
 * @param intoView bring it into view as it is drawn (see comeIntoView). For the menu and not the
 *   note: the menu is up to 62vh tall and hangs upwards, so with a long gallery and the Keep row
 *   part-way up the screen its top — this door — is above the screen. In the note the door is the
 *   line above the row that was just pressed, and shutting a menu must not move the page.
 */
export function StampDoor({
  note,
  onStamp,
  intoView,
}: {
  note: Note | null
  onStamp: (id: string) => void
  intoView?: boolean
}) {
  const next = note?.next
  if (!next || !('stamp' in next)) return null
  return (
    <button
      ref={intoView ? comeIntoView : undefined}
      className="btn next-door"
      onClick={() => onStamp(next.stamp)}
    >
      {next.label}
    </button>
  )
}
